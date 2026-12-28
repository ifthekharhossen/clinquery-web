import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2, Play, Save, Lock, ShieldCheck, FolderOpen, RotateCcw, Filter } from "lucide-react";
import { Page, Badge, Bar, SectionHeader } from "../components/shared/ui";
import { api } from "../services/api";
import type { CohortCriterion, CohortDefinition, CohortEvalResponse, SavedCohort } from "../types";

const BASELINE_ID = "baseline-t2d-metformin-hba1c";

const DEFAULT_CRITERION: Record<CohortCriterion["type"], CohortCriterion> = {
  age_range: { type: "age_range", min_age: 18, max_age: null },
  diagnosis: { type: "diagnosis", code: "44054006", description: "", exact_description: false },
  medication: { type: "medication", name: "metformin", start_date_from: "", start_date_to: "" },
  lab_test: { type: "lab_test", code: "4548-4", operator: ">", value: 5.7, unit: "%", after_medication: "" },
  observation_date_range: { type: "observation_date_range", date_from: "2015-01-01", date_to: "2021-07-24" },
};

const TYPE_LABELS: Record<CohortCriterion["type"], string> = {
  age_range: "Age range",
  diagnosis: "Diagnosis",
  medication: "Medication",
  lab_test: "Laboratory test",
  observation_date_range: "Observation date range",
};

function summarizeCriterion(c: CohortCriterion): string {
  if (c.type === "age_range") {
    if (c.min_age != null && c.max_age != null) return `Age ${c.min_age}–${c.max_age}`;
    if (c.min_age != null) return `Age ≥ ${c.min_age}`;
    if (c.max_age != null) return `Age ≤ ${c.max_age}`;
    return "Any age";
  }
  if (c.type === "diagnosis") return `Dx(${c.code || c.description || "any"})`;
  if (c.type === "medication") return `Med(${c.name || "any"})`;
  if (c.type === "lab_test") return `Lab(${c.code || "any"} ${c.operator ?? ">"} ${c.value ?? "?"} ${c.unit ?? ""})`.trim();
  return `ObsDate(${c.date_from || "…"} → ${c.date_to || "…"})`;
}

function CriterionEditor({
  c,
  onChange,
  onRemove,
  accent,
}: {
  c: CohortCriterion;
  onChange: (next: CohortCriterion) => void;
  onRemove: () => void;
  accent: "include" | "exclude";
}) {
  return (
    <div
      className={`rounded-xl border border-l-2 p-3.5 space-y-3 transition-colors ${
        accent === "include"
          ? "bg-raised/55 border-line border-l-cyan"
          : "bg-raised/40 border-line border-l-bad"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={accent === "include" ? "pill-cyan" : "pill-bad"}>
            {accent === "include" ? "INCLUDE" : "EXCLUDE"}
          </span>
          <select
            aria-label="Criterion type"
            className="field !py-1.5 text-xs font-medium"
            value={c.type}
            onChange={(e) => onChange({ ...DEFAULT_CRITERION[e.target.value as CohortCriterion["type"]] })}
          >
            {Object.entries(TYPE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </div>
        <button aria-label="Remove criterion" className="text-muted hover:text-bad p-1.5 rounded-lg hover:bg-bad/10 transition" onClick={onRemove}>
          <Trash2 size={14} />
        </button>
      </div>

      {c.type === "age_range" && (
        <div className="grid grid-cols-2 gap-2.5">
          <label className="text-xs text-muted space-y-1">
            <span>Min age (years)</span>
            <input type="number" className="field w-full" min={0} max={130} value={c.min_age ?? ""} onChange={(e) => onChange({ ...c, min_age: e.target.value === "" ? null : Number(e.target.value) })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Max age (years)</span>
            <input type="number" className="field w-full" min={0} max={130} value={c.max_age ?? ""} onChange={(e) => onChange({ ...c, max_age: e.target.value === "" ? null : Number(e.target.value) })} />
          </label>
        </div>
      )}

      {c.type === "diagnosis" && (
        <div className="grid sm:grid-cols-2 gap-2.5">
          <label className="text-xs text-muted space-y-1">
            <span>Diagnosis code (SNOMED)</span>
            <input type="text" className="field w-full font-mono" placeholder="e.g. 44054006" value={c.code ?? ""} onChange={(e) => onChange({ ...c, code: e.target.value })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Or description text</span>
            <input type="text" className="field w-full" placeholder="e.g. Diabetes" value={c.description ?? ""} onChange={(e) => onChange({ ...c, description: e.target.value })} />
          </label>
          <label className="sm:col-span-2 flex items-center gap-2 text-xs text-muted cursor-pointer">
            <input type="checkbox" className="accent-cyan rounded" checked={!!c.exact_description} onChange={(e) => onChange({ ...c, exact_description: e.target.checked })} />
            Exact description match (case-insensitive)
          </label>
        </div>
      )}

      {c.type === "medication" && (
        <div className="grid sm:grid-cols-3 gap-2.5">
          <label className="text-xs text-muted space-y-1">
            <span>Medication / ingredient</span>
            <input type="text" className="field w-full" placeholder="e.g. metformin" value={c.name ?? ""} onChange={(e) => onChange({ ...c, name: e.target.value })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Start date from</span>
            <input type="date" className="field w-full" value={c.start_date_from ?? ""} onChange={(e) => onChange({ ...c, start_date_from: e.target.value })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Start date to</span>
            <input type="date" className="field w-full" value={c.start_date_to ?? ""} onChange={(e) => onChange({ ...c, start_date_to: e.target.value })} />
          </label>
        </div>
      )}

      {c.type === "lab_test" && (
        <div className="grid sm:grid-cols-4 gap-2.5">
          <label className="text-xs text-muted space-y-1">
            <span>LOINC code</span>
            <input type="text" className="field w-full font-mono" placeholder="4548-4" value={c.code ?? ""} onChange={(e) => onChange({ ...c, code: e.target.value })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Operator</span>
            <select className="field w-full" value={c.operator ?? ">"} onChange={(e) => onChange({ ...c, operator: e.target.value as CohortCriterion["operator"] })}>
              {[">", ">=", "<", "<=", "="].map((op) => (
                <option key={op} value={op}>{op}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Numeric value</span>
            <input type="number" step="0.1" className="field w-full" value={c.value ?? ""} onChange={(e) => onChange({ ...c, value: e.target.value === "" ? null : Number(e.target.value) })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Unit</span>
            <input type="text" className="field w-full font-mono" placeholder="%" value={c.unit ?? ""} onChange={(e) => onChange({ ...c, unit: e.target.value })} />
          </label>
          <label className="sm:col-span-2 text-xs text-muted space-y-1">
            <span>Obs. date from (optional)</span>
            <input type="date" className="field w-full" value={c.date_from ?? ""} onChange={(e) => onChange({ ...c, date_from: e.target.value })} />
          </label>
          <label className="sm:col-span-2 text-xs text-muted space-y-1">
            <span>After first medication (optional)</span>
            <input type="text" className="field w-full" placeholder="e.g. metformin" value={c.after_medication ?? ""} onChange={(e) => onChange({ ...c, after_medication: e.target.value })} />
          </label>
        </div>
      )}

      {c.type === "observation_date_range" && (
        <div className="grid grid-cols-2 gap-2.5">
          <label className="text-xs text-muted space-y-1">
            <span>Date from</span>
            <input type="date" className="field w-full" value={c.date_from ?? ""} onChange={(e) => onChange({ ...c, date_from: e.target.value })} />
          </label>
          <label className="text-xs text-muted space-y-1">
            <span>Date to</span>
            <input type="date" className="field w-full" value={c.date_to ?? ""} onChange={(e) => onChange({ ...c, date_to: e.target.value })} />
          </label>
        </div>
      )}
    </div>
  );
}

export default function CohortBuilder() {
  const [definition, setDefinition] = useState<CohortDefinition>({
    logic: "AND",
    inclusion: [
      { type: "diagnosis", code: "44054006", description: "", exact_description: false },
      { type: "medication", name: "metformin", start_date_from: "", start_date_to: "" },
    ],
    exclusion: [],
  });
  const [saved, setSaved] = useState<SavedCohort[]>([]);
  const [preview, setPreview] = useState<CohortEvalResponse>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveName, setSaveName] = useState("");
  const [saveDesc, setSaveDesc] = useState("");
  const [saveMsg, setSaveMsg] = useState("");

  const loadSaved = useCallback(async () => {
    try {
      const r = await api.listCohorts();
      setSaved(r.cohorts);
    } catch {
      // handled on action
    }
  }, []);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  const runPreview = async () => {
    setBusy(true);
    setError("");
    setSaveMsg("");
    try {
      const res = await api.previewCohort(definition);
      setPreview(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cohort evaluation failed");
      setPreview(undefined);
    } finally {
      setBusy(false);
    }
  };

  const openBaseline = async () => {
    setBusy(true);
    setError("");
    setSaveMsg("");
    try {
      const res = await api.getCohort(BASELINE_ID);
      setPreview(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load baseline cohort");
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (saveName.trim().length < 3) {
      setError("Enter a cohort name (at least 3 characters) before saving.");
      return;
    }
    setBusy(true);
    setError("");
    setSaveMsg("");
    try {
      const res = await api.saveCohort(saveName.trim(), saveDesc.trim(), definition);
      setSaveMsg(`Saved cohort "${res.name}" (${res.display_value}).`);
      setSaveName("");
      setSaveDesc("");
      await loadSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save cohort");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError("");
    try {
      await api.deleteCohort(id);
      await loadSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete cohort");
    }
  };

  const maxStepCount = Math.max(...(preview?.attrition ?? []).map((s) => s.count ?? 0), 1);
  const booleanExpr =
    definition.inclusion.length === 0
      ? "ALL PATIENTS"
      : definition.inclusion.map(summarizeCriterion).join(` ${definition.logic} `) +
        (definition.exclusion.length
          ? `  EXCEPT  ${definition.exclusion.map(summarizeCriterion).join(" OR ")}`
          : "");

  return (
    <Page
      title="Cohort Builder"
      sub="Define validated clinical cohorts using parameterized inclusion and exclusion templates. Zero patient identifiers or arbitrary SQL."
      actions={
        <button className="btn-secondary" onClick={openBaseline} disabled={busy}>
          <Lock size={14} /> Run Baseline Cohort (66)
        </button>
      }
    >
      <div className="grid xl:grid-cols-12 gap-4 items-start">
        <section className="card xl:col-span-7 space-y-4 min-w-0">
          <SectionHeader
            title="Criteria Definition"
            sub="Combine validated rules with AND / OR logic. Incompatible lab units are rejected server-side."
            icon={<Filter size={15} />}
            action={
              <div className="inline-flex rounded-lg border border-line bg-side p-0.5 text-xs">
                {(["AND", "OR"] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setDefinition((d) => ({ ...d, logic: mode }))}
                    className={`px-3 py-1 rounded-md font-semibold transition ${
                      definition.logic === mode
                        ? "bg-cyan text-ink shadow-sm"
                        : "text-muted hover:text-white"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            }
          />

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] uppercase tracking-[0.12em] text-muted font-semibold">
                Inclusion criteria ({definition.inclusion.length})
              </h3>
              <button
                className="btn-secondary !py-1.5 !px-3 text-xs"
                onClick={() => setDefinition((d) => ({ ...d, inclusion: [...d.inclusion, { ...DEFAULT_CRITERION.diagnosis }] }))}
              >
                <Plus size={13} /> Add inclusion
              </button>
            </div>
            {definition.inclusion.length === 0 ? (
              <p className="text-xs text-muted rounded-xl border border-dashed border-line p-4 text-center">
                No inclusion filters selected — all pseudonymized patients are included before exclusions.
              </p>
            ) : (
              definition.inclusion.map((c, idx) => (
                <CriterionEditor
                  key={`inc-${idx}`}
                  c={c}
                  accent="include"
                  onChange={(next) => setDefinition((d) => ({ ...d, inclusion: d.inclusion.map((item, i) => (i === idx ? next : item)) }))}
                  onRemove={() => setDefinition((d) => ({ ...d, inclusion: d.inclusion.filter((_, i) => i !== idx) }))}
                />
              ))
            )}
          </div>

          <div className="space-y-2.5 pt-3 border-t border-line">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] uppercase tracking-[0.12em] text-muted font-semibold">
                Exclusion criteria ({definition.exclusion.length})
              </h3>
              <button
                className="btn-secondary !py-1.5 !px-3 text-xs"
                onClick={() => setDefinition((d) => ({ ...d, exclusion: [...d.exclusion, { ...DEFAULT_CRITERION.diagnosis }] }))}
              >
                <Plus size={13} /> Add exclusion
              </button>
            </div>
            {definition.exclusion.length === 0 ? (
              <p className="text-xs text-muted">No exclusions configured.</p>
            ) : (
              definition.exclusion.map((c, idx) => (
                <CriterionEditor
                  key={`exc-${idx}`}
                  c={c}
                  accent="exclude"
                  onChange={(next) => setDefinition((d) => ({ ...d, exclusion: d.exclusion.map((item, i) => (i === idx ? next : item)) }))}
                  onRemove={() => setDefinition((d) => ({ ...d, exclusion: d.exclusion.filter((_, i) => i !== idx) }))}
                />
              ))
            )}
          </div>

          {/* Live Expression Strip */}
          <div className="rounded-xl bg-side border border-line px-3.5 py-2.5">
            <div className="text-[10px] uppercase tracking-[0.12em] text-muted font-semibold mb-1">Active Expression</div>
            <div className="font-mono text-xs text-cyan/95 break-words">{booleanExpr}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button className="btn" disabled={busy} onClick={runPreview}>
              <Play size={14} /> {busy ? "Evaluating…" : "Preview aggregate cohort"}
            </button>
            <button
              className="btn-secondary"
              onClick={() => {
                setDefinition({ logic: "AND", inclusion: [], exclusion: [] });
                setPreview(undefined);
                setError("");
                setSaveMsg("");
              }}
            >
              <RotateCcw size={14} /> Reset
            </button>
          </div>

          {error && <div role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</div>}
          {saveMsg && <div role="status" className="rounded-xl border border-ok/40 bg-ok/10 p-3 text-sm text-ok">{saveMsg}</div>}
        </section>

        <section className="xl:col-span-5 space-y-4 min-w-0 xl:sticky xl:top-[76px]">
          <div className="card-accent space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15.5px] font-semibold text-white">Aggregate Cohort Preview</h2>
              <span className="pill-ok"><ShieldCheck size={11} /> k ≥ 10</span>
            </div>
            {!preview ? (
              <p className="text-sm text-muted py-5 leading-relaxed">
                Click <b className="text-text">Preview aggregate cohort</b> or <b className="text-text">Run Baseline Cohort</b> to compute privacy-checked counts directly from SQLite.
              </p>
            ) : (
              <>
                <div className="rounded-xl bg-side/90 border border-line p-4 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.08em] text-muted font-medium">
                      {preview.is_baseline ? "Locked Challenge Baseline" : "Custom Cohort Size"}
                    </div>
                    <div className={`font-display text-4xl font-semibold mt-1.5 tabular-nums ${preview.suppressed ? "text-warn" : "text-cyan"}`}>
                      {preview.display_value}
                    </div>
                  </div>
                  <Badge v={preview.suppressed ? "Blocked" : "PASS"} />
                </div>
                {preview.message && <p className="text-xs text-muted leading-relaxed">{preview.message}</p>}

                <div className="space-y-3">
                  <div className="text-[10.5px] uppercase tracking-[0.12em] text-muted font-semibold">Step-by-step Attrition Funnel</div>
                  {preview.attrition.map((step) => {
                    const pct = !step.suppressed && step.count != null && maxStepCount > 0
                      ? ((step.count / maxStepCount) * 100)
                      : 0;
                    return (
                      <div key={step.step} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate text-text">
                            <span className="text-muted font-mono mr-1.5">{step.step}.</span>
                            {step.label}
                          </span>
                          <span className="flex items-center gap-2 shrink-0 tabular-nums">
                            {!step.suppressed && (
                              <span className="text-[10px] text-muted font-mono">{pct.toFixed(1)}%</span>
                            )}
                            <span className={`font-semibold ${step.suppressed ? "text-warn" : "text-cyan"}`}>
                              {step.display_value}
                            </span>
                          </span>
                        </div>
                        <Bar value={step.suppressed ? 4 : pct} tone={step.suppressed ? "warn" : "cyan"} />
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted pt-3 border-t border-line leading-relaxed">{preview.reference_date_note}</p>
              </>
            )}
          </div>

          <div className="card space-y-3">
            <h3 className="text-sm font-semibold text-white">Save Cohort Definition</h3>
            <input aria-label="Cohort name" className="field w-full" placeholder="Cohort name (e.g. Older Hypertensive Patients)" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
            <input aria-label="Cohort description" className="field w-full" placeholder="Short description (optional)" value={saveDesc} onChange={(e) => setSaveDesc(e.target.value)} />
            <button className="btn-secondary w-full" disabled={busy || saveName.trim().length < 3} onClick={handleSave}>
              <Save size={14} /> Save definition locally
            </button>
          </div>
        </section>
      </div>

      <section className="card space-y-3.5">
        <SectionHeader title={`Saved Cohorts (${saved.length})`} sub="Reopen any saved definition or inspect the locked challenge baseline." />
        {saved.length === 0 ? (
          <p className="text-sm text-muted">No saved cohorts yet.</p>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-3">
            {saved.map((c) => (
              <div key={c.id} className="rounded-xl bg-raised/50 border border-line p-4 flex flex-col justify-between gap-3 hover:border-cyan/30 transition">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-medium text-white leading-snug">{c.name}</h3>
                    {c.is_baseline && <span className="pill-violet shrink-0"><Lock size={10} /> Locked</span>}
                  </div>
                  <p className="text-xs text-muted mt-1.5 line-clamp-2 leading-relaxed">{c.description || "Custom validated cohort definition."}</p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
                  <span className="font-display text-xl font-semibold text-cyan tabular-nums">{c.display_value}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      className="btn-secondary !py-1.5 !px-3 text-xs"
                      onClick={() => {
                        if (c.is_baseline) {
                          void openBaseline();
                        } else {
                          setDefinition(c.definition);
                          void api.getCohort(c.id).then(setPreview).catch((e) => setError(e.message));
                        }
                      }}
                    >
                      <FolderOpen size={12} /> Open
                    </button>
                    {!c.is_baseline && (
                      <button aria-label={`Delete ${c.name}`} className="p-1.5 rounded-lg text-muted hover:text-bad hover:bg-bad/10 transition" onClick={() => void handleDelete(c.id)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </Page>
  );
}
