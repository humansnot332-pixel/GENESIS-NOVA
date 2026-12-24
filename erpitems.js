// =====================================================================
//  ERP quotation lines → the CRM (Products page → "⬆️ ERP items", admin only)
//   The ERP quotations first came in from a report with no product lines, so each got one placeholder line.
//   The real lines (product, description, HSN, qty, unit, price, tax) were later read from the ERP's View
//   pages into a CSV ("genesis-erp-quotation-items-….csv"). Drop that CSV here → preview → apply.
//   • quotations: the server replaces ONLY that placeholder line (an edited quotation is never touched)
//     and recomputes the totals from the real lines
//   • products: an empty description / HSN gets filled from the latest quotation of the same product
//   Cost / purchase / profit columns are never read. Nothing from the file is stored except these lines.
// =====================================================================
import { sb, h, toast, fail, modal, closeModal, busy, isAdmin } from "./core.js";
import { L } from "./i18n.js";
import { readTableFile, headerRow } from "./import.js";
import { loadProducts } from "./biz.js";

const $ = (s, r = document) => r.querySelector(s);
const n0 = (n) => Number(n || 0).toLocaleString("en-IN");
const num = (v) => { const x = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(x) ? x : 0; };
const clean = (v) => { const x = String(v ?? "").replace(/\s+/g, " ").trim(); return /^(na|n\/a|none|null|-+)$/i.test(x) ? "" : x; };
const key = (x) => String(x || "").toLowerCase().replace(/\s+/g, " ").trim();
const UNIT = { number: "Nos", numbers: "Nos", nos: "Nos", no: "Nos", "measurement_val": "Nos", year: "Year", years: "Year", month: "Month", months: "Month" };

// GST rate of one line: the "GST @18%" text, else tax ÷ taxable value, else 18
function taxOf(r) {
  const t = String(r.taxation || "");
  if (/not applicable|exempt|\bnil\b/i.test(t)) return 0;
  const m = t.match(/(\d+(?:\.\d+)?)\s*%/); if (m) return +m[1];
  if (String(r.tax_amount ?? "").trim() !== "") {
    const base = num(r.taxable_value) || num(r.qty) * num(r.unit_price), rate = base > 0 ? (num(r.tax_amount) / base) * 100 : -1;
    const std = [0, 5, 12, 18, 28].find((s) => Math.abs(s - rate) < 0.6); if (std != null) return std;
  }
  return 18;
}
// the rate: Price, else Taxable ÷ Qty, else the line Total ÷ Qty — the ERP's AMC (and some older) quotations show only a
// Total, before GST (round monthly / yearly rates), so GST is still added on top; a Total with a Tax amount drops the tax first
const r2 = (x) => Math.round(x * 100) / 100;
function rateOf(r, qty) {
  if (num(r.unit_price)) return num(r.unit_price);
  if (num(r.taxable_value)) return r2(num(r.taxable_value) / qty);
  if (num(r.total)) return r2((num(r.total) - num(r.tax_amount)) / qty);
  return 0;
}
function lineOf(r) {
  let qty = num(r.qty) || 1, price = rateOf(r, qty);
  // some lines are priced per licence: Qty 1 · Lic. Qty 4 · Price 1,04,160 → Taxable 4,16,640. Then the 4 licences are the quantity;
  // any other line whose Taxable isn't Qty × Price keeps the ERP's own Taxable amount
  const tv = num(r.taxable_value), lic0 = num(r.lic_qty);
  if (tv > 0 && Math.abs(qty * price - tv) > Math.max(1, qty * 0.006)) {
    if (lic0 > 1 && Math.abs(qty * lic0 * price - tv) <= 1) qty *= lic0; else price = r2(tv / qty);
  }
  const u = clean(r.unit), it = {
    desc: clean(r.product).slice(0, 300), details: String(r.description || "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1000),
    hsn: clean(r.hsn).replace(/[^0-9A-Za-z]/g, "").slice(0, 12), qty, unit: UNIT[u.toLowerCase()] || u || "Nos", price, tax: taxOf(r),
  };
  const w = clean(r.warranty), lic = clean(r.lic_qty);
  if (w) it.warranty = w.slice(0, 60);
  if (lic) it.lic = lic.slice(0, 60);
  return it;
}

// CSV rows → { quotes: Map(no → items[]), products: Map(name key → {name, notes, hsn}) }
function build(rows, hd) {
  const col = Object.fromEntries(hd.map((x, i) => [x.toLowerCase().trim(), i]));
  for (const need of ["quotation_no", "proposal_id", "product", "qty", "unit_price"]) if (!(need in col)) throw new Error(L(`Ye ERP reader wali CSV nahi lagti (column "${need}" nahi mila)`, `This isn't the ERP reader CSV (no "${need}" column)`));
  const F = ["proposal_id", "quotation_no", "sr", "product", "description", "taxation", "hsn", "qty", "unit", "lic_qty", "warranty", "unit_price", "taxable_value", "tax_amount", "total", "quote_value"];
  const pick = (r) => Object.fromEntries(F.map((k) => [k, k in col ? r[col[k]] ?? "" : ""]));
  const byNo = new Map();
  for (const raw of rows) {
    const r = pick(raw), no = clean(r.quotation_no), pid = +r.proposal_id || 0;
    if (!no || !clean(r.product)) continue;
    const cur = byNo.get(no);
    if (!cur || pid > cur.pid) byNo.set(no, { pid, rows: [r] });          // same number twice in the ERP → the newer one
    else if (pid === cur.pid) cur.rows.push(r);
  }
  const quotes = new Map(), prods = new Map();
  for (const [no, { pid, rows: rs }] of byNo) {
    rs.sort((a, b) => num(a.sr) - num(b.sr));
    const items = rs.map(lineOf).filter((x) => x.desc);
    // one line and no number on it at all → the quotation's own ERP value is that line (12 such in the 2026 file)
    if (items.length === 1 && !items[0].price && num(rs[0].quote_value)) items[0].price = r2(num(rs[0].quote_value) / items[0].qty);
    if (items.length) quotes.set(no, items);
    for (const it of items) {                                               // latest quotation wins for each product
      const k = key(it.desc), p = prods.get(k);
      if (!p) prods.set(k, { name: it.desc, notes: it.details, hsn: it.hsn, pid, n: 1 });
      else { p.n++; if (pid > p.pid) { if (it.details) p.notes = it.details; if (it.hsn) p.hsn = it.hsn; p.pid = pid; } else { p.notes ||= it.details; p.hsn ||= it.hsn; } }
    }
  }
  return { quotes, prods };
}

async function targetNos() {      // CRM quotations the import may still change: the placeholder line, or imported lines at ₹0
  const out = new Set();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.rpc("erp_items_targets").range(from, from + 999);
    if (error) throw error;
    (data || []).forEach((r) => out.add(typeof r === "string" ? r : r.erp_items_targets));
    if ((data || []).length < 1000) return out;
  }
}

export async function openErpItemsImport(done) {
  if (!isAdmin()) return toast(L("Sirf Admin", "Admin only"), true);
  let D = null;   // { file, quotes, prods, match:[no], miss, fill:[{name,notes,hsn}], newNames }
  const m = modal({
    title: L("⬆️ ERP quotations ke asli items", "⬆️ Real items of the ERP quotations"), wide: true,
    body: `<p class="mu" style="margin-top:0">${L("ERP reader se bani CSV (<b>genesis-erp-quotation-items-….csv</b>) yahan daalo. Purani ERP quotations ki \"ERP report mein …\" wali ek line hat ke asli products, description, HSN, qty aur rate aayenge. Jo quotation kisi ne badli hai, use haath nahi lagega.",
      "Drop the CSV made by the ERP reader (<b>genesis-erp-quotation-items-….csv</b>). The old ERP quotations' single \"ERP report …\" line is replaced by the real products, description, HSN, qty and rate. A quotation someone has edited is left alone.")}</p>
      <label class="dropzone" id="eiDrop"><input type="file" id="eiF" accept=".csv,text/csv" hidden>📂 <b>${L("CSV chuno ya yahan chhodo", "Choose the CSV or drop it here")}</b><span class="mu" style="font-size:12.5px">genesis-erp-quotation-items-18287.csv</span></label>
      <div id="eiOut" aria-live="polite"></div>`,
    foot: `<button class="btn" data-close>${L("Band karo", "Close")}</button><span class="sp" style="flex:1"></span><button class="btn primary" id="eiGo" disabled>${L("Import karo", "Import")}</button>`,
  });
  const out = $("#eiOut", m), go = $("#eiGo", m);
  const draw = () => {
    if (!D) { out.innerHTML = ""; go.disabled = true; return; }
    const sample = D.match.slice(0, 6).map((no) => { const it = D.quotes.get(no); return `<tr style="cursor:default"><td data-raw>${h(no)}</td><td data-raw>${h(it[0].desc.slice(0, 60))}${it.length > 1 ? ` <span class="mu">+${it.length - 1}</span>` : ""}</td><td class="sub" data-raw>${h((it[0].details || "—").split("\n")[0].slice(0, 70))}</td><td>${n0(it[0].qty)} ${h(it[0].unit)}</td><td>₹${n0(it[0].price)}</td><td>${it[0].tax}%</td></tr>`; }).join("");
    out.innerHTML = `<div class="card ci-card"><div class="card-h"><h3>🧾 ${L("Quotations", "Quotations")} <span class="mu" style="font-weight:400" data-raw>· ${h(D.file)}</span></h3></div><div class="card-b">
      <div class="ci-kpis"><div><b>${n0(D.quotes.size)}</b><span>${L("quotations file mein", "quotations in the file")}</span></div>
        <div><b>${n0(D.match.length)}</b><span>${L("CRM mein theek honge (placeholder ya ₹0 wali line)", "get fixed in the CRM (placeholder or ₹0 lines)")}</span></div>
        <div><b>${n0(D.miss)}</b><span>${L("CRM mein pehle se theek / badli hui — chhodi", "already right / edited in the CRM — skipped")}</span></div>
        <div><b>${n0(D.lines)}</b><span>${L("items (lines)", "item lines")}</span></div></div>
      <details><summary>${L("Sample dekho", "See a sample")}</summary><div class="tbl-wrap" style="max-height:240px"><table class="tbl"><thead><tr><th>${L("Quotation", "Quotation")}</th><th>Product</th><th>${L("Description", "Description")}</th><th>Qty</th><th>${L("Rate", "Rate")}</th><th>GST</th></tr></thead><tbody>${sample}</tbody></table></div></details>
      <p class="mu" style="font-size:12.5px;margin:8px 0 0">💡 ${L("Total ab asli items se banega. ERP ka \"quote value\" aksar tax ke saath tha, aur CRM ne us par phir 18% joda tha — isliye kai quotations ka total kam (sahi) ho jayega.",
        "Totals are rebuilt from the real items. The ERP \"quote value\" often already included tax and the CRM added 18% on top — so many totals will drop to the correct figure.")}</p></div></div>
    <div class="card ci-card"><div class="card-h"><h3>📦 ${L("Products", "Products")}</h3></div><div class="card-b">
      <div class="ci-kpis"><div><b>${n0(D.prods.size)}</b><span>${L("alag products file mein", "different products in the file")}</span></div>
        <div><b>${n0(D.fill.length)}</b><span>${L("CRM products ka khaali description / HSN bharega", "CRM products get their empty description / HSN filled")}</span></div>
        <div><b>${n0(D.newNames)}</b><span>${L("CRM product list mein nahi (abhi nahi jodenge)", "not in the CRM product list (not added now)")}</span></div></div>
      <p class="mu" style="font-size:12.5px;margin:8px 0 0">${L("Sirf khaali description / HSN bharega — jo pehle se likha hai wo nahi badlega. Description us product ki sabse nayi quotation se aayega.", "Only an empty description / HSN is filled — nothing already written changes. The description comes from that product's latest quotation.")}</p></div></div>
    <div id="eiProg" class="mu" style="margin-top:8px"></div>`;
    go.disabled = !(D.match.length || D.fill.length);
  };
  const take = async (f) => {
    if (!f) return;
    let sheets; try { sheets = await readTableFile(f); } catch (e) { return toast(f.name + ": " + (e.message || e), true); }
    const sh = sheets[0]; if (!sh) return toast(L("File khaali hai", "The file is empty"), true);
    const hi = headerRow(sh.rows), hd = (sh.rows[hi] || []).map((x) => String(x || "").trim());
    let built; try { built = build(sh.rows.slice(hi + 1), hd); } catch (e) { return toast(e.message, true); }
    const [have, prodList] = await Promise.all([targetNos(), loadProducts(true)]);
    const match = [...built.quotes.keys()].filter((no) => have.has(no));
    const byName = new Map(); (prodList || []).forEach((p) => { const k = key(p.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(p); });
    const fill = [], lines = match.reduce((s, no) => s + built.quotes.get(no).length, 0);
    let newNames = 0;
    for (const [k, p] of built.prods) {
      const hit = byName.get(k);
      if (!hit) { newNames++; continue; }
      if (hit.some((x) => (!String(x.notes || "").trim() && p.notes) || (!String(x.hsn || "").trim() && p.hsn))) fill.push({ name: p.name, notes: p.notes, hsn: p.hsn });
    }
    D = { file: f.name, ...built, match, miss: built.quotes.size - match.length, fill, newNames, lines };
    draw();
  };
  const inp = $("#eiF", m), drop = $("#eiDrop", m);
  inp.onchange = () => busy(drop, () => take(inp.files[0]).catch(fail));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); busy(drop, () => take(e.dataTransfer.files[0]).catch(fail)); });
  go.onclick = (e) => busy(e.target, async () => {
    const prog = $("#eiProg", m), B = 400;
    let upd = 0, filled = 0;
    for (let i = 0; i < D.match.length; i += B) {
      const part = D.match.slice(i, i + B).map((no) => ({ no, items: D.quotes.get(no) }));
      const { data, error } = await sb.rpc("erp_items_apply", { p: part });
      if (error) { prog.textContent = L(`${n0(upd)} ho chuki thi, phir ruk gaya — dobara "Import karo" dabao, wahin se chalega`, `${n0(upd)} were done before it stopped — press "Import" again to continue`); return fail(error); }
      upd += data.updated || 0;
      prog.textContent = L(`Quotations: ${n0(Math.min(i + B, D.match.length))} / ${n0(D.match.length)} …`, `Quotations: ${n0(Math.min(i + B, D.match.length))} / ${n0(D.match.length)} …`);
    }
    for (let i = 0; i < D.fill.length; i += 1000) {
      const { data, error } = await sb.rpc("erp_product_fill", { p: D.fill.slice(i, i + 1000) });
      if (error) return fail(error);
      filled += data.updated || 0;
    }
    closeModal();
    toast(L(`✔ ${n0(upd)} quotations mein asli items aa gaye · ${n0(filled)} products ka description / HSN bhara`, `✔ ${n0(upd)} quotations got their real items · ${n0(filled)} products got a description / HSN`));
    await loadProducts(true); done?.();
  });
}
