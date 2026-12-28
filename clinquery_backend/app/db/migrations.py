from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

BASELINE_COHORT_ID = "baseline-t2d-metformin-hba1c"
LATEST_SCHEMA_VERSION = 2


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def connect_db(db_path: Path, readonly: bool = False) -> sqlite3.Connection:
    if readonly:
        uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
        conn = sqlite3.connect(uri, uri=True, timeout=15)
    else:
        conn = sqlite3.connect(db_path, timeout=30)
    conn.row_factory = sqlite3.Row
    return conn


def get_schema_version(conn: sqlite3.Connection) -> int:
    exists = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'"
    ).fetchone()
    if not exists:
        return 0
    row = conn.execute("SELECT MAX(version) FROM schema_migrations").fetchone()
    return int(row[0] or 0) if row else 0


def ensure_migrations(db_path: Path) -> int:
    """Safely apply additive v2 schema migrations and indexes without touching existing clinical rows."""
    if not db_path.is_file() or db_path.stat().st_size == 0:
        return 0
    conn = connect_db(db_path)
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            )
            """
        )
        current = get_schema_version(conn)
        if current < 1:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS patients(patient_key TEXT PRIMARY KEY, birth_date TEXT);
                CREATE TABLE IF NOT EXISTS conditions(patient_key TEXT, start_date TEXT, code TEXT, description TEXT);
                CREATE TABLE IF NOT EXISTS medications(patient_key TEXT, start_date TEXT, generic_name TEXT, code TEXT);
                CREATE TABLE IF NOT EXISTS observations(patient_key TEXT, observation_date TEXT, code TEXT, value REAL, unit TEXT, description TEXT);
                CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, source_file TEXT, row_number INTEGER, reason TEXT);
                CREATE TABLE IF NOT EXISTS pipeline_stats(source_file TEXT PRIMARY KEY, input_rows INTEGER, accepted_rows INTEGER, rejected_rows INTEGER, duplicate_rows INTEGER, missing_values INTEGER);
                CREATE TABLE IF NOT EXISTS query_history(fingerprint TEXT PRIMARY KEY, created_at TEXT NOT NULL);
                """
            )
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)",
                (1, "baseline_v1_tables", utc_now()),
            )
            current = 1

        if current < 2:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS processing_runs (
                    run_id TEXT PRIMARY KEY,
                    started_at TEXT NOT NULL,
                    completed_at TEXT,
                    duration_ms INTEGER,
                    status TEXT NOT NULL,
                    total_input_rows INTEGER NOT NULL,
                    total_accepted_rows INTEGER NOT NULL,
                    total_rejected_rows INTEGER NOT NULL,
                    total_duplicate_rows INTEGER NOT NULL,
                    total_missing_values INTEGER NOT NULL,
                    pipeline_version TEXT NOT NULL,
                    per_file_json TEXT NOT NULL,
                    notes TEXT
                );

                CREATE TABLE IF NOT EXISTS saved_cohorts (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL,
                    definition_json TEXT NOT NULL,
                    last_count INTEGER,
                    last_suppressed INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    is_baseline INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS privacy_audit_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    endpoint TEXT NOT NULL,
                    query_fingerprint TEXT,
                    result_suppressed INTEGER NOT NULL DEFAULT 0,
                    risk_level TEXT NOT NULL,
                    detail TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS query_ledger (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    fingerprint TEXT NOT NULL,
                    cohort_signature TEXT NOT NULL,
                    query_kind TEXT NOT NULL,
                    count_value INTEGER,
                    suppressed INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS generated_reports (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    research_question TEXT NOT NULL,
                    report_type TEXT NOT NULL,
                    cohort_id TEXT,
                    run_id TEXT,
                    config_json TEXT NOT NULL,
                    snapshot_json TEXT NOT NULL,
                    status TEXT NOT NULL,
                    user_notes TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_conditions_patient ON conditions(patient_key);
                CREATE INDEX IF NOT EXISTS idx_conditions_code ON conditions(code);
                CREATE INDEX IF NOT EXISTS idx_conditions_date ON conditions(start_date);
                CREATE INDEX IF NOT EXISTS idx_medications_patient ON medications(patient_key);
                CREATE INDEX IF NOT EXISTS idx_medications_generic ON medications(generic_name);
                CREATE INDEX IF NOT EXISTS idx_medications_code ON medications(code);
                CREATE INDEX IF NOT EXISTS idx_medications_date ON medications(start_date);
                CREATE INDEX IF NOT EXISTS idx_observations_patient ON observations(patient_key);
                CREATE INDEX IF NOT EXISTS idx_observations_code_unit ON observations(code, unit);
                CREATE INDEX IF NOT EXISTS idx_observations_date ON observations(observation_date);
                CREATE INDEX IF NOT EXISTS idx_audit_file_reason ON audit(source_file, reason);
                CREATE INDEX IF NOT EXISTS idx_privacy_log_ts ON privacy_audit_log(timestamp DESC);
                CREATE INDEX IF NOT EXISTS idx_query_ledger_ts ON query_ledger(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_reports_ts ON generated_reports(created_at DESC);
                """
            )
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)",
                (2, "clinquery_v2_platform_tables_and_indexes", utc_now()),
            )
            current = 2

        # Seed a single honest baseline run record if pipeline_stats is populated and no runs exist.
        stats_rows = conn.execute("SELECT * FROM pipeline_stats ORDER BY source_file").fetchall()
        run_count = conn.execute("SELECT COUNT(*) FROM processing_runs").fetchone()[0]
        if stats_rows and run_count == 0:
            per_file = [
                {
                    "file": r["source_file"],
                    "input_rows": r["input_rows"],
                    "accepted_rows": r["accepted_rows"],
                    "rejected_rows": r["rejected_rows"],
                    "duplicate_rows": r["duplicate_rows"],
                    "missing_values": r["missing_values"],
                }
                for r in stats_rows
            ]
            now = utc_now()
            conn.execute(
                """
                INSERT INTO processing_runs(
                    run_id, started_at, completed_at, duration_ms, status,
                    total_input_rows, total_accepted_rows, total_rejected_rows,
                    total_duplicate_rows, total_missing_values, pipeline_version,
                    per_file_json, notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "run-baseline-verified",
                    now,
                    now,
                    None,
                    "complete",
                    sum(x["input_rows"] for x in per_file),
                    sum(x["accepted_rows"] for x in per_file),
                    sum(x["rejected_rows"] for x in per_file),
                    sum(x["duplicate_rows"] for x in per_file),
                    sum(x["missing_values"] for x in per_file),
                    "1.1.0",
                    json.dumps(per_file),
                    "Baseline dataset ingested prior to ClinQuery 2.0 timing instrumentation; processing duration was not recorded for this historical run.",
                ),
            )

        # Ensure locked baseline challenge cohort definition exists (count computed live, never hardcoded).
        if stats_rows:
            baseline_def = {
                "logic": "AND",
                "is_baseline_locked": True,
                "inclusion": [
                    {
                        "type": "age_range",
                        "label": "Age >= 18 on first metformin START date",
                        "min_age": 18,
                        "max_age": None,
                        "relative_to": "first_metformin_start",
                    },
                    {
                        "type": "diagnosis",
                        "label": "Type 2 diabetes (44054006 or exact 'Diabetes')",
                        "code": "44054006",
                        "description": "Diabetes",
                        "exact_description": True,
                    },
                    {
                        "type": "medication",
                        "label": "Metformin (earliest START date)",
                        "name": "metformin",
                    },
                    {
                        "type": "lab_test",
                        "label": "HbA1c (4548-4) > 5.7% on a later calendar day",
                        "code": "4548-4",
                        "operator": ">",
                        "value": 5.7,
                        "unit": "%",
                        "after_medication": "metformin",
                    },
                ],
                "exclusion": [],
            }
            existing_baseline = conn.execute(
                "SELECT id FROM saved_cohorts WHERE id = ?", (BASELINE_COHORT_ID,)
            ).fetchone()
            if not existing_baseline:
                now = utc_now()
                conn.execute(
                    """
                    INSERT INTO saved_cohorts(
                        id, name, description, definition_json,
                        last_count, last_suppressed, created_at, updated_at, is_baseline
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                    """,
                    (
                        BASELINE_COHORT_ID,
                        "Challenge Baseline: T2D + Metformin + HbA1c > 5.7%",
                        "Locked reference cohort implementing the verified challenge query definition (age >= 18 at first metformin start, SNOMED 44054006 or exact 'Diabetes', HbA1c LOINC 4548-4 > 5.7% on a later calendar day).",
                        json.dumps(baseline_def),
                        None,
                        0,
                        now,
                        now,
                    ),
                )

        conn.commit()
        return current
    finally:
        conn.close()
