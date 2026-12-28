import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, Play, ShieldCheck, ArrowRight, Stethoscope, Pill, FlaskConical, CalendarCheck } from "lucide-react";
import { Page, Badge } from "../components/shared/ui";
import { api } from "../services/api";
import { useWorkspace } from "../state/WorkspaceContext";
import type { Filters } from "../types";

const fixed: Filters = {
  diagnosis: "Type 2 diabetes (44054006)",
  medication: "Metformin, earliest START",
  lab: "HbA1c (LOINC 4548-4), %",
  threshold: 5.7,
  minAge: 18,
  dateRule: "Later calendar day than first metformin",
};

export default function ResearchQuery() {
  const { queryResult: res, setQueryResult: setRes, queryHistory: history, addQueryHistory, refreshStatus } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = useNavigate();

  const exec = async () => {
    setBusy(true);
    setError("");
    setRes(undefined);
    try {
      const r = await api.query(fixed);
      setRes(r);
      addQueryHistory(`${new Date().toLocaleTimeString()}: Fixed challenge query → ${r.count}`);
      void refreshStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Query failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Research Workspace"
      sub="Execute the locked, verified challenge baseline query against the processed pseudonymized dataset."
      actions={
        <button className="btn-secondary" onClick={() => go("/cohorts")}>
          Open Cohort Builder <ArrowRight size={14} />
        </button>
      }
    >
      <section className="card-accent border-violet/35">
        <div className="flex flex-wrap items-center gap-2 mb-2.5">
          <span className="pill-violet">
            <Lock size={11} /> Locked Baseline Specification
          </span>
          <span className="pill-ok">
            <ShieldCheck size={11} /> Privacy Minimum: k ≥ 10
          </span>
        </div>
        <p className="text-base sm:text-lg font-medium leading-relaxed text-white">
          How many patients aged 18 or over when they started metformin, with type 2 diabetes, had at least one HbA1c above 5.7% after their first metformin date?
        </p>
      </section>

      <div className="grid lg:grid-cols-2 gap-4 items-stretch">
        <section className="card space-y-3">
          {[
            { Icon: Stethoscope, label: "Diagnosis", text: <>Type 2 diabetes — SNOMED <span className="code-chip">44054006</span> or exact description “Diabetes”</> },
            { Icon: Pill, label: "Medication", text: <>Metformin — earliest calendar <span className="code-chip">START</span> date</> },
            { Icon: FlaskConical, label: "Laboratory test", text: <>HbA1c — LOINC <span className="code-chip">4548-4</span>, strictly unit <span className="code-chip">%</span></> },
            { Icon: CalendarCheck, label: "Eligibility & Temporal Rule", text: <>Completed age ≥18 on first metformin date; HbA1c &gt;5.7% on a strictly later calendar day.</> },
          ].map(({ Icon, label, text }) => (
            <div key={label} className="flex items-start gap-3 rounded-xl bg-raised/45 border border-line p-3">
              <div className="icon-chip text-cyan mt-0.5"><Icon size={15} /></div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</div>
                <p className="text-sm text-text mt-1 leading-relaxed">{text}</p>
              </div>
            </div>
          ))}
          <div className="pt-2 flex flex-wrap gap-2">
            <button className="btn" disabled={busy} onClick={exec}>
              <Play size={14} /> {busy ? "Querying…" : "Execute verified query"}
            </button>
            <button className="btn-secondary" onClick={() => go("/reports")}>
              Generate report
            </button>
          </div>
          <p className="text-xs text-muted leading-relaxed">
            Query dimensions are locked on this endpoint to eliminate differencing risk. Use Cohort Builder for exploratory criteria under centralized suppression.
          </p>
        </section>

        <section className="card-accent flex flex-col justify-between">
          {busy ? (
            <p className="text-sm text-muted py-12 text-center">Running parameterized aggregate query…</p>
          ) : error ? (
            <div>
              <h2 className="text-bad text-lg">Query unavailable</h2>
              <p className="mt-2 text-sm text-muted">{error}</p>
            </div>
          ) : !res ? (
            <div className="my-auto py-12 text-center space-y-2">
              <p className="text-sm text-muted">Execute the verified baseline query to retrieve the live backend result.</p>
            </div>
          ) : (
            <div className="flex flex-col h-full justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="pill-ok">Live backend result</span>
                  <Badge v="PASS" />
                </div>
                <div className="my-6 py-6 rounded-xl bg-side/80 border border-line text-center">
                  <div className="text-[11px] uppercase tracking-[0.14em] text-muted font-medium">Qualifying Unique Patients</div>
                  <div className="font-display text-6xl sm:text-7xl font-semibold text-cyan mt-2 tabular-nums leading-none">{res.count}</div>
                  <div className="text-xs text-ok mt-3">Zero individual patient records returned</div>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="pill-muted">Privacy minimum: k ≥ {res.privacy_minimum ?? 10}</span>
                  <span className="pill-cyan">Threshold: &gt;{res.threshold ?? 5.7}{res.unit ?? "%"}</span>
                </div>
              </div>
              {res.disclosure_model && (
                <p className="text-[11px] text-muted mt-5 pt-3 border-t border-line leading-relaxed">{res.disclosure_model}</p>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="card text-sm">
        <h2 className="text-[15px] font-semibold text-white mb-2.5">Session query history</h2>
        {history.length ? (
          <div className="space-y-1.5">
            {history.map((h, i) => (
              <div key={i} className="rounded-lg bg-raised/50 border border-line px-3 py-2 text-xs font-mono text-text/90">
                {h}
              </div>
            ))}
          </div>
        ) : (
          <span className="text-xs text-muted">No queries executed in this session.</span>
        )}
      </section>
    </Page>
  );
}
