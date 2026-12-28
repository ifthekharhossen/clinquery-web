import { useEffect, useState } from "react";
import { ShieldCheck, FlaskConical, Lock, AlertTriangle, Shield } from "lucide-react";
import { Page, Stat, Badge, SectionHeader } from "../components/shared/ui";
import { api } from "../services/api";
import type { PrivacyStatusResponse } from "../types";

type Test = { id: string; name: string; input: string; value?: string; unit?: string; expected: string };
const cases: Test[] = [
  { id: "wrong_unit", name: "Wrong laboratory unit", input: "HbA1c reported in mmol/mol", unit: "mmol/mol", expected: "Reject incompatible unit for percent-based query." },
  { id: "impossible_date", name: "Impossible / malformed date", input: "2026-02-31", value: "2026-02-31", expected: "Reject impossible calendar date." },
  { id: "unknown_patient", name: "Unknown patient reference", input: "PATIENT-UNKNOWN-TEST", value: "PATIENT-UNKNOWN-TEST", expected: "Reject orphan child rows with no parent key." },
  { id: "small_count", name: "Small aggregate count", input: "Test count = 4 (< 10)", value: "4", expected: "Suppress aggregate counts below 10." },
];

export default function PrivacyCenter() {
  const [status, setStatus] = useState<PrivacyStatusResponse>();
  const [error, setError] = useState("");
  const [results, setResults] = useState<Record<string, { passed: boolean; message: string }>>({});
  const [busy, setBusy] = useState("");

  useEffect(() => {
    api.privacyStatus().then(setStatus).catch((e) => setError(e instanceof Error ? e.message : "Failed to load privacy status"));
  }, []);

  const runTest = async (t: Test) => {
    setBusy(t.id);
    try {
      const r = await api.validate(t.id, t.value, t.unit);
      setResults((prev) => ({ ...prev, [t.id]: r }));
    } catch (e) {
      setResults((prev) => ({ ...prev, [t.id]: { passed: false, message: e instanceof Error ? e.message : "Validation failed" } }));
    } finally {
      setBusy("");
    }
  };

  const executed = Object.values(results);

  return (
    <Page
      title="Privacy & Governance Center"
      sub="Centralized disclosure control engine enforcing pseudonymization, k ≥ 10 suppression, complementary suppression, differencing checks, and live backend validations."
    >
      {error ? (
        <section className="card text-warn text-sm">{error}</section>
      ) : !status ? (
        <section className="card text-sm text-muted py-10 text-center">Loading governance status…</section>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <Stat label="Minimum Cell Size" value={`k ≥ ${status.minimum_cell_size}`} sub="Server-enforced centrally" icon={<ShieldCheck size={16} />} tone="ok" />
            <Stat label="Hourly Query Budget" value={`${status.query_metrics.remaining_hourly_budget} / ${status.rate_limit_per_hour}`} sub={`${status.query_metrics.queries_last_hour} used last hour`} icon={<Lock size={16} />} tone="cyan" />
            <Stat label="Suppressed Events" value={status.query_metrics.suppressed_events} sub={`${status.query_metrics.differencing_blocks} differencing blocks`} icon={<AlertTriangle size={16} />} tone="warn" />
            <Stat label="Direct IDs Stored" value={status.direct_identifiers_stored ? "Yes" : "No"} sub="HMAC-SHA256 pseudonyms" icon={<Shield size={16} />} tone="violet" />
          </div>

          <section className="card-accent space-y-3">
            <SectionHeader
              title="Disclosure Control Model (Accurate Classification)"
              sub={status.disclosure_model}
              icon={<Shield size={15} />}
            />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-xl bg-side/85 border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Complementary Suppression</div><div className="text-ok font-semibold mt-1">Enabled</div></div>
              <div className="rounded-xl bg-side/85 border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Differencing Checks</div><div className="text-ok font-semibold mt-1">Enabled (delta 1–9)</div></div>
              <div className="rounded-xl bg-side/85 border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Arbitrary SQL</div><div className="text-ok font-semibold mt-1">Disabled</div></div>
              <div className="rounded-xl bg-side/85 border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Formal Diff. Privacy</div><div className="text-muted font-semibold mt-1">Not Implemented</div></div>
            </div>
          </section>

          <section className="card">
            <SectionHeader title="Active Controls & Prototype Boundaries" sub="Transparent accounting of what is implemented versus future institutional requirements." />
            <div className="grid md:grid-cols-2 gap-2.5">
              {status.controls.map((c) => (
                <div key={c.id} className="rounded-xl bg-raised/50 border border-line p-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white">{c.name}</div>
                    <p className="text-xs text-muted mt-1 leading-relaxed">{c.detail}</p>
                  </div>
                  <Badge v={c.status} />
                </div>
              ))}
            </div>
          </section>

          <section className="card space-y-3.5">
            <SectionHeader
              title="Live Backend Validation Lab"
              sub="Every check executes against the FastAPI server — zero browser-only simulations."
              icon={<FlaskConical size={15} />}
              action={
                <div className="flex items-center gap-2.5 text-xs">
                  <span className="text-muted">Executed <b className="text-white">{executed.length}/4</b> · Passed <b className="text-ok">{executed.filter((x) => x.passed).length}</b></span>
                  <button className="btn-secondary !py-1 !px-2.5 text-xs" disabled={executed.length === 0} onClick={() => setResults({})}>
                    Clear
                  </button>
                </div>
              }
            />
            <div className="grid md:grid-cols-2 gap-3">
              {cases.map((t) => (
                <div key={t.id} className="rounded-xl bg-raised/45 border border-line p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-medium text-white">{t.name}</h3>
                      {results[t.id] && <Badge v={results[t.id].passed ? "PASS" : "FAIL"} />}
                    </div>
                    <p className="text-xs text-muted leading-relaxed">
                      Input: <span className="code-chip">{t.input}</span>
                    </p>
                    <p className="text-xs text-muted leading-relaxed">Expected: {t.expected}</p>
                  </div>
                  <div className="space-y-2.5">
                    <button className="btn !py-1.5 !px-3.5 text-xs" disabled={!!busy} onClick={() => void runTest(t)}>
                      {busy === t.id ? "Testing…" : "Run backend test"}
                    </button>
                    {results[t.id] && (
                      <p className="text-xs bg-side rounded-lg p-2.5 border border-line text-text/85 leading-relaxed">
                        {results[t.id].message}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="text-[15px] font-semibold text-white mb-2.5">Important Privacy Limitations</h2>
            <ul className="list-disc pl-5 space-y-1.5 text-xs text-muted leading-relaxed">
              {status.limitations.map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          </section>
        </>
      )}
    </Page>
  );
}
