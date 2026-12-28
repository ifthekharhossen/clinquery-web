import { useEffect, useState } from "react";
import { Download, ScrollText, Shield } from "lucide-react";
import { Page, Badge, SectionHeader } from "../components/shared/ui";
import DataTable from "../components/tables/DataTable";
import { api } from "../services/api";
import type { AuditResponse } from "../types";
import { downloadCsv } from "../utils/csv";

export default function AuditLogs() {
  const [data, setData] = useState<AuditResponse>();
  const [error, setError] = useState("");

  useEffect(() => {
    api.audit().then(setData).catch((e) => setError(e instanceof Error ? e.message : "Failed to load audit logs"));
  }, []);

  const rows = [...(data?.rejections ?? []), ...(data?.duplicates ?? [])];
  const privacyEvents = data?.privacy_events ?? [];

  return (
    <Page
      title="Audit History"
      sub="Aggregated processing decisions and centralized privacy enforcement events. Raw clinical rows and identifiers are never exposed."
      actions={
        <button className="btn-secondary" disabled={!rows.length} onClick={() => downloadCsv("clinquery-audit.csv", rows)}>
          <Download size={14} /> Export audit CSV
        </button>
      }
    >
      {error ? (
        <section className="card text-warn text-sm">{error}</section>
      ) : !data ? (
        <section className="card text-sm text-muted py-10 text-center">Loading audit records…</section>
      ) : (
        <>
          <section className="card">
            <SectionHeader title="Data Quality Rejections & Exact Duplicates" icon={<ScrollText size={15} />} />
            {rows.length ? (
              <DataTable rows={rows.map((r) => ({ file: r.file, decision: r.status, reason: r.reason, rows: r.rows }))} />
            ) : (
              <p className="text-sm text-muted">No rejected or duplicate rows recorded.</p>
            )}
          </section>

          <section className="card">
            <SectionHeader
              title="Privacy & Query Governance Audit Log"
              sub="Tracks baseline queries, custom cohorts, small-count suppressions, differencing blocks, and report exports."
              icon={<Shield size={15} />}
            />
            {privacyEvents.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-xs">
                  <thead>
                    <tr className="table-head">
                      <th className="text-left py-2.5 pr-3">Timestamp (UTC)</th>
                      <th className="text-left py-2.5 px-2">Event</th>
                      <th className="text-left py-2.5 px-2">Endpoint</th>
                      <th className="text-left py-2.5 px-2">Risk</th>
                      <th className="text-left py-2.5 pl-2">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {privacyEvents.map((ev) => (
                      <tr key={ev.id} className="border-t border-white/[0.05] hover:bg-raised/45 transition-colors">
                        <td className="py-2.5 pr-3 whitespace-nowrap font-mono text-muted">{ev.timestamp.replace("T", " ").slice(0, 19)}</td>
                        <td className="py-2.5 px-2 font-medium text-white capitalize whitespace-nowrap">{ev.event_type.replace(/_/g, " ")}</td>
                        <td className="py-2.5 px-2"><span className="code-chip">{ev.endpoint}</span></td>
                        <td className="py-2.5 px-2"><Badge v={ev.risk_level} /></td>
                        <td className="py-2.5 pl-2 text-muted leading-relaxed">{ev.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted">No privacy governance events logged yet.</p>
            )}
          </section>
        </>
      )}
    </Page>
  );
}
