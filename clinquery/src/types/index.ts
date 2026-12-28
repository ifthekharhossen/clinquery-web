export type Row = Record<string, string | number>;
export interface AuditEntry { timestamp: string; stage: string; file: string; action: string; records: number; reason: string; status: string }
export interface Filters { diagnosis: string; medication: string; lab: string; threshold: number; minAge: number; dateRule: string }
export interface QueryResult {
  blocked?: boolean;
  count?: number;
  threshold?: number;
  unit?: string;
  privacy_minimum?: number;
  individual_records_returned?: boolean;
  disclosure_model?: string;
  message: string;
  definition?: string;
}

export interface FileStat {
  file: string;
  input_rows: number;
  accepted_rows: number;
  rejected_rows: number;
  duplicate_rows: number;
  missing_values: number;
}

export interface OverviewData {
  pipeline_status: string;
  files: FileStat[];
  total_input_rows: number;
  total_accepted_rows: number;
  total_rejected_rows: number;
  total_duplicate_rows: number;
  total_missing_values?: number;
  patient_count: number;
}

export interface PrivacyEvent {
  id: number;
  timestamp: string;
  event_type: string;
  endpoint: string;
  query_fingerprint?: string | null;
  result_suppressed: boolean;
  risk_level: string;
  detail: string;
}

export interface AuditResponse {
  rejections: { file: string; reason: string; rows: number; status: string }[];
  duplicates: { file: string; reason: string; rows: number; status: string }[];
  privacy_events?: PrivacyEvent[];
}

export interface CohortCriterion {
  type: "age_range" | "diagnosis" | "medication" | "lab_test" | "observation_date_range";
  label?: string;
  min_age?: number | null;
  max_age?: number | null;
  code?: string | null;
  description?: string | null;
  exact_description?: boolean;
  name?: string | null;
  start_date_from?: string | null;
  start_date_to?: string | null;
  operator?: ">" | ">=" | "<" | "<=" | "=";
  value?: number | null;
  unit?: string | null;
  date_from?: string | null;
  date_to?: string | null;
  after_medication?: string | null;
}

export interface CohortDefinition {
  logic: "AND" | "OR";
  inclusion: CohortCriterion[];
  exclusion: CohortCriterion[];
}

export interface AttritionStep {
  step: number;
  label: string;
  count: number | null;
  suppressed: boolean;
  display_value: string;
}

export interface CohortEvalResponse {
  cohort_id?: string;
  is_baseline?: boolean;
  count: number | null;
  suppressed: boolean;
  display_value: string;
  privacy_minimum: number;
  message?: string;
  reference_date_note: string;
  attrition: AttritionStep[];
  criteria_summary: string[];
  individual_records_returned: boolean;
}

export interface SavedCohort {
  id: string;
  name: string;
  description: string;
  definition: CohortDefinition;
  last_count: number | null;
  suppressed: boolean;
  display_value: string;
  created_at: string;
  updated_at: string;
  is_baseline: boolean;
}

export interface StatSummary {
  mean: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
}

export interface SuppressedBucket {
  label: string;
  count: number | null;
  records?: number;
  code?: string;
  observations?: number;
  suppressed: boolean;
  suppression_reason?: string | null;
  display_value: string;
}

export interface AnalyticsResponse {
  cohort_id: string;
  cohort_label: string;
  date_bounds: { min: string; max: string };
  applied_filters: { date_from: string | null; date_to: string | null; lab_code: string; lab_unit: string };
  sample_size: { patients: number | null; suppressed: boolean; display_value: string };
  age_summary: { reference_date: string; reference_note: string; stats: StatSummary; distribution: SuppressedBucket[]; suppressed_bins: number };
  top_diagnoses: { items: SuppressedBucket[]; suppressed_count: number };
  top_medications: { items: SuppressedBucket[]; suppressed_count: number };
  selected_lab: {
    code: string;
    description: string;
    unit: string;
    available_units: string[];
    sample_observations: number | null;
    sample_patients: number | null;
    missing_numeric_count: number;
    suppressed: boolean;
    stats: StatSummary;
    histogram: SuppressedBucket[];
    trend_by_year: { year: string; count: number | null; patient_count: number | null; mean: number | null; median: number | null; suppressed: boolean }[];
    unit_safety_note: string;
  };
  observation_volume_trend: SuppressedBucket[];
  data_completeness: { file: string; input_rows: number; accepted_rows: number; rejected_rows: number; duplicate_rows: number; missing_values: number; acceptance_rate: number }[];
  available_labs: { code: string; description: string; unit: string; count: number }[];
  privacy_minimum: number;
  statistical_notes: string[];
}

export interface CompareCohortResponse {
  cohort_a: { cohort_id: string; label: string; patient_count: number | null; suppressed: boolean; display_value: string; age: StatSummary; hba1c: StatSummary; hba1c_unit: string; hba1c_patients: number | null; hba1c_suppressed?: boolean };
  cohort_b: { cohort_id: string; label: string; patient_count: number | null; suppressed: boolean; display_value: string; age: StatSummary; hba1c: StatSummary; hba1c_unit: string; hba1c_patients: number | null; hba1c_suppressed?: boolean };
  privacy_minimum: number;
  note: string;
}

export interface ProcessingRun {
  run_id: string;
  started_at: string;
  completed_at: string | null;
  duration_ms: number | null;
  duration_label: string;
  status: string;
  pipeline_version: string;
  total_input_rows: number;
  total_accepted_rows: number;
  total_rejected_rows: number;
  total_duplicate_rows: number;
  total_missing_values: number;
  notes: string | null;
  files: FileStat[];
}

export interface LineageStage {
  id: string;
  order: number;
  name: string;
  category: string;
  status: string;
  input_count: number | null;
  output_count: number | null;
  rejected_count: number;
  duration_ms: number | null;
  rules: string[];
  rejection_reasons: { file: string; reason: string; rows: number }[];
  description: string;
}

export interface LineageResponse {
  run: ProcessingRun;
  stages: LineageStage[];
  edges: { from: string; to: string }[];
  individual_records_exposed: boolean;
}

export interface ReportSummary {
  id: string;
  title: string;
  research_question: string;
  report_type: string;
  cohort_id: string | null;
  run_id: string | null;
  status: string;
  cohort_display_value: string;
  created_at: string;
}

export interface ReportDetail {
  id: string;
  title: string;
  research_question: string;
  report_type: string;
  status: string;
  created_at: string;
  user_notes: string;
  snapshot: {
    report_id: string;
    title: string;
    report_type: string;
    research_question: string;
    generated_at: string;
    dataset_description: string;
    dataset: { run_id: string; pipeline_version: string; total_input_rows: number; total_accepted_rows: number; total_rejected_rows: number; total_duplicate_rows: number; total_missing_values: number; files: FileStat[] };
    cohort: { cohort_id: string; is_baseline: boolean; count: number | null; suppressed: boolean; display_value: string; attrition: AttritionStep[] };
    inclusion_criteria: string[];
    exclusion_criteria: string[];
    methodology: string;
    statistical_summaries: Record<string, StatSummary>;
    charts: { age_distribution: SuppressedBucket[]; hba1c_histogram: SuppressedBucket[] };
    privacy: { minimum_cell_size: number; complementary_suppression: boolean; disclosure_model: string; individual_records_exported: boolean };
    limitations: string[];
    user_notes: string;
  };
}

export interface PrivacyStatusResponse {
  minimum_cell_size: number;
  complementary_suppression_enabled: boolean;
  differencing_check_enabled: boolean;
  rate_limit_per_hour: number;
  differential_privacy_enabled: boolean;
  disclosure_model: string;
  authentication_status: string;
  direct_identifiers_stored: boolean;
  pseudonymization_method: string;
  patient_level_endpoints_exposed: boolean;
  arbitrary_sql_enabled: boolean;
  query_metrics: { total_logged_queries: number; queries_last_hour: number; remaining_hourly_budget: number; suppressed_events: number; differencing_blocks: number };
  controls: { id: string; name: string; status: string; detail: string }[];
  limitations: string[];
  recent_events: PrivacyEvent[];
}

export interface DictionaryEntry {
  category: "diagnosis" | "medication" | "laboratory";
  code: string;
  vocabulary: string;
  original_description: string;
  normalized_description: string;
  units: string | null;
  conversion_rule: string | null;
  record_count: number;
  patient_count: number | null;
  suppressed: boolean;
  display_patients: string;
  normalization_rule: string;
  numeric_count?: number;
  missing_numeric_count?: number;
}

export interface DictionaryResponse {
  query: string;
  category: string;
  returned: number;
  summary: { unique_diagnoses: number; unique_medications: number; unique_lab_codes: number; supported_conversions: number; blocked_conversions: number };
  entries: DictionaryEntry[];
  unit_conversions: { code: string; lab_name: string; source_unit: string; target_unit: string; factor: string; status: string; rationale: string }[];
  note: string;
}

export interface ActivityResponse {
  active_query: { cohort_id: string; name: string; count: number | null; suppressed: boolean; display_value: string };
  recent_runs: ProcessingRun[];
  recent_reports: ReportSummary[];
  recent_events: PrivacyEvent[];
  privacy_summary: PrivacyStatusResponse["query_metrics"];
}
