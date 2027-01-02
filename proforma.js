// =====================================================================
//  proforma.js — the customer answers a quotation mail ("approved only 1 and 3 numbers, pls process")
//  → find that quotation, read which lines were approved, show them as ticks the salesperson can correct,
//  then ONE click: Proforma Invoice (PI/26/0001, prices + GST from the quotation itself) + a reply mail
//  with the PDF attached, ready to send. Nothing is typed again, nothing can be priced differently.
// =====================================================================
import { sb, h, inr, toast, fail, busy, HOOK, openTab, modal, closeModal } from "./core.js";
import { saveBlob, pdfTab } from "./qpdf.js";
import { L } from "./i18n.js";
import { isHinglishText } from "./lprod.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
// the customer says yes / go ahead / send the PI (English + Hinglish)
const APPROVE = /\b(approved?|approval|go ahead|proceed|process(ed)?|confirm(ed|ing)?|finali[sz]ed?|accept(ed)?|place (an |the )?order|send (the |us )?(pi|proforma( invoice)?|invoice)|raise (the |a )?(pi|invoice)|issue (the |a )?(po|pi|invoice)|okay|ok for|fine with|kar do|kardo|bhej do|bhejdo|chalega|final hai)\b/;
// "5% discount do toh confirm", "price kam karo", "agar rate kam ho", "subject to …" → still negotiating, not approved
const HAGGLE = /\b(discount|disc\.|kam kar\w*|kam ki\w*|kam ho\w*|kam do|thoda kam|less(er)? (price|rate)|reduce\w*|reduction|lower (the )?(price|rate|cost)|best (price|rate|offer)|last price|final price\??|negotia\w*|revis(e|ed) (quote|quotation|price|rate|offer)|too (high|costly|expensive)|mehenga|mehnga|provided (that|you)|subject to|on condition|agar|(do|de do|dijiye|karo|kar do|kijiye) (toh|to) (confirm|order|final|approve))\b/;
const EXCEPT = /\b(except|other than|excluding|without|remove|drop|cancel|skip|not (required|needed|necessary)|no need (of|for)|don'?t need|nahi chahiye)\b/;
// a number followed by one of these is a quantity, not a line number ("2 and 3 licences")
const QTY_AFTER = /^\s*(nos?\b|pcs?\b|pieces?\b|qty\b|quantity|units?\b|licen[cs]es?|users?\b|seats?\b|laptops?|desktops?|machines?|systems?|years?\b|months?\b|days?\b|gb\b|tb\b|%|lakhs?|rs\b|inr\b)/;
const STOP = new Set(["with", "from", "for", "and", "the", "this", "that", "your", "year", "years", "license", "licence", "licenses", "licences", "subscription", "new", "per", "unit", "units", "nos", "job", "pcs", "piece", "pieces", "number", "quotation", "genesis", "infoserve", "supply", "charges", "item", "items"]);

const r2 = (v) => Math.round((+v || 0) * 100) / 100;
const words = (s) => (String(s || "").toLowerCase().match(/[a-z][a-z0-9+.-]{3,}/g) || []).filter((w) => !STOP.has(w));
const mainItems = (q) => (Array.isArray(q?.items) ? q.items : []).filter((it) => !it.opt);
const lineAmt = (it) => r2((+it.qty || 0) * (+it.price || 0));

/** which lines of a quotation (1…n, as printed) does this mail approve? */
export function parsePick(raw, items) {
  const n = items.length;
  let t = " " + String(raw || "").toLowerCase().replace(/\s+/g, " ") + " ";
  t = t.replace(/\b(\d{1,2})\s*(st|nd|rd|th)\b/g, "$1").replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/g, (m) => String(ORD[m]));
  if (HAGGLE.test(t)) return { pick: [], how: null, approve: false, except: false, said: "", haggle: true };
  const approve = APPROVE.test(t), except = EXCEPT.test(t.replace(/\b(baaki|baki|bakki|rest|others?|remaining)\b.{0,25}/g, " "));
  const nums = new Set(); let said = "";
  const take = (list, phrase) => { const ok = list.filter((x) => x >= 1 && x <= n); if (!ok.length) return; ok.forEach((x) => nums.add(x)); if (!said) said = phrase; };
  // "1 and 3", "1, 3", "1 & 3", "items 1,2 and 4" — a list of small numbers
  for (const m of t.matchAll(/(^|[^\d./:-])(\d{1,2}(?:\s*(?:,|&|\+|and|aur|or)\s*\d{1,2})+)(?![\d./:-])/g)) {
    if (QTY_AFTER.test(t.slice(m.index + m[0].length))) continue;
    take(m[2].split(/\s*(?:,|&|\+|and|aur|or)\s*/).map(Number), m[2]);
  }
  // "item 2", "sr no 3", "line no. 1", "point #4", "option 2"
  for (const m of t.matchAll(/\b(?:items?|sr\.?\s*no\.?|s\.?\s*no\.?|serial(?:\s*no\.?)?|lines?|points?|options?|products?|#)\s*(?:no\.?|number|#)?\s*[:.-]?\s*(\d{1,2})(?![\d./:-])/g)) {
    if (QTY_AFTER.test(t.slice(m.index + m[0].length))) continue;
    take([+m[1]], m[0].trim());
  }
  // "except 2", "without item 3", "remove 1 and 2" → those are the lines NOT wanted
  const out = new Set();
  for (const m of t.matchAll(/\b(?:except|other than|excluding|without|remove|drop|skip|minus)\s+(?:items?\s*|sr\.?\s*no\.?\s*|no\.?\s*|#)?(\d{1,2}(?:\s*(?:,|&|and|aur)\s*\d{1,2})*)(?![\d./:-])/g)) {
    if (QTY_AFTER.test(t.slice(m.index + m[0].length))) continue;
    m[1].split(/\s*(?:,|&|and|aur)\s*/).map(Number).filter((x) => x >= 1 && x <= n).forEach((x) => out.add(x));
    if (!said) said = m[0].trim();
  }
  // Hinglish: "2 ke saath", "3 wala", "1 wale"
  for (const m of t.matchAll(/(^|[^\d./:-])(\d{1,2})\s*(?:no\.?\s*)?(?:ke saath|ke sath|wala|wale|wali)\b/g)) take([+m[2]], m[0].trim());
  // "only 2" (but not "only 2 laptops")
  for (const m of t.matchAll(/\bonly\s+(\d{1,2})(?![\d./:-])/g)) {
    if (QTY_AFTER.test(t.slice(m.index + m[0].length))) continue;
    take([+m[1]], m[0].trim());
  }
  if (out.size) {          // the lines NOT wanted were named → all the others
    const keep = Array.from({ length: n }, (_, i) => i + 1).filter((x) => !out.has(x));
    return { pick: keep, how: "nums-except", approve, except: true, said };
  }
  let pick = [...nums].sort((a, b) => a - b), how = pick.length ? "nums" : null;
  // no numbers: lines named in the mail by a word only they have ("transportation", "installation")
  if (!pick.length) {
    const named = [];
    items.forEach((it, i) => {
      const others = new Set(items.flatMap((o, j) => (j === i ? [] : words(o.desc))));
      const hit = words(it.desc).filter((w) => !others.has(w) && t.includes(w));
      if (hit.length && !hit.some((w) => new RegExp(`\\b\\d+\\s*(?:x\\s*)?${w.replace(/[.+]/g, "\\$&")}`).test(t))) named.push(i + 1);
    });
    if (named.length && named.length < n) { pick = named; how = "names"; }
  }
  if (pick.length && except) { pick = Array.from({ length: n }, (_, i) => i + 1).filter((x) => !pick.includes(x)); how += "-except"; }
  if (!pick.length && approve) { pick = Array.from({ length: n }, (_, i) => i + 1); how = "all"; }
  return { pick, how, approve, except, said };
}

/** the quotations this mail most likely answers, best first */
export function scoreQuotes(quotes, r, text) {
  const subj = String(r.subject || "").replace(/^\s*((re|fw|fwd|aw)\s*:\s*)+/i, "");
  const hay = (subj + " " + text).toLowerCase(), sw = new Set(words(subj)), mailAt = Date.parse(r.created_at) || Date.now();
  return quotes.map((q) => {
    let s = 0, num = false; const no = String(q.quote_no || "").toLowerCase();
    if (no && hay.includes(no)) { s += 100; num = true; }
    else { const tail = no.split("/").pop(); if (tail && tail.length >= 3 && new RegExp(`\\b${tail.replace(/[^a-z0-9]/g, "")}\\b`).test(hay)) { s += 60; num = true; } }
    const iw = new Set(mainItems(q).flatMap((it) => words(it.desc)));
    if (sw.size && iw.size) s += 40 * [...sw].filter((w) => iw.has(w)).length / sw.size;
    const at = Date.parse(q.created_at) || 0, days = (mailAt - at) / 864e5;
    s += days < -0.05 ? -60 : Math.max(0, 20 - days / 3);
    if (q.status === "draft" && !q.sent_at) s -= 25;          // never left the CRM
    if (q.import_batch && !num) s -= 40;                     // the old ERP's quotations: only when the mail names them
    return { q, s, num };
  }).sort((a, b) => b.s - a.s);
}
export const rankQuotes = (quotes, r, text) => scoreQuotes(quotes, r, text).map((x) => x.q);

// ---- AMC: a proforma for 1 / 3 / 6 … months of the contract. Only the AMC lines are cut to the period; other lines stay full.
const AMC_RE = /(^|[^a-z])(amc|annual (network )?maintenance|maintenance contract|fms|facility management|residen(t|tial) engineer)([^a-z]|$)/i;
const lineMonths = (it) => (/^months?$/i.test(String(it.unit || "").trim()) && +it.qty >= 1 ? +it.qty : 0);    // "12 Month × ₹40,000"
const amcLines = (q) => { const inc = mainItems(q), hit = inc.filter((it) => AMC_RE.test(it.desc || "")); return hit.length || !q.amc ? hit : inc; };
const amcMonths = (q) => { const l = amcLines(q); return l.length ? +q.amc?.months || Math.max(0, ...l.map(lineMonths)) || 12 : 0; };   // 0 = not an AMC
function amcPart(q, pick, months) {
  const inc = mainItems(q), am = new Set(amcLines(q)), all = amcMonths(q); let t = 0;
  pick.forEach((i) => { const it = inc[i - 1]; if (!it) return; const a = lineAmt(it); t += (a + r2(a * (+it.tax || 0) / 100)) * (am.has(it) ? Math.min(1, months / (lineMonths(it) || all)) : 1); });
  return Math.round(t);
}
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const amcNext = (a) => { const d = new Date(a.start + "T00:00:00"), day = d.getDate(); d.setMonth(d.getMonth() + (+a.months || 12)); if (d.getDate() !== day) d.setDate(0); return isoOf(d); };   // the day after this period
const dayTxt = (s) => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const amcLast = (a) => { const d = new Date(amcNext(a) + "T00:00:00"); d.setDate(d.getDate() - 1); return isoOf(d); };

function totals(q, pick) {
  const inc = mainItems(q); let sub = 0, tax = 0;
  pick.forEach((i) => { const it = inc[i - 1]; if (!it) return; const a = lineAmt(it); sub += a; tax += r2(a * (+it.tax || 0) / 100); });
  const raw = r2(sub + tax);
  return { sub: r2(sub), tax: r2(tax), grand: q.round_off === false ? raw : Math.round(raw) };
}

function mailBody(pi, q, hi) {
  const inc = mainItems(q);
  const lines = pi.picked.map((i) => { const it = inc[i - 1]; return it ? `${i}. ${it.desc} — ${it.qty} × ${inr(+it.price || 0)}` : ""; }).filter(Boolean).join("\n");
  const SIGN = "Best Regards,\n\n{{my_name}}\n{{my_designation}}\nGENESIS INFOSERVE PVT. LTD.\n{{my_email}}\n{{my_phone}}";
  const pay = +pi.pay_amount > 0 && +pi.pay_amount < +pi.grand_total ? +pi.pay_amount : 0, pct = pay ? Math.round((pay / +pi.grand_total) * 100) : 0;
  const am = pay && pi.amc?.months ? pi.amc : null, span = am ? `${dayTxt(am.start)} – ${dayTxt(amcLast(am))}` : "";
  const totHi = `**Total: ${inr(+pi.grand_total)} (GST ke saath)**` + (pay ? am ? `\n**Abhi ${am.months} mahine ka (${span}): ${inr(pay)}**` : `\n**Abhi advance: ${inr(pay)}** (total ka ${pct}%)` : "");
  const totEn = `**Total: ${inr(+pi.grand_total)} (incl. GST)**` + (pay ? am ? `\n**Payable now for ${am.months} month${+am.months === 1 ? "" : "s"} (${span}): ${inr(pay)}**` : `\n**Advance payable now: ${inr(pay)}** (${pct}% of the total)` : "");
  const asPer = pi.mail_at ? new Date(pi.mail_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
  return hi
    ? `Namaste {{contact_name|Sir/Madam}},\n\nApproval ke liye dhanyavaad! ${asPer ? `Aapki ${asPer} ki mail ke hisaab se, a` : "A"}apke approved items ka **Proforma Invoice** (quotation **${q.quote_no}** ke against) attach hai:\n\n${lines}\n\n${totHi}\n\n${am ? "Payment" : pay ? "Advance payment" : "Purchase Order ya payment"} bhej dijiye, hum order process kar dete hain — bank details proforma pe hain.\n\n${SIGN}`
    : `Dear {{contact_name|Sir/Madam}},\n\nThank you for your approval. As per your mail${asPer ? ` of ${asPer}` : ""}, please find attached our **Proforma Invoice** for the approved items (against our quotation **${q.quote_no}**):\n\n${lines}\n\n${totEn}\n\nKindly send us your Purchase Order or arrange the ${pay && !am ? "advance " : ""}payment so that we can process the order — our bank details are on the proforma.\n\n${SIGN}`;
}

/** the mail with the approved-items quotation attached; once it is sent the quotation is WON (proforma_sent) */
export function proformaMail({ pi, q, lead, reply = null, rfq = null, mailAt = null, hi = false, openComposer, refresh }) {
  openComposer({ channel: "email", ...(reply ? { reply } : {}), lead, rfq: rfq || undefined,
    draft: { body: mailBody(pi, q, hi), ...(reply ? {} : { subject: `Proforma Invoice – Quotation ${q.quote_no}` }) },
    attach: { name: `Proforma Invoice ${q.quote_no}.pdf`, line: false, make: () => HOOK.proformaPdf(pi, q, { mailAt: pi.mail_at || mailAt || reply?.created_at || null }) },
    onSent: async () => {
      const { error } = await sb.rpc("proforma_sent", { p_id: pi.id });
      if (error) return fail(error);
      toast(L(`🏆 Quotation ${q.quote_no} WON — lead bhi Won ho gaya`, `🏆 Quotation ${q.quote_no} WON — the lead is Won too`), false, 7000);
      HOOK.softRefresh?.(); refresh?.();
    } });
}

/** 🧾 Proforma from the quotation editor: the same tick card in a window, every line ticked, a new mail (not a reply) */
export async function proformaFromQuote(q, { lead = null, openComposer, ensureWork, refresh }) {
  if (!mainItems(q).length) return toast(L("Quotation mein koi item nahi", "The quotation has no items"), true);
  const m = modal({ title: `🧾 Proforma — ${q.quote_no}`, wide: true, body: `<div class="dealcard pf-modal" aria-live="polite"></div>` });
  const shown = await drawDeal($(".dealcard", m), { r: null, lead, force: true, quotes: [q], openComposer, ensureWork, refresh });
  if (shown !== true && m.isConnected) closeModal();
}

/**
 * The card in the Inbox mail view. ctx: { r, lead, text, quoteId, openComposer, ensureWork, refresh }
 * ctx.quoteId: the quotation this mail is about (the one shown above it) — it is picked first.
 * Shows only when the mail looks like an answer to a quotation (an approval or a choice of lines).
 * Returns true when it is shown (the "make quotation" suggestions are then hidden — the quote exists).
 * ctx.force (the 🧾 Proforma button): show it even when the mail is not an approval — every line ticked,
 *   the salesperson unticks what is not wanted. ctx.quotes: use these quotations instead of the lead's (the quotation editor).
 *   r may be null (no mail: a new mail, not a reply). Returns "none" when there is no quotation to make it from.
 */
export async function drawDeal(box, ctx) {
  const { lead, text = "", force = false } = ctx, r = ctx.r || null;
  if (!box || (!lead && !ctx.quotes)) return false;
  const QSEL = "sent_at, import_batch, id, quote_no, quote_date, created_at, items, to_party, status, grand_total, round_off, show_optional, note_customer, payment_terms, delivery, validity_days, ref, site, amc, owner_id, lead_id, terms_html, annexure_html, notes";
  const quotes = ctx.quotes || (await sb.from("quotations").select(QSEL)
    .eq("lead_id", lead.id).neq("status", "lost").order("created_at", { ascending: false }).limit(25)).data || [];
  // v233 · the quotation the Inbox card above shows (the one our mail carried) comes first — no second, different guess
  if (ctx.quoteId && !quotes.some((x) => x.id === ctx.quoteId)) {
    const { data: cq } = await sb.from("quotations").select(QSEL).eq("id", ctx.quoteId).maybeSingle();
    if (cq && cq.status !== "lost") quotes.push(cq);
  }
  const ranked = rankQuotes(quotes.filter((q) => mainItems(q).length), r || {}, text);
  const ci = ctx.quoteId ? ranked.findIndex((x) => x.id === ctx.quoteId) : -1;
  if (ci > 0) ranked.unshift(...ranked.splice(ci, 1));
  if (!ranked.length) return force ? "none" : false;
  if (!box.isConnected) return false;
  const pickOf = (q) => { const p = parsePick(text, mainItems(q)); return p.pick.length || !force ? p : { pick: mainItems(q).map((_, i) => i + 1), how: "manual", approve: false, except: false, said: "" }; };
  let q = ranked[0], P = pickOf(q);
  if (!P.pick.length) return false;              // not an approval / choice of lines → nothing to suggest
  let sel = new Set(P.pick);
  // 📅 proforma date · 📨 the customer's mail date (the reply mail, else their latest mail on this lead / quotation) · 💰 amount now
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), ymd = (v) => v ? new Date(v).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "";
  const O = { date: today, mail: ymd(r?.created_at), mailAuto: r ? "reply" : "", mode: "full", pct: 50, amt: "", months: 0, start: "" };
  if (!r) {
    const mq = sb.from("email_messages").select("created_at, subject").eq("direction", "in").order("created_at", { ascending: false }).limit(1);
    (lead ? mq.eq("lead_id", lead.id) : mq.or(`quote_id.eq.${ranked[0].id},quote_ids.cs.{${ranked[0].id}}`)).then(({ data }) => {
      const m0 = data?.[0]; if (!m0 || O.mailTouched) return;
      O.mail = ymd(m0.created_at); O.mailAuto = "found"; O.mailSub = m0.subject || "";
      const inp = $("#dlMail", box); if (inp) { inp.value = O.mail; const hn = $("#dlMailH", box); if (hn) hn.innerHTML = mailHint(); }
    }, () => {});
  }
  const mailHint = () => O.mailAuto === "reply" ? L("is mail ki date", "this mail's date") : O.mailAuto === "found" ? `✨ ${L("customer ki aakhri mail se", "from the customer's last mail")}${O.mailSub ? ` — <q>${h(O.mailSub.slice(0, 50))}</q>` : ""}` : L("khaali = PDF mein mail ka zikr nahi", "empty = no mail mentioned on the PDF");
  const payOf = (grand) => O.mode === "adv" ? Math.round(grand * Math.min(Math.max(+O.pct || 0, 1), 100) / 100) : O.mode === "amt" ? Math.round((+O.amt || 0) * 100) / 100 : grand;
  const optsOf = (grand) => { const pay = payOf(grand);
    return { pi_date: O.date || today, mail_at: O.mail ? O.mail + "T12:00:00+05:30" : null, pay_amount: pay > 0 && pay < grand ? pay : null, bad: !(pay > 0 && pay <= grand) }; };
  const piq = sb.from("proformas").select("id, pi_no, picked, grand_total, status, quotation_id, created_at, items, pi_date, pay_amount, mail_at, amc").order("id", { ascending: false }).limit(10);
  const { data: old } = await (lead ? piq.eq("lead_id", lead.id) : piq.in("quotation_id", ranked.map((x) => x.id)));

  // the next period to bill: after the last proforma's period, else the contract's start, else the 1st of next month
  const amcStart = () => { const last = (old || []).filter((p) => p.quotation_id === q.id && p.status !== "cancelled" && p.amc?.start).map((p) => amcNext(p.amc)).sort().pop();
    const d = new Date(); d.setMonth(d.getMonth() + 1, 1); return last || q.amc?.start || isoOf(d); };
  const amcSync = () => { if (O.months) { O.mode = "amt"; O.amt = String(amcPart(q, [...sel], O.months)); } };   // period chosen → the amount follows (still editable)
  const draw = () => {
    const CM = amcMonths(q), inc = mainItems(q), T = totals(q, [...sel]), hi = isHinglishText(text);
    const why = P.how === "manual" ? L("Jo items proforma mein chahiye unpe tick rakho, baaki hatao", "Keep the items the proforma is for ticked, untick the rest")
      : P.how === "all" ? L("Customer ne poori quotation approve ki", "The customer approved the whole quotation")
      : P.how?.startsWith("names") ? L("Customer ne mail mein ye items naam se likhe", "The customer named these items in the mail")
      : L(`Customer ne approve kiye: item ${P.pick.join(", ")}`, `The customer approved: item${P.pick.length > 1 ? "s" : ""} ${P.pick.join(", ")}`);
    const mine = (old || []).filter((p) => p.quotation_id === q.id);
    box.hidden = false;
    box.innerHTML = `
      <div class="deal-h"><span class="t">📄 ${L("Proforma bana do", "Make the proforma")}</span>
        ${P.how === "manual" ? "" : `<span class="badge ${P.approve ? "good" : "info"}">${P.approve ? "✅ " + L("Approval mila", "Approved") : "☑ " + L("Items chune", "Items chosen")}</span>`}
        ${ranked.length > 1 ? `<select class="input" id="dlQ" aria-label="${h(L("Kaunsi quotation", "Which quotation"))}">${ranked.slice(0, 8).map((x) => `<option value="${x.id}" ${x.id === q.id ? "selected" : ""}>${h(x.quote_no)} · ${h(new Date(x.quote_date || x.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))} · ${h(inr(+x.grand_total || 0))}</option>`).join("")}</select>`
          : `<span class="mu" style="margin-left:auto;font-size:12.5px">${h(q.quote_no)}</span>`}</div>
      <div class="deal-why">${h(why)}${P.said ? ` — <q>${h(P.said)}</q>` : ""} ${P.how === "manual" ? "" : ` <span class="mu">· ${L("galat ho toh tick badal do", "tick / untick to correct it")}</span>`}</div>
      <div class="deal-lines">${inc.map((it, i) => `<label class="deal-line ${sel.has(i + 1) ? "on" : ""}"><input type="checkbox" data-dl="${i + 1}" ${sel.has(i + 1) ? "checked" : ""}><span class="dl-sr">#${i + 1}</span><span>${h(it.desc)} <span class="mu">· ${h(it.qty)} × ${h(inr(+it.price || 0))}</span></span><span class="amt">${h(inr(lineAmt(it)))}</span></label>`).join("")}</div>
      <div class="deal-opts">
        ${CM > 1 ? `<label class="dl-amc"><span>🛠 ${L("AMC kitne mahine ka", "AMC period to bill")}</span><span class="dl-pay"><select class="input" id="dlAmc">
            <option value="0">${L(`Poora contract (${CM} mahine)`, `Whole contract (${CM} months)`)}</option>${[1, 3, 6, 12, 24].filter((n) => n < CM).map((n) => `<option value="${n}" ${O.months === n ? "selected" : ""}>${n} ${n === 1 ? L("mahina", "month") : L("mahine", "months")}</option>`).join("")}</select>
          <input type="date" class="input dl-ams" id="dlAmS" value="${h(O.start)}" ${O.months ? "" : "hidden"} aria-label="${h(L("Kab se", "From"))}"></span><small class="mu" id="dlAmH"></small></label>` : ""}
        <label><span>📅 ${L("Proforma date", "Proforma date")}</span><input type="date" class="input" id="dlDate" value="${h(O.date)}" max="${h(ymd(Date.now() + 30 * 864e5))}" min="${h(ymd(Date.now() - 90 * 864e5))}"></label>
        <label><span>📨 ${L("Customer ki mail ki date", "Customer's mail date")}</span><input type="date" class="input" id="dlMail" value="${h(O.mail)}" max="${h(today)}"><small class="mu" id="dlMailH">${mailHint()}</small></label>
        <label><span>💰 ${L("Abhi kitna maangna hai", "Amount asked now")}</span><span class="dl-pay"><select class="input" id="dlMode">
            <option value="full" ${O.mode === "full" ? "selected" : ""}>${L("Poora", "Full")}</option><option value="adv" ${O.mode === "adv" ? "selected" : ""}>${L("Advance %", "Advance %")}</option><option value="amt" ${O.mode === "amt" ? "selected" : ""}>${L("Amount ₹", "Amount ₹")}</option></select>
          <input class="input" id="dlPct" type="number" min="1" max="100" step="1" value="${h(O.pct)}" ${O.mode === "adv" ? "" : "hidden"} aria-label="%">
          <input class="input" id="dlAmt" type="number" min="1" step="1" value="${h(O.amt)}" placeholder="₹" ${O.mode === "amt" ? "" : "hidden"} aria-label="₹"></span><small class="mu" id="dlPayH"></small></label>
      </div>
      <div class="deal-foot"><span class="sum">${sel.size} ${L("item", sel.size === 1 ? "item" : "items")} · ${h(inr(T.sub))} + GST = <b>${h(inr(T.grand))}</b></span><span class="sp"></span>
        <button type="button" class="btn sm" id="dlView" ${sel.size ? "" : "disabled"}>👁 ${L("Proforma dekho", "Preview")}</button>
        <button type="button" class="btn sm primary" id="dlGo" ${sel.size ? "" : "disabled"}>✉️ ${r ? L("Proforma + reply mail banao", "Make proforma + reply") : L("Proforma + mail banao", "Make proforma + mail")}</button></div>
      ${mine.length ? `<div class="deal-old mu">${L("Pehle bane", "Already made")}: ${mine.map((p) => `<a href="#" data-dlo="${p.id}">${h(p.pi_no)}</a> (item ${h(p.picked.join(", "))} · ${h(inr(+p.grand_total))}${p.status === "sent" ? " · 🏆 " + L("bheja, Won", "sent, Won") : ""})`).join(" · ")}</div>` : ""}`;
    $("#dlQ", box)?.addEventListener("change", (e) => { q = ranked.find((x) => x.id === +e.target.value) || q; P = pickOf(q); sel = new Set(P.pick); if (O.months) { O.mode = "full"; O.amt = ""; } O.months = 0; O.start = ""; draw(); });
    $$("[data-dl]", box).forEach((c) => c.onchange = () => { c.checked ? sel.add(+c.dataset.dl) : sel.delete(+c.dataset.dl); amcSync(); draw(); });
    const pickNow = () => [...sel].sort((a, b) => a - b);
    const payNote = () => { const o = optsOf(T.grand), hn = $("#dlPayH", box); if (!hn) return;
      hn.textContent = o.bad ? L("Amount total se zyada ya 0 nahi ho sakta", "Can't be 0 or more than the total") : o.pay_amount ? L(`PDF / mail mein: abhi ${inr(o.pay_amount)} (total ${inr(T.grand)} ka ${Math.round(o.pay_amount / T.grand * 100)}%)`, `On the PDF / mail: ${inr(o.pay_amount)} now (${Math.round(o.pay_amount / T.grand * 100)}% of ${inr(T.grand)})`) : L(`Poora ${inr(T.grand)}`, `Full ${inr(T.grand)}`);
      hn.classList.toggle("bad-t", o.bad); $("#dlGo", box).disabled = !sel.size || o.bad; $("#dlView", box).disabled = !sel.size || o.bad; };
    const amcNote = () => { const hn = $("#dlAmH", box); if (hn) hn.textContent = O.months && O.start ? `${dayTxt(O.start)} – ${dayTxt(amcLast({ start: O.start, months: O.months }))}` : ""; };
    if ($("#dlAmc", box)) {
      $("#dlAmc", box).onchange = (e) => { O.months = +e.target.value; if (O.months) { O.start ||= amcStart(); amcSync(); } else { O.mode = "full"; O.amt = ""; } draw(); };
      $("#dlAmS", box).onchange = (e) => { O.start = e.target.value || amcStart(); e.target.value = O.start; amcNote(); };
      amcNote();
    }
    $("#dlDate", box).onchange = (e) => { O.date = e.target.value || today; };
    $("#dlMail", box).onchange = (e) => { O.mail = e.target.value; O.mailTouched = true; O.mailAuto = ""; $("#dlMailH", box).innerHTML = mailHint(); };
    $("#dlMode", box).onchange = (e) => { O.mode = e.target.value; $("#dlPct", box).hidden = O.mode !== "adv"; $("#dlAmt", box).hidden = O.mode !== "amt"; if (O.mode === "amt" && !O.amt) { O.amt = String(Math.round(T.grand / 2)); $("#dlAmt", box).value = O.amt; } payNote(); (O.mode === "adv" ? $("#dlPct", box) : O.mode === "amt" ? $("#dlAmt", box) : null)?.focus(); };
    $("#dlPct", box).oninput = (e) => { O.pct = e.target.value; payNote(); };
    $("#dlAmt", box).oninput = (e) => { O.amt = e.target.value; payNote(); };
    payNote();
    const show = async (pi) => { const tab = pdfTab();     // the viewer tab opens at the click (before any await)
      try { const a = await HOOK.proformaPdf(pi, q, { mailAt: pi.mail_at || r?.created_at || null }); tab.show(a.blob, a.name); } catch (err) { tab.close(); throw err; } };
    $("#dlView", box).onclick = (e) => busy(e.target, async () => {     // a preview: nothing is saved, no number is used
      const inc2 = mainItems(q), pk = pickNow(), T2 = totals(q, pk);
      const o = optsOf(T2.grand);
      await show({ pi_no: q.quote_no, picked: pk, items: pk.map((i) => ({ ...inc2[i - 1], sr: i })), grand_total: T2.grand, created_at: new Date().toISOString(), pi_date: o.pi_date, pay_amount: o.pay_amount, mail_at: o.mail_at,
        amc: O.months ? { ...(q.amc || {}), bill_day: undefined, start: O.start, months: O.months, ...({ 1: 1, 3: 1, 6: 1, 12: 1 }[O.months] ? { billing: { 1: "Monthly", 3: "Quarterly", 6: "Half-yearly", 12: "Yearly" }[O.months] + " in advance" } : {}) } : null });
    });
    $("#dlGo", box).onclick = (e) => busy(e.target, async () => {
      if (lead && ctx.ensureWork && !(await ctx.ensureWork("lead", lead))) return;
      const o = optsOf(T.grand); if (o.bad) return toast(L("Amount total se zyada ya 0 nahi ho sakta", "The amount can't be 0 or more than the total"), true);
      const { data: pi, error } = await sb.rpc("proforma_make", { p_quote: q.id, p_pick: pickNow(), p_email: r?.id ?? null, p_date: o.pi_date, p_pay: o.pay_amount, p_mail_at: r ? null : o.mail_at, ...(O.months ? { p_amc_months: O.months, p_amc_start: O.start } : {}) });
      if (error) throw error;
      toast(L(`🧾 Proforma (quotation ${q.quote_no}, item ${pi.picked.join(", ")}) tayyar — mail mein PDF lagi hai. Bhejte hi quotation Won ho jayegi.`, `🧾 Proforma (quotation ${q.quote_no}, item${pi.picked.length > 1 ? "s" : ""} ${pi.picked.join(", ")}) ready — the mail has the PDF. Sending it marks the quotation Won.`), false, 7000);
      proformaMail({ pi, q, lead: lead || undefined, reply: r, rfq: r?.rfqs, mailAt: pi.mail_at || r?.created_at || null, hi, openComposer: ctx.openComposer, refresh: ctx.refresh });
    });
    $$("[data-dlo]", box).forEach((a) => a.onclick = (e) => { e.preventDefault(); const p = (old || []).find((x) => x.id === +a.dataset.dlo); if (p) show(p).catch(fail); });
  };
  draw();
  return true;
}
