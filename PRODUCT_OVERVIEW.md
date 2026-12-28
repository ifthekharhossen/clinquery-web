# ClinQuery 2.0 — One-Page Product Overview

**Tagline:** Clinical Data Intelligence Platform — Privacy by Design, Research Reproducibility by Default.

## The Problem
Clinical researchers need to inspect cohort sizes, lab distributions, and data-cleaning impact across longitudinal records — without exposing patient-level identifiers, mixing incompatible laboratory units, or losing track of how aggregate counts were derived.

## The ClinQuery 2.0 Solution
An integrated, local-first research workspace built on **React + TypeScript + Vite**, **FastAPI**, and **SQLite (WAL)** combining six major capabilities over a single centralized disclosure-control layer:

1. **Research Cohort Builder** — Visual AND/OR inclusion & exclusion builder backed by parameterized SQL templates, step-by-step attrition funnels, save/reopen definitions, and a locked reference cohort (`66`).
2. **Clinical Analytics** — Server-side age distribution, unit-locked laboratory histograms (mean, median, IQR, missing counts), yearly trends, top diagnoses/medications, cohort comparisons, and data completeness.
3. **Data Lineage & Explainability** — Interactive 11-stage DAG tracing CSV rows through schema, date, FK, deduplication, terminology/unit normalization, pseudonymization, SQLite storage, and privacy-checked aggregation.
4. **Research Report Generator** — One-click reproducible snapshots with preview modal, pure-Python **PDF export**, and formula-safe **CSV export** clearly labeled as synthetic demonstrations.
5. **Privacy & Governance Engine** — Centralized `k ≥ 10` suppression, complementary suppression, differencing-risk blocking (overlapping queries with delta 1–9), hourly rate limiting, audit events, and live backend validation tests.
6. **Clinical Data Dictionary** — Searchable source vs normalized terminology (`152` diagnoses, `161` medication labels, `155` LOINC lab codes) and explicit safe/blocked unit conversion rules.

## Verified Dataset Results (Synthetic Benchmark)
- **Source Rows:** `1,891,032` (`3,539` patients · `35,874` conditions · `371,210` medications · `1,480,409` observations)
- **Accepted / Rejected / Duplicates:** `1,875,143` / `14,640` (non-equivalent eGFR `mL/min`) / `1,249`
- **Verified Baseline Cohort Result:** **`66`** unique adult patients with T2D, metformin, and HbA1c > 5.7% on a later calendar day
- **Direct Identifiers Stored:** **`0`** (HMAC-SHA256 namespace-separated pseudonyms only)
