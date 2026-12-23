// =====================================================================
//  Quotation / proforma PDF designs: D Signature · F Letterhead · A Corporate.
//  Admin picks one for the whole office (settings "quote_layout"); used by the public quotation page (quote.js,
//  the PDF the CRM mails) and by the CRM itself (proforma + the inbox / no-link PDF, pg-quotes.js). Styles: qtpl.css.
//  Same data as the ERP layout — HSN, Lic. Qty, warranty, customer GST, round-off, Ship To, statutory + bank details,
//  terms, stamp, optional items, note, annexure.
// =====================================================================
import { pickData, fmtIN, fmtRound, amountWords } from "./qpick.js";
import { renderRich, textToHtml } from "./rte.js";

const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r2 = (n) => Math.round((+n + Number.EPSILON) * 100) / 100;
const niceDay = (s) => s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;   // the date on the wall here (toISOString gives UTC: a day early in India before 5:30 am / for local midnights)
const plusDays = (s, n) => { const d = new Date(String(s).slice(0, 10) + "T00:00:00"); d.setDate(d.getDate() + n); return localDay(d); };
const n2 = (v) => (+v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function termRows(q) {
  const rows = [["Valid till", q.date ? niceDay(plusDays(q.date, +q.validity_days || 7)) : ""], ["Payment terms", q.payment_terms], ["Delivery", q.delivery], ["Your reference", q.ref]];
  const a = q.amc;
  if (a?.start) {
    const e = new Date(a.start + "T00:00:00"), day = e.getDate(); e.setMonth(e.getMonth() + (+a.months || 12)); if (e.getDate() !== day) e.setDate(0); e.setDate(e.getDate() - 1);
    rows.push(["AMC period", `${niceDay(a.start)} – ${niceDay(localDay(e))} (${+a.months || 12} month${+a.months === 1 ? "" : "s"})`], ["Coverage", a.coverage], ["Preventive visits", a.pm], ["Standby", a.standby],
      ["Billing", (a.billing || "") + (/monthly|quarterly/i.test(a.billing || "") && a.bill_day ? `, bill on day ${a.bill_day}` : "")]);
  }
  return rows.filter(([, v]) => v);
}

export const TPL = { d: "Signature", f: "Letterhead", a: "Corporate" };
export function tplDoc(q, L, { cls = "", title = "QUOTATION", noLabel = "Quotation No.", ref = "", pages = false, due = null } = {}) {
  const kind = h(String(title).toLowerCase());
  const refBox = ref ? `<div class="t-ref">${ref}</div>` : "";
  const co = q.company || {}, to = q.to || {}, rep = q.rep || {};
  const all = (q.items || []).map((it, k) => ({ ...it, n: Number.isInteger(it.i) ? it.i : k }));
  const items = []; all.forEach((it) => { items[it.n] = it; });
  const a = String(co.state || "").trim().toLowerCase(), b = String(to.state || "").trim().toLowerCase();
  const p = pickData(items, { inter: !!(a && b && a !== b), roundOff: q.round_off, showOptional: true });
  const incl = p.N.map((idx) => items[idx]).filter((it) => !it.opt), optl = q.show_optional === false ? [] : p.N.map((idx) => items[idx]).filter((it) => it.opt);
  const pan = (g) => /^\d{2}[A-Z]{5}\d{4}[A-Z]/i.test(g || "") ? String(g).slice(2, 12).toUpperCase() : "N/A";
  const addr = [to.address, to.state].filter(Boolean).join(", ");
  const ship = q.site?.address ? q.site.address : addr;
  const day = niceDay(q.date);
  let valid = q.date ? niceDay(plusDays(q.date, +q.validity_days || 7)) : "";
  // an INVOICE shows its due date where a quotation shows "Valid till"
  const vLbl = due != null ? "Due date" : "Valid till", info = due != null ? "Invoice info" : "Quotation info";
  const vRow = due != null ? [vLbl, due ? niceDay(String(due).slice(0, 10)) : ""] : ["Valid till", `${valid} (${+q.validity_days || 7} days)`];
  if (due != null) valid = due ? niceDay(String(due).slice(0, 10)) : "—";
  const more = termRows(q).filter(([k]) => k !== "Valid till");          // payment terms, delivery, reference, AMC
  const contact = rep.name ? rep.name + (rep.designation ? ` (${rep.designation})` : "") : co.contact || co.name || "";
  const reach = [rep.phone || co.mobile, rep.email || co.email].filter(Boolean).join(" · ");
  const kv = (rows) => `<table class="t-kv"><tbody>${rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => `<tr><td>${h(k)}</td><td>${h(v)}</td></tr>`).join("")}</tbody></table>`;
  const logo = `<img class="t-logo" src="quote-logo.png" alt="${h(co.name || "")}">`;
  const line = (it) => { const tv = r2((+it.qty || 0) * (+it.price || 0)), ta = r2(tv * (+it.tax || 0) / 100); return { tv, ta, tot: r2(tv + ta) }; };
  const qty = (it) => `${h(it.qty)}${it.unit ? ` <span class="t-u">${h(it.unit)}</span>` : ""}`;
  const desc = (it) => {
    const meta = [String(it.lic || "").trim() ? `Lic. Qty: ${it.lic}` : "", String(it.warranty || "").trim() ? `Warranty: ${it.warranty}` : ""].filter(Boolean).join(" · ");
    return `<div class="t-d"><b>${h(it.desc)}</b>${it.details ? `<i>${h(it.details)}</i>` : ""}${meta ? `<em>${h(meta)}</em>` : ""}</div>`;
  };
  const totRows = `<tr><td>Sub Total</td><td>${fmtIN(p.T.sub)}</td></tr>${p.labels.map((l, k) => `<tr><td>${h(l)}</td><td>${fmtIN(p.T.lines[k])}</td></tr>`).join("")}
    ${p.O ? `<tr><td>Round off</td><td>${fmtRound(p.T.round)}</td></tr>` : ""}<tr class="t-g"><td>Grand Total (₹)</td><td>${fmtIN(p.T.grand)}</td></tr>`;
  const words = `<span>Amount in words</span><b>${h(amountWords(p.T.grand))}</b>`;
  const sign = `<div>For <b>${h(co.name || "")}</b></div>${co.stamp ? `<img class="t-stamp" src="${h(co.stamp)}" alt="">` : `<div style="height:84px"></div>`}<b>Authorised Signatory</b>`;
  const ours = kv([["PAN", co.pan], ["GSTIN", co.gstin], ["MSME", co.msme]]), theirs = kv([["GSTIN", to.gstin || "N/A"], ["PAN", pan(to.gstin)]]);
  const bank = kv([["Bank", co.bank], ["A/C No.", co.acno], ["Branch", co.branch], ["IFSC", co.ifsc]]);
  const moreBox = more.length ? `<div class="t-more">${more.map(([k, v]) => `<div><span>${h(k)}</span><b>${h(v)}</b></div>`).join("")}</div>` : "";
  const note = q.note ? `<div class="t-note"><span>Note</span><pre>${h(q.note)}</pre></div>` : "";
  // the item table, one design per layout; opt = the optional items (not in the total)
  const table = (rows, opt) => {
    const head = L === "d" ? `<th>#</th><th>Description</th><th>HSN/SAC</th><th>Qty</th><th class="r">Unit Price</th><th class="r">GST</th><th class="r">Amount (₹)</th>`
      : `<th>${L === "f" ? "Sr." : "#"}</th><th>Description</th><th>HSN/SAC</th><th>Qty</th><th class="r">${L === "f" ? "Rate" : "Unit Price"}</th><th class="r">Taxable</th><th class="r">GST</th><th class="r">Amount</th>`;
    const body = rows.map((it, i) => { const v = line(it);
      return L === "d" ? `<tr><td>${i + 1}</td><td>${desc(it)}</td><td>${h(it.hsn || "—")}</td><td class="nw">${qty(it)}</td><td class="r nw">${n2(it.price)}</td><td class="r nw">${n2(v.ta)}<i class="t-rt">GST ${h(+it.tax || 0)}%</i></td><td class="r nw"><b>${n2(v.tot)}</b></td></tr>`
        : `<tr><td>${i + 1}</td><td>${desc(it)}</td><td>${h(it.hsn || "—")}</td><td class="nw">${qty(it)}</td><td class="r nw">${n2(it.price)}</td><td class="r nw">${n2(v.tv)}</td><td class="r nw">${n2(v.ta)}<i class="t-rt">${h(+it.tax || 0)}%</i></td><td class="r nw"><b>${n2(v.tot)}</b></td></tr>`; }).join("");
    const foot = L === "f" && !opt ? (() => { const s = rows.reduce((x, it) => { const v = line(it); return [x[0] + v.tv, x[1] + v.ta, x[2] + v.tot]; }, [0, 0, 0]);
      return `<tfoot><tr><td colspan="5">Total</td><td class="r nw">${n2(s[0])}</td><td class="r nw">${n2(s[1])}</td><td class="r nw">${n2(s[2])}</td></tr></tfoot>`; })() : "";
    return `<table class="t-it${opt ? " t-opt" : ""}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>`;
  };
  const optBlock = optl.length ? `<div class="t-opth">Optional items — not included in the total above</div>${table(optl, true)}
    <p class="t-small">To add any of these, just reply to our email or call us — we will send a revised quotation.</p>` : "";
  const termsBlock = `<div class="t-tc"><div><h4>Terms &amp; Conditions</h4><div class="rich" data-terms></div></div><div class="t-sg">${sign}</div></div>`;
  let body = "";
  if (L === "d") body = `<div class="${cls} tq tD">
    <div class="t-hd">${logo}<div class="t-qt"><h1>${h(title)}</h1><div class="t-u"></div><div># <b>${h(q.quote_no)}</b></div></div></div>
    <div class="t-strip"><div><span>Date</span><b>${h(day)}</b></div><div><span>${h(vLbl)}</span><b>${h(valid)}</b></div><div><span>Reference</span><b>${h(q.ref || "—")}</b></div><div><span>Your contact</span><b>${h(contact)}</b></div></div>
    <div class="t-body">
      <div class="t-pp"><div><h4>From</h4><div class="t-n">${h(co.name || "")}</div>${h(co.address || "")}</div>
        <div><h4>Bill to</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Attn: <b>${h(to.contact)}</b>` : ""}</div>
        <div><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div></div>
      ${L === "d" ? moreBox.replace(/<div><span>Your reference<\/span><b>[^<]*<\/b><\/div>/, "").replace('<div class="t-more"></div>', "") : moreBox}${refBox}${table(incl)}
      <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
      ${optBlock}${note}
      <div class="t-three"><div><h4>Our tax details</h4>${ours}</div><div><h4>Customer tax</h4>${theirs}</div><div><h4>Bank details</h4>${bank}</div></div>
      ${termsBlock}</div>
    <div class="t-bt"><span>${h(co.website || "")}${reach ? " · " + h(reach) : ""}</span><span>Computer generated ${kind} — signature not required</span></div></div>`;
  else if (L === "f") body = `<div class="${cls} tq tF">
    <div class="t-lh">${logo}<div class="t-ad"><b>${h(co.name || "")}</b><br>${h(co.address || "")}<br>${co.gstin ? "GSTIN " + h(co.gstin) : ""}${co.website ? " · " + h(co.website) : ""}</div></div>
    <div class="t-rule"></div><div class="t-tt"><h1>${h(title)}</h1></div>
    <div class="t-box"><div><h4>To</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Kind Attn: <b>${h(to.contact)}</b>` : ""}</div><div><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div></div>
    <div class="t-meta"><div><span>${h(noLabel)}</span><b>${h(q.quote_no)}</b></div><div><span>Date</span><b>${h(day)}</b></div><div><span>${h(vLbl)}</span><b>${h(valid)}</b></div><div><span>Prepared by</span><b>${h(contact)}</b></div></div>
    ${more.length ? `<div class="t-meta t-meta2">${more.map(([k, v]) => `<div><span>${h(k)}</span><b>${h(v)}</b></div>`).join("")}</div>` : ""}
    ${refBox}${table(incl)}
    <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
    <div class="t-low"><div><h4>Our details</h4>${ours}</div><div><h4>Customer</h4>${theirs}</div><div><h4>Bank details</h4>${bank}</div></div>
    ${optBlock ? `<div class="t-gap">${optBlock}</div>` : ""}${note}
    ${termsBlock}<div class="t-cg">This is a computer generated ${kind}.${reach ? " · " + h(reach) : ""}</div></div>`;
  else body = `<div class="${cls} tq tA">
    <div class="t-hd"><div>${logo}<div class="t-from">${h(co.address || "")}</div></div><div class="t-ttl"><h1>${h(title)}</h1><div># <b>${h(q.quote_no)}</b></div><div>Date: <b>${h(day)}</b></div></div></div>
    <div class="t-cards"><div class="t-cd"><h4>Bill to</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Contact: <b>${h(to.contact)}</b>` : ""}</div>
      <div class="t-cd"><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div>
      <div class="t-cd"><h4>${h(info)}</h4>${kv([vRow, ...more, ["Your contact", contact], ["Phone", rep.phone || co.mobile], ["Email", rep.email || co.email]])}</div></div>
    ${refBox}${table(incl)}
    <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
    ${optBlock}${note}
    <div class="t-foot3"><div class="t-cd"><h4>Our details</h4>${ours}</div><div class="t-cd"><h4>Customer tax</h4>${theirs}</div><div class="t-cd"><h4>Bank details</h4>${bank}</div></div>
    ${termsBlock}
    <div class="t-bt">${h(co.name || "")}${co.website ? " · " + h(co.website) : ""} · Computer generated ${kind} — signature not required</div></div>`;
  const what = /proforma/i.test(title) ? "Proforma" : "Quotation";
  if (pages) return { html: twoPages(), pick: p };
  const annex = `<div class="${cls} annex tq t${L.toUpperCase()}" data-annex hidden data-pdf-break><div class="t-anx"><h2>ANNEXURE · ${what} # ${h(q.quote_no)}</h2><div class="rich"></div></div></div>`;
  return { html: body + annex, pick: p };

  // ---- the PDF: always 2 pages, each exactly one A4 sheet (qpdf.js fits each [data-pdf-page] to a page)
  //  page 1 = the offer: header, parties, items, totals, optional items, note
  //  page 2 = the paperwork: tax + bank details, terms & conditions, signature, annexure
  function twoPages() {
    const foot = (n) => `<span>${h(co.website || co.name || "")}${reach ? " · " + h(reach) : ""}</span><span>Computer generated ${kind} — signature not required · <span data-pgn>Page ${n} of 2</span></span>`;
    const annexBox = `<div class="t-anx2" data-annex hidden><h4>Annexure</h4><div class="rich"></div></div>`;
    let p1 = "", p2 = "";
    if (L === "d") {
      p1 = `<div class="t-hd">${logo}<div class="t-qt"><h1>${h(title)}</h1><div class="t-u"></div><div># <b>${h(q.quote_no)}</b></div></div></div>
        <div class="t-strip"><div><span>Date</span><b>${h(day)}</b></div><div><span>${h(vLbl)}</span><b>${h(valid)}</b></div><div><span>Reference</span><b>${h(q.ref || "—")}</b></div><div><span>Your contact</span><b>${h(contact)}</b></div></div>
        <div class="t-body">
          <div class="t-pp"><div><h4>From</h4><div class="t-n">${h(co.name || "")}</div>${h(co.address || "")}</div>
            <div><h4>Bill to</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Attn: <b>${h(to.contact)}</b>` : ""}</div>
            <div><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div></div>
          ${moreBox.replace(/<div><span>Your reference<\/span><b>[^<]*<\/b><\/div>/, "").replace('<div class="t-more"></div>', "")}${refBox}${table(incl)}
          <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
          ${optBlock}${note}</div>`;
      p2 = `<div class="t-body">
          <div class="t-three t-three2"><div><h4>Our tax details</h4>${ours}</div><div><h4>Customer tax</h4>${theirs}</div><div><h4>Bank details</h4>${bank}</div></div>
          ${termsBlock}${annexBox}</div>`;
      return `<div class="${cls} tq tD tq-pages"><section class="tq-pg" data-pdf-page>${p1}<div class="t-bt">${foot(1)}</div></section>
        <section class="tq-pg" data-pdf-page>${p2}<div class="t-bt">${foot(2)}</div></section></div>`;
    }
    if (L === "f") {
      p1 = `<div class="t-lh">${logo}<div class="t-ad"><b>${h(co.name || "")}</b><br>${h(co.address || "")}<br>${co.gstin ? "GSTIN " + h(co.gstin) : ""}${co.website ? " · " + h(co.website) : ""}</div></div>
        <div class="t-rule"></div><div class="t-tt"><h1>${h(title)}</h1></div>
        <div class="t-box"><div><h4>To</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Kind Attn: <b>${h(to.contact)}</b>` : ""}</div><div><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div></div>
        <div class="t-meta"><div><span>${h(noLabel)}</span><b>${h(q.quote_no)}</b></div><div><span>Date</span><b>${h(day)}</b></div><div><span>${h(vLbl)}</span><b>${h(valid)}</b></div><div><span>Prepared by</span><b>${h(contact)}</b></div></div>
        ${more.length ? `<div class="t-meta t-meta2">${more.map(([k, v]) => `<div><span>${h(k)}</span><b>${h(v)}</b></div>`).join("")}</div>` : ""}
        ${refBox}${table(incl)}
        <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
        ${optBlock ? `<div class="t-gap">${optBlock}</div>` : ""}${note}`;
      p2 = `<div class="t-low t-low2"><div><h4>Our details</h4>${ours}</div><div><h4>Customer</h4>${theirs}</div><div><h4>Bank details</h4>${bank}</div></div>
        ${termsBlock}${annexBox}`;
      return `<div class="${cls} tq tF tq-pages"><section class="tq-pg" data-pdf-page>${p1}<div class="t-cg">This is a computer generated ${kind}.${reach ? " · " + h(reach) : ""} · <span data-pgn>Page 1 of 2</span></div></section>
        <section class="tq-pg" data-pdf-page>${p2}<div class="t-cg">This is a computer generated ${kind}.${reach ? " · " + h(reach) : ""} · <span data-pgn>Page 2 of 2</span></div></section></div>`;
    }
    p1 = `<div class="t-hd"><div>${logo}<div class="t-from">${h(co.address || "")}</div></div><div class="t-ttl"><h1>${h(title)}</h1><div># <b>${h(q.quote_no)}</b></div><div>Date: <b>${h(day)}</b></div></div></div>
      <div class="t-cards"><div class="t-cd"><h4>Bill to</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Contact: <b>${h(to.contact)}</b>` : ""}</div>
        <div class="t-cd"><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div>
        <div class="t-cd"><h4>${h(info)}</h4>${kv([vRow, ...more, ["Your contact", contact], ["Phone", rep.phone || co.mobile], ["Email", rep.email || co.email]])}</div></div>
      ${refBox}${table(incl)}
      <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
      ${optBlock}${note}`;
    p2 = `<div class="t-foot3 t-foot32"><div class="t-cd"><h4>Our details</h4>${ours}</div><div class="t-cd"><h4>Customer tax</h4>${theirs}</div><div class="t-cd"><h4>Bank details</h4>${bank}</div></div>
      ${termsBlock}${annexBox}`;
    return `<div class="${cls} tq tA tq-pages"><section class="tq-pg" data-pdf-page>${p1}<div class="t-bt">${h(co.name || "")}${co.website ? " · " + h(co.website) : ""} · Computer generated ${kind} · <span data-pgn>Page 1 of 2</span></div></section>
      <section class="tq-pg" data-pdf-page>${p2}<div class="t-bt">${h(co.name || "")}${co.website ? " · " + h(co.website) : ""} · Computer generated ${kind} · <span data-pgn>Page 2 of 2</span></div></section></div>`;
  }
}

/** after the HTML is in the page: the rich terms + the annexure */
export function tplFill(root, q) {
  const terms = q.terms_html || textToHtml(q.notes), t = root.querySelector("[data-terms]");
  if (terms && t) renderRich(t, terms);
  const ax = root.querySelector("[data-annex]");
  if (q.annexure_html && ax) { renderRich(ax.querySelector(".rich"), q.annexure_html); ax.hidden = false; }
}
