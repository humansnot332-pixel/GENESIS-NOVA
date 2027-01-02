// =====================================================================
//  Vendor POs — made by themselves when the Director approves an OBF
//  (one PO per vendor, at the OBF cost), mailed to the vendor from the
//  salesperson's Gmail; "Maal aa gaya" on every PO → the order is delivered.
//  "+ Vendor PO" makes an external one by hand, without an OBF (migration 252).
// =====================================================================
import { sb, S, h, inr, ic, toast, fail, modal, closeModal, busy, isMgr, isAdmin, userName, dOnly, ago, confirmBox, srchOr, srchFilter, srchBox, wireSrch, waHref, openTab } from "./core.js";
import { L } from "./i18n.js";
import { dateState, dateBarHtml, wireDateBar, applyDates } from "./datebar.js";
import { newBtns, wireNewBtns } from "./obf.js";
const PD = dateState("vpo");

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const r2 = (n) => Math.round((+n + Number.EPSILON) * 100) / 100;
const ST = {
  draft: [L("Draft — bhejna hai", "Draft — to send"), "warn"], sent: [L("📧 Vendor ko gaya", "📧 Sent to vendor"), "info"],
  received: [L("✅ Maal aa gaya", "✅ Goods received"), "good"], cancelled: ["Cancelled", "bad"],
};
const badge = (s) => `<span class="badge ${ST[s]?.[1] || ""}">${h(ST[s]?.[0] || s)}</span>`;
// same maths as the server (obf_totals): line → paise, GST per rate → paise, total → rupee
function calc(items) {
  const base = {}; let sub = 0;
  (items || []).forEach((it) => { const a = r2((+it.qty || 0) * (+it.rate || 0)); sub += a; base[+it.tax || 0] = (base[+it.tax || 0] || 0) + a; });
  let tax = 0; Object.keys(base).forEach((k) => { if (+k) tax += r2((base[k] * +k) / 100); });
  sub = r2(sub); tax = r2(tax);
  return { sub, tax, grand: Math.round(sub + tax) };
}

// ---------------------------------------------------------------- list
// v227 · one tab box for the PO page: Open | Received | All | Vendors
const poTabs = (f) => `<div class="seg" role="tablist" aria-label="${h(L("Vendor PO", "Vendor PO"))}">${[["open", L("Khule", "Open")], ["received", L("Maal aa gaya", "Received")], ["all", L("Sab", "All")], ["vendors", "📇 " + L("Vendors", "Vendors")]].map(([k, l]) => `<button class="seg-b ${f === k ? "on" : ""}" role="tab" aria-selected="${f === k}" data-pf="${k}">${h(l)}</button>`).join("")}</div>`;
export async function viewPurchase(el) {
  const f = el.dataset.f || "open";
  if (f === "vendors") return viewVendors(el);
  let q = sb.from("purchase_orders").select("id, po_no, vendor_name, status, grand_total, po_date, expected_at, sent_at, received_at, notes, owner_id, obf_id").order("created_at", { ascending: false }).limit(300);
  if (f === "open") q = q.in("status", ["draft", "sent"]); else if (f === "received") q = q.eq("status", "received");
  q = applyDates(q, "created_at", PD, true);
  const pq = el.dataset.pq || "";
  q = srchOr(q, pq, ["po_no", "vendor_name", "notes"]);       // v276: PO no., vendor, customer / OBF it is for
  const { data, error } = await q; if (error) throw error;
  const ist = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), today = ist(new Date());
  const late = (p) => p.status === "sent" && (p.expected_at || (p.sent_at && ist(new Date(new Date(p.sent_at).getTime() + 7 * 864e5)))) < today;
  el.innerHTML = `<div class="pg-head">${poTabs(f)}${newBtns("purchase")}</div>
  <div class="pg-head"><span class="mu pg-note">📦 ${L("OBF approve hote hi har vendor ka PO apne aap banta hai", "Every vendor gets a PO by itself when an OBF is approved")}</span>
    ${srchBox("pq", pq, L("PO no., vendor ya customer…", "PO no., vendor or customer…"))}${dateBarHtml("vpo", PD)}</div>
  <div class="card"><div class="tbl-wrap">${!data.length ? `<div class="empty"><b>${L("Koi vendor PO nahi", "No vendor POs")}</b>${L("OBF mein vendor + cost bharo — approve hote hi PO yahan aa jayega.", "Fill vendor + cost in the OBF — the PO shows up here once it is approved.")}<br>${L("Bahar ki cheez ke liye upar “+ Vendor PO” dabao.", "For something external press “+ Vendor PO” above.")}</div>`
    : `<table class="tbl"><thead><tr><th>PO</th><th>Vendor</th><th>Status</th><th class="num">Total</th><th>${L("Kiske liye", "For")}</th><th>${L("Kab tak", "Due")}</th></tr></thead><tbody>
    ${data.map((p) => `<tr data-po="${p.id}"><td class="mono">${h(p.po_no)}</td><td class="co">${h(p.vendor_name)}${p.obf_id ? "" : ` <span class="badge">External</span>`}</td><td>${badge(p.status)}${late(p) ? ` <span class="badge bad">⏰ ${L("late", "late")}</span>` : ""}</td>
      <td class="num">${inr(p.grand_total)}</td><td class="sub">${h([String(p.notes || "").split(" · ")[0].replace(/^For /, ""), userName(p.owner_id)].filter(Boolean).join(" · "))}</td>
      <td class="sub">${p.status === "received" ? "✅ " + h(ago(p.received_at)) : p.expected_at ? h(dOnly(p.expected_at)) : p.sent_at ? h(ago(p.sent_at)) : "—"}</td></tr>`).join("")}</tbody></table>`}</div></div>`;
  $$("[data-pf]", el).forEach((b) => b.onclick = () => { el.dataset.f = b.dataset.pf; viewPurchase(el); });
  wireDateBar(el, "vpo", PD, () => viewPurchase(el));
  wireNewBtns(el, () => viewPurchase(el));
  wireSrch(el, "pq", (v) => { el.dataset.pq = v; return viewPurchase(el); });
  $$("[data-po]", el).forEach((r) => r.onclick = () => openPo(+r.dataset.po, () => viewPurchase(el)));
}

// ---------------------------------------------------------------- vendor directory
// everyone can look a vendor up (call / mail); managers also see how many prices the CRM has learned from POs
// v231 · every vendor shows what it supplies (Laptops · HP, Printer, UPS…) — the chips on top filter the list,
// and with a category picked the row shows THAT line's person + phone (Redington has a different person per line)
const telOf = (p) => String(p || "").split(/[,/]/)[0].replace(/[^\d+]/g, "");
const ckey = (c) => String(c || "").trim().toLowerCase();
const supTxt = (x) => [x.category, x.products].filter(Boolean).join(" · ");
// v237 · the category filter, grouped: Hardware / Network & Security / Software / Service, one tidy row each
const VC_GROUPS = [
  ["svc", "🔧", ["Service & rental", "Service & rental"], /repair|service|rental|\bamc\b|maintenance/i],
  ["net", "🌐", ["Network & security", "Network & security"], /network|firewall|antivirus|security|cctv|wi-?fi|switch|router|cabl/i],
  ["sw", "🧾", ["Software & cloud", "Software & cloud"], /licen|microsoft|google|workspace|tally|domain|hosting|software|cloud|adobe|autodesk|email/i],
  ["hw", "💻", ["Hardware", "Hardware"], /laptop|macbook|monitor|printer|refurb|\bups\b|rack|desktop|server|material|hardware|storage|toner|cartridge|accessor|computer|pc\b/i],
  ["oth", "🏬", ["Distributor & others", "Distributor & others"], /./],
];
function catPanel(catList, vc, noCat, total) {
  const groups = VC_GROUPS.map((g) => ({ g, items: [] }));
  catList.forEach((c) => groups.find((x) => x.g[3].test(c[1].name)).items.push(c));
  const chip = (k, label, n, cls = "") => `<button class="chip${cls}${vc === k ? " on" : ""}" data-vc="${h(k)}">${label}<span class="cnt">${n}</span></button>`;
  return `<div class="vcat-panel" role="group" aria-label="${h(L("Kya supply karta hai", "What they supply"))}">
    <div class="vcg-top">${chip("", L("Sab vendors", "All vendors"), total)}${noCat ? chip("-", "⚠ " + L("Category nahi", "No category"), noCat, " warnc") : ""}</div>
    ${["hw", "net", "sw", "svc", "oth"].map((id) => groups.find((x) => x.g[0] === id)).filter((x) => x.items.length).map(({ g, items }) => `<div class="vcg"><span class="vcg-l">${g[1]} ${L(...g[2])}</span><div class="chips">${items.map(([k, c]) => chip(k, h(c.name), c.v.size)).join("")}</div></div>`).join("")}
  </div>`;
}
async function viewVendors(el) {
  const mgr = isMgr(), vqs = el.dataset.vq || "", vc = el.dataset.vc || "";
  const [{ data, error }, { data: pos }, vp, { data: sup }] = await Promise.all([
    sb.from("vendors").select("id, code, name, contact, email, phone, landline, gstin, pan, address, area, city, state, pincode, kind, active").order("name").limit(3000),
    sb.from("purchase_orders").select("vendor_id").limit(5000),
    mgr ? sb.from("vendor_prices").select("vendor").limit(20000) : Promise.resolve({ data: [] }),
    sb.from("vendor_supply").select("id, vendor_id, category, products, contact, phone").order("id").limit(10000),
  ]);
  if (error) throw error;
  const poN = {}; (pos || []).forEach((p) => { poN[p.vendor_id] = (poN[p.vendor_id] || 0) + 1; });
  const vk = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const prN = {}; (vp.data || []).forEach((r) => { prN[vk(r.vendor)] = (prN[vk(r.vendor)] || 0) + 1; });
  const supOf = {}, cats = {};
  (sup || []).forEach((x) => { (supOf[x.vendor_id] ||= []).push(x); const k = ckey(x.category); cats[k] ||= { name: x.category, v: new Set() }; cats[k].v.add(x.vendor_id); });
  const catList = Object.entries(cats).sort((a, b) => b[1].v.size - a[1].v.size || a[1].name.localeCompare(b[1].name));
  const rows = srchFilter((data || []).filter((v) => !vc || (vc === "-" ? !supOf[v.id] : (supOf[v.id] || []).some((x) => ckey(x.category) === vc))),
    vqs, (v) => [v.code, v.name, v.contact, v.email, v.phone, v.landline, v.area, v.city, v.gstin, v.pan, ...(supOf[v.id] || []).map((x) => [supTxt(x), x.contact, x.phone].join(" "))]);
  const noCat = (data || []).filter((v) => !supOf[v.id]).length;
  // the vendor's number, plus this category's own number when it is a different one
  const digits = (p) => String(p || "").replace(/\D/g, "").slice(-10);
  const phoneCell = (v) => {
    const main = v.phone ? String(v.phone).split(",")[0].trim() : "", seen = new Set([digits(main)]), extra = [];
    if (vc && vc !== "-") (supOf[v.id] || []).filter((x) => ckey(x.category) === vc && x.phone).forEach((x) => { const k = digits(x.phone); if (k && !seen.has(k)) { seen.add(k); extra.push(String(x.phone).trim()); } });
    const a = (p) => `<a href="tel:${h(telOf(p))}" data-stop>${h(p)}</a>`;
    const list = [main, ...extra].filter(Boolean);
    return (list.length ? list.map((p, i) => i ? `<div class="sub">${a(p)}</div>` : a(p)).join("") : "") + (v.landline ? `<div class="sub">${h(v.landline)}</div>` : "") || `<span class="mu">—</span>`;
  };
  const supCell = (v) => {
    const all = supOf[v.id] || [];
    // v251 · this category's person only — the number has its own Phone column; the product text only when it says more than the category
    if (vc && vc !== "-") return all.filter((x) => ckey(x.category) === vc).map((x) => {
      const who = x.contact || v.contact || "", prod = x.products && ckey(x.products) !== ckey(x.category) ? x.products : "";
      return `<div class="vsl">${who ? `<b>${h(who)}</b>` : `<span class="mu">—</span>`}${prod ? `<div class="sub">${h(prod)}</div>` : ""}</div>`;
    }).join("") || `<span class="mu">—</span>`;
    const seen = new Set(), chips = [];
    all.forEach((x) => { const t = supTxt(x), k = t.toLowerCase(); if (!seen.has(k)) { seen.add(k); chips.push(`<span class="badge acc">${h(t)}</span>`); } });
    return chips.length ? `<div class="vchips">${chips.join("")}</div>` : `<span class="mu">—</span>`;
  };
  el.innerHTML = `<div class="pg-head">${poTabs("vendors")}
    <div class="pg-acts">${mgr ? `<button class="btn" id="vErp">⬆️ ${L("ERP list", "ERP list")}</button>` : ""}<button class="btn primary" id="vAdd">＋ Vendor</button></div></div>
    <div class="toolbar"><input class="input grow" id="vq" placeholder="${h(L("Vendor / contact / area / GSTIN / kya deta hai search…", "Search vendor / contact / area / GSTIN / what they supply…"))}" value="${h(el.dataset.vq || "")}">
    <span class="mu">${(rows.length).toLocaleString("en-IN")} vendors</span></div>
    ${catList.length ? catPanel(catList, vc, noCat, (data || []).length) : ""}
  <div class="card"><div class="tbl-wrap">${!rows.length ? `<div class="empty"><b>${L("Koi vendor nahi mila", "No vendor found")}</b></div>` : `<table class="tbl"><thead><tr><th>Vendor</th><th class="vph">${L("Phone", "Phone")}</th><th class="vsup">${vc && vc !== "-" ? h(cats[vc]?.name || "") + " — " + L("kaun", "who") : L("Kya deta hai", "Supplies")}</th><th>Email</th><th>${L("Area", "Area")}</th><th>GSTIN</th><th class="num">POs</th>${mgr ? `<th class="num">🔒 ${L("Prices", "Prices")}</th>` : ""}</tr></thead><tbody>
    ${rows.slice(0, 500).map((v) => `<tr data-vd="${v.id}"><td><div class="co">${h(v.name)}${v.active === false ? ` <span class="badge bad">${L("Band", "Inactive")}</span>` : ""}</div><div class="sub">${h([v.code, v.contact].filter(Boolean).join(" · "))}</div></td>
      <td class="vph">${phoneCell(v)}</td>
      <td class="vsup">${supCell(v)}</td>
      <td class="sub">${v.email ? `<a href="mailto:${h(v.email)}" data-stop>${h(v.email)}</a>` : "—"}</td>
      <td class="sub">${h([v.area, v.city && v.city !== v.area ? v.city : "", v.pincode].filter(Boolean).join(", ") || "—")}</td>
      <td class="mono sub">${h(v.gstin || "—")}</td><td class="num">${poN[v.id] || ""}</td>${mgr ? `<td class="num">${prN[vk(v.name)] || ""}</td>` : ""}</tr>`).join("")}</tbody></table>`}</div></div>
  <p class="mu" style="font-size:12.5px">💡 ${L("OBF mein vendor isi list se chuno — har PO ke baad us vendor ka rate apne aap yaad rehta hai, agli OBF mein cost aur margin khud bharte hain. Vendor kholke “Kya supply karta hai” mein category jodo / hatao.", "Pick the OBF vendor from this list — after each PO the CRM remembers that vendor's rate, so the next OBF fills cost and margin by itself. Open a vendor to add / remove what they supply.")}</p>`;
  $$("[data-pf]", el).forEach((b) => b.onclick = () => { el.dataset.f = b.dataset.pf; viewPurchase(el); });
  $$("[data-vc]", el).forEach((b) => b.onclick = () => { el.dataset.vc = b.dataset.vc; viewVendors(el); });
  wireSrch(el, "vq", (v) => { el.dataset.vq = v; return viewVendors(el); });
  $$("[data-stop]", el).forEach((a) => a.onclick = (e) => e.stopPropagation());
  const allCats = catList.map(([, c]) => c.name);
  $$("[data-vd]", el).forEach((r) => r.onclick = () => vendorForm((data || []).find((v) => v.id === +r.dataset.vd), () => viewVendors(el), supOf[+r.dataset.vd] || [], allCats));
  $("#vAdd", el).onclick = () => vendorForm({}, () => viewVendors(el), [], allCats);
  $("#vErp", el)?.addEventListener("click", () => import("./catimp.js").then((x) => x.openCatalogImport(() => viewVendors(el))));
}
function vendorForm(v, done, sup0 = [], allCats = []) {
  const F = [["name", L("Vendor / company *", "Vendor / company *"), 120], ["contact", L("Contact person", "Contact person"), 120], ["phone", L("Mobile", "Mobile"), 120], ["landline", "Landline", 60],
    ["email", "Email", 200], ["gstin", "GSTIN", 15], ["pan", "PAN", 10], ["code", L("Vendor code", "Vendor code"), 20], ["area", L("Area", "Area"), 80], ["city", L("City", "City"), 80],
    ["state", L("State", "State"), 60], ["pincode", "Pincode", 10]];
  let sup = sup0.map((x) => ({ ...x }));
  const m = modal({ title: v.id ? "🏭 " + v.name : L("🏭 Naya vendor", "🏭 New vendor"), wide: true,
    body: `<div class="grid3">${F.map(([k, l, n]) => `<div><label class="f" for="vf_${k}">${h(l)}</label><input class="input" id="vf_${k}" maxlength="${n}" value="${h(v[k] || "")}"></div>`).join("")}</div>
      <label class="f" for="vf_address">${L("Address", "Address")}</label><textarea class="input" id="vf_address" rows="2" maxlength="500">${h(v.address || "")}</textarea>
      <div class="vsup"><div class="vsup-h">🧰 ${L("Kya supply karta hai", "What they supply")}</div><div id="vsList"></div>
        <div class="vsup-add"><input class="input" id="vs_cat" list="vsCatDL" maxlength="60" placeholder="${h(L("Category — Laptops, Printer…", "Category — Laptops, Printer…"))}" aria-label="Category"><datalist id="vsCatDL">${allCats.map((c) => `<option value="${h(c)}">`).join("")}</datalist>
        <input class="input" id="vs_prod" maxlength="200" placeholder="${h(L("Brand / product — HP, Dell…", "Brand / product — HP, Dell…"))}" aria-label="${h(L("Brand / product", "Brand / product"))}">
        <input class="input" id="vs_con" maxlength="120" placeholder="${h(L("Kisse baat kare", "Contact person"))}" aria-label="${h(L("Kisse baat kare", "Contact person"))}">
        <input class="input" id="vs_ph" maxlength="60" placeholder="${h(L("Phone", "Phone"))}" aria-label="${h(L("Phone", "Phone"))}">
        <button class="btn" id="vsAdd" type="button">＋ ${L("Jodo", "Add")}</button></div></div>
      ${v.id ? `<label class="qtdef" style="margin-top:8px"><input type="checkbox" id="vf_active"${v.active === false ? "" : " checked"}> ${L("Active (OBF / PO mein dikhe)", "Active (shown in OBF / PO)")}</label>` : ""}`,
    foot: `${v.id && isMgr() ? `<button class="btn danger" id="vfDel">${L("Delete", "Delete")}</button>` : ""}<span class="sp" style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="vfSave">Save</button>` });
  const drawSup = () => {
    $("#vsList", m).innerHTML = sup.length ? sup.map((x, i) => `<div class="vsup-row"><span class="badge acc">${h(x.category)}</span><span>${h(x.products || "")}</span><span class="sub">${h([x.contact, x.phone].filter(Boolean).join(" · "))}</span><button class="btn sm ghost" type="button" data-vsx="${i}" aria-label="${h(L("Hatao", "Remove"))}">✕</button></div>`).join("")
      : `<div class="mu" style="font-size:12.5px">${L("Abhi kuch nahi — neeche category likh ke “Jodo” dabao", "Nothing yet — type a category below and press “Add”")}</div>`;
    $$("[data-vsx]", m).forEach((b) => b.onclick = () => { sup.splice(+b.dataset.vsx, 1); drawSup(); });
  };
  drawSup();
  const addSup = () => {
    const g = (id) => $(id, m).value.trim().replace(/\s+/g, " ");
    let cat = g("#vs_cat"); if (!cat) { $("#vs_cat", m).focus(); return toast(L("Category likho — jaise Laptops", "Type a category — like Laptops"), true); }
    cat = allCats.find((c) => ckey(c) === ckey(cat)) || cat;          // same spelling as the rest of the list
    const row = { category: cat, products: g("#vs_prod") || null, contact: g("#vs_con") || null, phone: g("#vs_ph") || null };
    if (sup.some((x) => ckey(x.category) === ckey(cat) && ckey(x.contact) === ckey(row.contact) && (x.phone || "") === (row.phone || ""))) return toast(L("Ye line pehle se hai", "That line is already there"), true);
    sup.push(row); ["#vs_cat", "#vs_prod", "#vs_con", "#vs_ph"].forEach((id) => { $(id, m).value = ""; }); drawSup(); $("#vs_cat", m).focus();
  };
  $("#vsAdd", m).onclick = addSup;
  ["#vs_cat", "#vs_prod", "#vs_con", "#vs_ph"].forEach((id) => $(id, m).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addSup(); } }));
  $("#vfSave", m).onclick = (e) => busy(e.target, async () => {
    const row = Object.fromEntries(F.map(([k]) => [k, $("#vf_" + k, m).value.trim() || null]));
    row.address = $("#vf_address", m).value.trim() || null;
    if (!row.name || !/[a-z]/i.test(row.name)) { $("#vf_name", m).focus(); return toast(L("Vendor ka sahi naam daalo", "Enter the vendor's name"), true); }
    if ($("#vs_cat", m).value.trim()) addSup();                         // typed a line but forgot "Add"
    if (row.gstin) row.gstin = row.gstin.toUpperCase();
    if (row.pan) row.pan = row.pan.toUpperCase();
    if (row.email) row.email = row.email.toLowerCase();
    if (v.id) row.active = $("#vf_active", m).checked;
    const res = v.id ? await sb.from("vendors").update({ ...row, updated_at: new Date().toISOString() }).eq("id", v.id).select("id").single() : await sb.from("vendors").insert(row).select("id").single();
    if (res.error) { if (res.error.code === "23505") return toast(L("Ye vendor code pehle se kisi aur ka hai", "That vendor code is already used"), true); throw res.error; }
    const vid = res.data.id, keep = new Set(sup.filter((x) => x.id).map((x) => x.id));
    const gone = sup0.filter((x) => !keep.has(x.id)).map((x) => x.id), add = sup.filter((x) => !x.id).map((x) => ({ vendor_id: vid, category: x.category, products: x.products, contact: x.contact, phone: x.phone }));
    if (gone.length) { const { error } = await sb.from("vendor_supply").delete().in("id", gone); if (error) throw error; }
    if (add.length) { const { error } = await sb.from("vendor_supply").insert(add); if (error && error.code !== "23505") throw error; }
    closeModal(); toast("Saved ✔"); done?.();
  });
  $("#vfDel", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    if (!(await confirmBox(L(`"${v.name}" delete karna hai?`, `Delete "${v.name}"?`), "Delete"))) return;
    const { error } = await sb.from("vendors").delete().eq("id", v.id);
    if (error) return toast(L("Is vendor ke PO hain — delete nahi hoga, 'Active' hata do", "This vendor has POs — untick 'Active' instead"), true);
    closeModal(); done?.();
  }));
}

// ---------------------------------------------------------------- one PO
const newLine = () => ({ desc: "", details: "", unit: "", qty: 1, rate: null, tax: 18, hsn: "" });
// id null = a new external PO: nothing is written to the database before the first Save
export async function openPo(id, done) {
  const co = S.settings.company || {};
  const { data: p0, error } = id ? await sb.from("purchase_orders").select("*").eq("id", id).single()
    : { data: { id: null, status: "draft", po_date: new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }), owner_id: S.me.id, items: [newLine()], vendor_name: "", terms: "As agreed", deliver_to: [co.name, co.address].filter(Boolean).join(", ") } };
  if (error) return fail(error);
  const p = structuredClone(p0); p.items ||= [];
  let v = {};
  if (p.vendor_id) { const { data } = await sb.from("vendors").select("*").eq("id", p.vendor_id).single(); v = data || {}; }
  const mine = p.owner_id === S.me.id || isMgr(), draft = p.status === "draft" && mine, open = ["draft", "sent"].includes(p.status) && mine, ext = draft && !p.obf_id;      // no OBF → vendor and lines are made here
  const dis = draft ? "" : " disabled";
  const ban = p.status === "sent" ? `<div class="obf-ban warn">📧 ${L("Vendor ko bheja", "Sent to the vendor")} ${h(ago(p.sent_at))} — ${L("maal aate hi", "when the goods arrive press")} <b>“${L("Maal aa gaya", "Goods received")}”</b></div>`
    : p.status === "received" ? `<div class="obf-ban good">✅ ${L("Maal aa gaya", "Goods received")} · ${h(dOnly(p.received_at))}</div>`
    : p.status === "cancelled" ? `<div class="obf-ban bad">${L("Ye PO cancel hai", "This PO is cancelled")}</div>`
    : !p.id ? `<div class="obf-ban warn">📝 ${L("Bahar ka PO (bina OBF) — vendor, item aur rate bharo, phir Save. Uske baad Email / WhatsApp / PDF ke button aayenge.", "External PO (no OBF) — fill in the vendor, items and rates, then Save. The Email / WhatsApp / PDF buttons come after that.")}</div>`
    : `<div class="obf-ban warn">📝 ${v.email ? L("Draft — ek baar check karo aur “Vendor ko email” dabao", "Draft — check it once and press “Email the vendor”") : L("Draft — vendor ka email daalo aur bhejo", "Draft — add the vendor's email and send it")}</div>`;
  const m = modal({
    title: p.id ? `${p.po_no} · ${p.vendor_name}` : L("Naya Vendor PO (external)", "New vendor PO (external)"), wide: true,
    body: `${ban}
    <div class="obf-cust"><div><b>Vendor</b>
        <div class="obf-2"><div><label class="f">${L("Naam", "Name")}${ext ? " *" : ""}</label><input class="input" id="poVn" value="${h(p.vendor_name)}" maxlength="120"${ext ? ` list="poVl" autocomplete="off" placeholder="${h(L("List se chuno ya naya naam likho", "Pick from the list or type a new name"))}"` : " disabled"}>${ext ? `<datalist id="poVl"></datalist>` : ""}</div><div><label class="f">Contact</label><input class="input" data-v="contact" value="${h(v.contact || "")}" maxlength="120"${mine ? "" : " disabled"}></div>
        <div><label class="f">Email *</label><input class="input" type="email" data-v="email" value="${h(v.email || "")}" maxlength="200"${mine ? "" : " disabled"}></div><div><label class="f">Phone</label><input class="input" data-v="phone" value="${h(v.phone || "")}" maxlength="40"${mine ? "" : " disabled"}></div>
        <div><label class="f">GSTIN</label><input class="input" data-v="gstin" value="${h(v.gstin || "")}" maxlength="15"${mine ? "" : " disabled"}></div><div><label class="f">Address</label><input class="input" data-v="address" value="${h(v.address || "")}" maxlength="400"${mine ? "" : " disabled"}></div></div>
        <p class="mu" style="font-size:12px;margin:6px 0 0">${L("Vendor ki details ek baar bharo — agle PO mein apne aap aayengi.", "Fill the vendor's details once — the next PO picks them up by itself.")}</p></div>
      <div><b>PO</b>
        <div class="obf-2"><div><label class="f">PO date</label><input class="input" value="${h(dOnly(p.po_date))}" disabled></div><div><label class="f">${L("Maal kab tak chahiye", "Required by")}</label><input class="input" type="date" data-p="expected_at" value="${h(p.expected_at || "")}"${open ? "" : " disabled"}></div></div>
        <label class="f">${L("Kahan deliver karna hai", "Deliver to")}</label><textarea class="input" data-p="deliver_to" rows="2" maxlength="500"${dis}>${h(p.deliver_to || "")}</textarea>
        <label class="f">Payment terms</label><input class="input" data-p="terms" value="${h(p.terms || "")}" maxlength="1000"${dis}>
        <label class="f">Note</label><input class="input" data-p="notes" value="${h(p.notes || "")}" maxlength="1000"${ext ? ` placeholder="${h(L("Kiske liye / kis kaam ke liye (PO par bhi chhapega)", "Who / what it is for (printed on the PO too)"))}"` : ""}${mine ? "" : " disabled"}></div></div>
    <div class="sec tbl-wrap"><table class="tbl" id="poIt"><thead><tr><th>#</th><th>Description</th><th style="width:90px">HSN</th><th class="num" style="width:80px">Qty</th><th class="num" style="width:120px">Rate ₹</th><th class="num" style="width:80px">GST %</th><th class="num">Amount</th>${ext ? `<th style="width:40px"></th>` : ""}</tr></thead><tbody></tbody></table>
      ${ext ? `<button type="button" class="btn sm" id="poAdd" style="margin-top:8px">${ic("plus")} ${L("Item jodo", "Add item")}</button>` : ""}
      <dl class="kv" id="poTot" style="max-width:360px;margin-left:auto"></dl></div>`,
    foot: `${isAdmin() && p.id ? `<button class="btn danger" id="poDel" title="${h(L("Admin: ye PO hamesha ke liye hatao", "Admin: delete this PO for good"))}">${ic("trash")}</button>` : ""}${p.id ? `<button class="btn" id="poPr">${ic("print")} PDF</button>` : ""}${open && p.id ? `<button class="btn" id="poMail">📧 ${L("Vendor ko email", "Email the vendor")}</button><button class="btn tint-wa" id="poWa" title="${h(L("PO ka PDF + message WhatsApp pe", "The PO PDF + a message on WhatsApp"))}">${ic("wa")} WhatsApp</button><button class="btn" id="poGot">✅ ${L("Maal aa gaya", "Goods received")}</button><button class="btn danger ghost" id="poCx">${L("Cancel PO", "Cancel PO")}</button>` : ""}
      <span style="flex:1"></span><button class="btn" data-close>${L("Band karo", "Close")}</button>${mine ? `<button class="btn primary" id="poSave">Save</button>` : ""}`,
  });
  const draw = () => {
    $("#poIt tbody", m).innerHTML = p.items.map((it, i) => `<tr style="cursor:default"><td>${i + 1}</td>
      <td><input class="input" data-i="${i}" data-k="desc" value="${h(it.desc || "")}" maxlength="400"${dis}>${draft || it.details ? `<textarea class="input" data-i="${i}" data-k="details" rows="2" maxlength="1000" style="margin-top:4px;font-size:12.5px"${dis}>${h(it.details || "")}</textarea>` : ""}</td>
      <td><input class="input" data-i="${i}" data-k="hsn" value="${h(it.hsn || "")}" maxlength="12"${dis}></td>
      <td><input class="input num" type="number" min="0" data-i="${i}" data-k="qty" value="${h(it.qty)}"${dis}></td><td><input class="input num" type="number" min="0" data-i="${i}" data-k="rate" value="${h(it.rate ?? "")}"${dis}></td>
      <td><input class="input num" type="number" min="0" data-i="${i}" data-k="tax" value="${h(it.tax)}"${dis}></td><td class="num pamt">${inr(r2((+it.qty || 0) * (+it.rate || 0)))}</td>${ext ? `<td>${p.items.length > 1 ? `<button type="button" class="btn sm ghost" data-delline="${i}" title="${h(L("Ye item hatao", "Remove this item"))}" aria-label="${h(L("Ye item hatao", "Remove this item"))}">✕</button>` : ""}</td>` : ""}</tr>`).join("");
    tot();
  };
  const tot = () => { const c = calc(p.items); $("#poTot", m).innerHTML = `<dt>Subtotal</dt><dd>${inr(c.sub)}</dd><dt>GST</dt><dd>${inr(c.tax)}</dd><dt><b>Total</b></dt><dd><b style="font-size:17px">${inr(c.grand)}</b></dd>`; };
  draw();
  m.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.v) v[t.dataset.v] = t.value;
    if (t.dataset.p) p[t.dataset.p] = t.value;
    if (t.dataset.k) { const it = p.items[+t.dataset.i]; it[t.dataset.k] = ["qty", "rate", "tax"].includes(t.dataset.k) ? +t.value || 0 : t.value; if (["qty", "rate"].includes(t.dataset.k)) t.closest("tr").querySelector(".pamt").textContent = inr(r2((+it.qty || 0) * (+it.rate || 0))); tot(); }
  });
  // ---- external PO: add / remove lines, and the vendor picked from the list (its details come along) or typed new
  if (ext) {
    $("#poAdd", m).addEventListener("click", () => { p.items.push(newLine()); draw(); $(`[data-i="${p.items.length - 1}"][data-k="desc"]`, m)?.focus(); });
    $("#poIt", m).addEventListener("click", (e) => { const b = e.target.closest("[data-delline]"); if (b) { p.items.splice(+b.dataset.delline, 1); draw(); } });
    const vn = $("#poVn", m), F = ["contact", "email", "phone", "gstin", "address"], key = (x) => String(x || "").trim().toLowerCase(); let list = [];
    sb.from("vendors").select("id, name, area, contact, email, phone, gstin, address").eq("active", true).order("name").limit(3000)
      .then(({ data }) => { list = data || []; $("#poVl", m).innerHTML = list.map((x) => `<option value="${h(x.name)}">${h([x.area, x.phone].filter(Boolean).join(" · "))}</option>`).join(""); if (!v.id) pick(); }, () => {});
    const pick = () => {
      p.vendor_name = vn.value.trim();
      const hit = list.find((x) => key(x.name) === key(vn.value)); if ((hit?.id || null) === (v.id || null)) return;
      v = hit ? { ...hit } : {};                                   // another vendor → never the last one's email on this one's PO
      F.forEach((k) => { $(`[data-v="${k}"]`, m).value = v[k] || ""; });
    };
    vn.addEventListener("input", pick);
  }
  const saveExt = async () => {
    p.vendor_name = $("#poVn", m).value.trim();
    const used = (it) => [it.desc, it.details, it.hsn].some((x) => String(x || "").trim()) || +it.rate > 0;
    const keep = p.items.filter(used); if (keep.length && keep.length < p.items.length) { p.items = keep; draw(); }
    const at = (sel, msg) => { $(sel, m)?.focus(); throw new Error(msg); };
    if (!/[a-z]/i.test(p.vendor_name)) at("#poVn", L("Vendor ka naam likho", "Write the vendor's name"));
    p.items.forEach((it, i) => {
      if (!String(it.desc || "").trim()) at(`[data-i="${i}"][data-k="desc"]`, L("Item ka naam likho", "Write the item's name"));
      if (!(+it.qty > 0)) at(`[data-i="${i}"][data-k="qty"]`, L("Qty bharo", "Fill in the quantity"));
      if (it.rate == null) at(`[data-i="${i}"][data-k="rate"]`, L("Rate bharo", "Fill in the rate"));
    });
    const { data: r, error: e } = await sb.rpc("vpo_ext_save", { p_id: p.id, p: { vendor_name: p.vendor_name, vendor: { contact: v.contact, email: v.email, phone: v.phone, gstin: v.gstin, address: v.address },
      items: p.items, deliver_to: p.deliver_to || null, terms: p.terms || null, notes: p.notes || null, expected_at: p.expected_at || null } }); if (e) throw e;
    const fresh = !p.id; p.id = r.id; p.po_no = r.po_no; p.vendor_id = r.vendor_id; return fresh;
  };
  const save = async () => {
    if (ext) return saveExt();
    if (p.vendor_id) { const { error: e } = await sb.from("vendors").update({ contact: v.contact || null, email: (v.email || "").trim() || null, phone: v.phone || null, gstin: v.gstin || null, address: v.address || null, updated_at: new Date().toISOString() }).eq("id", p.vendor_id); if (e) throw e; }
    const c = calc(p.items);
    const row = { expected_at: p.expected_at || null, notes: p.notes || null, ...(draft ? { items: p.items, subtotal: c.sub, tax_total: c.tax, grand_total: c.grand, deliver_to: p.deliver_to || null, terms: p.terms || null } : {}) };
    const { error: e2 } = await sb.from("purchase_orders").update(row).eq("id", p.id); if (e2) throw e2;
  };
  const again = () => { done?.(); openPo(p.id, done); };
  $("#poSave", m)?.addEventListener("click", (e) => busy(e.target, async () => { const fresh = await save(); toast(fresh === true ? L(`✔ ${p.po_no} ban gaya — ab vendor ko bhejo`, `✔ ${p.po_no} made — now send it to the vendor`) : L("✔ Save ho gaya", "✔ Saved")); again(); }));
  $("#poMail", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test((v.email || "").trim())) { $('[data-v="email"]', m).focus(); return toast(L("Pehle vendor ka email daalo", "Add the vendor's email first"), true); }
    if (!(await confirmBox(L(`PO ${p.po_no || ""} vendor ko mail karna hai (${v.email.trim()})?`, `Mail PO ${p.po_no || ""} to the vendor (${v.email.trim()})?`), L("Haan, bhejo", "Yes, send"), { icon: "📧" }))) return;
    await save();
    const { data: r, error: e2 } = await sb.rpc("vpo_send", { p_id: p.id }); if (e2) throw e2;
    if (r === "sent") { toast(L("📧 PO vendor ko chala gaya (aapke Gmail se)", "📧 PO sent to the vendor (from your Gmail)")); return again(); }
    if (r === "no_gmail") {
      toast(L("Aapka Gmail CRM se connect nahi — PDF bana ke mail se bhejo", "Your Gmail isn't connected to the CRM — send it as a PDF by mail"), true);
      printPo(p, v);
      location.href = `mailto:${encodeURIComponent(v.email.trim())}?subject=${encodeURIComponent("Purchase Order " + p.po_no)}&body=${encodeURIComponent(L("PO attach hai. Kripya order confirm karein aur delivery date batayein.", "Please find the PO attached. Kindly confirm the order and the delivery date."))}`;
      await sb.rpc("vpo_mark", { p_id: p.id, p_status: "sent" }); return again();
    }
    toast(r, true);
  }));
  // WhatsApp: on a phone the PDF itself is shared (pick WhatsApp → the vendor); on a computer the PDF downloads and
  // WhatsApp opens on the vendor's number with the message — drag the PDF into the chat
  $("#poWa", m)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    await save();
    const ph = String(v.phone || "").split(/[,/;]/)[0].trim(), c = calc(p.items), name = `PO ${p.po_no || p.id}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
    const text = waText(p, v, c);
    const { htmlToPdf, saveBlob } = await import("./qpdf.js");
    const { blob } = await htmlToPdf((root) => { root.innerHTML = poHtml(p, v); }, { title: "Purchase Order " + (p.po_no || "") });
    const file = new File([blob], name, { type: "application/pdf" });
    let sent = false;
    if (navigator.canShare?.({ files: [file] }) && matchMedia("(pointer: coarse)").matches) {
      try { await navigator.share({ files: [file], text }); sent = true; }
      catch (er) { if (er?.name !== "AbortError") throw er; return; }
    } else {
      saveBlob(blob, name);
      const url = waHref(ph, text) || "https://wa.me/?text=" + encodeURIComponent(text);
      if (!openTab(url)) location.href = url;
      toast(L("📄 PDF download ho gaya — WhatsApp chat mein attach kar do", "📄 The PDF downloaded — attach it in the WhatsApp chat"));
      sent = true;
    }
    if (sent && p.status === "draft") { const { error: e2 } = await sb.rpc("vpo_mark", { p_id: p.id, p_status: "sent" }); if (e2) throw e2; again(); }
  }));
  $("#poGot", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    if (!(await confirmBox(L("Vendor se maal aa gaya? PO received mark hoga.", "Goods received from the vendor? The PO is marked received."), L("Haan, aa gaya", "Yes, received"), { icon: "📦" }))) return;
    const { error: e2 } = await sb.rpc("vpo_mark", { p_id: p.id, p_status: "received" }); if (e2) throw e2;
    toast(L("✅ Maal aa gaya — order ke saare PO aa gaye toh order apne aap delivered ho jayega", "✅ Received — when all POs of the order are in, the order is marked delivered")); again();
  }));
  $("#poCx", m)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    if (!(await confirmBox(L(`PO ${p.po_no || ""} cancel karna hai?`, `Cancel PO ${p.po_no || ""}?`), L("Haan, cancel", "Yes, cancel"), { danger: true, cancel: L("Nahi", "No") }))) return;
    const { error: e2 } = await sb.rpc("vpo_mark", { p_id: p.id, p_status: "cancelled" }); if (e2) throw e2; toast(L("PO cancel ho gaya", "PO cancelled")); again();
  }));
  $("#poPr", m)?.addEventListener("click", () => printPo(p, v));
  $("#poDel", m)?.addEventListener("click", async () => {
    if (!(await confirmBox(L(`PO ${p.po_no} permanently delete karna hai? Ye wapas nahi aayega.`, `Delete PO ${p.po_no} permanently? This cannot be undone.`), L("Haan, delete karo", "Yes, delete")))) return;
    const { data, error } = await sb.from("purchase_orders").delete().eq("id", p.id).select("id");
    if (error) return fail(error);
    if (!data?.length) return toast(L("Delete nahi hua — sirf Admin delete kar sakta hai", "Not deleted — only an Admin can delete it"), true);
    closeModal(); toast(L(`🗑 PO ${p.po_no} delete ho gaya`, `🗑 PO ${p.po_no} deleted`)); done?.();
  });
  return m;
}

// ---------------------------------------------------------------- print / PDF
export function printPo(p, v = {}) {
  let pr = document.getElementById("printRoot");
  if (!pr) { pr = document.createElement("div"); pr.id = "printRoot"; pr.className = "print-root"; document.body.append(pr); }
  pr.innerHTML = poHtml(p, v);
  window.print();
}
// the WhatsApp message that goes with the PO PDF (to the vendor: English, like the PO)
function waText(p, v, c) {
  const co = S.settings.company || {};
  const lines = p.items.filter((it) => String(it.desc || "").trim()).slice(0, 25).map((it, i) => `${i + 1}. ${String(it.desc).trim()} × ${+it.qty || 0} @ ${inr(it.rate)}`);
  return [`Dear ${v.contact || p.vendor_name || "Sir/Madam"},`, "", `*Purchase Order ${p.po_no || ""}* from ${co.name || "us"} (${dOnly(p.po_date)})`, "",
    ...lines, p.items.length > 25 ? `… +${p.items.length - 25} more (see the PDF)` : "", "",
    `*Total: ${inr(c.grand)}* (incl. GST ${inr(c.tax)})`,
    p.expected_at ? `Required by: ${dOnly(p.expected_at)}` : "", p.deliver_to ? `Deliver to: ${p.deliver_to}` : "", p.terms ? `Payment terms: ${p.terms}` : "", "",
    "Please confirm the order and the delivery date, and mention our PO number on your invoice and delivery challan.", "", S.me?.full_name ? `${S.me.full_name}\n${co.name || ""}` : co.name || ""]
    .filter((x, i, a) => x !== "" || (a[i - 1] !== "" && i > 0)).join("\n").trim();
}
function poHtml(p, v = {}) {
  const co = S.settings.company || {}, c = calc(p.items);
  return `<div class="qdoc">
    <div class="hd"><div><h2>${h(co.name || "")}</h2><div>${h(co.address || "")}</div><div>GSTIN: ${h(co.gstin || "")}${co.pan ? " · PAN: " + h(co.pan) : ""}</div></div>
      <div style="text-align:right"><h2>PURCHASE ORDER</h2><div>No: <b>${h(p.po_no)}</b></div><div>Date: ${h(dOnly(p.po_date))}</div>${p.expected_at ? `<div>Required by: ${h(dOnly(p.expected_at))}</div>` : ""}</div></div>
    <table class="qterms"><tbody><tr><th>Vendor</th><td><b>${h(p.vendor_name)}</b>${v.address ? "<br>" + h(v.address) : ""}${v.gstin ? "<br>GSTIN: " + h(v.gstin) : ""}${v.contact || v.phone || v.email ? "<br>" + h([v.contact, v.phone, v.email].filter(Boolean).join(" · ")) : ""}</td>
      <th>Deliver to</th><td>${h(p.deliver_to || "")}</td></tr></tbody></table>
    <table><thead><tr><th>#</th><th>Description</th><th>HSN/SAC</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">GST</th><th class="r">Amount</th></tr></thead><tbody>
    ${p.items.map((it, i) => `<tr><td>${i + 1}</td><td>${h(it.desc)}${it.details ? `<div class="qdt">${h(it.details)}</div>` : ""}</td><td>${h(it.hsn || "")}</td><td class="r">${h(it.qty)}</td><td class="r">${inr(it.rate)}</td><td class="r">${h(it.tax)}%</td><td class="r">${inr(r2((+it.qty || 0) * (+it.rate || 0)))}</td></tr>`).join("")}
    <tr><td colspan="6" class="r">Subtotal</td><td class="r">${inr(c.sub)}</td></tr><tr><td colspan="6" class="r">GST</td><td class="r">${inr(c.tax)}</td></tr>
    <tr><th colspan="6" class="r">Total</th><th class="r">${inr(c.grand)}</th></tr></tbody></table>
    <p><b>Payment terms:</b> ${h(p.terms || "As agreed")}${p.notes ? `<br><b>Note:</b> ${h(p.notes)}` : ""}</p>
    <p>Please confirm this order and the delivery date. Mention our PO number on your invoice and delivery challan.</p>
    <p>For <b>${h(co.name || "")}</b><br><br><br>Authorised Signatory</p></div>`;
}
