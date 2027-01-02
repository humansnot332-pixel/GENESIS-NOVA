// =====================================================================
//  pg-quotes.js · Quotations: list, editor, PDF, print (from main.js, loaded on first use)
// =====================================================================
import { S, HOOK, ic, h, sb, num, dOnly, inr, userName, isMgr, isAdmin, mayEdit, viewNote, busy, assignable, fail, toast, toastAction, confirmBox, closeModal, modal, dt, friendly, srchOr, quoteHits, onlyIds } from "./core.js";
import { dateState, dateBarHtml, wireDateBar, applyDates, dateActive, dateRange } from "./datebar.js";
import { L } from "./i18n.js";
import { TPL, tplDoc, tplFill } from "./qtpl.js";
import { loadProducts, findProduct, prodLabel, quoteTrackHtml, productDatalist, marginHtml, quotedHint, shareQuote, shareQuotes, orderFromQuote, amcEnd } from "./biz.js";
import { saveBlob, elementToPdf, htmlToPdf, pdfTab, showPdf, pdfWarm } from "./qpdf.js";
import { ensureWork, openComposer, outlookReady } from "./comms.js";
import { loopBar } from "./mloop.js";
import * as FX from "./fx.js";
import { STATE_NAMES, phoneOk, cleanPhone, canonState, gstinInfo, checkQuote } from "./qcheck.js";
import { CONFIG } from "./config.js";
import { richEditor, textToHtml, RICH_MAX, renderRich } from "./rte.js";
import { openObf } from "./obf.js";
import { fmtIN, fmtRound, amountWords } from "./qpick.js";
import { isoDay, closeDrawer, VIEWS, $, $$, softRefresh, ACT, root } from "./main.js";

// ---------------------------------------------------------------------
//  QUOTATIONS (GST)
// ---------------------------------------------------------------------
const r2 = (n) => Math.round((+n + Number.EPSILON) * 100) / 100;
function qCalc(q) {          // only ticked items count; unticked ones ("opt") are optional
  const co = S.settings.company || {}; let sub = 0, optSub = 0, optN = 0; const base = {};
  (q.items || []).forEach((it) => { const t = r2((+it.qty || 0) * (+it.price || 0)); if (it.opt) { optSub += t; optN++; return; } sub += t; base[+it.tax || 0] = (base[+it.tax || 0] || 0) + t; });
  const a = String(co.state || "").trim().toLowerCase(), b = String(q.to_party?.state || "").trim().toLowerCase();
  const inter = !!(a && b && a !== b); const lines = []; let tax = 0;
  Object.keys(base).map(Number).sort((x, y) => x - y).forEach((rt) => {
    if (!rt) return; const t = r2(base[rt] * rt / 100); tax += t;
    if (inter) lines.push([`IGST ${rt}%`, t]); else { const c = r2(t / 2); lines.push([`CGST ${rt / 2}%`, c], [`SGST ${rt / 2}%`, r2(t - c)]); }
  });
  const raw = r2(r2(sub) + r2(tax)), grand = q.round_off === false ? raw : Math.round(raw);
  return { sub: r2(sub), tax: r2(tax), grand, round: r2(grand - raw), lines, inter, optSub: r2(optSub), optN };
}
// ---- quotation helpers: payment / delivery presets, valid-till, AMC wording
const PAY_TERMS = ["100% advance", "50% advance, 50% on delivery", "Against delivery", "Within 7 days", "Within 15 days", "Within 30 days", "Within 45 days", "Within 60 days"];
const DELIVERY = ["Immediate", "2–5 working days (electronic delivery)", "3–5 working days", "7–10 working days", "2–3 weeks", "As per the AMC schedule", "As per schedule", "Open order (as and when required)"];
const AMC_PM = ["Quarterly", "Monthly", "Half-yearly", "Yearly", "On call only"];
const AMC_BILL = ["Yearly in advance", "Half-yearly in advance", "Quarterly in advance", "Monthly in advance", "Quarterly in arrears", "Monthly in arrears"];
const AMC_COVER = ["Comprehensive — spares + labour", "Non-comprehensive — labour only"];
const niceDay = (s) => s ? new Date(s + (String(s).length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";
const addDaysIso = (s, n) => { const d = new Date((s || isoDay()) + "T00:00:00"); d.setDate(d.getDate() + n); return isoDay(d); };
const AMC_BILL_BY = { 1: "Monthly in advance", 3: "Quarterly in advance", 6: "Half-yearly in advance" };   // the billing that fits a period (longer = yearly)
// is this product sold per licence / user? (only then the Lic. Qty box is shown) — the product list's category decides; mixed categories and typed names go by the words
const LIC_CAT = /^(design|creative|other) software$|^rendering|^microsoft/i, HARD_CAT = /^(parts|desktops|printers|displays|networking|cctv|training|professional|laptop|warranty|amc)/i;
const NOT_LIC = /\b(laptop|notebook|workstation|monitor|printer|scanner|assembled|processor|ram|ssd|hard ?disk|motherboard|mother board|keyboard|mouse|ups|cabinet|charges?|installation|training|visit|amc|annual maintenance)\b/i;
const LIC_TXT = /licen[sc]e|subscription|single[- ]?user|multi[- ]?user|\b(floating|perpetual|named|per user|users?|cals?|software|anti ?virus|internet security|endpoint|autodesk|auto ?cad|revit|3ds ?max|navisworks|civil 3d|inventor|maya|fusion|bim|aec|sketchup|enscape|v-? ?ray|corona|lumion|d5|twinmotion|rhino|archicad|adobe|photoshop|illustrator|acrobat|premiere|indesign|creative cloud|corel ?draw|office|microsoft 365|m365|o365|windows|sql|google workspace|zoom|tally|foxit|kofax|nitro|bitdefender|seqrite|quick ?heal|kaspersky|symantec|veritas|acronis|citrix)\b/i;
export function needsLic(desc) {
  const t = String(desc || "").trim(); if (!t) return false;
  const c = findProduct(t)?.category || "";
  if (LIC_CAT.test(c)) return !/\bcharges?\b/i.test(t);
  return !HARD_CAT.test(c) && !NOT_LIC.test(t) && LIC_TXT.test(t);
}
const isAmcText = (t) => /(^|[^a-z])(amc|annual maintenance|maintenance contract|fms|facility management|resident engineer)([^a-z]|$)/i.test(t || "");
// the commercial terms box (print + online page use the same rows)
function quoteTermRows(q) {
  const rows = [["Quotation date", niceDay(q.quote_date || isoDay(new Date(q.created_at || Date.now())))],
    ["Valid till", niceDay(addDaysIso(q.quote_date || isoDay(new Date(q.created_at || Date.now())), +q.validity_days || 7))],
    ["Payment terms", q.payment_terms], ["Delivery", q.delivery], ["Your reference", q.ref]];
  if (q.amc?.start) rows.push(["AMC period", `${niceDay(q.amc.start)} – ${niceDay(amcEnd(q.amc))} (${+q.amc.months || 12} month${+q.amc.months === 1 ? "" : "s"})`],
    ["Coverage", q.amc.coverage], ["Preventive visits", q.amc.pm], ["Standby", q.amc.standby],
    ["Billing", (q.amc.billing || "") + (/monthly|quarterly/i.test(q.amc.billing || "") && q.amc.bill_day ? `, bill on day ${q.amc.bill_day}` : "")]);
  return rows.filter(([, v]) => v);
}
const W1 = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"], W2 = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const w2 = (n) => n < 20 ? W1[n] : W2[Math.floor(n / 10)] + (n % 10 ? " " + W1[n % 10] : "");
const w3 = (n) => (n >= 100 ? W1[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " : "") : "") + (n % 100 ? w2(n % 100) : "");
function wInt(n) { if (!n) return "Zero"; const p = [], cr = Math.floor(n / 1e7); n %= 1e7; const la = Math.floor(n / 1e5); n %= 1e5; const th = Math.floor(n / 1e3); n %= 1e3; if (cr) p.push(wInt(cr) + " Crore"); if (la) p.push(w2(la) + " Lakh"); if (th) p.push(w2(th) + " Thousand"); if (n) p.push(w3(n)); return p.join(" "); }
const rupeesWords = (v) => { v = r2(v); const r = Math.floor(v), ps = Math.round((v - r) * 100); return wInt(r) + " Rupees" + (ps ? " and " + w2(ps) + " Paise" : "") + " Only"; };

// product filter words: a picked suggestion ("Autodesk Civil 3D") searches its product name ("Civil 3D") — quotation
// lines rarely carry the brand; typed text: every word, any order ("lt autocad" finds "AutoCAD LT 2026")
const PROD_LABELS = new Map();
const prodWords = (v) => {
  const t = String(v || "").trim().toLowerCase(), base = PROD_LABELS.get(t) || t;
  return [...new Set(base.toLowerCase().split(/[^\p{L}\p{N}.+-]+/u).filter((w) => w.length > 1 || /\d/.test(w)))];
};
// Quotations page: search (number / customer), status, CRM vs ERP history, one customer, 100 at a time
const QF = { q: "", st: "", src: "", by: "", lead: null, leadName: "", n: 100, p: "", v: "" };   // p = product filter · by = who made it (makerKey) · v = "" (quotations) | "ren" (⚡ renewal drafts)
const QD = dateState("quotes");
let qSeq = 0;
HOOK.quotesFor = (id, name) => {
  Object.assign(QF, { lead: id, leadName: name || "", q: "", st: "", src: "", by: "", n: 100, v: "" });
  closeDrawer();
  if (S.route === "quotes") VIEWS.quotes($("#page")); else location.hash = "#/quotes";
};
const erpBy = (q) => (String(q.note_internal || "").match(/Banayi: ([^·]+)/) || [])[1]?.trim() || "";
const crmMade = (q) => /^⚡ Made by the CRM/.test(q.note_internal || "");
// v389 · "who made it" filter. One entry per person: their CRM quotations (owner_id) and their old ERP ones (erp_by, the
// name written in it) together. Names and counts come from quote_makers() — only what this user may see.
const makerKey = (n) => String(n || "").trim().replace(/\s+/g, " ").toLowerCase();
const properName = (k) => k.replace(/(^|[\s.'-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const makerIds = (k) => S.team.filter((u) => makerKey(u.full_name) === k).map((u) => u.id);
const makerName = (k) => S.team.find((u) => makerKey(u.full_name) === k)?.full_name || properName(k);
let MAKERS = null;            // { at, list: [{ k, n }] }
function byMaker(q, k) {
  const ids = makerIds(k), name = `"${k.replace(/["\\]/g, "")}"`;
  return ids.length ? q.or(`owner_id.in.(${ids.join(",")}),and(owner_id.is.null,erp_by.eq.${name})`) : q.is("owner_id", null).eq("erp_by", k);
}
function makerOptions() {
  const now = new Set(S.team.filter((u) => u.active).map((u) => makerKey(u.full_name))), list = [...(MAKERS?.list || [])];
  if (QF.by && !list.some((x) => x.k === QF.by)) list.push({ k: QF.by });
  const o = (x) => `<option value="${h(x.k)}" ${x.k === QF.by ? "selected" : ""}>${h(makerName(x.k))}${x.n ? ` (${num(x.n)})` : ""}</option>`;
  const az = (a, b) => makerName(a.k).localeCompare(makerName(b.k)), team = list.filter((x) => now.has(x.k)).sort(az), old = list.filter((x) => !now.has(x.k)).sort(az);
  const grp = (t, l) => l.length ? `<optgroup label="${h(t)}">${l.map(o).join("")}</optgroup>` : "";
  return `<option value="">👤 ${L("Kisne banayi: sab", "Made by: everyone")}</option>${grp(L("Abhi ki team", "Team now"), team)}${grp(L("Purane log (ERP)", "Earlier staff (ERP)"), old)}`;
}
function wireMakers(el) {
  const s = $("#qby", el);
  const show = () => { if (!s.isConnected) return; s.innerHTML = makerOptions(); s.hidden = !QF.by && (MAKERS?.list.length || 0) < 2; };
  if (MAKERS) show();
  if (MAKERS && Date.now() - MAKERS.at < 600e3 && !((window.__crmWriteAt || 0) > MAKERS.at)) return;
  let asked = false;
  const ask = async () => {
    if (asked || !s.isConnected) return; asked = true;
    const { data } = await sb.rpc("quote_makers", {}, { get: true }).then((r) => r, () => ({}));
    if (!data) return;                    // no answer: the page works without this filter
    const m = new Map();
    for (const r of data) { const k = r.owner_id ? makerKey(S.teamById.get(r.owner_id)?.full_name) : r.erp_by; if (k) m.set(k, (m.get(k) || 0) + (+r.n || 0)); }
    MAKERS = { at: Date.now(), list: [...m].map(([k, n]) => ({ k, n })) };
    if (document.activeElement !== s) show(); else s.addEventListener("blur", show, { once: true });      // never change a list that is open
  };
  setTimeout(ask, 400);                   // the quotations first
}
VIEWS.quotes = async (el, soft) => {
  badgeAt = 0;
  if (!soft || !$("#qtb", el)) {
    const ST = [["", L("Sab", "All")], ["draft", "Draft"], ["sent", "Sent"], ["won", "Won"], ["lost", "Lost"]];
    el.innerHTML = `<div class="qhead"><div class="qtabs" id="qtabs" role="tablist">
      <button class="qtab ${QF.v ? "" : "on"}" data-qv="" role="tab" aria-selected="${!QF.v}">📄 ${L("Quotations", "Quotations")}</button>
      <button class="qtab qtab-pf ${QF.v === "pf" ? "on" : ""}" data-qv="pf" role="tab" aria-selected="${QF.v === "pf"}">🧾 ${L("Proforma", "Proforma")} <span class="qtab-n" id="qpn"></span></button>
      <button class="qtab ${QF.v === "ren" ? "on" : ""}" data-qv="ren" role="tab" aria-selected="${QF.v === "ren"}">⚡ ${L("Renewal drafts", "Renewal drafts")} <span class="qtab-n" id="qrn"></span></button></div>
      <div class="qacts"><div class="qx-w" id="qxw" ${QF.v === "ren" ? "hidden" : ""}><button class="btn tint-xl" id="qxl" aria-haspopup="true" aria-expanded="false" title="${h(L("Excel download karo", "Download as Excel"))}">${ic("download")} Excel</button><div class="qx-pop" id="qxp" hidden></div></div>
      ${HOOK.canSee?.("pcbuild") ? `<a class="btn tint-pc" href="#/pcbuild" title="${h(L("Assembled PC ki quotation 1 minute mein", "An assembled-PC quotation in 1 minute"))}">${ic("cpu")} PC Builder</a>` : ""}
      <button class="btn primary" data-act="newQuote">${ic("plus")} Quotation</button></div></div>
    <div class="toolbar ${QF.v ? "qv-" + QF.v : ""}" id="qtb">
      <input class="input grow" id="qq" type="search" maxlength="80" autocomplete="off" value="${h(QF.q)}" aria-label="${h(L("Quotation dhoondo", "Search quotations"))}"
        placeholder="${h(L("No., customer, contact, email ya item — kisi bhi order mein", "No., customer, contact, email or item — any order"))}">
      <div class="qprod-w"><span class="qprod-ic" aria-hidden="true">🏷</span><input class="input ${QF.p ? "on" : ""}" id="qprod" type="search" maxlength="60" autocomplete="off" list="qprodL" value="${h(QF.p)}"
        aria-label="${h(L("Product se dhoondo", "Filter by product"))}" placeholder="${h(L("Product — jaise autocad, laptop, m365", "Product — e.g. autocad, laptop, m365"))}"><datalist id="qprodL"></datalist></div>
      <span id="qdb" ${QF.v === "ren" ? "hidden" : ""}>${dateBarHtml("quotes", QD)}</span>
      <div class="qf-g"><div class="chips boxes one" id="qst" role="group" aria-label="Status">${ST.map(([k, t]) => `<button class="chip ${QF.st === k ? "on" : ""}" data-st="${k}" aria-pressed="${QF.st === k}">${h(t)}</button>`).join("")}</div>
      <select class="input ${QF.by ? "on" : ""}" id="qby" aria-label="${h(L("Kisne banayi", "Made by"))}" ${isMgr() || QF.by ? "" : "hidden"}>${makerOptions()}</select>
      <select class="input" id="qsrc" style="width:auto" aria-label="${h(L("Kahan se", "Source"))}">
        <option value="">CRM + ERP</option><option value="crm" ${QF.src === "crm" ? "selected" : ""}>${L("Sirf CRM", "CRM only")}</option><option value="erp" ${QF.src === "erp" ? "selected" : ""}>${L("Sirf ERP (purani)", "ERP only (old)")}</option></select>
      <button class="btn ghost" id="qclr" hidden>✕ ${L("Filters hatao", "Clear filters")}</button></div>
</div>
    <div id="qren"></div>
    <div id="qlead"></div>
    <div class="card"><div class="tbl-wrap" id="qbody"><div class="empty">Loading…</div></div><div id="qfoot"></div></div><div id="qsel"></div>`;
    let t;
    $("#qq", el).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { QF.q = e.target.value.trim(); QF.n = 100; loadQuotes(el); }, 280); };
    let tp;
    $("#qprod", el).oninput = (e) => { clearTimeout(tp); tp = setTimeout(() => { QF.p = e.target.value.trim(); QF.n = 100; e.target.classList.toggle("on", !!QF.p); loadQuotes(el); }, 320); };
    // suggestions: the product list (brand + name), loaded once — after the quotations, or at once when the box is used
    const pl = new Promise((go) => { setTimeout(go, 1500); $("#qprod", el).addEventListener("focus", go, { once: true }); });
    pl.then(() => el.isConnected ? loadProducts() : null).then((ps) => { const dl = $("#qprodL", el); if (!dl) return;
      const act = (ps || []).filter((x) => x.active !== false && x.name);
      act.forEach((x) => PROD_LABELS.set([x.brand, x.name].filter(Boolean).join(" ").trim().toLowerCase(), x.name));
      const names = [...new Set(act.map((x) => [x.brand, x.name].filter(Boolean).join(" ").trim()).filter(Boolean))].sort();
      dl.innerHTML = names.slice(0, 400).map((n) => `<option value="${h(n)}">`).join(""); }).catch(() => {});
    $$("#qst .chip", el).forEach((b) => b.onclick = () => {
      QF.st = b.dataset.st; QF.n = 100;
      $$("#qst .chip", el).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
      loadQuotes(el);
    });
    $("#qby", el).onchange = (e) => { QF.by = e.target.value; QF.n = 100; e.target.classList.toggle("on", !!QF.by); loadQuotes(el); };
    wireMakers(el);
    $("#qsrc", el).onchange = (e) => { QF.src = e.target.value; QF.n = 100; loadQuotes(el); };
    // v276 · one click back to everything (the date range is remembered between visits, so this matters)
    $("#qclr", el).onclick = () => {
      Object.assign(QF, { q: "", p: "", st: "", src: "", by: "", lead: null, leadName: "", n: 100 });
      Object.assign(QD, { p: "all", from: "", to: "" }); try { localStorage.setItem("crm_dr_quotes", JSON.stringify(QD)); } catch { /* ignore */ }
      VIEWS.quotes(el);
    };
    $$("#qtabs .qtab", el).forEach((b) => b.onclick = () => {
      if (QF.v === b.dataset.qv) return;
      QF.v = b.dataset.qv; QF.n = 100;
      $$("#qtabs .qtab", el).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });
      $("#qxw", el).hidden = QF.v === "ren"; QF.cnt = null; $("#qxp", el).hidden = true;
      $("#qtb", el).classList.toggle("qv-ren", QF.v === "ren"); $("#qtb", el).classList.toggle("qv-pf", QF.v === "pf"); $("#qdb", el).hidden = QF.v === "ren";
      $("#qbody", el).innerHTML = `<div class="empty">Loading…</div>`; $("#qfoot", el).innerHTML = "";
      loadQuotes(el);
    });
    wireDateBar(el, "quotes", QD, () => { QF.n = 100; loadQuotes(el); });
    wireExcel(el);
  }
  await loadQuotes(el);
};
const QCOLS = ["search_text"];   // migration 184: number + customer + contact + email + phone + GSTIN + ref + items, trigram-indexed
// "✕ Filters hatao" shows while anything narrows the list
const qFiltered = () => !!(QF.q || QF.p || QF.st || QF.src || QF.by || QF.lead || dateActive(QD));
const markClr = (el) => { const b = $("#qclr", el); if (b) b.hidden = !qFiltered(); };
// the list's filters on a quotations query; all = false → no filters (everything this user may see — RLS decides)
function quoteFilter(q, all = false, ids = null) {
  q = q.eq("ren_draft", false);         // CRM's renewal drafts live in their own tab
  if (all) return q;
  q = onlyIds(q, ids);                  // the search index already found these; the filters below stay as they are
  for (const w of prodWords(QF.p)) q = q.ilike("items_text", `%${w}%`);            // every word, in any order
  if (QF.st) q = q.eq("status", QF.st);
  q = applyDates(q, "quote_date", QD);
  if (QF.src === "erp") q = q.not("import_batch", "is", null); else if (QF.src === "crm") q = q.is("import_batch", null);
  if (QF.by) q = byMaker(q, QF.by);
  if (QF.lead) q = q.eq("lead_id", QF.lead);
  // v276 smart search: every word, any order — number, customer, contact, email, items, ref ("smart plan m365")
  return srchOr(q, QF.q, QCOLS);
}
// the Proforma tab's filters (date, search, customer)
function pfFilter(q, all = false) {
  if (all) return q;
  if (QF.lead) q = q.eq("lead_id", QF.lead);
  q = applyDates(q, "created_at", QD, true);
  return srchOr(q, QF.q, ["pi_no", "to_party->>name", "to_party->>contact", "to_party->>email"]);
}
// what the filters say, in words (for the Excel file's subtitle and the menu)
function filterWords() {
  const w = [], pf = QF.v === "pf";
  if (QF.st && !pf) w.push("Status: " + ({ draft: "Draft", sent: "Sent", won: "Won", lost: "Lost" }[QF.st] || QF.st));
  if (dateActive(QD)) w.push(dateRange(QD).label);
  if (QF.p && !pf) w.push(L("Product", "Product") + ": " + QF.p);
  if (QF.q) w.push(L("Search", "Search") + ": " + QF.q);
  if (QF.by && !pf) w.push(L("Kisne banayi", "Made by") + ": " + makerName(QF.by));
  if (QF.src && !pf) w.push(QF.src === "erp" ? L("Sirf ERP", "ERP only") : L("Sirf CRM", "CRM only"));
  if (QF.lead) w.push(L("Customer", "Customer") + ": " + (QF.leadName || "#" + QF.lead));
  return w;
}
// ⬇ Excel: one click → the list as it is filtered now, or every quotation (admin sees every employee's; others see what RLS lets them)
function wireExcel(el) {
  const b = $("#qxl", el), pop = $("#qxp", el);
  const close = () => { pop.hidden = true; b.setAttribute("aria-expanded", "false"); document.removeEventListener("click", outside, true); };
  const outside = (e) => { if (!e.target.closest?.("#qxw")) close(); };
  b.onclick = async () => {
    if (!pop.hidden) return close();
    const fw = filterWords(), n = QF.cnt ?? 0, pf = QF.v === "pf", what = pf ? "proformas" : "quotations";
    pop.innerHTML = `<button class="qx-opt" data-qx="f" ${fw.length && n ? "" : "disabled"}><b>🔎 ${L("Jo filter laga hai", "Current filter")}</b>
        <span>${fw.length ? `${h(fw.join(" · "))} — <b>${num(n)}</b> ${what}` : L("Abhi koi filter nahi laga", "No filter on right now")}</span></button>
      <button class="qx-opt" data-qx="a"><b>📋 ${pf ? L("Sab proformas — bina filter", "All proformas — no filter") : L("Sab quotations — bina filter", "All quotations — no filter")}</b>
        <span>${isAdmin() ? L("Saare employees ki", "Every employee's") : L("Jo aapko dikhti hain", "All you can see")} — <b id="qxn">…</b></span></button>
      <div class="qx-note">${pf ? L("2 sheets: Proformas + har approved item ki line · ₹ bina GST, GST, total", "2 sheets: Proformas + every approved item line · ₹ before GST, GST, total")
        : L("2 sheets: Quotations + har item ki line · ₹ bina GST, GST, total", "2 sheets: Quotations + every item line · ₹ before GST, GST, total")}</div>`;
    pop.hidden = false; b.setAttribute("aria-expanded", "true");
    setTimeout(() => document.addEventListener("click", outside, true));
    (pf ? sb.from("proformas").select("id", { count: "exact", head: true }) : quoteFilter(sb.from("quotations").select("id", { count: "exact", head: true }), true))
      .then(({ count }) => { const x = $("#qxn", pop); if (x) x.textContent = count == null ? "—" : num(count); }, () => {});
    $$("[data-qx]", pop).forEach((o) => o.onclick = () => { const all = o.dataset.qx === "a"; close(); busy(b, () => exportQuotes(b, all, fw, pf)); });
  };
}
async function exportQuotes(b, all, fw, pf = false) {
  const COLS = pf ? "id, pi_no, created_at, sent_at, to_party, status, subtotal, tax_total, grand_total, owner_id, items"
    : "id, quote_no, quote_date, created_at, sent_at, to_party, status, subtotal, tax_total, grand_total, owner_id, view_count, customer_response, import_batch, note_internal, items, items_text, items_n";
  const T = pf ? "proformas" : "quotations", flt = pf ? pfFilter : quoteFilter;
  const pw = pf || all ? [] : prodWords(QF.p), ids = !pf && !all && (QF.q || pw.length) ? await quoteHits(QF.q, pw) : null;
  // count first, then 1,000-row pages, 3 at a time (≈18k quotations ≈ 6 rounds)
  const { count, error: ce } = await flt(sb.from(T).select("id", { count: "exact", head: true }), all, ids);
  if (ce) throw ce;
  const PAGE = 1000, pages = Math.ceil((count || 0) / PAGE), got = new Array(pages);
  let done = 0, next = 0;
  const one = async () => {
    while (next < pages) {
      const i = next++;
      const base = sb.from(T).select(COLS);
      const { data, error } = await flt((pf ? base : base.order("quote_date", { ascending: false }).order("created_at", { ascending: false })).order("id", { ascending: false }).range(i * PAGE, i * PAGE + PAGE - 1), all, ids);
      if (error) throw error;
      got[i] = data; done += data.length;
      b.textContent = `⏳ ${num(done)} / ${num(count)}`;
    }
  };
  await Promise.all([one(), one(), one()]);
  const seen = new Set(), rows = got.flat().filter((r) => !seen.has(r.id) && seen.add(r.id));   // a quote added mid-download can shift a row across pages
  const Name = pf ? "Proformas" : "Quotations";
  if (!rows.length) return toast(L(`Koi ${T} nahi mili`, `No ${T} found`), true);
  const who = (q) => (q.owner_id ? userName(q.owner_id) : pf ? "" : crmMade(q) ? "CRM (renewal)" : erpBy(q) || "");
  const stamp = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const sub = (all ? (isAdmin() ? `All ${T} · every employee` : `All ${T}`) : "Filter: " + fw.join(" · ")) + ` · downloaded by ${S.me?.full_name || ""} on ${stamp}`;
  const { quotesToExcel } = await import("./qxl.js");
  const blob = await quotesToExcel(rows, who, { title: "Genesis Nova — " + Name, sub, pf });
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const tag = all ? "all" : (fw.join("-").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 50) || "filtered");
  saveBlob(blob, `${Name}-${tag}-${day}.xlsx`);
  toast(L(`⬇ ${num(rows.length)} ${T} Excel mein download ho gayi`, `⬇ ${num(rows.length)} ${T} downloaded to Excel`));
}
// v295 speed: the tab badges load once per page render (not on every filter change / keystroke)
let badgeAt = 0, qCtl = null;
const QCACHE = new Map();     // filters → the last list + total: going back to a filter shows it at once, then refreshes
const qKey = () => JSON.stringify([QF.v, QF.q, QF.p, QF.st, QF.src, QF.by, QF.lead, QF.n, QD.p, QD.from, QD.to]);
let QTABS = null;             // { ren, pf, at }: shown at once, asked again after 3 minutes or after I saved something
function quoteBadges(el) {
  const put = (id, n) => { const b = $(id, el); if (b) { b.textContent = n ? num(n) : ""; b.classList.toggle("on", !!n); } return b; };
  // how many CRM-made renewal drafts are waiting · proformas made but not sent yet
  const show = (d) => { put("#qrn", d.ren); const b = put("#qpn", d.pf); if (b) b.title = L("Bane hain, bheje nahi", "Made, not sent yet"); };
  if (QTABS) show(QTABS);
  if (QTABS && Date.now() - QTABS.at < 180e3 && !((window.__crmWriteAt || 0) > QTABS.at)) return;
  sb.rpc("quote_tabs").then(({ data }) => { if (data) { QTABS = { ...data, at: Date.now() }; show(QTABS); } }, () => {});
}
async function loadQuotes(el) {
  const seq = ++qSeq;
  markClr(el);
  if (!badgeAt) { badgeAt = 1; if (QTABS) quoteBadges(el); else setTimeout(() => quoteBadges(el), 250); }      // the list first
  qCtl?.abort(); qCtl = null;            // a newer search / filter: the older request is dropped
  if (QF.v) $("#qsel", el).innerHTML = "";           // ticks are for the quotation list only
  if (QF.v === "ren") return loadRenDrafts(el, seq);
  $("#qren", el).innerHTML = "";
  if (QF.v === "pf") return loadProformas(el, seq);
  drawSel(el);
  const pw = prodWords(QF.p), key = qKey(), old = QCACHE.get(key), box = $("#qbody", el);
  if (old) drawQuotes(el, old.data, old.count, pw);
  else box?.classList.add("qbusy");
  const ctl = qCtl = typeof AbortController === "function" ? new AbortController() : null;
  const sig = (x) => ctl && typeof x.abortSignal === "function" ? x.abortSignal(ctl.signal) : x;
  const ids = QF.q || pw.length ? await quoteHits(QF.q, pw, ctl?.signal) : null;
  if (seq !== qSeq || !$("#qbody", el)) return;
  // the rows first (≈10 ms in the database), the total after — the exact count of 18k quotations was what made the page slow
  const { data, error } = await sig(quoteFilter(sb.from("quotations").select("id, quote_no, to_party, status, grand_total, quote_date, created_at, owner_id, lead_id, view_count, customer_response, import_batch, note_internal, items")
    .order("quote_date", { ascending: false }).order("created_at", { ascending: false }).order("id", { ascending: false }).range(0, QF.n - 1), false, ids));   // by the date the list shows
  if (seq !== qSeq || !$("#qbody", el)) return;
  $("#qbody", el).classList.remove("qbusy");
  if (error) {
    if (ctl?.signal.aborted) return;
    // never leave the previous search's rows standing under the new words
    if (!old) {
      $("#qbody", el).innerHTML = `<div class="empty"><b>${L("Server abhi busy hai, list nahi khuli", "The server is busy, the list did not load")}</b><button class="btn sm" id="qagain" style="margin-top:10px">↻ ${L("Dobara try karo", "Try again")}</button></div>`;
      $("#qfoot", el).innerHTML = "";
      $("#qagain", el).onclick = () => loadQuotes(el);
    }
    throw error;                          // Watchtower still hears about it
  }
  // fewer rows than asked → that IS the total; else the last known total until the count comes
  const total = data.length < QF.n ? data.length : old?.count ?? null;
  drawQuotes(el, data, total, pw);
  QF.cnt = total ?? data.length;
  const keep = (count, at = Date.now()) => { QCACHE.delete(key); QCACHE.set(key, { data, count, at }); if (QCACHE.size > 40) QCACHE.delete(QCACHE.keys().next().value); };
  const known = old?.count != null && Date.now() - old.at < 180e3 && !((window.__crmWriteAt || 0) > old.at);      // counted less than 3 minutes ago, nothing saved by me since
  keep(total, data.length < QF.n ? Date.now() : known ? old.at : 0);
  // Watchtower #6: the exact count (≈0.4 s+ under RLS for 18k quotations) is not waited for — the page is open once the rows
  // are drawn; "100 / 18,003" fills in the footer when the count arrives
  if (data.length >= QF.n && !known) sig(quoteFilter(sb.from("quotations").select("id", { count: "exact", head: true }), false, ids)).then(({ count }) => {
    if (seq !== qSeq || !$("#qbody", el) || count == null) return;
    QF.cnt = count; drawFoot(el, data.length, count); keep(count);
  }, () => {});
}
function drawQuotes(el, data, count, pw) {
  QF.cnt = count ?? data.length;
  $("#qlead", el).innerHTML = QF.lead ? `<div class="row" style="margin:0 0 10px"><span class="badge info" style="height:28px;padding:0 10px">🏢 ${h(L("Sirf", "Only"))}: ${h(QF.leadName || "#" + QF.lead)}</span><button class="btn sm" id="qlx">✕ ${L("Sab customers", "All customers")}</button></div>` : "";
  if (QF.lead) $("#qlx", el).onclick = () => { QF.lead = null; QF.leadName = ""; QF.n = 100; loadQuotes(el); };
  const filtered = QF.q || QF.st || QF.src || QF.by || QF.lead || pw.length;
  // what is in it: name + the first line of its details ("HP LAPTOP · HP 14-ep0159TU Laptop"), × quantity. Up to three lines; with more, two and the rest behind "+ 3 aur".
  // While a product is being searched, its lines come first (🏷).
  const prods = (qq) => {
    const all = (Array.isArray(qq.items) ? qq.items : []).map((it) => {
      const name = String(it.desc || "").replace(/\s+/g, " ").trim(), low = name.toLowerCase();
      const more = String(it.details || "").split("\n").map((x) => x.replace(/\s+/g, " ").trim()).find(Boolean) || "";
      return { name, more: more.toLowerCase() === low ? "" : more, qty: +it.qty || 1, opt: it.opt, hit: pw.length > 0 && pw.every((w) => low.includes(w)) };
    }).filter((x) => x.name || x.more);
    if (pw.length) all.sort((a, b) => b.hit - a.hit);
    const line = (x) => `<div class="qpl${x.hit ? " on" : ""}" title="${h([x.name, x.more].filter(Boolean).join(" · "))}"><span class="qpl-t">${x.hit ? "🏷 " : ""}<b>${h((x.name || x.more).slice(0, 90))}</b>${x.name && x.more ? ` <span class="mu">${h(x.more.slice(0, 90))}</span>` : ""}</span>${x.qty !== 1 ? `<span class="qpl-q">× ${num(x.qty)}</span>` : ""}${x.opt ? `<span class="qpl-q mu">${L("optional", "optional")}</span>` : ""}</div>`;
    const n = all.length > 3 ? 2 : 3, rest = all.slice(n);
    return all.slice(0, n).map(line).join("") + (rest.length ? `<div class="qpl-more" hidden>${rest.map(line).join("")}</div><button type="button" class="qpl-b" data-act="qItems" aria-expanded="false" data-n="${rest.length}">+ ${rest.length} ${L("aur", "more")}</button>` : "");
  };
  $("#qbody", el).innerHTML = !data.length ? (filtered ? `<div class="empty"><b>${L("Kuch nahi mila", "Nothing found")}</b>${L("Search ya filter badal ke dekho", "Try another search or filter")}</div>`
      : `<div class="empty"><b>Abhi koi quotation nahi</b>Lead ya RFQ se “Quotation banao” dabao.</div>`)
    : `<table class="tbl"><thead><tr><th class="qtick" title="${h(L("Ek customer ki kai quotations tick karo → ek hi mail mein bhejo", "Tick several quotations of one customer → send them in one mail"))}"><span aria-hidden="true">✉️</span><span class="sr">${L("Mail ke liye chuno", "Pick for a mail")}</span></th><th>No.</th><th>Customer</th><th class="ph-hide">Products</th><th class="qst">Status</th><th class="num qtot">Total</th><th>Owner</th><th class="ph-hide">Date</th><th></th></tr></thead><tbody>
  ${data.map((q) => { const pr = prods(q); return `<tr data-act="quote" data-id="${q.id}">${tickCell(q)}<td class="mono">${h(q.quote_no)}${q.import_batch ? ` <span class="badge" title="${h(L("Purane ERP (ant.myerp) se aayi", "Brought in from the old ERP (ant.myerp)"))}">ERP</span>` : ""}</td><td class="co">${h(q.to_party?.name || "")}<div class="sub ph-only">${h(dOnly(q.quote_date || q.created_at))}</div><div class="ph-only qpls">${pr}</div></td><td class="ph-hide qpls">${pr}</td><td class="qst"><span class="badge ${q.status === "won" ? "good" : q.status === "lost" ? "bad" : q.status === "sent" ? "info" : ""}">${h(q.status)}</span>${q.customer_response === "accepted" || q.customer_response === "changes" || q.view_count ? `<div class="qst-x">${q.customer_response === "accepted" ? '<span title="Customer accepted online">✅</span>' : q.customer_response === "changes" ? '<span title="Customer requested changes">✏️</span>' : ""}${q.view_count ? `<span title="${h(L("Customer ne online dekhi", "Viewed online by customer"))}">👁 ${q.view_count}</span>` : ""}</div>` : ""}</td><td class="num qtot">${inr(q.grand_total)}</td><td>${q.owner_id ? h(userName(q.owner_id)) : crmMade(q) ? `<span class="badge" title="${h(L("CRM ne renewal ke liye khud banayi", "Made by the CRM for a renewal"))}">⚡ CRM</span>` : h(erpBy(q) || "—")}</td><td class="sub ph-hide">${h(dOnly(q.quote_date || q.created_at))}</td><td style="width:44px">${mayEdit(q.owner_id) ? `<button class="btn ghost icon sm danger" data-act="delQuote" data-id="${q.id}" data-no="${h(q.quote_no)}" data-co="${h(q.to_party?.name || "")}" title="${L("Delete karo", "Delete")}" aria-label="Delete">${ic("trash")}</button>` : ""}</td></tr>`; }).join("")}</tbody></table>`;
  QROWS = new Map(data.map((q) => [q.id, q])); qEl = el;
  drawSel(el);
  drawFoot(el, data.length, count);
}
// ---- ✉️ several quotations of one customer in one mail: a tick per row, a bar at the bottom ("Mail (3)") ----
// The ticks stay while the filter / search changes, so a quotation found by another search can join.
const QSEL = new Map(), SEL_MAX = 10; let QROWS = new Map(), qEl = null;
const maySend = (q) => mayEdit(q.owner_id) || !!(q.import_batch && !q.owner_id);        // the same rule as Send inside the quotation
const custKey = (q) => (q.lead_id ? "l" + q.lead_id : "n" + String(q.to_party?.name || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim());
const firstSel = () => QSEL.values().next().value || null;
const tickCell = (q) => !maySend(q) ? `<td class="qtick"></td>`
  : `<td class="qtick" data-act="qTick" data-id="${q.id}"><input type="checkbox" ${QSEL.has(q.id) ? "checked" : ""} aria-label="${h(L(`${q.quote_no} mail ke liye chuno`, `Pick ${q.quote_no} for a mail`))}"></td>`;
function drawSel(el) {
  const box = $("#qsel", el); if (!box) return;
  const f = firstSel(), list = [...QSEL.values()], k = f && custKey(f);
  // the other customers' ticks are off while one customer is being picked
  $$("td.qtick[data-id]", el).forEach((td) => {
    const q = QROWS.get(+td.dataset.id), i = $("input", td); if (!q) return;
    const off = !!f && !QSEL.has(q.id) && custKey(q) !== k;
    i.checked = QSEL.has(q.id); i.disabled = off; td.classList.toggle("off", off);
    td.title = off ? L("Ek mail mein ek hi customer ki quotations jaati hain", "One mail carries the quotations of one customer only") : "";
    td.closest("tr").classList.toggle("qon", QSEL.has(q.id));
  });
  if (!f || QF.v) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="bulk qbulk" role="region" aria-label="${h(L("Chuni hui quotations", "Picked quotations"))}"><b>${L(`${list.length} quotation chuni`, `${list.length} quotation${list.length > 1 ? "s" : ""} picked`)}</b>
    <span class="qb-c">${h(f.to_party?.name || "")}</span><span class="qb-n" title="${h(list.map((q) => q.quote_no).join(", "))}">${h(list.map((q) => q.quote_no).join(", "))}</span><b>${h(inr(list.reduce((n, q) => n + (+q.grand_total || 0), 0)))}</b>
    <span class="sp" style="flex:1"></span>
    <button type="button" class="btn sm primary" id="qsMail">✉️ Mail (${list.length})</button><button type="button" class="btn sm" id="qsClr">✕ ${L("Hatao", "Clear")}</button></div>`;
  $("#qsClr", box).onclick = () => { QSEL.clear(); drawSel(el); };
  $("#qsMail", box).onclick = (e) => busy(e.currentTarget, () => mailPicked(el));
}
ACT.qTick = (td) => {          // the whole cell works, not only the small box
  const q = QROWS.get(+td.dataset.id); if (!q || !qEl) return;
  if (td.classList.contains("off")) {
    const f = firstSel(), same = String(f?.to_party?.name || "").trim().toLowerCase() === String(q.to_party?.name || "").trim().toLowerCase();
    return toast(same ? L("Is quotation mein customer record alag hai — pehle quotation kholke wahi customer chuno", "This quotation is on another customer record — open it and pick the same customer first")
      : L(`Ek mail mein ek hi customer: abhi ${f?.to_party?.name || ""} ki chuni hai`, `One mail, one customer: ${f?.to_party?.name || ""} is picked now`), true);
  }
  const on = !QSEL.has(q.id);
  if (on && QSEL.size >= SEL_MAX) return toast(L(`Ek mail mein zyada se zyada ${SEL_MAX} quotations`, `At most ${SEL_MAX} quotations in one mail`), true);
  on ? QSEL.set(q.id, q) : QSEL.delete(q.id);
  drawSel(qEl);
  setTimeout(() => drawSel(qEl));          // the browser puts a cancelled click's tick back: set it once more after the click
};
async function mailPicked(el) {
  const ids = [...QSEL.keys()];
  // as they are saved now: a price changed or a quotation deleted since it was ticked
  const { data, error } = await sb.from("quotations").select("*").in("id", ids); if (error) throw error;
  const by = new Map((data || []).map((q) => [q.id, q])), qs = ids.map((id) => by.get(id)).filter(Boolean);
  ids.filter((id) => !by.has(id)).forEach((id) => QSEL.delete(id));
  if (!qs.length) { drawSel(el); return toast(L("Ye quotation ab nahi hai", "That quotation no longer exists"), true); }
  if (qs.length < ids.length) { drawSel(el); toast(L("Ek quotation delete ho chuki hai — baaki ki mail bana rahe hain", "One quotation was deleted — the mail is made with the others"), true); }
  const zero = qs.filter((q) => !(+q.grand_total > 0));
  if (zero.length) return toast(L(`${zero.map((q) => q.quote_no).join(", ")} ka total ₹0 hai — pehle price bharo`, `${zero.map((q) => q.quote_no).join(", ")} has a total of ₹0 — fill the price first`), true);
  const attach = (q, url) => ({ name: pdfName(q), make: () => quotePdf(q, url) });
  if (qs.length === 1) { await shareQuote(qs[0], "email", { attach: (url) => attach(qs[0], url), onSent: () => { QSEL.clear(); drawSel(el); } }); return; }
  // two PDFs must not carry the same name in one mail
  const names = qs.map(pdfName), nameOf = (i) => (names.indexOf(names[i]) === names.lastIndexOf(names[i]) ? names[i] : names[i].replace(/\.pdf$/, "") + ` - ${String(qs[i].quote_no).replace(/[\\/:*?"<>|]+/g, "-")}.pdf`);
  await shareQuotes(qs, (q, url) => { const name = nameOf(qs.indexOf(q)); return { name, make: async () => ({ ...(await quotePdf(q, url)), name }) }; }, () => { QSEL.clear(); drawSel(el); });
}
// "100 / 18,003 dikh rahi hain" — total null = still counting (the button shows while a full page came back)
function drawFoot(el, shown, total) {
  const more = total == null ? shown >= QF.n : total > shown;
  $("#qfoot", el).innerHTML = shown ? `<div class="row" style="padding:10px 16px;border-top:1px solid var(--line)"><span class="mu">${total == null ? L(`${num(shown)} dikh rahi hain · total gin rahe hain…`, `Showing ${num(shown)} · counting the total…`) : L(`${num(shown)} / ${num(total)} dikh rahi hain`, `Showing ${num(shown)} of ${num(total)}`)}</span><span class="sp" style="flex:1"></span>${more ? `<button class="btn sm" id="qmore">${L("100 aur dikhao", "Show 100 more")}</button>` : ""}</div>` : "";
  const b = $("#qmore", el);
  if (b) b.onclick = () => busy(b, async () => { QF.n += 100; await loadQuotes(el); });
}
// Quotations → ⚡ Renewal drafts: quotations the CRM made itself for renewals due in the next 30 days (still draft)
async function loadRenDrafts(el, seq) {
  let q = sb.from("quotations").select("id, quote_no, to_party, grand_total, owner_id, lead_id, created_at, renewal_id, renewals!quotations_renewal_id_fkey(product, end_date, owner_id)")   // no count: the tab shows every draft (≤500)
    .eq("ren_draft", true).order("created_at", { ascending: false }).range(0, 499);
  if (QF.lead) q = q.eq("lead_id", QF.lead);
  q = srchOr(q, QF.q, QCOLS);
  const { data, error } = await q;
  if (seq !== qSeq || !$("#qbody", el)) return;
  if (error) throw error;
  $("#qlead", el).innerHTML = QF.lead ? `<div class="row" style="margin:0 0 10px"><span class="badge info" style="height:28px;padding:0 10px">🏢 ${h(L("Sirf", "Only"))}: ${h(QF.leadName || "#" + QF.lead)}</span><button class="btn sm" id="qlx">✕ ${L("Sab customers", "All customers")}</button></div>` : "";
  if (QF.lead) $("#qlx", el).onclick = () => { QF.lead = null; QF.leadName = ""; QF.n = 100; loadQuotes(el); };
  const t0 = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00");
  const left = (d) => d ? Math.round((new Date(d + "T00:00:00") - t0) / 864e5) : null;
  const rows = (data || []).map((x) => ({ ...x, rn: x.renewals || {}, dl: left(x.renewals?.end_date) }))
    .sort((a, b) => (a.dl ?? 1e9) - (b.dl ?? 1e9) || a.id - b.id);
  const noPrice = rows.filter((x) => !(+x.grand_total > 0)).length, noOwner = rows.filter((x) => !x.owner_id).length;
  $("#qren", el).innerHTML = `<div class="banner ren-info">⚡ <div><b>${L("Ye drafts CRM ne khud banaye hain", "The CRM made these drafts itself")}</b>
    <span>${L("Jis renewal ki date 30 din ke andar hai, uska draft yahan apne aap aata hai. Price bharo, owner do, phir customer ko bhejo — bhejte hi ye main list mein chala jayega. Renewal ko Renewed / Lost kiya toh bina bheja draft apne aap hat jata hai.",
      "Every renewal due within 30 days gets a draft here automatically. Fill the price, give it an owner, then send it — once sent it moves to the main list. Mark the renewal Renewed / Lost and its unsent draft goes away by itself.")}</span>
    ${rows.length ? `<span class="ren-st">${noPrice ? `<span class="badge warn">₹0 · ${num(noPrice)} ${L("mein price bharna hai", "need a price")}</span>` : ""}${noOwner ? ` <span class="badge warn">👤 ${num(noOwner)} ${L("ka owner nahi", "have no owner")}</span>` : ""}</span>` : ""}</div></div>`;
  const ownerCell = (x) => isMgr() && mayEdit(x.owner_id)
    ? `<select class="input sm ren-own" data-rown="${x.id}" aria-label="Owner"><option value="">⚡ CRM — ${L("owner do", "assign")}</option>${assignable().map((u) => `<option value="${u.id}" ${u.id === x.owner_id ? "selected" : ""}>${h(u.full_name)}</option>`).join("")}</select>`
    : x.owner_id ? h(userName(x.owner_id)) : `<span class="badge">⚡ CRM</span>`;
  const dueBadge = (d) => d == null ? "" : d < 0 ? `<span class="badge bad">${L(`${-d} din pehle khatam`, `ended ${-d}d ago`)}</span>`
    : `<span class="badge ${d <= 7 ? "bad" : d <= 15 ? "warn" : "info"}">${d === 0 ? L("aaj", "today") : L(`${d} din baaki`, `${d}d left`)}</span>`;
  $("#qbody", el).innerHTML = !rows.length
    ? `<div class="empty"><b>${L("Koi renewal draft nahi 🎉", "No renewal drafts 🎉")}</b>${L("Agle 30 din ke saare renewals ki quotation bhej di gayi hai.", "Every renewal due in the next 30 days has been sent.")}</div>`
    : `<table class="tbl ren-tbl"><thead><tr><th>${L("Renewal date", "Renewal date")}</th><th>Customer</th><th>Product</th><th class="num">Total</th><th>Owner</th><th>No.</th><th></th></tr></thead><tbody>
    ${rows.map((x) => `<tr data-act="quote" data-id="${x.id}">
      <td style="white-space:nowrap">${h(dOnly(x.rn.end_date))}<div style="margin-top:3px">${dueBadge(x.dl)}</div></td>
      <td class="co">${h(x.to_party?.name || "")}</td><td class="sub" style="max-width:280px">${h(x.rn.product || "")}</td>
      <td class="num">${+x.grand_total > 0 ? inr(x.grand_total) : `<span class="badge warn" title="${h(L("Kholo aur price bharo", "Open it and fill the price"))}">₹0 · ${L("price bharo", "fill price")}</span>`}</td>
      <td>${ownerCell(x)}</td><td class="mono sub">${h(x.quote_no)}</td>
      <td style="width:44px">${mayEdit(x.owner_id) ? `<button class="btn ghost icon sm danger" data-act="delQuote" data-id="${x.id}" data-no="${h(x.quote_no)}" data-co="${h(x.to_party?.name || "")}" title="${L("Delete karo", "Delete")}" aria-label="Delete">${ic("trash")}</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
  $("#qfoot", el).innerHTML = "";
  $$("[data-rown]", el).forEach((s) => {
    s.onclick = (e) => e.stopPropagation();
    s.onchange = async () => {
      const x = rows.find((r) => r.id === +s.dataset.rown), uid = s.value || null;
      s.disabled = true;
      const { error: e1 } = await sb.from("quotations").update({ owner_id: uid }).eq("id", x.id);
      if (!e1 && x.renewal_id && uid) await sb.from("renewals").update({ owner_id: uid }).eq("id", x.renewal_id).is("owner_id", null);
      s.disabled = false;
      if (e1) { s.value = x.owner_id || ""; return fail(e1); }
      x.owner_id = uid;
      toast(uid ? L(`👤 ${x.quote_no} → ${userName(uid)}`, `👤 ${x.quote_no} → ${userName(uid)}`) : L("Owner hata diya", "Owner removed"));
      loadQuotes(el);
    };
  });
}
// Quotations → 📄 Proforma: the approved-items quotations made from customers' replies (same number as the quotation)
async function loadProformas(el, seq) {
  let q = sb.from("proformas").select("id, pi_no, picked, items, grand_total, status, sent_at, created_at, owner_id, lead_id, quotation_id, email_id, to_party, pi_date, pay_amount, mail_at, amc", { count: "exact" })
    .order("id", { ascending: false }).range(0, QF.n - 1);
  q = pfFilter(q);
  const { data, error, count } = await q;
  if (seq !== qSeq || !$("#qbody", el)) return;
  if (error) throw error;
  $("#qlead", el).innerHTML = QF.lead ? `<div class="row" style="margin:0 0 10px"><span class="badge info" style="height:28px;padding:0 10px">🏢 ${h(L("Sirf", "Only"))}: ${h(QF.leadName || "#" + QF.lead)}</span><button class="btn sm" id="qlx">✕ ${L("Sab customers", "All customers")}</button></div>` : "";
  if (QF.lead) $("#qlx", el).onclick = () => { QF.lead = null; QF.leadName = ""; QF.n = 100; loadQuotes(el); };
  const itemsOf = (p) => (p.items || []).map((it) => `#${it.sr} ${it.desc}`).join(" · ");
  $("#qbody", el).innerHTML = !data.length
    ? `<div class="empty"><b>${L("Abhi koi proforma nahi", "No proformas yet")}</b>${L("Inbox mein customer ka \"approved\" wala reply kholo — wahin \"Proforma bana do\" card aata hai.", "Open a customer's \"approved\" reply in the Inbox — the \"Make the proforma\" card is there.")}</div>`
    : `<table class="tbl"><thead><tr><th>No.</th><th>Customer</th><th>${L("Approved items", "Approved items")}</th><th class="num">${L("Total (GST ke saath)", "Total (incl. GST)")}</th><th>Status</th><th>${L("Kisne", "By")}</th><th>Date</th><th></th></tr></thead><tbody>
    ${data.map((p) => `<tr data-act="quote" data-id="${p.quotation_id || ""}" data-pf="${p.id}" title="${h(L("Proforma kholo", "Open the proforma"))}">
      <td class="mono">${h(p.pi_no)}</td><td class="co">${h(p.to_party?.name || "")}</td>
      <td class="sub" style="max-width:320px">${h(itemsOf(p).slice(0, 160))}</td><td class="num">${h(inr(+p.grand_total))}</td>
      <td>${p.status === "sent" ? `<span class="badge good">🏆 ${L("Bheja · Won", "Sent · Won")}</span>` : p.status === "cancelled" ? `<span class="badge">Cancelled</span>` : `<span class="badge warn">${L("Draft — bheja nahi", "Draft — not sent")}</span>`}</td>
      <td class="sub">${h(userName(p.owner_id))}</td><td class="sub">${h(dOnly(p.sent_at || p.created_at))}</td>
      <td style="white-space:nowrap"><button class="btn sm" data-pfv="${p.id}" title="${h(L("Proforma PDF", "Proforma PDF"))}">👁</button>${mayEdit(p.owner_id) ? ` <button class="btn sm" data-pfm="${p.id}">✉️ ${L("Mail", "Mail")}</button>` : ""}${p.status === "draft" && mayEdit(p.owner_id) ? ` <button class="btn sm" data-pfs="${p.id}" title="${h(L("Customer ko bhej diya (WhatsApp / haath se) — quotation Won karo", "Sent to the customer (WhatsApp / by hand) — mark the quotation Won"))}">✅ ${L("Bhej diya", "Mark sent")}</button>` : ""}${mayEdit(p.owner_id) ? ` <button class="btn ghost icon sm danger" data-pfd="${p.id}" title="${h(L("Proforma delete karo", "Delete proforma"))}" aria-label="Delete">${ic("trash")}</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
  const total = count ?? data.length;
  QF.cnt = total;
  $("#qfoot", el).innerHTML = data.length ? `<div class="row" style="padding:10px 16px;border-top:1px solid var(--line)"><span class="mu">${L(`${num(data.length)} / ${num(total)} dikh rahe hain · bhejte hi quotation apne aap Won`, `Showing ${num(data.length)} of ${num(total)} · sending one marks its quotation Won`)}</span></div>` : "";
  const pf = (id) => data.find((x) => x.id === +id);
  const quoteOf = async (p) => { const { data: qq, error: e } = await sb.from("quotations").select("*").eq("id", p.quotation_id).single(); if (e) throw e; return qq; };
  const pfView = (b, id) => { const tab = pdfTab(); return busy(b, async () => {     // the viewer tab opens at the click
    try { const p = pf(id), a = await HOOK.proformaPdf(p, await quoteOf(p)); tab.show(a.blob, a.name); } catch (err) { tab.close(); throw err; }
  }); };
  // the row opens the editor as a PROFORMA (its PDF button makes the proforma); 👁 = the proforma PDF straight away
  $$("[data-pfv]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); pfView(b, b.dataset.pfv); });
  $$("[data-pfm]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); busy(b, async () => {
    const p = pf(b.dataset.pfm), qq = await quoteOf(p);
    const { data: lead } = p.lead_id ? await sb.from("leads").select("*").eq("id", p.lead_id).single() : { data: null };
    if (lead && !(await ensureWork("lead", lead))) return;
    const { data: mail } = p.email_id ? await sb.from("email_messages").select("*").eq("id", p.email_id).maybeSingle() : { data: null };
    const { proformaMail } = await import("./proforma.js");
    proformaMail({ pi: p, q: qq, lead: lead || undefined, reply: mail && mail.user_id === S.me.id ? mail : null, mailAt: mail?.created_at, openComposer, refresh: () => loadQuotes(el) });
  }); });
  $$("[data-pfd]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); (async () => {
    const p = pf(b.dataset.pfd);
    if (!(await confirmBox(L(`Proforma ${p.pi_no} delete karna hai?${p.status === "sent" ? " Quotation / lead ka Won status waise hi rahega." : ""}`, `Delete proforma ${p.pi_no}?${p.status === "sent" ? " The quotation / lead stay Won." : ""}`), L("Haan, delete karo", "Yes, delete"), { danger: true, icon: "🗑" }))) return;
    const { data: gone, error: e3 } = await sb.from("proformas").delete().eq("id", p.id).select("id");
    if (e3) return fail(e3);
    if (!gone?.length) return toast(L("Delete nahi hua — sirf banane wala ya Manager delete kar sakta hai", "Not deleted — only its maker or a Manager can delete it"), true);
    toast(L(`🗑 Proforma ${p.pi_no} delete ho gaya`, `🗑 Proforma ${p.pi_no} deleted`)); loadQuotes(el);
  })().catch(fail); });
  $$("[data-pfs]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); (async () => {
    const p = pf(b.dataset.pfs);
    if (!(await confirmBox(L(`${p.pi_no} customer ko bhej diya? Quotation aur lead Won ho jayenge.`, `Was ${p.pi_no} sent to the customer? The quotation and the lead become Won.`), L("Haan, Won karo", "Yes, mark Won")))) return;
    busy(b, async () => { const { error: e2 } = await sb.rpc("proforma_sent", { p_id: p.id }); if (e2) throw e2; toast(L(`🏆 Quotation ${p.pi_no} Won`, `🏆 Quotation ${p.pi_no} Won`)); FX.celebrate(b); softRefresh(); loadQuotes(el); });
  })().catch(fail); });
}
ACT.newQuote = () => quoteEditor({ to_party: { state: "Maharashtra" }, items: [] });
// 🗑 delete a quotation — and choose what goes with it: its Proforma(s), OBF(s), Vendor PO(s), Order(s) (migration 149)
ACT.qItems = (t) => {        // "+ 3 aur": the other products of this quotation, in place
  const box = t.previousElementSibling, open = box.hidden;
  box.hidden = !open; t.setAttribute("aria-expanded", String(open));
  t.textContent = open ? L("− kam dikhao", "− show less") : `+ ${t.dataset.n} ${L("aur", "more")}`;
};
ACT.delQuote = async (t) => {
  const id = +t.dataset.id, no = t.dataset.no || "", co = t.dataset.co || "";
  const { data: k, error: e1 } = await sb.rpc("quote_links", { p_id: id });
  if (e1) return fail(/Permission denied/.test(e1.message) ? { message: L("Sirf banane wala ya Manager delete kar sakta hai", "Only its creator or a Manager can delete it") } : e1);
  const KIND = {
    proforma: [L("Proforma", "Proforma"), () => true, ""],
    obf: ["OBF", (x) => k.admin || !["pending", "approved"].includes(x.status), L("Director ke paas / approve ho chuka — sirf Admin", "with the Director / approved — Admin only")],
    vpo: ["Vendor PO", () => k.admin, L("sirf Admin", "Admin only")],
    order: [L("Order", "Order"), () => k.all, L("sirf Manager / Admin", "Manager / Admin only")],
  };
  const has = Object.keys(KIND).filter((x) => (k[x] || []).length);
  const ok = (x) => k[x].every(KIND[x][1]);
  const extra = has.length ? `<div class="qdel">
      <div class="qdel-h">${L("Is quotation se jude hue — kya saath mein delete karna hai?", "Linked to this quotation — delete these too?")}</div>
      ${has.map((x) => `<label class="qdel-r ${ok(x) ? "" : "off"}"><input type="checkbox" data-qk="${x}" ${ok(x) ? "checked" : "disabled"}>
        <span><b>${h(KIND[x][0])}</b> <span class="mu">${k[x].map((r) => h(r.no || "#" + r.id) + (r.status ? " · " + h(r.status) : "") + (r.invoices ? " · " + r.invoices + " invoice" : "")).join(", ")}</span>
        ${ok(x) ? "" : `<br><span class="mu">🔒 ${h(KIND[x][2])}</span>`}</span></label>`).join("")}
      <div class="qdel-f" role="group" aria-label="${h(L("Jaldi chuno", "Quick pick"))}"><button type="button" class="qdel-o bad" data-qall aria-pressed="false">🗑 ${L("Sab saath mein delete", "Delete all of it")}</button><button type="button" class="qdel-o" data-qnone aria-pressed="false">📄 ${L("Sirf quotation", "Quotation only")}</button></div>
      <div class="mu qdel-n">${L("Jo tick nahi kiya woh rahega — bas quotation se link hat jayega.", "Anything left unticked stays — only its link to the quotation goes.")}</div></div>` : "";
  const pick = await confirmBox(L(`Quotation ${no}${co ? " (" + co + ")" : ""} permanently delete karni hai?`, `Delete quotation ${no}${co ? " (" + co + ")" : ""} permanently?`),
    L("Haan, delete karo", "Yes, delete"), { danger: true, icon: "🗑", title: L("Quotation delete", "Delete quotation"), extra, focusNo: !!has.length,
      onMount: (w) => {
        const boxes = () => [...w.querySelectorAll("[data-qk]:not(:disabled)")], ba = w.querySelector("[data-qall]"), bn = w.querySelector("[data-qnone]");
        // the two quick-pick buttons light up to match the ticks (all ticked / none ticked / a mix → neither)
        const sync = () => { const b = boxes(), on = b.filter((c) => c.checked).length;
          ba?.classList.toggle("on", !!b.length && on === b.length); ba?.setAttribute("aria-pressed", String(!!b.length && on === b.length));
          bn?.classList.toggle("on", on === 0); bn?.setAttribute("aria-pressed", String(on === 0)); };
        ba?.addEventListener("click", () => { boxes().forEach((c) => (c.checked = true)); sync(); });
        bn?.addEventListener("click", () => { boxes().forEach((c) => (c.checked = false)); sync(); });
        boxes().forEach((c) => c.addEventListener("change", sync));
        sync();
      },
      collect: (w) => Object.fromEntries([...w.querySelectorAll("[data-qk]")].map((c) => [c.dataset.qk, c.checked])) });
  if (!pick) return;
  const { data: d, error } = await sb.rpc("quote_delete", { p_id: id, p_proforma: !!pick.proforma, p_obf: !!pick.obf, p_vpo: !!pick.vpo, p_order: !!pick.order });
  if (error) return fail(error);
  const also = [["proforma", "Proforma"], ["obf", "OBF"], ["vpo", "Vendor PO"], ["order", "Order"]].filter(([x]) => d?.[x] > 0).map(([x, l]) => `${l} ×${d[x]}`).join(", ");
  closeModal(); toast(L(`🗑 Quotation ${no} delete ho gayi${also ? " + " + also : ""}`, `🗑 Quotation ${no} deleted${also ? " + " + also : ""}`));
  softRefresh();
  if (S.route === "quotes") loadQuotes($("#page")).catch(() => {});
};
ACT.quote = async (t) => {
  const [{ data, error }, , , pfr] = await Promise.all([sb.from("quotations").select("*").eq("id", +t.dataset.id).single(), loadProducts().catch(() => {}), loadQTpl().catch(() => {}),
    t.dataset.pf ? sb.from("proformas").select("*").eq("id", +t.dataset.pf).maybeSingle() : null]);
  if (error) return fail(error); quoteEditor(data, { pf: pfr?.data || null });
};

// ---- quotation Terms & Conditions / Annexure templates (migration 050)
let QTPL = null, QTPL_AT = 0;
async function loadQTpl(force = false) {
  if (QTPL && !force && Date.now() - QTPL_AT < 300000) return QTPL;
  const { data, error } = await sb.from("quote_templates").select("id, kind, name, body, categories, keywords, is_default, sort").eq("active", true).order("sort").order("name");
  if (error) throw error;
  QTPL = data || []; QTPL_AT = Date.now(); return QTPL;
}
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const kwRe = (kws) => (kws || []).length ? new RegExp("(^|[^a-z0-9])(" + kws.map(reEsc).join("|") + ")(?=$|[^a-z0-9])", "i") : null;
// every product picks its own best template (keyword in the item = 2 points, product category = 1);
// the result is all templates the products need, most important first (none → default T&C / no annexure)
function autoTpls(kind, items) {
  const list = (QTPL || []).filter((t) => t.kind === kind);
  const res = list.map((t) => ({ t, re: kwRe(t.keywords), cats: (t.categories || []).map((c) => c.toLowerCase()) }));
  const total = new Map(), order = [];
  for (const it of items || []) {
    const p = findProduct(it.desc), text = [it.desc, p && prodLabel(p)].filter(Boolean).join(" ").toLowerCase(), cat = (p?.category || "").toLowerCase();
    if (!text.trim()) continue;
    let best = null, top = 0;
    for (const x of res) { const sc = (cat && x.cats.includes(cat) ? 1 : 0) + (x.re && x.re.test(text) ? 2 : 0); if (sc > top) { best = x.t; top = sc; } }
    if (!best) continue;
    if (!total.has(best.id)) order.push(best);
    total.set(best.id, (total.get(best.id) || 0) + top);
  }
  order.sort((a, b) => total.get(b.id) - total.get(a.id) || a.sort - b.sort);
  if (!order.length && kind === "terms") { const d = list.find((t) => t.is_default); if (d) order.push(d); }
  return order;
}
// several T&C templates → one list: same clause once; a clause with the same heading but other wording keeps
// the product type in its heading ("Delivery (Hardware Supply): …"); the jurisdiction line stays last
function mergeTerms(tpls, fill) {
  const out = [], tail = [], labels = new Set(), keys = new Set();
  const key = (x) => x.toLowerCase().replace(/\bgovt\b\.?/g, "government").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 34);
  for (const t of tpls) {
    const doc = new DOMParser().parseFromString(fill(t.body), "text/html");
    for (const li of doc.querySelectorAll("li")) {
      const txt = li.textContent.replace(/\s+/g, " ").trim(); if (!txt) continue;
      const b = li.firstElementChild?.tagName === "B" && /^<b>/i.test(li.innerHTML.trim()) ? li.firstElementChild : null;
      if (b) {
        const label = b.textContent.replace(/:\s*$/, "").trim().toLowerCase(), k = label + "|" + key(txt.slice(b.textContent.length));
        if (keys.has(k)) continue;
        keys.add(k);
        if (labels.has(label)) b.textContent = b.textContent.replace(/:\s*$/, "").trim() + ` (${t.name.split(/\s+—\s+/)[0]}):`;
        labels.add(label);
      } else { const k = key(txt); if (keys.has(k)) continue; keys.add(k); }
      (/jurisdiction/i.test(txt) ? tail : out).push(li.innerHTML.trim());
    }
  }
  return "<ol>\n" + out.concat(tail.slice(0, 1)).map((x) => `<li>${x}</li>`).join("\n") + "\n</ol>";
}
const qtOptions = (kind) => `<option value="auto">✨ Auto — ${L("products ke hisaab se", "from the products")}</option><option value="">${kind === "terms" ? L("— Koi T&C nahi —", "— No terms —") : L("— Koi annexure nahi —", "— No annexure —")}</option>` +
  (QTPL || []).filter((t) => t.kind === kind).map((t) => `<option value="${t.id}">${h(t.name)}</option>`).join("");
function qtBox(kind, q) {
  const isT = kind === "terms";
  return `<div class="qtbox" data-qk="${kind}">
    <div class="qth"><label class="f" for="qt_${kind}">${isT ? "Terms &amp; Conditions" : "Annexure"}</label>
      ${isMgr() ? `<button type="button" class="btn ghost icon sm" data-tnew="${kind}" title="${L("Naya template banao", "New template")}" aria-label="${L("Naya template banao", "New template")}">${ic("plus")}</button><button type="button" class="btn ghost icon sm" data-tedit="${kind}" title="${L("Chuna hua template edit karo", "Edit the selected template")}" aria-label="${L("Template edit karo", "Edit template")}">${ic("edit")}</button>` : ""}
      <span class="badge info qtauto" hidden title="${L("Quotation ke products dekh ke apne aap chuna", "Picked automatically from the products in this quotation")}">✨ Auto</span></div>
    <select class="input" id="qt_${kind}" aria-label="${isT ? "Terms & Conditions template" : "Annexure template"}">${qtOptions(kind)}</select>
    <div class="rte-host" id="qe_${kind}"></div></div>`;
}

async function quoteEditor(q0, { pf = null } = {}) {
  await Promise.all([loadProducts().catch(() => {}), loadQTpl().catch(() => {})]);
  const q = structuredClone(q0); q.items = q.items?.length ? q.items : [{ desc: "", hsn: "", qty: 1, price: 0, tax: 18 }]; q.to_party ||= {};
  const tp = q.to_party;
  // a colleague's quotation (Privacy switch OFF): look and print only. An old ERP one nobody holds yet can still be sent (share_quote takes it over)
  const view = !!q.id && !mayEdit(q.owner_id) && !(q.import_batch && !q.owner_id);
  const m = modal({
    title: pf ? `🧾 Proforma ${pf.pi_no || q.quote_no}` : q.id ? `Quotation ${q.quote_no}` : "Nayi quotation", wide: true,
    body: `<div class="grid3 qcust">
      <div class="qcs"><label class="f" for="qcn">Customer * <span class="lbl-hint" id="qlinked">${q.lead_id ? "🔗 " + L("customer record se juda", "linked to the customer record") : L("— naam, phone ya GSTIN likho", "— type a name, phone or GSTIN")}</span></label>
        <input class="input" id="qcn" data-tp="name" value="${h(tp.name || "")}" maxlength="200" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="qcsL"><div class="qcs-list" id="qcsL" role="listbox" hidden></div></div>
      <div><label class="f">Contact person</label><input class="input" data-tp="contact" value="${h(tp.contact || "")}" maxlength="120"></div>
      <div><label class="f">Phone</label><input class="input" data-tp="phone" value="${h(tp.phone || "")}" maxlength="16" inputmode="tel" placeholder="${h(L("10 digit mobile", "10-digit mobile"))}"></div>
      <div><label class="f">Email</label><input class="input" data-tp="email" type="email" inputmode="email" value="${h(tp.email || "")}" maxlength="200" placeholder="name@company.com"></div>
      <div><label class="f">Billing address</label><input class="input" data-tp="address" value="${h(tp.address || "")}" maxlength="300"></div>
      <div><label class="f">State (GST)</label><input class="input" data-tp="state" value="${h(tp.state || "")}" maxlength="60" list="stateDL" autocomplete="off"><datalist id="stateDL">${STATE_NAMES.map((n) => `<option value="${h(n)}">`).join("")}</datalist><datalist id="unitDL">${["Number", "Nos", "Set", "Licence", "User", "Seat", "Month", "Year", "Box", "Metre", "Lot"].map((u) => `<option value="${u}">`).join("")}</datalist><datalist id="warDL">${["1 Year", "2 Years", "3 Years", "5 Years", "6 Months", "As per OEM", "N/A"].map((u) => `<option value="${u}">`).join("")}</datalist></div>
      <div><label class="f">GSTIN</label><input class="input mono" data-tp="gstin" value="${h(tp.gstin || "")}" maxlength="24" autocomplete="off" spellcheck="false" placeholder="27ABCDE1234F1Z5"></div>
      <div class="qsite"><label class="f" for="qsite">Delivery / site address <span class="lbl-hint">— ${L("khali = billing address", "empty = same as billing")}</span></label><input class="input" id="qsite" value="${h(q.site?.address || "")}" maxlength="300"></div></div>
    <div class="qbar sec">
      <div><label class="f" for="qdate">Date</label><input class="input" type="date" id="qdate" value="${h(q.quote_date || isoDay())}"></div>
      <div><label class="f" for="qval">Validity <span class="lbl-hint" id="qvt"></span></label><div class="qval"><input class="input" type="number" id="qval" min="1" max="365" value="${h(q.validity_days || 7)}"><span class="qval-d">${L("din", "days")}</span>${[7, 15, 30].map((d) => `<button type="button" class="chip" data-val="${d}">${d}</button>`).join("")}</div></div>
      <div><label class="f" for="qpay">Payment terms</label><input class="input" id="qpay" list="payDL" value="${h(q.payment_terms || "")}" maxlength="200" autocomplete="off"></div>
      <div><label class="f" for="qdel">Delivery</label><input class="input" id="qdel" list="delDL" value="${h(q.delivery || "")}" maxlength="200" autocomplete="off"></div>
      <div><label class="f" for="qref">Customer ref / PO</label><input class="input" id="qref" value="${h(q.ref || "")}" maxlength="200" placeholder="${h(L("Enquiry / RFQ / PO no.", "Enquiry / RFQ / PO no."))}"></div></div>
    <datalist id="payDL">${PAY_TERMS.map((x) => `<option value="${h(x)}"></option>`).join("")}</datalist><datalist id="delDL">${DELIVERY.map((x) => `<option value="${h(x)}"></option>`).join("")}</datalist>
    <div class="qamc sec" id="qamc" hidden><div class="qamc-h">🛠 AMC details <span class="lbl-hint">— ${L("quotation, OBF aur renewal reminder mein apne aap jaate hain", "go to the quotation, the OBF and the renewal reminder by themselves")}</span></div>
      <div class="qamc-g">
        <div><label class="f" for="amS">Start</label><input class="input" type="date" id="amS"></div>
        <div><label class="f" for="amM">Period <span class="lbl-hint" id="amE"></span></label><select class="input" id="amM">${[1, 3, 6, 12, 24, 36].map((n) => `<option value="${n}">${n} ${n === 1 ? L("mahina", "month") : L("mahine", "months")}</option>`).join("")}</select></div>
        <div><label class="f" for="amC">Coverage</label><select class="input" id="amC">${AMC_COVER.map((x) => `<option>${h(x)}</option>`).join("")}</select></div>
        <div><label class="f" for="amP">Preventive visits</label><select class="input" id="amP">${AMC_PM.map((x) => `<option>${h(x)}</option>`).join("")}</select></div>
        <div><label class="f" for="amSb">Standby</label><select class="input" id="amSb"><option>Not applicable</option><option>Standby unit during repair</option></select></div>
        <div><label class="f" for="amB">Billing</label><select class="input" id="amB">${AMC_BILL.map((x) => `<option>${h(x)}</option>`).join("")}</select></div>
        <div id="amDW"><label class="f" for="amD">Bill on day</label><input class="input" type="number" id="amD" min="1" max="28" value="1"></div></div></div>
    ${quoteTrackHtml(q)}${productDatalist()}
    <div class="sec tbl-wrap"><table class="tbl" id="qi"><thead><tr><th class="qchk"><input type="checkbox" id="qall" title="${h(L("Sab items total mein", "All items in the total"))}" aria-label="${h(L("Sab items total mein", "All items in the total"))}"></th><th>Description</th><th style="width:100px">HSN/SAC</th><th style="width:80px">Qty</th><th style="width:120px">Rate ₹</th><th style="width:96px">GST %</th><th class="num" style="width:110px">Amount</th><th></th></tr></thead><tbody></tbody></table>
      <div class="qadd-row"><button class="btn sm" id="qadd">${ic("plus")} Item</button>${["Transportation", "Courier charges", "Installation"].map((c) => `<button type="button" class="btn sm ghost" data-chg="${c}">＋ ${c}</button>`).join("")}</div>
      <p class="qtickhint mu">✓ ${L("Sirf tick kiye items total mein judte hain. Untick = Optional (total mein nahi).", "Only ticked items make the total. Unticked = Optional (not in the total).")}</p>
      <label class="qso" id="qsoW" hidden><input type="checkbox" id="qso"${q.show_optional === false ? "" : " checked"}> ${L("Optional items quotation pe alag dikhao (total mein nahi judte)", "Show optional items on the quotation (not added to the total)")}</label></div>
    <div class="grid2 sec"><div><label class="f" for="qs">Status</label><select class="input" id="qs">${["draft", "sent", "won", "lost"].map((x) => `<option ${x === (q.status || "draft") ? "selected" : ""}>${x}</option>`).join("")}</select></div>
      <div id="qt" style="padding-top:28px"></div></div>
    <div class="grid2 sec">
      <div><label class="f" for="qnc">Customer note <span class="lbl-hint">— ${L("quotation pe print hoga", "printed on the quotation")}</span></label><textarea class="input" id="qnc" maxlength="3000" rows="3" placeholder="${h(L("Jaise: Delivery 2 din mein · Prices 1 saal ke liye", "e.g. Delivery in 2 days · Prices are for 1 year"))}">${h(q.note_customer || "")}</textarea></div>
      <div><label class="f" for="qni">Internal note <span class="lbl-hint">🔒 ${L("sirf team — kabhi print nahi hota", "team only — never printed")}</span></label><textarea class="input" id="qni" maxlength="3000" rows="3" placeholder="${h(L("Jaise: discount approve hua · vendor price · follow-up", "e.g. discount approved · vendor price · follow-up"))}">${h(q.note_internal || "")}</textarea></div></div>
    <div class="grid2 sec qtc">${qtBox("annexure", q)}${qtBox("terms", q)}</div>
    <div id="qtplEd"></div>`,
    // footer: row 1 = send / share · row 2 = next steps, with Cancel / Save at its right; Delete alone on the far left, away from Save
    foot: `${q.id ? `<div class="qf-row"><button class="btn${pf ? " primary" : ""}" id="qp">${pf ? `${ic("receipt")} ${L("Proforma PDF", "Proforma PDF")}` : `${ic("print")} Print / PDF`}</button>${view ? "" : `<button class="btn" id="qmail">${ic("mail")} Email</button><button class="btn" id="qwa">${ic("wa")} WhatsApp</button><button class="btn" id="qlink" title="${L("Online link copy karo", "Copy online link")}">${ic("link")} Link</button>`}<button class="btn" data-recchat="quote:${q.id}">${ic("chat")} Chat</button></div>` : ""}`
      + `<div class="qf-row">${q.id && mayEdit(q.owner_id) ? `<button class="btn ghost danger qf-del" data-act="delQuote" data-id="${q.id}" data-no="${h(q.quote_no || "")}" data-co="${h(q.to_party?.name || "")}" title="${h(L("Quotation delete karo", "Delete the quotation"))}">${ic("trash")} Delete</button><span class="qf-sep" aria-hidden="true"></span>` : ""}${q.id && !view ? `<button class="btn" id="qcopy" title="${h(L("Isi jaisi nayi quotation", "A new quotation like this one"))}">${ic("copy")} Copy</button>${q.status !== "lost" ? `<button class="btn" id="qpf" title="${h(L("Customer ne kuch / saare items approve kiye → Proforma + mail", "Customer approved some / all items → Proforma + mail"))}">${ic("receipt")} Proforma</button><button class="btn" id="qobf" title="${h(L("Customer ne approve kiya → Order Booking Form", "Customer approved → Order Booking Form"))}">${ic("clipboard")} OBF</button>` : ""}${q.status !== "lost" && isMgr() ? `<button class="btn" id="qord">${ic("box")} ${L("Order banao", "Create order")}</button>` : ""}` : ""}<span class="qf-end"><button class="btn" data-close>${view ? L("Band karo", "Close") : "Cancel"}</button>${view ? "" : `<button class="btn primary" id="qsave">Save</button>`}</span></div>`,
  });
  const hooks = { items: () => {} };
  const redraw = () => { const a = document.activeElement, i = a?.dataset?.i, k = a?.dataset?.k; drawItems(); if (i && k) $(`[data-i="${i}"][data-k="${k}"]`, m)?.focus(); };   // the field being typed in keeps the focus
  // was → now: is it a different product (not just the same name tidied up)? products from the list compare by id, typed names by likeness
  const pairs = (x) => { const t = String(x).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), o = new Set(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o; };
  const otherProduct = (was, now, p) => {
    if (!String(was || "").trim()) return false;
    if (!String(now || "").trim()) return true;
    const wp = findProduct(was); if (wp && p) return wp.id !== p.id;
    const a = pairs(was), b = pairs(now); return 2 * [...a].filter((x) => b.has(x)).length < 0.7 * (a.size + b.size);
  };
  const amtHtml = (it) => inr(r2((+it.qty || 0) * (+it.price || 0))) + (it.opt ? `<div class="opt-tag">Optional</div>` : "");
  const syncTicks = () => {
    const n = q.items.filter((x) => !x.opt).length, all = $("#qall", m);
    all.checked = n === q.items.length; all.indeterminate = n > 0 && n < q.items.length;
    $("#qsoW", m).hidden = n === q.items.length;
  };
  // ---- 🧮 vendor's rate (with or without GST) + margin → our rate without GST. The buying rate never goes on the quotation:
  // it is kept in the private quote_costs (owner + managers; the OBF reads it). it._c = { v: vendor rate, g: GST is in it, m: margin, p: margin in % }
  const CK = "crm_qcalc", calcDef = () => { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch { return {}; } };
  const buyOf = (it) => { const v = +it._c?.v || 0; return r2(it._c?.g ? v / (1 + (+it.tax || 0) / 100) : v); };      // buying rate without GST
  const calcOut = (it) => {
    const buy = buyOf(it), rate = +it.price || 0, mg = r2(rate - buy), n = +it.qty || 0;
    if (!buy) return `<span class="mu">${L("Vendor ka 1 piece ka rate daalo — bina GST wala rate aur margin apne aap nikal aayega", "Type the vendor's rate for 1 piece — the rate without GST and the margin are worked out for you")}</span>`;
    return `<span>${L("Kharid bina GST", "Cost without GST")} <b>${fmtIN(buy)}</b></span><span>＋ ${L("margin", "margin")} <b class="${mg < 0 ? "neg" : ""}">${fmtIN(mg)}</b>${buy ? ` <i>(${(mg / buy * 100).toFixed(1)}%)</i>` : ""}</span><span class="qk-r">= ${L("Aapka rate", "Your rate")} <b>${fmtIN(rate)}</b></span><span>${L("GST ke saath", "With GST")} <b>${fmtIN(r2(rate * (1 + (+it.tax || 0) / 100)))}</b></span>${n > 1 ? `<span>${L(`${n} piece ka margin`, `Margin on ${n}`)} <b>${fmtIN(r2(mg * n))}</b></span>` : ""}`;
  };
  const calcRow = (it, i) => !it._open ? "" : `<tr class="qk-tr"><td colspan="8"><div class="qk" data-qkrow="${i}">
      <label>${L("Vendor ka rate (1 piece)", "Vendor's rate (1 piece)")}<input class="input" type="number" min="0" step="any" inputmode="decimal" data-ck="v" data-ci="${i}" value="${h(it._c.v || "")}" placeholder="66500"></label>
      <div class="qk-sw" role="group" aria-label="GST"><button type="button" data-cg="1" data-ci="${i}" aria-pressed="${!!it._c.g}">${L("GST ke saath", "GST included")}</button><button type="button" data-cg="" data-ci="${i}" aria-pressed="${!it._c.g}">${L("Bina GST", "Without GST")}</button></div>
      <label>${L("Margin (1 piece)", "Margin (1 piece)")}<input class="input" type="number" step="any" inputmode="decimal" data-ck="m" data-ci="${i}" value="${h(it._c.m ?? "")}" placeholder="${it._c.p ? "5" : "1500"}"></label>
      <div class="qk-sw" role="group" aria-label="${L("Margin kis mein", "Margin in")}"><button type="button" data-cp="" data-ci="${i}" aria-pressed="${!it._c.p}">₹</button><button type="button" data-cp="1" data-ci="${i}" aria-pressed="${!!it._c.p}">%</button></div>
      <button type="button" class="btn ghost icon sm qk-x" data-calc="${i}" aria-label="${h(L("Calculator band karo", "Close the calculator"))}">${ic("x")}</button>
      <div class="qk-out" aria-live="polite">${calcOut(it)}</div>
      <div class="qk-n">🔒 ${L("Vendor rate aur margin customer ko kabhi nahi dikhte — quotation pe sirf “Aapka rate” jata hai.", "The customer never sees the vendor rate or the margin — only “Your rate” goes on the quotation.")}</div></div></td></tr>`;
  // rate = cost + margin → straight into the Rate box; the other way round, a rate typed by hand changes the margin
  const calcShow = (it, i) => { const b = $(`[data-qkrow="${i}"] .qk-out`, m); if (b) b.innerHTML = calcOut(it); };
  const calcRate = (it, i) => {
    const buy = buyOf(it);
    if (buy) {
      it.price = r2(buy + (it._c.p ? buy * (+it._c.m || 0) / 100 : +it._c.m || 0));
      const pr = $(`[data-i="${i}"][data-k="price"]`, m); if (pr) { pr.value = it.price; pr.classList.remove("bad"); pr.closest("tr").querySelector(".qamt").innerHTML = amtHtml(it); }
      drawTotals();
    }
    calcShow(it, i);
  };
  const calcMargin = (it, i) => {
    const buy = it._c && buyOf(it); if (!buy) return;
    const d = r2((+it.price || 0) - buy); it._c.m = it._c.p ? r2(d / buy * 100) : d;
    const b = $(`[data-ck="m"][data-ci="${i}"]`, m); if (b) b.value = it._c.m; calcShow(it, i);
  };
  // buying rates known already (PC Builder, or typed here before) → back on their lines
  const costsIn = (lines) => { const left = [...(lines || [])]; let hit = false;
    q.items.forEach((it) => { if (it._c) return; const k = left.findIndex((x) => String(x.desc || "").trim().toLowerCase() === String(it.desc || "").trim().toLowerCase() && +x.cost > 0); if (k < 0) return;
      const x = left.splice(k, 1)[0], c = x.calc || {}; it._vendor = x.vendor || ""; hit = true;
      it._c = +c.v > 0 && Math.abs(r2(c.g ? c.v / (1 + (+it.tax || 0) / 100) : +c.v) - x.cost) < 0.02 ? { v: +c.v, g: !!c.g, p: !!c.p } : { v: +x.cost, g: false, p: false };
      const buy = buyOf(it), d = r2((+it.price || 0) - buy); it._c.m = it._c.p ? r2(d / buy * 100) : d; });
    return hit; };
  let costsWere = false;
  const costsOut = () => q.items.filter((it) => it._c && buyOf(it) > 0 && String(it.desc || "").trim()).slice(0, 200)
    .map((it) => ({ desc: String(it.desc).slice(0, 400), cost: buyOf(it), vendor: it._vendor || "", calc: { v: +it._c.v, g: !!it._c.g, p: !!it._c.p } }));
  // the line between two items: its button puts a new item right there (v396: a row of its own, so it stays under an open GST / margin box)
  const gapRow = (at) => `<tr class="qgap"><td colspan="8"><button type="button" class="qins" data-ins="${at}" title="${h(L("Yahan naya item jodo", "Add an item here"))}" aria-label="${h(L(`Item ${at} aur ${at + 1} ke beech naya item`, `New item between ${at} and ${at + 1}`))}">${ic("plus")}<span>${L("Yahan item jodo", "Add item here")}</span></button></td></tr>`;
  const drawItems = () => {
    $("#qi tbody", m).innerHTML = q.items.map((it, i) => `<tr style="cursor:default"${it.opt ? ' class="opt"' : ""}>
      <td class="qchk"><input type="checkbox" data-inc data-i="${i}"${it.opt ? "" : " checked"} title="${h(L("Total mein shamil", "Included in the total"))}" aria-label="${h(L("Total mein shamil: ", "Included in the total: ") + (it.desc || "item " + (i + 1)))}"><div class="qsr">${i + 1}</div></td>
      <td><input class="input" data-i="${i}" data-k="desc" value="${h(it.desc)}" maxlength="400" list="prodDL" placeholder="${h(L("Product list se chuno ya likho…", "Pick from product list or type…"))}">
        <div class="qmeta"><label title="${h(L("Ginti kis mein hai: Number, Set, User, Month…", "What the quantity counts: Number, Set, User, Month…"))}"><span>Unit</span><input class="input" data-i="${i}" data-k="unit" value="${h(it.unit || "")}" maxlength="20" list="unitDL" placeholder="Number"></label>
          <label class="qlic"${it.lic || needsLic(it.desc) ? "" : " hidden"} title="${h(L("Kitne license / users — software ke liye", "How many licences / users — for software"))}"><span>Lic. Qty</span><input class="input" data-i="${i}" data-k="lic" value="${h(it.lic || "")}" maxlength="20" placeholder="N/A"></label>
          <label title="${h(L("Kitne samay ki warranty", "How long the warranty is"))}"><span>Warranty</span><input class="input" data-i="${i}" data-k="warranty" value="${h(it.warranty || "")}" maxlength="40" list="warDL" placeholder="1 Year"></label></div>
        <div class="qdet"${it.details ? "" : " hidden"}><textarea class="input" data-i="${i}" data-k="details" rows="${Math.max(2, Math.min(6, String(it.details || "").split("\n").length))}" maxlength="1000" placeholder="${h(L("Specs / configuration — product ke neeche chhapega", "Specs / configuration — printed under the product"))}">${h(it.details || "")}</textarea></div>
        <div class="qrow-x"><button type="button" class="linkbtn qdet-add" data-det="${i}"${it.details ? " hidden" : ""}>＋ ${L("details / specs", "details / specs")}</button>${it._hint ? `<span class="qhint">↺ ${h(it._hint)}</span>` : ""}</div></td><td><input class="input" data-i="${i}" data-k="hsn" value="${h(it.hsn)}" maxlength="8" inputmode="numeric"></td>
      <td><input class="input" type="number" min="0" data-i="${i}" data-k="qty" value="${h(it.qty)}"></td><td><input class="input" type="number" min="0" data-i="${i}" data-k="price" value="${h(it.price)}"><button type="button" class="linkbtn qk-b${it._c && +it._c.v ? " on" : ""}" data-calc="${i}" aria-expanded="${!!it._open}" title="${h(L("Vendor ka GST wala rate daalo, margin daalo — rate apne aap nikal aayega", "Type the vendor's rate with GST and your margin — the rate is worked out for you"))}">🧮 ${L("GST / margin", "GST / margin")}</button></td>
      <td><select class="input" data-i="${i}" data-k="tax">${[0, 5, 12, 18, 28].map((t) => `<option ${+it.tax === t ? "selected" : ""}>${t}</option>`).join("")}</select></td>
      <td class="num qamt">${amtHtml(it)}</td><td><button class="btn ghost icon sm" data-rm="${i}" aria-label="Remove">${ic("x")}</button></td></tr>${calcRow(it, i)}${i < q.items.length - 1 ? gapRow(i + 1) : ""}`).join("");
    syncTicks(); drawTotals(); hooks.items();
  };
  const drawTotals = () => {
    const c = qCalc(q);
    $("#qt", m).innerHTML = `<dl class="kv"><dt>Subtotal</dt><dd class="num">${inr(c.sub)}</dd>${c.lines.map(([l, v]) => `<dt>${h(l)}</dt><dd>${inr(v)}</dd>`).join("")}<dt><label class="qro"><input type="checkbox" id="qro"${q.round_off === false ? "" : " checked"}> Round off</label></dt><dd>${c.round ? (c.round > 0 ? "+" : "−") + Math.abs(c.round).toFixed(2) : "0.00"}</dd><dt><b>Grand total</b></dt><dd><b style="font-size:18px">${inr(c.grand)}</b></dd></dl><p class="mu" style="font-size:12px">${h(rupeesWords(c.grand))} · ${c.inter ? "Inter-state (IGST)" : "Intra-state (CGST+SGST)"}</p>${c.optN ? `<p class="opt-sum">➕ ${c.optN} optional item${c.optN > 1 ? "s" : ""} · ${inr(c.optSub)} + GST <span class="mu">${L("— total mein nahi", "— not in the total")}</span></p>` : ""}${marginHtml(q.items.filter((x) => !x.opt))}`;
  };
  // typing rules: phone = digits only, GSTIN = capitals without spaces, HSN = digits; a red field turns normal again
  m.addEventListener("input", (e) => {
    const t = e.target; t.classList.remove("bad"); t.removeAttribute("aria-invalid");
    const fix = (v) => { if (v !== t.value) { const at = t.selectionStart - (t.value.length - v.length); t.value = v; try { t.setSelectionRange(at, at); } catch { /* number inputs */ } } };
    if (t.dataset.tp === "phone") fix(t.value.replace(/[^\d+\- ]/g, ""));
    if (t.dataset.tp === "gstin") fix(t.value.toUpperCase().replace(/[^0-9A-Z]/g, ""));
    if (t.dataset.k === "hsn") fix(t.value.replace(/\D/g, ""));
  }, true);
  // leaving a field: tidy it (phone → 10 digits, state → GST name, GSTIN → fills the state)
  m.addEventListener("change", (e) => {
    const t = e.target, k = t.dataset.tp; if (!k) return;
    if (k === "phone" && phoneOk(t.value)) t.value = tp.phone = cleanPhone(t.value);
    if (k === "email") t.value = tp.email = t.value.trim().toLowerCase();
    if (k === "state") { const c = canonState(t.value); if (c) { t.value = tp.state = c; drawTotals(); } }
    if (k === "gstin" && t.value) {
      const g = gstinInfo(t.value), se = $('[data-tp="state"]', m);
      if (g.state && canonState(tp.state) !== g.state) {
        se.value = tp.state = g.state; se.classList.remove("bad"); drawTotals();
        toast(L(`State GSTIN se: ${g.state} (GST usi hisaab se)`, `State taken from the GSTIN: ${g.state} (GST follows it)`));
      }
    }
  }, true);
  // the product of a line changed: its description / Lic. Qty go with it; picked from the product list → fill HSN, GST and price
  const gone = new WeakMap();   // line → what was removed last (Undo brings back that, also from an older message)
  const descChanged = (box) => {
    const it = q.items[+box.dataset.i], p = findProduct(box.value), td = box.closest("td");
    // product removed / another one put in its place → the old product's description goes with it (defaultValue = the name before this change)
    // … and so does the Lic. Qty, when the new product isn't sold per licence
    const lic = needsLic(box.value);
    if (it._c && otherProduct(box.defaultValue, box.value, p)) { delete it._c; delete it._vendor; if (it._open) { it._open = false; setTimeout(redraw, 0); } else td.closest("tr").querySelector(".qk-b")?.classList.remove("on"); }   // another product: the old one's buying rate is not its rate
    if ((it.details || (it.lic && !lic)) && otherProduct(box.defaultValue, box.value, p)) {
      const old = { details: it.details || "", lic: it.lic || "" }; gone.set(it, old); it.details = ""; if (!lic) it.lic = "";
      const ta = td.querySelector('[data-k="details"]'); ta.value = ""; td.querySelector(".qdet").hidden = true; td.querySelector("[data-det]").hidden = false; td.querySelector('[data-k="lic"]').value = it.lic || "";   // straight away, the cursor stays in the box
      toastAction(old.details ? L("Purane product ka description hata diya", "The old product's description was removed") : L("Purane product ki Lic. Qty hata di", "The old product's Lic. Qty was removed"),
        L("Wapas lao", "Undo"), () => { if (gone.has(it) && q.items.includes(it) && m.isConnected) { Object.assign(it, gone.get(it)); gone.delete(it); drawItems(); } }, 10000);
    }
    td.querySelector(".qlic").hidden = !(it.lic || lic);
    box.defaultValue = box.value;
    if (!box.value.trim()) { it._pid = null; it._hint = ""; td.querySelector(".qhint")?.remove(); }   // the same product picked again fills everything again
    if (p && (it._pid !== p.id)) {
      it._pid = p.id; if (!it.hsn) it.hsn = p.hsn || ""; it.tax = +p.gst_rate; it.unit = p.unit || it.unit || "";
      if (!it.details && p.notes) it.details = p.notes;
      const last = lastPrice(it.desc);                 // what this customer was quoted before wins over the list price
      if (last) { it._hint = `${L("pichhli baar", "last quoted")} ${inr(last.price)} · ${last.no} · ${niceDay(isoDay(new Date(last.at)))}`; if (!+it.price) it.price = last.price; }
      if (!+it.price && p.sell_price != null) it.price = +p.sell_price;
      // no list price → what it was last quoted at (to anyone) in the ERP + CRM quotations
      if (!+it.price && p.quoted_last) { it.price = +p.quoted_last; it._hint ||= quotedHint(p).replace(/^📈 /, ""); }
      setTimeout(redraw, 0);
    }
    else { drawTotals(); hooks.items(); }
  };
  m.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.tp) { tp[t.dataset.tp] = t.value; if (t.dataset.tp === "state") drawTotals(); }
    if (t.dataset.k) { q.items[+t.dataset.i][t.dataset.k] = t.value; if (!["desc", "hsn", "details", "unit", "lic", "warranty"].includes(t.dataset.k)) { const it = q.items[+t.dataset.i]; t.closest("tr").querySelector(".qamt").innerHTML = amtHtml(it); drawTotals(); if (it._c) (t.dataset.k === "price" ? calcMargin : calcShow)(it, +t.dataset.i); } }
    if (t.dataset.ck) { const it = q.items[+t.dataset.ci]; it._c[t.dataset.ck] = t.value; calcRate(it, +t.dataset.ci); $(`.qk-b[data-calc="${t.dataset.ci}"]`, m)?.classList.toggle("on", !!+it._c.v); }
    // name wiped, or an option picked from the list → at once, not only when the box is left
    if (t.dataset.k === "desc" && (!t.value.trim() || e.inputType === "insertReplacementText")) descChanged(t);
  });
  // wiped and the same name typed again: the browser sends no "change" for that
  m.addEventListener("focusout", (e) => { const t = e.target; if (t.dataset?.k === "desc" && t.isConnected && t.value !== t.defaultValue) descChanged(t); });
  m.addEventListener("change", (e) => {
    if (e.target.matches("[data-inc]")) {           // tick / untick one item
      const it = q.items[+e.target.dataset.i], row = e.target.closest("tr");
      if (e.target.checked) delete it.opt; else it.opt = true;
      row.classList.toggle("opt", !!it.opt); row.querySelector(".qamt").innerHTML = amtHtml(it);
      syncTicks(); drawTotals(); hooks.items(); return;
    }
    if (e.target.id === "qro") { q.round_off = e.target.checked; drawTotals(); return; }
    if (e.target.id === "qall") { const on = e.target.checked; q.items.forEach((x) => { if (on) delete x.opt; else x.opt = true; }); drawItems(); return; }
    if (e.target.dataset.k === "tax") { q.items[+e.target.dataset.i].tax = +e.target.value; drawTotals(); const it = q.items[+e.target.dataset.i]; if (it._c && buyOf(it)) (it._c.g ? calcRate : calcShow)(it, +e.target.dataset.i); }
    if (e.target.dataset.k === "desc") descChanged(e.target);
  });
  m.addEventListener("click", (e) => {
    const dt = e.target.closest("[data-det]"); if (dt) { const td = dt.closest("td"); td.querySelector(".qdet").hidden = false; dt.hidden = true; td.querySelector("textarea").focus(); return; }
    const ins = e.target.closest("[data-ins]"); if (ins) { const at = +ins.dataset.ins; q.items.splice(at, 0, { desc: "", hsn: "", qty: 1, price: 0, tax: 18 }); drawItems(); const d = $(`[data-i="${at}"][data-k="desc"]`, m); if (d) { d.closest("tr").classList.add("qnew"); d.focus(); } return; }   // ⊕ between two items (v232)
    const ck = e.target.closest("[data-calc]"); if (ck) {
      const i = +ck.dataset.calc, it = q.items[i], d = calcDef(); it._open = !it._open;
      if (it._open && !it._c) it._c = { v: "", g: d.g !== false, p: !!d.p, m: "" };
      if (!it._open && it._c && !+it._c.v) delete it._c;
      drawItems(); $(it._open ? `[data-ck="v"][data-ci="${i}"]` : `[data-i="${i}"][data-k="price"]`, m)?.focus(); return; }
    const cs = e.target.closest("[data-cg], [data-cp]"); if (cs) {
      const i = +cs.dataset.ci, it = q.items[i], buy = buyOf(it);
      if ("cg" in cs.dataset) it._c.g = !!cs.dataset.cg; else { const p = !!cs.dataset.cp; if (p !== it._c.p && buy && +it._c.m) it._c.m = p ? r2(it._c.m / buy * 100) : r2(buy * it._c.m / 100); it._c.p = p; $(`[data-ck="m"][data-ci="${i}"]`, m).value = it._c.m; }
      try { localStorage.setItem(CK, JSON.stringify({ g: it._c.g, p: it._c.p })); } catch { /* private window */ }
      cs.parentElement.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", b === cs)); if ("cg" in cs.dataset) calcRate(it, i); else calcShow(it, i); return; }
    const cg = e.target.closest("[data-chg]"); if (cg) { q.items.push({ desc: cg.dataset.chg, hsn: "", qty: 1, price: 0, tax: 18 }); drawItems(); $(`[data-i="${q.items.length - 1}"][data-k="price"]`, m)?.focus(); return; }
    const r = e.target.closest("[data-rm]"); if (r) { q.items.splice(+r.dataset.rm, 1); if (!q.items.length) q.items.push({ desc: "", hsn: "", qty: 1, price: 0, tax: 18 }); drawItems(); } });
  $("#qadd", m).onclick = () => { q.items.push({ desc: "", hsn: "", qty: 1, price: 0, tax: 18 }); drawItems(); };
  if (q._costs?.length) costsIn(q._costs);
  drawItems();
  // a saved quotation: its private buying rates (only its owner and managers get them); a revision starts with the ones of the version before
  if (q.id && mayEdit(q.owner_id)) Promise.resolve(sb.from("quote_costs").select("quotation_id, lines").in("quotation_id", [q.id, q.revision_of].filter(Boolean))).then(({ data }) => {
    const own = data?.find((x) => x.quotation_id === q.id); costsWere = !!own;
    if (m.isConnected && costsIn((own || data?.[0])?.lines)) $$(".qk-b", m).forEach((b) => b.classList.toggle("on", !!+q.items[+b.dataset.calc]?._c?.v));
  }, () => {});

  // ---- customer note, internal note, annexure, terms & conditions
  const coName = S.settings.company?.name || CONFIG.COMPANY || "";
  const fill = (body) => String(body || "").replaceAll("{{company}}", h(coName)).replaceAll("{{customer}}", h(tp.name || "the customer"));
  const KINDS = ["annexure", "terms"];
  // "auto" = the text follows the products (saved as the ids of the templates used); it stops when the person picks a
  // template or writes their own text, and comes back by choosing "✨ Auto" in the list
  const tplOf = (id) => (QTPL || []).find((t) => t.id === +id) || null;
  const auto = { terms: q.id ? q.terms_auto != null : !q.terms_html, annexure: q.id ? q.annexure_auto != null : !q.annexure_html };
  const sig = { terms: q.terms_auto || "", annexure: q.annexure_auto || "" };
  const used = {
    terms: (q.terms_auto ? q.terms_auto.split("+").map(tplOf) : [tplOf(q.terms_tpl)]).filter(Boolean),
    annexure: (q.annexure_auto ? q.annexure_auto.split("+").map(tplOf) : [tplOf(q.annexure_tpl)]).filter(Boolean),
  };
  const ed = {}, applied = {}, picked = {};
  const shortName = (t) => t.name.split(/\s+—\s+/)[0];
  const showAuto = (k) => {
    const b = $(`[data-qk="${k}"] .qtauto`, m); if (!b) return;
    b.hidden = !auto[k]; b.textContent = "✨ " + (used[k].length ? used[k].map(shortName).join(" + ") : L("koi product match nahi", "no product match yet"));
  };
  const selVal = (k, v) => {
    const sel = $(`#qt_${k}`, m);
    if (v === "custom" && !sel.querySelector('option[value="custom"]')) sel.insertAdjacentHTML("beforeend", `<option value="custom">✏️ ${L("Apna likha hua text", "Your own text")}</option>`);
    sel.value = v; picked[k] = sel.value;
  };
  for (const k of KINDS) {
    ed[k] = richEditor($(`#qe_${k}`, m), {
      html: k === "terms" ? (q.terms_html || textToHtml(q.notes)) : (q.annexure_html || ""),
      label: k === "terms" ? "Terms & Conditions" : "Annexure",
      placeholder: k === "terms" ? L("Products daalo — T&C apne aap aa jayenge, ya yahan khud likho", "Add products — the terms come by themselves, or type your own here")
        : L("Products daalo — har product type ka annexure apne aap aa jayega", "Add products — each product type's annexure comes by itself"),
      onInput: () => { if (auto[k]) { auto[k] = false; selVal(k, "custom"); showAuto(k); } },
    });
    applied[k] = ed[k].html;
    selVal(k, auto[k] ? "auto" : used[k][0] ? String(used[k][0].id) : ed[k].html ? "custom" : "");
  }
  const offerUndo = (k, prev) => {
    const bar = $(`[data-qk="${k}"] .qth`, m); bar.querySelector(".qtundo")?.remove();
    const b = document.createElement("button"); b.type = "button"; b.className = "btn ghost sm qtundo"; b.textContent = "↩ " + L("Pehle wala text", "Undo");
    b.onclick = () => { Object.assign(used, { [k]: prev.used }); sig[k] = prev.sig; auto[k] = prev.auto; ed[k].html = prev.html; applied[k] = prev.html; selVal(k, prev.id); showAuto(k); b.remove(); };
    bar.append(b); setTimeout(() => b.remove(), 15000);
  };
  const applyAuto = (k, ts) => {
    used[k] = ts; sig[k] = ts.map((t) => t.id).join("+");
    ed[k].html = !ts.length ? "" : k === "terms" ? (ts.length > 1 ? mergeTerms(ts, fill) : fill(ts[0].body)) : ts.map((t) => fill(t.body)).join("<hr>");
    applied[k] = ed[k].html; auto[k] = true; selVal(k, "auto"); showAuto(k);
  };
  const applyTpl = (k, t) => {            // the person picked one template (or none)
    const prev = { html: ed[k].html, id: picked[k], auto: auto[k], used: used[k], sig: sig[k] };
    used[k] = t ? [t] : []; ed[k].html = t ? fill(t.body) : ""; applied[k] = ed[k].html; auto[k] = false;
    selVal(k, t ? String(t.id) : ""); showAuto(k);
    if (prev.html && prev.html !== applied[k]) offerUndo(k, prev);
  };
  hooks.items = () => {
    const main = q.items.some((x) => !x.opt) ? q.items.filter((x) => !x.opt) : q.items;
    for (const k of KINDS) if (auto[k]) { const ts = autoTpls(k, main), s2 = ts.map((t) => t.id).join("+"); if (s2 !== sig[k]) applyAuto(k, ts); }
  };
  hooks.items();
  KINDS.forEach(showAuto);
  for (const k of KINDS) $(`#qt_${k}`, m).addEventListener("change", (e) => {
    const v = e.target.value;
    if (v === "auto") { auto[k] = true; sig[k] = null; hooks.items(); }
    else if (v !== "custom") applyTpl(k, tplOf(v));
  });

  // ---- Admin / Manager: add or edit the shared templates right here
  const tplEd = async (kind, t) => {
    const box = $("#qtplEd", m), isT = kind === "terms";
    const prods = await loadProducts().catch(() => []);
    const cats = [...new Set([...(prods || []).map((p) => p.category), ...(QTPL || []).flatMap((x) => x.categories || [])].filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const on = new Set(t?.categories || []);
    box.innerHTML = `<div class="card qtpl"><div class="card-h"><h3>${t ? "✏️ " + L("Template edit karo", "Edit template") : "➕ " + L("Naya template", "New template")} — ${isT ? "Terms &amp; Conditions" : "Annexure"}</h3><span class="sp"></span><button type="button" class="btn ghost icon sm" data-tpx aria-label="Close">${ic("x")}</button></div><div class="card-b">
      <label class="f" for="tpN">${L("Template ka naam", "Template name")} *</label><input class="input" id="tpN" maxlength="120" value="${h(t?.name || "")}" placeholder="${h(isT ? L("Jaise: Software Licence — Terms", "e.g. Software Licence — Terms") : L("Jaise: AMC — Services covered", "e.g. AMC — Services covered"))}">
      <label class="f">${L("Kin products pe apne aap lage", "Pick it automatically for these products")}</label>
      <div class="chips" id="tpC">${cats.map((c) => `<button type="button" class="chip${on.has(c) ? " on" : ""}" data-cat="${h(c)}" aria-pressed="${on.has(c)}">${h(c)}</button>`).join("") || `<span class="mu">${L("Products mein category daalo", "Add categories to your products")}</span>`}</div>
      <input class="input" id="tpK" style="margin-top:8px" maxlength="1500" value="${h((t?.keywords || []).join(", "))}" placeholder="${h(L("Aur keywords, comma se alag — jaise: autocad, revit, laptop", "More keywords, comma separated — e.g. autocad, revit, laptop"))}" aria-label="Keywords">
      ${isT ? `<label class="qtdef"><input type="checkbox" id="tpD"${t?.is_default ? " checked" : ""}> ${L("Default — jab koi product match na kare", "Default — used when no product matches")}</label>` : ""}
      <label class="f">Text <span class="lbl-hint">— {{company}} = ${L("company ka naam", "company name")}, {{customer}} = ${L("customer ka naam", "customer name")}</span></label>
      <div class="rte-host" id="tpE"></div>
      <div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="tpSave">${L("Template save karo", "Save template")}</button><button type="button" class="btn" data-tpx>Cancel</button>${t ? `<span class="sp" style="flex:1"></span><button type="button" class="btn danger" id="tpDel">${ic("trash")} ${L("Template delete karo", "Delete template")}</button>` : ""}</div>
    </div></div>`;
    const te = richEditor($("#tpE", box), { html: t?.body || "", label: L("Template ka text", "Template text") });
    $("#tpC", box).onclick = (e) => { const c = e.target.closest("[data-cat]"); if (!c) return; c.classList.toggle("on"); c.setAttribute("aria-pressed", String(c.classList.contains("on"))); };
    box.querySelectorAll("[data-tpx]").forEach((b) => b.onclick = () => { box.innerHTML = ""; });
    box.scrollIntoView({ block: "start", behavior: "smooth" }); $("#tpN", box).focus({ preventScroll: true });
    $("#tpSave", box).onclick = (e) => busy(e.target, async () => {
      const row = { kind, name: $("#tpN", box).value.trim(), body: te.html,
        categories: $$("#tpC .chip.on", box).map((c) => c.dataset.cat),
        keywords: $("#tpK", box).value.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 80),
        is_default: isT && !!$("#tpD", box)?.checked };
      if (!row.name) { $("#tpN", box).focus(); return toast(L("Template ka naam daalo", "Give the template a name"), true); }
      if (!row.body) return toast(L("Template ka text khali hai", "The template text is empty"), true);
      if (row.body.length > RICH_MAX) return toast(L("Text bahut lamba hai", "The text is too long"), true);
      if (row.is_default) { const { error } = await sb.from("quote_templates").update({ is_default: false }).eq("kind", kind).eq("is_default", true).neq("id", t?.id || 0); if (error) throw error; }
      const res = t ? await sb.from("quote_templates").update(row).eq("id", t.id).select("id").single() : await sb.from("quote_templates").insert(row).select("id").single();
      if (res.error) { if (res.error.code === "23505") return toast(L("Is naam ka template pehle se hai", "A template with this name already exists"), true); throw res.error; }
      await loadQTpl(true);
      const sel = $(`#qt_${kind}`, m), keep = picked[kind];
      sel.innerHTML = qtOptions(kind); selVal(kind, ["auto", "custom", ""].includes(keep) || tplOf(keep) ? keep : "");
      // a new template is used right away; an edited one refreshes this quotation if its text was not changed here
      if (!t) applyTpl(kind, tplOf(res.data.id));
      else if (auto[kind]) { sig[kind] = null; hooks.items(); }
      else if (+picked[kind] === t.id && ed[kind].html === applied[kind]) applyTpl(kind, tplOf(t.id));
      box.innerHTML = ""; toast(L("✔ Template save ho gaya — sabki quotations ke liye", "✔ Template saved for everyone's quotations"));
    });
    $("#tpDel", box)?.addEventListener("click", (e) => {
      const b = e.currentTarget;
      if (!b.dataset.sure) {
        b.dataset.sure = "1"; b.textContent = L("Pakka? Dobara dabao", "Sure? Click again");
        setTimeout(() => { if (b.isConnected && b.dataset.sure) { delete b.dataset.sure; b.innerHTML = `${ic("trash")} ${L("Template delete karo", "Delete template")}`; } }, 4000);
        return;
      }
      busy(b, async () => {
        const { error } = await sb.from("quote_templates").delete().eq("id", t.id); if (error) throw error;
        await loadQTpl(true);
        const sel = $(`#qt_${kind}`, m), keep = picked[kind];
        sel.innerHTML = qtOptions(kind); selVal(kind, +keep === t.id ? "" : keep);
        used[kind] = used[kind].filter((x) => x.id !== t.id); if (auto[kind]) { sig[kind] = null; hooks.items(); }
        box.innerHTML = ""; toast(L("Template delete ho gaya", "Template deleted"));
      });
    });
  };
  m.addEventListener("click", (e) => {
    const n = e.target.closest("[data-tnew]"), te = e.target.closest("[data-tedit]");
    if (n) tplEd(n.dataset.tnew, null);
    if (te) { const k = te.dataset.tedit, t = tplOf(picked[k]) || used[k][0]; if (!t) return toast(L("Pehle list se template chuno", "Pick a template in the list first"), true); tplEd(k, t); }
  });
  // ---- customer search: type a name / phone / GSTIN → pick → contact, address, GST state, GSTIN fill themselves
  let PAST = [], csT = 0, csRows = [];
  const lastPrice = (desc) => {
    const d = String(desc || "").trim().toLowerCase(); if (!d) return null;
    for (const x of PAST) { const it = (x.items || []).find((i) => String(i.desc || "").trim().toLowerCase() === d && +i.price > 0); if (it) return { price: +it.price, no: x.quote_no, at: x.created_at }; }
    return null;
  };
  const touched = { pay: !!q.payment_terms, del: !!q.delivery, val: !!q.id };
  const loadPast = async () => {
    if (!q.lead_id) { PAST = []; return; }
    const { data } = await sb.from("quotations").select("id, quote_no, created_at, items, payment_terms").eq("lead_id", q.lead_id).neq("id", q.id || 0).order("created_at", { ascending: false }).limit(20);
    PAST = data || [];
    const lp = PAST.find((x) => x.payment_terms);          // this customer's usual payment terms
    if (lp && !touched.pay) { $("#qpay", m).value = lp.payment_terms; touched.pay = true; }
  };
  const csList = $("#qcsL", m), csIn = $("#qcn", m);
  const csClose = () => { csList.hidden = true; csIn.setAttribute("aria-expanded", "false"); };
  const pickLead = (l) => {
    q.lead_id = l.id;
    Object.assign(tp, { name: l.company || tp.name, contact: l.contact_name || "", phone: l.phone || "", email: l.email || "",
      address: l.address || [l.area, l.city].filter(Boolean).join(", "), state: l.state || tp.state || "Maharashtra", gstin: l.gstin || "" });
    for (const k of ["name", "contact", "phone", "email", "address", "state", "gstin"]) { const el = $(`[data-tp="${k}"]`, m); if (el) el.value = tp[k] || ""; }
    $("#qlinked", m).textContent = "🔗 " + L("customer record se juda", "linked to the customer record");
    csClose(); drawTotals(); loadPast().catch(() => {});
  };
  csIn.addEventListener("input", () => {
    clearTimeout(csT); const t = csIn.value.trim();
    if (t.length < 2) return csClose();
    csT = setTimeout(async () => {
      // v234 · smart search: any word order, "&" / "Pvt Ltd" / small typos ignored, best match first
      const { findLeads, unseenNote } = await import("./lsearch.js");
      const { data } = await findLeads(t, 8, true);
      if (csIn.value.trim() !== t) return;
      csRows = data || [];
      const paint = (note = "") => {
        csList.innerHTML = csRows.map((l) => `<button type="button" class="qcs-i" role="option" data-lid="${l.id}"><b>${h(l.company)}</b><span>${h([l.contact_name, l.city || l.area, l.phone, l.gstin].filter(Boolean).join(" · "))}</span></button>`).join("")
          + (!csRows.length ? `<div class="qcs-e">${L("Koi customer nahi mila — naya naam likh do, chalega", "No customer found — just type the new name")}</div>` : "")
          + (note ? `<div class="qcs-n">${h(note)}</div>` : "");
        csList.hidden = false; csIn.setAttribute("aria-expanded", "true");
      };
      paint();
      if (csRows.length < 3) { const note = await unseenNote(t).catch(() => ""); if (note && csIn.value.trim() === t) paint(note); }
    }, 220);
  });
  csList.addEventListener("mousedown", (e) => { const b = e.target.closest("[data-lid]"); if (!b) return; e.preventDefault(); pickLead(csRows.find((x) => x.id === +b.dataset.lid)); });
  csIn.addEventListener("keydown", (e) => { if (e.key === "Escape") csClose(); if (e.key === "Enter" && !csList.hidden && csRows.length) { e.preventDefault(); pickLead(csRows[0]); } });
  csIn.addEventListener("blur", () => setTimeout(csClose, 150));
  if (q.lead_id) loadPast().catch(() => {});

  // ---- validity, payment, delivery: sensible defaults by product type until the person changes them
  const vtShow = () => { $("#qvt", m).textContent = "→ " + niceDay(addDaysIso($("#qdate", m).value, +$("#qval", m).value || 0)); };
  $("#qval", m).addEventListener("input", () => { touched.val = true; vtShow(); });
  $("#qdate", m).addEventListener("input", vtShow);
  $$("[data-val]", m).forEach((b) => b.onclick = () => { $("#qval", m).value = b.dataset.val; touched.val = true; vtShow(); });
  $("#qpay", m).addEventListener("input", () => { touched.pay = true; });
  $("#qdel", m).addEventListener("input", () => { touched.del = true; });
  const DEL_BY = { Software: DELIVERY[1], Hardware: DELIVERY[3], AMC: DELIVERY[5], Networking: DELIVERY[3], Services: DELIVERY[6] };
  const amcOn = () => !!q.amc || used.terms.some((t) => /^AMC/i.test(t.name)) || q.items.some((it) => !it.opt && (isAmcText(it.desc) || /amc|facility/i.test(findProduct(it.desc)?.category || "")));
  const amcFill = () => {
    const a = q.amc || {}, nm = new Date(); nm.setMonth(nm.getMonth() + 1, 1);
    $("#amS", m).value = a.start || isoDay(nm); $("#amM", m).value = String(a.months || 12);
    $("#amC", m).value = a.coverage || AMC_COVER[0]; $("#amP", m).value = a.pm || AMC_PM[0];
    $("#amSb", m).value = a.standby || "Not applicable"; $("#amB", m).value = a.billing || AMC_BILL[0]; $("#amD", m).value = a.bill_day || 1;
  };
  const amcShow = () => {
    $("#amE", m).textContent = "→ " + niceDay(amcEnd({ start: $("#amS", m).value, months: +$("#amM", m).value }));
    $("#amDW", m).hidden = !/monthly|quarterly/i.test($("#amB", m).value);
  };
  amcFill(); amcShow();
  // the period picks the billing that fits it (1 month → monthly bill + monthly visit) until someone picks those by hand
  let amBt = false, amPt = false;
  $("#amB", m).addEventListener("change", () => { amBt = true; }); $("#amP", m).addEventListener("change", () => { amPt = true; });
  $("#amM", m).addEventListener("change", (e) => {
    const n = +e.target.value;
    if (!amBt) $("#amB", m).value = AMC_BILL_BY[n] || AMC_BILL[0];
    if (!amPt) $("#amP", m).value = n === 1 ? "Monthly" : q.amc?.pm || AMC_PM[0];
  });
  $("#qamc", m).addEventListener("input", amcShow); $("#qamc", m).addEventListener("change", amcShow);
  const syncAuto = () => {
    const amc = amcOn(); $("#qamc", m).hidden = !amc;
    const kind = (used.terms[0]?.name || "").split(/[ ,—]/)[0];
    if (!touched.del) $("#qdel", m).value = amc ? DELIVERY[5] : DEL_BY[kind] || DELIVERY[3];
    if (!touched.val) { $("#qval", m).value = amc ? 30 : 7; }
    if (!touched.pay && !$("#qpay", m).value) $("#qpay", m).value = PAY_TERMS[0];
    vtShow();
  };
  const tcItems = hooks.items; hooks.items = () => { tcItems(); syncAuto(); };
  $("#qt_terms", m).addEventListener("change", syncAuto);
  syncAuto();

  const syncAll = () => {
    syncNotes();
    q.quote_date = $("#qdate", m).value || null; q.validity_days = Math.max(1, Math.min(365, Math.round(+$("#qval", m).value) || 7));
    q.payment_terms = $("#qpay", m).value.trim() || null; q.delivery = $("#qdel", m).value.trim() || null; q.ref = $("#qref", m).value.trim() || null;
    const sa = $("#qsite", m).value.trim(); q.site = sa ? { address: sa } : null;
    q.amc = $("#qamc", m).hidden ? null : { start: $("#amS", m).value, months: +$("#amM", m).value, coverage: $("#amC", m).value, pm: $("#amP", m).value,
      standby: $("#amSb", m).value, billing: $("#amB", m).value, ...(!$("#amDW", m).hidden ? { bill_day: Math.max(1, Math.min(28, +$("#amD", m).value || 1)) } : {}) };
  };
  $("#qcopy", m)?.addEventListener("click", () => {
    syncAll();
    const c = structuredClone(q);
    for (const k of ["id", "quote_no", "share_token", "view_count", "first_viewed_at", "last_viewed_at", "customer_response", "customer_note", "customer_response_at", "customer_options", "created_at", "updated_at", "owner_id", "status", "quote_date", "rfq_id", "version", "import_batch"]) delete c[k];
    c.items = c.items.map(({ _pid, _hint, ...it }) => it);
    quoteEditor(c); toast(L("📄 Copy ban gayi — customer / items badlo aur Save karo", "📄 Copy ready — change the customer / items and Save"));
  });
  $("#qpf", m)?.addEventListener("click", (e) => {
    syncAll();
    if (!locked && savedSig != null && saveSig() !== savedSig) return toast(L("Pehle Save dabao — Proforma saved quotation se banta hai", "Press Save first — the Proforma is made from the saved quotation"), true);
    busy(e.target, async () => {
      const { data: lead } = q.lead_id ? await sb.from("leads").select("*").eq("id", q.lead_id).maybeSingle() : { data: null };
      if (lead && !(await ensureWork("lead", lead))) return;
      const { proformaFromQuote } = await import("./proforma.js");
      await proformaFromQuote(structuredClone(q), { lead, openComposer, ensureWork, refresh: () => softRefresh() });
    });
  });
  $("#qobf", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    syncAll();
    if (!locked && savedSig != null && saveSig() !== savedSig) return toast(L("Pehle Save dabao — OBF saved quotation se banta hai", "Press Save first — the OBF is made from the saved quotation"), true);
    const { data: id, error } = await sb.rpc("obf_from_quote", { p_quote: q.id }); if (error) throw error;
    openObf(id);
  }));
  const syncNotes = () => {
    q.note_customer = $("#qnc", m).value.trim() || null; q.note_internal = $("#qni", m).value.trim() || null;
    q.terms_html = ed.terms.html || null; q.annexure_html = ed.annexure.html || null;
    q.show_optional = $("#qso", m).checked;
  };

  // what the customer gets (PDF + online link) is the SAVED quotation → unsaved edits must be saved first
  const saveSig = () => JSON.stringify([q.items, q.to_party, q.terms_html, q.annexure_html, q.note_customer, q.quote_date, q.validity_days, q.payment_terms, q.delivery, q.ref, q.site, q.amc, q.round_off, q.show_optional, !!q.festive_off], (k, v) => (k[0] === "_" ? undefined : v));
  let savedSig = null;
  if (q.id) requestAnimationFrame(() => { try { syncAll(); savedSig = saveSig(); } catch { /* editor closed */ } });
  if (q.id) (window.requestIdleCallback || ((f) => setTimeout(f, 800)))(pdfWarm);      // a saved quotation is open → the PDF code is ready before Print is pressed
  // closing by mistake: a new quotation = anything typed; a saved one = something really changed since it was opened
  if (q.id) m._dirty = () => { if (locked || savedSig == null) return false; syncAll(); return saveSig() !== savedSig; };
  // a quotation that has gone to the customer (sent / won / lost, or a PDF / link was made) is locked:
  // only its status and the internal note change; "Revise" makes a new version (… -R1) to change anything
  let locked = view || !!(q.id && (q.status !== "draft" || q.sent_at));
  const shared = async (ch, loop = null) => {
    if (!locked && ch && q.id && savedSig != null) {
      syncAll();
      if (saveSig() !== savedSig) return toast(L("Pehle Save dabao — customer ko saved quotation hi jaati hai (PDF + online link)", "Press Save first — the customer gets the saved quotation (PDF + online link)"), true);
    }
    const link = await shareQuote(q, ch, ch === "email" ? { attach: (url) => ({ name: pdfName(q), make: () => quotePdf(q, url) }), loop } : undefined);
    if (link && !q.share_token) { q.share_token = link.split("#")[1]; const t = $(".qtrack", m); if (t) t.outerHTML = quoteTrackHtml(q); }
    // WhatsApp / link: it has left now. A mail only once it is confirmed sent ("Send dabaya?" → yes, or the customer opens it)
    if (link && !locked && ch !== "email" && m.isConnected) { locked = true; q.sent_at ||= new Date().toISOString(); lockQuote(); }
  };
  $("#qlink", m)?.addEventListener("click", (e) => busy(e.target, () => shared(null)));
  // download the same PDF the customer gets by email (ticks + totals that change)
  // Print / PDF = the customer's PDF with tick boxes (totals change when items are ticked); it opens in a new tab,
  // where it can be printed or saved — if the browser blocks the tab, it is downloaded instead
  $("#qp", m)?.addEventListener("click", (e) => {
    if (pf) { const tab = pdfTab(); return busy(e.target, async () => {     // opened from the Proforma tab → the proforma's PDF (PROFORMA INVOICE), not the quotation's
      try { const a = await HOOK.proformaPdf(pf, q0); tab.show(a.blob, a.name); } catch (err) { tab.close(); throw err; }
    }); }
    if (view) return HOOK.quotePdfView(q.id, pdfTab());     // no online link is made for a colleague's quotation
    syncAll();
    if (!locked && savedSig != null && saveSig() !== savedSig) return toast(L("Pehle Save dabao — PDF saved quotation ka banta hai", "Press Save first — the PDF is made from the saved quotation"), true);
    const tab = pdfTab();          // the viewer tab opens now (while it is still a click); the PDF goes to it when ready
    busy(e.target, async () => {
      try {
        // only a print / a look: the quotation stays a draft (still editable) — it is "sent" once it really goes
        // (mail / WhatsApp / link), or when the customer opens the link printed on the PDF
        // (my own quotation that has its link already: nothing to ask the server, the PDF is drawn right here)
        const known = officeLayout() && q.share_token && q.owner_id === S.me.id;
        const link = known ? Promise.resolve({ data: q.share_token }) : sb.rpc("share_quote", { p_id: q.id, p_mail: true }).then((r) => r);
        const made = known || (officeLayout() && q.owner_id) ? quotePdf(q, "#" + (q.share_token || "new")) : null;      // drawn while the server answers
        made?.catch(() => {});
        const { data: token, error } = await link;
        if (error) throw error;
        if (!q.share_token) { q.share_token = token; const t = $(".qtrack", m); if (t) t.outerHTML = quoteTrackHtml(q); }
        const a = await (made || quotePdf(q, "#" + token));
        tab.show(a.blob, a.name);
        toast(L("📄 PDF naye tab mein khula — wahan Download / Print hai.", "📄 PDF opened in a new tab — Download / Print are there."), false, 5000);
      } catch (err) { tab.close(); throw err; }
    });
  });
  $("#qmail", m)?.addEventListener("click", (e) => busy(e.target, () => shared("email")));
  // the mail this quotation can go on in ("loop"): a bar on top, for whoever sends with Outlook
  if (!pf && $("#qmail", m) && S.me.mail_provider === "outlook" && outlookReady()) loopBar(q, m, (x) => shared("email", x)).catch(() => {});
  $("#qwa", m)?.addEventListener("click", (e) => busy(e.target, () => shared("whatsapp")));
  $("#qord", m)?.addEventListener("click", () => orderFromQuote(q, () => { if (S.route === "quotes") VIEWS.quotes($("#page")); }));
  function lockQuote() {
    if (m.classList.contains("qlocked")) return;
    m.classList.add("qlocked");
    $(".modal-b", m).insertAdjacentHTML("afterbegin", `<div class="qlockbar" role="note"><span class="qlk-i">🔒</span><div class="qlk-t"><b>${L("Ye quotation customer ko ja chuki hai — isme badlaav nahi ho sakta.", "This quotation has gone to the customer — it can't be changed.")}</b>
      <span>${L("Kuch badalna hai? <b>↻ Revise</b> dabao — nayi version banegi, ye wali record ke liye waisi hi rahegi. Status aur internal note badal sakte ho.", "Need a change? Press <b>↻ Revise</b> — a new version is made and this one stays as it was, for the record. Status and the internal note can still change.")}</span>
      <span class="qlk-rev" id="qrevs"></span></div><button type="button" class="btn sm primary" id="qrev">↻ Revise</button></div>`);
    [".qcust", ".qbar", "#qamc", "#qi", ".qadd-row", ".qtickhint", "#qsoW", ".qtc", "#qnc", "#qt"].forEach((sel) => $$(sel, m).forEach((x) => { x.inert = true; x.classList.add("qlk-ro"); }));
    const qs = $("#qs", m); if (qs.value === "draft") qs.value = "sent";   // a link / mail already went out — it is "sent" now
    [...qs.options].forEach((o) => { if (o.value === "draft") o.disabled = true; });
    $("#qrev", m).onclick = (e) => busy(e.target, async () => {
      if (!(await confirmBox(L(`${q.quote_no} ka naya version banana hai? Purani wali waise hi rahegi.`, `Make a new version of ${q.quote_no}? The old one stays as it is.`), L("Haan, naya version", "Yes, new version")))) return;
      const { data: nid, error } = await sb.rpc("quote_revise", { p_id: q.id }); if (error) throw error;
      const { data: nq, error: e2 } = await sb.from("quotations").select("*").eq("id", nid).single(); if (e2) throw e2;
      closeModal(); toast(L(`↻ ${nq.quote_no} bani — isme badlaav karke customer ko bhejo`, `↻ ${nq.quote_no} created — make your changes and send it`));
      quoteEditor(nq); if (S.route === "quotes") VIEWS.quotes($("#page"));
    });
    // the versions around this one (made from it / it was made from)
    Promise.all([sb.from("quotations").select("id, quote_no, status").eq("revision_of", q.id).order("id"),
      q.revision_of ? sb.from("quotations").select("id, quote_no").eq("id", q.revision_of).maybeSingle() : Promise.resolve({ data: null })])
      .then(([{ data: kids }, { data: mom }]) => {
        const box = $("#qrevs", m); if (!box) return;
        const a = (x) => `<a href="#/quotes/${x.id}" data-qrv="${x.id}">${h(x.quote_no)}</a>`;
        box.innerHTML = [mom ? L(`Ye ${a(mom)} ki nayi version hai.`, `A new version of ${a(mom)}.`) : "", kids?.length ? L(`Nayi version: ${kids.map(a).join(", ")}`, `Newer version: ${kids.map(a).join(", ")}`) : ""].filter(Boolean).join(" · ");
        $$("[data-qrv]", box).forEach((x) => x.onclick = (e) => { e.preventDefault(); closeModal(); ACT.quote({ dataset: { id: x.dataset.qrv } }); });
      }, () => {});
  }
  if (view) {
    m.classList.add("qlocked");
    $(".modal-b", m).insertAdjacentHTML("afterbegin", viewNote(q.owner_id));
    $$(".modal-b > *:not(.qlockbar):not(.qtrack)", m).forEach((x) => { x.inert = true; x.classList.add("qlk-ro"); });
  } else if (locked) lockQuote();
  if (!view) $("#qsave", m).onclick = (e) => busy(e.target, async () => {
    if (locked) {      // only the status and the internal note — the rest is locked (the database refuses it too)
      const res = await sb.from("quotations").update({ status: $("#qs", m).value, note_internal: ($("#qni", m).value || "").trim().slice(0, 3000) || null }).eq("id", q.id).select("*").single();
      if (res.error) throw res.error;
      toast(`Quotation ${res.data.quote_no} saved ✔`); closeModal(); quoteEditor(res.data);
      if (S.route === "quotes") VIEWS.quotes($("#page"));
      return;
    }
    syncAll();
    // fully empty rows (no product, no rate) are just dropped
    const before = q.items.length;
    q.items = q.items.filter((it) => String(it.desc || "").trim() || +it.price || String(it.details || "").trim());
    if (q.items.length !== before) drawItems();
    $$(".bad", m).forEach((x) => { x.classList.remove("bad"); x.removeAttribute("aria-invalid"); });
    const errs = checkQuote(q, tp, { keepDate: q0.id ? q0.quote_date : null }), hard = errs.filter((x) => !x.soft);
    const where = (x) => x.i != null ? $(`[data-i="${x.i}"][data-k="${x.k}"]`, m)
      : ({ name: $("#qcn", m), date: $("#qdate", m), validity: $("#qval", m), items: $("#qadd", m) })[x.k] || $(`[data-tp="${x.k}"]`, m);
    errs.forEach((x) => { const el = where(x); if (el && !x.soft) { el.classList.add("bad"); el.setAttribute("aria-invalid", "true"); el.title = L(x.h, x.en); } });
    if (hard.length) {
      const el = where(hard[0]); el?.focus(); el?.scrollIntoView({ block: "center", behavior: "smooth" });
      return toast(L(hard[0].h, hard[0].en) + (hard.length > 1 ? L(` (+${hard.length - 1} aur — laal box dekho)`, ` (+${hard.length - 1} more — see the red boxes)`) : ""), true);
    }
    // a doubtful but possible value (GSTIN check digit): warn once in place — pressing Save again saves it
    const soft = errs.filter((y) => y.soft), softKey = soft.map((x) => x.k + ":" + (tp[x.k] || "")).join("|");
    if (soft.length && softKey !== m.dataset.softOk) {
      m.dataset.softOk = softKey;
      soft.forEach((x) => { const el = where(x); if (el) { el.classList.add("bad"); el.title = L(x.h, x.en); } });
      where(soft[0])?.focus();
      return toast(L(soft[0].h, soft[0].en) + L(" — sahi hai toh Save dobara dabao", " — if it is right, press Save again"), true);
    }
    if (tp.phone && phoneOk(tp.phone)) tp.phone = cleanPhone(tp.phone);
    if (canonState(tp.state)) tp.state = canonState(tp.state);
    if (tp.gstin) tp.gstin = String(tp.gstin).toUpperCase().replace(/\s+/g, "");
    if ((q.terms_html || "").length > RICH_MAX || (q.annexure_html || "").length > RICH_MAX) return toast(L("T&C / Annexure bahut lamba hai — thoda chhota karo", "Terms / annexure are too long — please shorten them"), true);
    const c = qCalc(q);
    const row = { to_party: tp, items: q.items.map((i) => ({ desc: String(i.desc || "").slice(0, 400), hsn: String(i.hsn || "").slice(0, 12), qty: +i.qty || 0, price: +i.price || 0, tax: +i.tax || 0, ...(i.opt ? { opt: true } : {}), ...(i.details ? { details: String(i.details).slice(0, 1000) } : {}), ...(i.unit ? { unit: String(i.unit).slice(0, 20) } : {}), ...(String(i.lic || "").trim() ? { lic: String(i.lic).trim().slice(0, 20) } : {}), ...(String(i.warranty || "").trim() ? { warranty: String(i.warranty).trim().slice(0, 40) } : {}) })),
      show_optional: q.show_optional, festive_off: !!q.festive_off, notes: null, quote_date: q.quote_date, validity_days: q.validity_days, payment_terms: q.payment_terms, delivery: q.delivery,
      ref: q.ref, site: q.site, amc: q.amc, round_off: q.round_off !== false, round_amt: c.round, note_customer: q.note_customer, note_internal: q.note_internal, terms_html: q.terms_html, annexure_html: q.annexure_html,
      terms_tpl: used.terms[0]?.id || null, annexure_tpl: used.annexure[0]?.id || null,
      terms_auto: auto.terms ? sig.terms || "" : null, annexure_auto: auto.annexure ? sig.annexure || "" : null,
      status: $("#qs", m).value, subtotal: c.sub, tax_total: c.tax, grand_total: c.grand, lead_id: q.lead_id || null, rfq_id: q.rfq_id || null };
    const res = q.id ? await sb.from("quotations").update(row).eq("id", q.id).select("*").single() : await sb.from("quotations").insert(row).select("*").single();
    if (res.error) throw res.error;
    // buying rates (PC Builder / 🧮 calculator) + vendors go to the private quote_costs (the OBF reads them), never on the quotation
    const costs = costsOut();
    if ((costs.length || costsWere) && (!q.id || mayEdit(q.owner_id))) {
      const { error: ce } = await sb.from("quote_costs").upsert({ quotation_id: res.data.id, lines: costs });
      if (ce) toast(L("Quotation save ho gayi, par kharid rate save nahi hue: ", "Quotation saved, but the buying rates were not saved: ") + friendly(ce), true);
    }
    if (q.rfq_id && !q.id) {
      const { error: re } = await sb.from("rfqs").update({ status: "quoted", quoted_value: c.grand }).eq("id", q.rfq_id);
      if (re) toast(L("Quotation ban gayi, par RFQ ka status nahi badla: ", "Quotation saved, but the RFQ status did not change: ") + friendly(re), true);
    }
    if (q.lead_id && !q.id) { await sb.from("activities").insert({ lead_id: q.lead_id, kind: "system", body: `Quotation ${res.data.quote_no} banayi — ${inr(c.grand)}` }); }
    toast(`Quotation ${res.data.quote_no} saved ✔`); closeModal(); quoteEditor(res.data);
    if (S.route === "quotes") VIEWS.quotes($("#page"));
  });
}
// who made the quotation (its owner) — for "Prepared by" on the document; an old-ERP one has only the ERP name
const repCache = new Map();
async function quoteRep(q) {
  if (q.owner_id) {
    if (!repCache.has(q.owner_id)) {
      const { data } = await sb.from("profiles").select("full_name, designation, phone, email").eq("id", q.owner_id).maybeSingle();
      repCache.set(q.owner_id, data ? { name: data.full_name, designation: data.designation, phone: data.phone, email: data.email } : null);
    }
    if (repCache.get(q.owner_id)) return repCache.get(q.owner_id);
  }
  const erp = String(q.note_internal || "").match(/Banayi:\s*([^·]+)/);
  return erp ? { name: erp[1].trim() } : null;
}
// the file name is short: "Acme Architects - AutoCAD LT.pdf" = the company (without Pvt Ltd / LLP) + the first product;
// the quotation number is in the PDF and the mail
const fileBit = (v, n) => {
  let t = String(v || "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  if (t.length > n) t = t.slice(0, n).replace(/\s+\S*$/, "") || t.slice(0, n);
  return t.replace(/[\s,.;&+–—-]+$/, "").trim();
};
const pdfName = (q) => {
  const co = fileBit(String(q.to_party?.name || "").replace(/\b(pvt|private|ltd|limited|llp|opc)\b\.?/gi, " ").replace(/\(\s*\)/g, " "), 32);
  const prodName = (it) => { const t = String(it.desc || "").trim().split("\n")[0], cut = t.indexOf("("); return fileBit(cut > 5 ? t.slice(0, cut) : t, 32); };
  const its = (q.items || []).filter(prodName), first = its.find((it) => !it.opt) || its[0];
  return ([co, first ? prodName(first) : ""].filter(Boolean).join(" - ") || `Quotation ${String(q.quote_no || "draft").replace(/[\\/:*?"<>|]+/g, "-")}`) + ".pdf";
};
/** the quotation as a PDF → { blob, name, pages, bytes }. The office's designs (D / F / A) are drawn right here in the CRM,
 *  with the same code as the customer's page: no second page to load, no extra trips to the server. Only the old ERP layout
 *  is still drawn from the customer's online page (quote.html in a hidden frame, preview mode — no view counted). */
const PDF_COLS = "id, quote_no, quote_date, created_at, validity_days, payment_terms, delivery, ref, amc, site, note_customer, notes, note_internal, terms_html, annexure_html, round_off, show_optional, items, to_party, owner_id";
async function quotePdf(q, link) {
  const tok = String(link || "").split("#")[1];
  if (tok && officeLayout()) {
    // always the SAVED quotation, never the open form (it fills empty fields with the usual terms): what the customer's page shows
    const { data, error } = q.id ? await sb.from("quotations").select(PDF_COLS).eq("id", q.id).single() : {};
    if (error) throw error;
    return quotePdfPrint({ ...q, ...data });
  }
  if (!tok) return quotePdfPrint(q);
  const W = 1040, fr = document.createElement("iframe");
  fr.className = "pdf-stage"; fr.setAttribute("aria-hidden", "true"); fr.tabIndex = -1;
  fr.style.cssText = `width:${W}px;height:1400px;border:0`;
  fr.src = new URL("quote.html#" + tok + "&pdf=1", location.href.split("#")[0]).href;
  document.body.append(fr);
  try {
    await new Promise((ok, no) => {
      const t0 = Date.now();
      const tick = () => {
        let ready = false, err = null;
        try { ready = !!fr.contentWindow?.__pdfReady; err = fr.contentWindow?.__pdfError || null; } catch { /* not loaded yet / blocked */ }
        if (ready) return ok();
        if (err) return no(new Error(err));
        if (Date.now() - t0 > 25000) return no(new Error("quotation page did not load"));
        setTimeout(tick, 150);
      };
      tick();
    });
    const w = fr.contentWindow, root = w.document.getElementById("app"), p = w.__pick;
    if (!p) throw new Error("no items");
    // never cut anything off: a table wider than its card (long words, many columns) → widen the frame until it fits
    let full = W;
    for (let i = 0; i < 4; i++) {
      const card = w.document.querySelector(".card"), cs = card && w.getComputedStyle(card);
      const inner = card ? card.getBoundingClientRect().right - parseFloat(cs.paddingRight || 0) : full;
      const right = Math.max(0, ...[...w.document.querySelectorAll(".card table")].map((t) => t.getBoundingClientRect().right));
      const over = Math.ceil(right - inner);
      if (over <= 0) break;
      full += over + 12; fr.style.width = full + "px";
      await new Promise((r) => setTimeout(r, 60));
    }
    fr.style.height = Math.ceil(root.scrollHeight + 40) + "px";
    await new Promise((r) => setTimeout(r, 80));
    // a plain PDF: the customer cannot tick / untick items (they accept the offer or ask us for a revision)
    const r = await elementToPdf(root, { width: full, title: "Quotation " + (q.quote_no || "") });
    return { blob: r.blob, pages: r.pages, bytes: r.blob.size, name: pdfName(q) };
  } finally { fr.remove(); }
}
// "Follow-up mail" on a quotation nobody answered yet: a short reminder with the same PDF attached; once it is sent, the next follow-up is 2 days later
HOOK.quoteFollowMail = async (id) => {
  const { data: q, error } = await sb.from("quotations").select("*").eq("id", id).single();
  if (error) throw error;
  const day = dOnly(q.sent_at || q.quote_date || q.created_at), en = L("hi", "en") === "en";
  return shareQuote(q, "email", { attach: (url) => ({ name: pdfName(q), make: () => quotePdf(q, url) }), draft: {
    subject: `Follow-up: Quotation ${q.quote_no}`,
    body: en ? `Dear Sir/Madam,\n\nThis is a gentle follow-up on our quotation **${q.quote_no}** dated ${day}${q.grand_total ? ` for **${inr(q.grand_total)}** (including GST)` : ""}. The same quotation is attached again for your ready reference.\n\nMay we know if it meets your requirement? If you need any change in the items, quantity or price, simply reply to this email and we will send a revised quotation.\n\nWe look forward to your confirmation.`
      : `Namaste Sir/Madam,\n\nHamari quotation **${q.quote_no}** (${day}${q.grand_total ? `, **${inr(q.grand_total)}** GST ke saath` : ""}) ke baare mein yaad dilana tha. Wahi quotation is mail ke saath phir se attach hai.\n\nKya ye aapki requirement ke hisaab se theek hai? Items, quantity ya price mein koi badlaav chahiye toh bas is mail ka reply karein — hum revised quotation bhej denge.\n\nAapke jawab ka intezaar rahega.` } });
};
// Inbox: "👁 PDF" on the quotation a customer replied to
HOOK.quotePdfView = async (id, tab = null) => {
  try {
    const { data: q, error } = await sb.from("quotations").select("*").eq("id", id).single();
    if (error) throw error;
    const a = await quotePdfPrint(q);
    if (tab) tab.show(a.blob, a.name); else showPdf(a.blob, a.name);
  } catch (err) { tab?.close(); throw err; }
};
// Inbox: "🧾 Proforma" on a quotation that has one — its latest proforma (same number as the quotation, so it must not open the quotation)
HOOK.proformaView = async (qid) => {
  const [{ data: p, error: e1 }, { data: q, error: e2 }] = await Promise.all([
    sb.from("proformas").select("*").eq("quotation_id", qid).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    sb.from("quotations").select("*").eq("id", qid).single()]);
  if (e1 || e2) throw e1 || e2;
  if (!p) throw new Error(L("Is quotation ka proforma nahi mila", "No proforma for this quotation"));
  const a = await HOOK.proformaPdf(p, q);
  showPdf(a.blob, a.name);
};
// ---- the office's design (Admin: Company settings → Quotation design) drawn right here in the CRM —
//      the proforma and the no-link / inbox PDF look exactly like the quotation the customer got
const officeLayout = () => { const v = S.settings.quote_layout?.layout; return TPL[v] ? v : v === "erp" ? null : "d"; };
// a quotation row → the shape the public quotation page gets (quote_public)
function pubDoc(q, rep) {
  const tp = q.to_party || {};
  return { quote_no: q.quote_no, date: q.quote_date || isoDay(new Date(q.created_at || Date.now())), validity_days: q.validity_days, payment_terms: q.payment_terms,
    delivery: q.delivery, ref: q.ref, amc: q.amc, site: q.site, note: q.note_customer, notes: q.notes, terms_html: q.terms_html, annexure_html: q.annexure_html,
    round_off: q.round_off, show_optional: q.show_optional, items: (q.items || []).map((it, i) => ({ ...it, i })),
    to: { name: tp.name, contact: tp.contact, address: tp.address, state: tp.state, gstin: tp.gstin }, company: S.settings.company || {}, rep: rep || {} };
}
async function tplPdf(q, L, { rep, title = "QUOTATION", noLabel, ref = "", pdfTitle, due = null }) {
  const doc = pubDoc(q, rep);
  const W = 1040, stage = document.createElement("div"), box = document.createElement("div");
  stage.className = "pdf-stage"; stage.style.width = W + "px"; stage.setAttribute("aria-hidden", "true"); box.style.width = W + "px";
  stage.append(box); document.body.append(stage);
  try {
    box.innerHTML = tplDoc(doc, L, { title, noLabel, ref, pages: true, due }).html;
    tplFill(box, doc);
    return await elementToPdf(box, { width: W, title: pdfTitle });
  } finally { stage.remove(); }
}
// the office's design; the old ERP layout has no such drawing here → the plain print layout
async function quotePdfPrint(q) {
  const rep = await quoteRep(q), L = officeLayout();
  if (L) { const r = await tplPdf(q, L, { rep, pdfTitle: "Quotation " + (q.quote_no || "") }); return { blob: r.blob, pages: r.pages, bytes: r.blob.size, name: pdfName(q) }; }
  const r = await htmlToPdf((root) => quoteDoc(q, root, { rep }), { title: "Quotation " + (q.quote_no || "") });
  return { blob: r.blob, pages: r.pages, bytes: r.blob.size, name: pdfName(q) };
}
// ---- Proforma Invoice: the approved lines of a quotation, same layout, its own number (PI/26/0001)
// the customer approved some lines → the SAME quotation (same number, same layout) with only those lines
HOOK.proformaPdf = async (pi, q, { mailAt = null } = {}) => {
  const day = (v) => (v ? niceDay(String(v).slice(0, 10)) : "");
  // a PROFORMA INVOICE (its own heading, date = the day it was made), against the quotation — only the approved lines
  const piDay = String(pi.pi_date || pi.created_at || new Date().toISOString()).slice(0, 10);
  mailAt = pi.mail_at || mailAt;
  const pay = +pi.pay_amount > 0 && +pi.pay_amount < +pi.grand_total ? +pi.pay_amount : 0;
  const doc = { ...q, quote_no: pi.pi_no || q.quote_no, quote_date: piDay, items: (pi.items || []).map(({ sr, ...it }) => ({ ...it, opt: false })), show_optional: false, amc: pi.amc || q.amc };
  const qd = q.quote_date ? niceDay(q.quote_date) : dOnly(q.created_at);
  const ref = `Against our Quotation No. <b>${h(q.quote_no || "")}</b> dated ${h(qd)} — approved item${pi.picked.length > 1 ? "s" : ""} <b>${h(pi.picked.join(", "))}</b>${mailAt ? ", as per your mail of " + h(day(mailAt)) : ""}.`
    + (pay ? ` <b>${pi.amc?.months ? `Payable now for ${pi.amc.months} month${+pi.amc.months === 1 ? "" : "s"} (${h(niceDay(pi.amc.start))} – ${h(niceDay(amcEnd(pi.amc)))})` : "Advance payable now"}: ${h(inr(pay))}</b> (${Math.round((pay / +pi.grand_total) * 100)}% of the total ${h(inr(+pi.grand_total))} incl. GST).` : "");
  const rep = await quoteRep(q), L = officeLayout();
  const r = L ? await tplPdf(doc, L, { rep, ref, title: "PROFORMA INVOICE", noLabel: "Proforma No.", pdfTitle: "Proforma Invoice " + (doc.quote_no || "") })
    : await htmlToPdf((root) => quoteDoc(doc, root, { rep, ref, title: "PROFORMA INVOICE" }), { title: "Proforma Invoice " + (doc.quote_no || "") });
  return { blob: r.blob, pages: r.pages, bytes: r.blob.size, name: "Proforma - " + pdfName(q) };
};
// ---- Invoice preview (Orders & payments): the invoice's own lines, number, date and due date — layout/rep from its quotation (if any)
HOOK.invoicePdf = async (inv) => {
  let q = null, ord = null;
  if (inv.order_id) { const { data } = await sb.from("orders").select("order_no, po_number, po_date, quotation_id").eq("id", inv.order_id).maybeSingle(); ord = data; }
  if (ord?.quotation_id) { const { data } = await sb.from("quotations").select("*").eq("id", ord.quotation_id).maybeSingle(); q = data; }
  let items = (inv.items || []).filter((it) => !it.opt).map(({ sr, ...it }) => ({ ...it, opt: false }));
  const sub = +inv.subtotal || 0, tax = +inv.tax_total || 0, amt = +inv.amount || 0;
  // no lines (Tally / manual entry): one line with the amount, so the totals still match
  if (!items.length) items = [{ desc: inv.source === "tally" ? "As per Tally invoice " + (inv.invoice_no || "") : "Invoice amount", qty: 1, unit: "Lot",
    price: sub || amt, tax: sub && tax ? Math.round(tax / sub * 10000) / 100 : 0 }];
  const doc = { ...(q || {}), owner_id: q?.owner_id || inv.owner_id, quote_no: inv.invoice_no, quote_date: inv.invoice_date, created_at: inv.invoice_date,
    to_party: inv.to_party?.name ? inv.to_party : q?.to_party || inv.to_party || {}, items, show_optional: false, terms_html: "", annexure_html: "",
    note_customer: inv.notes || "", ref: "", amc: null, validity_days: null };
  const bits = [ord?.po_number ? `Your PO No. <b>${h(ord.po_number)}</b>${ord.po_date ? " dated " + h(niceDay(String(ord.po_date).slice(0, 10))) : ""}` : "",
    ord?.order_no ? `Order No. <b>${h(ord.order_no)}</b>` : "", q?.quote_no ? `Quotation No. <b>${h(q.quote_no)}</b>` : ""].filter(Boolean);
  const ref = bits.length ? "Against " + bits.join(" · ") + "." : "";
  const rep = await quoteRep(doc), L = officeLayout(), t = "Invoice " + (inv.invoice_no || "");
  const r = L ? await tplPdf(doc, L, { rep, ref, title: "INVOICE", noLabel: "Invoice No.", pdfTitle: t, due: inv.due_date || "" })
    : await htmlToPdf((root) => quoteDoc(doc, root, { rep, ref: ref + (inv.due_date ? ` Due date: <b>${h(niceDay(String(inv.due_date).slice(0, 10)))}</b>.` : ""), title: "INVOICE" }), { title: t });
  return { blob: r.blob, pages: r.pages, bytes: r.blob.size, name: (t.replace(/[^\w.-]+/g, "_") || "Invoice") + ".pdf" };
};
// the quotation document (Print / PDF): fills `pr`
function quoteDoc(q, pr, { link = null, pick = null, rep = null, title = "QUOTATION", ref = "" } = {}) {
  const co = S.settings.company || {}, c = qCalc(q), tp = q.to_party || {};
  const inc = (q.items || []).filter((it) => !it.opt), opt = q.show_optional === false ? [] : (q.items || []).filter((it) => it.opt);
  // line table like the reference: Sr | Description | Taxation | HSN/SAC | Qty | Lic. Qty | Warranty | Price(Unit) | Taxable Value | Tax Amount | Total
  const n2 = (v) => (+v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const head = `<thead><tr>${pick ? `<th class="c tk" title="Tick">✓</th>` : ""}<th>Sr.<br>No.</th><th>Description</th><th>Taxation</th><th>HSN/SAC Code</th><th class="c">Qty.</th><th class="c">Lic. Qty.</th><th class="c">Warranty</th><th class="r">Price(Unit)</th><th class="r">Taxable Value</th><th class="r">Tax Amount</th><th class="r">Total</th></tr></thead>`;
  const rowHtml = (it, i, idx) => { const tv = r2((+it.qty || 0) * (+it.price || 0)), ta = r2(tv * (+it.tax || 0) / 100);
    return `<tr>${pick ? `<td class="c tk" data-pi="${idx}"></td>` : ""}<td class="c">${i + 1}</td><td><b>${h(it.desc)}</b>${pick && it.opt ? ` <span class="qopt-tag">Optional</span>` : ""}${it.details ? `<div class="qdt">${h(it.details)}</div>` : ""}</td><td>GST @${h(+it.tax || 0)}%</td><td class="c">${h(it.hsn || "------")}</td>
      <td class="c">${h(it.qty)}(${h(it.unit || "Number")})</td><td class="c">${h(it.lic || "N/A")}</td><td class="c">${h(it.warranty || "-----")}</td><td class="r">${n2(it.price)}</td><td class="r">${n2(tv)}</td><td class="r">${n2(ta)}</td><td class="r">${n2(tv + ta)}</td></tr>`; };
  const tot = (l, v, strong, key) => `<tr class="qtot"><td colspan="${pick ? 9 : 8}" class="nob"></td><td colspan="2" class="r">${strong ? `<b>${l}</b>` : l}</td><td class="r"${key ? ` data-tot="${key}"` : ""}>${strong ? `<b>${v}</b>` : v}</td></tr>`;
  // PDF with ticks: every item in one table (optional ones unticked), a tax row for every GST rate in it, totals as boxes the PDF updates
  const pickBody = () => `${pick.N.map((idx, k) => rowHtml(q.items[idx], k, idx)).join("")}
    ${tot("Sub Total", fmtIN(pick.T.sub), false, "sub")}${pick.labels.map((l, k) => tot(h(l), fmtIN(pick.T.lines[k]), false, "l" + k)).join("")}
    ${pick.O ? tot("Round off", fmtRound(pick.T.round), false, "round") : ""}
    ${tot("Grand Total", fmtIN(pick.T.grand), true, "grand")}`;
  pr.innerHTML = `<div class="qdoc">
    <div class="hd"><div><h2>${h(co.name || CONFIG.COMPANY)}</h2><div>${h(co.address || "")}</div><div>GSTIN: ${h(co.gstin || "")} · PAN: ${h(co.pan || "")}</div></div>
      <div style="text-align:right"><h2>${h(title)}</h2><div>No: <b>${h(q.quote_no || "")}</b></div><div>Date: ${h(q.quote_date ? niceDay(q.quote_date) : dOnly(q.created_at || new Date()))}</div></div></div>
    <p><b>To:</b> ${h(tp.name || "")}<br>${h(tp.address || "")}${tp.state ? ", " + h(tp.state) : ""}${tp.gstin ? "<br>GSTIN: " + h(tp.gstin) : ""}${tp.contact ? "<br>Kind Attn: " + h(tp.contact) : ""}${tp.phone ? " · " + h(tp.phone) : ""}</p>
    ${q.site?.address ? `<p><b>Delivery / site:</b> ${h(q.site.address)}</p>` : ""}
    ${ref ? `<p class="qref">${ref}</p>` : ""}
    ${link ? `<div class="qlinkbox">✅ <b>View this quotation online</b> and accept it in one click:<br><a href="${h(link)}">${h(link)}</a></div>` : ""}
    ${pick ? `<div class="qlinkbox qpickbox">☑ <b>Choose your items here:</b> tick / untick the first column — Sub Total, GST and Grand Total change by themselves. Save the PDF and reply with it to confirm. <span class="qpick-note">(Open in Google Chrome or Adobe Acrobat Reader — Microsoft Edge, Mac Preview, Safari and phone viewers don't update the total.)</span></div>` : ""}
    <table class="qterms"><tbody>${(() => { const r = title === "QUOTATION" ? quoteTermRows(q)
      : quoteTermRows(q).filter(([k]) => k !== "Valid till").map(([k, v]) => [k === "Quotation date" ? (title === "PROFORMA INVOICE" ? "Proforma date" : "Date") : k, v]), out = []; for (let i = 0; i < r.length; i += 2) out.push(`<tr>${r.slice(i, i + 2).map(([k, v]) => `<th>${h(k)}</th><td>${h(v)}</td>`).join("")}${i + 1 >= r.length ? "<th></th><td></td>" : ""}</tr>`); return out.join(""); })()}</tbody></table>
    <table class="qlines">${head}<tbody>
    ${pick ? pickBody() : `${inc.map((it, i) => rowHtml(it, i)).join("")}
    ${tot("Sub Total", n2(c.sub))}${c.lines.map(([l, v]) => tot(h(l), n2(v))).join("")}
    ${c.round ? tot("Round off", (c.round > 0 ? "+" : "−") + Math.abs(c.round).toFixed(2)) : ""}
    ${tot("Grand Total", inr(c.grand), true)}`}</tbody></table>
    <p class="qwords"><b>Amount in words:</b> <span${pick ? ` data-tot="words"` : ""}>${h(pick ? amountWords(pick.T.grand) : rupeesWords(c.grand))}</span></p>
    ${opt.length && !pick ? `<div class="qopt"><h4>Optional items <span>— not included in the total above; tell us to add any of them</span></h4><table class="qlines">${head}<tbody>${opt.map((it, i) => rowHtml(it, i)).join("")}</tbody></table></div>` : ""}
    ${q.note_customer ? `<p style="white-space:pre-wrap"><b>Note:</b> ${h(q.note_customer)}</p>` : ""}
    <div class="qsec" data-pr="terms"><h4>Terms &amp; Conditions</h4><div class="rich"></div></div>
    <p><b>Bank:</b> ${h(co.bank || "")} · A/c ${h(co.acno || "")} · ${h(co.branch || "")} · IFSC ${h(co.ifsc || "")}</p>
    ${rep?.name ? `<p class="qrep"><b>Prepared by:</b> ${h(rep.name)}${rep.designation ? ", " + h(rep.designation) : ""}${rep.phone ? " · 📞 " + h(rep.phone) : ""}${rep.email ? " · ✉ " + h(rep.email) : ""}</p>` : ""}
    <p>For <b>${h(co.name || "")}</b><br><br>Authorised Signatory<br><span style="font-size:11px">Contact: ${h(co.contact || "")} ${h(co.mobile || "")} · ${h(co.email || "")}</span></p>
    <div class="qannex" data-pr="annex"><div class="hd2"><b>ANNEXURE</b><span>${title === "PROFORMA INVOICE" ? "Proforma" : "Quotation"} No. ${h(q.quote_no || "")} · ${h(dOnly(q.created_at || new Date()))}</span></div><div class="rich"></div></div></div>`;
  const put = (k, html) => { const b = $(`[data-pr="${k}"]`, pr); if (html) renderRich($(".rich", b), html); else b.remove(); };
  put("terms", q.terms_html || textToHtml(q.notes));
  put("annex", q.annexure_html);
  return pr;
}

export { quoteEditor };
