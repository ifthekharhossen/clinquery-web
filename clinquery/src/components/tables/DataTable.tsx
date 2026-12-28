import { useState } from "react";
import { Search } from "lucide-react";
import { Badge } from "../shared/ui";

const formatHeader = (key: string) => key.replace(/_/g, " ");

export default function DataTable({ rows }: { rows: object[] }) {
  const [sort, setSort] = useState<{ key: string; dir: number }>({ key: "", dir: 1 });
  const [q, setQ] = useState("");
  const data = (rows as Record<string, string | number | null | undefined>[]).filter((r) =>
    Object.values(r).join(" ").toLowerCase().includes(q.toLowerCase())
  );
  if (sort.key) {
    data.sort((a, b) => {
      const av = a[sort.key];
      const bv = b[sort.key];
      if (typeof av === "number" && typeof bv === "number") return sort.dir * (av - bv);
      return sort.dir * String(av ?? "").localeCompare(String(bv ?? ""), undefined, { numeric: true });
    });
  }
  const keys = Object.keys(rows[0] ?? {});
  return (
    <div className="space-y-3">
      <div className="relative w-full max-w-xs">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
        <input
          aria-label="Search table"
          className="field w-full pl-9 py-1.5 text-xs"
          placeholder="Filter table rows…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[500px] text-sm text-left">
          <thead>
            <tr className="table-head">
              {keys.map((k) => (
                <th
                  key={k}
                  aria-sort={sort.key === k ? (sort.dir > 0 ? "ascending" : "descending") : "none"}
                  className="py-2.5 px-2.5 whitespace-nowrap"
                >
                  <button
                    className="uppercase tracking-[0.06em] text-[10.5px] font-semibold text-muted hover:text-white transition"
                    onClick={() => setSort({ key: k, dir: sort.key === k ? -sort.dir : 1 })}
                  >
                    {formatHeader(k)}
                    {sort.key === k ? (sort.dir > 0 ? " ▲" : " ▼") : ""}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((r, i) => (
              <tr key={i} className="border-t border-white/[0.05] hover:bg-raised/50 transition-colors">
                {keys.map((k) => {
                  const val = r[k];
                  const isNum = typeof val === "number";
                  return (
                    <td key={k} className={`py-2.5 px-2.5 ${isNum ? "tabular-nums text-text" : ""}`}>
                      {k === "status" || k === "decision" ? (
                        <Badge v={String(val ?? "")} />
                      ) : (
                        (val ?? "—").toLocaleString()
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!data.length && <p className="p-4 text-xs text-muted">No rows match. Adjust your search query.</p>}
      </div>
    </div>
  );
}
