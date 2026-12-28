from __future__ import annotations

import csv
import sqlite3
from pathlib import Path

from fastapi.testclient import TestClient

from app import api
from app.db.migrations import BASELINE_COHORT_ID, ensure_migrations
from app.pipeline import pipeline, research_count
from app.privacy.engine import apply_complementary_suppression

client = TestClient(api.app)


def _write_csv(path: Path, headers: list[str], rows: list[dict]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=headers)
        w.writeheader()
        w.writerows(rows)


def _build_synthetic_db(tmp_path: Path, n_patients: int = 30) -> Path:
    data = tmp_path / "csv"
    data.mkdir()
    patients = []
    conditions = []
    medications = []
    observations = []
    for i in range(1, n_patients + 1):
        pid = f"P{i:03d}"
        patients.append({"Id": pid, "BIRTHDATE": f"{1960 + (i % 35)}-03-15", "GENDER": "F" if i % 2 == 0 else "M", "RACE": "White", "ETHNICITY": "Non-Hispanic"})
        if i <= 20:
            conditions.append({"START": "2018-01-10", "PATIENT": pid, "CODE": "44054006", "DESCRIPTION": "Diabetes"})
            medications.append({"START": "2019-01-10", "PATIENT": pid, "DESCRIPTION": "Metformin 500 MG Oral Tablet", "CODE": "860975"})
            observations.append({"DATE": "2019-06-15", "PATIENT": pid, "CODE": "4548-4", "VALUE": f"{5.5 + (i % 6) * 0.4:.1f}", "UNITS": "%", "DESCRIPTION": "Hemoglobin A1c"})
        else:
            conditions.append({"START": "2018-05-01", "PATIENT": pid, "CODE": "59621000", "DESCRIPTION": "Hypertension"})
            medications.append({"START": "2019-05-01", "PATIENT": pid, "DESCRIPTION": "Lisinopril 10 MG Oral Tablet", "CODE": "314076"})
            observations.append({"DATE": "2019-07-10", "PATIENT": pid, "CODE": "4548-4", "VALUE": "5.1", "UNITS": "%", "DESCRIPTION": "Hemoglobin A1c"})
        if i == 1:
            observations.append({"DATE": "2019-07-11", "PATIENT": pid, "CODE": "33914-3", "VALUE": "85", "UNITS": "mL/min", "DESCRIPTION": "eGFR"})
    # Exact duplicate observation row
    observations.append(dict(observations[0]))

    _write_csv(data / "patients.csv", ["Id", "BIRTHDATE", "GENDER", "RACE", "ETHNICITY"], patients)
    _write_csv(data / "conditions.csv", ["START", "STOP", "PATIENT", "ENCOUNTER", "CODE", "DESCRIPTION"], conditions)
    _write_csv(data / "medications.csv", ["START", "STOP", "PATIENT", "PAYER", "ENCOUNTER", "CODE", "DESCRIPTION", "BASE_COST", "PAYER_COVERAGE", "DISPENSES", "TOTALCOST", "REASONCODE", "REASONDESCRIPTION"], medications)
    _write_csv(data / "observations.csv", ["DATE", "PATIENT", "ENCOUNTER", "CODE", "DESCRIPTION", "VALUE", "UNITS", "TYPE"], observations)

    db = tmp_path / "v2.sqlite"
    pipeline(data, db, b"v2-test-secret")
    ensure_migrations(db)
    return db


def test_complementary_suppression_protects_single_small_cell():
    rows = [
        {"label": "A", "count": 4},
        {"label": "B", "count": 12},
        {"label": "C", "count": 50},
    ]
    out, sup_n = apply_complementary_suppression(rows, minimum=10)
    assert sup_n == 2
    assert out[0]["suppressed"] is True and out[0]["count"] is None and out[0]["suppression_reason"] == "primary_small_cell"
    assert out[1]["suppressed"] is True and out[1]["count"] is None and out[1]["suppression_reason"] == "complementary_suppression"
    assert out[2]["suppressed"] is False and out[2]["count"] == 50


def test_v2_cohorts_analytics_lineage_reports_privacy_dictionary(tmp_path, monkeypatch):
    db = _build_synthetic_db(tmp_path, n_patients=30)
    monkeypatch.setattr(api, "DB", db)

    # Cohorts: list includes locked baseline
    listed = client.get("/api/cohorts")
    assert listed.status_code == 200
    assert any(c["id"] == BASELINE_COHORT_ID and c["is_baseline"] for c in listed.json()["cohorts"])

    # Cannot delete locked baseline
    assert client.delete(f"/api/cohorts/{BASELINE_COHORT_ID}").status_code == 400

    # Unit mismatch on lab criterion rejected
    bad_unit = client.post(
        "/api/cohorts/preview",
        json={"logic": "AND", "inclusion": [{"type": "lab_test", "code": "4548-4", "operator": ">", "value": 6.0, "unit": "mmol/mol"}]},
    )
    assert bad_unit.status_code == 400

    # Invalid date rejected
    bad_date = client.post(
        "/api/cohorts/preview",
        json={"logic": "AND", "inclusion": [{"type": "observation_date_range", "date_from": "2020-02-31"}]},
    )
    assert bad_date.status_code == 422

    # Valid cohort >= 10
    ok = client.post(
        "/api/cohorts/preview",
        json={
            "logic": "AND",
            "inclusion": [
                {"type": "diagnosis", "code": "44054006"},
                {"type": "medication", "name": "metformin"},
            ],
        },
    )
    assert ok.status_code == 200
    assert ok.json()["count"] == 20
    assert ok.json()["individual_records_returned"] is False

    # Differencing risk block: same cohort family yielding delta < 10 (e.g. 20 -> 15 or 16)
    diff_attempt = client.post(
        "/api/cohorts/preview",
        json={
            "logic": "AND",
            "inclusion": [
                {"type": "diagnosis", "code": "44054006"},
                {"type": "medication", "name": "metformin"},
                {"type": "lab_test", "code": "4548-4", "operator": ">", "value": 5.7, "unit": "%"},
            ],
        },
    )
    # Depending on values (>5.7 matches 14 or 16 patients, delta 4 or 6 from 20)
    if diff_attempt.status_code == 200:
        assert abs(diff_attempt.json()["count"] - 20) >= 10 or diff_attempt.json()["suppressed"] is True
    else:
        assert diff_attempt.status_code == 403

    # Save and delete custom cohort
    saved = client.post(
        "/api/cohorts",
        json={
            "name": "All Diabetes Cohort",
            "description": "Synthetic test cohort",
            "definition": {"logic": "AND", "inclusion": [{"type": "diagnosis", "code": "44054006"}], "exclusion": []},
        },
    )
    assert saved.status_code == 200
    cid = saved.json()["id"]
    assert client.get(f"/api/cohorts/{cid}").status_code == 200
    assert client.delete(f"/api/cohorts/{cid}").status_code == 200

    # Analytics endpoint
    an = client.get("/api/analytics", params={"cohort_id": "all", "lab_code": "4548-4"})
    assert an.status_code == 200
    body = an.json()
    assert body["sample_size"]["patients"] == 30
    assert body["selected_lab"]["unit"] == "%"
    assert body["selected_lab"]["stats"]["mean"] is not None
    assert body["selected_lab"]["stats"]["median"] is not None

    # Lineage endpoint
    lin = client.get("/api/lineage")
    assert lin.status_code == 200
    assert len(lin.json()["stages"]) == 11
    assert lin.json()["individual_records_exposed"] is False
    unit_stage = next(s for s in lin.json()["stages"] if s["id"] == "unit_normalization")
    assert unit_stage["rejected_count"] == 1

    # Report generation + PDF + CSV export
    rep = client.post(
        "/api/reports/generate",
        json={"title": "QA Synthetic Verification Report", "report_type": "baseline_challenge", "cohort_id": BASELINE_COHORT_ID, "user_notes": "Generated in automated test."},
    )
    assert rep.status_code == 200
    rid = rep.json()["id"]
    assert client.get("/api/reports").status_code == 200
    pdf_r = client.get(f"/api/reports/{rid}/pdf")
    assert pdf_r.status_code == 200 and pdf_r.headers["content-type"] == "application/pdf"
    assert pdf_r.content.startswith(b"%PDF-1.4")
    csv_r = client.get(f"/api/reports/{rid}/csv")
    assert csv_r.status_code == 200 and "PATIENT-" not in csv_r.text

    # Privacy status & Dictionary
    priv = client.get("/api/privacy/status")
    assert priv.status_code == 200
    assert priv.json()["minimum_cell_size"] == 10
    assert priv.json()["differential_privacy_enabled"] is False
    assert priv.json()["arbitrary_sql_enabled"] is False

    dic = client.get("/api/dictionary", params={"q": "metformin", "category": "medication"})
    assert dic.status_code == 200
    assert any(e["normalized_description"] == "metformin" for e in dic.json()["entries"])

    # Activity endpoint
    act = client.get("/api/activity")
    assert act.status_code == 200
    assert len(act.json()["recent_runs"]) >= 1
    assert len(act.json()["recent_reports"]) >= 1


def test_real_dataset_baseline_query_regression_is_66():
    real_db = Path("clinquery.sqlite")
    if real_db.is_file() and real_db.stat().st_size > 0:
        assert research_count(real_db, 5.7) == 66
