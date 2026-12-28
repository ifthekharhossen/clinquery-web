import type {
  ActivityResponse,
  AnalyticsResponse,
  AuditResponse,
  CohortDefinition,
  CohortEvalResponse,
  CompareCohortResponse,
  DictionaryResponse,
  FileStat,
  Filters,
  LineageResponse,
  OverviewData,
  PrivacyStatusResponse,
  ProcessingRun,
  QueryResult,
  ReportDetail,
  ReportSummary,
  SavedCohort,
} from "../types";

export const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, init);
  } catch {
    throw new Error(`Cannot reach ClinQuery API. Start the backend at ${API_BASE} and retry.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = Array.isArray(body.detail)
      ? body.detail.map((d: { msg?: string }) => d.msg || "Validation error").join("; ")
      : body.detail;
    throw new Error(detail || `API request failed (${response.status})`);
  }
  return body as T;
}

export type { FileStat, AuditResponse, OverviewData as Overview };

export const api = {
  health: () => request<{ status: string; version?: string; database_ready: boolean }>("/health"),
  overview: () => request<OverviewData>("/api/overview"),
  activity: () => request<ActivityResponse>("/api/activity"),
  ingest: (files: File[]) => {
    const form = new FormData();
    for (const f of files) form.append(f.name.toLowerCase().replace(/\.csv$/, ""), f, f.name);
    return request<{ pipeline_status: string; files: FileStat[] }>("/api/ingest", { method: "POST", body: form });
  },
  query: (_f: Filters): Promise<QueryResult> =>
    request<QueryResult>("/api/research/count", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hba1c_threshold: 5.7, diagnosis_code: "44054006", lab_code: "4548-4", drug_name: "metformin" }),
    }),
  audit: () => request<AuditResponse>("/api/audit"),
  validate: (test: string, value?: string, unit?: string) =>
    request<{ passed: boolean; message: string }>("/api/security/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ test, value, unit }),
    }),
  // Cohorts
  listCohorts: () => request<{ cohorts: SavedCohort[]; privacy_minimum: number }>("/api/cohorts"),
  previewCohort: (def: CohortDefinition) =>
    request<CohortEvalResponse>("/api/cohorts/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(def),
    }),
  saveCohort: (name: string, description: string, definition: CohortDefinition) =>
    request<SavedCohort & { attrition?: CohortEvalResponse["attrition"] }>("/api/cohorts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description, definition }),
    }),
  getCohort: (id: string) => request<CohortEvalResponse>(`/api/cohorts/${encodeURIComponent(id)}`),
  deleteCohort: (id: string) => request<{ status: string; id: string }>(`/api/cohorts/${encodeURIComponent(id)}`, { method: "DELETE" }),
  // Analytics
  analytics: (params: { cohort_id?: string; lab_code?: string; date_from?: string; date_to?: string }) => {
    const qs = new URLSearchParams();
    if (params.cohort_id) qs.set("cohort_id", params.cohort_id);
    if (params.lab_code) qs.set("lab_code", params.lab_code);
    if (params.date_from) qs.set("date_from", params.date_from);
    if (params.date_to) qs.set("date_to", params.date_to);
    return request<AnalyticsResponse>(`/api/analytics?${qs.toString()}`);
  },
  compareCohorts: (cohortA: string, cohortB: string) =>
    request<CompareCohortResponse>(`/api/analytics/compare?cohort_a=${encodeURIComponent(cohortA)}&cohort_b=${encodeURIComponent(cohortB)}`),
  // Lineage
  lineageRuns: () => request<{ runs: ProcessingRun[] }>("/api/lineage/runs"),
  lineage: (runId?: string) =>
    request<LineageResponse>(runId ? `/api/lineage?run_id=${encodeURIComponent(runId)}` : "/api/lineage"),
  // Reports
  listReports: () => request<{ reports: ReportSummary[] }>("/api/reports"),
  generateReport: (payload: { title: string; research_question: string; report_type: string; cohort_id?: string; user_notes?: string }) =>
    request<{ id: string; status: string; created_at: string; snapshot: ReportDetail["snapshot"] }>("/api/reports/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getReport: (id: string) => request<ReportDetail>(`/api/reports/${encodeURIComponent(id)}`),
  reportPdfUrl: (id: string) => `${API_BASE}/api/reports/${encodeURIComponent(id)}/pdf`,
  reportCsvUrl: (id: string) => `${API_BASE}/api/reports/${encodeURIComponent(id)}/csv`,
  // Privacy & Governance
  privacyStatus: () => request<PrivacyStatusResponse>("/api/privacy/status"),
  // Data Dictionary
  dictionary: (params: { q?: string; category?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.category) qs.set("category", params.category);
    if (params.limit) qs.set("limit", String(params.limit));
    return request<DictionaryResponse>(`/api/dictionary?${qs.toString()}`);
  },
};
