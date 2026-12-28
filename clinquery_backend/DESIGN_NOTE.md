# ClinQuery — Design, Methodology & Limitations

**Challenge:** Mini Clinical Data Platform  
**Product:** ClinQuery  
**Purpose:** Turn four raw clinical CSV files into a normalized, pseudonymized dataset that supports safe aggregate research queries.

## 1. Pipeline and architecture

ClinQuery uses a Python command-line ingestion pipeline, SQLite as the local analytical store, and FastAPI for aggregate-only query access. The pipeline can be run against any directory containing the four required CSV files. It validates patient references and dates, normalizes calendar dates, normalizes safe unit variants, removes exact duplicate source rows, records rejection reasons, and replaces original patient identifiers with stable HMAC-derived pseudonyms.

The database stores only the pseudonymized patient key and fields required for the specified analysis. Names, addresses, SSNs, driver-license numbers, passport numbers, and original patient IDs are not persisted. Encounter and payer identifiers are not persisted. The pseudonym secret is generated locally, stored separately with restrictive file permissions, and must be protected to preserve stable pseudonyms across reruns.

## 2. Research question and verified result

**Question:** Count patients who were at least 18 years old when they started metformin, had type 2 diabetes, and had at least one HbA1c result above 5.7% after their first metformin date.

The implementation applies these rules:
- Type 2 diabetes: condition code `44054006` OR exact case-insensitive description `Diabetes`; diagnosis may occur on any date.
- First metformin date: earliest calendar `START` date among medication rows whose normalized generic description contains `metformin`.
- Age: completed years on that first metformin date, not current age.
- HbA1c: LOINC `4548-4`, unit `%`, numeric value strictly greater than `5.7`, and observation calendar date strictly later than the first metformin date.
- Each patient is counted once, even if multiple qualifying HbA1c observations exist.

**Verified result on the supplied dataset: 66 patients.** The count was calculated from the normalized SQLite database by the same query function used by the API; it is not hardcoded in the application.

## 3. Ingestion and quality report

| Source file | Input rows | Accepted | Rejected | Exact duplicates | Missing/non-numeric values |
|---|---:|---:|---:|---:|---:|
| patients.csv | 3,539 | 3,539 | 0 | 0 | 0 |
| conditions.csv | 35,874 | 35,874 | 0 | 0 | 0 |
| medications.csv | 371,210 | 371,210 | 0 | 0 | 0 |
| observations.csv | 1,480,409 | 1,464,520 | 14,640 | 1,249 | 108,308 |
| **Total** | **1,891,032** | **1,875,143** | **14,640** | **1,249** | **108,308** |

The 14,640 rejected observations use eGFR unit `mL/min`, which is not directly interchangeable with the indexed unit `mL/min/{1.73_m2}`. They are rejected rather than incorrectly converted. The 1,249 removed observations are exact duplicate source rows; distinct repeated events are retained. The missing/non-numeric metric counts observation values that cannot be parsed as numbers; these values are not used in numeric comparisons.

Date-only and timestamp values are normalized to the calendar date in the first 10 characters. The pipeline validates all child patient references against the patient file. In the supplied dataset, no unknown patient references or invalid dates were found.

## 4. Privacy and query safety

- Patient IDs are transformed using HMAC-SHA256 with a local secret and a namespace prefix, yielding stable fabricated keys without exposing original IDs.
- Direct identifiers are excluded from the analytical database and API responses.
- The API returns aggregate counts only and suppresses results below 10.
- To reduce differencing risk, the public endpoint is constrained to the fixed challenge query and does not permit arbitrary diagnosis, medication, or lab-code filters or variable HbA1c thresholds.
- Audit responses aggregate rejection reasons and counts; raw source rows and original identifiers are not returned.

## 5. Tests and verification

Four automated tests pass. They cover calendar-date normalization, impossible-date detection, stable pseudonym generation and namespace separation, and an integration fixture containing an impossible date, an unknown patient reference, and a non-equivalent eGFR unit. The FastAPI test client also returned HTTP 200 for health, overview, and the fixed aggregate query, and HTTP 400 when a different HbA1c threshold was requested.

## 6. Limitations and next steps

This is a local development implementation, not a production clinical information system. It does not include authentication, authorization, deployment hardening, encrypted-at-rest database storage, or operational monitoring. The minimum-count rule and fixed-query restriction reduce disclosure risk but are not a formal differential-privacy guarantee. A production system should add authenticated access, query budgets or differential privacy, key management, encryption, and independent security review.

The medication normalization currently canonicalizes metformin and case-folds other medication descriptions; a complete medication terminology map would be needed for broader research use. Unit conversions are intentionally conservative: non-equivalent units are rejected instead of guessed. The Claude-generated eight-page frontend has not yet been integrated because its ZIP has not been uploaded in this conversation.

## 7. AI-use disclosure

AI assistance was used to help design the application structure, review implementation choices, and draft documentation. The ingestion, normalization, pseudonymization, SQL research query, and tests were executed against the supplied synthetic challenge dataset. The final research count and data-quality figures in this note come from that local execution, not from generated demo values. No dataset files were sent to an external AI service.
