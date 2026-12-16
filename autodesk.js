// =====================================================================
//  autodesk.js · Automation page → "Autodesk" section
//   Today: the Autodesk subscriptions already in the CRM's Renewals (live numbers, what ends next)
//          + the partner CSN / connection checklist.
//   Later (once Autodesk sends the API keys): nightly sync — Subscriptions → Renewals,
//          Opportunities → RFQs, Usage → churn / upsell flags, CSN → customer match.
//   The keys are never typed here or in chat: they go into Supabase secrets.
// =====================================================================
import { sb, h, inr, num, toast, busy, isAdmin, dOnly, userName } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
// Autodesk products that are not always in the price list under the brand
const EXTRA = ["autodesk", "forma", "bim collaborate", "vred", "alias", "flame", "sketchbook", "moldflow", "advance steel",
  "plant 3d", "map 3d", "recap", "infraworks", "vault", "aec collection", "revit lt", "autocad lt", "3ds max", "civil 3d", "navisworks"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const daysTo = (d) => Math.round((new Date(d + "T00:00:00") - new Date(today() + "T00:00:00")) / 864e5);

export const autodeskCardHtml = () => `<div class="card sec adsk" id="adskCard"><div class="card-h"><h3><span class="adsk-logo" aria-hidden="true">A</span> ${L("Autodesk — subscriptions & renewals", "Autodesk — subscriptions & renewals")}</h3><span class="sp"></span>
  <span class="badge warn" id="adskState">⏳ ${L("Autodesk ki keys ka wait", "Waiting for Autodesk keys")}</span></div>
  <div class="card-b"><div class="adsk-load mu">${L("Autodesk data dekh rahe hain…", "Looking at the Autodesk data…")}</div></div></div>`;

export async function wireAutodesk(el, { openLead } = {}) {
  const card = $("#adskCard", el); if (!card) return;
  const [{ data: prods }, { data: rens }, { data: st }] = await Promise.all([
    sb.from("products").select("name").ilike("brand", "autodesk").eq("active", true).limit(500),
    sb.from("renewals").select("id, lead_id, product, qty, end_date, amount, status, owner_id, leads(company)").in("status", ["active", "unconfirmed"]).order("end_date").limit(2000),
    sb.from("settings").select("value").eq("key", "autodesk").maybeSingle(),
  ]);
  if (!card.isConnected) return;
  const words = [...new Set([...(prods || []).map((p) => p.name.toLowerCase().trim()), ...EXTRA])].filter((w) => w.length > 2);
  const isAdsk = (p) => { const t = " " + String(p || "").toLowerCase() + " "; return words.some((w) => t.includes(w)); };
  const ad = (rens || []).filter((r) => isAdsk(r.product));
  const in30 = ad.filter((r) => daysTo(r.end_date) <= 30), in90 = ad.filter((r) => daysTo(r.end_date) <= 90);
  const val90 = in90.reduce((s, r) => s + (+r.amount || 0), 0);
  const custs = new Set(ad.map((r) => r.lead_id)).size;
  const cfg = st?.value || {};
  const csns = cfg.csns?.length ? cfg.csns : cfg.csn ? [cfg.csn] : [];
  const next = ad.slice(0, 6);
  const dueBadge = (d) => { const n = daysTo(d); return `<span class="badge ${n < 0 ? "bad" : n <= 15 ? "bad" : n <= 45 ? "warn" : ""}">${n < 0 ? L(`${-n} din pehle`, `${-n} days ago`) : n === 0 ? L("aaj", "today") : L(`${n} din`, `${n} days`)}</span>`; };

  const STEPS = [
    ["📅", L("Subscriptions → Renewals", "Subscriptions → Renewals"), L("Har raat Autodesk se exact expiry date, seats aur contract no. — Excel ki zaroorat khatam", "Every night the exact expiry date, seats and contract no. from Autodesk — no more Excel")],
    ["🎯", L("Opportunities → RFQs", "Opportunities → RFQs"), L("Autodesk jo renewal / upgrade opportunity banata hai, wo seedha RFQ ban ke team ke paas", "Renewal / upgrade opportunities Autodesk creates land as RFQs for the team")],
    ["📉", L("Usage → churn / upsell", "Usage → churn / upsell"), L("Kam use = customer chhod sakta hai (⚠️ flag) · zyada use = aur seats bechne ka mauka (🚀 flag)", "Low use = may not renew (⚠️ flag) · heavy use = sell more seats (🚀 flag)")],
    ["🏢", L("CSN → customer match", "CSN → customer match"), L("Autodesk ka customer number CRM ke lead se jud jayega — admin contacts bhi", "Autodesk's customer number gets tied to the CRM lead — with its admin contacts")],
  ];
  const ck = (done, t) => `<li class="${done ? "ok" : ""}"><span>${done ? "✔" : "○"}</span>${t}</li>`;

  $(".card-b", card).innerHTML = `
    <div class="adsk-kpis">
      <div><b>${num(ad.length)}</b><span>${L("Autodesk subscriptions CRM mein", "Autodesk subscriptions in the CRM")}</span></div>
      <div><b>${num(custs)}</b><span>${L("customers", "customers")}</span></div>
      <div class="${in30.length ? "hot" : ""}"><b>${num(in30.length)}</b><span>${L("30 din mein khatam", "end within 30 days")}</span></div>
      <div><b>${val90 ? inr(val90) : num(in90.length)}</b><span>${val90 ? L(`90 din ka renewal value (${in90.length})`, `renewal value, next 90 days (${in90.length})`) : L("90 din mein khatam", "end within 90 days")}</span></div>
    </div>
    ${next.length ? `<div class="adsk-next"><div class="adsk-h">${L("Sabse pehle khatam hone wale", "Ending first")}</div>
      ${next.map((r) => `<button type="button" class="adsk-row" data-alead="${r.lead_id}"><span class="adsk-co"><b>${h(r.leads?.company || "#" + r.lead_id)}</b><small>${h(r.product)}${r.qty > 1 ? ` × ${h(+r.qty)}` : ""} · ${h(userName(r.owner_id))}</small></span>
        <span class="adsk-d">${h(dOnly(r.end_date))} ${dueBadge(r.end_date)}</span></button>`).join("")}</div>`
      : `<p class="mu">${L("Abhi CRM mein koi active Autodesk subscription nahi mili.", "No active Autodesk subscription in the CRM yet.")}</p>`}

    <div class="adsk-h" style="margin-top:16px">${L("Autodesk se judte hi — apne aap", "Once connected to Autodesk — automatically")}</div>
    <div class="adsk-steps">${STEPS.map(([i, t, d]) => `<div class="adsk-step"><span class="adsk-i">${i}</span><div><b>${h(t)}</b><small>${h(d)}</small></div>
      <label class="switch-row adsk-sw" title="${h(L("Autodesk keys aane ke baad on hoga", "Turns on once the Autodesk keys are in"))}"><input type="checkbox" disabled><span class="sw" aria-hidden="true"></span></label></div>`).join("")}</div>

    <div class="adsk-conn">
      <div><div class="adsk-h">${L("Connection", "Connection")}</div>
        <ul class="adsk-ck">
          ${ck(!!cfg.mail_sent, L("Autodesk ko API access ka mail bheja", "Mail to Autodesk asking for API access"))}
          ${ck(!!cfg.csn, L(`Genesis ka Autodesk partner CSN daala${csns.length > 1 ? ` (${csns.length})` : ""}`, `Genesis's Autodesk partner CSN entered${csns.length > 1 ? ` (${csns.length})` : ""}`))}
          ${ck(false, L("Autodesk se Client ID + Secret mile (STG + Live)", "Client ID + Secret received from Autodesk (STG + Live)"))}
          ${ck(false, L("Test connection — pehla sync", "Test connection — first sync"))}
        </ul></div>
      <div class="adsk-form">
        <label class="f" for="adskCsn">${L("Partner CSN — ek se zyada ho to comma lagao", "Partner CSN — separate several with commas")}</label>
        <input class="input mono" id="adskCsn" inputmode="numeric" maxlength="120" placeholder="e.g. 5100XXXXXX, 5070XXXXXX" value="${h(csns.join(", "))}" ${isAdmin() ? "" : "disabled"}>
        <label class="check" style="margin-top:8px"><input type="checkbox" id="adskMail" ${cfg.mail_sent ? "checked" : ""} ${isAdmin() ? "" : "disabled"}> ${L("Autodesk ko mail bhej diya", "Mail sent to Autodesk")}</label>
        <div class="row" style="gap:8px;margin-top:10px">${isAdmin() ? `<button class="btn sm primary" id="adskSave">${L("Save", "Save")}</button>` : ""}
          <button class="btn sm" disabled title="${h(L("Keys aane ke baad", "After the keys arrive"))}">🔌 ${L("Test connection", "Test connection")}</button></div>
        <p class="mu" style="font-size:12px;margin:8px 0 0">🔐 ${L("Client ID / Secret yahan ya chat mein kabhi mat likhna — wo seedha Supabase ke secret vault mein jayenge.", "Never type the Client ID / Secret here or in chat — they go straight into Supabase's secret vault.")}</p>
      </div>
    </div>
    <p class="mu adsk-tip">💡 ${L("Tab tak: Autodesk partner portal se subscription list (Excel) nikaal ke <b>Renewals → ⬆️ Update from Excel</b> mein daal sakte ho — ek sample file bhejo, CRM uska format seekh lega.", "Meanwhile: export the subscription list (Excel) from the Autodesk partner portal and drop it in <b>Renewals → ⬆️ Update from Excel</b> — send one sample file and the CRM will learn its format.")}</p>`;

  $$("[data-alead]", card).forEach((b) => b.onclick = () => openLead?.(+b.dataset.alead));
  const save = $("#adskSave", card);
  if (save) save.onclick = (e) => busy(e.target, async () => {
    const list = [...new Set($("#adskCsn", card).value.split(/[\s,;]+/).filter(Boolean))];
    if (list.some((c) => !/^\d{6,20}$/.test(c))) return toast(L("CSN sirf number hota hai (6–20 digit)", "A CSN is digits only (6–20)"), true);
    const value = { ...cfg, csn: list[0] || null, csns: list, mail_sent: $("#adskMail", card).checked };
    const { error } = await sb.from("settings").upsert({ key: "autodesk", value, updated_at: new Date().toISOString() });
    if (error) throw error;
    toast(L("✔ Autodesk settings save", "✔ Autodesk settings saved")); wireAutodesk(el, { openLead });
  });
}
