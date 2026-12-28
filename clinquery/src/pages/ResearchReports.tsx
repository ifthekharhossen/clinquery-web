import { useCallback, useEffect, useState } from "react";
import { FileText, Download, Eye, Plus, RefreshCw, ShieldCheck, CheckCircle2, FileSpreadsheet } from "lucide-react";
import { Page, Stat, Badge, SectionHeader } from "../components/shared/ui";
import Modal from "../components/modals/Modal";
import { api } from "../services/api";
import type { ReportDetail, ReportSummary, SavedCohort } from "../types";

const BASELINE_ID = "baseline-t2d-metformin-hba1c";

const TYPE_PILLS: Record<string, { label: string; cls: string }> = {
  baseline_challenge: { label: "Baseline", cls: "pill-violet" },
  cohort_summary: { label: "Cohort", cls: "pill-cyan" },
  data_quality: { label: "Data Quality", cls: "pill-ok" },
};

export default function ResearchReports() {
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [cohorts, setCohorts] = useState<SavedCohort[]>([]);
  const [typeFilter, setTypeFilter] = useState("all");
  const [title, setTitle] = useState("Challenge Baseline: Type 2 Diabetes & HbA1c Report");
  const [question, setQuestion] = useState(
    "How many patients aged 18 or over when they started metformin, with type 2 diabetes, had at least one HbA1c above 5.7% after their first metformin date?"
  );
  const [reportType, setReportType] = useState("baseline_challenge");
  const [cohortId, setCohortId] = useState(BASELINE_ID);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [viewing, setViewing] = useState<ReportDetail | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [r, c] = await Promise.all([api.listReports(), api.listCohorts()]);
      setReports(r.reports);
      setCohorts(c.cohorts);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load reports");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleGenerate = async () => {
    if (title.trim().length < 3) {
      setError("Enter a report title (at least 3 characters).");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const r = await api.generateReport({
        title: title.trim(),
        research_question: question.trim(),
        report_type: reportType,
        cohort_id: cohortId,
        user_notes: notes.trim(),
      });
      setSuccess(`Report ${r.id} generated and saved locally.`);
      setNotes("");
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to generate report");
    } finally {
      setBusy(false);
    }
  };

  const openPreview = async (id: string) => {
    setError("");
    try {
      setViewing(await api.getReport(id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load report preview");
    }
  };

  const filtered = typeFilter === "all" ? reports : reports.filter((r) => r.report_type === typeFilter);

  return (
    <Page
      title="Research Reports"
      sub="Generate reproducible aggregate research reports with methodology, cleaning summaries, statistical metrics, and privacy disclosures."
      actions={
        <a href="#generate-report-panel" className="btn">
          <Plus size={14} /> New Report
        </a>
      }
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Stat label="Total Reports" value={reports.length} icon={<FileText size={16} />} tone="cyan" />
        <Stat label="Completed" value={reports.filter((r) => r.status === "completed").length} icon={<CheckCircle2 size={16} />} tone="ok" />
        <Stat label="Disclosure Rule" value="k ≥ 10" sub="Aggregate only" icon={<ShieldCheck size={16} />} tone="violet" />
        <Stat label="Export Formats" value="PDF · CSV" sub="No patient IDs" icon={<Download size={16} />} />
      </div>

      <section className="card space-y-3.5">
        <SectionHeader
          title="Generated Reports"
          sub="Immutable snapshots stored locally for reproducible sharing."
          action={
            <div className="flex items-center gap-2">
              <select aria-label="Filter report type" className="field !py-1.5 text-xs" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                <option value="all">All Types</option>
                <option value="baseline_challenge">Baseline</option>
                <option value="cohort_summary">Cohort</option>
                <option value="data_quality">Data Quality</option>
              </select>
              <button className="btn-secondary !py-1.5 !px-3 text-xs" onClick={() => void refresh()}>
                <RefreshCw size={13} /> Refresh
              </button>
            </div>
          }
        />

        {filtered.length === 0 ? (
          <p className="text-sm text-muted py-8 text-center">No reports generated yet. Use the form below to create your first reproducible report.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="table-head">
                  <th className="text-left py-2.5 pr-3">Type</th>
                  <th className="text-left py-2.5 px-2">Title / Report ID</th>
                  <th className="text-right py-2.5 px-2">Cohort</th>
                  <th className="text-left py-2.5 px-2">Status</th>
                  <th className="text-left py-2.5 px-2">Created (UTC)</th>
                  <th className="text-right py-2.5 pl-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => {
                  const tp = TYPE_PILLS[r.report_type] ?? { label: r.report_type, cls: "pill-muted" };
                  return (
                    <tr key={r.id} className="border-t border-white/[0.05] hover:bg-raised/45 transition-colors">
                      <td className="py-3 pr-3"><span className={tp.cls}>{tp.label}</span></td>
                      <td className="py-3 px-2">
                        <div className="font-medium text-white">{r.title}</div>
                        <div className="text-[11px] font-mono text-muted mt-0.5">{r.id}</div>
                      </td>
                      <td className="py-3 px-2 text-right font-semibold tabular-nums text-cyan">{r.cohort_display_value}</td>
                      <td className="py-3 px-2"><Badge v={r.status} /></td>
                      <td className="py-3 px-2 text-xs text-muted whitespace-nowrap font-mono">{r.created_at.replace("T", " ").slice(0, 19)}</td>
                      <td className="py-3 pl-2">
                        <div className="flex items-center justify-end gap-1.5">
                          <button className="btn-secondary !py-1.5 !px-2.5 text-xs" onClick={() => void openPreview(r.id)}>
                            <Eye size={12} /> View
                          </button>
                          <a className="btn-secondary !py-1.5 !px-2.5 text-xs" href={api.reportPdfUrl(r.id)} target="_blank" rel="noreferrer">
                            <Download size={12} /> PDF
                          </a>
                          <a className="btn-secondary !py-1.5 !px-2.5 text-xs" href={api.reportCsvUrl(r.id)} target="_blank" rel="noreferrer">
                            <FileSpreadsheet size={12} /> CSV
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="generate-report-panel" className="card space-y-4">
        <SectionHeader
          title="Generate New Report"
          sub="Snapshots live aggregate results, cleaning counts, and statistical summaries for reproducible export."
          icon={<FileText size={15} />}
        />

        <div className="grid lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            <label className="block text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
              <span>Report Title</span>
              <input className="field w-full normal-case tracking-normal text-sm" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
                <span>Report Type</span>
                <select className="field w-full normal-case tracking-normal text-sm" value={reportType} onChange={(e) => setReportType(e.target.value)}>
                  <option value="baseline_challenge">Baseline Challenge</option>
                  <option value="cohort_summary">Cohort Summary</option>
                  <option value="data_quality">Data Quality</option>
                </select>
              </label>
              <label className="text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
                <span>Target Cohort</span>
                <select className="field w-full normal-case tracking-normal text-sm" value={cohortId} onChange={(e) => setCohortId(e.target.value)}>
                  {cohorts.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="space-y-3">
            <label className="block text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
              <span>Research Question</span>
              <textarea rows={2} className="field w-full normal-case tracking-normal text-sm leading-relaxed" value={question} onChange={(e) => setQuestion(e.target.value)} />
            </label>
            <label className="block text-[11px] uppercase tracking-[0.06em] font-medium text-muted space-y-1.5">
              <span>Researcher Notes (optional — appended to PDF)</span>
              <textarea rows={2} className="field w-full normal-case tracking-normal text-sm" placeholder="Add context, caveats, or presentation notes…" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>
        </div>

        {error && <div role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm text-bad">{error}</div>}
        {success && <div role="status" className="rounded-xl border border-ok/40 bg-ok/10 p-3 text-sm text-ok">{success}</div>}

        <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-line">
          <span className="text-[11px] text-muted">Labeled clearly as a synthetic-data demonstration. Not clinically validated.</span>
          <button className="btn" disabled={busy} onClick={handleGenerate}>
            <FileText size={14} /> {busy ? "Generating snapshot…" : "Generate Report"}
          </button>
        </div>
      </section>

      {viewing && (
        <Modal title={viewing.snapshot.title} onClose={() => setViewing(null)}>
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-line">
              <div className="flex items-center gap-2">
                <span className="pill-warn">Synthetic Data Demo</span>
                <span className="pill-ok">k ≥ {viewing.snapshot.privacy.minimum_cell_size}</span>
              </div>
              <div className="flex items-center gap-2">
                <a className="btn !py-1.5 !px-3 text-xs" href={api.reportPdfUrl(viewing.id)} target="_blank" rel="noreferrer"><Download size={13} /> Download PDF</a>
                <a className="btn-secondary !py-1.5 !px-3 text-xs" href={api.reportCsvUrl(viewing.id)} target="_blank" rel="noreferrer"><FileSpreadsheet size={13} /> Download CSV</a>
              </div>
            </div>

            <div>
              <h3 className="text-[11px] uppercase tracking-[0.1em] text-muted font-semibold">Research Question</h3>
              <p className="mt-1 text-white leading-relaxed">{viewing.snapshot.research_question}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="rounded-xl bg-side border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Cohort Size</div><div className="font-display text-2xl font-semibold text-cyan mt-1 tabular-nums">{viewing.snapshot.cohort.display_value}</div></div>
              <div className="rounded-xl bg-side border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Input Rows</div><div className="font-display text-lg font-semibold text-white mt-1.5 tabular-nums">{viewing.snapshot.dataset.total_input_rows.toLocaleString()}</div></div>
              <div className="rounded-xl bg-side border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Accepted</div><div className="font-display text-lg font-semibold text-ok mt-1.5 tabular-nums">{viewing.snapshot.dataset.total_accepted_rows.toLocaleString()}</div></div>
              <div className="rounded-xl bg-side border border-line p-3"><div className="text-[10px] uppercase tracking-wider text-muted">Rejected</div><div className="font-display text-lg font-semibold text-bad mt-1.5 tabular-nums">{viewing.snapshot.dataset.total_rejected_rows.toLocaleString()}</div></div>
            </div>

            <div>
              <h3 className="text-[11px] uppercase tracking-[0.1em] text-muted font-semibold mb-1.5">Methodology</h3>
              <p className="text-xs text-muted leading-relaxed">{viewing.snapshot.methodology}</p>
            </div>

            <div>
              <h3 className="text-[11px] uppercase tracking-[0.1em] text-muted font-semibold mb-1.5">Cohort Attrition</h3>
              <div className="space-y-1.5 text-xs">
                {viewing.snapshot.cohort.attrition.map((s) => (
                  <div key={s.step} className="flex justify-between gap-2 rounded-lg bg-raised/50 border border-line px-3 py-2">
                    <span className="text-text">{s.step}. {s.label}</span>
                    <b className="tabular-nums text-cyan">{s.display_value}</b>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-[11px] uppercase tracking-[0.1em] text-muted font-semibold mb-1.5">Limitations & Disclosures</h3>
              <ul className="list-disc pl-5 text-xs text-muted space-y-1 leading-relaxed">
                {viewing.snapshot.limitations.map((l, i) => <li key={i}>{l}</li>)}
              </ul>
            </div>

            {viewing.snapshot.user_notes && (
              <div>
                <h3 className="text-[11px] uppercase tracking-[0.1em] text-muted font-semibold mb-1.5">Researcher Notes</h3>
                <p className="text-xs bg-raised/60 border border-line rounded-xl p-3">{viewing.snapshot.user_notes}</p>
              </div>
            )}
          </div>
        </Modal>
      )}
    </Page>
  );
}
