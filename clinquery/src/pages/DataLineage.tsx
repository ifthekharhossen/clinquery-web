import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, AlertTriangle, ShieldCheck, Database, Clock, GitBranch } from "lucide-react";
import { Page, Badge, Bar, SectionHeader } from "../components/shared/ui";
import { api } from "../services/api";
import type { LineageResponse, LineageStage, ProcessingRun } from "../types";

const CATEGORY_TOP: Record<string, string> = {
  Input: "border-t-blue/80",
  Validation: "border-t-blue/80",
  Quality: "border-t-warn/80",
  Normalization: "border-t-cyan/80",
  Privacy: "border-t-violet/80",
  Storage: "border-t-ok/80",
  Analysis: "border-t-ok/80",
  "Disclosure Control": "border-t-violet/80",
};

export default function DataLineage() {
  const [runs, setRuns] = useState<ProcessingRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [lineage, setLineage] = useState<LineageResponse>();
  const [activeStage, setActiveStage] = useState<LineageStage>();
  const [error, setError] = useState("");

  useEffect(() => {
    api.lineageRuns()
      .then((r) => {
        setRuns(r.runs);
        if (r.runs.length > 0) setSelectedRunId(r.runs[0].run_id);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load runs"));
  }, []);

  useEffect(() => {
    if (!selectedRunId) return;
    api.lineage(selectedRunId)
      .then((res) => {
        setLineage(res);
        setActiveStage(res.stages[0]);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load lineage"));
  }, [selectedRunId]);

  return (
    <Page
      title="Data Lineage & Explainability"
      sub="Trace how raw synthetic CSV rows move through schema checks, validation, normalization, pseudonymization, SQLite storage, and privacy-checked aggregation."
      actions={
        runs.length > 0 && (
          <select aria-label="Select processing run" className="field text-xs" value={selectedRunId} onChange={(e) => setSelectedRunId(e.target.value)}>
            {runs.map((r) => (
              <option key={r.run_id} value={r.run_id}>
                Run: {r.run_id} ({r.pipeline_version})
              </option>
            ))}
          </select>
        )
      }
    >
      {error ? (
        <section className="card text-warn text-sm">{error}</section>
      ) : !lineage ? (
        <section className="card text-sm text-muted py-10 text-center">Loading pipeline lineage graph…</section>
      ) : (
        <>
          <section className="card grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
            {[
              { Icon: Database, label: "Processing Run ID", val: <span className="font-mono text-white font-medium">{lineage.run.run_id}</span>, cls: "text-cyan border-cyan/25 bg-cyan/10" },
              { Icon: Clock, label: "Measured Duration", val: <span className="text-white font-medium">{lineage.run.duration_label}</span>, cls: "text-blue border-blue/25 bg-blue/10" },
              { Icon: CheckCircle2, label: "Input → Accepted", val: <span className="text-white font-medium tabular-nums">{lineage.run.total_input_rows.toLocaleString()} → {lineage.run.total_accepted_rows.toLocaleString()}</span>, cls: "text-ok border-ok/25 bg-ok/10" },
              { Icon: ShieldCheck, label: "Raw Rows Exposed", val: <span className="text-ok font-medium">None (Aggregate only)</span>, cls: "text-violet border-violet/25 bg-violet/10" },
            ].map(({ Icon, label, val, cls }) => (
              <div key={label} className="flex items-center gap-3 min-w-0">
                <div className={`icon-chip ${cls}`}><Icon size={15} /></div>
                <div className="min-w-0">
                  <div className="text-[10.5px] uppercase tracking-[0.08em] text-muted">{label}</div>
                  <div className="mt-0.5 truncate">{val}</div>
                </div>
              </div>
            ))}
          </section>

          <div className="grid xl:grid-cols-12 gap-4 items-start">
            <section className="card xl:col-span-8 space-y-4 min-w-0">
              <SectionHeader
                title={`Interactive Pipeline DAG (${lineage.stages.length} Stages)`}
                sub="Select any stage node to inspect rules, retention, and aggregate rejection reasons."
                icon={<GitBranch size={15} />}
              />

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {lineage.stages.map((st, idx) => {
                  const selected = activeStage?.id === st.id;
                  const hasRej = st.rejected_count > 0;
                  const retention =
                    st.input_count && st.input_count > 0 && st.output_count !== null
                      ? Math.min(100, (st.output_count / st.input_count) * 100)
                      : 100;
                  return (
                    <button
                      key={st.id}
                      onClick={() => setActiveStage(st)}
                      className={`relative rounded-xl border border-t-2 p-3.5 text-left transition-all flex flex-col justify-between gap-2.5 ${
                        CATEGORY_TOP[st.category] ?? "border-t-cyan/60"
                      } ${
                        selected
                          ? "bg-raised border-cyan/70 shadow-card-hover ring-1 ring-cyan/25"
                          : hasRej
                          ? "bg-raised/55 border-warn/35 hover:border-cyan/55"
                          : "bg-raised/40 border-line hover:border-cyan/45 hover:bg-raised/65"
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[10px] uppercase tracking-[0.1em] text-muted font-semibold">
                            {st.order}. {st.category}
                          </span>
                          {hasRej ? <AlertTriangle size={13} className="text-warn shrink-0" /> : <CheckCircle2 size={13} className="text-ok shrink-0" />}
                        </div>
                        <div className="text-[13.5px] font-medium text-white leading-snug">{st.name}</div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-line">
                        <div className="flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-muted">Out: <b className="text-white">{st.output_count !== null ? st.output_count.toLocaleString() : "<10"}</b></span>
                          {hasRej ? (
                            <span className="text-warn font-semibold">-{st.rejected_count.toLocaleString()}</span>
                          ) : (
                            <span className="text-ok">0 dropped</span>
                          )}
                        </div>
                        <Bar value={retention} tone={hasRej ? "warn" : "ok"} />
                      </div>

                      {idx < lineage.stages.length - 1 && (idx + 1) % 3 !== 0 && (
                        <ArrowRight size={12} className="hidden lg:block absolute -right-2.5 top-1/2 -translate-y-1/2 text-cyan/55 pointer-events-none z-10" />
                      )}
                    </button>
                  );
                })}
              </div>
              {lineage.run.notes && (
                <p className="text-[11px] text-muted pt-3 border-t border-line leading-relaxed">{lineage.run.notes}</p>
              )}
            </section>

            <aside className="card-accent xl:col-span-4 space-y-4 min-w-0 xl:sticky xl:top-[76px]">
              {!activeStage ? (
                <p className="text-sm text-muted">Select a stage to inspect its rules and rejection counts.</p>
              ) : (
                <>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <span className="pill-cyan">Stage {activeStage.order} · {activeStage.category}</span>
                      <Badge v={activeStage.status} />
                    </div>
                    <h3 className="text-lg font-semibold text-white">{activeStage.name}</h3>
                    <p className="text-xs text-muted mt-1 leading-relaxed">{activeStage.description}</p>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-side/85 p-2.5 border border-line">
                      <div className="text-[10px] uppercase tracking-wider text-muted">Input</div>
                      <div className="text-xs sm:text-sm font-semibold text-white tabular-nums mt-1">{activeStage.input_count !== null ? activeStage.input_count.toLocaleString() : "<10"}</div>
                    </div>
                    <div className="rounded-xl bg-side/85 p-2.5 border border-line">
                      <div className="text-[10px] uppercase tracking-wider text-muted">Output</div>
                      <div className="text-xs sm:text-sm font-semibold tabular-nums text-ok mt-1">{activeStage.output_count !== null ? activeStage.output_count.toLocaleString() : "<10"}</div>
                    </div>
                    <div className="rounded-xl bg-side/85 p-2.5 border border-line">
                      <div className="text-[10px] uppercase tracking-wider text-muted">Dropped</div>
                      <div className={`text-xs sm:text-sm font-semibold tabular-nums mt-1 ${activeStage.rejected_count > 0 ? "text-warn" : "text-muted"}`}>
                        {activeStage.rejected_count.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted mb-2">Validation & Transform Rules</div>
                    <ul className="space-y-1.5 text-xs text-text/90">
                      {activeStage.rules.map((r, i) => (
                        <li key={i} className="rounded-lg bg-raised/50 border border-line px-3 py-2 leading-relaxed">
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted mb-2">Aggregate Rejection Reasons</div>
                    {activeStage.rejection_reasons.length === 0 ? (
                      <p className="text-xs text-muted">Zero rows dropped at this stage.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {activeStage.rejection_reasons.map((rr, i) => (
                          <div key={i} className="rounded-xl border border-warn/30 bg-warn/[0.06] p-3 text-xs flex items-start justify-between gap-2.5">
                            <div>
                              <div className="font-medium text-white">{rr.file}</div>
                              <div className="text-muted mt-0.5 leading-relaxed">{rr.reason}</div>
                            </div>
                            <span className="font-semibold text-warn tabular-nums shrink-0">{rr.rows.toLocaleString()}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        </>
      )}
    </Page>
  );
}
