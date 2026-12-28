from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from ..db.migrations import connect_db, ensure_migrations
from ..privacy.engine import MIN_CELL_SIZE, is_suppressed

UNIT_CONVERSION_RULES = [
    {
        "code": "10834-0",
        "lab_name": "Globulin [Mass/volume] in Serum by calculation",
        "source_unit": "g/dL",
        "target_unit": "g/L",
        "factor": "× 10",
        "status": "Supported",
        "rationale": "Mathematically exact mass-volume scaling (1 g/dL = 10 g/L).",
    },
    {
        "code": "1742-6",
        "lab_name": "Alanine aminotransferase (ALT)",
        "source_unit": "[iU]/L",
        "target_unit": "U/L",
        "factor": "1 : 1",
        "status": "Supported",
        "rationale": "Equivalent UCUM notation for enzyme activity units per liter.",
    },
    {
        "code": "1920-8",
        "lab_name": "Aspartate aminotransferase (AST)",
        "source_unit": "[iU]/L",
        "target_unit": "U/L",
        "factor": "1 : 1",
        "status": "Supported",
        "rationale": "Equivalent UCUM notation for enzyme activity units per liter.",
    },
    {
        "code": "6768-6",
        "lab_name": "Alkaline phosphatase (ALP)",
        "source_unit": "[iU]/L",
        "target_unit": "U/L",
        "factor": "1 : 1",
        "status": "Supported",
        "rationale": "Equivalent UCUM notation for enzyme activity units per liter.",
    },
    {
        "code": "33914-3",
        "lab_name": "eGFR (CKD-EPI indexed)",
        "source_unit": "mL/min",
        "target_unit": "mL/min/{1.73_m2}",
        "factor": "None (Rejected)",
        "status": "Rejected (Unsafe)",
        "rationale": "Absolute mL/min cannot be converted to body-surface-area-indexed mL/min/1.73 m² without patient BSA context.",
    },
    {
        "code": "4548-4",
        "lab_name": "Hemoglobin A1c/Hemoglobin.total in Blood",
        "source_unit": "mmol/mol",
        "target_unit": "%",
        "factor": "Not enabled",
        "status": "Rejected in Query",
        "rationale": "The verified challenge query requires HbA1c strictly reported in NGSP % units.",
    },
]

CONVERSION_BY_CODE = {r["code"]: r for r in UNIT_CONVERSION_RULES}


def _suppressed_count(val: int) -> dict[str, Any]:
    sup = is_suppressed(val)
    return {
        "patient_count": None if sup else val,
        "suppressed": sup,
        "display_patients": f"<{MIN_CELL_SIZE}" if sup else f"{val:,}",
    }


def search_dictionary(
    db_path: Path,
    q: str = "",
    category: str = "all",
    limit: int = 80,
) -> dict[str, Any]:
    ensure_migrations(db_path)
    limit = max(1, min(limit, 250))
    needle = q.strip().lower()
    entries: list[dict[str, Any]] = []

    conn = connect_db(db_path)
    try:
        if category in ("all", "diagnosis"):
            like = f"%{needle}%"
            rows = conn.execute(
                """
                SELECT code, description, COUNT(*) AS record_count, COUNT(DISTINCT patient_key) AS patient_count
                FROM conditions
                WHERE (? = '' OR lower(code) LIKE ? OR lower(description) LIKE ?)
                GROUP BY code, description
                ORDER BY patient_count DESC, record_count DESC
                LIMIT ?
                """,
                (needle, like, like, limit),
            ).fetchall()
            for r in rows:
                code = r["code"] or ""
                desc = r["description"] or ""
                is_snomed_like = bool(re.fullmatch(r"\d{5,18}", code))
                sup = _suppressed_count(int(r["patient_count"]))
                entries.append(
                    {
                        "category": "diagnosis",
                        "code": code or "Unmapped",
                        "vocabulary": "SNOMED-CT (source code)" if is_snomed_like else "Unmapped / source label",
                        "original_description": desc or "Unknown",
                        "normalized_description": desc.strip() if desc else "Unknown",
                        "units": None,
                        "conversion_rule": None,
                        "record_count": int(r["record_count"]),
                        **sup,
                        "normalization_rule": "Preserved as written from conditions.csv; matched by exact code or exact case-insensitive label in baseline query.",
                    }
                )

        if category in ("all", "medication"):
            like = f"%{needle}%"
            rows = conn.execute(
                """
                SELECT code, generic_name, COUNT(*) AS record_count, COUNT(DISTINCT patient_key) AS patient_count
                FROM medications
                WHERE (? = '' OR lower(code) LIKE ? OR lower(generic_name) LIKE ?)
                GROUP BY code, generic_name
                ORDER BY patient_count DESC, record_count DESC
                LIMIT ?
                """,
                (needle, like, like, limit),
            ).fetchall()
            for r in rows:
                code = r["code"] or ""
                gname = r["generic_name"] or ""
                is_metformin = gname == "metformin"
                sup = _suppressed_count(int(r["patient_count"]))
                entries.append(
                    {
                        "category": "medication",
                        "code": code or "Unmapped",
                        "vocabulary": "RxNorm (source code)" if re.fullmatch(r"\d{2,12}", code) else "Unmapped / source label",
                        "original_description": "Metformin-containing product (source descriptions canonicalized)" if is_metformin else gname,
                        "normalized_description": gname or "Unknown",
                        "units": None,
                        "conversion_rule": None,
                        "record_count": int(r["record_count"]),
                        **sup,
                        "normalization_rule": (
                            "Canonicalized via regex '\\bmetformin\\b' to generic ingredient 'metformin'."
                            if is_metformin
                            else "Whitespace-collapsed and case-folded; full RxNorm vocabulary mapping is future work."
                        ),
                    }
                )

        if category in ("all", "laboratory"):
            like = f"%{needle}%"
            rows = conn.execute(
                """
                SELECT code, description, unit,
                       COUNT(*) AS record_count,
                       COUNT(DISTINCT patient_key) AS patient_count,
                       SUM(CASE WHEN value IS NOT NULL THEN 1 ELSE 0 END) AS numeric_count,
                       SUM(CASE WHEN value IS NULL THEN 1 ELSE 0 END) AS missing_numeric_count
                FROM observations
                WHERE (? = '' OR lower(code) LIKE ? OR lower(description) LIKE ? OR lower(unit) LIKE ?)
                GROUP BY code, description, unit
                ORDER BY patient_count DESC, record_count DESC
                LIMIT ?
                """,
                (needle, like, like, like, limit),
            ).fetchall()
            for r in rows:
                code = r["code"] or ""
                desc = r["description"] or ""
                unit = r["unit"] or ""
                conv = CONVERSION_BY_CODE.get(code)
                sup = _suppressed_count(int(r["patient_count"]))
                entries.append(
                    {
                        "category": "laboratory",
                        "code": code or "Unmapped",
                        "vocabulary": "LOINC (source code)" if re.fullmatch(r"\d{1,6}-\d", code) else "Unmapped / source label",
                        "original_description": desc or "Unknown",
                        "normalized_description": desc.strip() if desc else "Unknown",
                        "units": unit or "(none)",
                        "numeric_count": int(r["numeric_count"] or 0),
                        "missing_numeric_count": int(r["missing_numeric_count"] or 0),
                        "conversion_rule": (
                            f"{conv['source_unit']} → {conv['target_unit']} ({conv['status']})"
                            if conv
                            else "No automatic conversion configured"
                        ),
                        "record_count": int(r["record_count"]),
                        **sup,
                        "normalization_rule": (
                            conv["rationale"]
                            if conv
                            else "Unit preserved as written; incompatible units are never silently mixed."
                        ),
                    }
                )
    finally:
        conn.close()

    # Summary totals across entire imported vocabulary
    conn = connect_db(db_path)
    try:
        summary = {
            "unique_diagnoses": conn.execute("SELECT COUNT(DISTINCT code) FROM conditions").fetchone()[0],
            "unique_medications": conn.execute("SELECT COUNT(DISTINCT generic_name) FROM medications").fetchone()[0],
            "unique_lab_codes": conn.execute("SELECT COUNT(DISTINCT code) FROM observations").fetchone()[0],
            "supported_conversions": sum(1 for r in UNIT_CONVERSION_RULES if r["status"] == "Supported"),
            "blocked_conversions": sum(1 for r in UNIT_CONVERSION_RULES if r["status"] != "Supported"),
        }
    finally:
        conn.close()

    return {
        "query": q,
        "category": category,
        "returned": len(entries),
        "summary": summary,
        "entries": entries,
        "unit_conversions": UNIT_CONVERSION_RULES,
        "note": "Terminology is extracted strictly from the imported synthetic dataset. Unrecognized codes are labeled Unmapped and never guessed.",
    }
