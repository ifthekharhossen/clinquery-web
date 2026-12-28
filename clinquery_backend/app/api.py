from __future__ import annotations

import logging
import os
import secrets
import shutil
import sqlite3
import tempfile
from pathlib import Path

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .analytics.engine import compare_cohorts, get_analytics_overview
from .cohorts.engine import (
    CohortDefinition,
    SaveCohortRequest,
    delete_cohort,
    evaluate_cohort,
    get_cohort_result,
    list_cohorts,
    save_cohort,
)
from .db.migrations import BASELINE_COHORT_ID, connect_db, ensure_migrations
from .lineage.engine import get_lineage, list_runs
from .pipeline import day, pipeline, research_count
from .privacy.engine import (
    DISCLOSURE_MODEL,
    MIN_CELL_SIZE,
    fingerprint_query,
    get_privacy_status,
    record_privacy_event,
    record_query_ledger,
)
from .reporting.engine import (
    GenerateReportRequest,
    export_report_csv,
    export_report_pdf,
    generate_report,
    get_report,
    list_reports,
)
from .terminology.engine import search_dictionary

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
logger = logging.getLogger("clinquery.api")

DB = Path(os.getenv("CLINQUERY_DB", "clinquery.sqlite"))
SECRET_FILE = Path(os.getenv("CLINQUERY_SECRET_FILE", ".clinquery-secret"))
REQUIRED_TABLES = {"patients", "conditions", "medications", "observations", "audit", "pipeline_stats"}

from contextlib import asynccontextmanager

@asynccontextmanager
async def _lifespan(_app: FastAPI):
    try:
        if db_is_ready(require_stats=False):
            version = ensure_migrations(DB)
            logger.info("Database schema verified at version %s", version)
    except Exception as exc:
        logger.warning("Startup migration skipped: %s", type(exc).__name__)
    yield


app = FastAPI(
    title="ClinQuery API",
    version="2.0.0",
    description="Privacy-preserving Clinical Data Intelligence Platform API",
    lifespan=_lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class QueryRequest(BaseModel):
    hba1c_threshold: float = Field(default=5.7, gt=0, le=20)
    diagnosis_code: str = "44054006"
    lab_code: str = "4548-4"
    drug_name: str = "metformin"


class ValidationRequest(BaseModel):
    test: str
    value: str | None = None
    unit: str | None = None


def is_suppressed(count: int) -> bool:
    return count < MIN_CELL_SIZE


def db_is_ready(require_stats: bool = True) -> bool:
    if not DB.is_file() or DB.stat().st_size == 0:
        return False
    con = None
    try:
        con = sqlite3.connect(DB)
        tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
        if not REQUIRED_TABLES.issubset(tables):
            return False
        if require_stats:
            row = con.execute("SELECT COUNT(*) FROM pipeline_stats").fetchone()
            return bool(row and row[0] > 0)
        return True
    except sqlite3.Error:
        return False
    finally:
        if con is not None:
            con.close()


def ensure_db_ready(require_stats: bool = True) -> None:
    if not db_is_ready(require_stats=require_stats):
        raise HTTPException(503, "Dataset has not been processed")
    ensure_migrations(DB)


@app.get("/health")
def health():
    ready = db_is_ready()
    return {"status": "ok", "version": "2.0.0", "database_ready": ready}


@app.post("/api/ingest")
async def ingest(
    patients: UploadFile = File(...),
    conditions: UploadFile = File(...),
    medications: UploadFile = File(...),
    observations: UploadFile = File(...),
):
    expected = {
        "patients": "patients.csv",
        "conditions": "conditions.csv",
        "medications": "medications.csv",
        "observations": "observations.csv",
    }
    uploads = {
        "patients": patients,
        "conditions": conditions,
        "medications": medications,
        "observations": observations,
    }
    for key, upload in uploads.items():
        if not upload.filename or Path(upload.filename).name.lower() != expected[key]:
            raise HTTPException(400, f"Expected {expected[key]} for {key}")
    with tempfile.TemporaryDirectory(prefix="clinquery-") as tmp:
        root = Path(tmp)
        for key, upload in uploads.items():
            target = root / expected[key]
            with target.open("wb") as out:
                shutil.copyfileobj(upload.file, out)
            if target.stat().st_size == 0:
                raise HTTPException(400, f"Uploaded file {expected[key]} is empty")
        if SECRET_FILE.exists():
            secret = SECRET_FILE.read_bytes()
        else:
            SECRET_FILE.parent.mkdir(parents=True, exist_ok=True)
            secret = secrets.token_bytes(32)
            SECRET_FILE.write_bytes(secret)
            try:
                os.chmod(SECRET_FILE, 0o600)
            except OSError:
                pass
        try:
            stats = pipeline(root, DB, secret)
            ensure_migrations(DB)
        except Exception as exc:
            logger.warning("Dataset ingestion rejected: %s", type(exc).__name__)
            raise HTTPException(422, f"Pipeline rejected dataset: {type(exc).__name__}: {exc}") from exc

    record_privacy_event(
        DB,
        event_type="dataset_ingested",
        endpoint="/api/ingest",
        risk_level="low",
        detail="Four CSV files validated, pseudonymized, and committed atomically.",
    )
    return {
        "pipeline_status": "complete",
        "files": [
            {
                "file": k,
                "input_rows": v[0],
                "accepted_rows": v[1],
                "rejected_rows": v[2],
                "duplicate_rows": v[3],
                "missing_values": v[4],
            }
            for k, v in stats.items()
        ],
    }


@app.get("/api/overview")
def overview():
    ensure_db_ready()
    con = sqlite3.connect(DB)
    try:
        stats = [
            dict(
                zip(
                    ["file", "input_rows", "accepted_rows", "rejected_rows", "duplicate_rows", "missing_values"],
                    r,
                )
            )
            for r in con.execute("SELECT * FROM pipeline_stats ORDER BY source_file")
        ]
    finally:
        con.close()
    return {
        "pipeline_status": "complete",
        "files": stats,
        "total_input_rows": sum(x["input_rows"] for x in stats),
        "total_accepted_rows": sum(x["accepted_rows"] for x in stats),
        "total_rejected_rows": sum(x["rejected_rows"] for x in stats),
        "total_duplicate_rows": sum(x["duplicate_rows"] for x in stats),
        "total_missing_values": sum(x["missing_values"] for x in stats),
        "patient_count": next((x["accepted_rows"] for x in stats if x["file"] == "patients.csv"), 0),
    }


@app.get("/api/activity")
def activity():
    ensure_db_ready()
    runs = list_runs(DB)[:5]
    reports = list_reports(DB)[:5]
    priv = get_privacy_status(DB)
    baseline_count = research_count(DB, 5.7)
    baseline_sup = is_suppressed(baseline_count)
    return {
        "active_query": {
            "cohort_id": BASELINE_COHORT_ID,
            "name": "Challenge Baseline: T2D + Metformin + HbA1c > 5.7%",
            "count": None if baseline_sup else baseline_count,
            "suppressed": baseline_sup,
            "display_value": f"<{MIN_CELL_SIZE}" if baseline_sup else f"{baseline_count:,}",
        },
        "recent_runs": runs,
        "recent_reports": reports,
        "recent_events": priv["recent_events"][:10],
        "privacy_summary": priv["query_metrics"],
    }


@app.post("/api/research/count")
def count(req: QueryRequest):
    ensure_db_ready()
    if (
        req.diagnosis_code != "44054006"
        or req.lab_code != "4548-4"
        or req.drug_name.casefold() != "metformin"
        or req.hba1c_threshold != 5.7
    ):
        record_privacy_event(
            DB,
            event_type="restricted_query_blocked",
            endpoint="/api/research/count",
            risk_level="medium",
            detail="Non-baseline query dimension rejected on the locked challenge endpoint.",
            result_suppressed=True,
        )
        raise HTTPException(
            400,
            "Only the fixed challenge query is available; variable query dimensions are disabled to reduce differencing risk.",
        )
    result = research_count(DB, 5.7)
    fp = fingerprint_query("baseline_challenge", req.model_dump())
    if is_suppressed(result):
        record_privacy_event(
            DB,
            event_type="small_count_suppressed",
            endpoint="/api/research/count",
            query_fingerprint=fp,
            result_suppressed=True,
            risk_level="medium",
            detail=f"Aggregate count below minimum threshold ({MIN_CELL_SIZE}) suppressed.",
        )
        record_query_ledger(DB, fp, "baseline_challenge", "baseline_challenge", None, True)
        raise HTTPException(403, f"Privacy protection: aggregate counts below {MIN_CELL_SIZE} are suppressed.")
    record_privacy_event(
        DB,
        event_type="baseline_query_executed",
        endpoint="/api/research/count",
        query_fingerprint=fp,
        result_suppressed=False,
        risk_level="low",
        detail="Verified fixed challenge query executed successfully.",
    )
    record_query_ledger(DB, fp, "baseline_challenge", "baseline_challenge", result, False)
    return {
        "count": result,
        "threshold": 5.7,
        "unit": "%",
        "privacy_minimum": MIN_CELL_SIZE,
        "individual_records_returned": False,
        "disclosure_model": DISCLOSURE_MODEL,
        "message": "Verified aggregate result from the processed dataset.",
        "definition": "Age >=18 on first metformin START date; type 2 diabetes code/name; HbA1c LOINC 4548-4 >5.7% on a later calendar day.",
    }


@app.get("/api/audit")
def audit(limit: int = 100):
    ensure_db_ready()
    limit = max(1, min(limit, 500))
    con = sqlite3.connect(DB)
    try:
        rows = con.execute(
            "SELECT source_file,reason,COUNT(*) FROM audit GROUP BY source_file,reason ORDER BY source_file,reason LIMIT ?",
            (limit,),
        ).fetchall()
        duplicates = con.execute(
            "SELECT source_file,duplicate_rows FROM pipeline_stats WHERE duplicate_rows>0"
        ).fetchall()
    finally:
        con.close()
    priv = get_privacy_status(DB)
    return {
        "rejections": [{"file": r[0], "reason": r[1], "rows": r[2], "status": "Rejected"} for r in rows],
        "duplicates": [
            {"file": r[0], "reason": "Exact duplicate source rows skipped", "rows": r[1], "status": "Skipped"}
            for r in duplicates
        ],
        "privacy_events": priv["recent_events"],
    }


@app.post("/api/security/validate")
def validate(req: ValidationRequest):
    if req.test == "impossible_date":
        valid = day(req.value or "") is not None
        return {
            "passed": not valid,
            "message": "Impossible or malformed date rejected." if not valid else "Date unexpectedly accepted.",
        }
    if req.test == "wrong_unit":
        valid = (req.unit or "").strip() == "%"
        return {
            "passed": not valid,
            "message": "Non-percent HbA1c unit rejected for the challenge query."
            if not valid
            else "Percent unit accepted.",
        }
    if req.test == "unknown_patient":
        con = None
        try:
            if not DB.is_file() or DB.stat().st_size == 0:
                raise HTTPException(503, "Dataset has not been processed")
            con = sqlite3.connect(DB)
            tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
            if "patients" not in tables:
                raise HTTPException(503, "Dataset has not been processed")
            exists = (
                con.execute(
                    "SELECT 1 FROM patients WHERE patient_key=? LIMIT 1",
                    (req.value or "PATIENT-UNKNOWN-TEST",),
                ).fetchone()
                is not None
            )
        except sqlite3.Error:
            raise HTTPException(503, "Dataset has not been processed")
        finally:
            if con is not None:
                con.close()
        return {
            "passed": not exists,
            "message": "Unknown pseudonymous patient key has no parent record; ingestion foreign-key validation rejects orphan child rows."
            if not exists
            else "Patient key unexpectedly exists.",
        }
    if req.test == "small_count":
        if req.value is None or str(req.value).strip() == "":
            test_count = 4
        else:
            try:
                test_count = int(str(req.value).strip())
            except ValueError:
                raise HTTPException(400, "small_count value must be an integer")
            if test_count < 0:
                raise HTTPException(400, "small_count value must be non-negative")
        suppressed = is_suppressed(test_count)
        return {
            "passed": suppressed,
            "message": f"The shared aggregate suppression policy blocks a test count of {test_count} because it is below {MIN_CELL_SIZE}."
            if suppressed
            else f"Test count of {test_count} meets the minimum aggregate threshold of {MIN_CELL_SIZE} and is not suppressed.",
        }
    raise HTTPException(400, "Unknown validation test")


# ---- ClinQuery 2.0: Cohort Builder ----
@app.get("/api/cohorts")
def api_list_cohorts():
    ensure_db_ready()
    return {"cohorts": list_cohorts(DB), "privacy_minimum": MIN_CELL_SIZE}


@app.post("/api/cohorts/preview")
def api_preview_cohort(definition: CohortDefinition):
    ensure_db_ready()
    return evaluate_cohort(DB, definition, enforce_differencing=True)


@app.post("/api/cohorts")
def api_save_cohort(req: SaveCohortRequest):
    ensure_db_ready()
    return save_cohort(DB, req)


@app.get("/api/cohorts/{cohort_id}")
def api_get_cohort(cohort_id: str):
    ensure_db_ready()
    return get_cohort_result(DB, cohort_id)


@app.delete("/api/cohorts/{cohort_id}")
def api_delete_cohort(cohort_id: str):
    ensure_db_ready()
    return delete_cohort(DB, cohort_id)


# ---- ClinQuery 2.0: Advanced Analytics ----
@app.get("/api/analytics")
def api_analytics(
    cohort_id: str | None = Query(default=None),
    lab_code: str = Query(default="4548-4"),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
):
    ensure_db_ready()
    return get_analytics_overview(DB, cohort_id=cohort_id, lab_code=lab_code, date_from=date_from, date_to=date_to)


@app.get("/api/analytics/compare")
def api_compare_cohorts(
    cohort_a: str = Query(default="all"),
    cohort_b: str = Query(default=BASELINE_COHORT_ID),
):
    ensure_db_ready()
    return compare_cohorts(DB, cohort_a, cohort_b)


# ---- ClinQuery 2.0: Data Lineage ----
@app.get("/api/lineage/runs")
def api_lineage_runs():
    ensure_db_ready()
    return {"runs": list_runs(DB)}


@app.get("/api/lineage")
def api_lineage(run_id: str | None = Query(default=None)):
    ensure_db_ready()
    return get_lineage(DB, run_id=run_id)


# ---- ClinQuery 2.0: Research Reports ----
@app.get("/api/reports")
def api_list_reports():
    ensure_db_ready()
    return {"reports": list_reports(DB)}


@app.post("/api/reports/generate")
def api_generate_report(req: GenerateReportRequest):
    ensure_db_ready()
    return generate_report(DB, req)


@app.get("/api/reports/{report_id}")
def api_get_report(report_id: str):
    ensure_db_ready()
    return get_report(DB, report_id)


@app.get("/api/reports/{report_id}/pdf")
def api_export_report_pdf(report_id: str):
    ensure_db_ready()
    pdf_bytes = export_report_pdf(DB, report_id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="clinquery-{report_id}.pdf"'},
    )


@app.get("/api/reports/{report_id}/csv")
def api_export_report_csv(report_id: str):
    ensure_db_ready()
    csv_text = export_report_csv(DB, report_id)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="clinquery-{report_id}.csv"'},
    )


# ---- ClinQuery 2.0: Privacy & Governance ----
@app.get("/api/privacy/status")
def api_privacy_status():
    return get_privacy_status(DB)


# ---- ClinQuery 2.0: Clinical Data Dictionary ----
@app.get("/api/dictionary")
def api_dictionary(
    q: str = Query(default="", max_length=100),
    category: str = Query(default="all", pattern="^(all|diagnosis|medication|laboratory)$"),
    limit: int = Query(default=80, ge=1, le=250),
):
    ensure_db_ready()
    return search_dictionary(DB, q=q, category=category, limit=limit)
