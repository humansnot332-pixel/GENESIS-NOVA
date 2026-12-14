// Public, read-only quotation page for customers (no login).
// The link is quote.html#<token>; the token never leaves the browser in URLs/referrers.
import { CONFIG } from "./config.js";
import { renderRich, textToHtml } from "./rte.js";
import { pickData, fmtIN, fmtRound, amountWords } from "./qpick.js";
import { quoteStrip } from "./fest.js";

const app = document.getElementById("app");
const token = decodeURIComponent(location.hash.slice(1).split("&")[0] || "");
// &pdf=1 → the CRM turns this page into the PDF it mails (a plain PDF — the customer cannot change the items); never counts as a view
const pdfMode = /[#&]pdf=1\b/.test(location.hash);
const preview = pdfMode || /[#&]p=1\b/.test(location.hash);
// &print=1 (with pdf=1) → the same layout for the CRM's Print button: printed tick marks instead of PDF boxes
const printMode = pdfMode && /[#&]print=1\b/.test(location.hash);
if (pdfMode) document.documentElement.classList.add("pdfmode");
if (printMode) document.documentElement.classList.add("printmode");
const h = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n) => Math.round((+n + Number.EPSILON) * 100) / 100;
const dt = (d) => d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";

async function call(action = "view", note = null, options = null) {
  const res = await fetch(CONFIG.SUPABASE_URL + "/rest/v1/rpc/quote_public", {
    method: "POST",
    headers: { apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: "Bearer " + CONFIG.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ p_token: token, p_action: action, p_note: note, p_preview: preview, ...(options ? { p_options: options } : {}) }),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

// the look of the PDF: its design (d / f / a / erp — migration 168) + on festival days a thin festive strip
// (the quotation's own date decides — migration 167). Never blocks the page: on any trouble → the old ERP layout, no strip.
async function look() {
  try {
    const res = await fetch(CONFIG.SUPABASE_URL + "/rest/v1/rpc/quote_look", {
      method: "POST",
      headers: { apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: "Bearer " + CONFIG.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token }),
    });
    const v = res.ok ? await res.json() : null;
    return { layout: v?.layout || "erp", fest: v?.fest?.key ? quoteStrip(v.fest.key, v.fest.date) : "" };
  } catch { return { layout: "erp", fest: "" }; }
}

// totals of a set of items, exactly like the CRM (line → paise; GST per rate → paise)
function calc(q, items) {
  const base = {}; let sub = 0;
  items.forEach((it) => { const t = r2((+it.qty || 0) * (+it.price || 0)); sub += t; base[+it.tax || 0] = (base[+it.tax || 0] || 0) + t; });
  const a = String(q.company.state || "").trim().toLowerCase(), b = String(q.to.state || "").trim().toLowerCase();
  const inter = !!(a && b && a !== b), lines = []; let tax = 0;
  Object.keys(base).map(Number).sort((x, y) => x - y).forEach((rt) => {
    if (!rt) return; const t = r2(base[rt] * rt / 100); tax += t;
    if (inter) lines.push([`IGST ${rt}%`, t]); else { const c = r2(t / 2); lines.push([`CGST ${rt / 2}%`, c], [`SGST ${rt / 2}%`, r2(t - c)]); }
  });
  const raw = r2(r2(sub) + r2(tax));
  return { sub: r2(sub), tax: r2(tax), grand: q.round_off === false ? raw : Math.round(raw), lines };
}
const niceDay = (s) => s ? new Date(String(s).slice(0, 10) + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "";
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;   // the date on the wall here (toISOString gives UTC: a day early in India before 5:30 am / for local midnights)
const plusDays = (s, n) => { const d = new Date(String(s).slice(0, 10) + "T00:00:00"); d.setDate(d.getDate() + n); return localDay(d); };
function termRows(q) {
  const rows = [["Valid till", q.date ? niceDay(plusDays(q.date, +q.validity_days || 7)) : ""], ["Payment terms", q.payment_terms], ["Delivery", q.delivery], ["Your reference", q.ref]];
  const a = q.amc;
  if (a?.start) {
    const e = new Date(a.start + "T00:00:00"); e.setMonth(e.getMonth() + (+a.months || 12)); e.setDate(e.getDate() - 1);
    rows.push(["AMC period", `${niceDay(a.start)} – ${niceDay(localDay(e))} (${+a.months || 12} months)`], ["Coverage", a.coverage], ["Preventive visits", a.pm], ["Standby", a.standby],
      ["Billing", (a.billing || "") + (/monthly|quarterly/i.test(a.billing || "") && a.bill_day ? `, bill on day ${a.bill_day}` : "")]);
  }
  return rows.filter(([, v]) => v);
}
// one line like the reference: Sr | Description | Taxation | HSN/SAC | Qty | Lic. Qty | Warranty | Price(Unit) | Taxable Value | Tax Amount | Total
const n2 = (v) => (+v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rowHtml = (it, i) => { const tv = r2((+it.qty || 0) * (+it.price || 0)), ta = r2(tv * (+it.tax || 0) / 100);
  return `<td class="c">${i + 1}</td><td><pre class="pn">${h(it.desc)}</pre>${it.details ? `<pre class="mu dt">${h(it.details)}</pre>` : ""}</td><td class="nw">GST @${h(+it.tax || 0)}%</td><td class="c">${h(it.hsn || "------")}</td>
    <td class="c nw">${h(it.qty)}(${h(it.unit || "Number")})</td><td class="c">${h(it.lic || "N/A")}</td><td class="c nw">${h(it.warranty || "-----")}</td><td class="r">${n2(it.price)}</td><td class="r">${n2(tv)}</td><td class="r">${n2(ta)}</td><td class="r">${n2(tv + ta)}</td>`; };
const COLS = 11;
const totRow = (l, v, ck, cls = "tot") => `<tr class="${cls}"><td colspan="${COLS - 3 + (ck ? 1 : 0)}" class="nob"></td><td colspan="2" class="r lb">${l}</td><td class="r">${v}</td></tr>`;

function respBox(q) {
  if (q.response === "accepted") return `<div class="note ok">✅ You accepted this quotation on ${h(dt(q.response_at))}${q.options_added || q.options_removed ? " with your own selection of items" : ""}. Our team will contact you shortly with the next steps. Thank you!</div>`;
  if (q.status === "lost") return `<div class="note w">This quotation is no longer active. Please contact us for an updated offer.</div>`;
  return `<div id="resp">${q.response === "changes" ? `<div class="note w">✏️ You requested changes on ${h(dt(q.response_at))}. We'll send a revised quotation soon.</div>` : ""}
    <div class="actions"><button class="pri" id="acc">✅ Accept quotation</button><button id="chg">✏️ Request changes</button><button id="pr">🖨 Print / Save PDF</button></div>
    <div id="chgBox" hidden><textarea id="chgNote" maxlength="1000" placeholder="Tell us what you would like changed (quantity, model, price, delivery…)"></textarea>
      <div class="actions"><button class="pri" id="chgSend">Send request</button></div></div></div>`;
}

function render(q) {
  const co = q.company || {}, to = q.to || {}, rep = q.rep || {};
  // n = the item's place in the saved quotation (sent by the server as i)
  const all = (q.items || []).map((it, k) => ({ ...it, n: Number.isInteger(it.i) ? it.i : k }));
  const inc = all.filter((it) => !it.opt), opt = all.filter((it) => it.opt);
  // customers cannot change the items any more — they accept the offer as it is or ask for changes
  // (ticking / optional items are for our team, in the CRM's quotation editor)
  const canPick = false;
  const head = (ck) => `<thead><tr>${ck ? '<th class="ck"></th>' : ""}<th class="c">Sr. No.</th><th>Description</th><th>Taxation</th><th class="c">HSN/SAC Code</th><th class="c">Qty.</th><th class="c">Lic. Qty.</th><th class="c">Warranty</th><th class="r">Price(Unit)</th><th class="r">Taxable Value</th><th class="r">Tax Amount</th><th class="r">Total</th></tr></thead>`;
  document.title = `Quotation ${q.quote_no} · ${co.name || ""}`;
  app.innerHTML = `<div class="card">${q._fest || ""}
    <div class="hd"><div><h1>${h(co.name || "")}</h1><div class="mu">${h(co.address || "")}</div><div class="mu">${co.gstin ? "GSTIN: " + h(co.gstin) : ""}${co.pan ? " · PAN: " + h(co.pan) : ""}</div></div>
      <div class="r"><h2>QUOTATION</h2><div>No: <b>${h(q.quote_no)}</b></div><div class="mu">Date: ${h(dt(q.date))}</div></div></div>
    <div><b>To:</b> ${h(to.name || "")}${to.address ? "<br>" + h(to.address) : ""}${to.state ? ", " + h(to.state) : ""}${to.gstin ? "<br>GSTIN: " + h(to.gstin) : ""}${to.contact ? "<br>Kind Attn: " + h(to.contact) : ""}</div>
    ${q.site?.address ? `<div style="margin-top:6px"><b>Delivery / site:</b> ${h(q.site.address)}</div>` : ""}
    ${termRows(q).length ? `<div class="terms">${termRows(q).map(([k, v]) => `<div><span class="mu">${h(k)}</span><b>${h(v)}</b></div>`).join("")}</div>` : ""}
    ${canPick ? `<p class="pickhint">${pdfMode ? "✔ <b>Tick the items you want in this PDF</b> — the total with GST updates by itself. Then save the PDF and reply to our email with it to confirm.<br><span class=\"mu\">Open it in <b>Google Chrome or Adobe Acrobat Reader</b> — Microsoft Edge, Mac Preview, Safari and phone viewers show the ticks but do not update the total.</span>"
      : "✔ <b>Tick the items you want</b> — the total with GST updates instantly. Accepting confirms exactly your selection."}</p>
    <div class="tw pick"><table>${head(true)}<tbody>
      ${all.map((it, k) => `<tr data-row="${it.n}" class="${it.opt ? "" : "on"}"><td class="ck"${pdfMode ? ` data-pk="${it.n}"` : ""}><input type="checkbox" data-pi="${it.n}" ${it.opt ? "" : "checked"} aria-label="Include ${h(String(it.desc || "item").slice(0, 80))}"></td>${rowHtml(it, k).replace('<pre class="pn">', it.opt ? '<span class="otag">Optional</span><pre class="pn">' : '<pre class="pn">')}</tr>`).join("")}
      </tbody><tbody id="tots"></tbody></table></div>
    <div class="selsum" id="selSum" hidden></div>`
    : `<div class="tw"><table>${head(false)}<tbody>
      ${inc.map((it, i) => `<tr>${rowHtml(it, i)}</tr>`).join("")}
      ${totRow("Sub Total", n2(q.subtotal), false)}
      ${calc(q, inc).lines.concat(+q.round_amt ? [["Round off", +q.round_amt]] : []).map(([l, v]) => totRow(h(l), n2(v), false)).join("")}
      ${totRow("Grand Total (incl. GST)", inr(q.grand_total), false, "grand")}</tbody></table></div>
    ${opt.length ? `<div class="blk optbox"><b class="t">${q.response === "accepted" ? "Not included in your order" : "Optional items — not included in the total"}</b>
      <div class="tw" style="margin:6px 0"><table>${head(false)}<tbody>${opt.map((it, i) => `<tr>${rowHtml(it, i)}</tr>`).join("")}</tbody></table></div></div>` : ""}`}
    ${q.note ? `<div class="blk"><b class="t">Note</b><pre>${h(q.note)}</pre></div>` : ""}
    <div class="blk" id="qTerms" hidden><b class="t">Terms &amp; Conditions</b><div class="rich"></div></div>
    ${co.bank ? `<p class="mu"><b>Bank:</b> ${h(co.bank)} · A/c ${h(co.acno || "")} · ${h(co.branch || "")} · IFSC ${h(co.ifsc || "")}</p>` : ""}
    ${rep.name ? `<p class="qrep" style="margin-top:18px"><span class="mu">Prepared by / your contact:</span> <b>${h(rep.name)}</b>${rep.designation ? ", " + h(rep.designation) : ""}<br>
      <span class="mu">${rep.phone ? `📞 <a href="tel:${h(String(rep.phone).replace(/[^\d+]/g, ""))}">${h(rep.phone)}</a>` : ""}${rep.phone && rep.email ? " · " : ""}${rep.email ? `✉️ <a href="mailto:${h(rep.email)}">${h(rep.email)}</a>` : ""}</span></p>` : ""}
    ${pdfMode ? "" : respBox(q)}
  </div>
  <div class="card annex" id="qAnnex" hidden${pdfMode ? " data-pdf-break" : ""}><div class="hd"><h2>ANNEXURE</h2><div class="mu">Quotation No. ${h(q.quote_no)} · ${h(dt(q.date))}</div></div><div class="rich"></div></div>
  <p class="mu" style="text-align:center;margin-top:14px">${h(co.name || "")}${co.website ? " · " + h(co.website) : ""}</p>`;
  const $ = (id) => document.getElementById(id);
  const terms = q.terms_html || textToHtml(q.notes);
  if (terms) { renderRich($("qTerms").querySelector(".rich"), terms); $("qTerms").hidden = false; }
  if (q.annexure_html) { renderRich($("qAnnex").querySelector(".rich"), q.annexure_html); $("qAnnex").hidden = false; }
  $("pr")?.addEventListener("click", () => print());
  $("chg")?.addEventListener("click", () => { $("chgBox").hidden = false; $("chgNote").focus(); });

  // the customer's ticks → live totals with GST (same rounding as the CRM and the server)
  const chosen = () => all.filter((it) => app.querySelector(`[data-pi="${it.n}"]`)?.checked);
  const isOriginal = () => { const c = chosen(); return c.length === inc.length && c.every((it) => !it.opt); };
  // PDF: a total row for every GST rate in the table, values the PDF fills in again when a box is ticked
  if (pdfMode && canPick) {
    const items = []; all.forEach((it) => { items[it.n] = it; });
    const a = String(q.company?.state || "").trim().toLowerCase(), b = String(q.to?.state || "").trim().toLowerCase();
    const p = pickData(items, { inter: !!(a && b && a !== b), roundOff: q.round_off, showOptional: true });
    const row = (l, v, key, cls = "tot") => `<tr class="${cls}"><td colspan="${COLS - 2}" class="nob"></td><td colspan="2" class="r lb">${l}</td><td class="r" data-tot="${key}">${v}</td></tr>`;
    $("tots").innerHTML = row("Sub Total", fmtIN(p.T.sub), "sub") + p.labels.map((l, k) => row(h(l), fmtIN(p.T.lines[k]), "l" + k)).join("")
      + (p.O ? row("Round off", fmtRound(p.T.round), "round") : "") + row("Grand Total (incl. GST) ₹", fmtIN(p.T.grand), "grand", "grand");
    window.__pick = p;
    return;
  }
  const refresh = () => {
    if (!canPick) return;
    const c = chosen(), t = calc(q, c), round = r2(t.grand - (t.sub + t.tax));
    app.querySelectorAll("[data-pi]").forEach((cb) => cb.closest("tr").classList.toggle("on", cb.checked));
    $("tots").innerHTML = totRow("Sub Total", n2(t.sub), true)
      + t.lines.concat(round ? [["Round off", round]] : []).map(([l, v]) => totRow(h(l), n2(v), true)).join("")
      + totRow("Grand Total (incl. GST)", inr(t.grand), true, "grand");
    const box = $("selSum"), acc = $("acc"), orig = isOriginal();
    box.hidden = orig;
    box.innerHTML = !c.length ? "Please tick at least one item."
      : `Your selection: <b>${c.length} of ${all.length}</b> item${all.length > 1 ? "s" : ""} · Total incl. GST <b>${inr(t.grand)}</b> <button type="button" class="lnk" id="selReset">↺ Back to our offer</button>`;
    box.classList.toggle("bad", !c.length);
    $("selReset")?.addEventListener("click", () => { app.querySelectorAll("[data-pi]").forEach((cb) => { cb.checked = !all.find((it) => String(it.n) === cb.dataset.pi)?.opt; }); refresh(); });
    if (acc) { acc.disabled = !c.length; acc.textContent = `✅ Accept quotation — ${inr(t.grand)}`; }
  };
  app.querySelectorAll("[data-pi]").forEach((cb) => cb.addEventListener("change", refresh));
  // tapping anywhere on the row ticks it (easy on a phone)
  app.querySelectorAll(".pick tbody:first-of-type tr").forEach((tr) => tr.addEventListener("click", (e) => {
    if (e.target.closest("input, a, button")) return;
    const cb = tr.querySelector("[data-pi]"); if (cb) { cb.checked = !cb.checked; refresh(); }
  }));
  refresh();

  const send = async (action, note, btn, options = null) => {
    btn.disabled = true;
    try {
      const r = await call(action, note, options);
      if (r.error === "slow_down") { alert("Please wait a minute before sending again."); btn.disabled = false; return; }
      if (r.error && r.error !== "already_accepted") throw new Error(r.error);
      render(r.error ? { ...q, response: "accepted" } : r);
    } catch { alert("Could not send — please check your internet and try again."); btn.disabled = false; }
  };
  $("acc")?.addEventListener("click", (e) => {
    const c = canPick ? chosen() : inc; if (!c.length) return;
    const total = inr(calc(q, c).grand), orig = !canPick || isOriginal();
    const msg = orig ? `Accept quotation ${q.quote_no} for ${total} (incl. GST)?` : `Accept quotation ${q.quote_no} with your selection of ${c.length} item${c.length > 1 ? "s" : ""} — ${total} (incl. GST)?`;
    if (confirm(msg)) send("accepted", null, e.target, orig ? null : { sel: c.map((it) => ({ i: it.n, d: String(it.desc || "") })) });
  });
  $("chgSend")?.addEventListener("click", (e) => {
    let n = $("chgNote").value.trim(); if (!n) return $("chgNote").focus();
    if (canPick && !isOriginal()) n = (`My selection: ${chosen().map((it) => it.desc).join(", ") || "none"} (${inr(calc(q, chosen()).grand)} incl. GST). ` + n).slice(0, 1000);
    send("changes", n, e.target);
  });
}


// =====================================================================
//  The PDF / print layout — Genesis's ERP "Proposal" format (blue bars, From / To / Ship To,
//  Quotation Details + query contact, items, totals, statutory details, terms + signatory),
//  items (optional ones in their own box, not in the total) — a plain document, nothing for the customer to tick.
// =====================================================================
function renderProposal(q) {
  const co = q.company || {}, to = q.to || {}, rep = q.rep || {};
  const all = (q.items || []).map((it, k) => ({ ...it, n: Number.isInteger(it.i) ? it.i : k }));
  const items = []; all.forEach((it) => { items[it.n] = it; });
  const a = String(co.state || "").trim().toLowerCase(), b = String(to.state || "").trim().toLowerCase();
  const p = pickData(items, { inter: !!(a && b && a !== b), roundOff: q.round_off, showOptional: true });
  const kv = (rows) => `<table class="kv"><tbody>${rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => `<tr><td>${h(k)}</td><td>${h(v)}</td></tr>`).join("")}</tbody></table>`;
  const det = [["Quotation No.", q.quote_no], ["Quotation Date", niceDay(q.date)], ["Quotation Validity", `${+q.validity_days || 7} Days`], ...termRows(q)];
  const half = Math.ceil(det.length / 2);
  const who = rep.name ? [["Name", rep.name + (rep.designation ? ` (${rep.designation})` : "")], ["Mobile No.", rep.phone || "Not Applicable"], ["Email", rep.email || co.email || ""]]
    : [["Name", co.contact || co.name], ["Mobile No.", co.mobile || ""], ["Email", co.email || ""]];
  const pan = (g) => /^\d{2}[A-Z]{5}\d{4}[A-Z]/i.test(g || "") ? String(g).slice(2, 12).toUpperCase() : "N/A";
  const ship = q.site?.address ? [to.name, q.site.address] : [to.name, [to.address, to.state].filter(Boolean).join(", ")];
  const incl = p.N.map((idx) => items[idx]).filter((it) => !it.opt), optl = q.show_optional === false ? [] : p.N.map((idx) => items[idx]).filter((it) => it.opt);
  const rows = incl.map((it, k) => `<tr>${rowHtml(it, k)}</tr>`).join("");
  const optRows = optl.map((it, k) => `<tr>${rowHtml(it, k)}</tr>`).join("");
  const tot = (l, v, key, cls = "") => `<tr class="${cls}"><td>${l}</td><td class="r"${printMode ? "" : ` data-tot="${key}"`}>${v}</td></tr>`;
  document.title = `Quotation ${q.quote_no} · ${co.name || ""}`;
  app.innerHTML = `<div class="card prop">${q._fest || ""}
    <div class="bar title">Quotation # ${h(q.quote_no)}</div>
    <div class="box grid3">
      <div class="from"><div><span class="lbl">From:</span>${co.logo ? `<img src="${h(co.logo)}" alt="">` : ""}</div><div><div class="co">${h(co.name || "")}</div>${h(co.address || "")}</div></div>
      <div><span class="lbl">To:</span><div class="co">${h(to.name || "")}</div>${h([to.address, to.state].filter(Boolean).join(", "))}${to.contact ? `<br><b>Contact</b> : ${h(to.contact)}` : ""}</div>
      <div><span class="lbl">Ship To:</span><div class="co">${h(ship[0] || "")}</div>${h(ship[1] || "")}</div>
    </div>
    <div class="bar"><span>Quotation Details</span><span>For Quotation Query Contact</span></div>
    <div class="box grid3 dgrid">${kv(det.slice(0, half))}${kv(det.slice(half))}${kv(who)}</div>
    <table class="items"><thead><tr><th>Sr.<br>No.</th><th>Description</th><th>Taxation</th><th>HSN/SAC<br>Code</th><th>Qty.</th><th>Lic.<br>Qty.</th><th>Warranty</th><th class="r">Price(Unit)</th><th class="r">Total</th><th class="r">Tax Amount</th><th class="r">Total</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="sum"><div class="words"><b>Amount Payable (in Words) :</b> <span class="wv"${printMode ? "" : ` data-tot="words"`}>${h(amountWords(p.T.grand))}</span></div>
      <table class="tots"><tbody>${tot("<b>Sub Total</b>", `<b>${fmtIN(p.T.sub)}</b>`, "sub")}${p.labels.map((l, k) => tot(h(l), fmtIN(p.T.lines[k]), "l" + k)).join("")}
        ${p.O ? tot("Round off", fmtRound(p.T.round), "round") : ""}${tot("<b>Grand Total(₹)</b>", `<b>${fmtIN(p.T.grand)}</b>`, "grand", "grand")}</tbody></table></div>
    ${optl.length ? `<div class="bar">Optional items — not included in the total above</div>
    <table class="items"><thead><tr><th>Sr.<br>No.</th><th>Description</th><th>Taxation</th><th>HSN/SAC<br>Code</th><th>Qty.</th><th>Lic.<br>Qty.</th><th>Warranty</th><th class="r">Price(Unit)</th><th class="r">Total</th><th class="r">Tax Amount</th><th class="r">Total</th></tr></thead><tbody>${optRows}</tbody></table>
    <p class="mu" style="margin:6px 2px 0;font-size:12px">To add any of these, just reply to our email or call us — we will send a revised quotation.</p>` : ""}
    ${q.note ? `<div class="bar">Note</div><div class="box"><pre>${h(q.note)}</pre></div>` : ""}
    <div class="bar">Statutory &amp; Tax Details</div>
    <div class="box grid3 dgrid">
      <div><div class="th">${h(co.name || "")}</div>${kv([["PAN", co.pan], ["GST No.", co.gstin], ["MSME No.", co.msme]])}</div>
      <div><div class="th">${h(to.name || "")}</div>${kv([["GST No.", to.gstin || "N/A"], ["PAN", pan(to.gstin)]])}</div>
      <div><div class="th">Our Bank Details</div>${kv([["Name", co.bank], ["A/C No.", co.acno], ["Branch", co.branch], ["Code", co.ifsc]])}</div>
    </div>
    <div class="bar">Terms And Conditions</div>
    <div class="box tc"><div class="rich" id="pTerms"></div>
      <div class="sign"><b>For ${h(co.name || "")}</b>${co.stamp ? `<img src="${h(co.stamp)}" alt="">` : "<div style=\"height:70px\"></div>"}<b>Authorised Signatory</b></div></div>
    <div class="foot">Computer Generated Quotation. Signature &amp; Stamp Not Required.</div>
  </div>
  <div class="card annex prop" id="qAnnex" hidden data-pdf-break><div class="bar title">ANNEXURE · Quotation # ${h(q.quote_no)}</div><div class="box"><div class="rich"></div></div></div>`;
  const terms = q.terms_html || textToHtml(q.notes);
  if (terms) renderRich(document.getElementById("pTerms"), terms);
  if (q.annexure_html) { renderRich(document.querySelector("#qAnnex .rich"), q.annexure_html); document.getElementById("qAnnex").hidden = false; }
  window.__pick = p;
}

// =====================================================================
//  New PDF designs (the CRM's "PDF design" dropdown): D Signature · F Letterhead · A Corporate.
//  Same data and totals as the ERP layout above — HSN, Lic. Qty, warranty, customer GST, round-off, Ship To,
//  statutory + bank details, terms, stamp, optional items, note, annexure. Styles: quote.html (.tq).
// =====================================================================
const TPL = { d: "Signature", f: "Letterhead", a: "Corporate" };
function renderTpl(q, L) {
  const co = q.company || {}, to = q.to || {}, rep = q.rep || {};
  const all = (q.items || []).map((it, k) => ({ ...it, n: Number.isInteger(it.i) ? it.i : k }));
  const items = []; all.forEach((it) => { items[it.n] = it; });
  const a = String(co.state || "").trim().toLowerCase(), b = String(to.state || "").trim().toLowerCase();
  const p = pickData(items, { inter: !!(a && b && a !== b), roundOff: q.round_off, showOptional: true });
  const incl = p.N.map((idx) => items[idx]).filter((it) => !it.opt), optl = q.show_optional === false ? [] : p.N.map((idx) => items[idx]).filter((it) => it.opt);
  const pan = (g) => /^\d{2}[A-Z]{5}\d{4}[A-Z]/i.test(g || "") ? String(g).slice(2, 12).toUpperCase() : "N/A";
  const addr = [to.address, to.state].filter(Boolean).join(", ");
  const ship = q.site?.address ? q.site.address : addr;
  const day = niceDay(q.date), valid = q.date ? niceDay(plusDays(q.date, +q.validity_days || 7)) : "";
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
  const termsBlock = `<div class="t-tc"><div><h4>Terms &amp; Conditions</h4><div class="rich" id="pTerms"></div></div><div class="t-sg">${sign}</div></div>`;
  let body = "";
  if (L === "d") body = `<div class="card tq tD">${q._fest || ""}
    <div class="t-hd">${logo}<div class="t-qt"><h1>QUOTATION</h1><div class="t-u"></div><div># <b>${h(q.quote_no)}</b></div></div></div>
    <div class="t-strip"><div><span>Date</span><b>${h(day)}</b></div><div><span>Valid till</span><b>${h(valid)}</b></div><div><span>Reference</span><b>${h(q.ref || "—")}</b></div><div><span>Your contact</span><b>${h(contact)}</b></div></div>
    <div class="t-body">
      <div class="t-pp"><div><h4>From</h4><div class="t-n">${h(co.name || "")}</div>${h(co.address || "")}</div>
        <div><h4>Bill to</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Attn: <b>${h(to.contact)}</b>` : ""}</div>
        <div><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div></div>
      ${L === "d" ? moreBox.replace(/<div><span>Your reference<\/span><b>[^<]*<\/b><\/div>/, "").replace('<div class="t-more"></div>', "") : moreBox}${table(incl)}
      <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
      ${optBlock}${note}
      <div class="t-three"><div><h4>Our tax details</h4>${ours}</div><div><h4>Customer tax</h4>${theirs}</div><div><h4>Bank details</h4>${bank}</div></div>
      ${termsBlock}</div>
    <div class="t-bt"><span>${h(co.website || "")}${reach ? " · " + h(reach) : ""}</span><span>Computer generated quotation — signature not required</span></div></div>`;
  else if (L === "f") body = `<div class="card tq tF">${q._fest || ""}
    <div class="t-lh">${logo}<div class="t-ad"><b>${h(co.name || "")}</b><br>${h(co.address || "")}<br>${co.gstin ? "GSTIN " + h(co.gstin) : ""}${co.website ? " · " + h(co.website) : ""}</div></div>
    <div class="t-rule"></div><div class="t-tt"><h1>QUOTATION</h1></div>
    <div class="t-box"><div><h4>To</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Kind Attn: <b>${h(to.contact)}</b>` : ""}</div><div><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div></div>
    <div class="t-meta"><div><span>Quotation No.</span><b>${h(q.quote_no)}</b></div><div><span>Date</span><b>${h(day)}</b></div><div><span>Valid till</span><b>${h(valid)}</b></div><div><span>Prepared by</span><b>${h(contact)}</b></div></div>
    ${more.length ? `<div class="t-meta t-meta2">${more.map(([k, v]) => `<div><span>${h(k)}</span><b>${h(v)}</b></div>`).join("")}</div>` : ""}
    ${table(incl)}
    <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
    <div class="t-low"><div><h4>Our details</h4>${ours}</div><div><h4>Customer</h4>${theirs}</div><div><h4>Bank details</h4>${bank}</div></div>
    ${optBlock ? `<div class="t-gap">${optBlock}</div>` : ""}${note}
    ${termsBlock}<div class="t-cg">This is a computer generated quotation.${reach ? " · " + h(reach) : ""}</div></div>`;
  else body = `<div class="card tq tA">${q._fest || ""}
    <div class="t-hd"><div>${logo}<div class="t-from">${h(co.address || "")}</div></div><div class="t-ttl"><h1>QUOTATION</h1><div># <b>${h(q.quote_no)}</b></div><div>Date: <b>${h(day)}</b></div></div></div>
    <div class="t-cards"><div class="t-cd"><h4>Bill to</h4><div class="t-n">${h(to.name || "")}</div>${h(addr)}${to.contact ? `<br>Contact: <b>${h(to.contact)}</b>` : ""}</div>
      <div class="t-cd"><h4>Ship to</h4><div class="t-n">${h(to.name || "")}</div>${h(ship)}</div>
      <div class="t-cd"><h4>Quotation info</h4>${kv([["Valid till", `${valid} (${+q.validity_days || 7} days)`], ...more, ["Your contact", contact], ["Phone", rep.phone || co.mobile], ["Email", rep.email || co.email]])}</div></div>
    ${table(incl)}
    <div class="t-sum"><div class="t-words">${words}</div><table class="t-tot"><tbody>${totRows}</tbody></table></div>
    ${optBlock}${note}
    <div class="t-foot3"><div class="t-cd"><h4>Our details</h4>${ours}</div><div class="t-cd"><h4>Customer tax</h4>${theirs}</div><div class="t-cd"><h4>Bank details</h4>${bank}</div></div>
    ${termsBlock}
    <div class="t-bt">${h(co.name || "")}${co.website ? " · " + h(co.website) : ""} · Computer generated quotation — signature not required</div></div>`;
  document.title = `Quotation ${q.quote_no} · ${co.name || ""}`;
  app.innerHTML = body + `<div class="card annex tq t${L.toUpperCase()}" id="qAnnex" hidden data-pdf-break><div class="t-anx"><h2>ANNEXURE · Quotation # ${h(q.quote_no)}</h2><div class="rich"></div></div></div>`;
  const terms = q.terms_html || textToHtml(q.notes);
  if (terms) renderRich(document.getElementById("pTerms"), terms);
  if (q.annexure_html) { renderRich(document.querySelector("#qAnnex .rich"), q.annexure_html); document.getElementById("qAnnex").hidden = false; }
  window.__pick = p;
}

(async () => {
  if (!token) { app.innerHTML = `<div class="center"><h1>Link incomplete</h1><p class="mu">Please open the full link that was shared with you.</p></div>`; return; }
  try {
    const [q, lk] = await Promise.all([call("view"), look()]);
    if (q && !q.error) q._fest = lk.fest;
    if (q.error) { if (pdfMode) window.__pdfError = q.error; app.innerHTML = `<div class="center"><h1>Quotation not found</h1><p class="mu">This link is invalid or has been withdrawn. Please contact your sales representative.</p></div>`; return; }
    if (pdfMode) (TPL[lk.layout] ? renderTpl(q, lk.layout) : renderProposal(q)); else render(q);
    if (pdfMode) {
      await document.fonts?.ready;
      await Promise.all([...document.images].map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })));
      window.__pdfReady = true;
    }
  } catch (e) {
    if (pdfMode) window.__pdfError = String(e?.message || e);
    app.innerHTML = `<div class="center"><h1>Could not load</h1><p class="mu">Please check your internet connection and refresh.</p></div>`;
  }
})();
