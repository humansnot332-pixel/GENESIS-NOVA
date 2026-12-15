// qxl.js — Quotations → Excel (one click from the Quotations list)
// Two sheets: "Quotations" (one row per quotation) and "Items" (every line).
// Same look as the backup workbook (bkxl.js): teal header, zebra rows, ₹ in Indian
// grouping, real Excel dates, filters on the header row, a TOTAL row that follows the filter.
import { loadScript } from "./core.js";

const BRAND = "0F766E", LINE = "D7DEE6", ZEBRA = "F7F9FB";
const IST = 5.5 * 3600e3;
const FMT = { m: '[>=10000000]"₹"##\\,##\\,##\\,##0;[>=100000]"₹"##\\,##\\,##0;"₹"##,##0', n: "#,##0", d: "dd-mmm-yyyy" };
const STATUS = { draft: "Draft", sent: "Sent", won: "Won ✅", lost: "Lost" };
const PF_STATUS = { draft: "Draft — not sent", sent: "Sent · Won ✅", cancelled: "Cancelled" };
function serial(v) {                       // date / timestamp → Excel date number (India time)
  if (!v) return null;
  const dOnly = /^\d{4}-\d{2}-\d{2}$/.test(v), t = Date.parse(dOnly ? v + "T00:00:00Z" : v);
  return isNaN(t) ? null : Math.floor(((dOnly ? t : t + IST) / 864e5) + 25569);
}
const clip = (s) => { s = s == null ? "" : String(s); return s.length > 32000 ? s.slice(0, 32000) + "…" : s; };
const response = (r) => r.customer_response === "accepted" ? "Accepted ✅" : r.customer_response === "changes" ? "Wants changes"
  : r.view_count ? "Seen, no reply" : r.status === "draft" ? "" : "Not opened yet";

/** rows: quotations (or proformas with meta.pf); who(row) → salesperson name; meta: { title, sub, pf } */
export function buildQuotesWorkbook(XLSX, rows, who, meta) {
  const border = { top: { style: "thin", color: { rgb: LINE } }, bottom: { style: "thin", color: { rgb: LINE } }, left: { style: "thin", color: { rgb: LINE } }, right: { style: "thin", color: { rgb: LINE } } };
  const sTitle = { font: { bold: true, sz: 16, color: { rgb: BRAND } } };
  const sSub = { font: { italic: true, sz: 10, color: { rgb: "6B7280" } } };
  const sHead = { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: BRAND } }, alignment: { vertical: "center", wrapText: true }, border };
  const sTot = { font: { bold: true }, fill: { fgColor: { rgb: "E6F4F2" } }, border };
  const wb = XLSX.utils.book_new();
  const lines = rows.flatMap((q) => (Array.isArray(q.items) ? q.items : []).map((it, i) => ({ q, it, i })));
  const amt = (it) => (+it.qty || 0) * (+it.price || 0);
  const pf = !!meta.pf, st = (r) => (pf ? PF_STATUS : STATUS)[r.status] || r.status;
  const SHEETS = pf ? [
    ["Proformas", rows, [
      ["Proforma no", (r) => r.pi_no, "t", 16], ["Date", (r) => r.created_at, "d", 12],
      ["Customer", (r) => r.to_party?.name, "t", 34], ["Contact", (r) => r.to_party?.contact, "t", 18],
      ["Salesperson", who, "t", 18], ["Status", st, "t", 15],
      ["Approved items", (r) => (r.items || []).map((x) => (x.sr ? "#" + x.sr + " " : "") + (x.desc || "")).join(" | "), "t", 50],
      ["Lines", (r) => (r.items || []).length, "n", 7],
      ["Amount (before GST)", (r) => r.subtotal, "m", 15], ["GST", (r) => r.tax_total, "m", 12], ["Total (with GST)", (r) => r.grand_total, "m", 15],
      ["Sent on", (r) => r.sent_at, "d", 12],
    ], [8, 9, 10]],
    ["Items", lines, [
      ["Proforma no", (r) => r.q.pi_no, "t", 16], ["Date", (r) => r.q.created_at, "d", 12],
      ["Customer", (r) => r.q.to_party?.name, "t", 30], ["Salesperson", (r) => who(r.q), "t", 18], ["Status", (r) => st(r.q), "t", 15],
      ["Quote line #", (r) => r.it.sr ?? r.i + 1, "n", 8], ["Item / description", (r) => r.it.desc, "t", 46], ["HSN/SAC", (r) => r.it.hsn, "t", 10],
      ["Qty", (r) => +r.it.qty || 0, "n", 7], ["Rate", (r) => +r.it.price || 0, "m", 13], ["Amount (before GST)", (r) => amt(r.it), "m", 15],
      ["GST %", (r) => (r.it.tax === "" || r.it.tax == null ? null : +r.it.tax), "n", 7],
    ], [10]],
  ] : [
    ["Quotations", rows, [
      ["Quote no", (r) => r.quote_no, "t", 16], ["Date", (r) => r.quote_date || r.created_at, "d", 12],
      ["Customer", (r) => r.to_party?.name, "t", 34], ["Contact", (r) => r.to_party?.contact, "t", 18],
      ["Salesperson", who, "t", 18], ["Status", (r) => STATUS[r.status] || r.status, "t", 10],
      ["Products", (r) => r.items_text || (r.items || []).map((x) => x.desc).filter(Boolean).join(" | "), "t", 50],
      ["Lines", (r) => r.items_n ?? (r.items || []).length, "n", 7],
      ["Amount (before GST)", (r) => r.subtotal, "m", 15], ["GST", (r) => r.tax_total, "m", 12], ["Total (with GST)", (r) => r.grand_total, "m", 15],
      ["Customer response", response, "t", 16], ["Times opened", (r) => r.view_count || 0, "n", 9],
      ["Sent on", (r) => r.sent_at, "d", 12], ["Made in", (r) => (r.import_batch ? "Old ERP" : "CRM"), "t", 9],
    ], [8, 9, 10]],
    ["Items", lines, [
      ["Quote no", (r) => r.q.quote_no, "t", 16], ["Date", (r) => r.q.quote_date || r.q.created_at, "d", 12],
      ["Customer", (r) => r.q.to_party?.name, "t", 30], ["Salesperson", (r) => who(r.q), "t", 18], ["Status", (r) => STATUS[r.q.status] || r.q.status, "t", 10],
      ["Line", (r) => r.i + 1, "n", 6], ["Item / description", (r) => r.it.desc, "t", 46], ["HSN/SAC", (r) => r.it.hsn, "t", 10],
      ["Qty", (r) => +r.it.qty || 0, "n", 7], ["Rate", (r) => +r.it.price || 0, "m", 13], ["Amount (before GST)", (r) => amt(r.it), "m", 15],
      ["GST %", (r) => (r.it.tax === "" || r.it.tax == null ? null : +r.it.tax), "n", 7], ["Optional?", (r) => (r.it.opt ? "Optional" : ""), "t", 9],
    ], [10]],
  ];
  for (const [name, list, cols, sumCols] of SHEETS) {
    const aoa = [[meta.title + (name === "Items" ? " — items" : "")], [meta.sub + " · " + list.length.toLocaleString("en-IN") + " rows"], cols.map((c) => c[0])];
    for (const r of list) aoa.push(cols.map(([, fn, ty]) => {
      let v; try { v = fn(r); } catch { v = ""; }
      if (ty === "d") return serial(v);
      if (ty === "m" || ty === "n") return v === null || v === undefined || v === "" || isNaN(+v) ? null : +v;
      return v == null ? "" : clip(v);
    }));
    const last = aoa.length - 1;
    if (list.length) aoa.push(cols.map((c, i) => (i === 0 ? "TOTAL" : sumCols.includes(i) ? null : "")));
    if (!list.length) aoa.push(["(nothing here)"]);
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws.A1.s = sTitle; ws.A2.s = sSub;
    cols.forEach(([, , ty], c) => {
      ws[XLSX.utils.encode_cell({ r: 2, c })].s = sHead;
      for (let r = 3; r <= last; r++) {
        const a = XLSX.utils.encode_cell({ r, c });
        if (!ws[a]) ws[a] = { t: "s", v: "" };
        ws[a].s = { border, alignment: { vertical: "top" }, ...(r % 2 === 0 ? { fill: { fgColor: { rgb: ZEBRA } } } : {}) };
        if (FMT[ty] && ws[a].t === "n") ws[a].z = FMT[ty];
      }
      if (list.length) {                    // a live SUM row: totals follow the Excel filter (SUBTOTAL 109 skips hidden rows)
        const a = XLSX.utils.encode_cell({ r: last + 1, c });
        if (sumCols.includes(c)) {
          const col = XLSX.utils.encode_col(c);
          let s = 0; for (let r = 3; r <= last; r++) s += +(aoa[r][c] || 0);
          ws[a] = { t: "n", v: s, f: `SUBTOTAL(109,${col}4:${col}${last + 1})`, z: FMT.m };
        } else if (!ws[a]) ws[a] = { t: "s", v: "" };
        ws[a].s = sTot;
      }
    });
    ws["!cols"] = cols.map((c) => ({ wch: c[3] }));
    ws["!rows"] = [{ hpt: 22 }, { hpt: 16 }, { hpt: 30 }];
    if (list.length) ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 2, c: 0 }, e: { r: last, c: cols.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: "array", bookType: "xlsx", compression: true, cellStyles: true });
}

export async function quotesToExcel(rows, who, meta) {
  await loadScript("xlsx-style.min.js");
  const XLSX = window.XLSX;
  if (!XLSX?.utils) throw new Error("Excel library did not load");
  return new Blob([buildQuotesWorkbook(XLSX, rows, who, meta)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
