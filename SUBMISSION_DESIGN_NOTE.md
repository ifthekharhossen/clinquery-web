# ClinQuery 2.0 — Mini Clinical Data Platform

**Clean Data. Protected Patients. Reliable Research.**  
*Project proposal and technical validation summary*

## Problem and solution
Clinical CSV exports are difficult to use reliably when dates, identifiers, units and duplicate records are inconsistent. ClinQuery turns four synthetic clinical CSV files into a validated research dataset, records data-quality decisions, replaces source patient identifiers with stable keyed pseudonyms, and provides controlled aggregate research tools.

## Platform and architecture
React + TypeScript + Vite frontend; FastAPI backend with reusable Python pipeline; SQLite analytical storage. ClinQuery 2.0 adds research cohort building, clinical analytics, data lineage and explainability, PDF/CSV research reporting, privacy and governance controls, and a security validation workspace.

## Research question and verified result
The challenge query counts unique patients with type 2 diabetes (SNOMED 44054006 or exact description “Diabetes”, at any date), aged 18 or older on their earliest metformin medication START date, and with an HbA1c observation (LOINC 4548-4, unit %) strictly above 5.7 on a later calendar date. The verified result on the supplied synthetic dataset is 66 unique patients. Dates are compared as calendar dates as written.

## Data quality and validation

| Source | Input rows | Accepted | Rejected | Exact duplicates skipped |
|---|---:|---:|---:|---:|
| patients.csv | 3,539 | 3,539 | 0 | 0 |
| conditions.csv | 35,874 | 35,874 | 0 | 0 |
| medications.csv | 371,210 | 371,210 | 0 | 0 |
| observations.csv | 1,480,409 | 1,464,520 | 14,640 | 1,249 |
| **Total** | **1,891,032** | **1,875,143** | **14,640** | **1,249** |

The pipeline processed 1,891,032 source rows: 3,539 patients, 35,874 conditions, 371,210 medications and 1,480,409 observations. It accepted 1,875,143 rows, rejected 14,640 observations, and skipped 1,249 exact duplicate observation rows. The rejected observations use eGFR LOINC 33914-0 in mL/min, which is not interchangeable with indexed mL/min/1.73 m²; no unsupported conversion was applied. Tracked missing values: 108,308, primarily blank or non-numeric observation values; this is not a count of every blank source cell.

## Privacy, safety and limitations
Source patient IDs are replaced with stable HMAC-SHA256 pseudonyms using a local secret. Names, addresses, SSNs, passport numbers and original identifiers are not stored in the analytical tables; non-patient encounter/payer identifiers are dropped. The API exposes aggregate results only, suppresses counts below 10, and restricts the challenge endpoint to the fixed query to reduce differencing risk. Pseudonymization is not anonymization. This prototype has no authentication/RBAC, transport or at-rest encryption guarantee, formal differential privacy, or query-budget ledger. It is intended for synthetic data only—not real patient data or clinical decision-making.

## Testing and AI-use disclosure
Validation reported 19 backend tests passing and a successful frontend production build (TypeScript check and Vite build). API smoke checks covered core endpoints; regression tests covered the baseline result, privacy suppression/differencing safeguards, validation, analytics, lineage and report exports. AI assistance was used for UI scaffolding, code review, integration support, testing and documentation. The reported cohort result was computed by the application against the supplied synthetic dataset; no patient-level dataset was sent to an external AI service.

**Source code:** https://github.com/ifthekharhossen/ClinQuery
