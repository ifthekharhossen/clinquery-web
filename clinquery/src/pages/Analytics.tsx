import { useCallback, useEffect, useState } from "react";
import { Download, Users, FlaskConical, Calendar, ShieldAlert, BarChart3, X } from "lucide-react";
import { Page, Stat, Badge, SectionHeader } from "../components/shared/ui";
import { Columns, HorizontalBars, TrendLine, Timeline } from "../components/charts/Charts";
import { api } from "../services/api";
import type { AnalyticsResponse, CompareCohortResponse, SavedCohort } from "../types";
import { downloadCsv } from "../utils/csv";

const BASELINE_ID = "baseline-t2d-metformin-hba1c";

export default function Analytics() {
  const [cohorts, setCohorts] = useState<SavedCohort[]>([]);
  const [cohortId, setCohortId] = useState("all");
  const [labCode, setLabCode] = useState("4548-4");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [data, setData] = useState<AnalyticsResponse>();
  const [compare, setCompare] = useState<CompareCohortResponse>();
  const [cmpA, setCmpA] = useState("all");
  const [cmpB, setCmpB] = useState(BASELINE_ID);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api.listCohorts().then((r) => setCohorts(r.cohorts)).catch(() => {});
  }, []);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.analytics({
        cohort_id: cohortId,
        lab_code: labCode,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      });
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load analytics");
      setData(undefined);
    } finally {
      setLoading(false);
    }
  }, [cohortId, labCode, dateFrom, dateTo]);

  useEffect(() => {
    void fetchAnalytics();
  }, [fetchAnalytics]);

  useEffect(() => {
    api.compareCohorts(cmpA, cmpB).then(setCompare).catch(() => setCompare(undefined));
  }, [cmpA, cmpB]);

  const exportApproved = () => {
    if (!data) return;
    const rows = [
      ...data.age_summary.distribution.map((b) => ({ section: "age_distribution", label: b.label, value: b.suppressed ? b.display_value : b.count, unit: "patients", suppressed: b.suppressed })),
      ...data.selected_lab.histogram.map((b) => ({ section: `lab_${data.selected_lab.code}`, label: b.label, value: b.suppressed ? b.display_value : b.count, unit: data.selected_lab.unit, suppressed: b.suppressed })),
    ];
    downloadCsv(`clinquery-analytics-${data.cohort_id}.csv`, rows);
  };

  const hasDateFilter = Boolean(dateFrom || dateTo);

  return (
    <Page
      title="Clinical Analytics"
      sub="Server-computed descriptive distributions, trends, cohort comparisons, and data completeness with primary and complementary suppression (k ≥ 10)."
      actions={
        <button className="btn-secondary" disabled={!data} onClick={exportApproved}>
          <Download size={14} /> Export aggregate CSV
        </button>
      }
    >
      {/* Filter Ribbon */}
      <section className="card grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
          <span>Cohort scope</span>
          <select className="field w-full normal-case tracking-normal text-sm" value={cohortId} onChange={(e) => setCohortId(e.target.value)}>
            <option value="all">All pseudonymized patients</option>
            {cohorts.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
          <span>Laboratory metric (unit-locked)</span>
          <select className="field w-full normal-case tracking-normal text-sm" value={labCode} onChange={(e) => setLabCode(e.target.value)}>
            {(data?.available_labs?.length ? data.available_labs : [{ code: "4548-4", description: "Hemoglobin A1c", unit: "%", count: 0 }]).map((l) => (
              <option key={`${l.code}-${l.unit}`} value={l.code}>
                {l.description} ({l.unit})
              </option>
            ))}
          </select>
        </label>
        <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
          <span>From date</span>
          <input type="date" className="field w-full normal-case tracking-normal text-sm" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </label>
        <div className="flex items-end gap-2">
          <label className="flex-1 text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
            <span>To date</span>
            <input type="date" className="field w-full normal-case tracking-normal text-sm" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </label>
          {hasDateFilter && (
            <button
              aria-label="Clear date filters"
              title="Clear date filters"
              className="btn-secondary !px-2.5 !py-2 shrink-0"
              onClick={() => { setDateFrom(""); setDateTo(""); }}
            >
              <X size={15} />
            </button>
          )}
        </div>
      </section>

      {error ? (
        <section className="card border-warn/40 text-sm text-warn">{error}</section>
      ) : loading || !data ? (
        <section className="card text-sm text-muted py-10 text-center">Computing server-side aggregate analytics…</section>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <Stat label="Sample Size (Patients)" value={data.sample_size.display_value} sub={data.cohort_label} icon={<Users size={16} />} tone="cyan" />
            <Stat label="Age (Mean / Median)" value={`${data.age_summary.stats.mean ?? "—"} / ${data.age_summary.stats.median ?? "—"}`} sub={`IQR ${data.age_summary.stats.q1 ?? "—"}–${data.age_summary.stats.q3 ?? "—"} yrs`} icon={<Calendar size={16} />} />
            <Stat label={`${data.selected_lab.code} Mean / Median`} value={`${data.selected_lab.stats.mean ?? "—"} / ${data.selected_lab.stats.median ?? "—"} ${data.selected_lab.unit}`} sub={data.selected_lab.suppressed ? "Suppressed (<10 patients)" : `${data.selected_lab.sample_observations?.toLocaleString() ?? 0} numeric obs · ${data.selected_lab.missing_numeric_count.toLocaleString()} missing`} icon={<FlaskConical size={16} />} tone="violet" />
            <Stat label="Privacy Minimum" value={`k ≥ ${data.privacy_minimum}`} sub="Primary + complementary suppression" icon={<ShieldAlert size={16} />} tone="ok" />
          </div>

          <div className="grid lg:grid-cols-2 gap-4 items-stretch">
            <section className="card min-w-0 flex flex-col justify-between">
              <SectionHeader
                title="Age Distribution"
                sub={data.age_summary.reference_note}
                action={data.age_summary.suppressed_bins > 0 ? <span className="pill-warn">{data.age_summary.suppressed_bins} suppressed</span> : undefined}
              />
              <Columns data={data.age_summary.distribution.map((b) => ({ name: b.label, value: b.suppressed ? 0 : (b.count ?? 0) }))} height={255} />
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted pt-3 mt-2 border-t border-line tabular-nums">
                <span>Min: <b className="text-text">{data.age_summary.stats.min ?? "—"}</b></span>
                <span>Q1: <b className="text-text">{data.age_summary.stats.q1 ?? "—"}</b></span>
                <span>Median: <b className="text-text">{data.age_summary.stats.median ?? "—"}</b></span>
                <span>Q3: <b className="text-text">{data.age_summary.stats.q3 ?? "—"}</b></span>
                <span>Max: <b className="text-text">{data.age_summary.stats.max ?? "—"}</b></span>
              </div>
            </section>

            <section className="card min-w-0 flex flex-col justify-between">
              <SectionHeader
                title={`${data.selected_lab.description} Histogram`}
                sub={data.selected_lab.unit_safety_note}
                action={<span className="pill-cyan">{data.selected_lab.unit || "unit"}</span>}
              />
              {data.selected_lab.suppressed ? (
                <p className="text-sm text-warn py-16 text-center">Distribution suppressed: fewer than 10 unique patients.</p>
              ) : (
                <Columns angleLabels height={255} tone="violet" data={data.selected_lab.histogram.map((b) => ({ name: b.label, value: b.suppressed ? 0 : (b.count ?? 0) }))} />
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted pt-3 mt-2 border-t border-line tabular-nums">
                <span>Mean: <b className="text-text">{data.selected_lab.stats.mean ?? "—"}</b></span>
                <span>Median: <b className="text-text">{data.selected_lab.stats.median ?? "—"}</b></span>
                <span>IQR: <b className="text-text">{data.selected_lab.stats.q1 ?? "—"}–{data.selected_lab.stats.q3 ?? "—"}</b></span>
                <span>Range: <b className="text-text">{data.selected_lab.stats.min ?? "—"}–{data.selected_lab.stats.max ?? "—"}</b></span>
              </div>
            </section>
          </div>

          <div className="grid lg:grid-cols-2 gap-4 items-stretch">
            <section className="card min-w-0">
              <SectionHeader
                title={`${data.selected_lab.code} Yearly Trend (Mean vs Median)`}
                sub="Years with fewer than 10 unique patients are suppressed."
              />
              <TrendLine
                unit={data.selected_lab.unit}
                data={data.selected_lab.trend_by_year.map((t) => ({ name: t.year, mean: t.suppressed ? null : t.mean, median: t.suppressed ? null : t.median }))}
              />
            </section>

            <section className="card min-w-0">
              <SectionHeader
                title="Active Patients Observed by Year"
                sub="Unique patients with ≥1 observation (recent 15 years with data)."
              />
              <Timeline data={data.observation_volume_trend.map((b) => ({ name: b.label, value: b.suppressed ? 0 : (b.count ?? 0) }))} />
            </section>
          </div>

          <div className="grid lg:grid-cols-2 gap-4 items-stretch">
            <section className="card min-w-0">
              <SectionHeader
                title="Top Diagnoses (Unique Patients)"
                action={data.top_diagnoses.suppressed_count > 0 ? <span className="pill-warn">{data.top_diagnoses.suppressed_count} suppressed</span> : undefined}
              />
              <HorizontalBars data={data.top_diagnoses.items.filter((x) => !x.suppressed).map((x) => ({ name: x.label, value: x.count ?? 0 }))} tone="cyan" />
            </section>

            <section className="card min-w-0">
              <SectionHeader
                title="Top Medications (Normalized Label)"
                action={data.top_medications.suppressed_count > 0 ? <span className="pill-warn">{data.top_medications.suppressed_count} suppressed</span> : undefined}
              />
              <HorizontalBars data={data.top_medications.items.filter((x) => !x.suppressed).map((x) => ({ name: x.label, value: x.count ?? 0 }))} tone="violet" />
            </section>
          </div>

          <section className="card space-y-3.5">
            <SectionHeader
              title="Descriptive Cohort Comparison"
              sub="Side-by-side summary statistics without asserting causation."
              icon={<BarChart3 size={15} />}
              action={
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select aria-label="Comparison cohort A" className="field !py-1.5" value={cmpA} onChange={(e) => setCmpA(e.target.value)}>
                    <option value="all">All Patients</option>
                    {cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <span className="text-muted">vs</span>
                  <select aria-label="Comparison cohort B" className="field !py-1.5" value={cmpB} onChange={(e) => setCmpB(e.target.value)}>
                    <option value="all">All Patients</option>
                    {cohorts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              }
            />
            {compare && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[540px] text-sm">
                  <thead>
                    <tr className="table-head">
                      <th className="text-left py-2.5 pr-3">Metric</th>
                      <th className="text-right py-2.5 px-3">{compare.cohort_a.label}</th>
                      <th className="text-right py-2.5 pl-3 text-cyan">{compare.cohort_b.label}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-t border-white/[0.05]"><td className="py-2.5 pr-3 text-muted">Patients</td><td className="py-2.5 px-3 text-right tabular-nums text-white font-semibold">{compare.cohort_a.display_value}</td><td className="py-2.5 pl-3 text-right tabular-nums text-cyan font-semibold bg-cyan/[0.03]">{compare.cohort_b.display_value}</td></tr>
                    <tr className="border-t border-white/[0.05]"><td className="py-2.5 pr-3 text-muted">Age Mean / Median (yrs)</td><td className="py-2.5 px-3 text-right tabular-nums">{compare.cohort_a.age.mean ?? "—"} / {compare.cohort_a.age.median ?? "—"}</td><td className="py-2.5 pl-3 text-right tabular-nums bg-cyan/[0.03]">{compare.cohort_b.age.mean ?? "—"} / {compare.cohort_b.age.median ?? "—"}</td></tr>
                    <tr className="border-t border-white/[0.05]"><td className="py-2.5 pr-3 text-muted">HbA1c Mean / Median (%)</td><td className="py-2.5 px-3 text-right tabular-nums">{compare.cohort_a.hba1c.mean ?? "—"} / {compare.cohort_a.hba1c.median ?? "—"}</td><td className="py-2.5 pl-3 text-right tabular-nums bg-cyan/[0.03]">{compare.cohort_b.hba1c.mean ?? "—"} / {compare.cohort_b.hba1c.median ?? "—"}</td></tr>
                    <tr className="border-t border-white/[0.05]"><td className="py-2.5 pr-3 text-muted">HbA1c IQR (Q1–Q3 %)</td><td className="py-2.5 px-3 text-right tabular-nums">{compare.cohort_a.hba1c.q1 ?? "—"}–{compare.cohort_a.hba1c.q3 ?? "—"}</td><td className="py-2.5 pl-3 text-right tabular-nums bg-cyan/[0.03]">{compare.cohort_b.hba1c.q1 ?? "—"}–{compare.cohort_b.hba1c.q3 ?? "—"}</td></tr>
                  </tbody>
                </table>
                <p className="text-[11px] text-muted mt-2.5">{compare.note}</p>
              </div>
            )}
          </section>

          <section className="card">
            <SectionHeader title="Dataset Completeness by Source File" />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-sm">
                <thead>
                  <tr className="table-head">
                    <th className="text-left py-2.5 pr-3">File</th>
                    <th className="text-right py-2.5 px-2">Input</th>
                    <th className="text-right py-2.5 px-2">Accepted</th>
                    <th className="text-right py-2.5 px-2">Missing Num.</th>
                    <th className="text-right py-2.5 pl-2">Acceptance Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {data.data_completeness.map((r) => (
                    <tr key={r.file} className="border-t border-white/[0.05] hover:bg-raised/40">
                      <td className="py-2.5 pr-3 font-medium text-white">{r.file}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums">{r.input_rows.toLocaleString()}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-ok">{r.accepted_rows.toLocaleString()}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-muted">{r.missing_values.toLocaleString()}</td>
                      <td className="py-2.5 pl-2 text-right">
                        <Badge v={r.acceptance_rate >= 99 ? "PASS" : "Warning"} />{" "}
                        <span className="ml-1 tabular-nums text-xs">{r.acceptance_rate}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card text-xs text-muted space-y-1.5">
            <b className="text-white block">Statistical Interpretation Notes</b>
            {data.statistical_notes.map((n, i) => <p key={i}>• {n}</p>)}
          </section>
        </>
      )}
    </Page>
  );
}
