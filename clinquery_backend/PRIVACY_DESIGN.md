# ClinQuery 2.0 — Privacy & Security Design Note

## Disclosure Control Model
ClinQuery 2.0 implements **aggregate disclosure control** — **not** formal differential privacy. No Laplace/Gaussian noise mechanism or epsilon-delta privacy budget is claimed.

## Enforced Controls
1. **Direct Identifier Isolation:** Names, addresses, SSNs, driver's licenses, passports, and original patient IDs are dropped during ingestion and never stored in SQLite.
2. **Stable Keyed Pseudonymization:** Patient IDs are transformed using `HMAC-SHA256(local_secret, "patient:<id>")` truncated to 20 hex chars (`PATIENT-...`), with namespace separation.
3. **Minimum Cell-Size Suppression (`k ≥ 10`):** Every aggregate query, cohort preview, dictionary count, and analytics bucket suppresses non-zero counts strictly below 10. The locked challenge endpoint suppresses counts below 10 with HTTP `403`.
4. **Complementary Suppression:** Histograms and top-k tables suppress the second-smallest non-zero bucket whenever exactly one cell is `< 10`, preventing exact subtraction against table totals.
5. **Differencing-Risk Monitoring:** Non-identical custom cohort queries executed within 24 hours whose criteria overlap (same, subset, or superset tokens) and whose aggregate count differs by 1–9 patients are blocked with HTTP `403` and logged.
6. **Parameterized Query Templates Only:** No endpoint accepts raw SQL. All cohort criteria use allowlisted fields, operators, date validators, and unit locks.
7. **Query Rate Limit:** Rolling limit of 60 logged aggregate queries per hour.
8. **Safe Error Messages & Logs:** Audit tables store `(source_file, row_number, reason)` only; application logs never print clinical row contents or patient identifiers.
9. **Safe Exports:** CSV exports neutralize formula prefixes (`=`, `+`, `-`, `@`); PDF and CSV reports contain strictly approved aggregates.

## Honest Limitations
- Pseudonymization is not full anonymization; linked longitudinal events could still carry re-identification risk if released individually.
- Heuristic differencing detection reduces risk within overlapping query families but cannot formally bound privacy loss against arbitrary colluding query sequences.
- Local SQLite storage is unencrypted and unauthenticated in this prototype. Use strictly with synthetic or de-identified sandbox data.
