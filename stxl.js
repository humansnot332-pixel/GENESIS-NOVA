// =====================================================================
//  stxl.js · Support tickets → Excel (one click from the Support tickets page)
//   Sheet 1 "Tickets": one row per ticket — customer + contact, issue, details, category, priority, status,
//            engineer, raised by, SLA due, resolved on, hours to resolve, SLA result, age, updates, files
//   Sheet 2 "Updates": every update / comment on those tickets (who, when, what)
//   Sheet 3 "Summary": by status, priority, category and engineer (open, resolved, avg hours, SLA on time %)
//   Same look as the Quotations Excel (qxl.js): teal header, zebra rows, real Excel dates, filters on the header.
// =====================================================================
import { sb, S, num, userName, toast, loadScript } from "./core.js";
import { L } from "./i18n.js";
import { saveBlob } from "./qpdf.js";

const BRAND = "0F766E", LINE = "D7DEE6", ZEBRA = "F7F9FB", IST = 5.5 * 3600e3;
const FMT = { n: "#,##0", h: "#,##0.0", d: "dd-mmm-yyyy", dt: "dd-mmm-yyyy hh:mm", p: "0%" };
const CAT = { hardware: "Hardware", software: "Software", network: "Network", amc: "AMC visit", installation: "Installation", other: "Other" };
const PRI = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" };
const ST = { open: "Open", in_progress: "In progress", waiting: "Waiting (customer)", resolved: "Resolved", closed: "Closed" };
const DONE = ["resolved", "closed"];
const serial = (v, withTime) => {                 // timestamp → Excel date (India time)
  if (!v) return null; const t = Date.parse(v); if (isNaN(t)) return null;
  const d = (t + IST) / 864e5 + 25569; return withTime ? d : Math.floor(d);
};
const clip = (s) => { s = s == null ? "" : String(s); return s.length > 32000 ? s.slice(0, 32000) + "…" : s; };
const hrs = (a, b) => (a && b ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 3600e3) : null);
// the SLA result in words: met / missed / still open (late or on time)
function sla(t) {
  if (!t.due_at) return "No SLA";
  const due = Date.parse(t.due_at);
  if (DONE.includes(t.status)) { const r = Date.parse(t.resolved_at || t.updated_at); return isNaN(r) ? "Resolved" : r <= due ? "✅ On time" : "❌ Late"; }
  return Date.now() > due ? "⏰ Late (still open)" : "Open — on time";
}

// load every ticket the filter allows (1,000 a page), their updates, files count and customer details
export async function exportTickets(btn, { status, mine, search, label }) {
  const filt = (q) => { if (status) q = q.in("status", status); if (mine) q = q.eq("assignee_id", S.me.id); return q; };
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await filt(sb.from("tickets").select("*, leads(company, contact_name, phone, email, city, state)")).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + 999);
    if (error) throw error; all.push(...data); btn.textContent = `⏳ ${num(all.length)}`;
    if (data.length < 1000) break;
  }
  const rows = search ? search(all) : all;
  if (!rows.length) return toast(L("Export ke liye koi ticket nahi", "No tickets to export"), true);
  const ids = rows.map((t) => t.id), upd = [], files = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const [{ data: c, error: e1 }, { data: f, error: e2 }] = await Promise.all([
      sb.from("ticket_comments").select("ticket_id, user_id, body, created_at").in("ticket_id", part).order("created_at").limit(10000),
      sb.from("crm_files").select("ticket_id").in("ticket_id", part).limit(10000)]);
    if (e1) throw e1; if (e2) throw e2;
    upd.push(...c); f.forEach((x) => files.set(x.ticket_id, (files.get(x.ticket_id) || 0) + 1));
  }
  const byT = new Map(); upd.forEach((c) => (byT.get(c.ticket_id) || byT.set(c.ticket_id, []).get(c.ticket_id)).push(c));
  await loadScript("xlsx-style.min.js");
  const XLSX = window.XLSX; if (!XLSX?.utils) throw new Error("Excel library did not load");
  const stamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const sub = `${label} · downloaded by ${S.me?.full_name || ""} on ${stamp}`;
  const blob = new Blob([build(XLSX, rows, byT, files, sub)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  saveBlob(blob, `Support-tickets-${label.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "all"}-${day}.xlsx`);
  toast(L(`⬇ ${num(rows.length)} tickets Excel mein download ho gaye`, `⬇ ${num(rows.length)} tickets downloaded to Excel`));
}

function build(XLSX, rows, byT, files, sub) {
  const border = { top: { style: "thin", color: { rgb: LINE } }, bottom: { style: "thin", color: { rgb: LINE } }, left: { style: "thin", color: { rgb: LINE } }, right: { style: "thin", color: { rgb: LINE } } };
  const sTitle = { font: { bold: true, sz: 16, color: { rgb: BRAND } } }, sSub = { font: { italic: true, sz: 10, color: { rgb: "6B7280" } } };
  const sHead = { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: BRAND } }, alignment: { vertical: "center", wrapText: true }, border };
  const sSec = { font: { bold: true, sz: 12, color: { rgb: BRAND } } };
  const wb = XLSX.utils.book_new(), co = (t) => t.leads || {};
  const last = (t) => (byT.get(t.id) || []).slice(-1)[0];
  const TICKETS = [
    ["Ticket no", (t) => t.ticket_no, "t", 13], ["Opened on", (t) => t.created_at, "dt", 17],
    ["Company", (t) => co(t).company, "t", 30], ["Contact person", (t) => co(t).contact_name, "t", 20], ["Phone", (t) => co(t).phone, "t", 15],
    ["Email", (t) => co(t).email, "t", 26], ["City", (t) => co(t).city, "t", 13],
    ["Issue", (t) => t.title, "t", 36], ["Details", (t) => t.description, "t", 55],
    ["Category", (t) => CAT[t.category] || t.category, "t", 12], ["Priority", (t) => PRI[t.priority] || t.priority, "t", 9], ["Status", (t) => ST[t.status] || t.status, "t", 15],
    ["Engineer", (t) => (t.assignee_id ? userName(t.assignee_id) : "Not assigned"), "t", 18], ["Raised by", (t) => (t.created_by ? userName(t.created_by) : ""), "t", 18],
    ["From a mail?", (t) => (t.email_id ? "Yes" : ""), "t", 9],
    ["SLA due", (t) => t.due_at, "dt", 17], ["Resolved on", (t) => (DONE.includes(t.status) ? t.resolved_at : null), "dt", 17],
    ["Hours to resolve", (t) => (DONE.includes(t.status) ? hrs(t.created_at, t.resolved_at) : null), "h", 10], ["SLA result", sla, "t", 17],
    ["Days open", (t) => (DONE.includes(t.status) ? null : hrs(t.created_at, new Date().toISOString()) / 24), "h", 9],
    ["Updates", (t) => (byT.get(t.id) || []).length, "n", 8], ["Last update on", (t) => last(t)?.created_at || t.updated_at, "dt", 17],
    ["Last update by", (t) => (last(t) ? userName(last(t).user_id) : ""), "t", 16], ["Last update", (t) => last(t)?.body, "t", 50],
    ["Files / photos", (t) => files.get(t.id) || 0, "n", 9],
  ];
  const tk = new Map(rows.map((t) => [t.id, t]));
  const ups = rows.flatMap((t) => byT.get(t.id) || []).sort((a, b) => (tk.get(a.ticket_id).ticket_no || "").localeCompare(tk.get(b.ticket_id).ticket_no || "") || a.created_at.localeCompare(b.created_at));
  const UPDATES = [
    ["Ticket no", (c) => tk.get(c.ticket_id).ticket_no, "t", 13], ["Company", (c) => co(tk.get(c.ticket_id)).company, "t", 28],
    ["Issue", (c) => tk.get(c.ticket_id).title, "t", 32], ["Status now", (c) => ST[tk.get(c.ticket_id).status] || "", "t", 14],
    ["When", (c) => c.created_at, "dt", 17], ["By", (c) => userName(c.user_id), "t", 18], ["Update", (c) => c.body, "t", 80],
  ];
  const sheet = (name, title, list, cols) => {
    const aoa = [[title], [sub + " · " + num(list.length) + " rows"], cols.map((c) => c[0])];
    for (const r of list) aoa.push(cols.map(([, fn, ty]) => {
      let v; try { v = fn(r); } catch { v = ""; }
      if (ty === "d" || ty === "dt") return serial(v, ty === "dt");
      if (ty === "n" || ty === "h") return v === null || v === undefined || v === "" || isNaN(+v) ? null : ty === "h" ? Math.round(+v * 10) / 10 : +v;
      return v == null ? "" : clip(v);
    }));
    if (!list.length) aoa.push(["(nothing here)"]);
    const ws = XLSX.utils.aoa_to_sheet(aoa), end = aoa.length - 1;
    ws.A1.s = sTitle; ws.A2.s = sSub;
    cols.forEach(([, , ty], c) => {
      ws[XLSX.utils.encode_cell({ r: 2, c })].s = sHead;
      for (let r = 3; r <= end && list.length; r++) {
        const a = XLSX.utils.encode_cell({ r, c }); if (!ws[a]) ws[a] = { t: "s", v: "" };
        ws[a].s = { border, alignment: { vertical: "top", wrapText: ty === "t" && cols[c][3] >= 36 }, ...(r % 2 === 0 ? { fill: { fgColor: { rgb: ZEBRA } } } : {}) };
        if (FMT[ty] && ws[a].t === "n") ws[a].z = FMT[ty];
      }
    });
    ws["!cols"] = cols.map((c) => ({ wch: c[3] }));
    ws["!rows"] = [{ hpt: 22 }, { hpt: 16 }, { hpt: 30 }];
    if (list.length) { ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 2, c: 0 }, e: { r: end, c: cols.length - 1 } }) }; ws["!freeze"] = { xSplit: 1, ySplit: 3 }; }
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  sheet("Tickets", "Genesis Nova — Support tickets", rows, TICKETS);
  sheet("Updates", "Genesis Nova — Ticket updates", ups, UPDATES);

  // Summary: four small tables
  const grp = (key) => { const m = new Map(); rows.forEach((t) => { const k = key(t) || "—"; (m.get(k) || m.set(k, []).get(k)).push(t); }); return [...m.entries()].sort((a, b) => b[1].length - a[1].length); };
  const line = (k, ts) => { const done = ts.filter((t) => DONE.includes(t.status)), h = done.map((t) => hrs(t.created_at, t.resolved_at)).filter((x) => x != null);
    const slaDone = done.filter((t) => t.due_at), onTime = slaDone.filter((t) => sla(t) === "✅ On time").length;
    return [k, ts.length, ts.length - done.length, ts.filter((t) => sla(t) === "⏰ Late (still open)").length, done.length,
      h.length ? Math.round(h.reduce((a, b) => a + b, 0) / h.length * 10) / 10 : null, slaDone.length ? onTime / slaDone.length : null]; };
  const head = ["", "Tickets", "Open", "Open & late", "Resolved / closed", "Avg hours to resolve", "SLA on time"];
  const aoa = [["Genesis Nova — Support summary"], [sub + " · " + num(rows.length) + " tickets"], []];
  const secs = [];
  for (const [t, key] of [["By engineer", (x) => (x.assignee_id ? userName(x.assignee_id) : "Not assigned")], ["By status", (x) => ST[x.status] || x.status],
    ["By priority", (x) => PRI[x.priority] || x.priority], ["By category", (x) => CAT[x.category] || x.category], ["By company (top 25)", (x) => co(x).company]]) {
    const g = grp(key).slice(0, t.startsWith("By company") ? 25 : 999);
    secs.push({ at: aoa.length, n: g.length });
    aoa.push([t], head, ...g.map(([k, ts]) => line(k, ts)), line("TOTAL", rows), []);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws.A1.s = sTitle; ws.A2.s = sSub;
  secs.forEach(({ at, n }) => {
    ws[XLSX.utils.encode_cell({ r: at, c: 0 })].s = sSec;
    head.forEach((_, c) => { const a = XLSX.utils.encode_cell({ r: at + 1, c }); if (!ws[a]) ws[a] = { t: "s", v: "" }; ws[a].s = sHead; });
    for (let r = at + 2; r <= at + 2 + n; r++) head.forEach((_, c) => {
      const a = XLSX.utils.encode_cell({ r, c }); if (!ws[a]) ws[a] = { t: "s", v: "" };
      const tot = r === at + 2 + n;
      ws[a].s = { border, ...(tot ? { font: { bold: true }, fill: { fgColor: { rgb: "E6F4F2" } } } : r % 2 ? { fill: { fgColor: { rgb: ZEBRA } } } : {}) };
      if (ws[a].t === "n") ws[a].z = c === 6 ? FMT.p : c === 5 ? FMT.h : FMT.n;
    });
  });
  ws["!cols"] = [{ wch: 28 }, { wch: 9 }, { wch: 8 }, { wch: 11 }, { wch: 15 }, { wch: 19 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, ws, "Summary");
  wb.SheetNames = ["Tickets", "Summary", "Updates"];
  return XLSX.write(wb, { type: "array", bookType: "xlsx", compression: true, cellStyles: true });
}
