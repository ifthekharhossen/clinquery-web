import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock } from "lucide-react";

const stages: [string, string][] = [
  ["Source data", "/ingestion"],
  ["Ingestion", "/ingestion"],
  ["Normalization", "/quality"],
  ["Pseudonymization", "/privacy"],
  ["Research ready", "/query"],
];

export default function Pipeline({ complete = false }: { complete?: boolean }) {
  return (
    <section className="card space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[15px] font-semibold text-white">Pipeline status</h2>
          <span className={complete ? "pill-ok" : "pill-warn"}>
            {complete ? "Dataset ready" : "Awaiting dataset"}
          </span>
        </div>
        <Link to="/lineage" className="text-xs font-medium text-cyan hover:underline inline-flex items-center gap-1 whitespace-nowrap">
          Inspect lineage <ArrowRight size={13} />
        </Link>
      </div>
      <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {stages.map(([name, to], idx) => (
          <li key={name} className="min-w-0 relative">
            <Link
              to={to}
              className={`block rounded-xl bg-raised/55 border p-3.5 lift h-full min-w-0 ${
                complete ? "border-cyan/25" : "border-line"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                  Stage {idx + 1}
                </span>
                {complete ? (
                  <CheckCircle2 size={14} className="text-ok shrink-0" />
                ) : (
                  <Clock size={14} className="text-muted shrink-0" />
                )}
              </div>
              <div className="font-medium text-[13.5px] text-white break-words leading-snug">{name}</div>
              <div className={`text-[11px] mt-1 ${complete ? "text-ok" : "text-muted"}`}>
                {complete ? "Complete" : "Not confirmed"}
              </div>
            </Link>
            {idx < stages.length - 1 && (
              <ArrowRight
                size={12}
                className="hidden lg:block absolute -right-2 top-1/2 -translate-y-1/2 text-cyan/45 pointer-events-none z-10"
              />
            )}
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-muted">
        Derived directly from backend SQLite availability; zero simulated stages.
      </p>
    </section>
  );
}
