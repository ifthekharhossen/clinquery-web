import { useEffect, useState } from "react";
import { Activity, Database, ShieldCheck, RefreshCw, Palette, Info, ExternalLink } from "lucide-react";
import { Page } from "../components/shared/ui";
import { API_BASE } from "../services/api";
import { useWorkspace } from "../state/WorkspaceContext";

export default function Settings() {
  const [contrast, setContrast] = useState(() => localStorage.getItem("clinquery-contrast") === "on");
  const { apiOnline, databaseReady: db, statusCheckedAt: checkedAt, statusError: error, refreshStatus } = useWorkspace();
  const status = apiOnline === undefined ? "Checking connection…" : apiOnline ? "Online" : "Offline";

  useEffect(() => {
    document.documentElement.classList.toggle("high-contrast", contrast);
    localStorage.setItem("clinquery-contrast", contrast ? "on" : "off");
  }, [contrast]);

  return (
    <Page title="Settings & Workspace" sub="Connection health, local workspace preferences and privacy configuration.">
      <div className="grid lg:grid-cols-2 gap-4">
        <section className="card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="icon-chip text-cyan"><Activity size={16} /></div>
              <h2 className="text-[15.5px] font-semibold text-white">Backend connection</h2>
            </div>
            <button className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => { void refreshStatus(); }}>
              <RefreshCw size={13} /> Refresh
            </button>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <span className={`h-2.5 w-2.5 rounded-full ${status === "Online" ? "bg-ok shadow-[0_0_8px_#22c55e]" : status === "Offline" ? "bg-bad" : "bg-warn"}`} />
            <b className="text-white">{status}</b>
          </div>
          <p className="text-xs text-muted break-all">API endpoint: <span className="code-chip">{API_BASE}</span></p>
          <p className="text-xs text-muted">Last checked: <span className="font-mono text-text">{checkedAt || "—"}</span></p>
          {error && <p className="text-xs text-bad">{error}</p>}
        </section>

        <section className="card space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="icon-chip text-ok"><Database size={16} /></div>
            <h2 className="text-[15.5px] font-semibold text-white">Processed dataset</h2>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <span className={`h-2.5 w-2.5 rounded-full ${db ? "bg-ok shadow-[0_0_8px_#22c55e]" : "bg-warn"}`} />
            <b className="text-white">{db ? "Available" : "Not processed yet"}</b>
          </div>
          <p className="text-xs text-muted leading-relaxed">
            {db
              ? "The local SQLite database is present and schema-validated (v2 WAL)."
              : "The API is running, but no processed database was found. Go to Data Ingestion and process the four CSV files."}
          </p>
        </section>

        <section className="card space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="icon-chip text-violet"><ShieldCheck size={16} /></div>
            <h2 className="text-[15.5px] font-semibold text-white">Privacy configuration</h2>
          </div>
          <p className="text-sm text-white">Minimum aggregate count: <span className="code-chip">k ≥ 10</span></p>
          <p className="text-xs text-muted leading-relaxed">Enforced server-side centrally across cohorts, analytics, dictionary counts, and report exports.</p>
          <p className="text-[11px] text-warn leading-relaxed">This prototype does not implement authentication, authorization, encryption at rest or formal differential privacy. Do not use real patient data.</p>
        </section>

        <section className="card space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="icon-chip text-cyan"><Palette size={16} /></div>
            <h2 className="text-[15.5px] font-semibold text-white">Appearance</h2>
          </div>
          <label className="flex items-center justify-between gap-3 pt-2 text-sm cursor-pointer">
            <span>
              <b className="text-white">Higher contrast</b>
              <span className="block text-xs text-muted mt-0.5">Increase text and border contrast across cards.</span>
            </span>
            <span className="relative inline-flex items-center shrink-0">
              <input type="checkbox" className="peer sr-only" checked={contrast} onChange={(e) => setContrast(e.target.checked)} />
              <span className="h-5 w-9 rounded-full bg-raised border border-white/20 peer-checked:bg-cyan peer-checked:border-cyan transition" />
              <span className="absolute left-0.5 h-4 w-4 rounded-full bg-muted peer-checked:bg-ink peer-checked:translate-x-4 transition" />
            </span>
          </label>
        </section>

        <section className="card lg:col-span-2 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <div className="icon-chip text-cyan"><Info size={16} /></div>
            <h2 className="text-[15.5px] font-semibold text-white">About ClinQuery 2.0</h2>
          </div>
          <p className="text-sm text-text/90">Clinical Data Intelligence Platform · React + TypeScript + Vite · FastAPI + SQLite (WAL) · Local development build.</p>
          <p className="text-xs text-muted leading-relaxed">Profile menu represents an unauthenticated local research workspace. Architected for future IdP / RBAC integration (Researcher, Data Administrator, Platform Administrator).</p>
          <a className="inline-flex items-center gap-1.5 text-cyan text-xs font-medium hover:underline pt-1" href={`${API_BASE}/docs`} target="_blank" rel="noreferrer">
            Open API documentation <ExternalLink size={13} />
          </a>
        </section>
      </div>
    </Page>
  );
}
