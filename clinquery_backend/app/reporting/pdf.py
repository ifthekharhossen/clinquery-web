from __future__ import annotations

import textwrap
from typing import Any


def _pdf_escape(text: str) -> str:
    # Strip/replace characters outside standard Latin-1 Helvetica encoding
    safe = (
        str(text)
        .replace("—", "-")
        .replace("–", "-")
        .replace("≥", ">=")
        .replace("≤", "<=")
        .replace("→", "->")
        .replace("·", "|")
        .replace("“", '"')
        .replace("”", '"')
        .replace("’", "'")
        .replace("×", "x")
        .replace("²", "2")
    )
    safe = safe.encode("latin-1", "replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


class _PDFCanvas:
    """Lightweight pure-Python multi-page PDF writer (US Letter, Helvetica)."""

    def __init__(self) -> None:
        self.width = 612.0
        self.height = 792.0
        self.margin = 44.0
        self.pages: list[list[str]] = []
        self.y = 0.0
        self.new_page()

    def new_page(self) -> None:
        self.pages.append([])
        # Subtle top header bar
        self.rect(0, self.height - 26, self.width, 26, fill=(0.04, 0.07, 0.13))
        self.text(self.margin, self.height - 17, "CLINQUERY 2.0  |  AGGREGATE CLINICAL RESEARCH REPORT", size=7.5, bold=True, color=(0.13, 0.83, 0.93))
        self.text(self.width - 150, self.height - 17, "SYNTHETIC DATA DEMO", size=7.5, bold=True, color=(0.96, 0.62, 0.04))
        self.y = self.height - 54

    def _cmd(self, s: str) -> None:
        self.pages[-1].append(s)

    def ensure_space(self, needed: float) -> None:
        if self.y - needed < 52:
            self.new_page()

    def rect(self, x: float, y: float, w: float, h: float, fill: tuple[float, float, float] | None = None, stroke: tuple[float, float, float] | None = None) -> None:
        if fill is not None:
            self._cmd(f"{fill[0]:.3f} {fill[1]:.3f} {fill[2]:.3f} rg")
        if stroke is not None:
            self._cmd(f"{stroke[0]:.3f} {stroke[1]:.3f} {stroke[2]:.3f} RG 0.6 w")
        op = "B" if (fill is not None and stroke is not None) else ("f" if fill is not None else "S")
        self._cmd(f"{x:.2f} {y:.2f} {w:.2f} {h:.2f} re {op}")

    def line(self, x1: float, y1: float, x2: float, y2: float, color: tuple[float, float, float] = (0.82, 0.85, 0.90), width: float = 0.6) -> None:
        self._cmd(f"{color[0]:.3f} {color[1]:.3f} {color[2]:.3f} RG {width:.2f} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S")

    def text(self, x: float, y: float, content: str, size: float = 9.5, bold: bool = False, color: tuple[float, float, float] = (0.10, 0.14, 0.22)) -> None:
        font = "F2" if bold else "F1"
        self._cmd(f"BT /{font} {size:.1f} Tf {color[0]:.3f} {color[1]:.3f} {color[2]:.3f} rg {x:.2f} {y:.2f} Td ({_pdf_escape(content)}) Tj ET")

    def section(self, title: str) -> None:
        self.ensure_space(34)
        self.y -= 8
        self.rect(self.margin, self.y - 2, 3, 13, fill=(0.08, 0.65, 0.80))
        self.text(self.margin + 9, self.y + 1, title, size=11, bold=True, color=(0.05, 0.09, 0.16))
        self.y -= 6
        self.line(self.margin, self.y, self.width - self.margin, self.y, color=(0.85, 0.88, 0.93), width=0.6)
        self.y -= 13

    def paragraph(self, content: str, size: float = 9.0, color: tuple[float, float, float] = (0.20, 0.25, 0.33), indent: float = 0.0, width_chars: int = 96) -> None:
        lines = textwrap.wrap(content, width=width_chars) or [""]
        for ln in lines:
            self.ensure_space(13)
            self.text(self.margin + indent, self.y, ln, size=size, color=color)
            self.y -= size + 3.5

    def bullets(self, items: list[str], size: float = 8.8) -> None:
        for item in items:
            wrapped = textwrap.wrap(item, width=90) or [""]
            for i, ln in enumerate(wrapped):
                self.ensure_space(13)
                prefix = "- " if i == 0 else "  "
                self.text(self.margin + 6, self.y, prefix + ln, size=size, color=(0.20, 0.25, 0.33))
                self.y -= size + 3.2

    def kpi_row(self, items: list[tuple[str, str]]) -> None:
        self.ensure_space(56)
        n = len(items)
        gap = 10.0
        box_w = (self.width - 2 * self.margin - gap * (n - 1)) / n
        box_h = 44.0
        top = self.y
        for idx, (label, value) in enumerate(items):
            x = self.margin + idx * (box_w + gap)
            self.rect(x, top - box_h, box_w, box_h, fill=(0.95, 0.97, 0.99), stroke=(0.82, 0.86, 0.91))
            self.text(x + 9, top - 15, label[:28], size=7.2, bold=True, color=(0.39, 0.45, 0.55))
            self.text(x + 9, top - 34, str(value)[:20], size=14, bold=True, color=(0.05, 0.09, 0.16))
        self.y -= box_h + 14

    def table(self, headers: list[str], rows: list[list[str]], col_widths: list[float]) -> None:
        row_h = 17.0
        self.ensure_space(row_h * 2 + 10)
        x = self.margin
        total_w = sum(col_widths)
        self.rect(x, self.y - row_h + 4, total_w, row_h, fill=(0.09, 0.14, 0.22))
        cx = x
        for h, w in zip(headers, col_widths):
            self.text(cx + 5, self.y - 8, h[:28], size=7.8, bold=True, color=(0.94, 0.97, 1.0))
            cx += w
        self.y -= row_h
        for r_idx, row in enumerate(rows):
            self.ensure_space(row_h + 6)
            if r_idx % 2 == 1:
                self.rect(x, self.y - row_h + 4, total_w, row_h, fill=(0.96, 0.97, 0.99))
            self.line(x, self.y - row_h + 4, x + total_w, self.y - row_h + 4, color=(0.88, 0.90, 0.94), width=0.4)
            cx = x
            for cell, w in zip(row, col_widths):
                max_ch = max(6, int(w / 4.4))
                val = str(cell)
                if len(val) > max_ch:
                    val = val[: max_ch - 2] + ".."
                self.text(cx + 5, self.y - 8, val, size=7.6, color=(0.15, 0.20, 0.28))
                cx += w
            self.y -= row_h
        self.y -= 10

    def bar_chart(self, title: str, data: list[tuple[str, float]], unit: str = "") -> None:
        if not data:
            return
        chart_h = 110.0
        self.ensure_space(chart_h + 36)
        self.text(self.margin, self.y, title, size=8.6, bold=True, color=(0.20, 0.25, 0.33))
        self.y -= 10
        x0 = self.margin
        w = self.width - 2 * self.margin
        self.rect(x0, self.y - chart_h, w, chart_h, fill=(0.98, 0.99, 1.0), stroke=(0.86, 0.89, 0.93))
        max_val = max((v for _, v in data), default=1.0) or 1.0
        inner_pad = 16.0
        usable_w = w - 2 * inner_pad
        slot = usable_w / max(len(data), 1)
        bar_w = max(10.0, slot * 0.62)
        base_y = self.y - chart_h + 22
        max_bar_h = chart_h - 38
        for i, (lbl, val) in enumerate(data):
            bx = x0 + inner_pad + i * slot + (slot - bar_w) / 2
            bh = max(1.0, (val / max_val) * max_bar_h) if val > 0 else 0
            if bh > 0:
                self.rect(bx, base_y, bar_w, bh, fill=(0.08, 0.65, 0.80))
            self.text(bx, base_y - 10, str(lbl)[:10], size=6.2, color=(0.35, 0.42, 0.52))
            if val > 0:
                self.text(bx, base_y + bh + 3, f"{int(val):,}" if float(val).is_integer() else f"{val:.1f}", size=6.2, bold=True, color=(0.09, 0.14, 0.22))
        if unit:
            self.text(x0 + w - 90, self.y - 11, f"Unit: {unit}", size=6.5, color=(0.45, 0.50, 0.58))
        self.y -= chart_h + 14

    def build(self) -> bytes:
        total_pages = len(self.pages)
        for i, cmds in enumerate(self.pages, start=1):
            cmds.append("0.82 0.85 0.90 RG 0.5 w 44.00 36.00 m 568.00 36.00 l S")
            cmds.append("BT /F1 7.2 Tf 0.45 0.50 0.58 rg 44.00 24.00 Td (Generated locally by ClinQuery 2.0. Aggregate outputs only; no patient identifiers. Not clinically validated.) Tj ET")
            cmds.append(f"BT /F2 7.2 Tf 0.30 0.36 0.46 rg 522.00 24.00 Td (Page {i} of {total_pages}) Tj ET")

        objects: list[bytes] = []
        objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
        page_ids = [5 + 2 * i for i in range(total_pages)]
        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {total_pages} >>\nendobj\n".encode("latin-1"))
        objects.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
        objects.append(b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n")

        for i, cmds in enumerate(self.pages):
            stream = "\n".join(cmds).encode("latin-1")
            page_id = 5 + 2 * i
            content_id = page_id + 1
            objects.append(
                f"{page_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
                f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>\nendobj\n".encode("latin-1")
            )
            objects.append(
                f"{content_id} 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("latin-1")
                + stream
                + b"\nendstream\nendobj\n"
            )

        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets = [0]
        for obj in objects:
            offsets.append(len(out))
            out.extend(obj)
        xref_pos = len(out)
        out.extend(f"xref\n0 {len(offsets)}\n".encode("latin-1"))
        out.extend(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
        out.extend(
            f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
        )
        return bytes(out)


def render_report_pdf(snapshot: dict[str, Any]) -> bytes:
    pdf = _PDFCanvas()
    # Title Banner
    pdf.rect(pdf.margin, pdf.y - 54, pdf.width - 2 * pdf.margin, 60, fill=(0.06, 0.11, 0.19))
    pdf.text(pdf.margin + 14, pdf.y - 16, snapshot.get("title", "ClinQuery Research Report"), size=15, bold=True, color=(1.0, 1.0, 1.0))
    pdf.text(pdf.margin + 14, pdf.y - 34, f"Report Type: {snapshot.get('report_type', 'cohort_summary')}  |  Generated: {snapshot.get('generated_at', '')[:19].replace('T', ' ')} UTC", size=8.2, color=(0.75, 0.85, 0.94))
    pdf.text(pdf.margin + 14, pdf.y - 47, f"Run ID: {snapshot.get('dataset', {}).get('run_id', 'unknown')}  |  Synthetic Demonstration Only", size=7.8, color=(0.13, 0.83, 0.93))
    pdf.y -= 72

    # Key Summary KPIs
    ds = snapshot.get("dataset", {})
    cohort = snapshot.get("cohort", {})
    pdf.kpi_row(
        [
            ("COHORT SIZE", cohort.get("display_value", "N/A")),
            ("SOURCE INPUT ROWS", f"{ds.get('total_input_rows', 0):,}"),
            ("ACCEPTED ROWS", f"{ds.get('total_accepted_rows', 0):,}"),
            ("PRIVACY MINIMUM", f"k >= {snapshot.get('privacy', {}).get('minimum_cell_size', 10)}"),
        ]
    )

    pdf.section("1. Research Question & Scope")
    pdf.paragraph(snapshot.get("research_question", ""))
    pdf.paragraph(f"Dataset: {snapshot.get('dataset_description', '')}", size=8.4, color=(0.35, 0.42, 0.52))

    pdf.section("2. Inclusion & Exclusion Criteria")
    incl = snapshot.get("inclusion_criteria", [])
    excl = snapshot.get("exclusion_criteria", [])
    if incl:
        pdf.bullets([f"Include: {c}" for c in incl])
    if excl:
        pdf.bullets([f"Exclude: {c}" for c in excl])
    if not incl and not excl:
        pdf.paragraph("All pseudonymized patients in the processed dataset.")

    pdf.section("3. Data Cleaning & Processing Summary")
    pdf.paragraph(snapshot.get("methodology", ""))
    file_rows = [
        [
            f["file"],
            f"{f['input_rows']:,}",
            f"{f['accepted_rows']:,}",
            f"{f['rejected_rows']:,}",
            f"{f['duplicate_rows']:,}",
            f"{f['missing_values']:,}",
        ]
        for f in ds.get("files", [])
    ]
    if file_rows:
        pdf.table(
            ["Source File", "Input", "Accepted", "Rejected", "Duplicates", "Missing Num."],
            file_rows,
            [132, 78, 78, 78, 78, 80],
        )

    pdf.section("4. Cohort Attrition & Aggregate Findings")
    attrition = cohort.get("attrition", [])
    if attrition:
        pdf.table(
            ["Step", "Stage Description", "Aggregate Count"],
            [[str(s["step"]), s["label"], s["display_value"]] for s in attrition],
            [40, 384, 100],
        )

    stats = snapshot.get("statistical_summaries", {})
    if stats:
        stat_rows = []
        for label, s in stats.items():
            if s.get("mean") is not None:
                stat_rows.append([
                    label,
                    str(s.get("mean")),
                    str(s.get("median")),
                    f"{s.get('q1')} - {s.get('q3')}",
                    f"{s.get('min')} - {s.get('max')}",
                ])
        if stat_rows:
            pdf.table(
                ["Metric", "Mean", "Median", "IQR (Q1-Q3)", "Range"],
                stat_rows,
                [172, 80, 80, 100, 92],
            )

    age_chart = snapshot.get("charts", {}).get("age_distribution", [])
    if age_chart:
        pts = [
            (str(b["label"]), float(b["count"] or 0))
            for b in age_chart
            if not b.get("suppressed")
        ]
        if pts:
            pdf.bar_chart("Age Distribution (Unsuppressed Bands >= 10)", pts, unit="patients")

    hba_chart = snapshot.get("charts", {}).get("hba1c_histogram", [])
    if hba_chart:
        pts = [
            (str(b["label"]), float(b["count"] or 0))
            for b in hba_chart
            if not b.get("suppressed")
        ]
        if pts:
            pdf.bar_chart("HbA1c Value Distribution (LOINC 4548-4, Unsuppressed Bins)", pts, unit="%")

    if snapshot.get("user_notes"):
        pdf.section("5. Researcher Notes")
        pdf.paragraph(snapshot["user_notes"])

    pdf.section("6. Privacy Restrictions & Limitations")
    pdf.paragraph(snapshot.get("privacy", {}).get("disclosure_model", ""))
    pdf.bullets(snapshot.get("limitations", []))

    return pdf.build()
