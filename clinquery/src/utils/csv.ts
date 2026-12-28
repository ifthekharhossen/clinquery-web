export function downloadCsv(name: string, rows: object[]) {
  if (!rows.length) return;
  const cell = (v: unknown) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const text = [Object.keys(rows[0]).map(cell), ...rows.map(r => Object.values(r).map(cell))].map(r => r.join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
