# ClinQuery 2.0 — Architecture & API Overview

## Backend Module Architecture (`clinquery_backend/app/`)
```
app/
├── api.py                  # FastAPI routing, request validation, CORS, lifespan migration
├── pipeline.py             # CSV validation, normalization, HMAC pseudonymization, atomic load, baseline query
├── db/migrations.py        # Additive versioned schema migrations (v1 -> v2) and query indexes
├── privacy/engine.py       # Centralized disclosure control (k>=10, complementary suppression, differencing checks, rate limit, audit log)
├── cohorts/engine.py       # Parameterized cohort builder, attrition funnel, saved cohorts (locked baseline)
├── analytics/engine.py     # Server-side age, diagnosis, medication, unit-locked lab, trend & comparison analytics
├── lineage/engine.py       # 11-stage DAG lineage builder & processing run history
├── reporting/engine.py     # Reproducible report snapshots, CSV export
├── reporting/pdf.py        # Pure-Python multi-page PDF generator
└── terminology/engine.py   # Dataset-driven clinical data dictionary & unit conversion safety table
```

## Database Schema (SQLite WAL — Schema Version 2)
### Analytical Tables (Pseudonymized — Zero Direct Identifiers)
- `patients(patient_key PK, birth_date)`
- `conditions(patient_key, start_date, code, description)`
- `medications(patient_key, start_date, generic_name, code)`
- `observations(patient_key, observation_date, code, value, unit, description)`

### Governance, Metadata & Product Tables
- `schema_migrations(version PK, name, applied_at)`
- `pipeline_stats(source_file PK, input_rows, accepted_rows, rejected_rows, duplicate_rows, missing_values)`
- `audit(id PK, source_file, row_number, reason)` — never stores raw rows or original identifiers
- `processing_runs(run_id PK, started_at, completed_at, duration_ms, status, ..., per_file_json, notes)`
- `saved_cohorts(id PK, name, description, definition_json, last_count, last_suppressed, created_at, updated_at, is_baseline)`
- `privacy_audit_log(id PK, timestamp, event_type, endpoint, query_fingerprint, result_suppressed, risk_level, detail)`
- `query_ledger(id PK, fingerprint, cohort_signature, query_kind, count_value, suppressed, created_at)`
- `generated_reports(id PK, title, research_question, report_type, cohort_id, run_id, config_json, snapshot_json, status, user_notes, created_at)`

### Query Indexes (Added Safely via Migration v2)
- `idx_conditions_patient`, `idx_conditions_code`, `idx_conditions_date`
- `idx_medications_patient`, `idx_medications_generic`, `idx_medications_code`, `idx_medications_date`
- `idx_observations_patient`, `idx_observations_code_unit`, `idx_observations_date`
- `idx_audit_file_reason`, `idx_privacy_log_ts`, `idx_query_ledger_ts`, `idx_reports_ts`

## REST API Endpoints (`http://127.0.0.1:8000`)
| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | API liveness & SQLite readiness (`version: "2.0.0"`) |
| `POST` | `/api/ingest` | Multipart CSV ingestion (validates schema before atomic swap) |
| `GET` | `/api/overview` | Live pipeline row counts & patient count |
| `GET` | `/api/activity` | Active baseline cohort, recent runs, reports & privacy events |
| `POST` | `/api/research/count` | Locked challenge baseline query (returns `66`) |
| `GET` | `/api/audit` | Rejections, duplicates, and privacy audit log |
| `POST` | `/api/security/validate` | Live validation tests (`wrong_unit`, `impossible_date`, `unknown_patient`, `small_count`) |
| `GET` | `/api/cohorts` | List saved cohorts including locked baseline |
| `POST` | `/api/cohorts/preview` | Evaluate validated cohort criteria with attrition & disclosure checks |
| `POST` | `/api/cohorts` | Save a cohort definition locally |
| `GET` | `/api/cohorts/{id}` | Retrieve saved cohort & live aggregate attrition |
| `DELETE` | `/api/cohorts/{id}` | Delete custom cohort (locked baseline returns `400`) |
| `GET` | `/api/analytics` | Age, diagnosis, medication, unit-locked lab, trends & completeness |
| `GET` | `/api/analytics/compare` | Side-by-side descriptive comparison of two cohorts |
| `GET` | `/api/lineage/runs` | List recorded processing runs |
| `GET` | `/api/lineage` | 11-stage interactive lineage DAG for a run |
| `GET` | `/api/reports` | List generated report snapshots |
| `POST` | `/api/reports/generate` | Generate a reproducible aggregate report snapshot |
| `GET` | `/api/reports/{id}` | Retrieve full report snapshot JSON |
| `GET` | `/api/reports/{id}/pdf` | Download pure-Python multi-page PDF report |
| `GET` | `/api/reports/{id}/csv` | Download formula-safe aggregate CSV report |
| `GET` | `/api/privacy/status` | Centralized privacy policy, budget metrics & event log |
| `GET` | `/api/dictionary` | Search clinical terminology & unit conversion safety table |

## Authentication & Multi-User Readiness
Authentication is intentionally not configured for this local single-device workspace. To deploy institutionally:
1. Introduce OIDC/OAuth2 or Argon2id-backed session auth at an API gateway or FastAPI dependency layer.
2. Attach RBAC scopes: `researcher` (query/cohorts/analytics/reports), `data_admin` (ingestion/lineage/audit), `platform_admin` (privacy policy/user management).
3. Move SQLite to PostgreSQL with encryption at rest, TLS in transit, and HttpOnly SameSite cookies (never `localStorage`).
