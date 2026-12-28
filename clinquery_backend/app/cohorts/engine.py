from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import date
from pathlib import Path
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, field_validator

from ..db.migrations import BASELINE_COHORT_ID, connect_db, ensure_migrations, utc_now
from ..pipeline import day, research_count
from ..privacy.engine import (
    MIN_CELL_SIZE,
    check_differencing_risk,
    enforce_rate_limit,
    fingerprint_query,
    is_suppressed,
    record_privacy_event,
    record_query_ledger,
)

ALLOWED_OPERATORS = {">", ">=", "<", "<=", "="}
CANONICAL_LAB_UNITS = {
    "4548-4": "%",
    "33914-3": "mL/min/{1.73_m2}",
    "10834-0": "g/L",
    "1742-6": "U/L",
    "1920-8": "U/L",
    "6768-6": "U/L",
}


class CohortCriterion(BaseModel):
    type: Literal[
        "age_range",
        "diagnosis",
        "medication",
        "lab_test",
        "observation_date_range",
    ]
    label: str | None = None
    # Age criteria
    min_age: int | None = Field(default=None, ge=0, le=130)
    max_age: int | None = Field(default=None, ge=0, le=130)
    # Diagnosis criteria
    code: str | None = Field(default=None, max_length=64)
    description: str | None = Field(default=None, max_length=200)
    exact_description: bool = False
    # Medication criteria
    name: str | None = Field(default=None, max_length=200)
    start_date_from: str | None = None
    start_date_to: str | None = None
    # Lab criteria
    operator: Literal[">", ">=", "<", "<=", "="] | None = ">"
    value: float | None = Field(default=None, ge=-10000, le=100000)
    unit: str | None = Field(default=None, max_length=40)
    date_from: str | None = None
    date_to: str | None = None
    after_medication: str | None = Field(default=None, max_length=200)

    @field_validator("start_date_from", "start_date_to", "date_from", "date_to")
    @classmethod
    def check_date(cls, v: str | None) -> str | None:
        if v is None or v.strip() == "":
            return None
        parsed = day(v)
        if not parsed:
            raise ValueError(f"Invalid or impossible calendar date: {v}")
        return parsed


class CohortDefinition(BaseModel):
    logic: Literal["AND", "OR"] = "AND"
    inclusion: list[CohortCriterion] = Field(default_factory=list, max_length=12)
    exclusion: list[CohortCriterion] = Field(default_factory=list, max_length=8)


class SaveCohortRequest(BaseModel):
    name: str = Field(..., min_length=3, max_length=120)
    description: str = Field(default="", max_length=500)
    definition: CohortDefinition


def _get_reference_date(conn: sqlite3.Connection) -> str:
    row = conn.execute("SELECT MAX(observation_date) FROM observations").fetchone()
    if row and row[0]:
        return str(row[0])
    return date.today().isoformat()


def _criterion_summary(c: CohortCriterion) -> str:
    if c.label:
        return c.label
    if c.type == "age_range":
        if c.min_age is not None and c.max_age is not None:
            return f"Age {c.min_age}–{c.max_age} years"
        if c.min_age is not None:
            return f"Age >= {c.min_age} years"
        if c.max_age is not None:
            return f"Age <= {c.max_age} years"
        return "Any age"
    if c.type == "diagnosis":
        parts = []
        if c.code:
            parts.append(f"code {c.code}")
        if c.description:
            parts.append(f"description {'=' if c.exact_description else 'contains'} '{c.description}'")
        return "Diagnosis: " + (" OR ".join(parts) if parts else "any")
    if c.type == "medication":
        base = f"Medication contains '{c.name or ''}'"
        if c.start_date_from or c.start_date_to:
            base += f" (start {c.start_date_from or 'any'} to {c.start_date_to or 'any'})"
        return base
    if c.type == "lab_test":
        unit = f" {c.unit}" if c.unit else ""
        val = f" {c.operator or '>'} {c.value}{unit}" if c.value is not None else (unit or "")
        tail = f" after first {c.after_medication}" if c.after_medication else ""
        return f"Lab {c.code or 'any'}{val}{tail}"
    return f"Observation date {c.date_from or 'any'} to {c.date_to or 'any'}"


def _build_criterion_sql(c: CohortCriterion, ref_date: str) -> tuple[str, list[Any]]:
    """Build strictly parameterized SQL returning DISTINCT patient_key rows for one criterion."""
    if c.type == "age_range":
        clauses = ["birth_date IS NOT NULL"]
        params: list[Any] = []
        age_expr = (
            "(CAST(strftime('%Y', ?) AS INTEGER) - CAST(strftime('%Y', birth_date) AS INTEGER)"
            " - (strftime('%m-%d', ?) < strftime('%m-%d', birth_date)))"
        )
        if c.min_age is not None and c.max_age is not None and c.min_age > c.max_age:
            raise HTTPException(400, "Age range minimum cannot exceed maximum.")
        if c.min_age is not None:
            clauses.append(f"{age_expr} >= ?")
            params.extend([ref_date, ref_date, c.min_age])
        if c.max_age is not None:
            clauses.append(f"{age_expr} <= ?")
            params.extend([ref_date, ref_date, c.max_age])
        return f"SELECT patient_key FROM patients WHERE {' AND '.join(clauses)}", params

    if c.type == "diagnosis":
        if not (c.code and c.code.strip()) and not (c.description and c.description.strip()):
            raise HTTPException(400, "Diagnosis criterion requires a code or description.")
        sub_clauses = []
        params = []
        if c.code and c.code.strip():
            sub_clauses.append("code = ?")
            params.append(c.code.strip())
        if c.description and c.description.strip():
            if c.exact_description:
                sub_clauses.append("lower(trim(description)) = lower(trim(?))")
                params.append(c.description.strip())
            else:
                sub_clauses.append("lower(description) LIKE lower(?)")
                params.append(f"%{c.description.strip()}%")
        return f"SELECT DISTINCT patient_key FROM conditions WHERE {' OR '.join(sub_clauses)}", params

    if c.type == "medication":
        if not (c.name and c.name.strip()) and not (c.code and c.code.strip()):
            raise HTTPException(400, "Medication criterion requires a medication name or code.")
        clauses = []
        params = []
        if c.name and c.name.strip():
            clauses.append("lower(generic_name) LIKE lower(?)")
            params.append(f"%{c.name.strip()}%")
        if c.code and c.code.strip():
            clauses.append("code = ?")
            params.append(c.code.strip())
        if c.start_date_from:
            clauses.append("start_date >= ?")
            params.append(c.start_date_from)
        if c.start_date_to:
            clauses.append("start_date <= ?")
            params.append(c.start_date_to)
        return f"SELECT DISTINCT patient_key FROM medications WHERE {' AND '.join(clauses)}", params

    if c.type == "lab_test":
        if not (c.code and c.code.strip()):
            raise HTTPException(400, "Laboratory criterion requires a LOINC code.")
        code = c.code.strip()
        expected_unit = CANONICAL_LAB_UNITS.get(code)
        req_unit = (c.unit or "").strip()
        if expected_unit and req_unit and req_unit != expected_unit:
            raise HTTPException(
                400,
                f"Incompatible unit '{req_unit}' for LOINC {code}. Required canonical unit is '{expected_unit}'.",
            )
        effective_unit = req_unit or expected_unit
        clauses = ["o.code = ?"]
        params = [code]
        if effective_unit:
            clauses.append("trim(o.unit) = ?")
            params.append(effective_unit)
        if c.value is not None:
            op = c.operator or ">"
            if op not in ALLOWED_OPERATORS:
                raise HTTPException(400, f"Unsupported operator: {op}")
            clauses.append(f"o.value IS NOT NULL AND o.value {op} ?")
            params.append(c.value)
        if c.date_from:
            clauses.append("o.observation_date >= ?")
            params.append(c.date_from)
        if c.date_to:
            clauses.append("o.observation_date <= ?")
            params.append(c.date_to)
        if c.after_medication and c.after_medication.strip():
            sql = (
                "SELECT DISTINCT o.patient_key FROM observations o "
                "JOIN (SELECT patient_key, MIN(start_date) AS first_date FROM medications "
                "WHERE lower(generic_name) LIKE lower(?) GROUP BY patient_key) m "
                "ON o.patient_key = m.patient_key "
                f"WHERE {' AND '.join(clauses)} AND o.observation_date > m.first_date"
            )
            return sql, [f"%{c.after_medication.strip()}%", *params]
        return f"SELECT DISTINCT o.patient_key FROM observations o WHERE {' AND '.join(clauses)}", params

    if c.type == "observation_date_range":
        if not c.date_from and not c.date_to:
            raise HTTPException(400, "Observation date range requires a start or end date.")
        if c.date_from and c.date_to and c.date_from > c.date_to:
            raise HTTPException(400, "Start date cannot be after end date.")
        clauses = []
        params = []
        if c.date_from:
            clauses.append("observation_date >= ?")
            params.append(c.date_from)
        if c.date_to:
            clauses.append("observation_date <= ?")
            params.append(c.date_to)
        return f"SELECT DISTINCT patient_key FROM observations WHERE {' AND '.join(clauses)}", params

    raise HTTPException(400, f"Unsupported criterion type: {c.type}")


def resolve_cohort_keys(db_path: Path, definition: CohortDefinition | None = None, cohort_id: str | None = None) -> tuple[set[str], str]:
    """Internal helper returning pseudonymized keys ONLY inside backend analytics/cohort SQL logic.

    These keys are NEVER returned by any API endpoint.
    """
    conn = connect_db(db_path)
    try:
        ref_date = _get_reference_date(conn)
        if cohort_id == BASELINE_COHORT_ID:
            q = """
            WITH diabetes AS (
               SELECT DISTINCT patient_key FROM conditions
               WHERE code='44054006' OR lower(trim(description))='diabetes'
            ), first_metformin AS (
               SELECT patient_key, MIN(start_date) AS first_date FROM medications
               WHERE lower(generic_name) LIKE '%metformin%' GROUP BY patient_key
            ), eligible_age AS (
               SELECT f.patient_key, f.first_date, p.birth_date,
               CAST(strftime('%Y',f.first_date) AS INTEGER)-CAST(strftime('%Y',p.birth_date) AS INTEGER)
               - (strftime('%m-%d',f.first_date)<strftime('%m-%d',p.birth_date)) AS age_at_start
               FROM first_metformin f JOIN patients p USING(patient_key)
               JOIN diabetes d USING(patient_key)
            )
            SELECT DISTINCT e.patient_key FROM eligible_age e JOIN observations o USING(patient_key)
            WHERE e.age_at_start>=18 AND o.code='4548-4' AND trim(o.unit)='%'
            AND o.value>5.7 AND o.observation_date>e.first_date
            """
            keys = {r[0] for r in conn.execute(q).fetchall()}
            return keys, "first metformin START date (challenge baseline)"

        if cohort_id and definition is None:
            row = conn.execute("SELECT definition_json FROM saved_cohorts WHERE id = ?", (cohort_id,)).fetchone()
            if not row:
                raise HTTPException(404, f"Cohort '{cohort_id}' not found.")
            definition = CohortDefinition.model_validate(json.loads(row["definition_json"]))

        if definition is None or (not definition.inclusion and not definition.exclusion):
            keys = {r[0] for r in conn.execute("SELECT patient_key FROM patients").fetchall()}
            return keys, ref_date

        all_patients = {r[0] for r in conn.execute("SELECT patient_key FROM patients").fetchall()}
        if not definition.inclusion:
            selected = set(all_patients)
        else:
            sets: list[set[str]] = []
            for crit in definition.inclusion:
                sql, params = _build_criterion_sql(crit, ref_date)
                sets.append({r[0] for r in conn.execute(sql, params).fetchall()})
            if definition.logic == "OR":
                selected = set().union(*sets)
            else:
                selected = set.intersection(*sets)

        for crit in definition.exclusion:
            sql, params = _build_criterion_sql(crit, ref_date)
            excl = {r[0] for r in conn.execute(sql, params).fetchall()}
            selected -= excl

        return selected, ref_date
    finally:
        conn.close()


def _format_step(step: int, label: str, count: int) -> dict[str, Any]:
    sup = is_suppressed(count)
    return {
        "step": step,
        "label": label,
        "count": None if sup else count,
        "suppressed": sup,
        "display_value": f"<{MIN_CELL_SIZE}" if sup else f"{count:,}",
    }


def _baseline_attrition(db_path: Path) -> dict[str, Any]:
    conn = connect_db(db_path)
    try:
        total = conn.execute("SELECT COUNT(*) FROM patients").fetchone()[0]
        diab = conn.execute(
            "SELECT COUNT(DISTINCT patient_key) FROM conditions WHERE code='44054006' OR lower(trim(description))='diabetes'"
        ).fetchone()[0]
        met_diab = conn.execute(
            """
            WITH d AS (SELECT DISTINCT patient_key FROM conditions WHERE code='44054006' OR lower(trim(description))='diabetes'),
                 m AS (SELECT patient_key, MIN(start_date) AS fd FROM medications WHERE lower(generic_name) LIKE '%metformin%' GROUP BY patient_key)
            SELECT COUNT(*) FROM m JOIN d USING(patient_key)
            """
        ).fetchone()[0]
        adult_met_diab = conn.execute(
            """
            WITH d AS (SELECT DISTINCT patient_key FROM conditions WHERE code='44054006' OR lower(trim(description))='diabetes'),
                 m AS (SELECT patient_key, MIN(start_date) AS fd FROM medications WHERE lower(generic_name) LIKE '%metformin%' GROUP BY patient_key)
            SELECT COUNT(*) FROM m JOIN d USING(patient_key) JOIN patients p USING(patient_key)
            WHERE (CAST(strftime('%Y',m.fd) AS INTEGER)-CAST(strftime('%Y',p.birth_date) AS INTEGER)
                  -(strftime('%m-%d',m.fd)<strftime('%m-%d',p.birth_date))) >= 18
            """
        ).fetchone()[0]
    finally:
        conn.close()
    final_count = research_count(db_path, 5.7)
    steps = [
        _format_step(1, "All pseudonymized patients in dataset", total),
        _format_step(2, "Type 2 diabetes (44054006 or exact 'Diabetes')", diab),
        _format_step(3, "With metformin prescription", met_diab),
        _format_step(4, "Age >= 18 on first metformin START date", adult_met_diab),
        _format_step(5, "HbA1c (4548-4) > 5.7% on a later calendar day", final_count),
    ]
    sup = is_suppressed(final_count)
    return {
        "cohort_id": BASELINE_COHORT_ID,
        "is_baseline": True,
        "count": None if sup else final_count,
        "suppressed": sup,
        "display_value": f"<{MIN_CELL_SIZE}" if sup else f"{final_count:,}",
        "privacy_minimum": MIN_CELL_SIZE,
        "reference_date_note": "Age is evaluated on each patient's earliest metformin START date (challenge baseline specification).",
        "attrition": steps,
        "individual_records_returned": False,
        "criteria_summary": [
            "Type 2 diabetes (SNOMED 44054006 or exact 'Diabetes')",
            "Metformin (earliest START date)",
            "Age >= 18 on first metformin START date",
            "HbA1c (LOINC 4548-4) > 5.7% on a later calendar day",
        ],
    }


def evaluate_cohort(db_path: Path, definition: CohortDefinition, enforce_differencing: bool = True) -> dict[str, Any]:
    ensure_migrations(db_path)
    enforce_rate_limit(db_path, "/api/cohorts/preview")

    conn = connect_db(db_path)
    try:
        ref_date = _get_reference_date(conn)
        total_patients = conn.execute("SELECT COUNT(*) FROM patients").fetchone()[0]
        attrition = [_format_step(1, "All pseudonymized patients in dataset", total_patients)]

        if not definition.inclusion:
            running = {r[0] for r in conn.execute("SELECT patient_key FROM patients").fetchall()}
        else:
            running = set()
            for idx, crit in enumerate(definition.inclusion):
                sql, params = _build_criterion_sql(crit, ref_date)
                matched = {r[0] for r in conn.execute(sql, params).fetchall()}
                if idx == 0:
                    running = matched
                elif definition.logic == "OR":
                    running = running | matched
                else:
                    running = running & matched
                prefix = "Include (OR)" if (idx > 0 and definition.logic == "OR") else "Include"
                attrition.append(_format_step(len(attrition) + 1, f"{prefix}: {_criterion_summary(crit)}", len(running)))

        for crit in definition.exclusion:
            sql, params = _build_criterion_sql(crit, ref_date)
            excluded = {r[0] for r in conn.execute(sql, params).fetchall()}
            running -= excluded
            attrition.append(_format_step(len(attrition) + 1, f"Exclude: {_criterion_summary(crit)}", len(running)))
    finally:
        conn.close()

    final_count = len(running)
    sig_parts = sorted(
        f"{c.type}:{c.code or ''}:{c.name or ''}:{c.unit or ''}"
        for c in (*definition.inclusion, *definition.exclusion)
    )
    cohort_signature = "|".join(sig_parts) or "all_patients"
    fp = fingerprint_query("custom_cohort", definition.model_dump())

    if is_suppressed(final_count):
        record_privacy_event(
            db_path,
            event_type="cohort_suppressed",
            endpoint="/api/cohorts/preview",
            query_fingerprint=fp,
            result_suppressed=True,
            risk_level="medium",
            detail=f"Custom cohort returned < {MIN_CELL_SIZE} patients and was suppressed.",
        )
        record_query_ledger(db_path, fp, cohort_signature, "custom_cohort", None, True)
        return {
            "count": None,
            "suppressed": True,
            "display_value": f"<{MIN_CELL_SIZE}",
            "privacy_minimum": MIN_CELL_SIZE,
            "differencing_blocked": False,
            "message": f"Privacy protection: cohort count is below {MIN_CELL_SIZE} and has been suppressed.",
            "reference_date_note": f"Standalone age filters use the latest dataset observation date ({ref_date}).",
            "attrition": attrition,
            "criteria_summary": [_criterion_summary(c) for c in definition.inclusion]
            + [f"EXCLUDE: {_criterion_summary(c)}" for c in definition.exclusion],
            "individual_records_returned": False,
        }

    if enforce_differencing and final_count > 0:
        diff = check_differencing_risk(db_path, fp, cohort_signature, final_count, "/api/cohorts/preview")
        if diff:
            raise HTTPException(403, diff["message"])

    record_privacy_event(
        db_path,
        event_type="cohort_evaluated",
        endpoint="/api/cohorts/preview",
        query_fingerprint=fp,
        result_suppressed=False,
        risk_level="low",
        detail=f"Validated custom cohort evaluated via parameterized template (logic={definition.logic}).",
    )
    record_query_ledger(db_path, fp, cohort_signature, "custom_cohort", final_count, False)

    return {
        "count": final_count,
        "suppressed": False,
        "display_value": f"{final_count:,}",
        "privacy_minimum": MIN_CELL_SIZE,
        "differencing_blocked": False,
        "message": "Aggregate cohort size verified under centralized disclosure controls.",
        "reference_date_note": f"Standalone age filters use the latest dataset observation date ({ref_date}).",
        "attrition": attrition,
        "criteria_summary": [_criterion_summary(c) for c in definition.inclusion]
        + [f"EXCLUDE: {_criterion_summary(c)}" for c in definition.exclusion],
        "individual_records_returned": False,
    }


def list_cohorts(db_path: Path) -> list[dict[str, Any]]:
    ensure_migrations(db_path)
    conn = connect_db(db_path)
    try:
        rows = conn.execute(
            "SELECT * FROM saved_cohorts ORDER BY is_baseline DESC, updated_at DESC"
        ).fetchall()
    finally:
        conn.close()

    baseline_live_count = research_count(db_path, 5.7)
    out = []
    for r in rows:
        is_base = bool(r["is_baseline"])
        raw_count = baseline_live_count if is_base else r["last_count"]
        sup = bool(r["last_suppressed"]) if not is_base else is_suppressed(baseline_live_count)
        out.append(
            {
                "id": r["id"],
                "name": r["name"],
                "description": r["description"],
                "definition": json.loads(r["definition_json"]),
                "last_count": None if sup else raw_count,
                "suppressed": sup,
                "display_value": (f"<{MIN_CELL_SIZE}" if sup else (f"{raw_count:,}" if raw_count is not None else "Not run")),
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
                "is_baseline": is_base,
            }
        )
    return out


def get_cohort_result(db_path: Path, cohort_id: str) -> dict[str, Any]:
    ensure_migrations(db_path)
    if cohort_id == BASELINE_COHORT_ID:
        return _baseline_attrition(db_path)
    conn = connect_db(db_path)
    try:
        row = conn.execute("SELECT * FROM saved_cohorts WHERE id = ?", (cohort_id,)).fetchone()
    finally:
        conn.close()
    if not row:
        raise HTTPException(404, f"Cohort '{cohort_id}' not found.")
    definition = CohortDefinition.model_validate(json.loads(row["definition_json"]))
    res = evaluate_cohort(db_path, definition, enforce_differencing=False)
    res["cohort_id"] = cohort_id
    res["name"] = row["name"]
    res["is_baseline"] = False
    return res


def save_cohort(db_path: Path, req: SaveCohortRequest) -> dict[str, Any]:
    ensure_migrations(db_path)
    eval_res = evaluate_cohort(db_path, req.definition, enforce_differencing=False)
    cid = f"cohort-{uuid.uuid4().hex[:10]}"
    now = utc_now()
    conn = connect_db(db_path)
    try:
        conn.execute(
            """
            INSERT INTO saved_cohorts(
                id, name, description, definition_json, last_count,
                last_suppressed, created_at, updated_at, is_baseline
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
            """,
            (
                cid,
                req.name.strip(),
                req.description.strip(),
                json.dumps(req.definition.model_dump()),
                eval_res["count"],
                1 if eval_res["suppressed"] else 0,
                now,
                now,
            ),
        )
        conn.commit()
    finally:
        conn.close()
    return {
        "id": cid,
        "name": req.name.strip(),
        "description": req.description.strip(),
        "definition": req.definition.model_dump(),
        "last_count": eval_res["count"],
        "suppressed": eval_res["suppressed"],
        "display_value": eval_res["display_value"],
        "created_at": now,
        "updated_at": now,
        "is_baseline": False,
        "attrition": eval_res["attrition"],
    }


def delete_cohort(db_path: Path, cohort_id: str) -> dict[str, str]:
    ensure_migrations(db_path)
    if cohort_id == BASELINE_COHORT_ID:
        raise HTTPException(400, "The locked challenge baseline cohort cannot be deleted.")
    conn = connect_db(db_path)
    try:
        cur = conn.execute("DELETE FROM saved_cohorts WHERE id = ? AND is_baseline = 0", (cohort_id,))
        conn.commit()
        if cur.rowcount == 0:
            raise HTTPException(404, f"Cohort '{cohort_id}' not found.")
    finally:
        conn.close()
    return {"status": "deleted", "id": cohort_id}
