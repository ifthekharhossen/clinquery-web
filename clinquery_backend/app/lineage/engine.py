from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from ..db.migrations import connect_db, ensure_migrations
from ..pipeline import research_count
from ..privacy.engine import MIN_CELL_SIZE, is_suppressed


def _build_lineage_from_run(db_path: Path, run_row: dict[str, Any]) -> dict[str, Any]:
    per_file = json.loads(run_row["per_file_json"])
    total_input = int(run_row["total_input_rows"])
    total_accepted = int(run_row["total_accepted_rows"])
    total_rejected = int(run_row["total_rejected_rows"])
    total_dups = int(run_row["total_duplicate_rows"])
    total_missing = int(run_row["total_missing_values"])
    patients_accepted = next((x["accepted_rows"] for x in per_file if x["file"] == "patients.csv"), 0)

    conn = connect_db(db_path)
    try:
        audit_rows = conn.execute(
            "SELECT source_file, reason, COUNT(*) AS cnt FROM audit GROUP BY source_file, reason ORDER BY cnt DESC"
        ).fetchall()
    finally:
        conn.close()

    reasons_by_key: dict[str, list[dict[str, Any]]] = {
        "date": [],
        "fk": [],
        "unit": [],
        "other": [],
    }
    for r in audit_rows:
        item = {"file": r["source_file"], "reason": r["reason"], "rows": int(r["cnt"])}
        lower = r["reason"].lower()
        if "date" in lower:
            reasons_by_key["date"].append(item)
        elif "patient" in lower or "identifier" in lower:
            reasons_by_key["fk"].append(item)
        elif "unit" in lower or "egfr" in lower:
            reasons_by_key["unit"].append(item)
        else:
            reasons_by_key["other"].append(item)

    date_rej = sum(x["rows"] for x in reasons_by_key["date"])
    fk_rej = sum(x["rows"] for x in reasons_by_key["fk"])
    unit_rej = sum(x["rows"] for x in reasons_by_key["unit"])
    other_rej = sum(x["rows"] for x in reasons_by_key["other"])

    baseline_count = research_count(db_path, 5.7)
    baseline_suppressed = is_suppressed(baseline_count)

    after_schema = total_input
    after_date = after_schema - date_rej
    after_fk = after_date - fk_rej
    after_dups = after_fk - total_dups
    after_unit = after_dups - unit_rej - other_rej

    stages = [
        {
            "id": "source_csv",
            "order": 1,
            "name": "Source CSV Files",
            "category": "Input",
            "status": "complete",
            "input_count": total_input,
            "output_count": total_input,
            "rejected_count": 0,
            "duration_ms": None,
            "rules": [
                "Four required CSV files: patients.csv, conditions.csv, medications.csv, observations.csv.",
                "UTF-8 BOM-safe parsing via streaming DictReader.",
            ],
            "rejection_reasons": [],
            "description": "Raw synthetic clinical CSV exports loaded transiently inside a local temp directory.",
        },
        {
            "id": "schema_validation",
            "order": 2,
            "name": "Schema Validation",
            "category": "Validation",
            "status": "complete",
            "input_count": total_input,
            "output_count": after_schema,
            "rejected_count": 0,
            "duration_ms": None,
            "rules": [
                "Verify required column headers across all four CSV files before database mutation.",
                "Reject empty (0-byte) files and mismatched filenames.",
            ],
            "rejection_reasons": [],
            "description": "Header and schema gate prevents malformed uploads from modifying the existing database.",
        },
        {
            "id": "date_validation",
            "order": 3,
            "name": "Date Validation",
            "category": "Validation",
            "status": "complete" if date_rej == 0 else "complete_with_rejections",
            "input_count": after_schema,
            "output_count": after_date,
            "rejected_count": date_rej,
            "duration_ms": None,
            "rules": [
                "Strict ISO-8601 date/timestamp pattern validation.",
                "Calendar dates normalized to YYYY-MM-DD as written; impossible dates (e.g., Feb 31) rejected.",
            ],
            "rejection_reasons": reasons_by_key["date"],
            "description": "Normalizes timestamps to calendar dates and drops impossible or malformed dates.",
        },
        {
            "id": "patient_fk_validation",
            "order": 4,
            "name": "Patient Reference Validation",
            "category": "Validation",
            "status": "complete" if fk_rej == 0 else "complete_with_rejections",
            "input_count": after_date,
            "output_count": after_fk,
            "rejected_count": fk_rej,
            "duration_ms": None,
            "rules": [
                "Every child condition, medication and observation must reference a known patient ID.",
                "Patients missing Id or valid BIRTHDATE are rejected and audited without storing raw IDs.",
            ],
            "rejection_reasons": reasons_by_key["fk"],
            "description": "Enforces referential integrity across all clinical tables prior to storage.",
        },
        {
            "id": "duplicate_detection",
            "order": 5,
            "name": "Duplicate Detection",
            "category": "Quality",
            "status": "complete" if total_dups == 0 else "complete_with_skips",
            "input_count": after_fk,
            "output_count": after_dups,
            "rejected_count": total_dups,
            "duration_ms": None,
            "rules": [
                "SHA-256 fingerprint over all exact source columns skips identical duplicate rows.",
                "Repeated clinical events with distinct encounter/payer/date fields are preserved.",
            ],
            "rejection_reasons": (
                [{"file": f["file"], "reason": "Exact duplicate source rows skipped", "rows": f["duplicate_rows"]}
                 for f in per_file if f["duplicate_rows"] > 0]
            ),
            "description": "Deduplicates exact file-level duplicates while keeping distinct repeated clinical events.",
        },
        {
            "id": "terminology_normalization",
            "order": 6,
            "name": "Terminology Normalization",
            "category": "Normalization",
            "status": "complete",
            "input_count": after_dups,
            "output_count": after_dups,
            "rejected_count": 0,
            "duration_ms": None,
            "rules": [
                "Medication descriptions containing metformin canonicalized to 'metformin'.",
                "Other medication labels whitespace-collapsed and case-folded; clinical codes preserved as written.",
            ],
            "rejection_reasons": [],
            "description": "Standardizes ingredient naming for consistent cohort and analytics grouping.",
        },
        {
            "id": "unit_normalization",
            "order": 7,
            "name": "Unit Normalization",
            "category": "Normalization",
            "status": "complete" if (unit_rej + other_rej) == 0 else "complete_with_rejections",
            "input_count": after_dups,
            "output_count": after_unit,
            "rejected_count": unit_rej + other_rej,
            "duration_ms": None,
            "rules": [
                "Safe conversion: globulin (10834-0) g/dL × 10 → g/L.",
                "Safe equivalence: ALT/AST/ALP (1742-6, 1920-8, 6768-6) [iU]/L → U/L.",
                "Unsafe conversion rejected: eGFR (33914-3) mL/min is not comparable to indexed mL/min/{1.73_m2}.",
            ],
            "rejection_reasons": reasons_by_key["unit"] + reasons_by_key["other"],
            "description": "Applies mathematically equivalent unit conversions and rejects non-comparable laboratory units.",
        },
        {
            "id": "pseudonymization",
            "order": 8,
            "name": "Pseudonymization",
            "category": "Privacy",
            "status": "complete",
            "input_count": patients_accepted,
            "output_count": patients_accepted,
            "rejected_count": 0,
            "duration_ms": None,
            "rules": [
                "HMAC-SHA256 keyed pseudonym with namespace separation (PATIENT-********************).",
                "Names, SSNs, addresses, passports, and original source IDs dropped before database write.",
            ],
            "rejection_reasons": [],
            "description": "Isolates direct identifiers from the analytical SQLite database using a local secret key.",
        },
        {
            "id": "analytical_db",
            "order": 9,
            "name": "Analytical Database",
            "category": "Storage",
            "status": "complete",
            "input_count": total_accepted,
            "output_count": total_accepted,
            "rejected_count": 0,
            "duration_ms": run_row["duration_ms"],
            "rules": [
                "Atomic SQLite WAL transaction with indexed patient, code, unit, and date columns.",
                f"Blank/non-numeric observations tracked in quality metrics ({total_missing:,} values).",
            ],
            "rejection_reasons": [],
            "description": "Stores cleaned, pseudonymized clinical tables alongside aggregate audit and run metadata.",
        },
        {
            "id": "research_query",
            "order": 10,
            "name": "Research Query Engine",
            "category": "Analysis",
            "status": "complete",
            "input_count": patients_accepted,
            "output_count": None if baseline_suppressed else baseline_count,
            "rejected_count": 0,
            "duration_ms": None,
            "rules": [
                "Parameterized SQL templates only; arbitrary SQL is never accepted.",
                "Baseline cohort: age >=18 at first metformin START, T2D 44054006 or exact 'Diabetes', HbA1c >5.7% on later day.",
            ],
            "rejection_reasons": [],
            "description": "Evaluates verified cohorts and analytics strictly over pseudonymized tables.",
        },
        {
            "id": "aggregate_result",
            "order": 11,
            "name": "Privacy-Checked Aggregate Result",
            "category": "Disclosure Control",
            "status": "complete",
            "input_count": None if baseline_suppressed else baseline_count,
            "output_count": None if baseline_suppressed else baseline_count,
            "rejected_count": 0,
            "duration_ms": None,
            "rules": [
                f"Minimum cell-size suppression enforced centrally (threshold: {MIN_CELL_SIZE}).",
                "Zero patient-level identifiers or raw rows returned by any API endpoint.",
            ],
            "rejection_reasons": [],
            "description": "Delivers verified aggregate counts, suppressed cells, and reproducible metadata.",
        },
    ]

    return {
        "run": {
            "run_id": run_row["run_id"],
            "started_at": run_row["started_at"],
            "completed_at": run_row["completed_at"],
            "duration_ms": run_row["duration_ms"],
            "duration_label": (
                f"{run_row['duration_ms'] / 1000:.2f} s"
                if run_row["duration_ms"] is not None
                else "Not recorded (historical import)"
            ),
            "status": run_row["status"],
            "pipeline_version": run_row["pipeline_version"],
            "total_input_rows": total_input,
            "total_accepted_rows": total_accepted,
            "total_rejected_rows": total_rejected,
            "total_duplicate_rows": total_dups,
            "total_missing_values": total_missing,
            "notes": run_row["notes"],
            "files": per_file,
        },
        "stages": stages,
        "edges": [
            {"from": stages[i]["id"], "to": stages[i + 1]["id"]}
            for i in range(len(stages) - 1)
        ],
        "individual_records_exposed": False,
    }


def list_runs(db_path: Path) -> list[dict[str, Any]]:
    ensure_migrations(db_path)
    conn = connect_db(db_path)
    try:
        rows = conn.execute("SELECT * FROM processing_runs ORDER BY started_at DESC").fetchall()
    finally:
        conn.close()
    return [
        {
            "run_id": r["run_id"],
            "started_at": r["started_at"],
            "completed_at": r["completed_at"],
            "duration_ms": r["duration_ms"],
            "duration_label": (
                f"{r['duration_ms'] / 1000:.2f} s" if r["duration_ms"] is not None else "Not recorded"
            ),
            "status": r["status"],
            "pipeline_version": r["pipeline_version"],
            "total_input_rows": r["total_input_rows"],
            "total_accepted_rows": r["total_accepted_rows"],
            "total_rejected_rows": r["total_rejected_rows"],
            "total_duplicate_rows": r["total_duplicate_rows"],
            "total_missing_values": r["total_missing_values"],
            "notes": r["notes"],
            "files": json.loads(r["per_file_json"]),
        }
        for r in rows
    ]


def get_lineage(db_path: Path, run_id: str | None = None) -> dict[str, Any]:
    ensure_migrations(db_path)
    conn = connect_db(db_path)
    try:
        if run_id:
            row = conn.execute("SELECT * FROM processing_runs WHERE run_id = ?", (run_id,)).fetchone()
        else:
            row = conn.execute("SELECT * FROM processing_runs ORDER BY started_at DESC LIMIT 1").fetchone()
    finally:
        conn.close()
    if not row:
        raise HTTPException(404, "No processing run metadata found.")
    return _build_lineage_from_run(db_path, dict(row))
