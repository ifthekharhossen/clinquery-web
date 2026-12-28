from __future__ import annotations

import csv
import io
import json
import uuid
from pathlib import Path
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel, Field

from ..analytics.engine import get_analytics_overview
from ..cohorts.engine import get_cohort_result
from ..db.migrations import BASELINE_COHORT_ID, connect_db, ensure_migrations, utc_now
from ..lineage.engine import list_runs
from ..privacy.engine import DISCLOSURE_MODEL, MIN_CELL_SIZE, record_privacy_event
from .pdf import render_report_pdf


class GenerateReportRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=140)
    research_question: str = Field(
        default="How many patients aged 18 or over when they started metformin, with type 2 diabetes, had at least one HbA1c above 5.7% after their first metformin date?",
        max_length=500,
    )
    report_type: str = Field(default="cohort_summary", pattern="^(cohort_summary|baseline_challenge|data_quality)$")
    cohort_id: str | None = Field(default=BASELINE_COHORT_ID)
    user_notes: str = Field(default="", max_length=1500)


def _csv_safe(val: Any) -> str:
    s = "" if val is None else str(val)
    if s and s[0] in ("=", "+", "-", "@"):
        return "'" + s
    return s


def generate_report(db_path: Path, req: GenerateReportRequest) -> dict[str, Any]:
    ensure_migrations(db_path)
    runs = list_runs(db_path)
    if not runs:
        raise HTTPException(503, "Dataset has not been processed.")
    active_run = runs[0]

    cohort_id = req.cohort_id or BASELINE_COHORT_ID
    cohort_res = get_cohort_result(db_path, cohort_id)
    analytics_res = get_analytics_overview(
        db_path,
        cohort_id=None if cohort_res.get("suppressed") else cohort_id,
        lab_code="4548-4",
    )

    # Extract criteria honestly from cohort definition
    inclusion: list[str] = cohort_res.get("criteria_summary", [])
    exclusion: list[str] = []
    if cohort_id != BASELINE_COHORT_ID:
        incl_clean = [c for c in inclusion if not c.startswith("EXCLUDE:")]
        excl_clean = [c.replace("EXCLUDE: ", "", 1) for c in inclusion if c.startswith("EXCLUDE:")]
        inclusion, exclusion = incl_clean, excl_clean

    generated_at = utc_now()
    rid = f"rpt-{uuid.uuid4().hex[:10]}"

    snapshot = {
        "report_id": rid,
        "title": req.title.strip(),
        "report_type": req.report_type,
        "research_question": req.research_question.strip(),
        "generated_at": generated_at,
        "dataset_description": "Synthetic longitudinal clinical dataset (patients.csv, conditions.csv, medications.csv, observations.csv) stored locally as HMAC-pseudonymized SQLite tables.",
        "dataset": {
            "run_id": active_run["run_id"],
            "pipeline_version": active_run["pipeline_version"],
            "total_input_rows": active_run["total_input_rows"],
            "total_accepted_rows": active_run["total_accepted_rows"],
            "total_rejected_rows": active_run["total_rejected_rows"],
            "total_duplicate_rows": active_run["total_duplicate_rows"],
            "total_missing_values": active_run["total_missing_values"],
            "files": active_run["files"],
        },
        "cohort": {
            "cohort_id": cohort_id,
            "is_baseline": bool(cohort_res.get("is_baseline")),
            "count": cohort_res.get("count"),
            "suppressed": bool(cohort_res.get("suppressed")),
            "display_value": cohort_res.get("display_value"),
            "attrition": cohort_res.get("attrition", []),
        },
        "inclusion_criteria": inclusion,
        "exclusion_criteria": exclusion,
        "methodology": (
            "CSV inputs were validated for required headers, strict ISO calendar dates, and foreign-key "
            "patient references prior to atomic SQLite loading. Exact source-row duplicates were skipped. "
            "Non-comparable eGFR mL/min rows were rejected. Patient IDs were replaced with keyed HMAC-SHA256 "
            "pseudonyms. All analytics and cohort counts passed through the centralized privacy engine."
        ),
        "statistical_summaries": {
            f"Age (years, ref {analytics_res['age_summary']['reference_date']})": analytics_res["age_summary"]["stats"],
            f"HbA1c ({analytics_res['selected_lab']['unit']})": analytics_res["selected_lab"]["stats"],
        },
        "charts": {
            "age_distribution": analytics_res["age_summary"]["distribution"],
            "hba1c_histogram": analytics_res["selected_lab"]["histogram"],
        },
        "privacy": {
            "minimum_cell_size": MIN_CELL_SIZE,
            "complementary_suppression": True,
            "disclosure_model": DISCLOSURE_MODEL,
            "individual_records_exported": False,
        },
        "limitations": [
            "SYNTHETIC DATA DEMONSTRATION: Findings illustrate pipeline correctness only and are not clinically validated.",
            "Observational aggregates do not establish causal inference.",
            "Pseudonymization and cell suppression (k >= 10) do not provide formal differential privacy guarantees.",
            "Missing or non-numeric observation values are excluded from numeric distributions.",
        ],
        "user_notes": req.user_notes.strip(),
    }

    conn = connect_db(db_path)
    try:
        conn.execute(
            """
            INSERT INTO generated_reports(
                id, title, research_question, report_type, cohort_id, run_id,
                config_json, snapshot_json, status, user_notes, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rid,
                req.title.strip(),
                req.research_question.strip(),
                req.report_type,
                cohort_id,
                active_run["run_id"],
                json.dumps(req.model_dump()),
                json.dumps(snapshot),
                "completed",
                req.user_notes.strip(),
                generated_at,
            ),
        )
        conn.commit()
    finally:
        conn.close()

    record_privacy_event(
        db_path,
        event_type="report_generated",
        endpoint="/api/reports/generate",
        risk_level="low",
        detail=f"Reproducible aggregate report '{rid}' generated ({req.report_type}, no patient-level records).",
    )
    return {"id": rid, "status": "completed", "created_at": generated_at, "snapshot": snapshot}


def list_reports(db_path: Path) -> list[dict[str, Any]]:
    ensure_migrations(db_path)
    conn = connect_db(db_path)
    try:
        rows = conn.execute(
            "SELECT id, title, research_question, report_type, cohort_id, run_id, status, created_at, snapshot_json FROM generated_reports ORDER BY created_at DESC"
        ).fetchall()
    finally:
        conn.close()
    out = []
    for r in rows:
        snap = json.loads(r["snapshot_json"])
        out.append(
            {
                "id": r["id"],
                "title": r["title"],
                "research_question": r["research_question"],
                "report_type": r["report_type"],
                "cohort_id": r["cohort_id"],
                "run_id": r["run_id"],
                "status": r["status"],
                "cohort_display_value": snap.get("cohort", {}).get("display_value", "N/A"),
                "created_at": r["created_at"],
            }
        )
    return out


def get_report(db_path: Path, report_id: str) -> dict[str, Any]:
    ensure_migrations(db_path)
    conn = connect_db(db_path)
    try:
        row = conn.execute("SELECT * FROM generated_reports WHERE id = ?", (report_id,)).fetchone()
    finally:
        conn.close()
    if not row:
        raise HTTPException(404, f"Report '{report_id}' not found.")
    return {
        "id": row["id"],
        "title": row["title"],
        "research_question": row["research_question"],
        "report_type": row["report_type"],
        "cohort_id": row["cohort_id"],
        "run_id": row["run_id"],
        "status": row["status"],
        "user_notes": row["user_notes"],
        "created_at": row["created_at"],
        "config": json.loads(row["config_json"]),
        "snapshot": json.loads(row["snapshot_json"]),
    }


def export_report_csv(db_path: Path, report_id: str) -> str:
    rep = get_report(db_path, report_id)
    snap = rep["snapshot"]
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["section", "metric", "value", "note"])
    w.writerow(["metadata", "report_id", _csv_safe(snap["report_id"]), "Synthetic demonstration only"])
    w.writerow(["metadata", "title", _csv_safe(snap["title"]), ""])
    w.writerow(["metadata", "generated_at", _csv_safe(snap["generated_at"]), ""])
    w.writerow(["metadata", "run_id", _csv_safe(snap["dataset"]["run_id"]), ""])
    w.writerow(["cohort", "aggregate_count", _csv_safe(snap["cohort"]["display_value"]), f"privacy_minimum={MIN_CELL_SIZE}"])
    for step in snap["cohort"].get("attrition", []):
        w.writerow(["attrition", _csv_safe(step["label"]), _csv_safe(step["display_value"]), f"step={step['step']}"])
    for f in snap["dataset"].get("files", []):
        w.writerow(["data_quality", _csv_safe(f["file"]), f["accepted_rows"], f"input={f['input_rows']};rejected={f['rejected_rows']};duplicates={f['duplicate_rows']};missing={f['missing_values']}"])
    for name, s in snap.get("statistical_summaries", {}).items():
        w.writerow(["statistics", _csv_safe(name), _csv_safe(s.get("median")), f"mean={s.get('mean')};q1={s.get('q1')};q3={s.get('q3')};min={s.get('min')};max={s.get('max')}"])
    return buf.getvalue()


def export_report_pdf(db_path: Path, report_id: str) -> bytes:
    rep = get_report(db_path, report_id)
    return render_report_pdf(rep["snapshot"])
