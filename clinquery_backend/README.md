# ClinQuery 2.0 — Clinical Data Intelligence Platform

ClinQuery 2.0 is a privacy-preserving Clinical Data Intelligence Platform for safely ingesting, validating, normalizing, exploring, analyzing, and reporting on structured synthetic clinical datasets without exposing individual patient records.

## Requirements
- **Python 3.11+** (tested on Python 3.13)
- **Node.js 18+** (tested on Node 22)
- Modern browser (Chrome/Edge/Firefox)

## Setup & Run (Windows PowerShell)

### 1. Start the Backend API (`http://127.0.0.1:8000`)
```powershell
cd "c:\Users\user\Downloads\New folder\clinquery_backend"
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn app.api:app --host 127.0.0.1 --port 8000
```

### 2. Ingest the Four Required CSV Files
Option A — Through the UI at `http://localhost:5173/ingestion` (select `patients.csv`, `conditions.csv`, `medications.csv`, `observations.csv`).

Option B — Command-line pipeline:
```powershell
cd "c:\Users\user\Downloads\New folder\clinquery_backend"
.\.venv\Scripts\python.exe -m app.pipeline --data-dir "..\coherent-clinical-data-csv\coherent-clinical-data-csv" --db clinquery.sqlite
```

> **Note:** On first run, the pipeline creates `.clinquery-secret`. Keep it private and never commit or share it — it is required to reproduce stable HMAC-SHA256 pseudonyms across runs.

### 3. Start the Frontend (`http://localhost:5173`)
```powershell
cd "c:\Users\user\Downloads\New folder\clinquery"
npm install
npm run dev -- --host localhost --port 5173
```

## Run Automated Tests & Build
```powershell
# Backend tests (19 tests including regression check for baseline count = 66)
cd "c:\Users\user\Downloads\New folder\clinquery_backend"
.\.venv\Scripts\pytest.exe -v

# Frontend TypeScript check & production build
cd "c:\Users\user\Downloads\New folder\clinquery"
npm run build
```

## Platform Capabilities (ClinQuery 2.0)
1. **Overview Dashboard** — Live source row counts, disposition donut, log-scale volume chart, active baseline cohort (`66`), and recent activity.
2. **Data Ingestion & Quality** — Header/date/FK validation, atomic WAL transactions, exact duplicate removal, and unit safety enforcement.
3. **Research Workspace** — Locked, verified challenge baseline query (`66` unique patients).
4. **Cohort Builder** — Visual AND/OR inclusion/exclusion builder, parameterized SQL templates, step-by-step attrition, save/reopen/delete, and differencing checks.
5. **Clinical Analytics** — Server-computed age distribution, unit-locked lab histogram (mean/median/IQR), yearly trends, top diagnoses & medications, cohort comparison, and data completeness.
6. **Data Lineage & Explainability** — Interactive 11-stage DAG from CSV ingestion to privacy-checked aggregate count, processing run metadata, and aggregate rejection reasons.
7. **Research Reports** — Reproducible report snapshots with preview modal, pure-Python **PDF export**, and formula-safe **CSV export**.
8. **Privacy & Governance Center** — Centralized disclosure control (`k ≥ 10`, complementary suppression, differencing-risk checks, hourly query rate limit), live audit metrics, and backend security validation lab.
9. **Clinical Data Dictionary** — Searchable diagnoses, medications, and LOINC labs extracted from the dataset with supported/blocked unit conversion rules.
10. **Audit History** — Processing rejections, duplicate skips, and privacy governance events.

## Known Limitations
- Prototype for **synthetic / de-identified datasets only**; do not upload real patient data.
- Authentication, multi-user RBAC, TLS, and encryption at rest are **not configured** in this local build.
- Minimum-count suppression (`k ≥ 10`), complementary suppression, and heuristic differencing checks are **aggregate disclosure control** — not formal differential privacy.
- Medication normalization canonicalizes `metformin` and case-folds other labels; full RxNorm vocabulary mapping is future work.
