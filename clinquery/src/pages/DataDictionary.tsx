import { useCallback, useEffect, useState } from "react";
import { Search, BookOpen, ArrowRightLeft, X } from "lucide-react";
import { Page, Stat, Badge, SectionHeader } from "../components/shared/ui";
import { api } from "../services/api";
import type { DictionaryResponse } from "../types";

const QUICK_LOOKUPS = ["4548-4", "metformin", "44054006", "33914-3"];

export default function DataDictionary() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [data, setData] = useState<DictionaryResponse>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (qVal: string, catVal: string) => {
    setBusy(true);
    setError("");
    try {
      setData(await api.dictionary({ q: qVal, category: catVal, limit: 80 }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dictionary");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(query, category), 180);
    return () => clearTimeout(t);
  }, [query, category, load]);

  return (
    <Page
      title="Clinical Data Dictionary"
      sub="Searchable terminology extracted directly from the imported dataset — diagnoses, normalized medications, LOINC labs, and unit-conversion safety rules."
    >
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Stat label="Unique Diagnoses" value={data.summary.unique_diagnoses.toLocaleString()} tone="cyan" />
          <Stat label="Medication Labels" value={data.summary.unique_medications.toLocaleString()} tone="violet" />
          <Stat label="Lab Codes (LOINC)" value={data.summary.unique_lab_codes.toLocaleString()} />
          <Stat label="Safe Conversions" value={data.summary.supported_conversions} tone="ok" />
          <Stat label="Blocked Conversions" value={data.summary.blocked_conversions} tone="warn" />
        </div>
      )}

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              aria-label="Search clinical dictionary"
              type="text"
              className="field w-full pl-9 pr-9"
              placeholder="Search SNOMED / LOINC / RxNorm code, drug, description, or unit…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-white p-0.5"
                onClick={() => setQuery("")}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="inline-flex rounded-lg border border-line bg-side p-0.5 text-xs">
            {[
              ["all", "All"],
              ["diagnosis", "Diagnoses"],
              ["medication", "Medications"],
              ["laboratory", "Labs & Units"],
            ].map(([val, lbl]) => (
              <button
                key={val}
                onClick={() => setCategory(val)}
                className={`px-3 py-1.5 rounded-md font-medium transition ${
                  category === val ? "bg-cyan text-ink shadow-sm" : "text-muted hover:text-white"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
          <span className="flex items-center gap-1.5">
            <BookOpen size={12} className="text-cyan shrink-0" />
            {data ? `${data.note} Showing ${data.returned} matching entries.` : "Loading vocabulary…"}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-muted/80">Quick:</span>
            {QUICK_LOOKUPS.map((term) => (
              <button
                key={term}
                onClick={() => { setQuery(term); setCategory("all"); }}
                className="font-mono text-[10.5px] px-2 py-0.5 rounded-md border border-line bg-raised/60 text-cyan hover:border-cyan/40 transition"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      </section>

      {error ? (
        <section className="card text-warn text-sm">{error}</section>
      ) : busy && !data ? (
        <section className="card text-sm text-muted py-10 text-center">Loading clinical terminology…</section>
      ) : data ? (
        <>
          <section className="card">
            <SectionHeader title="Source vs Normalized Terminology" sub="Unknown codes are labeled Unmapped and never guessed." />
            {data.entries.length === 0 ? (
              <p className="text-sm text-muted py-8 text-center">No terminology matched “{query}”.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-xs">
                  <thead>
                    <tr className="table-head">
                      <th className="text-left py-2.5 pr-2">Category</th>
                      <th className="text-left py-2.5 px-2">Code</th>
                      <th className="text-left py-2.5 px-2">Normalized Term</th>
                      <th className="text-left py-2.5 px-2">Unit</th>
                      <th className="text-right py-2.5 px-2">Patients</th>
                      <th className="text-right py-2.5 px-2">Records</th>
                      <th className="text-left py-2.5 pl-2">Rule / Safety Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.entries.map((e, idx) => (
                      <tr key={`${e.category}-${e.code}-${e.units ?? ""}-${idx}`} className="border-t border-white/[0.05] hover:bg-raised/45 transition-colors">
                        <td className="py-2.5 pr-2 capitalize">
                          <span className={e.category === "diagnosis" ? "pill-cyan" : e.category === "medication" ? "pill-violet" : "pill-muted"}>
                            {e.category}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap"><span className="code-chip">{e.code}</span></td>
                        <td className="py-2.5 px-2">
                          <div className="font-medium text-white">{e.normalized_description}</div>
                          {e.original_description !== e.normalized_description && (
                            <div className="text-[10.5px] text-muted mt-0.5">Source: {e.original_description}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-muted whitespace-nowrap">{e.units ?? "—"}</td>
                        <td className={`py-2.5 px-2 text-right tabular-nums whitespace-nowrap font-medium ${e.suppressed ? "text-warn" : "text-white"}`}>{e.display_patients}</td>
                        <td className="py-2.5 px-2 text-right tabular-nums text-muted">{e.record_count.toLocaleString()}</td>
                        <td className="py-2.5 pl-2 text-muted max-w-[270px] leading-relaxed">{e.normalization_rule}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <SectionHeader title="Unit Conversion & Safety Rules" sub="Mathematically equivalent conversions are applied; non-comparable units are rejected." icon={<ArrowRightLeft size={15} />} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-xs">
                <thead>
                  <tr className="table-head">
                    <th className="text-left py-2.5 pr-2">LOINC</th>
                    <th className="text-left py-2.5 px-2">Laboratory Test</th>
                    <th className="text-left py-2.5 px-2">Conversion</th>
                    <th className="text-left py-2.5 px-2">Factor</th>
                    <th className="text-left py-2.5 px-2">Status</th>
                    <th className="text-left py-2.5 pl-2">Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {data.unit_conversions.map((u) => (
                    <tr key={`${u.code}-${u.source_unit}`} className="border-t border-white/[0.05] hover:bg-raised/40 transition-colors">
                      <td className="py-2.5 pr-2 whitespace-nowrap"><span className="code-chip">{u.code}</span></td>
                      <td className="py-2.5 px-2 font-medium text-white">{u.lab_name}</td>
                      <td className="py-2.5 px-2 font-mono whitespace-nowrap text-text/90">{u.source_unit} → {u.target_unit}</td>
                      <td className="py-2.5 px-2 whitespace-nowrap"><span className="pill-muted font-mono">{u.factor}</span></td>
                      <td className="py-2.5 px-2"><Badge v={u.status} /></td>
                      <td className="py-2.5 pl-2 text-muted leading-relaxed">{u.rationale}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </Page>
  );
}
