// =====================================================================
//  ovt.js · Automation page → "Overture Maps" card
//   Free open business data (Meta / Microsoft / Foursquare places, published by the Overture Maps
//   Foundation). Businesses of the CRM's industries are queued (migration 119) and fed every 20 min
//   into the same website check as OpenStreetMap — about settings.overture.per_day new leads a day.
// =====================================================================
import { sb, h, num, toast, busy, fail, isAdmin, isMgr } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s);
const CAT_IC = { "Design software": "🎨", "IT Hardware": "💻", "Networking & CCTV": "📡", "Security": "🛡️" };

export const ovtCardHtml = () => `<div class="card sec" id="ovtCard"><div class="card-h"><h3>🌍 ${L("Overture Maps — naye leads (free)", "Overture Maps — new leads (free)")}</h3><span class="sp"></span><span id="ovtState"></span></div>
  <div class="card-b"><div class="mu">${L("Dekh rahe hain…", "Loading…")}</div></div></div>`;

export async function wireOvt(el) {
  const card = $("#ovtCard", el); if (!card) return;
  const body = $(".card-b", card), state = $("#ovtState", card);
  if (!isMgr()) { body.innerHTML = `<p class="mu">${L("Sirf Manager / Admin ke liye.", "Managers / Admins only.")}</p>`; return; }
  const { data: s, error } = await sb.rpc("overture_status");
  if (!card.isConnected) return;
  if (error || !s) { body.innerHTML = `<p class="mu">${L("Abhi load nahi hua", "Couldn't load")}</p>`; return; }
  const cfg = s.cfg || {}, on = cfg.enabled !== false, per = +cfg.per_day || 200;
  state.innerHTML = on ? `<span class="badge good">● ${L("Chalu", "On")}</span>` : `<span class="badge">${L("Band", "Off")}</span>`;
  const pct = Math.min(100, Math.round((s.today / Math.max(1, per)) * 100));
  body.innerHTML = `
    <div class="adsk-kpis">
      <div><b>${num(s.today)}<small class="mu" style="font-size:14px"> / ${num(per)}</small></b><span>${L("aaj naye leads", "new leads today")}</span><i class="ovt-bar"><i style="width:${pct}%"></i></i></div>
      <div><b>${num(s.queued_web)}</b><span>${L("line mein (website wale)", "waiting (with a website)")}</span></div>
      <div><b>${num(s.checking)}</b><span>${L("website check ho rahi hai", "website being checked")}</span></div>
      <div><b>${num(s.total)}</b><span>${L("ab tak CRM mein aaye", "added to the CRM so far")}</span></div>
    </div>
    <div class="ovt-cats">${Object.entries(s.by_cat || {}).sort((a, b) => b[1] - a[1]).map(([c, n]) => `<span class="badge">${CAT_IC[c] || "•"} ${h(c)} · ${num(n)}</span>`).join("")}</div>
    <p class="mu" style="font-size:12.5px;margin:10px 0 0">${L(`Har 20 min (9–7 baje, Mon–Sat) agla batch website check mein jaata hai — sirf wahi lead banta hai jiski website khule, naam aur email match ho. Categories mix hoke aati hain, aur roz ~${num(per)} tak. Jo pehle se CRM mein hai wo skip.`,
      `Every 20 min (9–7, Mon–Sat) the next batch goes through the website check — only businesses whose website opens and whose name + email match become leads. Categories come mixed, up to ~${num(per)} a day. Anything already in the CRM is skipped.`)}</p>
    ${isAdmin() ? `<div class="row" style="gap:10px;margin-top:12px;flex-wrap:wrap;align-items:center">
      <label class="switch-row"><input type="checkbox" id="ovtOn" ${on ? "checked" : ""}><span class="sw" aria-hidden="true"></span> ${L("Chalu", "On")}</label>
      <label class="mu" for="ovtPer" style="font-size:13px">${L("Roz kitne leads", "Leads per day")}</label>
      <input class="input" id="ovtPer" type="number" min="0" max="1000" step="10" value="${per}" style="width:96px">
      <button class="btn sm primary" id="ovtSave">Save</button></div>` : ""}
    <p class="mu" style="font-size:11.5px;margin:10px 0 0">📍 ${h((cfg.areas || []).join(", ") || "Mumbai · Thane · Navi Mumbai")} · ${L("data release", "data release")} ${h(s.release || "—")} · ${L("skip (pehle se CRM mein)", "skipped (already in CRM)")}: ${num(s.skipped)} · ${L("check mein fail", "failed the check")}: ${num(s.rejected)}<br>
      Data © <a href="https://overturemaps.org" target="_blank" rel="noopener noreferrer">Overture Maps Foundation</a> contributors (CDLA-Permissive-2.0 / Apache-2.0)</p>`;
  $("#ovtSave", body)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const n = Math.max(0, Math.min(1000, Math.round(+$("#ovtPer", body).value || 0)));
    const value = { ...cfg, enabled: $("#ovtOn", body).checked, per_day: n };
    const { error: e2 } = await sb.from("settings").upsert({ key: "overture", value, updated_at: new Date().toISOString() });
    if (e2) return fail(e2);
    toast(L(`✔ Save — roz ~${n} leads`, `✔ Saved — ~${n} leads a day`)); wireOvt(el);
  }));
}
