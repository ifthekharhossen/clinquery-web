import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Page } from "../components/shared/ui";
import DataTable from "../components/tables/DataTable";
import { api } from "../services/api";
import type { FileStat } from "../types";
import { useWorkspace } from "../state/WorkspaceContext";
const expected = ["patients.csv", "conditions.csv", "medications.csv", "observations.csv"];
export default function Ingestion() {
  const { picked, setPicked, result, setResult, lastProcessedAt, setLastProcessedAt, databaseReady, refreshStatus } = useWorkspace();
  const [existingRows, setExistingRows] = useState<FileStat[]>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    if (!databaseReady || result) {
      if (!databaseReady) setExistingRows(undefined);
      return;
    }
    let alive = true;
    api.overview().then(ov => {
      if (alive) setExistingRows(ov.files);
    }).catch(() => {
      if (alive) setExistingRows(undefined);
    });
    return () => { alive = false; };
  }, [databaseReady, result]);

  const add = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const incoming = Array.from(list);
    const byName = new Map(picked.map(f => [f.name.toLowerCase(), f]));
    for (const f of incoming) byName.set(f.name.toLowerCase(), f);
    setPicked(Array.from(byName.values()));
    setError("");
  };

  const missing = expected.filter(n => !picked.some(f => f.name.toLowerCase() === n));
  const extras = picked.filter(f => !expected.includes(f.name.toLowerCase()));
  const emptyFiles = picked.filter(f => f.size === 0);
  const ready = missing.length === 0 && extras.length === 0 && emptyFiles.length === 0 && picked.length === 4;
  const activeRows = result ?? existingRows;
  const hasActiveDataset = Boolean(activeRows && activeRows.length > 0);

  const run = async () => {
    setRunning(true);
    setError("");
    try {
      const r = await api.ingest(picked);
      setResult(r.files);
      setLastProcessedAt(new Date().toISOString());
      setPicked([]);
      await refreshStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ingestion failed");
    } finally {
      setRunning(false);
    }
  };

  return (
    <Page title="Data Ingestion" sub="Upload four CSV files. ClinQuery validates, normalizes and pseudonymizes them on your local backend.">
      {hasActiveDataset && (
        <section className="card border-ok/40 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-ok">{result ? "Pipeline completed" : "Processed dataset already active"}</h2>
              <p className="text-xs text-muted mt-0.5">
                {result && lastProcessedAt ? `Processed at ${new Date(lastProcessedAt).toLocaleString()}` : "Loaded from the local SQLite database. No upload is required to explore or query."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn ghost !py-1.5 !px-3 text-xs" onClick={() => navigate("/quality")}>View Data Quality</button>
              <button className="btn !py-1.5 !px-3 text-xs" onClick={() => navigate("/query")}>Run Research Query</button>
            </div>
          </div>
          <DataTable rows={activeRows!.map(x => ({ file: x.file, input: x.input_rows, accepted: x.accepted_rows, rejected: x.rejected_rows, duplicates: x.duplicate_rows, missing_values: x.missing_values }))} />
        </section>
      )}

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>{hasActiveDataset ? "Replace active dataset (optional)" : "1. Select source files"}</h2>
          <span className="text-xs text-muted">Required: 4 CSV files</span>
        </div>
        {hasActiveDataset && (
          <p className="text-xs text-muted">Uploading a new set of four CSV files will replace the currently stored dataset after header validation passes.</p>
        )}
        <label onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); add(e.dataTransfer.files); }} className="block text-center border border-dashed border-cyan/40 rounded-lg p-6 sm:p-8 hover:bg-cyan/5 cursor-pointer">
          <b>Drop files here or click to browse</b>
          <div className="text-muted text-sm mt-1">patients.csv · conditions.csv · medications.csv · observations.csv</div>
          <input type="file" multiple accept=".csv" className="sr-only" onChange={e => { add(e.target.files); e.target.value = ""; }} />
        </label>
        <div className="grid sm:grid-cols-2 gap-2">
          {expected.map(name => {
            const f = picked.find(x => x.name.toLowerCase() === name);
            return (
              <div key={name} className="rounded-md bg-raised/70 border border-white/5 px-3 py-2 flex justify-between gap-3 text-sm">
                <span className="truncate">{name}</span>
                <span className={!f ? "text-muted shrink-0" : f.size === 0 ? "text-bad shrink-0" : "text-ok shrink-0"}>
                  {!f ? "Not selected" : f.size === 0 ? "Empty file (0 B)" : `${(f.size / 1024 / 1024).toFixed(1)} MB · Ready`}
                </span>
              </div>
            );
          })}
        </div>
        {extras.length > 0 && (
          <p className="text-xs text-bad">Unexpected file{extras.length > 1 ? "s" : ""}: {extras.map(f => f.name).join(", ")}. Expected exactly: {expected.join(", ")}.</p>
        )}
        {emptyFiles.length > 0 && (
          <p className="text-xs text-bad">Empty file{emptyFiles.length > 1 ? "s" : ""} cannot be processed: {emptyFiles.map(f => f.name).join(", ")}.</p>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn" disabled={!ready || running} onClick={run}>{running ? "Processing dataset…" : hasActiveDataset ? "Process & replace dataset" : "2. Process dataset"}</button>
          <button className="btn ghost" disabled={picked.length === 0 && !error} onClick={() => { setPicked([]); setError(""); }}>Clear selection</button>
        </div>
        {!ready && !hasActiveDataset && (
          <p className="text-xs text-warn">Select all four correctly named CSV files before processing. Selected files stay available while navigating between pages; refreshing the browser clears unprocessed selections.</p>
        )}
        {!ready && picked.length > 0 && hasActiveDataset && (
          <p className="text-xs text-warn">Missing required file{missing.length > 1 ? "s" : ""}: {missing.join(", ")}.</p>
        )}
        {error && <div role="alert" className="rounded-md border border-bad/40 bg-bad/5 p-3 text-sm text-bad">{error}</div>}
      </section>

      <section className="card">
        <h2 className="mb-2">What happens when you process?</h2>
        <ol className="list-decimal pl-5 space-y-1 text-sm text-muted">
          <li>Checks required columns, dates and patient references.</li>
          <li>Replaces original patient IDs with stable keyed pseudonyms.</li>
          <li>Normalizes supported drug names and equivalent laboratory units.</li>
          <li>Rejects invalid or non-comparable rows and records aggregate audit reasons.</li>
          <li>Stores the cleaned dataset in the local SQLite database for queries.</li>
        </ol>
      </section>
      <p className="text-xs text-muted">Use only the supplied synthetic dataset. Do not upload real patient information.</p>
    </Page>
  );
}
