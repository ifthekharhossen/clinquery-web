from __future__ import annotations

import math
import sqlite3
import statistics
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from ..cohorts.engine import CANONICAL_LAB_UNITS, resolve_cohort_keys
from ..db.migrations import BASELINE_COHORT_ID, connect_db, ensure_migrations
from ..pipeline import day
from ..privacy.engine import (
    MIN_CELL_SIZE,
    apply_complementary_suppression,
    is_suppressed,
)


def _stats_summary(values: list[float]) -> dict[str, float | None]:
    if not values:
        return {"mean": None, "median": None, "min": None, "max": None, "q1": None, "q3": None, "iqr": None}
    s = sorted(values)
    n = len(s)

    def pct(p: float) -> float:
        idx = (n - 1) * p
        lo = math.floor(idx)
        hi = math.ceil(idx)
        if lo == hi:
            return s[lo]
        return s[lo] + (s[hi] - s[lo]) * (idx - lo)

    q1 = pct(0.25)
    q3 = pct(0.75)
    return {
        "mean": round(statistics.fmean(s), 2),
        "median": round(statistics.median(s), 2),
        "min": round(s[0], 2),
        "max": round(s[-1], 2),
        "q1": round(q1, 2),
        "q3": round(q3, 2),
        "iqr": round(q3 - q1, 2),
    }


def _histogram(values: list[float], bins: int = 10) -> list[dict[str, Any]]:
    if not values:
        return []
    lo = min(values)
    hi = max(values)
    if lo == hi:
        return [{"label": f"{lo:.1f}", "low": lo, "high": hi, "count": len(values)}]
    width = (hi - lo) / bins
    edges = [lo + i * width for i in range(bins + 1)]
    counts = [0] * bins
    for v in values:
        idx = int((v - lo) / width) if width > 0 else 0
        if idx >= bins:
            idx = bins - 1
        counts[idx] += 1
    out = []
    for i, cnt in enumerate(counts):
        out.append(
            {
                "label": f"{edges[i]:.1f}–{edges[i + 1]:.1f}",
                "low": round(edges[i], 2),
                "high": round(edges[i + 1], 2),
                "count": cnt,
            }
        )
    return out


def _temp_cohort_filter(conn: sqlite3.Connection, keys: set[str] | None) -> str:
    if keys is None:
        return ""
    conn.execute("CREATE TEMP TABLE IF NOT EXISTS _active_cohort(patient_key TEXT PRIMARY KEY)")
    conn.execute("DELETE FROM _active_cohort")
    conn.executemany("INSERT OR IGNORE INTO _active_cohort(patient_key) VALUES (?)", [(k,) for k in keys])
    return " JOIN _active_cohort _c USING(patient_key) "


def _validate_date_range(date_from: str | None, date_to: str | None) -> tuple[str | None, str | None]:
    df = day(date_from) if date_from else None
    dt = day(date_to) if date_to else None
    if date_from and not df:
        raise HTTPException(400, f"Invalid start date: {date_from}")
    if date_to and not dt:
        raise HTTPException(400, f"Invalid end date: {date_to}")
    if df and dt and df > dt:
        raise HTTPException(400, "Start date cannot be after end date.")
    return df, dt


def get_analytics_overview(
    db_path: Path,
    cohort_id: str | None = None,
    lab_code: str = "4548-4",
    date_from: str | None = None,
    date_to: str | None = None,
) -> dict[str, Any]:
    ensure_migrations(db_path)
    df, dt = _validate_date_range(date_from, date_to)

    cohort_keys: set[str] | None = None
    cohort_label = "All pseudonymized patients"
    if cohort_id and cohort_id != "all":
        cohort_keys, ref_note = resolve_cohort_keys(db_path, cohort_id=cohort_id)
        if len(cohort_keys) > 0 and is_suppressed(len(cohort_keys)):
            raise HTTPException(
                403,
                f"Privacy protection: analytics are suppressed for cohorts with fewer than {MIN_CELL_SIZE} patients.",
            )
        cohort_label = f"Cohort: {cohort_id}" if cohort_id != BASELINE_COHORT_ID else "Challenge Baseline (T2D + Metformin + HbA1c > 5.7%)"
    else:
        ref_note = "latest dataset observation date"

    conn = connect_db(db_path)
    try:
        max_obs_date = conn.execute("SELECT MAX(observation_date) FROM observations").fetchone()[0] or "2021-07-24"
        min_obs_date = conn.execute("SELECT MIN(observation_date) FROM observations").fetchone()[0] or "1911-12-24"
        join_sql = _temp_cohort_filter(conn, cohort_keys)

        # 1. Age distribution (evaluated at max observation date in dataset — never current wall-clock)
        age_rows = conn.execute(
            f"""
            SELECT CAST(strftime('%Y', ?) AS INTEGER) - CAST(strftime('%Y', p.birth_date) AS INTEGER)
                 - (strftime('%m-%d', ?) < strftime('%m-%d', p.birth_date)) AS age
            FROM patients p {join_sql}
            WHERE p.birth_date IS NOT NULL
            """,
            (max_obs_date, max_obs_date),
        ).fetchall()
        ages = [float(r[0]) for r in age_rows if r[0] is not None and 0 <= int(r[0]) <= 125]
        patient_total = len(ages)

        age_bands = [
            ("0–17", 0, 17),
            ("18–29", 18, 29),
            ("30–39", 30, 39),
            ("40–49", 40, 49),
            ("50–59", 50, 59),
            ("60–69", 60, 69),
            ("70–79", 70, 79),
            ("80+", 80, 150),
        ]
        raw_age_dist = [
            {"label": label, "count": sum(1 for a in ages if lo <= a <= hi)}
            for label, lo, hi in age_bands
        ]
        age_dist, age_sup_count = apply_complementary_suppression(raw_age_dist)

        # 2. Top diagnoses (unique patients)
        diag_where = []
        diag_params: list[Any] = []
        if df:
            diag_where.append("c.start_date >= ?")
            diag_params.append(df)
        if dt:
            diag_where.append("c.start_date <= ?")
            diag_params.append(dt)
        diag_where_sql = f"WHERE {' AND '.join(diag_where)}" if diag_where else ""
        diag_rows = conn.execute(
            f"""
            SELECT c.code, c.description, COUNT(DISTINCT c.patient_key) AS cnt, COUNT(*) AS records
            FROM conditions c {join_sql}
            {diag_where_sql}
            GROUP BY c.code, c.description
            ORDER BY cnt DESC
            LIMIT 10
            """,
            diag_params,
        ).fetchall()
        raw_diag = [
            {
                "code": r["code"],
                "label": r["description"],
                "count": int(r["cnt"]),
                "records": int(r["records"]),
            }
            for r in diag_rows
        ]
        top_diagnoses, diag_sup_count = apply_complementary_suppression(raw_diag)

        # 3. Top medications (normalized generic name)
        med_where = []
        med_params: list[Any] = []
        if df:
            med_where.append("m.start_date >= ?")
            med_params.append(df)
        if dt:
            med_where.append("m.start_date <= ?")
            med_params.append(dt)
        med_where_sql = f"WHERE {' AND '.join(med_where)}" if med_where else ""
        med_rows = conn.execute(
            f"""
            SELECT m.generic_name, COUNT(DISTINCT m.patient_key) AS cnt, COUNT(*) AS records
            FROM medications m {join_sql}
            {med_where_sql}
            GROUP BY m.generic_name
            ORDER BY cnt DESC
            LIMIT 10
            """,
            med_params,
        ).fetchall()
        raw_meds = [
            {
                "label": r["generic_name"],
                "count": int(r["cnt"]),
                "records": int(r["records"]),
            }
            for r in med_rows
        ]
        top_medications, med_sup_count = apply_complementary_suppression(raw_meds)

        # 4. Selectable lab distribution (strictly unit-locked!)
        obs_units = conn.execute(
            """
            SELECT unit, COUNT(*) AS cnt, MAX(description) AS desc
            FROM observations
            WHERE code = ? AND value IS NOT NULL
            GROUP BY unit
            ORDER BY cnt DESC
            """,
            (lab_code,),
        ).fetchall()
        canonical_unit = CANONICAL_LAB_UNITS.get(lab_code)
        selected_unit = canonical_unit or (obs_units[0]["unit"] if obs_units else "")
        lab_desc = obs_units[0]["desc"] if obs_units else lab_code

        lab_where = ["o.code = ?", "trim(o.unit) = ?"]
        lab_params: list[Any] = [lab_code, selected_unit]
        if df:
            lab_where.append("o.observation_date >= ?")
            lab_params.append(df)
        if dt:
            lab_where.append("o.observation_date <= ?")
            lab_params.append(dt)
        lab_where_sql = f"WHERE {' AND '.join(lab_where)}"

        lab_all_rows = conn.execute(
            f"SELECT o.value, o.patient_key, o.observation_date FROM observations o {join_sql} {lab_where_sql}",
            lab_params,
        ).fetchall()
        lab_values = [float(r[0]) for r in lab_all_rows if r[0] is not None]
        lab_missing = sum(1 for r in lab_all_rows if r[0] is None)
        lab_patients = len({r[1] for r in lab_all_rows if r[0] is not None})
        lab_sup = is_suppressed(lab_patients)

        if lab_sup:
            lab_dist_bins = []
            lab_stats = _stats_summary([])
            lab_trends = []
        else:
            raw_bins = _histogram(lab_values, bins=10)
            lab_dist_bins, _ = apply_complementary_suppression(raw_bins)
            lab_stats = _stats_summary(lab_values)

            # Observation trend over time (by year, suppressing years with < 10 patients)
            by_year: dict[str, list[float]] = {}
            by_year_pts: dict[str, set[str]] = {}
            for r in lab_all_rows:
                if r[0] is None or not r[2]:
                    continue
                yr = str(r[2])[:4]
                by_year.setdefault(yr, []).append(float(r[0]))
                by_year_pts.setdefault(yr, set()).add(r[1])
            raw_trends = []
            for yr in sorted(by_year.keys()):
                pts_n = len(by_year_pts[yr])
                vals = by_year[yr]
                if is_suppressed(pts_n):
                    raw_trends.append(
                        {
                            "year": yr,
                            "count": None,
                            "patient_count": None,
                            "mean": None,
                            "median": None,
                            "suppressed": True,
                        }
                    )
                else:
                    raw_trends.append(
                        {
                            "year": yr,
                            "count": len(vals),
                            "patient_count": pts_n,
                            "mean": round(statistics.fmean(vals), 2),
                            "median": round(statistics.median(vals), 2),
                            "suppressed": False,
                        }
                    )
            # Keep last 15 years with data for clean visual readability
            lab_trends = raw_trends[-15:]

        # 5. Overall observation volume trend by year (always unit-agnostic event count)
        ov_where = []
        ov_params: list[Any] = []
        if df:
            ov_where.append("o.observation_date >= ?")
            ov_params.append(df)
        if dt:
            ov_where.append("o.observation_date <= ?")
            ov_params.append(dt)
        ov_where_sql = f"WHERE {' AND '.join(ov_where)}" if ov_where else ""
        yr_rows = conn.execute(
            f"""
            SELECT substr(o.observation_date, 1, 4) AS yr,
                   COUNT(*) AS obs_count,
                   COUNT(DISTINCT o.patient_key) AS pt_count
            FROM observations o {join_sql}
            {ov_where_sql}
            GROUP BY yr
            ORDER BY yr
            """,
            ov_params,
        ).fetchall()
        raw_volume = [
            {"label": r["yr"], "count": int(r["pt_count"]), "observations": int(r["obs_count"])}
            for r in yr_rows[-15:]
            if r["yr"]
        ]
        volume_trend, _ = apply_complementary_suppression(raw_volume)

        # 6. Data completeness summary from pipeline_stats
        pstats = conn.execute("SELECT * FROM pipeline_stats ORDER BY source_file").fetchall()
        completeness = [
            {
                "file": r["source_file"],
                "input_rows": int(r["input_rows"]),
                "accepted_rows": int(r["accepted_rows"]),
                "rejected_rows": int(r["rejected_rows"]),
                "duplicate_rows": int(r["duplicate_rows"]),
                "missing_values": int(r["missing_values"]),
                "acceptance_rate": round(100.0 * r["accepted_rows"] / r["input_rows"], 2) if r["input_rows"] else 0.0,
            }
            for r in pstats
        ]

        # 7. Available numeric lab codes for dropdown selector (top 15, always pinning active lab_code & HbA1c 4548-4)
        available_labs = [
            {"code": r["code"], "description": r["desc"] or r["code"], "unit": r["unit"], "count": int(r["cnt"])}
            for r in conn.execute(
                """
                SELECT code, unit, COUNT(*) AS cnt, MAX(description) AS desc
                FROM observations
                WHERE value IS NOT NULL AND trim(unit) != ''
                GROUP BY code, unit
                HAVING COUNT(DISTINCT patient_key) >= ?
                ORDER BY CASE WHEN code = '4548-4' THEN 0 WHEN code = ? THEN 1 ELSE 2 END, cnt DESC
                LIMIT 20
                """,
                (MIN_CELL_SIZE, lab_code),
            ).fetchall()
        ]
    finally:
        conn.close()

    return {
        "cohort_id": cohort_id or "all",
        "cohort_label": cohort_label,
        "date_bounds": {"min": min_obs_date, "max": max_obs_date},
        "applied_filters": {"date_from": df, "date_to": dt, "lab_code": lab_code, "lab_unit": selected_unit},
        "sample_size": {
            "patients": None if is_suppressed(patient_total) else patient_total,
            "suppressed": is_suppressed(patient_total),
            "display_value": f"<{MIN_CELL_SIZE}" if is_suppressed(patient_total) else f"{patient_total:,}",
        },
        "age_summary": {
            "reference_date": max_obs_date,
            "reference_note": f"Patient ages computed at latest dataset observation date ({max_obs_date}), except baseline cohort evaluations which use first metformin start date.",
            "stats": _stats_summary(ages) if not is_suppressed(patient_total) else _stats_summary([]),
            "distribution": age_dist,
            "suppressed_bins": age_sup_count,
        },
        "top_diagnoses": {
            "items": top_diagnoses,
            "suppressed_count": diag_sup_count,
        },
        "top_medications": {
            "items": top_medications,
            "suppressed_count": med_sup_count,
        },
        "selected_lab": {
            "code": lab_code,
            "description": lab_desc,
            "unit": selected_unit,
            "available_units": [r["unit"] for r in obs_units],
            "sample_observations": None if lab_sup else len(lab_values),
            "sample_patients": None if lab_sup else lab_patients,
            "missing_numeric_count": lab_missing,
            "suppressed": lab_sup,
            "stats": lab_stats,
            "histogram": lab_dist_bins,
            "trend_by_year": lab_trends,
            "unit_safety_note": f"Locked strictly to single unit '{selected_unit or 'none'}'. Incompatible measurement units are never mixed.",
        },
        "observation_volume_trend": volume_trend,
        "data_completeness": completeness,
        "available_labs": available_labs,
        "privacy_minimum": MIN_CELL_SIZE,
        "statistical_notes": [
            "All values are observational aggregates computed from synthetic data. No causal relationships are implied.",
            "Mean and median are reported separately because skewed lab distributions can pull the mean away from the median.",
            "Primary (<10) and complementary cell suppression are enforced server-side to reduce subtraction risk.",
        ],
    }


def compare_cohorts(db_path: Path, cohort_a_id: str, cohort_b_id: str) -> dict[str, Any]:
    ensure_migrations(db_path)

    def summarize(cid: str) -> dict[str, Any]:
        keys, _ = resolve_cohort_keys(db_path, cohort_id=None if cid == "all" else cid)
        n = len(keys)
        if is_suppressed(n):
            return {
                "cohort_id": cid,
                "label": "All Patients" if cid == "all" else cid,
                "patient_count": None,
                "suppressed": True,
                "display_value": f"<{MIN_CELL_SIZE}",
                "age": _stats_summary([]),
                "hba1c": _stats_summary([]),
                "hba1c_unit": "%",
                "hba1c_patients": None,
            }
        conn = connect_db(db_path)
        try:
            max_obs = conn.execute("SELECT MAX(observation_date) FROM observations").fetchone()[0] or "2021-07-24"
            join_sql = _temp_cohort_filter(conn, keys if cid != "all" else None)
            ages = [
                float(r[0])
                for r in conn.execute(
                    f"""
                    SELECT CAST(strftime('%Y', ?) AS INTEGER) - CAST(strftime('%Y', p.birth_date) AS INTEGER)
                         - (strftime('%m-%d', ?) < strftime('%m-%d', p.birth_date))
                    FROM patients p {join_sql}
                    WHERE p.birth_date IS NOT NULL
                    """,
                    (max_obs, max_obs),
                ).fetchall()
                if r[0] is not None and 0 <= int(r[0]) <= 125
            ]
            hba_rows = conn.execute(
                f"""
                SELECT o.value, o.patient_key
                FROM observations o {join_sql}
                WHERE o.code = '4548-4' AND trim(o.unit) = '%' AND o.value IS NOT NULL
                """
            ).fetchall()
            hba_vals = [float(r[0]) for r in hba_rows]
            hba_pts = len({r[1] for r in hba_rows})
            label = "All Pseudonymized Patients" if cid == "all" else (
                "Challenge Baseline (T2D + Metformin + HbA1c > 5.7%)" if cid == BASELINE_COHORT_ID else cid
            )
            if cid not in ("all", BASELINE_COHORT_ID):
                row = conn.execute("SELECT name FROM saved_cohorts WHERE id = ?", (cid,)).fetchone()
                if row:
                    label = row["name"]
        finally:
            conn.close()
        hba_sup = is_suppressed(hba_pts)
        return {
            "cohort_id": cid,
            "label": label,
            "patient_count": n,
            "suppressed": False,
            "display_value": f"{n:,}",
            "age": _stats_summary(ages),
            "hba1c": _stats_summary([]) if hba_sup else _stats_summary(hba_vals),
            "hba1c_unit": "%",
            "hba1c_patients": None if hba_sup else hba_pts,
            "hba1c_suppressed": hba_sup,
        }

    return {
        "cohort_a": summarize(cohort_a_id),
        "cohort_b": summarize(cohort_b_id),
        "privacy_minimum": MIN_CELL_SIZE,
        "note": "Descriptive observational comparison only; no statistical significance or causation is asserted. Cohorts with <10 patients are suppressed.",
    }
