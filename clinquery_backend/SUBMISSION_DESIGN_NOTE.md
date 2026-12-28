# ClinQuery — Mini Clinical Data Platform

**Purpose.** ClinQuery ingests four clinical CSV files into a local, normalized and pseudonymized store, then exposes aggregate-only research results. The processing pipeline is independent of the web interface and runs against any folder with the required four-file layout.

**Architecture.** Python CLI ingestion → validation and normalization → SQLite analytical store → FastAPI aggregate query API. Patient identifiers are transformed using stable HMAC-SHA256 pseudonyms generated with a local secret. Names, addresses, SSNs, driver-license/passport numbers and original patient IDs are not persisted; encounter and payer IDs are omitted. The secret is stored separately and must remain private to preserve stable pseudonyms.

**Research logic.** A patient qualifies when (1) a type 2 diabetes diagnosis exists at any date, identified by code `44054006` or exact description `Diabetes`; (2) the earliest medication `START` date whose generic description contains metformin is identified; (3) age is at least 18 on that first metformin date; and (4) at least one observation has LOINC `4548-4`, unit `%`, numeric value strictly above `5.7`, and a calendar date strictly later than the first metformin date. Each patient is counted once. Date-only and timestamp values are compared as calendar dates.

**Verified result.** Running the pipeline and research query against the supplied dataset produced **66 qualifying patients**. The count is computed from the database and is not hardcoded.

**Data quality.** The four files contained 1,891,032 input rows. The pipeline accepted 1,875,143 rows, rejected 14,640 rows, and removed 1,249 exact duplicate observation rows. All rejected rows were eGFR observations with `mL/min`, which cannot safely be converted to indexed `mL/min/{1.73_m2}` without additional body-surface-area information. Safe unit conversions are applied for globulin (`g/dL` to `g/L`) and enzyme activity (`[iU]/L` to `U/L`). There were no unknown patient references or invalid dates in this dataset. 108,308 observation values were blank or non-numeric and are excluded from numeric comparisons.

**Privacy controls.** The API returns aggregate counts only, suppresses counts below 10, and restricts requests to the fixed challenge query to reduce differencing risk. Audit output contains aggregated rejection reasons, not raw records. This is not a formal differential-privacy guarantee.

**Tests.** Four automated tests pass, including date normalization, impossible-date rejection, stable pseudonyms, and a bad-input integration test covering impossible dates, unknown patient references, and a non-equivalent unit. API smoke tests returned 200 for health/overview/the fixed query and 400 for a changed threshold.

**Limitations / next steps.** The implementation is a local development system: authentication, authorization, encryption at rest, deployment hardening, monitoring, and formal privacy-budget controls remain future work. Medication vocabulary normalization is currently limited. The Claude-generated frontend has not yet been integrated because its ZIP has not been supplied in this chat.

**AI-use note.** AI assistance supported design, code review and documentation. The pipeline, tests, data-quality figures and final research count were executed locally against the supplied synthetic dataset. No dataset files were sent to an external AI service.
