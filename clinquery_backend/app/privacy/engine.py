from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path
from typing import Any

from fastapi import HTTPException

from ..db.migrations import connect_db, ensure_migrations, utc_now

MIN_CELL_SIZE = 10
MAX_CUSTOM_QUERIES_PER_HOUR = 60
DISCLOSURE_MODEL = "Aggregate disclosure control (minimum cell-size suppression, complementary suppression, and differencing-risk checks). Not formal differential privacy."


def is_suppressed(count: int, minimum: int = MIN_CELL_SIZE) -> bool:
    return 0 < count < minimum


def format_suppressed_value(count: int, minimum: int = MIN_CELL_SIZE) -> tuple[int | None, bool, str]:
    """Suppress non-zero counts strictly below minimum. Zero is exact only when requested for non-identifying checks."""
    if is_suppressed(count, minimum):
        return None, True, f"<{minimum} (suppressed)"
    return count, False, str(count)


def apply_complementary_suppression(
    rows: list[dict[str, Any]],
    count_key: str = "count",
    minimum: int = MIN_CELL_SIZE,
) -> tuple[list[dict[str, Any]], int]:
    """Apply primary cell suppression (<minimum) and complementary suppression on the next smallest non-zero bucket.

    If exactly one non-zero cell is suppressed, suppressing the second-smallest non-zero cell
    prevents exact subtraction against a published table total.
    """
    result = [dict(r) for r in rows]
    primary_indices = [
        i for i, r in enumerate(result) if is_suppressed(int(r.get(count_key) or 0), minimum)
    ]
    suppressed_indices = set(primary_indices)

    if len(primary_indices) == 1:
        candidates = [
            (int(r.get(count_key) or 0), i)
            for i, r in enumerate(result)
            if i not in suppressed_indices and int(r.get(count_key) or 0) >= minimum
        ]
        if candidates:
            candidates.sort(key=lambda item: item[0])
            suppressed_indices.add(candidates[0][1])

    for i, r in enumerate(result):
        raw_val = int(r.get(count_key) or 0)
        if i in suppressed_indices:
            r[count_key] = None
            r["suppressed"] = True
            r["suppression_reason"] = (
                "primary_small_cell" if i in primary_indices else "complementary_suppression"
            )
            r["display_value"] = f"<{minimum}" if i in primary_indices else "Suppressed"
        else:
            r["suppressed"] = False
            r["suppression_reason"] = None
            r["display_value"] = f"{raw_val:,}"

    return result, len(suppressed_indices)


def fingerprint_query(kind: str, payload: dict[str, Any]) -> str:
    canonical = json.dumps({"kind": kind, "payload": payload}, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]


def record_privacy_event(
    db_path: Path,
    event_type: str,
    endpoint: str,
    risk_level: str,
    detail: str,
    query_fingerprint: str | None = None,
    result_suppressed: bool = False,
) -> None:
    if not db_path.is_file() or db_path.stat().st_size == 0:
        return
    try:
        conn = connect_db(db_path)
        try:
            conn.execute(
                """
                INSERT INTO privacy_audit_log(
                    timestamp, event_type, endpoint, query_fingerprint,
                    result_suppressed, risk_level, detail
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (utc_now(), event_type, endpoint, query_fingerprint, 1 if result_suppressed else 0, risk_level, detail),
            )
            conn.commit()
        finally:
            conn.close()
    except sqlite3.Error:
        # Never fail a privacy block if audit logging encounters a read-only/locked DB.
        pass


def record_query_ledger(
    db_path: Path,
    fingerprint: str,
    cohort_signature: str,
    query_kind: str,
    count_value: int | None,
    suppressed: bool,
) -> None:
    if not db_path.is_file() or db_path.stat().st_size == 0:
        return
    try:
        conn = connect_db(db_path)
        try:
            conn.execute(
                """
                INSERT INTO query_ledger(
                    fingerprint, cohort_signature, query_kind, count_value, suppressed, created_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (fingerprint, cohort_signature, query_kind, count_value, 1 if suppressed else 0, utc_now()),
            )
            conn.execute(
                "INSERT OR REPLACE INTO query_history(fingerprint, created_at) VALUES (?, ?)",
                (fingerprint, utc_now()),
            )
            conn.commit()
        finally:
            conn.close()
    except sqlite3.Error:
        pass


def enforce_rate_limit(db_path: Path, endpoint: str, max_per_hour: int = MAX_CUSTOM_QUERIES_PER_HOUR) -> None:
    if not db_path.is_file() or db_path.stat().st_size == 0:
        return
    conn = connect_db(db_path)
    try:
        recent = conn.execute(
            "SELECT COUNT(*) FROM query_ledger WHERE datetime(created_at) >= datetime('now', '-1 hour')"
        ).fetchone()[0]
    except sqlite3.Error:
        recent = 0
    finally:
        conn.close()
    if recent >= max_per_hour:
        record_privacy_event(
            db_path,
            event_type="rate_limit_triggered",
            endpoint=endpoint,
            risk_level="high",
            detail=f"Custom query budget exceeded ({recent}/{max_per_hour} queries in the last hour).",
            result_suppressed=True,
        )
        raise HTTPException(
            429,
            f"Query rate limit reached ({max_per_hour} queries/hour). Wait before running additional aggregate queries.",
        )


def _signature_tokens(sig: str) -> set[str]:
    return {tok for tok in (sig or "").split("|") if tok}


def check_differencing_risk(
    db_path: Path,
    fingerprint: str,
    cohort_signature: str,
    candidate_count: int,
    endpoint: str,
) -> dict[str, Any] | None:
    """Detect non-identical recent custom queries whose cohort count differs by 1..9 patients.

    Exact repeats of the same query fingerprint are permitted. If a distinct query yields a
    count delta strictly between 1 and MIN_CELL_SIZE-1 relative to a recent custom query sharing
    the same, subset, or superset criteria tokens, it is flagged and blocked to mitigate
    differencing inference (e.g., querying `T2D + Metformin` then `T2D + Metformin + HbA1c > 5.7`).
    """
    if not db_path.is_file() or db_path.stat().st_size == 0:
        return None
    conn = connect_db(db_path)
    try:
        rows = conn.execute(
            """
            SELECT fingerprint, cohort_signature, count_value, created_at
            FROM query_ledger
            WHERE query_kind = 'custom_cohort'
              AND count_value IS NOT NULL
              AND fingerprint != ?
              AND datetime(created_at) >= datetime('now', '-24 hours')
            ORDER BY id DESC
            LIMIT 50
            """,
            (fingerprint,),
        ).fetchall()
    except sqlite3.Error:
        rows = []
    finally:
        conn.close()

    cand_tokens = _signature_tokens(cohort_signature)
    for r in rows:
        prev_count = int(r["count_value"])
        delta = abs(candidate_count - prev_count)
        if 0 < delta < MIN_CELL_SIZE:
            prev_tokens = _signature_tokens(str(r["cohort_signature"]))
            related = (
                r["cohort_signature"] == cohort_signature
                or (cand_tokens and prev_tokens and (cand_tokens.issubset(prev_tokens) or prev_tokens.issubset(cand_tokens)))
            )
            if related:
                detail = (
                    "Blocked due to differencing risk: result differs by fewer than 10 patients "
                    "from a recent overlapping query."
                )
                record_privacy_event(
                    db_path,
                    event_type="differencing_risk_blocked",
                    endpoint=endpoint,
                    query_fingerprint=fingerprint,
                    result_suppressed=True,
                    risk_level="high",
                    detail=detail,
                )
                return {"blocked": True, "reason": "differencing_risk", "message": detail}
    return None


def enforce_aggregate_count(
    db_path: Path,
    count: int,
    endpoint: str,
    query_fingerprint: str,
    cohort_signature: str,
    query_kind: str,
    allow_differencing_check: bool = False,
) -> dict[str, Any]:
    """Central privacy gate for single-number aggregate counts."""
    if is_suppressed(count):
        record_privacy_event(
            db_path,
            event_type="small_count_suppressed",
            endpoint=endpoint,
            query_fingerprint=query_fingerprint,
            result_suppressed=True,
            risk_level="medium",
            detail=f"Aggregate count below minimum threshold ({MIN_CELL_SIZE}) was suppressed.",
        )
        record_query_ledger(db_path, query_fingerprint, cohort_signature, query_kind, None, True)
        raise HTTPException(
            403,
            f"Privacy protection: aggregate counts below {MIN_CELL_SIZE} are suppressed.",
        )

    if allow_differencing_check and count > 0:
        diff_block = check_differencing_risk(db_path, query_fingerprint, cohort_signature, count, endpoint)
        if diff_block:
            raise HTTPException(403, diff_block["message"])

    record_privacy_event(
        db_path,
        event_type="aggregate_query_executed",
        endpoint=endpoint,
        query_fingerprint=query_fingerprint,
        result_suppressed=False,
        risk_level="low",
        detail=f"Approved aggregate query ({query_kind}) returned a compliant count >= {MIN_CELL_SIZE} (or exact 0).",
    )
    record_query_ledger(db_path, query_fingerprint, cohort_signature, query_kind, count, False)
    return {
        "count": count,
        "suppressed": False,
        "privacy_minimum": MIN_CELL_SIZE,
        "disclosure_model": DISCLOSURE_MODEL,
    }


def get_privacy_status(db_path: Path) -> dict[str, Any]:
    ensure_migrations(db_path)
    total_queries = 0
    recent_queries = 0
    suppressed_events = 0
    differencing_blocks = 0
    recent_events: list[dict[str, Any]] = []
    if db_path.is_file() and db_path.stat().st_size > 0:
        conn = connect_db(db_path)
        try:
            total_queries = conn.execute("SELECT COUNT(*) FROM query_ledger").fetchone()[0]
            recent_queries = conn.execute(
                "SELECT COUNT(*) FROM query_ledger WHERE datetime(created_at) >= datetime('now', '-1 hour')"
            ).fetchone()[0]
            suppressed_events = conn.execute(
                "SELECT COUNT(*) FROM privacy_audit_log WHERE result_suppressed = 1"
            ).fetchone()[0]
            differencing_blocks = conn.execute(
                "SELECT COUNT(*) FROM privacy_audit_log WHERE event_type = 'differencing_risk_blocked'"
            ).fetchone()[0]
            rows = conn.execute(
                """
                SELECT id, timestamp, event_type, endpoint, query_fingerprint, result_suppressed, risk_level, detail
                FROM privacy_audit_log
                ORDER BY id DESC
                LIMIT 50
                """
            ).fetchall()
            recent_events = [
                {
                    "id": r["id"],
                    "timestamp": r["timestamp"],
                    "event_type": r["event_type"],
                    "endpoint": r["endpoint"],
                    "query_fingerprint": r["query_fingerprint"],
                    "result_suppressed": bool(r["result_suppressed"]),
                    "risk_level": r["risk_level"],
                    "detail": r["detail"],
                }
                for r in rows
            ]
        finally:
            conn.close()

    return {
        "minimum_cell_size": MIN_CELL_SIZE,
        "complementary_suppression_enabled": True,
        "differencing_check_enabled": True,
        "rate_limit_per_hour": MAX_CUSTOM_QUERIES_PER_HOUR,
        "differential_privacy_enabled": False,
        "disclosure_model": DISCLOSURE_MODEL,
        "authentication_status": "Not configured (single-device local research workspace)",
        "direct_identifiers_stored": False,
        "pseudonymization_method": "HMAC-SHA256 with local secret key (namespace-separated)",
        "patient_level_endpoints_exposed": False,
        "arbitrary_sql_enabled": False,
        "query_metrics": {
            "total_logged_queries": total_queries,
            "queries_last_hour": recent_queries,
            "remaining_hourly_budget": max(0, MAX_CUSTOM_QUERIES_PER_HOUR - recent_queries),
            "suppressed_events": suppressed_events,
            "differencing_blocks": differencing_blocks,
        },
        "controls": [
            {"id": "pseudonymization", "name": "Keyed HMAC Pseudonymization", "status": "Active", "detail": "Source IDs, names, SSNs, addresses and passports never enter SQLite."},
            {"id": "min_cell_size", "name": "Minimum Cell-Size Suppression", "status": "Active", "detail": f"Aggregate counts strictly between 1 and {MIN_CELL_SIZE - 1} are suppressed centrally."},
            {"id": "complementary_suppression", "name": "Complementary Suppression", "status": "Active", "detail": "Histograms and breakdowns suppress a secondary cell when a single cell is < 10 to prevent subtraction."},
            {"id": "differencing_checks", "name": "Differencing-Risk Monitoring", "status": "Active", "detail": "Recent custom cohort queries in the same family with count delta 1–9 are blocked."},
            {"id": "query_templates", "name": "Parameterized Query Templates", "status": "Active", "detail": "Arbitrary SQL is never accepted; all queries use allowlisted fields and operators."},
            {"id": "rate_limiting", "name": "Query Rate Limit", "status": "Active", "detail": f"Up to {MAX_CUSTOM_QUERIES_PER_HOUR} aggregate queries logged per rolling hour."},
            {"id": "differential_privacy", "name": "Formal Differential Privacy", "status": "Not Implemented", "detail": "No Laplace/Gaussian noise mechanism or epsilon-delta budget is claimed in this prototype."},
            {"id": "authentication", "name": "Multi-User Auth & RBAC", "status": "Not Implemented", "detail": "Designed for local single-researcher use; add IdP/RBAC before institutional deployment."},
        ],
        "limitations": [
            "Pseudonymization is not full anonymization; linked longitudinal events can still pose re-identification risk if released at row level.",
            "Minimum-count suppression and heuristic differencing checks reduce disclosure risk but do not provide mathematical guarantees of formal differential privacy.",
            "This prototype does not implement authentication, role-based access control, TLS, or encryption at rest.",
            "Use strictly with synthetic or properly de-identified sandbox datasets.",
        ],
        "recent_events": recent_events,
    }
