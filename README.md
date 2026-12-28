# ClinQuery — Mini Clinical Data Platform

**Tagline:** Clean Data. Protected Patients. Reliable Research.

ClinQuery ingests four synthetic clinical CSV files, validates and normalizes clinical records, replaces original patient identifiers with stable keyed pseudonyms, stores a private analytical dataset, and exposes a restricted aggregate research query.

## Project structure

- `clinquery/` — React 18, TypeScript, Vite, React Router, Recharts frontend (eight pages).
- `clinquery_backend/` — FastAPI API, CSV pipeline, SQLite store, pseudonymization, audit, and tests.
- `SUBMISSION_DESIGN_NOTE.md` / `.pdf` — submission-ready design note.

The challenge dataset is **not** included. Do not commit or upload patient-level CSVs, the SQLite database, or `.clinquery-secret`.

## Verified result from the supplied dataset

The pipeline was run against the supplied four-file archive. It returned **66 unique qualifying patients** for the fixed challenge question.

| File | Input | Accepted | Rejected | Exact duplicates skipped | Tracked missing values |
|---|---:|---:|---:|---:|---:|
| patients.csv | 3,539 | 3,539 | 0 | 0 | 0 |
| conditions.csv | 35,874 | 35,874 | 0 | 0 | 0 |
| medications.csv | 371,210 | 371,210 | 0 | 0 | 0 |
| observations.csv | 1,480,409 | 1,464,520 | 14,640 | 1,249 | 108,308 |
| **Total** | **1,891,032** | **1,875,143** | **14,640** | **1,249** | **108,308** |

Tracked missing values are blank or non-numeric observation values (and selected demographic fields); they are not a complete count of every blank source cell. The 14,640 rejected observations use eGFR LOINC `33914-0` with `mL/min`, which is not directly interchangeable with indexed `mL/min/1.73 m²`; no unsupported conversion is guessed. The 1,249 duplicate rows are exact duplicate observation source rows.

## Run locally (Windows PowerShell)

### 1. Start the backend

Install Python 3.11 or newer. The commands below use the Python 3.13 launcher because that is the version already present on the test machine; if your machine has another version, replace `3.13` with the version shown by `py --list`. Open PowerShell:

```powershell
cd .\clinquery_backend
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn app.api:app --reload --host 127.0.0.1 --port 8000
```

The backend starts without a dataset. It will report that the database is not ready until ingestion completes.

### 2. Start the frontend

Open a second PowerShell window:

```powershell
cd .\clinquery
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`.

### 3. Ingest the four CSV files

Open **Data Ingestion**, select exactly these four files from the extracted dataset folder, and choose **Run real ingestion pipeline**:

- `patients.csv`
- `conditions.csv`
- `medications.csv`
- `observations.csv`

The browser sends them to the local FastAPI service. The backend validates, normalizes, pseudonymizes and writes the SQLite analytical database. The selected files remain selected while navigating between pages, but are held in browser memory and are cleared by a full page refresh. Once processing succeeds, you do not need to upload them again unless you intentionally run a new ingestion.

### Alternative: run the CLI pipeline

With the backend virtual environment active and current directory `clinquery_backend`, run:

```powershell
python -m app.pipeline --data-dir "C:\path\to\coherent-clinical-data-csv" --db clinquery.sqlite --secret-file .clinquery-secret
```

Then start `uvicorn app.api:app --reload --host 127.0.0.1 --port 8000` from the same directory. Keep `.clinquery-secret` private and stable across reruns; changing it changes every pseudonym.

## API endpoints

- `GET /health` — API and database readiness.
- `POST /api/ingest` — multipart upload of the four named CSVs.
- `GET /api/overview` — per-file processing statistics.
- `GET /api/audit` — aggregated rejection and duplicate reasons.
- `POST /api/research/count` — fixed challenge aggregate query only.
- `POST /api/security/validate` — backend validation probes used by the Security Lab.

The query endpoint deliberately rejects alternate thresholds and query dimensions. Counts below 10 are suppressed server-side. The UI does not expose individual patient rows.

## Research query definition

A patient is counted once when all conditions hold:

1. They have type 2 diabetes identified by SNOMED code `44054006` **or** exact case-insensitive condition description `Diabetes`, on any date.
2. Their earliest medication `START` date for a row whose generic description identifies metformin is the index date.
3. Their age on that first metformin date is at least 18 completed years.
4. They have at least one observation with LOINC `4548-4`, unit `%`, numeric value strictly greater than `5.7`, on a calendar date strictly later than the first metformin date.

Dates are compared as calendar dates as written in the source; timestamps are reduced to their leading `YYYY-MM-DD` date. The resulting count from the supplied archive is **66**.

## Validation performed

- Backend unit/API test suite: **9 passed**.
- Full pipeline run: completed on all 1,891,032 input rows.
- Live API smoke test: health, overview, audit, research count, invalid date, wrong unit, unknown pseudonymous patient, small-count suppression, and alternate-threshold rejection.
- Research result observed through API: **66**.

The frontend changes include a workspace-level file selection state, a live API/dataset status indicator, real local-workspace profile and notification panels, and clearer operational settings. Frontend dependencies could not be installed reliably in the build environment because npm registry requests timed out. Therefore the modified frontend production build has **not** been independently verified here. Run `npm install` and `npm run build` on a network-connected development machine before the final demo. Do not claim a frontend build passed until that command succeeds.

## Privacy, safety and limitations

- Original patient IDs are converted to deterministic HMAC-SHA256 pseudonyms using a local secret. Names, addresses, SSNs, passport numbers, and original identifiers are not written to the analytical database. Non-patient encounter/payer identifiers are not retained.
- Pseudonymization is not anonymization. Clinical dates, rare diagnoses and linked records can still create re-identification risk.
- Minimum-count suppression and a single fixed query reduce disclosure risk, but do not provide formal differential privacy. Production use would need authentication, authorization, a query budget/privacy ledger or differential privacy, stronger operational controls, and security review.
- The app is a hackathon prototype for the supplied synthetic dataset only. Never use real patient data.
- The pipeline tracks the selected missing-value fields described above; it does not claim a complete missingness profile for every CSV column.
- The Security Lab verifies API validation paths and the parent-key absence check. It is not a full penetration test.

## AI-use disclosure

AI assistance was used to scaffold the initial frontend and support code review, integration, test creation, and documentation. The final pipeline logic, API behavior, data processing, and reported result were executed and checked against the supplied synthetic dataset. No patient-level dataset was sent to an external AI service.
