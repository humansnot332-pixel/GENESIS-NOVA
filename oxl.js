// =====================================================================
//  oxl.js · Orders & payments → Excel (the ⬇ Excel button on the Orders page)
//   Sheet "Orders":   one row per order — customer, quotation, OBF, PO, amount, delivery (on time / late),
//                     invoiced / received / balance, products, vendors, cost + margin (when the OBF is visible)
//   Sheet "Summary":  by owner, status, month and company (top 25) + how old the unpaid invoices are
//   Sheet "Invoices": every invoice in the range — received, balance, days overdue, aging bucket
//   Sheet "Payments": every payment in the range — invoice, company, mode, reference, entered by
//   The page's date range and search apply. Same look as the Quotations / Tickets Excel.
// =====================================================================
import { sb, S, num, userName, toast, loadScript, srchFilter } from "./core.js";
import { L } from "./i18n.js";
import { saveBlob } from "./qpdf.js";

const BRAND = "0F766E", LINE = "D7DEE6", ZEBRA = "F7F9FB", IST = 5.5 * 3600e3;
const FMT = { n: "#,##0", m: "#,##0.00", d: "dd-mmm-yyyy", dt: "dd-mmm-yyyy hh:mm", p: "0.0%" };
const OST = { open: "Open", delivered: "Delivered", invoiced: "Invoiced", closed: "Closed", cancelled: "Cancelled" };
const PST = { paid: "Paid", partial: "Part paid", unpaid: "Unpaid", overdue: "Overdue", cancelled: "Cancelled" };
const OBST = { draft: "Draft", pending: "With the Director", approved: "Approved", rejected: "Rejected" };
const todayIST = () => new Date(Date.now() + IST).toISOString().slice(0, 10);
const serial = (v, withTime) => {                 // date / timestamp → Excel date (India time)
  if (!v) return null;
  const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(v + "T00:00:00Z") - IST : Date.parse(v); if (isNaN(t)) return null;
  const d = (t + IST) / 864e5 + 25569; return withTime ? d : Math.floor(d);
};
const clip = (s) => { s = s == null ? "" : String(s); return s.length > 32000 ? s.slice(0, 32000) + "…" : s; };
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const chunks = (xs, n = 200) => { const out = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };
async function pages(q, prog) {                    // every row (1,000 a page)
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999); if (error) throw error;
    all.push(...data); prog?.(all.length); if (data.length < 1000) break;
  }
  return all;
}
async function byIds(table, cols, col, ids) {      // rows whose `col` is one of ids (200 at a time)
  const out = [], u = [...new Set(ids.filter((x) => x != null))];
  for (const part of chunks(u)) { const { data, error } = await sb.from(table).select(cols).in(col, part).limit(10000); if (error) throw error; out.push(...data); }
  return out;
}
// delivery in words: on time / late / still pending
function delivery(o) {
  if (o.status === "cancelled") return "Cancelled";
  const exp = o.expected_delivery, got = o.delivered_at ? o.delivered_at.slice(0, 10) : null;
  if (got) return !exp ? "✅ Delivered" : got <= exp ? "✅ On time" : `❌ Late (${days(exp, got)} days)`;
  if (!exp) return "Pending — no date";
  return todayIST() > exp ? `⏰ Late (${days(exp, todayIST())} days, not delivered)` : "Pending — on time";
}

/** dated(q, col, ts) adds the page's date range · q = the page's search text */
export async function exportOrders(btn, { dated, q, label }) {
  const prog = (what) => (n) => { btn.textContent = `⏳ ${what} ${num(n)}`; };
  const [ords, invs, pays] = await Promise.all([
    pages(() => dated(sb.from("orders").select("*"), "created_at", true).order("created_at", { ascending: false }).order("id", { ascending: false }), prog("orders")),
    pages(() => dated(sb.from("invoice_balances").select("*"), "invoice_date").order("invoice_date", { ascending: false }).order("id", { ascending: false })),
    pages(() => dated(sb.from("payments").select("*"), "paid_on").order("paid_on", { ascending: false }).order("id", { ascending: false })),
  ]);
  // everything linked: every invoice of these orders (any date), the invoices of these payments, companies, quotations, OBFs
  const orderInv = await byIds("invoice_balances", "*", "order_id", ords.map((o) => o.id));
  const invAll = new Map([...invs, ...orderInv].map((i) => [i.id, i]));
  (await byIds("invoice_balances", "*", "id", pays.map((p) => p.invoice_id).filter((id) => !invAll.has(id)))).forEach((i) => invAll.set(i.id, i));
  const [leads, quotes, obfs, payOfInv] = await Promise.all([
    byIds("leads", "id, company, contact_name, phone, email, city, state, gstin", "id", [...ords, ...invAll.values()].map((x) => x.lead_id)),
    byIds("quotations", "id, quote_no", "id", ords.map((o) => o.quotation_id)),
    byIds("obfs", "id, obf_no, order_id, status, customer, items, cost_total, contribution, grand_total", "order_id", ords.map((o) => o.id)),
    byIds("payments", "invoice_id, amount, paid_on", "invoice_id", orderInv.map((i) => i.id)),
  ]);
  const LD = new Map(leads.map((x) => [x.id, x])), QN = new Map(quotes.map((x) => [x.id, x.quote_no]));
  const OBF = new Map(); obfs.forEach((b) => { if (!OBF.has(b.order_id) || b.id > OBF.get(b.order_id).id) OBF.set(b.order_id, b); });
  const name = (x) => LD.get(x.lead_id)?.company || x.to_party?.name || (x.order_no && OBF.get(x.id)?.customer?.name) || "";      // an external OBF: the name on it
  // the page's search (same words the table on screen matches)
  const O = srchFilter(ords, q, (o) => [o.order_no, name(o), o.po_number, o.notes, o.status, userName(o.owner_id), o.amount]);
  const I = srchFilter(invs, q, (i) => [i.invoice_no, name(i), i.notes, i.pay_status, userName(i.owner_id), i.grand_total, i.balance]);
  const P = srchFilter(pays, q, (p) => { const i = invAll.get(p.invoice_id) || {}; return [i.invoice_no, name(i), p.reference, p.mode, p.notes, p.amount]; });
  if (!O.length && !I.length && !P.length) return toast(L("Export ke liye kuch nahi mila", "Nothing to export"), true);
  const invOf = new Map(); orderInv.forEach((i) => (invOf.get(i.order_id) || invOf.set(i.order_id, []).get(i.order_id)).push(i));
  const lastPay = new Map(); payOfInv.forEach((p) => { if (!lastPay.has(p.invoice_id) || p.paid_on > lastPay.get(p.invoice_id)) lastPay.set(p.invoice_id, p.paid_on); });
  await loadScript("xlsx-style.min.js");
  const XLSX = window.XLSX; if (!XLSX?.utils) throw new Error("Excel library did not load");
  const stamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const sub = `${label}${q ? ` · search “${q}”` : ""} · downloaded by ${S.me?.full_name || ""} on ${stamp}`;
  const ON = new Map(ords.map((o) => [o.id, o.order_no]));
  (await byIds("orders", "id, order_no", "id", [...invAll.values()].map((i) => i.order_id).filter((id) => id && !ON.has(id)))).forEach((o) => ON.set(o.id, o.order_no));
  const ctx = { O, I, P, LD, QN, OBF, ON, invOf, invAll, lastPay, name, sub };
  const blob = new Blob([build(XLSX, ctx)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  saveBlob(blob, `Orders-${label.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40) || "all"}-${day}.xlsx`);
  toast(L(`⬇ ${num(O.length)} orders · ${num(I.length)} invoices · ${num(P.length)} payments Excel mein`, `⬇ ${num(O.length)} orders · ${num(I.length)} invoices · ${num(P.length)} payments downloaded to Excel`));
}

function build(XLSX, { O, I, P, LD, QN, OBF, ON, invOf, invAll, lastPay, name, sub }) {
  const border = { top: { style: "thin", color: { rgb: LINE } }, bottom: { style: "thin", color: { rgb: LINE } }, left: { style: "thin", color: { rgb: LINE } }, right: { style: "thin", color: { rgb: LINE } } };
  const sTitle = { font: { bold: true, sz: 16, color: { rgb: BRAND } } }, sSub = { font: { italic: true, sz: 10, color: { rgb: "6B7280" } } };
  const sHead = { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: BRAND } }, alignment: { vertical: "center", wrapText: true }, border };
  const sSec = { font: { bold: true, sz: 12, color: { rgb: BRAND } } };
  const wb = XLSX.utils.book_new(), co = (x) => LD.get(x.lead_id) || {};
  const live = (i) => !i.cancelled;
  const oInv = (o) => (invOf.get(o.id) || []).filter(live);
  const invd = (o) => oInv(o).reduce((a, i) => a + (+i.amount || 0), 0), recd = (o) => oInv(o).reduce((a, i) => a + (+i.paid || 0), 0);
  const obf = (o) => OBF.get(o.id);
  const items = (o) => (obf(o)?.items || []).filter((it) => it && it.desc);
  const margin = (o) => { const b = obf(o); return b && +b.cost_total ? +b.contribution : null; };
  const odDays = (i) => (!i.cancelled && +i.balance > 0.5 && i.due_date && todayIST() > i.due_date ? days(i.due_date, todayIST()) : null);
  const aging = (i) => { if (i.cancelled) return "Cancelled"; if (!(+i.balance > 0.5)) return "Paid"; const d = odDays(i); return d == null ? "Not due yet" : d <= 30 ? "1–30 days" : d <= 60 ? "31–60 days" : d <= 90 ? "61–90 days" : "90+ days"; };
  const ORDERS = [
    ["Order no", (o) => o.order_no, "t", 14], ["Order date", (o) => o.created_at, "d", 12],
    ["Company", (o) => name(o), "t", 30], ["Contact person", (o) => co(o).contact_name, "t", 20], ["Phone", (o) => co(o).phone, "t", 15],
    ["Email", (o) => co(o).email, "t", 26], ["City", (o) => co(o).city, "t", 13], ["GSTIN", (o) => co(o).gstin, "t", 17],
    ["Quotation", (o) => QN.get(o.quotation_id) || "", "t", 16], ["OBF", (o) => obf(o)?.obf_no || "", "t", 12], ["OBF status", (o) => (obf(o) ? OBST[obf(o).status] || obf(o).status : ""), "t", 14],
    ["Customer PO", (o) => o.po_number, "t", 16], ["PO date", (o) => o.po_date, "d", 12],
    ["Order amount", (o) => o.amount, "m", 14], ["Status", (o) => OST[o.status] || o.status, "t", 11],
    ["Expected delivery", (o) => o.expected_delivery, "d", 12], ["Delivered on", (o) => o.delivered_at, "d", 12], ["Delivery", delivery, "t", 24],
    ["Invoices", (o) => oInv(o).map((i) => i.invoice_no).join(", "), "t", 18], ["Invoiced", invd, "m", 14], ["Received", recd, "m", 14],
    ["Balance", (o) => oInv(o).reduce((a, i) => a + Math.max(0, +i.balance || 0), 0), "m", 14],
    ["Not invoiced yet", (o) => (o.status === "cancelled" ? null : Math.max(0, (+o.amount || 0) - invd(o))), "m", 14],
    ["Last payment on", (o) => oInv(o).map((i) => lastPay.get(i.id)).filter(Boolean).sort().at(-1), "d", 12],
    ["Items", (o) => items(o).length || null, "n", 7],
    ["Products", (o) => items(o).map((it) => `${it.desc}${+it.qty > 1 ? ` × ${+it.qty}` : ""}`).join("\n"), "t", 50],
    ["Vendors", (o) => [...new Set(items(o).map((it) => String(it.vendor || "").trim()).filter(Boolean))].join(", "), "t", 28],
    ["Cost (OBF)", (o) => (obf(o) && +obf(o).cost_total ? +obf(o).cost_total : null), "m", 14], ["Margin", margin, "m", 14],
    ["Margin %", (o) => { const m = margin(o), b = obf(o); const base = b ? +b.cost_total + m : 0; return m != null && base ? m / base : null; }, "p", 9],
    ["Owner", (o) => userName(o.owner_id), "t", 18], ["Notes", (o) => o.notes, "t", 40],
  ];
  const INVOICES = [
    ["Invoice no", (i) => i.invoice_no, "t", 16], ["Source", (i) => (i.source === "tally" ? "Tally" : "CRM"), "t", 8],
    ["Order no", (i) => ON.get(i.order_id) || "", "t", 14],
    ["Company", (i) => name(i), "t", 30], ["City", (i) => co(i).city, "t", 13],
    ["Invoice date", (i) => i.invoice_date, "d", 12], ["Due date", (i) => i.due_date, "d", 12],
    ["Amount", (i) => i.amount, "m", 14], ["Received", (i) => i.paid, "m", 14], ["Balance", (i) => (i.cancelled ? 0 : Math.max(0, +i.balance || 0)), "m", 14],
    ["Status", (i) => (i.cancelled ? "Cancelled" : PST[i.pay_status] || i.pay_status), "t", 11], ["Days overdue", odDays, "n", 9], ["Aging", aging, "t", 12],
    ["Last payment on", (i) => lastPay.get(i.id), "d", 12], ["Owner", (i) => userName(i.owner_id), "t", 18],
  ];
  const PAYMENTS = [
    ["Paid on", (p) => p.paid_on, "d", 12], ["Invoice no", (p) => invAll.get(p.invoice_id)?.invoice_no || "", "t", 16],
    ["Company", (p) => { const i = invAll.get(p.invoice_id); return i ? name(i) : ""; }, "t", 30],
    ["Amount", (p) => p.amount, "m", 14], ["Mode", (p) => p.mode, "t", 12], ["Reference / UTR", (p) => p.reference, "t", 22],
    ["Notes", (p) => p.notes, "t", 36], ["Entered by", (p) => (p.created_by ? userName(p.created_by) : ""), "t", 18], ["Entered on", (p) => p.created_at, "dt", 17],
  ];
  const sheet = (nm, title, list, cols) => {
    const aoa = [[title], [sub + " · " + num(list.length) + " rows"], cols.map((c) => c[0])];
    for (const r of list) aoa.push(cols.map(([, fn, ty]) => {
      let v; try { v = fn(r); } catch { v = ""; }
      if (ty === "d" || ty === "dt") return serial(v, ty === "dt");
      if (ty === "n" || ty === "m" || ty === "p") return v === null || v === undefined || v === "" || isNaN(+v) ? null : +v;
      return v == null ? "" : clip(v);
    }));
    if (!list.length) aoa.push(["(nothing here)"]);
    const ws = XLSX.utils.aoa_to_sheet(aoa), end = aoa.length - 1;
    ws.A1.s = sTitle; ws.A2.s = sSub;
    cols.forEach(([, , ty, w], c) => {
      ws[XLSX.utils.encode_cell({ r: 2, c })].s = sHead;
      for (let r = 3; r <= end && list.length; r++) {
        const a = XLSX.utils.encode_cell({ r, c }); if (!ws[a]) ws[a] = { t: "s", v: "" };
        ws[a].s = { border, alignment: { vertical: "top", wrapText: ty === "t" && w >= 36 }, ...(r % 2 === 0 ? { fill: { fgColor: { rgb: ZEBRA } } } : {}) };
        if (FMT[ty] && ws[a].t === "n") ws[a].z = FMT[ty];
      }
    });
    ws["!cols"] = cols.map((c) => ({ wch: c[3] }));
    ws["!rows"] = [{ hpt: 22 }, { hpt: 16 }, { hpt: 30 }];
    if (list.length) { ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 2, c: 0 }, e: { r: end, c: cols.length - 1 } }) }; ws["!freeze"] = { xSplit: 1, ySplit: 3 }; }
    XLSX.utils.book_append_sheet(wb, ws, nm);
  };
  sheet("Orders", "Genesis Nova — Orders", O, ORDERS);
  sheet("Invoices", "Genesis Nova — Invoices", I, INVOICES);
  sheet("Payments", "Genesis Nova — Payments received", P, PAYMENTS);

  // Summary: small tables (orders by owner / status / month / company) + unpaid invoices by age
  const grp = (key, xs) => { const m = new Map(); xs.forEach((x) => { const k = key(x) || "—"; (m.get(k) || m.set(k, []).get(k)).push(x); }); return [...m.entries()]; };
  const live2 = (xs) => xs.filter((o) => o.status !== "cancelled");
  const line = (k, xs) => { const ok = live2(xs), mg = ok.map(margin).filter((v) => v != null);
    return [k, xs.length, ok.reduce((a, o) => a + (+o.amount || 0), 0), ok.reduce((a, o) => a + invd(o), 0), ok.reduce((a, o) => a + recd(o), 0),
      ok.reduce((a, o) => a + oInv(o).reduce((s, i) => s + Math.max(0, +i.balance || 0), 0), 0),
      ok.filter((o) => /Late/.test(delivery(o))).length, mg.length ? mg.reduce((a, b) => a + b, 0) : null]; };
  const head = ["", "Orders", "Order value", "Invoiced", "Received", "Balance", "Delivered late / late now", "Margin (from OBF)"];
  const aoa = [["Genesis Nova — Orders summary"], [sub + " · " + num(O.length) + " orders"], []];
  const secs = [];
  const month = (o) => new Date(Date.parse(o.created_at) + IST).toISOString().slice(0, 7);
  const mName = (ym) => new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
  for (const [t, key, sort, cap] of [
    ["By owner", (o) => userName(o.owner_id), null, 999], ["By status", (o) => OST[o.status] || o.status, null, 999],
    ["By month", month, (a, b) => b[0].localeCompare(a[0]), 999], ["By company (top 25 by value)", (o) => name(o), null, 25]]) {
    let g = grp(key, O); g = sort ? g.sort(sort) : g.sort((a, b) => line("", b[1])[2] - line("", a[1])[2]); g = g.slice(0, cap);
    secs.push({ at: aoa.length, n: g.length, w: head.length });
    aoa.push([t], head, ...g.map(([k, xs]) => line(key === month ? mName(k) : k, xs)), line("TOTAL", O), []);
  }
  // unpaid invoices by age (in the range)
  const AG = ["Not due yet", "1–30 days", "31–60 days", "61–90 days", "90+ days"], ah = ["Unpaid invoices by age", "Invoices", "Balance"];
  const un = I.filter((i) => !i.cancelled && +i.balance > 0.5);
  secs.push({ at: aoa.length, n: AG.length, w: 3 });
  aoa.push(["How old the unpaid money is"], ah, ...AG.map((a) => { const xs = un.filter((i) => aging(i) === a); return [a, xs.length, xs.reduce((s, i) => s + +i.balance, 0)]; }),
    ["TOTAL", un.length, un.reduce((s, i) => s + +i.balance, 0)], []);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws.A1.s = sTitle; ws.A2.s = sSub;
  secs.forEach(({ at, n, w }) => {
    ws[XLSX.utils.encode_cell({ r: at, c: 0 })].s = sSec;
    for (let c = 0; c < w; c++) { const a = XLSX.utils.encode_cell({ r: at + 1, c }); if (!ws[a]) ws[a] = { t: "s", v: "" }; ws[a].s = sHead; }
    for (let r = at + 2; r <= at + 2 + n; r++) for (let c = 0; c < w; c++) {
      const a = XLSX.utils.encode_cell({ r, c }); if (!ws[a]) ws[a] = { t: "s", v: "" };
      const tot = r === at + 2 + n;
      ws[a].s = { border, ...(tot ? { font: { bold: true }, fill: { fgColor: { rgb: "E6F4F2" } } } : r % 2 ? { fill: { fgColor: { rgb: ZEBRA } } } : {}) };
      if (ws[a].t === "n") ws[a].z = (w === 3 ? c === 2 : c >= 2 && c !== 6) ? FMT.m : FMT.n;
    }
  });
  ws["!cols"] = [{ wch: 30 }, { wch: 9 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, ws, "Summary");
  wb.SheetNames = ["Orders", "Summary", "Invoices", "Payments"];
  return XLSX.write(wb, { type: "array", bookType: "xlsx", compression: true, cellStyles: true });
}
