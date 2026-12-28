import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Database,
  Users,
  ShieldCheck,
  Search,
  Filter,
  BarChart3,
  GitBranch,
  FileText,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Activity,
} from "lucide-react";
import { Page, Stat, Badge, Bar, SectionHeader } from "../components/shared/ui";
import Pipeline from "../components/dashboard/Pipeline";
import { Columns, Donut } from "../components/charts/Charts";
import { api } from "../services/api";
import type { ActivityResponse, OverviewData } from "../types";

export default function Overview() {
  const go = useNavigate();
  const [data, setData] = useState<OverviewData>();
  const [activity, setActivity] = useState<ActivityResponse>();
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.all([api.overview(), api.activity()])
      .then(([ov, act]) => {
        if (alive) {
          setData(ov);
          setActivity(act);
        }
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : "Failed to load overview");
      });
    return () => {
      alive = false;
    };
  }, []);

  const files = data?.files ?? [];
  const totalMissing = files.reduce((s, f) => s + f.missing_values, 0);
  const acceptRate = data && data.total_input_rows > 0 ? (data.total_accepted_rows / data.total_input_rows) * 100 : 0;

  return (
    <Page
      title="Clinical Data Intelligence"
      sub="Live dataset readiness, verified baseline cohort, and privacy-governed processing telemetry from the local SQLite store."
      actions={
        <>
          <button className="btn-secondary" onClick={() => go("/cohorts")}>
            <Filter size={15} /> Build Cohort
          </button>
          <button className="btn" onClick={() => go("/query")}>
            <Search size={15} /> Run Baseline Query
          </button>
        </>
      }
    >
      <Pipeline complete={!!data} />

      {error ? (
        <section className="card border-warn/40">
          <h2 className="text-warn flex items-center gap-2 text-base font-semibold">
            <AlertTriangle size={18} /> Backend data unavailable
          </h2>
          <p className="text-sm text-muted mt-2">{error}</p>
          <button className="btn mt-4" onClick={() => go("/ingestion")}>
            Open Data Ingestion
          </button>
        </section>
      ) : !data ? (
        <section className="card text-sm text-muted py-8 text-center">Loading live platform telemetry…</section>
      ) : (
        <>
          {/* Primary 4-column executive KPI strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <Stat
              label="Total Source Rows"
              value={data.total_input_rows.toLocaleString()}
              sub={`${data.total_accepted_rows.toLocaleString()} accepted · ${data.total_rejected_rows.toLocaleString()} rejected`}
              icon={<Database size={16} />}
              onClick={() => go("/quality")}
            />
            <Stat
              label="Pseudonymized Patients"
              value={data.patient_count.toLocaleString()}
              sub="HMAC-SHA256 keyed · 0 direct IDs"
              icon={<Users size={16} />}
              tone="cyan"
              onClick={() => go("/privacy")}
            />
            <Stat
              label="Active Baseline Cohort"
              value={activity?.active_query.display_value ?? "—"}
              sub="T2D · Metformin · HbA1c > 5.7%"
              icon={<Search size={16} />}
              tone="ok"
              onClick={() => go("/query")}
            />
            <Stat
              label="Privacy Enforcement"
              value="k ≥ 10"
              sub={`${activity?.privacy_summary.remaining_hourly_budget ?? 60}/hr query budget remaining`}
              icon={<ShieldCheck size={16} />}
              tone="violet"
              onClick={() => go("/privacy")}
            />
          </div>

          {/* Balanced Register Table + Center-Labeled Donut */}
          <div className="grid lg:grid-cols-3 gap-4 items-stretch">
            <section className="card lg:col-span-2 min-w-0 flex flex-col justify-between">
              <div>
                <SectionHeader
                  title="Source File Processing Register"
                  sub="Exact row counts measured from the latest local SQLite pipeline run."
                  action={
                    <button className="text-xs font-medium text-cyan hover:underline inline-flex items-center gap-1 whitespace-nowrap" onClick={() => go("/lineage")}>
                      View lineage <ArrowRight size={13} />
                    </button>
                  }
                />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="table-head">
                        <th className="text-left py-2.5 pr-3">File</th>
                        <th className="text-right py-2.5 px-2">Input</th>
                        <th className="text-right py-2.5 px-2">Accepted</th>
                        <th className="text-right py-2.5 px-2">Rejected</th>
                        <th className="text-right py-2.5 px-2">Duplicates</th>
                        <th className="text-right py-2.5 pl-2">Missing Num.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {files.map((f) => (
                        <tr className="border-t border-white/[0.05] hover:bg-raised/45 transition-colors" key={f.file}>
                          <td className="py-3 pr-3 font-medium text-white whitespace-nowrap">{f.file}</td>
                          <td className="py-3 px-2 text-right tabular-nums text-text">{f.input_rows.toLocaleString()}</td>
                          <td className="py-3 px-2 text-right tabular-nums text-ok">{f.accepted_rows.toLocaleString()}</td>
                          <td className={`py-3 px-2 text-right tabular-nums ${f.rejected_rows > 0 ? "text-bad font-medium" : "text-muted"}`}>{f.rejected_rows.toLocaleString()}</td>
                          <td className={`py-3 px-2 text-right tabular-nums ${f.duplicate_rows > 0 ? "text-warn font-medium" : "text-muted"}`}>{f.duplicate_rows.toLocaleString()}</td>
                          <td className="py-3 pl-2 text-right tabular-nums text-muted">{f.missing_values.toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line bg-raised/35 font-semibold text-white">
                        <td className="py-2.5 pr-3 pl-2 rounded-bl-lg">Total</td>
                        <td className="py-2.5 px-2 text-right tabular-nums">{data.total_input_rows.toLocaleString()}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-ok">{data.total_accepted_rows.toLocaleString()}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-bad">{data.total_rejected_rows.toLocaleString()}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-warn">{data.total_duplicate_rows.toLocaleString()}</td>
                        <td className="py-2.5 pl-2 pr-2 text-right tabular-nums text-muted rounded-br-lg">{totalMissing.toLocaleString()}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
              <div className="pt-4 mt-4 border-t border-line space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted">Overall row acceptance rate</span>
                  <span className="font-semibold text-ok tabular-nums">{acceptRate.toFixed(2)}%</span>
                </div>
                <Bar value={acceptRate} tone="ok" />
              </div>
            </section>

            <section className="card min-w-0 flex flex-col justify-between">
              <SectionHeader title="Row Disposition" sub="Accepted, rejected, and exact duplicates skipped." />
              <Donut
                centerValue={data.total_input_rows.toLocaleString()}
                centerLabel="Total Input Rows"
                data={[
                  { name: "Accepted", value: data.total_accepted_rows },
                  { name: "Rejected", value: data.total_rejected_rows },
                  { name: "Duplicates", value: data.total_duplicate_rows },
                ]}
              />
            </section>
          </div>

          {/* Volume Bar Chart + Recent Platform Activity */}
          <div className="grid lg:grid-cols-2 gap-4 items-stretch">
            <section className="card min-w-0">
              <SectionHeader
                title="Input Records by File (Log Scale)"
                sub="Orders-of-magnitude volume across the four clinical CSV tables."
              />
              <Columns log data={files.map((f) => ({ name: f.file.replace(".csv", ""), value: f.input_rows }))} />
            </section>

            <section className="card min-w-0">
              <SectionHeader
                title="Recent Platform Activity"
                sub="Live records from processing runs, reports, and the privacy audit log."
                icon={<Activity size={15} />}
                action={
                  <button className="text-xs font-medium text-cyan hover:underline inline-flex items-center gap-1 whitespace-nowrap" onClick={() => go("/audit")}>
                    Full log <ArrowRight size={13} />
                  </button>
                }
              />
              <div className="space-y-2.5 text-xs">
                {(activity?.recent_runs ?? []).slice(0, 2).map((r) => (
                  <div key={r.run_id} className="flex items-start justify-between gap-3 rounded-xl bg-raised/55 border border-line p-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CheckCircle2 size={15} className="text-ok shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-medium text-white">Run <span className="font-mono text-cyan">{r.run_id}</span></div>
                        <div className="text-muted mt-0.5">{r.total_input_rows.toLocaleString()} rows · Duration: {r.duration_label}</div>
                      </div>
                    </div>
                    <Badge v={r.status} />
                  </div>
                ))}
                {(activity?.recent_events ?? []).slice(0, 3).map((ev) => (
                  <div key={ev.id} className="flex items-start justify-between gap-3 rounded-xl bg-raised/35 border border-white/[0.06] p-3">
                    <div className="min-w-0">
                      <div className="font-medium text-white capitalize">{ev.event_type.replace(/_/g, " ")}</div>
                      <div className="text-muted mt-0.5 leading-relaxed">{ev.detail}</div>
                    </div>
                    <Badge v={ev.risk_level} />
                  </div>
                ))}
                {!activity?.recent_events?.length && !activity?.recent_runs?.length && (
                  <p className="text-muted py-4 text-center">No recent events recorded yet.</p>
                )}
              </div>
            </section>
          </div>

          {/* Guided Research Workflow */}
          <section className="card">
            <SectionHeader
              title="Guided Research Workflow"
              sub="Navigate end-to-end across ClinQuery 2.0 using the active synthetic dataset."
            />
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { num: "01", title: "Build Cohort", desc: "Compose AND/OR inclusion and exclusion criteria with live attrition.", to: "/cohorts", Icon: Filter, cls: "text-cyan border-cyan/25 bg-cyan/10" },
                { num: "02", title: "Explore Analytics", desc: "Inspect age, diagnosis, medication and unit-safe lab distributions.", to: "/analytics", Icon: BarChart3, cls: "text-blue border-blue/25 bg-blue/10" },
                { num: "03", title: "Verify Lineage", desc: "Trace every row from CSV ingestion to the aggregate count.", to: "/lineage", Icon: GitBranch, cls: "text-violet border-violet/25 bg-violet/10" },
                { num: "04", title: "Export Report", desc: "Generate reproducible PDF and CSV summaries with limitations.", to: "/reports", Icon: FileText, cls: "text-ok border-ok/25 bg-ok/10" },
              ].map(({ num, title, desc, to, Icon, cls }) => (
                <button key={to} onClick={() => go(to)} className="rounded-xl bg-raised/50 border border-line p-4 text-left lift flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className={`icon-chip ${cls}`}><Icon size={15} /></span>
                    <span className="font-mono text-[11px] text-muted/70">{num}</span>
                  </div>
                  <div className="font-medium text-sm text-white">{title}</div>
                  <p className="text-xs text-muted leading-relaxed">{desc}</p>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </Page>
  );
}
