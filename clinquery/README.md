# ClinQuery 2.0 — Frontend

React + TypeScript + Vite + Tailwind CSS + Recharts frontend for the ClinQuery 2.0 Clinical Data Intelligence Platform.

## Requirements
- Node.js 18+ (tested on Node 22)
- ClinQuery 2.0 FastAPI backend running at `http://127.0.0.1:8000`

## Run (Windows PowerShell)
```powershell
cd "c:\Users\user\Downloads\New folder\clinquery"
npm install
npm run dev -- --host localhost --port 5173
```

## Build & Type Check
```powershell
npm run build
```

## Routes (12 Workspace Views)
`/` Overview · `/ingestion` Data Ingestion · `/quality` Data Quality · `/query` Research Workspace · `/cohorts` Cohort Builder · `/analytics` Clinical Analytics · `/lineage` Data Lineage · `/reports` Research Reports · `/privacy` Privacy Center (+ Security Lab) · `/dictionary` Data Dictionary · `/audit` Audit History · `/settings` Settings
