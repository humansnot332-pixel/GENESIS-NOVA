// =====================================================================
//  Genesis CRM — business suite
//  Products & vendor prices · Renewals (AMC) · Orders → Invoices →
//  Payments · Support tickets · Daily report & attendance · Duplicate
//  cleaner · Visit check-in · lead-drawer panel · quotation helpers.
// =====================================================================
import {
  sb, S, h, ic, inr, inrShort, num, dt, dOnly, ago, toast, fail, modal, closeModal, confirmBox, busy, formData,
  isMgr, isAdmin, teamMgr, mayEdit, viewNote, userName, assignable, toCSV, download, parseCSV, HOOK, canWork, statusBadge, online, srchFilter, srchBox, wireSrch, openTab,
} from "./core.js";
import { pdfTab } from "./qpdf.js";
import { openComposer, ensureWork } from "./comms.js";
import { L, isEn } from "./i18n.js";
import { filesHtml, wireFiles, loadFiles, uploadTicketFiles } from "./files.js";
import { pushCard } from "./push.js";
import { celebrate } from "./fx.js";
import { loadCatalog } from "./lprod.js";
import { dateState, dateRange, dateActive, dateBarHtml, wireDateBar, applyDates } from "./datebar.js";
const ORD_D = dateState("orders");

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const addDays = (d, n) => { const x = new Date(d + "T00:00:00"); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };
const daysTo = (d) => Math.round((new Date(d + "T00:00:00") - new Date(today() + "T00:00:00")) / 864e5);
const r2 = (n) => Math.round((+n + Number.EPSILON) * 100) / 100;
const opt = (list, sel) => list.map(([v, l]) => `<option value="${h(v)}" ${String(v) === String(sel ?? "") ? "selected" : ""}>${h(l)}</option>`).join("");
const empty = (hi, en) => `<div class="empty"><b>${h(L(hi, en))}</b></div>`;
async function leadsById(ids) {
  ids = [...new Set(ids.filter(Boolean))];
  if (!ids.length) return new Map();
  const { data } = await sb.from("leads").select("id, company, contact_name, email, phone, alt_phones, owner_id, lock_until, locked_at, status, city, address, state, gstin, products, email_count, reply_count, last_emailed_at, next_follow_up, category").in("id", ids);
  return new Map((data || []).map((l) => [l.id, l]));
}
async function fullLead(id) { const { data } = await sb.from("leads").select("*").eq("id", id).maybeSingle(); return data; }

// ---------- lead picker (type company → choose) ----------
function leadPickerHtml(id, lead, only = "") {      // only = a name that is not in the CRM (external OBF)
  return `<input class="input" id="${id}" autocomplete="off" placeholder="${h(L("Company ka naam likho…", "Type company name…"))}" value="${lead ? h(lead.company + " #" + lead.id) : h(only)}">`;
}
// an order that came from an OBF without a quotation: customer and items for its invoice are on the OBF
async function obfOf(orderId) {
  const { data: b } = await sb.from("obfs").select("customer, items, subtotal, tax_total, grand_total, extra_charges").eq("order_id", orderId).order("id", { ascending: false }).limit(1).maybeSingle();
  if (!b) return null;
  const c = b.customer || {}, extra = +b.extra_charges || 0;
  return { to_party: { name: c.name || "", address: c.address || "", gstin: c.gstin || "", contact: c.contact?.name || "", email: c.contact?.email || "", phone: c.contact?.mobile || c.contact?.tel || "" },
    items: [...(b.items || []).map((x) => ({ desc: x.desc, details: x.details || "", unit: x.unit || "", qty: +x.qty || 0, price: +x.rate || 0, tax: +x.tax || 0, hsn: x.hsn || "" })),
      ...(extra ? [{ desc: "Additional charges", details: "", unit: "", qty: 1, price: extra, tax: 0, hsn: "" }] : [])],
    subtotal: (+b.subtotal || 0) + extra, tax_total: +b.tax_total || 0, grand_total: +b.grand_total || 0 };
}
function wireLeadPicker(m, id) {
  const inp = $("#" + id, m);
  // v234 · smart search: words in any order, "&" / "Pvt Ltd" / small typos don't matter, best match first
  import("./lsearch.js").then(({ leadSuggest }) => leadSuggest(inp, { onPick: (l) => { inp.value = l.company + " #" + l.id; inp.dispatchEvent(new Event("change", { bubbles: true })); } }));
  return () => { const x = inp.value.match(/#(\d+)\s*$/); return x ? +x[1] : null; };
}

// =====================================================================
//  PRODUCTS & VENDOR PRICES
// =====================================================================
let PROD = null, COSTS = null;
// the costs, page by page too: the server sends at most 1,000 rows per request (a cost past the first 1,000 products was saved but never shown)
async function loadCosts() {
  const all = new Map();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.rpc("product_costs").order("id").range(from, from + 999);
    if (error) return null;
    (data || []).forEach((x) => all.set(x.id, x));
    if (!data || data.length < 1000) break;
  }
  return all;
}
export async function loadProducts(force = false) {
  if (PROD && !force) return PROD;
  const costP = isMgr() ? loadCosts() : null;   // starts now, beside the products
  // v280: the server sends at most 1,000 rows per request → read in pages (1,236+ products after the ERP import)
  const COLS = "id, brand, name, model, category, hsn, gst_rate, unit, sell_price, active, notes, pitch, pitch_hi, erp_id, sku, erp_category, quoted_n, quoted_won, quoted_last, quoted_last_at";
  const all = new Map();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await sb.from("products").select(COLS).order("brand").order("name").order("id").range(from, from + 999);
    if (error) { if (!all.size) throw error; break; }
    const n0 = all.size; (data || []).forEach((p) => all.set(p.id, p));
    if (!data || data.length < 1000 || all.size === n0) break;
  }
  PROD = [...all.values()];
  if (costP) COSTS = (await costP) || COSTS || new Map();      // no answer: what was known before stays
  return PROD;
}
// "Microsoft" + "Microsoft 365 Business" → "Microsoft 365 Business" (the brand only once)
export const prodLabel = (p) => [p.brand && !String(p.name || "").toLowerCase().startsWith(String(p.brand).toLowerCase() + " ") ? p.brand : "", p.name, p.model].filter(Boolean).join(" ");
const oldLabel = (p) => [p.brand, p.name, p.model].filter(Boolean).join(" ");
// how often a product was quoted (ERP + CRM quotations) — shown on the price list and used as a price hint
export const quotedHint = (p) => !p?.quoted_n ? "" : `📈 ${p.quoted_n}× ${L("quote hua", "quoted")}${p.quoted_won ? ` · ${p.quoted_won} won` : ""}${p.quoted_last ? ` · ${L("last", "last")} ${inr(p.quoted_last)}` : ""}${p.quoted_last_at ? ` (${new Date(p.quoted_last_at + "T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" })})` : ""}`;
export const costOf = (p) => { const c = COSTS?.get(p.id); return c ? (c.best_price != null && (c.cost_price == null || +c.best_price < +c.cost_price) ? +c.best_price : c.cost_price != null ? +c.cost_price : null) : null; };
export function findProduct(desc) {
  const d = String(desc || "").trim().toLowerCase(); if (!d || !PROD) return null;
  return PROD.find((p) => prodLabel(p).toLowerCase() === d || oldLabel(p).toLowerCase() === d || String(p.name).toLowerCase() === d)
    || PROD.find((p) => d.startsWith(prodLabel(p).toLowerCase()) || d.startsWith(oldLabel(p).toLowerCase())) || null;
}
export function productDatalist() {
  return `<datalist id="prodDL">${(PROD || []).filter((p) => p.active).map((p) => `<option value="${h(prodLabel(p))}">${p.sell_price ? h(inr(p.sell_price)) : ""}</option>`).join("")}</datalist>`;
}
export function marginHtml(items) {
  if (!isMgr() || !COSTS) return "";
  let rev = 0, cost = 0, known = 0;
  (items || []).forEach((it) => { const p = findProduct(it.desc); const c = p ? costOf(p) : null; const amt = (+it.qty || 0) * (+it.price || 0); if (c != null) { known++; rev += amt; cost += c * (+it.qty || 0); } });
  if (!known) return `<p class="mu" style="font-size:12px">🔒 ${h(L("Margin: product list se item chuno toh margin dikhega (sirf Manager ko)", "Margin: pick items from the product list to see margin (managers only)"))}</p>`;
  const mg = rev - cost, pct = rev ? (mg / rev) * 100 : 0;
  return `<div class="margin ${pct < 5 ? "bad" : pct < 10 ? "warn" : "good"}">🔒 ${h(L("Margin (sirf Manager)", "Margin (managers only)"))}: <b>${inr(mg)}</b> · ${pct.toFixed(1)}%${known < items.length ? ` <span class="mu">(${known}/${items.length} items)</span>` : ""}</div>`;
}

// brand look (initials badge colours) and the order sections appear in
const BRAND = { autodesk: ["A", "#0b0b0b"], adobe: ["Ad", "#eb1000"], trimble: ["T", "#0063a3"], microsoft: ["M", "#00a4ef"], chaos: ["C", "#e4002b"], lumion: ["L", "#1d3557"], "d5 render": ["D5", "#5b3df5"], genesis: ["G", "#0f766e"] };
const CAT_ORDER = ["Design software", "Rendering & visualisation", "Creative software", "Microsoft & productivity", "Other software", "AMC & facility management", "Desktops, laptops & servers", "Printers & scanners", "Displays & AV", "Parts & peripherals", "Networking", "CCTV & security systems", "IT security", "Storage & backup", "Cloud, email & domains", "Warranty & support packs", "Training", "Other solutions", "Laptop repairing", "Professional services"];
const CAT_ICON = { "Design software": "📐", "Rendering & visualisation": "🎨", "Creative software": "🖌", "Microsoft & productivity": "💼", "Other software": "🧩", "AMC & facility management": "🛠", "Desktops, laptops & servers": "🖥", "Printers & scanners": "🖨", "Displays & AV": "📺", "Parts & peripherals": "🔌", "Networking": "🌐", "CCTV & security systems": "📹", "IT security": "🛡", "Storage & backup": "💾", "Cloud, email & domains": "☁️", "Warranty & support packs": "🧾", "Training": "🎓", "Other solutions": "🏢", "Laptop repairing": "💻", "Professional services": "🎧" };
const CAT_SHOW = 12;   // a category shows this many until it is opened (the ERP list has 400+ in one category)
const brandBadge = (b) => { const k = String(b || "").toLowerCase(), x = BRAND[k] || [String(b || "?").slice(0, 2).toUpperCase(), "#64748b"]; return `<span class="pbadge" style="background:${x[1]}" title="${h(b || "")}">${h(x[0])}</span>`; };

function catalogueHtml(rows, mgr, open) {
  if (!rows.length) return `<div class="card">${empty("Kuch nahi mila", "Nothing found")}</div>`;
  const cats = [...new Set(rows.map((p) => p.category || L("Baaki", "Other")))].sort((a, b) => (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
  return `<div class="pcat">${cats.map((c) => {
    const all = rows.filter((p) => (p.category || L("Baaki", "Other")) === c)
      .sort((a, b) => (b.pitch ? 1 : 0) - (a.pitch ? 1 : 0) || (b.quoted_n || 0) - (a.quoted_n || 0) || prodLabel(a).localeCompare(prodLabel(b)));   // own products first, then the most quoted
    const list = open ? all : all.slice(0, CAT_SHOW), more = all.length - list.length;
    const brands = [...new Set(list.map((p) => p.brand).filter(Boolean))];
    return `<div class="card pgroup"><div class="card-h"><h3>${CAT_ICON[c] || "📦"} ${h(c)}</h3><span class="mu" style="font-size:12px">${all.length}</span><span class="sp"></span>
        ${mgr ? `<button class="btn sm" data-padd="${h(c)}" data-brand="${h(brands.length === 1 ? brands[0] : "")}">${ic("plus")} ${L("Add", "Add")}</button>` : ""}</div>
      <div class="plist">${list.map((p) => `<div class="pitem ${p.active ? "" : "off"}" ${mgr ? `data-pid="${p.id}"` : ""}>${brandBadge(p.brand)}
        <div class="pmain"><div class="pname">${h(p.brand && p.brand !== "Genesis" && !p.name.toLowerCase().startsWith(p.brand.toLowerCase()) ? p.brand + " " : "")}<b>${h(p.name)}</b></div>
          <div class="sub">${h([p.model, p.notes].filter(Boolean).join(" · ").slice(0, 160))}</div>${p.quoted_n ? `<div class="sub qhint">${h(quotedHint(p))}</div>` : ""}</div>
        ${mgr ? `<button class="btn ghost icon sm pdel" data-pdx="${p.id}" title="${h(L("Delete", "Delete"))}" aria-label="Delete ${h(prodLabel(p))}">${ic("trash")}</button>` : ""}<div class="pprice">${p.sell_price != null ? `<b>${inr(p.sell_price)}</b><div class="sub">${h(p.unit || "")}</div>` : `<span class="mu" style="font-size:12px">${mgr ? L("Price daalo", "Add price") : L("Price on request", "Price on request")}</span>`}${mgr && COSTS?.get(p.id)?.cost_price != null ? `<div class="sub" title="${h(L("Cost — sirf Admin / Manager ko dikhti hai", "Cost — only Admin / Manager can see it"))}">🔒 Cost ${inr(COSTS.get(p.id).cost_price)}</div>` : ""}</div></div>`).join("")}</div>
      ${more > 0 ? `<button class="btn sm ghost pmore" data-pcat="${h(c)}">${L(`+ ${more} aur dekho`, `+ ${more} more`)}</button>` : ""}</div>`;
  }).join("")}</div>`;
}

const PSEL = new Set();   // products ticked in the table view
export async function viewProducts(el) { await loadProducts(true); drawProducts(el); }
// typing in the search / picking a category filters the products already loaded and redraws only the list (#pbody):
// the search box itself is never rebuilt, so no letter is lost and the cursor stays where it is
function drawProducts(el, listOnly = false) {
  if (!PROD) return;                    // being reloaded right now: the reload draws the page
  const old = $("#pq", el), typing = !listOnly && old && document.activeElement === old ? [old.selectionStart, old.selectionEnd] : null;
  if (old) el.dataset.pq = old.value;
  const mgr = isMgr(), q = (el.dataset.pq || "").toLowerCase(), view = el.dataset.pv || "cat", pc = el.dataset.pc || "";
  const words = q.split(/\s+/).filter(Boolean);
  const found = srchFilter(PROD, q, (p) => [prodLabel(p), p.model, p.category, p.notes, p.sku, p.brand, p.hsn]), rows = found.filter((p) => !pc || (p.category || L("Baaki", "Other")) === pc);
  const catN = {}; found.forEach((p) => { const c = p.category || L("Baaki", "Other"); catN[c] = (catN[c] || 0) + 1; });
  const catChips = Object.keys(catN).length > 1 ? `<div class="pcats" role="tablist" aria-label="Category">${[["", L("Sab", "All"), found.length], ...Object.keys(catN).sort((a, b) => (CAT_ORDER.indexOf(a) + 1 || 99) - (CAT_ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b)).map((c) => [c, (CAT_ICON[c] || "📦") + " " + c, catN[c]])]
    .map(([k, l, n]) => `<button class="pcf ${pc === k ? "on" : ""}" role="tab" aria-selected="${pc === k}" data-pc="${h(k)}"><span class="pcf-l">${h(l)}</span><span class="pcf-n">${n}</span></button>`).join("")}</div>` : "";
  const TBL_MAX = 400, count = `${num(rows.length)} ${L("products", "products")}`;
  const list = `${catChips}
  ${view === "cat" ? catalogueHtml(rows, mgr, !!(pc || words.length)) : `<div class="card"><div class="tbl-wrap">${!rows.length ? empty("Abhi koi product nahi — Manager products add kar sakte hain", "No products yet — managers can add them") : `<table class="tbl"><thead><tr>${mgr ? `<th style="width:34px"><input type="checkbox" id="pall" aria-label="Select all"></th>` : ""}<th>Product</th><th>Category</th><th>HSN</th><th class="num">GST</th><th class="num">${L("Selling price", "Selling price")}</th>
    ${mgr ? `<th class="num">🔒 Cost</th><th class="num">🔒 Margin</th><th>🔒 ${L("Best vendor", "Best vendor")}</th><th style="width:44px"></th>` : ""}</tr></thead><tbody>
    ${rows.slice(0, TBL_MAX).map((p) => { const c = costOf(p), b = COSTS?.get(p.id), mg = c != null && p.sell_price ? ((p.sell_price - c) / p.sell_price) * 100 : null;
      return `<tr data-pid="${p.id}" ${mgr ? "" : 'style="cursor:default"'}>${mgr ? `<td class="pchk"><input type="checkbox" data-psel="${p.id}" aria-label="Select" ${PSEL.has(p.id) ? "checked" : ""}></td>` : ""}<td><div class="co">${h(prodLabel(p))}</div>${p.active ? "" : `<span class="badge bad">${L("Band", "Inactive")}</span>`}${p.notes ? `<div class="sub">${h(p.notes.slice(0, 160))}</div>` : ""}${p.quoted_n ? `<div class="sub qhint">${h(quotedHint(p))}</div>` : ""}</td><td>${h(p.category || "—")}</td><td class="mono">${h(p.hsn || "")}</td><td class="num">${h(p.gst_rate)}%</td><td class="num">${p.sell_price != null ? inr(p.sell_price) : "—"}</td>
      ${mgr ? `<td class="num">${c != null ? inr(c) : "—"}</td><td class="num">${mg != null ? `<span class="badge ${mg < 5 ? "bad" : mg < 10 ? "warn" : "good"}">${mg.toFixed(1)}%</span>` : "—"}</td><td class="sub">${b?.best_vendor ? `${h(b.best_vendor)} · ${inr(b.best_price)} · ${h(ago(b.best_at))}` : "—"}</td><td><button class="btn ghost icon sm pdel" data-pdx="${p.id}" title="Delete" aria-label="Delete ${h(prodLabel(p))}">${ic("trash")}</button></td>` : ""}</tr>`; }).join("")}
    </tbody></table>${rows.length > TBL_MAX ? `<p class="mu" style="padding:10px 14px;margin:0;font-size:12.5px">${L(`Pehle ${TBL_MAX} dikhaye — baaki ke liye search ya category chuno`, `Showing the first ${TBL_MAX} — search or pick a category for the rest`)} (${num(rows.length)})</p>` : ""}`}</div></div>`}`;
  if (listOnly) { $("#pcount", el).textContent = count; $("#pbody", el).innerHTML = list; }
  else el.innerHTML = `<div class="pg-head"><div class="seg" role="tablist" aria-label="View"><button class="seg-b ${view === "cat" ? "on" : ""}" role="tab" aria-selected="${view === "cat"}" data-pv="cat">▦ ${L("Catalogue", "Catalogue")}</button><button class="seg-b ${view === "tbl" ? "on" : ""}" role="tab" aria-selected="${view === "tbl"}" data-pv="tbl">☰ ${L("Price list", "Price list")}</button></div>
    <div class="pg-acts">
    ${mgr && view === "tbl" ? `<button class="btn danger" id="pbulk" ${PSEL.size ? "" : "hidden"}>${ic("trash")} ${L("Selected delete", "Delete selected")} <span id="pbn">(${PSEL.size})</span></button>` : ""}
    ${isAdmin() ? `<button class="btn" id="perpi" title="${h(L("ERP reader ki CSV se purani ERP quotations ke asli items + product description", "Real items of the old ERP quotations + product descriptions, from the ERP reader CSV"))}">${ic("upload")} ${L("ERP items", "ERP items")}</button>` : ""}${mgr ? `<button class="btn" id="perp" title="${h(L("ERP se nikali product / vendor list ka Excel", "The product / vendor list Excel from the ERP"))}">${ic("upload")} ${L("ERP list", "ERP list")}</button><button class="btn" id="pimp">${ic("upload")} CSV import</button><button class="btn" id="pexp">${ic("download")} Export</button><button class="btn primary" id="padd">${ic("plus")} ${L("Product add karo", "Add product")}</button>` : ""}</div></div>
  <div class="toolbar"><input class="input grow" id="pq" placeholder="${h(L("Product / brand / service search…", "Search product / brand / service…"))}" value="${h(el.dataset.pq || "")}"><span class="mu" id="pcount">${count}</span></div>
  <div id="pbody">${list}</div>
  ${mgr ? `<p class="mu" style="font-size:12.5px">🔒 ${h(L("Cost, margin aur vendor prices sirf Admin/Manager ko dikhte hain. Sales team ko sirf selling price.", "Cost, margin and vendor prices are visible to Admin/Manager only. The sales team sees only the selling price."))}</p>` : ""}`;
  if (!listOnly) {
    const pq = $("#pq", el); let t;
    pq.oninput = () => { clearTimeout(t); t = setTimeout(() => { if (pq.isConnected) drawProducts(el, true); }, 140); };
    if (typing) { pq.focus({ preventScroll: true }); pq.setSelectionRange(...typing); }
    $$("[data-pv]", el).forEach((b) => b.onclick = () => { el.dataset.pv = b.dataset.pv; drawProducts(el); });
  }
  $$("[data-pc]", el).forEach((b) => b.onclick = () => { el.dataset.pc = b.dataset.pc; drawProducts(el, true); });
  $$("[data-pcat]", el).forEach((b) => b.onclick = () => { el.dataset.pc = b.dataset.pcat; drawProducts(el, true); el.scrollIntoView({ block: "start" }); });
  if (!mgr) return;
  $$("[data-padd]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); productForm({ category: b.dataset.padd, brand: b.dataset.brand || "" }, () => viewProducts(el)); });
  $$("[data-pid]", el).forEach((r) => r.onclick = () => productForm(PROD.find((p) => p.id === +r.dataset.pid), () => viewProducts(el)));
  // remove one (🗑 on the row / card) — the Undo toast comes up automatically
  $$("[data-pdx]", el).forEach((b) => b.onclick = async (e) => {
    e.stopPropagation();
    const p = PROD.find((x) => x.id === +b.dataset.pdx); if (!p) return;
    if (!(await confirmBox(L(`"${prodLabel(p)}" delete karna hai? (Undo se wapas la sakte ho)`, `Delete "${prodLabel(p)}"? (you can Undo)`), "Delete"))) return;
    const { error } = await sb.from("products").delete().eq("id", p.id); if (error) return fail(error);
    PSEL.delete(p.id); PROD = null; viewProducts(el);
  });
  // tick many (table view) → remove together
  const syncBulk = () => { const bb = $("#pbulk", el); if (bb) { bb.hidden = !PSEL.size; $("#pbn", el).textContent = `(${PSEL.size})`; } };
  $$(".pchk", el).forEach((td) => td.onclick = (e) => e.stopPropagation());
  $$("[data-psel]", el).forEach((c) => c.onchange = () => { if (c.checked) PSEL.add(+c.dataset.psel); else PSEL.delete(+c.dataset.psel); syncBulk(); });
  const pall = $("#pall", el);
  if (pall) {
    pall.checked = rows.length > 0 && rows.every((p) => PSEL.has(p.id));
    pall.onchange = () => { rows.forEach((p) => { if (pall.checked) PSEL.add(p.id); else PSEL.delete(p.id); }); $$("[data-psel]", el).forEach((c) => { c.checked = pall.checked; }); syncBulk(); };
  }
  if (listOnly) return;                 // the buttons above the list are already wired
  $("#padd", el).onclick = () => productForm({}, () => viewProducts(el));
  $("#pbulk", el)?.addEventListener("click", async () => {
    const ids = [...PSEL]; if (!ids.length) return;
    if (!(await confirmBox(L(`${ids.length} products delete karne hain? (Undo se wapas la sakte ho)`, `Delete ${ids.length} products? (you can Undo)`), "Delete"))) return;
    const { error } = await sb.from("products").delete().in("id", ids); if (error) return fail(error);
    PSEL.clear(); PROD = null; viewProducts(el);
  });
  $("#pexp", el).onclick = () => download("products.csv", toCSV(PROD.map((p) => ({ ...p, cost_price: COSTS?.get(p.id)?.cost_price })), [["brand", "brand"], ["name", "name"], ["model", "model"], ["category", "category"], ["hsn", "hsn"], ["gst_rate", "gst_rate"], ["unit", "unit"], ["cost_price", "cost_price"], ["sell_price", "sell_price"]]));
  $("#pimp", el).onclick = () => importProducts(() => viewProducts(el));
  $("#perp", el).onclick = () => import("./catimp.js").then((x) => x.openCatalogImport(() => viewProducts(el)));
  $("#perpi", el)?.addEventListener("click", () => import("./erpitems.js").then((x) => x.openErpItemsImport(() => viewProducts(el))).catch(fail));
}

// keep = what was typed and not saved yet (the form opens again after a vendor price is added / removed)
async function productForm(p, done, keep = null) {
  let vps = [], cost0 = null, costErr = false;
  if (p.id) {
    // the cost is read fresh for this product, never from the list: an empty box must mean "no cost", because Save writes it
    const [v, c] = await Promise.all([sb.from("vendor_prices").select("*").eq("product_id", p.id).order("price"), sb.from("product_cost").select("cost_price").eq("product_id", p.id).maybeSingle()]);
    vps = v.data || []; costErr = !!c.error; cost0 = c.data?.cost_price == null ? null : +c.data.cost_price;
  }
  const costV = keep ? keep.cost_price : cost0;
  if (keep) p = { ...p, ...keep };
  const m = modal({
    title: p.id ? prodLabel(p) : L("Naya product", "New product"), wide: true,
    body: `<div class="grid3">
      <div><label class="f">Brand</label><input class="input" name="brand" value="${h(p.brand || "")}" maxlength="60"></div>
      <div><label class="f">${L("Product naam", "Product name")} *</label><input class="input" name="name" value="${h(p.name || "")}" maxlength="200" required></div>
      <div><label class="f">Model</label><input class="input" name="model" value="${h(p.model || "")}" maxlength="120"></div>
      <div><label class="f">Category</label><input class="input" name="category" list="pcatDL" value="${h(p.category || "")}" maxlength="60"><datalist id="pcatDL">${[...new Set([...CAT_ORDER, ...(PROD || []).map((x) => x.category).filter(Boolean)])].map((c) => `<option value="${h(c)}">`).join("")}</datalist></div>
      <div><label class="f">HSN/SAC</label><input class="input" name="hsn" value="${h(p.hsn || "")}" maxlength="12"></div>
      <div><label class="f">GST %</label><select class="input" name="gst_rate">${opt([[0, "0"], [5, "5"], [12, "12"], [18, "18"], [28, "28"]], p.gst_rate ?? 18)}</select></div>
      <div><label class="f">Unit</label><input class="input" name="unit" value="${h(p.unit || "Nos")}" maxlength="20"></div>
      <div><label class="f">🔒 Cost price ₹</label><input class="input" type="number" min="0" step="0.01" name="cost_price" value="${h(costV ?? "")}"${costErr ? ` placeholder="${h(L("Cost load nahi hui", "The cost did not load"))}"` : ""}></div>
      <div><label class="f">${L("Selling price", "Selling price")} ₹</label><input class="input" type="number" min="0" step="0.01" name="sell_price" value="${h(p.sell_price ?? "")}"></div></div>
      <label class="f">Notes</label><input class="input" name="notes" value="${h(p.notes || "")}" maxlength="1000">
      <div class="grid2">
        <div><label class="f" for="pPitch">✨ ${L("Customer ke liye ek line (English) — email / WhatsApp mein jaati hai", "One line for the customer (English) — goes into the email / WhatsApp")}</label><input class="input" id="pPitch" name="pitch" value="${h(p.pitch || "")}" maxlength="300" placeholder="e.g. genuine Autodesk subscription with quick activation and renewal reminders"></div>
        <div><label class="f" for="pPitchH">✨ ${L("Wahi line Hinglish mein", "The same line in Hinglish")}</label><input class="input" id="pPitchH" name="pitch_hi" value="${h(p.pitch_hi || "")}" maxlength="300" placeholder="e.g. genuine subscription — turant activation aur renewal reminder"></div></div>
      <label class="row check" style="margin-top:10px"><input type="checkbox" name="active" ${p.active === false ? "" : "checked"}> ${L("Active (quotation mein dikhega)", "Active (shown in quotations)")}</label>
      ${p.id ? `<div class="sec"><div class="sec-t">🔒 ${L("Vendor / distributor prices — sabse sasta upar", "Vendor / distributor prices — cheapest first")}</div>
        <table class="tbl"><thead><tr><th>Vendor</th><th class="num">Price</th><th>${L("Valid till", "Valid till")}</th><th>${L("Update", "Updated")}</th><th></th></tr></thead><tbody>
        ${vps.map((v, i) => `<tr style="cursor:default"><td>${i === 0 ? "🏆 " : ""}${h(v.vendor)}${v.notes ? `<div class="sub">${h(v.notes)}</div>` : ""}</td><td class="num">${inr(v.price)}${i > 0 ? `<div class="sub">+${inr(v.price - vps[0].price)}</div>` : ""}</td><td class="sub">${v.valid_till ? h(dOnly(v.valid_till)) + (v.valid_till < today() ? " ⚠️" : "") : "—"}</td><td class="sub">${h(userName(v.updated_by))} · ${h(ago(v.updated_at))}</td><td><button class="btn ghost icon sm" data-vdel="${v.id}" aria-label="Delete">${ic("x")}</button></td></tr>`).join("") || `<tr><td colspan="5" class="mu">${L("Abhi koi vendor price nahi", "No vendor prices yet")}</td></tr>`}</tbody></table>
        <div class="row" style="margin-top:8px"><input class="input" id="vN" placeholder="Vendor (Ingram, Redington…)" maxlength="120" style="flex:2"><input class="input" id="vP" type="number" min="0" placeholder="₹ price" style="flex:1"><input class="input" id="vD" type="date" style="flex:1" title="Valid till"><button class="btn" id="vAdd">${ic("plus")} Add</button></div></div>` : ""}`,
    foot: `${p.id ? `<button class="btn danger" id="pdel">${ic("trash")} Delete</button>` : ""}<span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="psave">Save</button>`,
  });
  // a vendor price typed in the boxes below: "+ Add" saves it, and so does Save. false = something is missing (told)
  const addVendor = async (must) => {
    const vendor = $("#vN", m)?.value.trim() || "", pv = $("#vP", m)?.value || "", price = +pv;
    if (!must && !vendor && !pv) return true;
    if (!vendor || !(price > 0)) { toast(L("Vendor aur price dono daalo", "Enter both the vendor and the price"), true); return false; }
    const { error } = await sb.from("vendor_prices").insert({ product_id: p.id, vendor, price, valid_till: $("#vD", m).value || null });
    if (error) throw error;
    $("#vN", m).value = ""; $("#vP", m).value = ""; return true;
  };
  const typed = () => { const f = formData(m); return { ...f, gst_rate: +f.gst_rate, active: !!f.active, sell_price: f.sell_price == null ? null : +f.sell_price, cost_price: f.cost_price == null ? null : +f.cost_price }; };
  $("#psave", m).onclick = (e) => busy(e.target, async () => {
    const f = formData(m); if (!f.name) return toast(L("Product naam daalo", "Enter product name"), true);
    const bad = ["cost_price", "sell_price"].map((n) => m.querySelector(`[name="${n}"]`)).find((i) => i.validity.badInput || i.validity.rangeUnderflow);
    if (bad) { bad.focus(); return toast(L("Price mein sirf number likho, jaise 3300", "Write only a number in the price, e.g. 3300"), true); }
    if (p.id && !(await addVendor(false))) return;
    const row = { brand: f.brand, name: f.name, model: f.model, category: f.category, hsn: f.hsn, gst_rate: +f.gst_rate, unit: f.unit || "Nos", sell_price: f.sell_price == null ? null : +f.sell_price, notes: f.notes, active: !!f.active,
      pitch: (f.pitch || "").trim().slice(0, 300) || null, pitch_hi: (f.pitch_hi || "").trim().slice(0, 300) || null };
    const r = p.id ? await sb.from("products").update(row).eq("id", p.id).select("id").single() : await sb.from("products").insert(row).select("id").single();
    if (r.error) throw r.error;
    const cost = f.cost_price == null ? null : +f.cost_price;
    if (cost !== cost0 && !(costErr && cost == null)) {      // only when it was changed; a cost that did not load is never emptied
      const c2 = await sb.from("product_cost").upsert({ product_id: r.data.id, cost_price: cost, updated_at: new Date().toISOString() }).select("cost_price").single();
      if (c2.error) throw c2.error;
    }
    toast(L("Product saved ✔", "Product saved ✔") + (cost != null ? ` · 🔒 Cost ${inr(cost)}` : "")); closeModal(); PROD = null; loadCatalog(true).catch(() => {}); done?.();
  });
  $("#pdel", m)?.addEventListener("click", async () => {
    if (!(await confirmBox(L(`"${prodLabel(p)}" delete karna hai?`, `Delete "${prodLabel(p)}"?`), "Delete"))) return;
    const { error } = await sb.from("products").delete().eq("id", p.id); if (error) return fail(error);
    PROD = null; toast("Deleted"); done?.();
  });
  $("#vAdd", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    if (!(await addVendor(true))) return;
    const k = typed(); await loadProducts(true); productForm(PROD.find((x) => x.id === p.id) || p, done, k);
  }));
  $$("[data-vdel]", m).forEach((b) => b.onclick = () => busy(b, async () => {
    if (!(await confirmBox(L("Ye vendor price hatana hai?", "Remove this vendor price?"), L("Haan, hatao", "Yes, remove"), { danger: true }))) return;
    const { error } = await sb.from("vendor_prices").delete().eq("id", +b.dataset.vdel); if (error) throw error;
    const k = typed(); await loadProducts(true); productForm(PROD.find((x) => x.id === p.id) || p, done, k);
  }));
}

function importProducts(done) {
  const m = modal({
    title: L("Products CSV import", "Import products (CSV)"),
    body: `<p class="mu">${h(L("Columns: brand, name, model, category, hsn, gst_rate, unit, cost_price, sell_price — pehli row headings. Same brand+name+model pehle se ho toh price update hoga.", "Columns: brand, name, model, category, hsn, gst_rate, unit, cost_price, sell_price — first row is headings. Existing brand+name+model gets its prices updated."))}</p>
      <input type="file" class="input" id="pf" accept=".csv,text/csv"><div id="pinfo" class="mu" style="margin-top:8px"></div>`,
    foot: `<button class="btn" id="psample">${ic("download")} Sample</button><span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="pgo" disabled>Import</button>`,
  });
  let rows = [];
  const key = (p) => [p.brand, p.name, p.model].map((x) => String(x || "").trim().toLowerCase()).join("|");
  $("#psample", m).onclick = () => download("products-sample.csv", "brand,name,model,category,hsn,gst_rate,unit,cost_price,sell_price\nHP,Z2 G9 Tower Workstation,i7-13700/32GB/1TB,Workstation,8471,18,Nos,118000,142000\nAutodesk,AutoCAD LT,1 year subscription,Software,997331,18,Nos,44000,52000\n");
  $("#pf", m).onchange = async (e) => {
    const t = await e.target.files[0]?.text(); if (!t) return;
    const all = parseCSV(t); const hd = (all.shift() || []).map((x) => String(x).trim().toLowerCase().replace(/[^a-z_]/g, "_"));
    const ix = (k) => hd.indexOf(k);
    // empty → null (nothing given) · not a number, or below 0 → NaN (the row is left out and shown, never saved as 0)
    const money = (v) => { const x = String(v ?? "").replace(/₹|rs\.?|inr|%|\/-|[,\s]/gi, ""); if (x === "" || x === "-") return null; return /^\d*\.?\d+$/.test(x) ? +x : NaN; };
    rows = all.filter((r) => r.some((x) => String(x).trim())).map((r) => ({
      brand: r[ix("brand")]?.trim() || null, name: (r[ix("name")] || r[ix("product")] || "").trim(), model: r[ix("model")]?.trim() || null,
      category: r[ix("category")]?.trim() || null, hsn: r[ix("hsn")]?.trim() || null,
      gst_rate: ((g) => (g == null || [0, 5, 12, 18, 28].includes(g) ? g : NaN))(money(r[ix("gst_rate")])), unit: r[ix("unit")]?.trim() || null,
      cost_price: money(r[ix("cost_price")]), sell_price: money(r[ix("sell_price")]),
    })).filter((r) => r.name);
    const bad = rows.filter((r) => [r.gst_rate, r.cost_price, r.sell_price].some(Number.isNaN)), n0 = rows.length - bad.length;
    rows = [...new Map(rows.filter((r) => !bad.includes(r)).map((r) => [key(r), r])).values()];   // the same product twice in the file → the last row counts
    $("#pinfo", m).textContent = L(`${rows.length} products mile`, `${rows.length} products found`) + (n0 > rows.length ? L(` · ${n0 - rows.length} line do baar thi (aakhri wali li)`, ` · ${n0 - rows.length} repeated (the last one is used)`) : "")
      + (bad.length ? L(` · ⚠ ${bad.length} chhod diye — price ya GST galat hai: `, ` · ⚠ ${bad.length} left out — the price or GST is wrong: `) + bad.slice(0, 5).map((r) => r.name).join(", ") + (bad.length > 5 ? "…" : "") : "");
    $("#pgo", m).disabled = !rows.length;
  };
  $("#pgo", m).onclick = (e) => busy(e.target, async () => {
    await loadProducts(true);
    const have = new Map(PROD.map((p) => [key(p), p.id])); let ins = 0, upd = 0, miss = 0;
    const fresh = rows.filter((r) => !have.has(key(r))), costs = [];
    for (let i = 0; i < fresh.length; i += 200) {
      const part = fresh.slice(i, i + 200);
      const { data, error } = await sb.from("products").insert(part.map(({ cost_price, ...x }) => ({ ...x, unit: x.unit || "Nos", gst_rate: x.gst_rate ?? 18 }))).select("id, brand, name, model"); if (error) throw error;
      ins += part.length; data.forEach((d) => have.set(key(d), d.id));
    }
    for (const r of rows) {
      const id = have.get(key(r)); if (r.cost_price != null && id) costs.push({ product_id: id, cost_price: r.cost_price });
      if (fresh.includes(r)) continue;
      const u = {}; ["category", "hsn", "unit"].forEach((k) => r[k] && (u[k] = r[k])); if (r.sell_price != null) u.sell_price = r.sell_price; if (r.gst_rate != null) u.gst_rate = r.gst_rate;   // no GST in the file → the product keeps its own
      if (!Object.keys(u).length) { upd++; continue; }
      const { error } = await sb.from("products").update(u).eq("id", id); if (error) { console.error(error); miss++; } else upd++;
    }
    if (costs.length) { const { error } = await sb.from("product_cost").upsert(costs); if (error) throw error; }
    toast(L(`✔ ${ins} naye, ${upd} update`, `✔ ${ins} new, ${upd} updated`) + (miss ? L(` · ⚠ ${miss} update nahi hue`, ` · ⚠ ${miss} not updated`) : ""), !!miss); closeModal(); PROD = null; done?.();
  });
}

// =====================================================================
//  RENEWALS (AMC / subscriptions / licences / warranties)
// =====================================================================
const RKIND = [["subscription", "Subscription"], ["amc", "AMC"], ["licence", "Licence"], ["warranty", "Warranty"], ["domain", "Domain / hosting"], ["other", "Other"]];
const renBadge = (r) => {
  if (r.status === "unconfirmed") return `<span class="badge warn" title="${h(L("Old ERP se andaze ki date — customer se confirm karo", "Date guessed from the old ERP — confirm with the customer"))}">❓ ${L("Confirm baaki", "Not confirmed")}</span>`;
  if (r.status !== "active") return `<span class="badge ${r.status === "renewed" ? "good" : "bad"}">${h(r.status)}</span>`;
  const d = daysTo(r.end_date);
  return d < 0 ? `<span class="badge bad">${L(`${-d} din overdue`, `${-d}d overdue`)}</span>` : d === 0 ? `<span class="badge bad">${L("Aaj", "Today")}</span>`
    : d <= 7 ? `<span class="badge bad">${L(`${d} din`, `${d} days`)}</span>` : d <= 30 ? `<span class="badge warn">${L(`${d} din`, `${d} days`)}</span>` : `<span class="badge">${L(`${d} din`, `${d} days`)}</span>`;
};
// renewal products are free text ("BIM Collaborate Pro - Single User CLOUD Commercial…") → one name per product for the filter
const REN_GROUPS = [
  [/autocad\s*lt/, "AutoCAD LT"], [/\baec\b/, "AEC Collection"], [/autocad/, "AutoCAD"], [/sketch\s*up/, "SketchUp"],
  [/\bamc\b|annual maintenance/, "AMC"], [/microsoft|\bm365\b|office\s*365/, "Microsoft 365"], [/antivirus|seqrite|endpoint|\beps\b/, "Antivirus"],
  [/3ds/, "3ds Max"], [/adobe|acrobat|creative cloud|photoshop/, "Adobe"], [/domain|hosting/, "Domain / hosting"], [/revit/, "Revit"],
  [/navisworks/, "Navisworks"], [/tally/, "Tally"], [/v-?ray/, "V-Ray"], [/civil\s*3d/, "Civil 3D"], [/bim collab/, "BIM Collaborate Pro"],
  [/forma/, "Forma"], [/cloudmail|e-?mail/, "Email / Cloudmail"], [/enscape/, "Enscape"], [/lumion/, "Lumion"], [/\bbuild\b/, "Autodesk Build"],
];
export const renGroup = (product) => {
  const t = String(product || "").toLowerCase();
  const g = REN_GROUPS.find(([re]) => re.test(t));
  return g ? g[1] : String(product || "—").trim().replace(/\s+/g, " ").slice(0, 40);
};
// ---- v279 · the quotation said other dates than the renewal → red flag
// "Renewal for 16 Dec 2026 to 15 Dec 2027", "01/01/2027 - 31/12/2027", "2027-01-01 to 2027-12-31"
const MON3 = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso3 = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100) ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
export function textDates(t) {
  const out = [], re = /(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-/.,']*(\d{4})|(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/gi;
  for (const m of String(t || "").matchAll(re)) {
    const d = m[1] ? iso3(+m[3], MON3[m[2].toLowerCase()], +m[1]) : m[4] ? iso3(+m[4], +m[5], +m[6]) : iso3(+m[9], +m[8], +m[7]);
    if (d) out.push(d);
  }
  return out;
}
// the term a won quotation names for this renewal's product: { start, end } or null
export function quoteTerm(q, product) {
  const words = String(product || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const lines = (q?.items || []).map((it) => ({ txt: `${it.desc || ""} ${it.details || ""}`, ds: textDates(`${it.desc || ""} ${it.details || ""}`) })).filter((x) => x.ds.length >= 2);
  const hit = lines.find((x) => words.some((w) => x.txt.toLowerCase().includes(w))) || (lines.length === 1 ? lines[0] : null);
  return hit ? { start: hit.ds[0], end: hit.ds[1] } : null;
}
// renewals made by an OBF approval whose quotation said other dates: Map(renewal id → { start, end, no })
async function quoteDateFlags(rows) {
  const act = new Set(rows.filter((r) => r.status === "active").map((r) => r.id)); if (!act.size) return new Map();
  const { data: prev } = await sb.from("renewals").select("id, renewed_to").not("renewed_to", "is", null).limit(3000);
  const from = (prev || []).filter((p) => act.has(p.renewed_to)); if (!from.length) return new Map();
  const { data: qs } = await sb.from("quotations").select("id, quote_no, items, renewal_id").in("renewal_id", from.map((p) => p.id)).eq("status", "won");
  const out = new Map();
  for (const p of from) {
    const r = rows.find((x) => x.id === p.renewed_to), q = (qs || []).filter((x) => x.renewal_id === p.id).sort((a, b) => b.id - a.id)[0];
    const t = q && quoteTerm(q, r.product);
    if (t && (t.start !== r.start_date || t.end !== r.end_date)) out.set(r.id, { ...t, no: q.quote_no });
  }
  return out;
}
export async function viewRenewals(el) {
  const f = el.dataset.rf || "due", rp = el.dataset.rp || "", rs = (el.dataset.rs || "").trim();
  let q = sb.from("renewals").select("*, leads(company)").order("end_date").limit(2000);   // company comes along (no second request)
  // a search looks through every renewal (not only the next 30 days), except the ERP guesses / closed tabs
  if (rs && !["erp", "renewed", "lost"].includes(f)) q = q.neq("status", "unconfirmed");
  else if (f === "due") q = q.eq("status", "active").lte("end_date", addDays(today(), 30));
  else if (f === "90") q = q.eq("status", "active").lte("end_date", addDays(today(), 90));
  else if (f === "mine") q = q.eq("status", "active").eq("owner_id", S.me.id);
  else if (f === "renewed" || f === "closed") q = q.eq("status", "renewed");
  else if (f === "lost") q = q.in("status", ["lost", "cancelled"]);
  else if (f === "erp") q = q.eq("status", "unconfirmed");
  else q = q.neq("status", "unconfirmed");
  // the list + every renewal's product (for the filter's list + counts and the cards) in one round trip
  const [{ data: rows, error }, { data: allP }] = await Promise.all([q, sb.from("renewals").select("product, status, end_date, amount").limit(5000)]);
  if (error) throw error;
  const nErp = (allP || []).filter((r) => r.status === "unconfirmed").length;
  const nRen = (allP || []).filter((r) => r.status === "renewed").length, nLost = (allP || []).filter((r) => ["lost", "cancelled"].includes(r.status)).length;
  const scope = (allP || []).filter((r) => (f === "erp") === (r.status === "unconfirmed"));
  const byProd = new Map(); scope.forEach((r) => { const g = renGroup(r.product); byProd.set(g, (byProd.get(g) || 0) + 1); });
  const prodList = [...byProd.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const inProd = (r) => !rp || renGroup(r.product) === rp;
  let data = rows.filter(inProd);
  if (["renewed", "lost", "closed"].includes(f)) data.reverse();          // closed ones: the latest first
  const leads = new Map(data.map((r) => [r.lead_id, r.leads || {}]));
  // v276 smart search: words in any order — company, product, vendor, owner, notes, amount
  if (rs) data = srchFilter(data, rs, (r) => [leads.get(r.lead_id)?.company, r.product, r.vendor, r.notes, userName(r.owner_id), r.amount, r.kind]);
  const dFlag = await quoteDateFlags(data).catch(() => new Map());
  const renSoon = addDays(today(), 90);      // "Renew" only near the expiry: a term just made (ending years later) can't be renewed again by mistake
  const stats = (allP || []).filter((r) => r.status === "active" && r.end_date <= addDays(today(), 30) && inProd(r));
  const ov = (stats || []).filter((r) => r.end_date < today()), wk = (stats || []).filter((r) => r.end_date >= today() && r.end_date <= addDays(today(), 7));
  el.innerHTML = `<div class="kpis">
      <div class="card kpi"><div class="l">${L("Overdue", "Overdue")}</div><div class="v" style="color:var(--bad)">${ov.length}</div><div class="s">${inrShort(ov.reduce((a, r) => a + +(r.amount || 0), 0))}</div></div>
      <div class="card kpi"><div class="l">${L("Is hafte", "This week")}</div><div class="v">${wk.length}</div><div class="s">${inrShort(wk.reduce((a, r) => a + +(r.amount || 0), 0))}</div></div>
      <div class="card kpi"><div class="l">${L("30 din mein", "Next 30 days")}</div><div class="v">${(stats || []).length}</div><div class="s">${inrShort((stats || []).reduce((a, r) => a + +(r.amount || 0), 0))} ${L("renewal value", "renewal value")}</div></div></div>
    <div class="toolbar"><div class="chips boxes">${[["due", L("30 din / overdue", "30 days / overdue")], ["90", L("90 din", "90 days")], ["mine", L("Mere", "Mine")], ["all", L("Sab", "All")], ["renewed", `✔ ${L("Renewed", "Renewed")} (${nRen})`], ["lost", `✕ ${L("Lost", "Lost")} (${nLost})`], ...(nErp || f === "erp" ? [["erp", `❓ ${L("ERP — confirm karo", "ERP — to confirm")} (${nErp})`]] : [])].map(([k, l]) => `<button class="chip ${f === k ? "on" : ""}" data-rf="${k}">${h(l)}</button>`).join("")}</div>
      <div class="tb-acts">${isMgr() ? `<button class="btn" id="rUp" title="${h(L("Vendor portal / AMC Excel se expiry dates ek saath sahi karo", "Fix expiry dates in one go from a vendor-portal / AMC Excel"))}">${ic("upload")} ${L("Excel se update", "Update from Excel")}</button>` : ""}<button class="btn primary" id="radd">${ic("plus")} ${L("Naya renewal", "New renewal")}</button></div></div>
    <div class="toolbar ren-filters"><label class="srch">${ic("search")}<input class="input" id="rSearch" type="search" value="${h(rs)}" maxlength="60" placeholder="${h(L("Company / product dhoondo…", "Search company or product…"))}" aria-label="${h(L("Renewal dhoondo", "Search renewals"))}"></label>
      <select class="input" id="rProd" style="width:auto;max-width:280px" aria-label="${h(L("Product filter", "Product filter"))}">
        <option value="">${L("Saare products", "All products")} (${scope.length})</option>
        ${prodList.map(([g, n]) => `<option value="${h(g)}" ${g === rp ? "selected" : ""}>${h(g)} (${n})</option>`).join("")}
        ${rp && !byProd.has(rp) ? `<option value="${h(rp)}" selected>${h(rp)} (0)</option>` : ""}</select>
      ${rp ? `<button class="btn sm ghost" id="rProdX" title="${h(L("Product filter hatao", "Clear the product filter"))}">✕ ${h(rp)}</button>` : ""}
    </div>
    ${f === "erp" ? `<div class="banner" style="margin:0 0 12px;background:var(--warn-soft);border-color:transparent">❓ <div><b>${L("Ye renewals purane ERP se andaze se bane hain", "These renewals were guessed from the old ERP")}</b><br><span class="mu">${L("Date = aakhri quotation + 1 saal, isliye sach nahi bhi ho sakti. Jab tak aap confirm nahi karte, inka na overdue count hota hai, na reminder jaata hai, na quotation banti hai. Customer se poochke ✔ Haan, hai (date / amount sahi karke) ya ✕ Nahi hai dabao.", "Date = last quotation + 1 year, so it may be wrong. Until you confirm one, it is not counted as overdue, sends no reminder and makes no quotation. Ask the customer, then press ✔ Yes, it's real (fix date / amount) or ✕ Not a renewal.")}</span></div></div>` : ""}
    ${rs ? `<div class="mu" style="font-size:12.5px;margin:-4px 0 10px">🔍 “${h(rs)}”: ${data.length} ${L("mile", data.length === 1 ? "found" : "found")} ${["erp", "renewed", "lost"].includes(f) ? "" : L("— saare renewals mein dhoondha (sirf 30 din wale nahi)", "— searched all renewals (not only the next 30 days)")}</div>` : ""}
    ${rp ? `<div class="mu" style="font-size:12.5px;margin:-4px 0 10px">🏷️ ${h(rp)}: ${data.length} ${L("renewal is filter mein", data.length === 1 ? "renewal in this view" : "renewals in this view")}${data.length ? ` · ${inrShort(data.reduce((a, r) => a + +(r.amount || 0), 0))}` : ""}</div>` : ""}
    ${dFlag.size ? `<div class="ren-dwarn" role="alert">⚠ <div><b>${dFlag.size} ${L("renewal ki dates quotation se match nahi karti", dFlag.size === 1 ? "renewal's dates don't match its quotation" : "renewals' dates don't match their quotations")}</b><br>${L("Quotation mein dates badli thi — renewal ki dates bhi wahi kar do, warna reminder galat din aayega. Red line wale renewal pe “Quotation wali dates lagao” dabao.", "The quotation had different dates — set the same on the renewal, or the reminder comes on the wrong day. Press “Use the quotation's dates” on the red rows.")}</div></div>` : ""}
    <div class="card"><div class="tbl-wrap">${!data.length ? empty("Is filter mein koi renewal nahi", "No renewals in this filter") : `<table class="tbl"><thead><tr><th>${L("Company", "Company")}</th><th>Product</th><th class="ph-hide">${L("Type", "Type")}</th><th>${L("Expiry", "Expiry")}</th><th class="num">${L("Amount", "Amount")}</th><th>Owner</th><th></th></tr></thead><tbody>
    ${data.map((r) => { const l = leads.get(r.lead_id) || {}, df = dFlag.get(r.id); return `<tr data-rid="${r.id}" ${df ? 'class="ren-dbad"' : ""}><td class="co">${h(l.company || "#" + r.lead_id)}</td><td>${h(r.product)}${r.qty > 1 ? ` <span class="mu">× ${h(+r.qty)}</span>` : ""}${r.vendor ? `<div class="sub">${h(r.vendor)}</div>` : ""}${df ? `<div class="ren-dnote">⚠ ${L("Quotation", "Quotation")} ${h(df.no)}: <b>${h(dOnly(df.start))} → ${h(dOnly(df.end))}</b> · ${L("dates badli thi, yahan bhi badlo", "dates were changed, update them here")}
        ${mayEdit(r.owner_id) ? `<button class="btn sm danger" data-rfix="${r.id}">${L("Quotation wali dates lagao", "Use the quotation's dates")}</button>` : ""}</div>` : ""}</td><td class="ph-hide">${h(RKIND.find((k) => k[0] === r.kind)?.[1] || r.kind)}</td>
      <td>${h(dOnly(r.end_date))}<div>${renBadge(r)}</div></td><td class="num">${r.amount != null ? inr(r.amount) : "—"}</td><td>${h(userName(r.owner_id))}</td>
      <td style="white-space:nowrap">${!mayEdit(r.owner_id) && !(r.import_batch && !r.owner_id) ? "" : r.status === "unconfirmed" ? !mayEdit(r.owner_id) ? "" : `<button class="btn sm primary" data-rok="${r.id}">✔ ${L("Haan, hai", "Yes, it's real")}</button> <button class="btn sm danger" data-rno="${r.id}">✕ ${L("Nahi hai", "Not a renewal")}</button>`
        : r.status === "active" ? `<button class="btn sm" data-rmail="${r.id}" title="Email reminder">${ic("mail")}</button> <button class="btn sm" data-rwa="${r.id}" title="WhatsApp">${ic("wa")}</button> ${r.end_date <= renSoon && mayEdit(r.owner_id) ? `<button class="btn sm primary" data-rdone="${r.id}" title="${h(L("Customer ne renew kar diya → agla term banao", "The customer has renewed → create the next term"))}">🔁 ${h(L("Renew karo", "Renew"))}</button>` : ""}` : ""}</td></tr>`; }).join("")}</tbody></table>`}</div></div>
    <p class="mu" style="font-size:12.5px">🔔 ${h(L("Expiry se 30, 15, 7 din pehle aur expiry ke din owner ko notification + task apne aap. Renewed dabao toh agla term (1 saal) apne aap ban jata hai, aur iska bina bheja draft quotation hat jata hai.", "Owners get a notification + task 30, 15 and 7 days before expiry and on the day. Mark Renewed to create the next 1-year term automatically — its unsent draft quotation is removed."))}</p>`;
  $$("[data-rf]", el).forEach((b) => b.onclick = () => { el.dataset.rf = b.dataset.rf; viewRenewals(el); });
  $("#rProd", el).onchange = (e) => { el.dataset.rp = e.target.value; viewRenewals(el); };
  wireSrch(el, "rSearch", (v) => { el.dataset.rs = v; return viewRenewals(el); }, 350);
  $("#rProdX", el)?.addEventListener("click", () => { el.dataset.rp = ""; viewRenewals(el); });
  $("#radd", el).onclick = () => renewalForm({}, () => viewRenewals(el));
  $("#rUp", el)?.addEventListener("click", () => import("./renup.js").then((x) => x.renewalUpload(() => viewRenewals(el))).catch(fail));
  const byId = (id) => data.find((r) => r.id === +id);
  el.onclick = async (e) => {
    const fx = e.target.closest("[data-rfix]");
    if (fx) { e.stopPropagation(); const df = dFlag.get(+fx.dataset.rfix); if (!df) return;
      return busy(fx, async () => {
        const { error: fe } = await sb.from("renewals").update({ start_date: df.start, end_date: df.end, reminder_stage: 999 }).eq("id", +fx.dataset.rfix);
        if (fe) throw fe; toast(L(`✔ Dates badal di: ${dOnly(df.start)} → ${dOnly(df.end)}`, `✔ Dates updated: ${dOnly(df.start)} → ${dOnly(df.end)}`)); viewRenewals(el);
      }); }
    const u = e.target.closest("[data-rok],[data-rno]");
    if (u) {
      e.stopPropagation();
      const r = byId(u.dataset.rok || u.dataset.rno);
      if (u.dataset.rok) return renewalForm({ ...r, status: "active", confirming: true }, () => viewRenewals(el));
      if (!(await confirmBox(L(`"${r.product}" ka renewal hai hi nahi? Ye list se hat jayega.`, `No "${r.product}" renewal for this customer? It will be removed from the list.`), L("Haan, hatao", "Yes, remove")))) return;
      const { data: gone, error } = await sb.from("renewals").delete().eq("id", r.id).select("id");
      if (error) return fail(error);
      if (!gone?.length) return toast(L("Hata nahi paye — sirf owner ya manager hata sakta hai", "Couldn't remove — only the owner or a manager can"), true);
      toast(L("Hata diya ✔", "Removed ✔")); return viewRenewals(el);
    }
    const b = e.target.closest("[data-rmail],[data-rwa],[data-rdone]");
    if (b) {
      e.stopPropagation();
      const r = byId(b.dataset.rmail || b.dataset.rwa || b.dataset.rdone);
      if (b.dataset.rdone) return markRenewed(r, () => viewRenewals(el));
      return renewalOutreach(r, b.dataset.rmail ? "email" : "whatsapp");
    }
    const tr = e.target.closest("[data-rid]"); if (tr) { const x = byId(tr.dataset.rid); renewalForm(x && dFlag.get(x.id) ? { ...x, dateFlag: dFlag.get(x.id) } : x, () => viewRenewals(el)); }
  };
}
async function renewalOutreach(r, channel) {
  const lead = await fullLead(r.lead_id); if (!lead) return toast(L("Lead nahi mila", "Lead not found"), true);
  if (!(await ensureWork("lead", lead))) return;
  openComposer({ channel, lead, stage: "renewal", renewal: { due: r.end_date }, vars: { product: r.product } });
}
async function markRenewed(r, done) {
  // the next term was already made from this one → ask first, or the customer gets the same renewal twice
  if (r.renewed_to && !(await confirmBox(L(`"${r.product}" pehle hi renew ho chuka hai — agla term bana hua hai. Phir bhi ek aur banana hai?`, `"${r.product}" was already renewed — its next term exists. Make another one anyway?`), L("Haan, ek aur banao", "Yes, make another")))) return;
  const m = modal({
    title: L("🔁 Renew karo — agla term", "🔁 Renew — next term"),
    body: `<p>${h(r.product)}</p><div class="grid2"><div><label class="f">${L("Naya expiry", "New expiry")}</label><input class="input" type="date" id="nEnd" value="${h(addDays(r.end_date, 365))}"></div>
      <div><label class="f">${L("Amount", "Amount")} ₹</label><input class="input" type="number" min="0" id="nAmt" value="${h(r.amount ?? "")}"></div></div>`,
    foot: `<button class="btn danger" id="nLost">${L("Lost (renew nahi kiya)", "Lost (not renewed)")}</button><span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="nOk">Save</button>`,
  });
  $("#nOk", m).onclick = (e) => busy(e.target, async () => {
    const { data: n, error } = await sb.from("renewals").insert({ lead_id: r.lead_id, product: r.product, kind: r.kind, qty: r.qty, start_date: addDays(r.end_date, 1), end_date: $("#nEnd", m).value, amount: +$("#nAmt", m).value || null, vendor: r.vendor, notes: r.notes, owner_id: r.owner_id || S.me.id }).select("id").single();
    if (error) throw error;
    const u = await sb.from("renewals").update({ status: "renewed", renewed_to: n.id }).eq("id", r.id); if (u.error) throw u.error;
    await sb.from("activities").insert({ lead_id: r.lead_id, kind: "system", body: `🔁 Renewed: ${r.product} → ${dOnly($("#nEnd", m).value)}` }).then(() => {}, () => {});
    toast(L("✔ Renewed — agla term ban gaya", "✔ Renewed — next term created")); closeModal(); done?.();
  });
  $("#nLost", m).onclick = (e) => busy(e.target, async () => {
    if (!(await confirmBox(L(`"${r.product}" ko Lost mark karna hai? Iske reminders band ho jayenge.`, `Mark "${r.product}" as lost? Its reminders stop.`), L("Haan, Lost", "Yes, lost"), { danger: true }))) return;
    const u = await sb.from("renewals").update({ status: "lost" }).eq("id", r.id); if (u.error) throw u.error;
    toast(L("Lost mark kiya", "Marked lost")); closeModal(); done?.();
  });
}
// a colleague's record (Privacy switch OFF): the same window, nothing can be typed or saved
const VIEWFOOT = () => `<span style="flex:1"></span><button class="btn" data-close>${L("Band karo", "Close")}</button>`;
const viewOnly = (m) => { m.classList.add("qlocked"); $$(".modal-b > *:not(.qlockbar)", m).forEach((x) => { x.inert = true; x.classList.add("qlk-ro"); }); };
export async function renewalForm(r, done) {
  const lead = r.lead_id ? (await leadsById([r.lead_id])).get(r.lead_id) : null, view = !!r.id && !mayEdit(r.owner_id);
  const m = modal({
    title: r.id ? `🔁 ${r.product}` : L("Naya renewal / AMC", "New renewal / AMC"), wide: true,
    body: `${view ? viewNote(r.owner_id) : r.confirming ? `<div class="banner" style="margin:0 0 10px;background:var(--warn-soft);border-color:transparent">❓ <div>${L("Purane ERP ka andaza: <b>expiry date aur amount customer se confirm karke sahi karo</b>, phir Save. Save ke baad reminders isi date se chalenge.", "Guessed from the old ERP: <b>check the expiry date and amount with the customer</b>, then Save. Reminders then run from this date.")}</div></div>` : ""}
      ${r.dateFlag && !view ? `<div class="ren-dwarn">⚠ <div><b>${L("Quotation", "Quotation")} ${h(r.dateFlag.no)}: ${h(dOnly(r.dateFlag.start))} → ${h(dOnly(r.dateFlag.end))}</b><br>${L("Quotation mein dates badli thi — yahan Start / Expiry bhi wahi kar do.", "The quotation had other dates — set the same Start / Expiry here.")}
        <button type="button" class="btn sm danger" id="rDfix" style="margin-top:6px">${L("Quotation wali dates bharo", "Fill the quotation's dates")}</button></div></div>` : ""}
      <label class="f">${L("Company", "Company")} *</label>${leadPickerHtml("rLead", lead)}
      <div class="grid3 sec"><div><label class="f">Product *</label><input class="input" name="product" value="${h(r.product || "")}" maxlength="200" placeholder="Microsoft 365 Business Std, AMC – 20 PCs…"></div>
      <div><label class="f">${L("Type", "Type")}</label><select class="input" name="kind">${opt(RKIND, r.kind || "subscription")}</select></div>
      <div><label class="f">Qty</label><input class="input" type="number" min="0" name="qty" value="${h(r.qty ?? 1)}"></div>
      <div><label class="f">${L("Start", "Start")}</label><input class="input" type="date" name="start_date" value="${h(r.start_date || "")}"></div>
      <div><label class="f">${L("Expiry", "Expiry")} *</label><input class="input" type="date" name="end_date" value="${h(r.end_date || addDays(today(), 365))}"></div>
      <div><label class="f">${L("Amount", "Amount")} ₹</label><input class="input" type="number" min="0" name="amount" value="${h(r.amount ?? "")}"></div>
      <div><label class="f">Vendor</label><input class="input" name="vendor" value="${h(r.vendor || "")}" maxlength="120"></div>
      <div><label class="f">Owner</label><select class="input" name="owner_id">${opt(assignable().map((u) => [u.id, u.full_name]), r.owner_id || S.me.id)}</select></div>
      ${r.id ? `<div><label class="f">Status</label><select class="input" name="status">${opt([["active", "Active"], ["renewed", "Renewed"], ["lost", "Lost"], ["cancelled", "Cancelled"], ["unconfirmed", L("❓ ERP — confirm baaki", "❓ ERP — not confirmed")]], r.status)}</select></div>` : ""}</div>
      <label class="f">Notes</label><textarea class="input" name="notes" maxlength="1000">${h(r.notes || "")}</textarea>`,
    foot: view ? VIEWFOOT() : `${r.id ? `<button class="btn danger" id="rdel">${ic("trash")} Delete</button>` : ""}<span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="rsave">Save</button>`,
  });
  if (view) return viewOnly(m);
  const pick = wireLeadPicker(m, "rLead");
  $("#rDfix", m)?.addEventListener("click", () => {
    m.querySelector('[name="start_date"]').value = r.dateFlag.start; m.querySelector('[name="end_date"]').value = r.dateFlag.end;
    toast(L("Dates bhar di — Save dabao", "Dates filled — press Save"));
  });
  $("#rsave", m).onclick = (e) => busy(e.target, async () => {
    const f = formData(m), lead_id = pick();
    if (!lead_id) return toast(L("List se company chuno", "Pick a company from the list"), true);
    if (!f.product || !f.end_date) return toast(L("Product aur expiry date zaroori", "Product and expiry date are required"), true);
    const row = { lead_id, product: f.product, kind: f.kind, qty: +f.qty || 1, start_date: f.start_date, end_date: f.end_date, amount: f.amount == null ? null : +f.amount, vendor: f.vendor, owner_id: f.owner_id, notes: f.notes };
    if (r.id) { row.status = f.status; if (f.end_date !== r.end_date || r.confirming) row.reminder_stage = 999; }
    const res = r.id ? await sb.from("renewals").update(row).eq("id", r.id).select("id") : await sb.from("renewals").insert(row).select("id");
    if (res.error) throw res.error;
    if (r.id && !res.data?.length) return toast(L("Save nahi hua — permission nahi", "Not saved — no permission"), true);
    toast(L("Renewal saved ✔", "Renewal saved ✔")); closeModal(); done?.();
  });
  $("#rdel", m)?.addEventListener("click", async () => {
    if (!(await confirmBox(L("Ye renewal delete karna hai?", "Delete this renewal?"), "Delete"))) return;
    const { error } = await sb.from("renewals").delete().eq("id", r.id); if (error) return fail(error); closeModal(); done?.();
  });
}

// =====================================================================
//  ORDERS → INVOICES → PAYMENTS
// =====================================================================
const PAYB = { paid: "good", partial: "info", unpaid: "", overdue: "bad", cancelled: "" };
const ORDST = [["open", "Open"], ["delivered", "Delivered"], ["invoiced", "Invoiced"], ["closed", "Closed"], ["cancelled", "Cancelled"]];
export async function viewOrders(el) {
  const tab = el.dataset.otab || "due";
  // invoices + orders + payments + company names in ONE request (migration 232); it was 4, the last waiting for the others (Watchtower #16)
  const dr = dateRange(ORD_D), drOn = dateActive(ORD_D);
  const { data: pg, error } = await sb.rpc("orders_page", { p_from: dr.from, p_to: dr.to });
  if (error) throw error;
  const inv = pg.inv, ords = pg.ord, recd = +pg.pay.sum || 0, leads = new Map(pg.leads.map((l) => [l.id, l]));
  ords.forEach((o) => { if (!o.lead_id && pg.obfn?.[o.id]) o.to_party = { name: pg.obfn[o.id] }; });      // external OBF without a CRM customer: the name on the OBF
  const live = inv.filter((i) => !i.cancelled && +i.balance > 0.5);
  const age = (i) => i.due_date ? -daysTo(i.due_date) : 0;
  const bucket = [["0–30", (a) => a <= 30], ["31–60", (a) => a > 30 && a <= 60], ["61–90", (a) => a > 60 && a <= 90], ["90+", (a) => a > 90]];
  const od = live.filter((i) => i.pay_status === "overdue");
  const name = (x) => leads.get(x.lead_id)?.company || x.to_party?.name || "—";
  // v276 search (the boxes on top stay for everything; the table + export follow the search)
  const oq = el.dataset.oq || "";
  const sOrd = srchFilter(ords, oq, (o) => [o.order_no, name(o), o.po_number, o.notes, o.status, userName(o.owner_id), o.amount]);
  const sInv = (xs) => srchFilter(xs, oq, (i) => [i.invoice_no, name(i), i.notes, i.pay_status, userName(i.owner_id), i.grand_total, i.balance]);
  // full rupees here, not "₹4.0 L" for ₹3,97,613 — it was read as a wrong total; a longer amount gets a smaller size
  const big = (n, c = "") => { const t = inr(n); return `<div class="v${t.length > 12 ? " m3" : t.length > 9 ? " m2" : ""}"${c ? ` style="color:${c}"` : ""}>${t}</div>`; };
  el.innerHTML = `${dateBarHtml("orders", ORD_D)}<div class="kpis money">
      <div class="card kpi"><div class="l">${L("Total baaki", "Total outstanding")}${drOn ? ` <span class="mu">· ${h(L("is range ke invoices", "invoices in range"))}</span>` : ""}</div>${big(live.reduce((a, i) => a + +i.balance, 0))}<div class="s">${live.length} invoices</div></div>
      <div class="card kpi"><div class="l">Overdue</div>${big(od.reduce((a, i) => a + +i.balance, 0), "var(--bad)")}<div class="s">${od.length} invoices</div></div>
      ${bucket.map(([l, f]) => { const xs = od.filter((i) => f(age(i))); return `<div class="card kpi"><div class="l">${L("Overdue", "Overdue")} ${l} ${L("din", "days")}</div>${big(xs.reduce((a, i) => a + +i.balance, 0))}<div class="s">${xs.length}</div></div>`; }).join("")}
      <div class="card kpi"><div class="l">${L("Open orders", "Open orders")}</div><div class="v">${ords.filter((o) => ["open", "delivered"].includes(o.status)).length}</div><div class="s">${inr(ords.filter((o) => ["open", "delivered"].includes(o.status)).reduce((a, o) => a + +o.amount, 0))}</div></div>
      <div class="card kpi"><div class="l">${L("Payment aaya", "Received")} · ${h(dr.label)}</div>${big(recd, "var(--good)")}<div class="s">${pg.pay.n} ${L("payments", "payments")}</div></div></div>
    <div class="toolbar"><div class="chips boxes one">${[["due", L("Payment baaki", "Payment due")], ["inv", L("Saare invoices", "All invoices")], ["ord", "Orders"]].map(([k, l]) => `<button class="chip ${tab === k ? "on" : ""}" data-tab="${k}">${h(l)}</button>`).join("")}</div>
      ${srchBox("oq", oq, L("Order / invoice no., company, PO…", "Order / invoice no., company, PO…"))}<button class="btn tint-xl" id="oexp" title="${h(L("Orders + invoices + payments — is date range aur search ke saath", "Orders + invoices + payments — with this date range and search"))}">${ic("download")} Excel</button><button class="btn" id="iadd">${ic("plus")} Invoice</button><button class="btn primary" id="oadd">${ic("plus")} Order</button></div>
    <div class="card"><div class="tbl-wrap">${tab === "ord"
      ? (!sOrd.length ? oq ? empty("Is search se koi order nahi mila", "No order matches this search") : empty("Abhi koi order nahi — quotation kholo aur “Order banao” dabao", "No orders yet — open a quotation and click “Create order”") : `<table class="tbl"><thead><tr><th>Order</th><th>${L("Company", "Company")}</th><th>PO</th><th class="num">${L("Amount", "Amount")}</th><th>Status</th><th>${L("Delivery", "Delivery")}</th><th>Owner</th></tr></thead><tbody>
        ${sOrd.map((o) => `<tr data-oid="${o.id}"><td class="mono">${h(o.order_no)}</td><td class="co">${h(name(o))}</td><td class="sub">${h(o.po_number || "—")}${o.po_date ? " · " + h(dOnly(o.po_date)) : ""}</td><td class="num">${inr(o.amount)}</td><td><span class="badge ${o.status === "closed" || o.status === "invoiced" ? "good" : o.status === "cancelled" ? "bad" : "info"}">${h(o.status)}</span></td><td class="sub">${o.delivered_at ? "✔ " + h(dOnly(o.delivered_at)) : o.expected_delivery ? h(dOnly(o.expected_delivery)) + (o.expected_delivery < today() ? " ⚠️" : "") : "—"}</td><td>${h(userName(o.owner_id))}</td></tr>`).join("")}</tbody></table>`)
      : (() => { const rows = tab === "due" ? sInv(live).sort((a, b) => (a.due_date || "9") < (b.due_date || "9") ? -1 : 1) : sInv(inv);
        return !rows.length ? oq ? empty("Is search se kuch nahi mila", "Nothing matches this search") : empty(tab === "due" ? "Koi payment baaki nahi 🎉" : "Abhi koi invoice nahi", tab === "due" ? "Nothing outstanding 🎉" : "No invoices yet") : `<table class="tbl"><thead><tr><th>Invoice</th><th>${L("Company", "Company")}</th><th>${L("Date", "Date")}</th><th>Due</th><th class="num">${L("Amount", "Amount")}</th><th class="num">${L("Mila", "Received")}</th><th class="num">${L("Baaki", "Balance")}</th><th>Status</th><th></th></tr></thead><tbody>
        ${rows.map((i) => `<tr data-iid="${i.id}"><td class="mono">${h(i.invoice_no)}${i.source === "tally" ? ` <span class="badge">Tally</span>` : ""}</td><td class="co">${h(name(i))}</td><td class="sub">${h(dOnly(i.invoice_date))}</td><td class="sub">${i.due_date ? h(dOnly(i.due_date)) + (i.pay_status === "overdue" ? `<div style="color:var(--bad)">${age(i)} ${L("din late", "days late")}</div>` : "") : "—"}</td><td class="num">${inr(i.amount)}</td><td class="num">${inr(i.paid)}</td><td class="num"><b>${inr(Math.max(0, i.balance))}</b></td><td><span class="badge ${PAYB[i.pay_status]}">${h(i.pay_status)}</span></td>
          <td style="white-space:nowrap"><button class="btn sm" data-iview="${i.id}" title="${h(L("Invoice preview (PDF)", "Invoice preview (PDF)"))}">👁</button> ${i.pay_status !== "paid" && !i.cancelled && mayEdit(i.owner_id) ? `<button class="btn sm primary" data-pay="${i.id}">₹ ${L("Payment", "Payment")}</button> <button class="btn sm" data-iwa="${i.id}" title="WhatsApp reminder">${ic("wa")}</button> <button class="btn sm" data-imail="${i.id}" title="Email reminder">${ic("mail")}</button>` : ""}</td></tr>`).join("")}</tbody></table>`; })()}
    </div></div>
    <p class="mu" style="font-size:12.5px">💡 ${h(L("Invoice Tally mein banate ho toh “Invoice” mein Tally ka number daal do — CRM sirf payment track karega. Warna CRM khud INV number dega. Due date nikalte hi owner ko 💰 notification jata hai.", "If you raise invoices in Tally, enter the Tally number in “Invoice” — the CRM only tracks payment. Otherwise the CRM assigns its own INV number. Owners get a 💰 notification the day after the due date."))}</p>`;
  $$("[data-tab]", el).forEach((b) => b.onclick = () => { el.dataset.otab = b.dataset.tab; viewOrders(el); });
  wireDateBar(el, "orders", ORD_D, () => viewOrders(el));
  wireSrch(el, "oq", (v) => { el.dataset.oq = v; return viewOrders(el); });
  const reload = () => viewOrders(el);
  $("#oadd", el).onclick = () => orderForm({}, reload);
  $("#iadd", el).onclick = () => invoiceForm({}, reload);
  // ⬇ Excel: orders + invoices + payments + summary, with this page's date range and search
  $("#oexp", el).onclick = (e) => { const b = e.currentTarget;
    busy(b, () => import("./oxl.js").then((m) => m.exportOrders(b, { dated: (q, col, ts) => applyDates(q, col, ORD_D, ts), q: oq, label: drOn ? dr.label : "All time" }))); };
  el.onclick = (e) => {
    const v = e.target.closest("[data-iview]"); if (v) { e.stopPropagation(); return invoicePreview(v, +v.dataset.iview); }
    const b = e.target.closest("[data-pay],[data-iwa],[data-imail]");
    if (b) { e.stopPropagation(); const i = inv.find((x) => x.id === +(b.dataset.pay || b.dataset.iwa || b.dataset.imail));
      if (b.dataset.pay) return paymentForm(i, reload);
      return paymentReminder(i, b.dataset.iwa ? "whatsapp" : "email"); }
    const o = e.target.closest("[data-oid]"); if (o) return orderForm(ords.find((x) => x.id === +o.dataset.oid), reload);
    const r = e.target.closest("[data-iid]"); if (r) return invoiceView(+r.dataset.iid, reload);
  };
}
async function paymentReminder(i, channel) {
  if (!i.lead_id) return toast(L("Is invoice se koi company linked nahi", "This invoice isn't linked to a company"), true);
  const lead = await fullLead(i.lead_id); if (!lead) return;
  if (!(await ensureWork("lead", lead))) return;
  // the invoice PDF goes with the reminder (mail: attached · WhatsApp: shared / downloaded to attach); 📎 ✕ in the window leaves it out
  const make = async () => { const [{ data: full, error }] = await Promise.all([sb.from("invoices").select("*").eq("id", i.id).single(), import("./pg-quotes.js")]);
    if (error) throw error; return HOOK.invoicePdf(full); };
  openComposer({ channel, lead, stage: "payment", vars: { invoice_no: i.invoice_no, amount_due: inr(i.balance), due_date: i.due_date ? dOnly(i.due_date) : "" },
    attach: { name: `Invoice ${i.invoice_no}.pdf`, wa: true, make,
      line: { en: `📎 Invoice ${i.invoice_no} is attached for your reference.`, hi: `📎 Invoice ${i.invoice_no} ki PDF saath mein hai.` } } });
}
export async function orderForm(o, done) {
  const lead = o.lead_id ? (await leadsById([o.lead_id])).get(o.lead_id) : null;
  let invs = [];
  if (o.id) { const { data } = await sb.from("invoice_balances").select("*").eq("order_id", o.id); invs = data || []; }
  const only = o.id && !o.lead_id ? o.to_party?.name || (await obfOf(o.id))?.to_party.name || "" : "";      // no CRM customer, only a name (external OBF)
  const view = !!o.id && !mayEdit(o.owner_id);
  const m = modal({
    title: o.id ? `📦 ${o.order_no}` : L("Naya order", "New order"), wide: true,
    body: `${view ? viewNote(o.owner_id) : ""}<label class="f">${L("Company", "Company")} *</label>${leadPickerHtml("oLead", lead || (o.lead_id ? { id: o.lead_id, company: L("Customer", "Customer") } : null), only)}
      <div class="grid3 sec"><div><label class="f">${L("Customer PO no.", "Customer PO no.")}</label><input class="input" name="po_number" value="${h(o.po_number || "")}" maxlength="80"></div>
      <div><label class="f">PO date</label><input class="input" type="date" name="po_date" value="${h(o.po_date || today())}" min="${h(o.po_date && o.po_date < today() ? o.po_date : today())}"></div>
      <div><label class="f">${L("Amount (GST ke saath)", "Amount (incl. GST)")} ₹ *</label><input class="input" type="number" min="0" name="amount" value="${h(o.amount ?? "")}"></div>
      <div><label class="f">${L("Expected delivery", "Expected delivery")}</label><input class="input" type="date" name="expected_delivery" value="${h(o.expected_delivery || "")}"></div>
      <div><label class="f">${L("Delivered on", "Delivered on")}</label><input class="input" type="date" name="delivered_at" value="${h(o.delivered_at || "")}"></div>
      <div><label class="f">Status</label><select class="input" name="status">${opt(ORDST, o.status || "open")}</select></div></div>
      <label class="f">Notes</label><textarea class="input" name="notes" maxlength="2000">${h(o.notes || "")}</textarea>
      ${o.id ? `<div class="sec"><div class="sec-t">Invoices</div>${invs.map((i) => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><span class="mono">${h(i.invoice_no)}</span><span>${inr(i.amount)}</span><span class="badge ${PAYB[i.pay_status]}">${h(i.pay_status)}</span><span class="mu">${L("baaki", "balance")} ${inr(Math.max(0, i.balance))}</span></div>`).join("") || `<div class="mu">${L("Abhi invoice nahi bana", "No invoice yet")}</div>`}</div>` : ""}`,
    foot: view ? VIEWFOOT() : `${o.id && isMgr() && !teamMgr() ? `<button class="btn danger" id="odel">${ic("trash")}</button>` : ""}${o.id ? `<button class="btn" id="oinv">🧾 ${L("Invoice banao", "Create invoice")}</button>` : ""}<span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="osave">Save</button>`,
  });
  if (view) return viewOnly(m);
  const pick = wireLeadPicker(m, "oLead");
  const save = async () => {
    const f = formData(m), lead_id = pick();
    if (!lead_id && !(only && $("#oLead", m).value.trim() === only)) throw new Error(L("List se company chuno", "Pick a company from the list"));
    const row = { lead_id, po_number: f.po_number, po_date: f.po_date, amount: +f.amount || 0, expected_delivery: f.expected_delivery, delivered_at: f.delivered_at, status: f.delivered_at && f.status === "open" ? "delivered" : f.status, notes: f.notes, quotation_id: o.quotation_id || null };
    const res = o.id ? await sb.from("orders").update(row).eq("id", o.id).select("*").single() : await sb.from("orders").insert(row).select("*").single();
    if (res.error) throw res.error;
    if (!o.id) await sb.from("activities").insert({ lead_id, kind: "system", body: `📦 Order ${res.data.order_no} — ${inr(row.amount)}${row.po_number ? " · PO " + row.po_number : ""}` }).then(() => {}, () => {});
    return res.data;
  };
  $("#osave", m).onclick = (e) => busy(e.target, async () => { const d = await save(); toast(L(`Order ${d.order_no} saved ✔`, `Order ${d.order_no} saved ✔`)); closeModal(); done?.(); });
  $("#oinv", m)?.addEventListener("click", (e) => busy(e.target, async () => { const d = await save(); closeModal(); invoiceForm({ order_id: d.id, lead_id: d.lead_id, amount: d.amount, quotation_id: d.quotation_id }, done); }));
  $("#odel", m)?.addEventListener("click", async () => { if (!(await confirmBox(L("Order delete karna hai?", "Delete this order?"), "Delete"))) return; const { error } = await sb.from("orders").delete().eq("id", o.id); if (error) return fail(error); closeModal(); done?.(); });
}
export async function invoiceForm(i, done) {
  const lead = i.lead_id ? await fullLead(i.lead_id) : null;
  let q = null;
  if (i.quotation_id) { const { data } = await sb.from("quotations").select("to_party, items, subtotal, tax_total, grand_total").eq("id", i.quotation_id).single(); q = data; }
  if (!q && !i.id && i.order_id) q = await obfOf(i.order_id);
  const only = !i.lead_id ? (i.id ? i.to_party?.name : q?.to_party?.name) || "" : "";
  // the customer's lead may be with someone else (not readable for me): the company still comes from the order / quotation
  const shown = lead || (i.lead_id ? { id: i.lead_id, company: i.to_party?.name || q?.to_party?.name || L("Customer", "Customer") } : null);
  const terms = +(S.settings.payment_terms_days ?? 30);
  const m = modal({
    title: i.id ? `🧾 ${i.invoice_no}` : L("Naya invoice", "New invoice"),
    body: `<label class="f">${L("Company", "Company")} *</label>${leadPickerHtml("iLead", shown, only)}
      <div class="grid2 sec"><div><label class="f">${L("Invoice kahan bana?", "Where was the invoice raised?")}</label><select class="input" name="source" id="iSrc">${opt([["crm", L("CRM (auto number)", "CRM (auto number)")], ["tally", "Tally"], ["other", L("Dusra software", "Other software")]], i.source || "crm")}</select></div>
      <div id="iNoW" ${(i.source || "crm") === "crm" ? "hidden" : ""}><label class="f">Invoice no. *</label><input class="input" name="invoice_no" value="${h(i.source !== "crm" ? i.invoice_no || "" : "")}" maxlength="60" placeholder="GIPL/25-26/0142"></div>
      <div><label class="f">${L("Invoice date", "Invoice date")}</label><input class="input" type="date" name="invoice_date" value="${h(i.invoice_date || today())}"></div>
      <div><label class="f">${L("Due date", "Due date")}</label><input class="input" type="date" name="due_date" value="${h(i.due_date || addDays(today(), terms))}"></div>
      <div><label class="f">${L("Amount (GST ke saath)", "Amount (incl. GST)")} ₹ *</label><input class="input" type="number" min="0" step="0.01" name="amount" value="${h(i.amount ?? q?.grand_total ?? "")}"></div></div>
      <label class="f">Notes</label><input class="input" name="notes" value="${h(i.notes || "")}" maxlength="2000">`,
    foot: `<span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="isave">Save</button>`,
  });
  const pick = wireLeadPicker(m, "iLead");
  $("#iSrc", m).onchange = (e) => { $("#iNoW", m).hidden = e.target.value === "crm"; };
  $("#isave", m).onclick = (e) => busy(e.target, async () => {
    const f = formData(m), lead_id = pick();
    if (!lead_id && !(only && $("#iLead", m).value.trim() === only)) return toast(L("List se company chuno", "Pick a company from the list"), true);
    if (f.source !== "crm" && !f.invoice_no) return toast(L("Tally / software ka invoice number daalo", "Enter the Tally / software invoice number"), true);
    if (!(+f.amount > 0)) return toast(L("Amount daalo", "Enter the amount"), true);
    const L0 = (lead?.id === lead_id && lead) || (lead_id && (await leadsById([lead_id])).get(lead_id)) || {};
    // changing an invoice (date, notes…) keeps its customer and items; they are only read again when the company changes
    const src = q || (i.id && (lead_id || null) === (i.lead_id || null) ? i : null);
    const row = { lead_id, source: f.source, invoice_date: f.invoice_date, due_date: f.due_date, amount: +f.amount, notes: f.notes, order_id: i.order_id || null,
      to_party: src?.to_party?.name ? src.to_party : { name: L0.company, address: L0.address, state: L0.state, gstin: L0.gstin }, items: (src?.items || []).filter((x) => !x.opt), subtotal: src?.subtotal || 0, tax_total: src?.tax_total || 0 };
    if (f.source !== "crm") row.invoice_no = f.invoice_no;
    const res = i.id ? await sb.from("invoices").update(row).eq("id", i.id).select("*").single() : await sb.from("invoices").insert(row).select("*").single();
    if (res.error) throw /duplicate key/.test(res.error.message) ? new Error(L("Ye invoice number pehle se hai", "This invoice number already exists")) : res.error;
    if (!i.id) {
      if (i.order_id) await sb.from("orders").update({ status: "invoiced" }).eq("id", i.order_id);
      if (lead_id) await sb.from("activities").insert({ lead_id, kind: "system", body: `🧾 Invoice ${res.data.invoice_no} — ${inr(row.amount)}, due ${dOnly(row.due_date)}` }).then(() => {}, () => {});
    }
    toast(L(`Invoice ${res.data.invoice_no} saved ✔`, `Invoice ${res.data.invoice_no} saved ✔`)); closeModal(); done?.();
  });
}
// 👁 the invoice as a PDF (same layout as the quotation), in a new tab
function invoicePreview(b, id, full = null) {
  const tab = pdfTab();          // the viewer tab opens at the click; the PDF goes to it when made
  return busy(b, async () => {
    try {
      if (!full) { const { data, error } = await sb.from("invoices").select("*").eq("id", id).single(); if (error) throw error; full = data; }
      await import("./pg-quotes.js");
      const a = await HOOK.invoicePdf(full);
      tab.show(a.blob, a.name);
    } catch (err) { tab.close(); throw err; }
  });
}
async function invoiceView(id, done) {
  const [{ data: i, error }, { data: pays }] = await Promise.all([
    sb.from("invoice_balances").select("*").eq("id", id).single(), sb.from("payments").select("*").eq("invoice_id", id).order("paid_on"),
  ]);
  if (error) return fail(error);
  const { data: full } = await sb.from("invoices").select("*").eq("id", id).single();
  const lead = i.lead_id ? (await leadsById([i.lead_id])).get(i.lead_id) : null;
  const can = mayEdit(i.owner_id);
  const m = modal({
    title: `🧾 ${i.invoice_no}`,
    body: `${can ? "" : viewNote(i.owner_id)}<dl class="kv"><dt>${L("Company", "Company")}</dt><dd>${lead ? `<a href="#/leads/${lead.id}">${h(lead.company)}</a>` : h(i.to_party?.name || "—")}</dd><dt>Source</dt><dd>${h(i.source)}</dd>
      <dt>${L("Date", "Date")}</dt><dd>${h(dOnly(i.invoice_date))}</dd><dt>Due</dt><dd>${h(i.due_date ? dOnly(i.due_date) : "—")}</dd>
      <dt>${L("Amount", "Amount")}</dt><dd><b>${inr(i.amount)}</b></dd><dt>${L("Mila", "Received")}</dt><dd>${inr(i.paid)}</dd><dt>${L("Baaki", "Balance")}</dt><dd><b>${inr(Math.max(0, i.balance))}</b> <span class="badge ${PAYB[i.pay_status]}">${h(i.pay_status)}</span></dd>
      ${full?.notes ? `<dt>Notes</dt><dd>${h(full.notes)}</dd>` : ""}</dl>
      <div class="sec-t">${L("Payments", "Payments")}</div>${(pays || []).map((p) => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><b>${inr(p.amount)}</b><span>${h(p.mode)}</span><span class="mu">${h(dOnly(p.paid_on))}${p.reference ? " · " + h(p.reference) : ""}</span><span class="mu right">${h(userName(p.created_by))}</span>${isMgr() && !teamMgr() ? `<button class="btn ghost icon sm" data-pdel="${p.id}" aria-label="Delete">${ic("x")}</button>` : ""}</div>`).join("") || `<div class="mu">${L("Abhi koi payment nahi", "No payments yet")}</div>`}`,
    foot: `${isAdmin() ? `<button class="btn danger" id="idel" title="${h(L("Admin: invoice aur uske payments hamesha ke liye hatao", "Admin: delete the invoice and its payments for good"))}">${ic("trash")}</button>` : ""}${isMgr() && can ? `<button class="btn danger" id="icancel">${i.cancelled ? L("Un-cancel", "Restore") : L("Cancel invoice", "Cancel invoice")}</button>` : ""}${can ? `<button class="btn" id="iedit">Edit</button>` : ""}<button class="btn" id="iview">👁 ${L("Preview", "Preview")}</button><span style="flex:1"></span>${can && !i.cancelled && i.pay_status !== "paid" ? `<button class="btn primary" id="ipay">₹ ${L("Payment mila", "Record payment")}</button>` : `<button class="btn" data-close>OK</button>`}`,
  });
  $("#ipay", m)?.addEventListener("click", () => paymentForm(i, done));
  $("#iedit", m)?.addEventListener("click", () => invoiceForm(full, done));
  $("#iview", m).onclick = (e) => invoicePreview(e.currentTarget, id, full);
  $("#idel", m)?.addEventListener("click", async () => {
    if (!(await confirmBox(L(`Invoice ${i.invoice_no} permanently delete karni hai? Iske ${(pays || []).length} payment bhi hat jaayenge. Ye wapas nahi aayegi. (Sirf band karna ho toh "Cancel invoice" dabao.)`,
      `Delete invoice ${i.invoice_no} permanently? Its ${(pays || []).length} payment(s) go too. This cannot be undone. (To just void it, use "Cancel invoice".)`), L("Haan, delete karo", "Yes, delete")))) return;
    const { data, error } = await sb.from("invoices").delete().eq("id", id).select("id");
    if (error) return fail(error);
    if (!data?.length) return toast(L("Delete nahi hui", "Not deleted"), true);
    closeModal(); toast(L(`🗑 Invoice ${i.invoice_no} delete ho gayi`, `🗑 Invoice ${i.invoice_no} deleted`)); done?.();
  });
  $("#icancel", m)?.addEventListener("click", (e) => busy(e.target, async () => { const { error: x } = await sb.from("invoices").update({ cancelled: !i.cancelled }).eq("id", id); if (x) throw x; closeModal(); done?.(); }));
  $$("[data-pdel]", m).forEach((b) => b.onclick = () => busy(b, async () => { const { error } = await sb.from("payments").delete().eq("id", +b.dataset.pdel); if (error) throw error; invoiceView(id, done); done?.(); }));
}
function paymentForm(i, done) {
  const m = modal({
    title: `₹ ${L("Payment", "Payment")} — ${i.invoice_no}`,
    body: `<p class="mu">${L("Baaki", "Balance")}: <b>${inr(Math.max(0, i.balance))}</b></p><div class="grid2">
      <div><label class="f">${L("Amount", "Amount")} ₹ *</label><input class="input" type="number" min="0" step="0.01" id="pyA" value="${h(Math.max(0, r2(i.balance)))}"></div>
      <div><label class="f">${L("Date", "Date")}</label><input class="input" type="date" id="pyD" value="${h(today())}"></div>
      <div><label class="f">Mode</label><select class="input" id="pyM">${opt(["NEFT", "RTGS", "IMPS", "UPI", "Cheque", "Cash", "Card", "Other"].map((x) => [x, x]), "NEFT")}</select></div>
      <div><label class="f">${L("UTR / Cheque no.", "UTR / Cheque no.")}</label><input class="input" id="pyR" maxlength="120"></div></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="pyS">Save</button>`,
  });
  $("#pyS", m).onclick = (e) => busy(e.target, async () => {
    const amount = +$("#pyA", m).value; if (!(amount > 0)) return toast(L("Amount daalo", "Enter the amount"), true);
    if (amount > +i.balance + 1 && !(await confirmBox(L(`Amount baaki (${inr(i.balance)}) se zyada hai — phir bhi save karein?`, `Amount is more than the balance (${inr(i.balance)}) — save anyway?`), "Save"))) return;
    const { error } = await sb.from("payments").insert({ invoice_id: i.id, amount, paid_on: $("#pyD", m).value, mode: $("#pyM", m).value, reference: $("#pyR", m).value.trim() || null });
    if (error) throw error;
    if (i.lead_id) await sb.from("activities").insert({ lead_id: i.lead_id, kind: "system", body: `💰 ${inr(amount)} ${L("payment mila", "payment received")} — ${i.invoice_no}` }).then(() => {}, () => {});
    if (amount >= +i.balance - 1) celebrate(e.target);          // the invoice is now fully paid
    toast(L("💰 Payment saved", "💰 Payment saved")); closeModal(); done?.();
  });
}

// =====================================================================
//  QUOTATION helpers: share link, order from quote
// =====================================================================
export const amcEnd = (a) => { if (!a?.start) return ""; const d = new Date(a.start + "T00:00:00"), day = d.getDate(); d.setMonth(d.getMonth() + (+a.months || 12)); if (d.getDate() !== day) d.setDate(0); d.setDate(d.getDate() - 1); return d.toLocaleDateString("en-CA"); };   // 31 Jan + 1 month stays in February (same rule as the renewal the database makes)
/** the dates for a renewal mail sent from a quotation: when the running term ends, and the new period the quotation is for */
async function renewalDates(q) {
  let id = q.renewal_id;
  if (!id && q.revision_of) id = (await sb.from("quotations").select("renewal_id").eq("id", q.revision_of).maybeSingle()).data?.renewal_id;
  const end = id ? (await sb.from("renewals").select("end_date").eq("id", id).maybeSingle()).data?.end_date : null;
  return { due: end || q.amc?.start || "", from: q.amc?.start || "", to: amcEnd(q.amc) };
}
export const quoteUrl = (token) => new URL("quote.html#" + token, location.href.split("#")[0]).href;
export async function shareQuote(q, channel, extra = {}) {
  // a mail: the link is made, but the quotation stays a draft until the mail is confirmed sent (migration 204)
  const { data: token, error } = await sb.rpc("share_quote", { p_id: q.id, p_mail: channel === "email" });
  if (error) return fail(error);
  const link = quoteUrl(token);
  if (!channel) { try { await navigator.clipboard.writeText(link); toast(L("🔗 Link copy ho gaya — customer ko bhejo", "🔗 Link copied — send it to the customer")); } catch { prompt("Link", link); } return link; }
  let lead = q.lead_id ? await fullLead(q.lead_id) : null;
  if (lead && !(await ensureWork("lead", lead))) return;
  if (!lead) lead = { company: q.to_party?.name || "", contact_name: q.to_party?.contact || "", email: q.to_party?.email || "", products: [] };
  const prod = (q.items || []).filter((i) => !i.opt).map((i) => String(i.desc || "").split("\n")[0].trim()).filter(Boolean).slice(0, 2).join(", ");
  openComposer({ channel, lead, to: q.to_party?.email, stage: "quote", quote: { id: q.id }, renewal: await renewalDates(q), attach: extra.attach ? extra.attach(link) : null, ...(extra.draft ? { draft: extra.draft } : {}), ...(extra.onSent ? { onSent: extra.onSent } : {}), ...(extra.loop ? { loop: extra.loop } : {}), vars: {
    // a mail has the PDF attached, no link; the customer cannot pick items in it or online, so no message says so
    ...(extra.attach ? { quote_link: "" } : { quote_link: link, quote_link_en: ` You can also view it online and accept it in one click: ${link}`, quote_link_hi: ` Online dekhein aur ek click mein accept karein: ${link}` }),
    quote_no: q.quote_no, ...(prod ? { product: prod } : {}) } });
  return link;
}
/** what a quotation is for, in a few words: its first item ("HP Laptop HP 14s (i5, 16 GB)" → "HP Laptop HP 14s") */
const quoteFor = (q) => {
  const its = (q.items || []).map((i) => ({ opt: i.opt, t: String(i.desc || "").split("\n")[0].replace(/\s+/g, " ").trim() })).filter((x) => x.t);
  let t = (its.find((x) => !x.opt) || its[0])?.t || ""; const cut = t.indexOf("(");
  if (cut > 5) t = t.slice(0, cut).trim();
  return t.length > 48 ? t.slice(0, 48).replace(/\s+\S*$/, "") : t;
};
/** several quotations of ONE customer in one mail: every PDF attached, a short list in the text (migration 255).
 *  qs: full quotation rows in the order they were ticked; attach(q, link) → { name, make } */
export async function shareQuotes(qs, attach, onSent) {
  let lead = qs[0].lead_id ? await fullLead(qs[0].lead_id) : null;
  if (lead && !(await ensureWork("lead", lead))) return;
  const got = await Promise.all(qs.map((q) => sb.rpc("share_quote", { p_id: q.id, p_mail: true })));
  const bad = got.find((x) => x.error); if (bad) return fail(bad.error);
  const tp = qs[0].to_party || {};
  if (!lead) lead = { company: tp.name || "", contact_name: tp.contact || "", email: tp.email || "", products: [] };
  const mail = (q) => String(q.to_party?.email || "").trim().toLowerCase(), to = qs.map(mail).find(Boolean) || "";
  const other = qs.filter((q) => mail(q) && mail(q) !== to);
  const name = (q) => quoteFor(q) || q.quote_no, names = [...new Map(qs.map((q) => [name(q).toLowerCase(), name(q)])).values()];
  const what = names.length === 1 ? `${names[0]} (${qs.length} options)` : names.slice(0, 2).join(", ") + (names.length > 2 ? ` & ${names.length - 2} more` : "");
  const gst = qs.every((q) => +q.tax_total > 0);
  openComposer({ channel: "email", lead, to, stage: "quote", quotes: qs.map((q) => ({ id: q.id })), onSent,
    warn: other.length ? L(`${other.map((q) => q.quote_no).join(", ")} mein alag email hai (${[...new Set(other.map(mail))].join(", ")}) — ye mail ${to} ko ja rahi hai. Dono ko bhejna ho toh CC mein daal do.`,
      `${other.map((q) => q.quote_no).join(", ")} has another email (${[...new Set(other.map(mail))].join(", ")}) — this mail goes to ${to}. Add it in CC to reach both.`) : "",
    attach: { list: qs.map((q, i) => attach(q, quoteUrl(got[i].data))) },
    many: {
      subject: `Quotations for ${what}`,
      list: (en) => qs.map((q, i) => `${i + 1}. **${q.quote_no}** – ${name(q)} – **${inr(q.grand_total)}**`).join("\n") + (gst ? "\n" + (en ? "All totals include GST." : "Sab total GST ke saath hain.") : ""),
    },
    vars: { quote_link: "", quote_no: qs.map((q) => q.quote_no).join(", "), product: what } });
}
export function quoteTrackHtml(q) {
  if (!q.id) return "";
  const resp = q.customer_response === "accepted" ? `<span class="badge good">✅ ${L("Customer ne accept ki", "Accepted by customer")} · ${h(ago(q.customer_response_at))}</span>`
    : q.customer_response === "changes" ? `<span class="badge warn">✏️ ${L("Changes maange", "Changes requested")} · ${h(ago(q.customer_response_at))}</span>` : "";
  return `<div class="qtrack">${q.share_token ? (q.view_count ? `👁 <b>${q.view_count}×</b> ${L("dekhi", "viewed")} · ${L("pehli baar", "first")} ${h(ago(q.first_viewed_at))} · ${L("last", "last")} ${h(ago(q.last_viewed_at))}` : `🔗 ${L("Link bheja — customer ne abhi kholi nahi", "Link shared — not opened yet")}`) : `🔗 ${L("Online link banao — customer kab kholta hai wo pata chalega", "Create an online link — you'll know when the customer opens it")}`} ${resp}
    ${(q.customer_options || []).some((o) => !o.x) ? `<div style="margin-top:4px">➕ ${L("Customer ne online ye items jode (total mein jud gaye)", "The customer added these items online (now in the total)")}: <b>${h(q.customer_options.filter((o) => !o.x).map((o) => o.d).join(", "))}</b></div>` : ""}
    ${(q.customer_options || []).some((o) => o.x) ? `<div style="margin-top:4px">➖ ${L("Customer ne ye items hataye (ab optional, total se bahar)", "The customer took these items out (now optional, not in the total)")}: <b>${h(q.customer_options.filter((o) => o.x).map((o) => o.d).join(", "))}</b></div>` : ""}
    ${q.customer_note ? `<div class="mu" style="margin-top:4px">“${h(q.customer_note)}”</div>` : ""}</div>`;
}
export async function orderFromQuote(q, done) {
  const { data: ex } = await sb.from("orders").select("id, order_no").eq("quotation_id", q.id).limit(1);
  if (ex?.length && !(await confirmBox(L(`Is quotation ka order ${ex[0].order_no} pehle se hai. Ek aur banana hai?`, `Order ${ex[0].order_no} already exists for this quotation. Create another?`), L("Haan", "Yes")))) return;
  if (q.status !== "won") await sb.from("quotations").update({ status: "won" }).eq("id", q.id);
  if (q.lead_id) await sb.from("leads").update({ status: "won", deal_value: q.grand_total }).eq("id", q.lead_id).select("id").then(() => {}, () => {});
  orderForm({ quotation_id: q.id, lead_id: q.lead_id, amount: q.grand_total, po_date: today() }, done);
}

// =====================================================================
//  SUPPORT TICKETS
// =====================================================================
const TCAT = [["hardware", "Hardware"], ["software", "Software"], ["network", "Network"], ["amc", "AMC visit"], ["installation", "Installation"], ["other", "Other"]];
const TPRI = [["urgent", "🔴 Urgent"], ["high", "🟠 High"], ["normal", "🔵 Normal"], ["low", "⚪ Low"]];
const TST = [["open", "Open"], ["in_progress", "In progress"], ["waiting", "Waiting (customer)"], ["resolved", "Resolved"], ["closed", "Closed"]];
const tBadge = (s) => `<span class="badge ${s === "open" ? "warn" : s === "in_progress" ? "info" : s === "waiting" ? "" : "good"}">${h(TST.find((x) => x[0] === s)?.[1] || s)}</span>`;
export async function viewSupport(el, soft, params) {
  const f = el.dataset.tf || "open";
  let q = sb.from("tickets").select("*, leads(company)").order("created_at", { ascending: false }).limit(500);
  if (f === "open") q = q.in("status", ["open", "in_progress", "waiting"]);
  else if (f === "mine") q = q.eq("assignee_id", S.me.id).in("status", ["open", "in_progress", "waiting"]);
  else if (f === "done") q = q.in("status", ["resolved", "closed"]);
  const { data, error } = await q; if (error) throw error;
  const leads = new Map(data.map((t) => [t.lead_id, t.leads || {}]));
  const late = (t) => !["resolved", "closed"].includes(t.status) && t.due_at && new Date(t.due_at) < new Date();
  const tParts = (t) => [t.ticket_no, t.title, t.details, t.description, t.leads?.company, t.category, t.priority, t.status, userName(t.assignee_id)];
  const tq = el.dataset.tq || "", rows = srchFilter(data, tq, tParts);
  el.innerHTML = `<div id="pushBox"></div><div class="pg-head"><div class="seg" role="tablist" aria-label="Tickets">${[["open", L("Open", "Open")], ["mine", L("Mujhe assigned", "Assigned to me")], ["done", L("Resolved", "Resolved")], ["all", L("Sab", "All")]].map(([k, l]) => `<button class="seg-b ${f === k ? "on" : ""}" role="tab" aria-selected="${f === k}" data-tf="${k}">${h(l)}</button>`).join("")}</div>
    ${data.filter(late).length ? `<span class="badge bad">⏰ ${data.filter(late).length} ${L("SLA se late", "past SLA")}</span>` : ""}${srchBox("tq", tq, L("Ticket no., problem, company, engineer…", "Ticket no., issue, company, engineer…"))}<div class="pg-acts"><button class="btn tint-xl" id="txl" title="${h(L("Is tab + search ke saare tickets ki detailed Excel (tickets, updates, summary)", "Detailed Excel of every ticket in this tab + search (tickets, updates, summary)"))}">${ic("download")} Excel</button><button class="btn primary" id="tadd">${ic("plus")} Ticket</button></div></div>
  <div class="card"><div class="tbl-wrap">${!rows.length ? tq ? empty("Is search se koi ticket nahi mila", "No ticket matches this search") : empty("Koi ticket nahi 🎉", "No tickets 🎉") : `<table class="tbl"><thead><tr><th>#</th><th>${L("Problem", "Issue")}</th><th>${L("Company", "Company")}</th><th>Priority</th><th>Status</th><th>${L("Assigned", "Assigned")}</th><th>SLA</th></tr></thead><tbody>
  ${rows.map((t) => `<tr data-tid="${t.id}"><td class="mono">${h(t.ticket_no)}</td><td><div class="co">${h(t.title)}</div><div class="sub">${h(TCAT.find((c) => c[0] === t.category)?.[1] || t.category)} · ${h(ago(t.created_at))}</div></td><td>${h(leads.get(t.lead_id)?.company || "—")}</td><td>${h(TPRI.find((p) => p[0] === t.priority)?.[1] || t.priority)}</td><td>${tBadge(t.status)}</td><td>${h(t.assignee_id ? userName(t.assignee_id) : "—")}</td><td class="sub" ${late(t) ? 'style="color:var(--bad)"' : ""}>${t.resolved_at ? "✔ " + h(ago(t.resolved_at)) : late(t) ? "⏰ " + h(ago(t.due_at)) : h(dt(t.due_at))}</td></tr>`).join("")}</tbody></table>`}</div></div>
  <p class="mu" style="font-size:12.5px">⏱ SLA: Urgent 4 ${L("ghante", "hours")} · High 1 ${L("din", "day")} · Normal 3 ${L("din", "days")} · Low 7 ${L("din", "days")}. ${h(L("Assign karte hi us engineer ko notification jata hai.", "The assignee gets a notification immediately."))}</p>`;
  $$("[data-tf]", el).forEach((b) => b.onclick = () => { el.dataset.tf = b.dataset.tf; viewSupport(el); });
  wireSrch(el, "tq", (v) => { el.dataset.tq = v; return viewSupport(el, true); });
  pushCard($("#pushBox", el)).catch(() => {});
  $("#tadd", el).onclick = () => ticketForm({}, () => viewSupport(el));
  // ⬇ Excel: every ticket of this tab (not only the 500 on screen) + the same search → tickets, updates, summary (stxl.js)
  $("#txl", el).onclick = (e) => { const b = e.currentTarget; busy(b, () => import("./stxl.js").then((m) => m.exportTickets(b, {
    status: f === "open" || f === "mine" ? ["open", "in_progress", "waiting"] : f === "done" ? ["resolved", "closed"] : null, mine: f === "mine",
    search: tq ? (all) => srchFilter(all, tq, tParts) : null,
    label: ({ open: "Open", mine: "Assigned to me", done: "Resolved", all: "All tickets" }[f] || "Tickets") + (tq ? ` · search “${tq}”` : "") }))); };
  $$("[data-tid]", el).forEach((r) => r.onclick = () => ticketView(+r.dataset.tid, () => viewSupport(el)));
  if (params?.id && !soft) ticketView(+params.id, () => viewSupport(el));
}
export async function ticketForm(t, done) {
  const lead = t.lead_id ? (await leadsById([t.lead_id])).get(t.lead_id) : null;
  const m = modal({
    title: t.id ? `🛠 ${t.ticket_no}` : L("Naya support ticket", "New support ticket"), wide: true,
    body: `${t.email_id && !t.id ? `<div class="banner" style="margin:0 0 10px">📧 <div>${L("Mail se ticket", "Ticket from a mail")}${t._from ? ` · <b>${h(t._from)}</b>` : ""}${t._files ? ` · 📎 ${t._files} ${L("photo / file engineer ko ticket mein dikhengi", "picture(s) / file(s) go with the ticket to the engineer")}` : ""}</div></div>` : ""}
      <label class="f">${L("Problem (short)", "Issue (short)")} *</label><input class="input" name="title" value="${h(t.title || "")}" maxlength="200" placeholder="${h(L("Printer print nahi kar raha, laptop slow…", "Printer not printing, laptop slow…"))}">
      <label class="f">${L("Company", "Company")}</label>${leadPickerHtml("tLead", lead)}
      <div class="grid3 sec"><div><label class="f">Category</label><select class="input" name="category">${opt(TCAT, t.category || "hardware")}</select></div>
      <div><label class="f">Priority</label><select class="input" name="priority">${opt(TPRI, t.priority || "normal")}</select></div>
      <div><label class="f">${L("Assign karo", "Assign to")}</label><select class="input" name="assignee_id"><option value="">—</option>${opt(S.team.filter((u) => u.active).map((u) => [u.id, u.full_name]), t.assignee_id)}</select></div></div>
      <label class="f">${L("Details", "Details")}</label><textarea class="input" name="description" maxlength="5000" style="min-height:100px">${h(t.description || "")}</textarea>`,
    foot: `<span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="tsave">Save</button>`,
  });
  const pick = wireLeadPicker(m, "tLead");
  $("#tsave", m).onclick = (e) => busy(e.target, async () => {
    const f = formData(m); if (!f.title) return toast(L("Problem likho", "Describe the issue"), true);
    const row = { title: f.title, lead_id: pick(), category: f.category, priority: f.priority, assignee_id: f.assignee_id, description: f.description };
    if (t.email_id && !t.id) row.email_id = t.email_id;
    const res = t.id ? await sb.from("tickets").update(row).eq("id", t.id).select("*").single() : await sb.from("tickets").insert(row).select("*").single();
    if (res.error) throw res.error;
    toast(`🛠 ${res.data.ticket_no} saved ✔${row.assignee_id && row.assignee_id !== S.me.id ? " · " + L("engineer ko notification gaya", "the engineer is notified") : ""}`); closeModal(); done?.(res.data);
  });
}
export async function ticketView(id, done) {
  const [{ data: t, error }, { data: cm }, files] = await Promise.all([sb.from("tickets").select("*").eq("id", id).single(), sb.from("ticket_comments").select("*").eq("ticket_id", id).order("created_at"), loadFiles("ticket_id", id)]);
  if (error) return fail(error);
  const lead = t.lead_id ? (await leadsById([t.lead_id])).get(t.lead_id) : null;
  const can = mayEdit(t.assignee_id) || mayEdit(t.created_by);
  const m = modal({
    title: `🛠 ${t.ticket_no} — ${t.title}`, wide: true,
    body: `<div class="row">${tBadge(t.status)}<span class="badge">${h(TPRI.find((p) => p[0] === t.priority)?.[1])}</span><span class="badge">${h(TCAT.find((c) => c[0] === t.category)?.[1])}</span>
        ${lead ? `<a href="#/leads/${lead.id}" class="mu">${h(lead.company)}</a>` : ""}<span class="mu right">${L("Banaya", "Opened by")} ${h(userName(t.created_by))} · ${h(ago(t.created_at))}</span></div>
      ${t.email_id && (isMgr() || t.created_by === S.me.id) ? `<a class="mu" href="#/inbox/${t.email_id}" style="font-size:12.5px">📧 ${L("Is mail se bana — mail kholo", "Made from a mail — open it")}</a>` : ""}
      ${t.description ? `<p style="white-space:pre-wrap">${h(t.description)}</p>` : ""}
      <div id="tkFiles"></div>
      <div class="row" style="margin:6px 0 4px"><button type="button" class="btn sm" id="tkUp">📎 ${L("Photo / file lagao", "Add photo / file")}</button><span class="mu" id="tkUpMsg" style="font-size:12px"></span></div>
      ${can ? `<div class="grid2 sec"><div><label class="f">Status</label><select class="input" id="tkS">${opt(TST, t.status)}</select></div><div><label class="f">${L("Assigned", "Assigned")}</label><select class="input" id="tkA"><option value="">—</option>${opt(S.team.filter((u) => u.active).map((u) => [u.id, u.full_name]), t.assignee_id)}</select></div></div>` : ""}
      <div class="sec-t">${L("Updates", "Updates")}</div><ul class="timeline">${(cm || []).map((c) => `<li><span class="ic">💬</span><div><div style="white-space:pre-wrap">${h(c.body)}</div><div class="t">${h(userName(c.user_id))} · ${h(dt(c.created_at))}</div></div></li>`).join("") || `<li><span></span><span class="mu">${L("Abhi koi update nahi", "No updates yet")}</span></li>`}</ul>
      <textarea class="input" id="tkC" maxlength="4000" placeholder="${h(L("Update likho — kya kiya, kya baaki…", "Write an update — what was done, what's pending…"))}"></textarea>`,
    foot: `${can ? `<button class="btn" id="tkE">Edit</button>` : ""}${isAdmin() ? `<button class="btn danger" id="tkD">${ic("trash")}</button>` : ""}<span style="flex:1"></span><button class="btn" data-close>${L("Band karo", "Close")}</button><button class="btn primary" id="tkSave">${L("Save update", "Save update")}</button>`,
  });
  const showFiles = (rows) => { const box = $("#tkFiles", m); if (!box) return; box.innerHTML = filesHtml(rows, rows.length ? `📎 ${rows.length} ${L("photo / file", rows.length > 1 ? "files" : "file")}` : ""); wireFiles(box, rows); };
  showFiles(files);
  // the 📎 window: photos / PDF / Excel tools first, then the files go on the ticket
  $("#tkUp", m).addEventListener("click", () => import("./ftools.js").then((F) => F.openFiles({
    text: false, title: `📎 ${t.ticket_no} — ${L("photo / file lagao", "add photos / files")}`,
    send: async ({ files }) => {
      const msg = $("#tkUpMsg", m); if (msg) msg.textContent = L("⏳ Upload ho raha hai…", "⏳ Uploading…");
      try {
        const n = await uploadTicketFiles(id, files.map((f) => new File([f.blob], f.name, { type: f.blob.type || "application/octet-stream" })));
        if (n) toast(`📎 ${n} ${L("file lag gayi ✔", n > 1 ? "files added ✔" : "file added ✔")}`); showFiles(await loadFiles("ticket_id", id)); return n > 0;
      } finally { if (msg) msg.textContent = ""; }
    },
  })).catch(fail));
  $("#tkE", m)?.addEventListener("click", () => ticketForm(t, done));
  $("#tkD", m)?.addEventListener("click", async () => { if (!(await confirmBox(L("Ticket delete karna hai?", "Delete this ticket?"), "Delete"))) return; const { error } = await sb.from("tickets").delete().eq("id", id); if (error) return fail(error); closeModal(); done?.(); });
  $("#tkSave", m).onclick = (e) => busy(e.target, async () => {
    const body = $("#tkC", m).value.trim(), upd = {};
    if (can) { const s = $("#tkS", m).value, a = $("#tkA", m).value || null; if (s !== t.status) upd.status = s; if (a !== t.assignee_id) upd.assignee_id = a; }
    if (body) { const { error: x } = await sb.from("ticket_comments").insert({ ticket_id: id, body }); if (x) throw x; }
    if (Object.keys(upd).length) { const { error: x } = await sb.from("tickets").update(upd).eq("id", id); if (x) throw x; }
    if (!body && !Object.keys(upd).length) return closeModal();
    toast(L("Update saved ✔", "Update saved ✔")); done?.(); ticketView(id, done);
  });
}

// =====================================================================
//  DAILY REPORT + ATTENDANCE + VISITS
// =====================================================================
const hm = (t) => t ? new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—";
const hrs = (m) => m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : "—";
export async function viewDaily(el) {
  const day = el.dataset.dday || today();
  // manager summary + phone check start together with the report (no second wave)
  // (Promise.resolve: a supabase query runs again on every .then — resolve it once into a real promise)
  const smP = isMgr() ? Promise.resolve(sb.rpc("day_summary", { p_day: day })) : null;
  const phP = isMgr() ? Promise.resolve(sb.from("push_subs").select("id", { count: "exact", head: true }).eq("user_id", S.me.id)) : null;
  const [{ data: rep, error }, { data: vis }] = await Promise.all([
    sb.rpc("daily_report", { p_day: day }),
    sb.from("visits").select("*").gte("created_at", new Date(day + "T00:00:00+05:30").toISOString()).lt("created_at", new Date(addDays(day, 1) + "T00:00:00+05:30").toISOString()).order("created_at"),
  ]);
  if (error) throw error;
  const rows = (rep || []).map((r) => ({ ...r, name: userName(r.user_id) })).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
  const T = (k) => rows.reduce((a, r) => a + +(r[k] || 0), 0);
  const vleads = await leadsById((vis || []).map((v) => v.lead_id));
  el.innerHTML = `<div class="toolbar"><button class="btn sm" data-dd="-1">‹</button><input class="input" type="date" id="dday" value="${h(day)}" max="${h(today())}" style="width:auto"><button class="btn sm" data-dd="1" ${day >= today() ? "disabled" : ""}>›</button>
      <span class="mu">${day === today() ? L("Aaj (live)", "Today (live)") : h(dOnly(day))}</span><span class="sp" style="flex:1"></span><button class="btn" id="dexp">${ic("download")} Export</button></div>
    ${isMgr() ? `<div id="dsum"><div class="card sec"><div class="card-b"><div class="empty">📊 ${L("Din ka summary ban raha hai…", "Building the day summary…")}</div></div></div></div>` : ""}
    <div class="kpis">
      <div class="card kpi"><div class="l">Calls</div><div class="v">${num(T("calls"))}</div><div class="s">${num(T("positive"))} positive</div></div>
      <div class="card kpi"><div class="l">Email / WhatsApp</div><div class="v">${num(T("emails"))} / ${num(T("whatsapp"))}</div></div>
      <div class="card kpi"><div class="l">${L("Quotations", "Quotations")}</div><div class="v">${num(T("quotes"))}</div><div class="s">${inrShort(T("quote_value"))}</div></div>
      <div class="card kpi"><div class="l">Won · ${L("Payment mila", "Collected")}</div><div class="v">${num(T("won"))}</div><div class="s">${inrShort(T("payments"))}</div></div>
      <div class="card kpi"><div class="l">${L("Visits · Tickets solved", "Visits · Tickets solved")}</div><div class="v">${num(T("visits"))} · ${num(T("tickets_resolved"))}</div></div></div>
    <div class="card"><div class="card-h"><h3>${isMgr() ? L("Team ka din", "Team's day") : L("Mera din", "My day")}</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L("Naam", "Name")}</th><th>Login</th><th>${L("Last active", "Last active")}</th><th class="num">${L("Active time", "Active time")}</th><th class="num">Calls</th><th class="num">+ve</th><th class="num">Email</th><th class="num">WA</th><th class="num">Quotes</th><th class="num">Won</th><th class="num">₹ ${L("Mila", "Collected")}</th><th class="num">Visits</th></tr></thead><tbody>
      ${rows.map((r) => `<tr style="cursor:default"><td class="co">${h(r.name)}${r.first_seen ? "" : ` <span class="badge bad">${L("Absent", "Absent")}</span>`}</td><td>${h(hm(r.first_seen))}${r.first_seen && hm(r.first_seen) > "10:15" ? " ⏰" : ""}</td><td class="sub">${h(hm(r.last_seen))}</td><td class="num">${h(hrs(r.active_min))}</td><td class="num">${num(r.calls)}</td><td class="num">${num(r.positive)}</td><td class="num">${num(r.emails)}</td><td class="num">${num(r.whatsapp)}</td><td class="num">${num(r.quotes)}</td><td class="num">${num(r.won)}</td><td class="num">${r.payments > 0 ? inrShort(r.payments) : "—"}</td><td class="num">${num(r.visits)}</td></tr>`).join("")}
    </tbody></table></div></div>
    ${(vis || []).length ? `<div class="card sec"><div class="card-h"><h3>📍 ${L("Visits", "Visits")}</h3></div><div class="card-b">${vis.map((v) => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line)"><b>${h(hm(v.created_at))}</b><span>${h(userName(v.user_id))}</span><a href="#/leads/${v.lead_id}">${h(vleads.get(v.lead_id)?.company || "#" + v.lead_id)}</a><span class="mu">${h(v.note || "")}</span>${v.lat != null ? `<a class="right" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q=${+v.lat},${+v.lng}">🗺 Map${v.accuracy ? ` (±${v.accuracy}m)` : ""}</a>` : ""}</div>`).join("")}</div></div>` : ""}`;
  $("#dday", el).onchange = (e) => { el.dataset.dday = e.target.value || today(); viewDaily(el); };
  if (isMgr()) import("./daysum.js").then(async (m) => {
    const { data: sm, error: se } = await smP;
    const box = $("#dsum", el); if (!box) return;
    box.innerHTML = se || !sm ? "" : m.summaryHtml(sm);
    // no phone set up for the 5:50 notification yet → a one-line nudge (opens My profile)
    const { count: ph } = await phP;
    if (!ph && $("#dsum", el)) $("#dsum", el).insertAdjacentHTML("afterbegin", `<div class="banner" style="margin:0 0 12px">📲 <div><b>${L("5:50 ka summary phone pe bhi chahiye?", "Want the 5:50 summary on your phone too?")}</b> <span>${L("Phone pe CRM kholo → Mera profile → “Notification ON karo” (ek baar).", "Open the CRM on your phone → My profile → “Turn on notifications” (once).")}</span></div><button class="btn sm primary right" data-act="profile">${L("Profile kholo", "Open profile")}</button></div>`);
  }).catch(() => { const box = $("#dsum", el); if (box) box.innerHTML = ""; });
  $$("[data-dd]", el).forEach((b) => b.onclick = () => { el.dataset.dday = addDays(day, +b.dataset.dd); viewDaily(el); });
  $("#dexp", el).onclick = () => download(`daily-report-${day}.csv`, toCSV(rows.map((r) => ({ ...r, login: hm(r.first_seen), last: hm(r.last_seen), active: hrs(r.active_min) })), [["name", "Name"], ["login", "Login"], ["last", "Last active"], ["active", "Active time"], ["calls", "Calls"], ["positive", "Positive"], ["emails", "Emails"], ["whatsapp", "WhatsApp"], ["quotes", "Quotations"], ["quote_value", "Quote value"], ["won", "Won"], ["payments", "Collected"], ["visits", "Visits"], ["tickets_resolved", "Tickets resolved"]]));
}

// ---------- visit check-in (GPS) ----------
export function checkIn(lead, done) {
  const m = modal({
    title: `📍 ${L("Visit check-in", "Visit check-in")} — ${lead.company}`,
    body: `<p class="mu" id="gps">${L("Location le rahe hain…", "Getting your location…")}</p><label class="f">${L("Note (kisse mile, kya hua)", "Note (who you met, outcome)")}</label><textarea class="input" id="vN" maxlength="500"></textarea>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="vOk" disabled>${L("Check-in karo", "Check in")}</button>`,
  });
  let pos = null;
  const ready = (msg) => { $("#gps", m).innerHTML = msg; $("#vOk", m).disabled = false; };
  if (!navigator.geolocation) ready("⚠️ " + h(L("Is device pe GPS nahi — bina location ke check-in hoga", "No GPS on this device — check-in without location")));
  else navigator.geolocation.getCurrentPosition(
    (p) => { pos = p.coords; ready(`✅ ${L("Location mili", "Location found")} (±${Math.round(pos.accuracy)}m)`); },
    () => ready("⚠️ " + h(L("Location permission nahi mili — bina location ke check-in hoga", "Location permission denied — check-in without location"))),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  $("#vOk", m).onclick = (e) => busy(e.target, async () => {
    const { error } = await sb.from("visits").insert({ lead_id: lead.id, lat: pos?.latitude ?? null, lng: pos?.longitude ?? null, accuracy: pos ? Math.round(pos.accuracy) : null, note: $("#vN", m).value.trim() || null });
    if (error) throw error;
    toast(L("📍 Check-in ho gaya", "📍 Checked in")); closeModal(); done?.();
  });
}

// =====================================================================
//  DUPLICATE CLEANER + SMART SCORING (managers)
// =====================================================================
// one call: the groups + the leads in them. Merge / "not a duplicate" take the card away at once (no reload)
export async function viewDuplicates(el, again) {
  const pick = new Map($$("input[type=radio]:checked", el).map((r) => [r.closest(".dupg")?.dataset.k, r.value]));   // keep choices across a redraw
  const y = again ? window.scrollY : 0;
  const { data: res, error } = await sb.rpc("dup_groups"); if (error) throw error;
  const groups = res?.groups || [], all = new Map((res?.leads || []).map((l) => [l.id, l]));
  el.innerHTML = `<div class="toolbar"><span class="mu">${groups.length ? L(`${groups.length} duplicate groups mile`, `${groups.length} duplicate groups found`) : ""}</span><span class="sp" style="flex:1"></span>
    <button class="btn" id="rescore">⚡ ${L("Lead scores dobara calculate karo", "Recalculate lead scores")}</button></div>
    ${!groups.length ? `<div class="card">${empty("Koi duplicate nahi mila — data saaf hai ✨", "No duplicates found — your data is clean ✨")}</div>` : groups.map((g, gi) => `<div class="card sec dupg" data-g="${gi}" data-k="${h(g.key)}"><div class="card-h"><h3>${h(L({ "Same GSTIN": "Same GSTIN", "Same email": "Same email", "Same company name": "Same company naam" }[g.reason] || g.reason, g.reason))}</h3><span class="sp"></span>
      <button class="btn sm" data-ign="${gi}">${L("Ye duplicate nahi hai", "Not a duplicate")}</button> <button class="btn sm primary" data-merge="${gi}">🔗 ${L("Merge karo", "Merge")}</button></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L("Rakhna hai", "Keep")}</th><th>${L("Company", "Company")}</th><th>Contact</th><th>Phone / Email</th><th>Status</th><th>Owner</th><th class="num">Calls</th><th>${L("Added", "Added")}</th></tr></thead><tbody>
      ${g.ids.map((id, i) => { const l = all.get(id) || { id }; return `<tr style="cursor:default"><td><input type="radio" name="p${gi}" value="${id}" ${(pick.has(g.key) ? pick.get(g.key) === String(id) : i === 0) ? "checked" : ""} aria-label="Keep"></td><td><a href="#/leads/${id}" class="co">${h(l.company || "#" + id)}</a><div class="sub">${h([l.city, l.gstin].filter(Boolean).join(" · "))}</div></td><td>${h(l.contact_name || "—")}</td><td class="sub">${h(l.phone || "")}${l.email ? "<br>" + h(l.email) : ""}</td><td>${statusBadge(l.status)}</td><td>${h(userName(l.owner_id))}</td><td class="num">${num(l.call_count)}</td><td class="sub">${h(dOnly(l.created_at))}</td></tr>`; }).join("")}
      </tbody></table></div></div>`).join("")}
    <p class="mu" style="font-size:12.5px">🔗 ${h(L("Merge: jo lead “Rakhna hai” chuna wo bachegi — baaki ke calls, emails, quotations, tasks, orders, tickets usme aa jayenge, khaali fields bhar jayenge, extra phone numbers alt numbers ban jayenge.", "Merge: the lead marked “Keep” stays — the others' calls, emails, quotations, tasks, orders and tickets move into it, empty fields get filled and extra phone numbers become alternate numbers."))}</p>`;
  if (again) window.scrollTo(0, y);
  const head = $(".toolbar .mu", el);
  const gone = (card) => {     // the card leaves; the count follows
    card.style.transition = "opacity .18s, transform .18s"; card.style.opacity = "0"; card.style.transform = "scale(.98)";
    setTimeout(() => { card.remove(); const left = $$(".dupg", el).length; if (head) head.textContent = left ? L(`${left} duplicate groups mile`, `${left} duplicate groups found`) : ""; }, 180);
  };
  $("#rescore", el).onclick = (e) => busy(e.target, async () => { const { data, error: x } = await sb.rpc("recompute_scores"); if (x) throw x; toast(L(`⚡ ${data} leads ka score update hua`, `⚡ ${data} lead scores updated`)); });
  $$("[data-merge]", el).forEach((b) => b.onclick = () => busy(b, async () => {
    const gi = +b.dataset.merge, g = groups[gi], keep = +$(`input[name=p${gi}]:checked`, el).value, others = g.ids.filter((x) => x !== keep);
    if (!(await confirmBox(L(`${others.length} lead(s) ko "${all.get(keep)?.company}" mein merge karna hai? Galti ho jaye toh Undo (Ctrl+Z) se wapas aa jayega.`, `Merge ${others.length} lead(s) into "${all.get(keep)?.company}"? If it was a mistake, Undo (Ctrl+Z) brings them back.`), L("Merge karo", "Merge")))) return;
    const card = b.closest(".dupg");
    const { error: x } = await sb.rpc("merge_leads", { p_primary: keep, p_others: others }); if (x) throw x;
    toast(L("🔗 Merge ho gaya", "🔗 Merged")); gone(card); HOOK.softRefresh();
    // another group that had a merged-away lead is out of date → redraw it quietly from fresh data
    if (groups.some((o, oi) => oi !== gi && o.ids.some((id) => others.includes(id)))) setTimeout(() => { if (el.isConnected) viewDuplicates(el, true).catch(() => {}); }, 250);
  }));
  $$("[data-ign]", el).forEach((b) => b.onclick = () => busy(b, async () => {
    const card = b.closest(".dupg");
    const { error: x } = await sb.from("duplicate_ignores").insert({ key: groups[+b.dataset.ign].key }); if (x) throw x; gone(card);
  }));
}

// =====================================================================
//  LEAD DRAWER PANEL: renewals · orders · invoices · tickets · visits
// =====================================================================
/** the account panel's data — started early by openLead (together with the lead itself) */
export function leadPanelData(id) {
  return Promise.all([
    sb.from("renewals").select("*").eq("lead_id", id).in("status", ["active", "unconfirmed"]).order("end_date"),
    sb.from("orders").select("id, order_no, amount, status, created_at").eq("lead_id", id).order("created_at", { ascending: false }).limit(10),
    sb.from("invoice_balances").select("*").eq("lead_id", id).order("invoice_date", { ascending: false }).limit(10),
    sb.from("tickets").select("id, ticket_no, title, status").eq("lead_id", id).in("status", ["open", "in_progress", "waiting"]),
    sb.from("visits").select("id").eq("lead_id", id),
    sb.from("quotations").select("id, quote_no, status, grand_total, quote_date, created_at, import_batch", { count: "exact" })
      .eq("lead_id", id).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(5),
  ]);
}
export async function leadPanel(box, lead, reopen, pre) {
  const [{ data: rn }, { data: od }, { data: iv }, { data: tk }, { data: vs }, { data: qs, count: qn }] = await (pre || leadPanelData(lead.id));
  const QB = { won: "good", lost: "bad", sent: "info" };
  const due = (iv || []).filter((i) => !i.cancelled && +i.balance > 0.5);
  const can = canWork(lead);
  box.innerHTML = `<div class="card sec"><div class="card-h"><h3>💼 ${L("Account", "Account")}</h3><span class="sp"></span>
      ${can ? `<button class="btn sm" data-lp="visit">📍 ${L("Check-in", "Check-in")}</button>` : ""}<button class="btn sm" data-lp="ren">${ic("plus")} ${L("Renewal", "Renewal")}</button><button class="btn sm" data-lp="tkt">${ic("plus")} Ticket</button></div>
    <div class="card-b" style="padding:6px 16px">
      ${(rn || []).map((r) => `<div class="row lp-row" data-lpr="${r.id}">🔁 <span style="flex:1">${h(r.product)}</span>${renBadge(r)}<span class="mu">${r.status === "unconfirmed" ? "~ " : ""}${h(dOnly(r.end_date))}</span></div>`).join("")}
      ${+lead.tally_outstanding > 0.5 ? `<div class="row lp-row lp-tally" title="${h(L("Tally ke customer ledger ke hisaab se (sab companies)", "From the Tally customer ledger (all companies)"))}">📒 <span style="flex:1">${L("Tally mein baaki", "Due in Tally")} <span class="mu" style="font-size:12px">· ${h(ago(lead.tally_outstanding_at))}</span></span><b>${inr(lead.tally_outstanding)}</b></div>` : ""}
      ${due.map((i) => `<div class="row lp-row">🧾 <span style="flex:1" class="mono">${h(i.invoice_no)}</span><span class="badge ${PAYB[i.pay_status]}">${h(i.pay_status)}</span><b>${inr(i.balance)}</b> <span class="mu">${L("baaki", "due")}</span></div>`).join("")}
      ${(od || []).slice(0, 3).map((o) => `<div class="row lp-row">📦 <span style="flex:1" class="mono">${h(o.order_no)}</span><span class="badge">${h(o.status)}</span>${inr(o.amount)}</div>`).join("")}
      ${(tk || []).map((t) => `<div class="row lp-row" data-lpt="${t.id}">🛠 <span style="flex:1">${h(t.ticket_no)} · ${h(t.title)}</span>${tBadge(t.status)}</div>`).join("")}
      ${(qs || []).map((q) => `<div class="row lp-row" data-act="quote" data-id="${q.id}" role="button" tabindex="0">📄 <span style="flex:1"><span class="mono">${h(q.quote_no)}</span>${q.import_batch ? ' <span class="badge">ERP</span>' : ""} <span class="mu">${h(dOnly(q.quote_date || q.created_at))}</span></span><span class="badge ${QB[q.status] || ""}">${h(q.status)}</span>${inr(q.grand_total)}</div>`).join("")}
      ${qn > 0 ? `<div class="row" style="padding:4px 0 8px"><button class="btn sm ghost" data-lp="allq">📄 ${qn > (qs || []).length ? L(`Sab ${qn} quotations dekho`, `See all ${qn} quotations`) : L("Quotations page par dekho", "Open in Quotations")}</button></div>` : ""}
      ${!(rn || []).length && !due.length && !(od || []).length && !(tk || []).length && !qn ? `<div class="mu" style="padding:8px 0">${L("Koi renewal, order, payment ya ticket nahi", "No renewals, orders, dues or tickets")}${vs?.length ? ` · 📍 ${vs.length} visits` : ""}</div>` : vs?.length ? `<div class="mu" style="padding:6px 0;font-size:12px">📍 ${vs.length} ${L("visits", "visits")}</div>` : ""}
    </div></div>`;
  import("./adsk.js").then((m) => m.adskLine(box, lead.id)).catch(() => {});
  $$("[data-lp]", box).forEach((b) => b.onclick = () => {
    if (b.dataset.lp === "visit") return checkIn(lead, reopen);
    if (b.dataset.lp === "ren") return renewalForm({ lead_id: lead.id, owner_id: lead.owner_id || S.me.id }, reopen);
    if (b.dataset.lp === "tkt") return ticketForm({ lead_id: lead.id }, reopen);
    if (b.dataset.lp === "allq") return HOOK.quotesFor?.(lead.id, lead.company);
  });
  $$("[data-lpr]", box).forEach((r) => r.onclick = () => { const x = rn.find((y) => y.id === +r.dataset.lpr); renewalForm(x.status === "unconfirmed" ? { ...x, status: "active", confirming: true } : x, reopen); });
  $$("[data-lpt]", box).forEach((r) => r.onclick = () => { location.hash = "#/support/" + r.dataset.lpt; });
}
