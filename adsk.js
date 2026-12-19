// =====================================================================
//  🅰 Autodesk customer health  (#/autodesk · migrations 142, 177)
//   One score out of 100 for every Autodesk customer, from what the CRM already knows:
//     Usage 30 · Business / year 25 · Renewals on time 20 · Payment speed 15 · Growth vs last year 10
//   Business = won quotations (Autodesk lines only, ERP history included) + Autodesk renewals.
//   Subscriptions = the Autodesk sync (adsk_subs, matched to the customer by e-mail domain / name — 177);
//              without one, the CRM's renewals list, else the last won quotation ("~").
//   Usage    = Autodesk usage (comes with the Live keys) or the seat-usage file imported here. Without it the
//              other four parts are scaled up to 100 — the card always says which parts were used.
//   Strong ≥ 70 · Okay 45–69 · At risk < 45 · Win back = no Autodesk purchase / renewal for over a year.
//   Each customer: business, subscriptions + next renewal, usage, opportunities (₹) or why at risk,
//   and the next step: make quotation (items from the last purchase), open customer, call.
//   A salesperson sees their own customers (database rules, adsk_health() runs as the user).
// =====================================================================
import { sb, S, h, inr, inrShort, num, fail, modal, closeModal, busy, isMgr, userName, telHref, ago, ic, toast, toastAction } from "./core.js";
import { L } from "./i18n.js";
import { renGroup } from "./biz.js";
import { dataGet, dataSave } from "./safety.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const DAY = 864e5;
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const TODAY = () => iso(new Date());
const days = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / DAY);
const plus = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmt = (d) => d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const clamp = (x) => Math.max(0, Math.min(1, x));
const W = { usage: 30, business: 25, renew: 20, pay: 15, growth: 10 };
const PART = () => ({ usage: L("Usage", "Usage"), business: L("Business / saal", "Business / year"), renew: L("Renewal time pe", "Renewals on time"), pay: L("Payment speed", "Payment speed"), growth: L("Growth (pichhle saal se)", "Growth vs last year") });
const BAND = () => ({ strong: ["🚀", L("Strong", "Strong"), "good"], okay: ["👀", L("Theek — nazar rakho", "Okay — keep an eye"), "warn"], risk: ["⚠️", L("Khatre mein", "At risk"), "bad"], lapsed: ["💤", L("Wapas lao", "Win back"), ""] });
const MULTI = /\b(2|3|two|three)[- ]?y(ea)?rs?\b/i;
const LT = /\blt\b/i;

let DATA = null, LOADED = 0, ENV = "stg";
const F = { band: "", q: "", owner: "", open: { a: null, b: null } };
const p90Key = "gn.adsk.p90";

// ---------------------------------------------------------------- the numbers for one customer
function analyse(c, p90) {
  const T = TODAY();
  // purchases: the same quotation twice (revisions / ERP copies) counts once; buys within 45 days are one purchase
  const seen = new Set(), buys = (c.buys || []).filter((b) => { const k = b.d + "|" + b.v; if (seen.has(k)) return false; seen.add(k); return +b.v > 0; }).sort((a, b) => a.d.localeCompare(b.d));
  const groups = [];
  for (const b of buys) { const g = groups[groups.length - 1]; if (g && days(g.d, b.d) <= 45) { g.v += +b.v; g.last = b; } else groups.push({ d: b.d, v: +b.v, first: b, last: b }); }
  const lastG = groups[groups.length - 1], lastBuy = buys[buys.length - 1];
  const yr = buys.filter((b) => b.d > plus(T, -365)).reduce((s, b) => s + +b.v, 0);
  const prev = buys.filter((b) => b.d <= plus(T, -365) && b.d > plus(T, -730)).reduce((s, b) => s + +b.v, 0);
  const totalAdsk = buys.reduce((s, b) => s + +b.v, 0);

  // subscriptions: the renewals list; without one, what the last purchase had (marked "~")
  const rens = (c.rens || []).filter((r) => r.status === "active" || r.status === "unconfirmed");
  const live = rens.filter((r) => r.end && r.end >= plus(T, -60));
  const renYear = live.reduce((s, r) => { const len = r.start && r.end ? Math.max(365, days(r.start, r.end)) : 365; return s + (+r.amount || 0) * 365 / len; }, 0);
  let subs = live.map((r) => ({ name: renGroup(r.product), qty: +r.qty || null, end: r.end, amount: +r.amount || 0, multi: r.start && r.end && days(r.start, r.end) > 400, ren: r.id }));
  let guessed = false;
  // the Autodesk sync is the truth when it knows this customer: one chip per product, seats added up, the first end date
  const A = (c.asubs || []).filter((s) => s.product);
  const aLive = A.filter((s) => /^active/i.test(s.status || "") && s.end && s.end >= plus(T, -60));
  const synced = A.length > 0;
  if (synced) {
    const by = new Map();
    for (const s of aLive) { const n = renGroup(s.product), x = by.get(n) || { name: n, qty: 0, end: s.end, amount: 0, multi: false, adsk: true }; x.qty += +s.qty || 0; if (s.end < x.end) x.end = s.end; x.multi = x.multi || (s.start && days(s.start, s.end) > 400) || MULTI.test(s.term || ""); by.set(n, x); }
    subs = [...by.values()].map((x) => ({ ...x, qty: x.qty || null }));
  }
  const lastItems = buys.slice().reverse().find((b) => b.items)?.items || [];
  if (!subs.length && lastBuy && days(lastBuy.d, T) < 365 * 3 + 60) {
    const by = new Map();
    for (const it of lastItems) { const n = renGroup(it.desc), multi = MULTI.test(it.desc), x = by.get(n) || { name: n, qty: 0, amount: 0, multi, end: plus(lastBuy.d, multi ? 3 * 365 : 365) }; x.qty += +it.qty || 0; x.amount += (+it.qty || 0) * (+it.price || 0); by.set(n, x); }
    subs = [...by.values()]; guessed = subs.length > 0;
  }
  const yearly = Math.max(yr, renYear) || (lastG && days(lastG.d, T) <= 400 ? lastG.v : 0);
  const ends = subs.map((s) => s.end).filter(Boolean).sort();
  const nextEnd = ends.find((e) => e >= plus(T, -60)) || null;
  const toEnd = nextEnd ? days(T, nextEnd) : null;

  // renewals on time: the gap between purchases (≤ 400 days = on time), plus the renewals list
  const allMulti = lastItems.length && lastItems.every((i) => MULTI.test(i.desc));
  let rTot = 0, rOk = 0, rLate = 0;
  for (let i = 1; i < groups.length; i++) { const g = days(groups[i - 1].d, groups[i].d); rTot++; if (g <= 400 || (g <= 1130 && MULTI.test(JSON.stringify(groups[i - 1].first.items || "")))) rOk++; else rLate++; }
  for (const r of c.rens || []) { if (r.status === "renewed") { rTot++; rOk++; } else if (r.status === "lost") { rTot++; rLate++; } }
  // Autodesk history: an ended subscription counts as renewed on time when the same product starts again within 30 days
  for (const s of A) {
    if (!s.end || s.end >= T || /^active/i.test(s.status || "")) continue;
    const n = renGroup(s.product), again = A.some((o) => o !== s && renGroup(o.product) === n && o.start && o.start > (s.start || "") && o.start <= plus(s.end, 30));
    rTot++; if (again) rOk++; else rLate++;
  }
  const liveRen = (c.rens || []).some((r) => (r.status === "active") && r.end >= plus(T, -30)) || A.some((s) => /^active/i.test(s.status || "") && s.end >= plus(T, -30));
  const sinceBuy = lastBuy ? days(lastBuy.d, T) : Infinity;
  const lastAEnd = A.map((s) => s.end).filter(Boolean).sort().pop();
  const lapsed = synced ? !liveRen && lastAEnd && days(lastAEnd, T) > 30
    : !liveRen && sinceBuy > (allMulti ? 1130 : 400) && !(nextEnd && toEnd >= -30);
  if (lapsed && groups.length && !synced) { rTot++; rLate++; }

  // usage (the imported file)
  const U = (c.usage || []).filter((u) => u.seats || u.used);
  const seats = U.reduce((s, u) => s + (+u.seats || 0), 0), used = U.reduce((s, u) => s + Math.min(+u.used || 0, +u.seats || +u.used || 0), 0);
  const uRatio = seats ? used / seats : null;
  const lastUse = U.map((u) => u.last).filter(Boolean).sort().pop() || null;
  const prodUse = U.filter((u) => u.used).map((u) => ({ name: renGroup(u.product), used: +u.used || 0 })).sort((a, b) => b.used - a.used);

  // payment
  const payDays = c.pay?.days != null ? +c.pay.days : null;
  const overdue = +(c.due?.amt || 0), worst = +(c.due?.worst || 0), tally = +(c.tally_outstanding || 0);

  // the five parts (null = no data → left out, the rest scaled to 100)
  const sc = {
    usage: uRatio == null ? null : clamp((uRatio - 0.3) / 0.6) * (lastUse && days(lastUse, T) > 45 ? 0.5 : 1),
    // only an Autodesk subscription, no purchase / renewal in the CRM yet → business unknown, not zero
    business: synced && !buys.length && !(c.rens || []).length ? null : clamp(Math.log1p(yearly) / Math.log1p(Math.max(p90, 50000))),
    renew: rTot ? rOk / rTot : null,
    pay: payDays != null ? Math.min(clamp((75 - payDays) / 60), worst > 30 ? 0.3 : 1) : overdue > 0 || tally > 0 ? (worst > 30 ? 0.2 : 0.5) : null,
    growth: prev > 0 ? clamp((yr / prev - 0.6) / 0.6) : yr > 0 ? 0.75 : lapsed || (totalAdsk > 0 && sinceBuy > 365) ? 0 : null,
  };
  let got = 0, wsum = 0; for (const k in W) if (sc[k] != null) { got += W[k] * sc[k]; wsum += W[k]; }
  const score = wsum ? Math.round(100 * got / wsum) : null;          // null = too little data for a score
  const quoted = c.lastq && nextEnd && c.lastq.d >= plus(nextEnd, -120);
  let band = lapsed ? "lapsed" : score == null ? "okay" : score >= 70 ? "strong" : score >= 45 ? "okay" : "risk";
  if (band === "strong" && toEnd != null && toEnd <= 30 && !quoted) band = "okay";   // renewal close and no quotation yet: not "strong"
  const perSeat = seats ? yearly / seats : subs.reduce((s, x) => s + (x.qty || 0), 0) ? yearly / subs.reduce((s, x) => s + (x.qty || 0), 0) : 0;

  // opportunities (₹ when we can estimate it)
  const opp = [];
  const names = subs.map((s) => s.name).join(" ");
  if (uRatio != null && uRatio >= 0.9 && seats) { const n = Math.max(1, Math.ceil(seats * 0.2)); opp.push({ i: "➕", t: L(`Seats lagbhag full — ${n} seats aur`, `Seats almost full — add ${n} seats`), s: L(`${used} / ${seats} roz use ho rahe`, `${used} of ${seats} in use`), v: perSeat * n }); }
  if (!lapsed && rOk >= 3 && rOk === rTot && !subs.some((s) => s.multi)) opp.push({ i: "📅", t: L("Renewal pe 3 saal ka term", "Move to a 3-year term at renewal"), s: L(`Aaj ka rate lock · ${rOk} renewals time pe`, `Locks today's price · ${rOk} renewals on time`), v: null });
  const lt = subs.filter((s) => LT.test(s.name));
  if (lt.length && (uRatio == null || uRatio >= 0.8) && (yearly >= 100000 || (prev > 0 && yr > prev))) opp.push({ i: "⬆️", t: L(`${lt[0].name} → full version`, `${lt[0].name} → full version`), s: L("Kaam badh raha hai — 3D / BIM chahiye hoga", "Growing work — will need 3D / BIM"), v: null });
  if (!/collection/i.test(names) && subs.filter((s) => /autocad|revit|civil|3ds|navis/i.test(s.name)).length >= 2) opp.push({ i: "🧩", t: L("AEC Collection pitch karo", "Pitch the AEC Collection"), s: L("Alag alag products le rahe — Collection sasta padega", "Buys several products — the Collection costs less"), v: null });
  if (prev > 0 && yr >= prev * 1.2) opp.push({ i: "📈", t: L(`Business ${Math.round((yr / prev - 1) * 100)}% badha`, `Business up ${Math.round((yr / prev - 1) * 100)}%`), s: L("Naye project / naye log? Abhi call karo", "New projects / new people? Call now"), v: null });
  if (!lapsed && toEnd != null && toEnd <= 90 && !quoted) opp.push({ i: "📝", t: L(`Renewal ${toEnd < 0 ? "nikal gaya" : toEnd + " din mein"} — quotation bhejo`, toEnd < 0 ? "Renewal date passed — send the quotation" : `Renewal in ${toEnd} days — send the quotation`), s: subs.map((s) => s.name + (s.qty ? " × " + s.qty : "")).join(", "), v: yearly });
  if (lapsed && !lastG && synced) opp.push({ i: "💤", t: L(`Wapas lao — Autodesk subscription ${fmt(lastAEnd)} ko khatam`, `Win back — Autodesk subscription ended ${fmt(lastAEnd)}`), s: [...new Set(A.map((s) => renGroup(s.product)))].slice(0, 3).join(", "), v: null });
  if (lapsed && lastG) opp.push({ i: "💤", t: L(`Wapas lao — aakhri kharid ${ago(lastBuy.d + "T00:00:00")}`, `Win back — last bought ${ago(lastBuy.d + "T00:00:00")}`), s: subs.length ? subs.map((s) => s.name).join(", ") : L("Autodesk", "Autodesk"), v: lastG.v });

  // why at risk
  const why = [];
  if (uRatio != null && seats - used >= 1 && uRatio < 0.6) why.push({ i: "💺", t: L(`${seats - used} / ${seats} seats use nahi ho rahe`, `${seats - used} of ${seats} seats not used`), s: L("Jo seat koi nahi kholta uska paisa de rahe hain", "Paying for seats nobody opens"), tag: L(`${seats - used} idle`, `${seats - used} idle`) });
  if (/collection/i.test(names) && prodUse.length && prodUse[0].used / Math.max(1, prodUse.reduce((s, p) => s + p.used, 0)) >= 0.9) why.push({ i: "🧩", t: L(`Collection liya, sirf ${prodUse[0].name} chalate hain`, `Bought the Collection, uses only ${prodUse[0].name}`), s: L("Sasta plan kahin aur dhundh sakte hain", "May shop for a cheaper plan elsewhere"), tag: "" });
  if (lastUse && days(lastUse, T) > 45) why.push({ i: "😴", t: L(`${days(lastUse, T)} din se use nahi`, `Not used for ${days(lastUse, T)} days`), s: L("Usage file ke hisaab se", "From the usage file"), tag: "" });
  if (!lapsed && toEnd != null && toEnd <= 45) why.push({ i: "⏳", t: toEnd < 0 ? L(`Renewal ${-toEnd} din pehle nikal gaya`, `Renewal passed ${-toEnd} days ago`) : L(`Renewal ${toEnd} din mein`, `Renewal in ${toEnd} days`), s: !quoted ? L("Quotation abhi nahi gayi", "No quotation sent yet") : c.lastq.views ? L(`Quotation ${c.lastq.views}× dekhi`, `Quotation opened ${c.lastq.views}×`) : L("Quotation khuli nahi", "Last quotation not opened"), tag: fmt(nextEnd) });
  if (payDays != null && payDays > 45) why.push({ i: "🐢", t: L(`Payment average ${payDays} din mein`, `Pays in ${payDays} days on average`), s: L("Pichhle 2 saal ki payments", "Payments of the last 2 years"), tag: "" });
  if (overdue > 0) why.push({ i: "🧾", t: L(`${inr(overdue)} overdue`, `${inr(overdue)} overdue`), s: L(`Sabse purana ${worst} din`, `Oldest ${worst} days`), tag: "" });
  if (tally > 0) why.push({ i: "📒", t: L(`Tally mein ${inr(tally)} baaki`, `${inr(tally)} due in Tally`), s: "", tag: "" });
  if (rLate >= 1 && rTot >= 2) why.push({ i: "🔁", t: L(`${rTot} mein se ${rLate} baar late / chhoda`, `Renewed late or skipped ${rLate} of ${rTot} times`), s: "", tag: "" });
  if (prev > 0 && yr < prev * 0.7) why.push({ i: "📉", t: L(`Business ${Math.round((1 - yr / prev) * 100)}% kam`, `Business down ${Math.round((1 - yr / prev) * 100)}%`), s: L(`${inrShort(prev)} → ${inrShort(yr)} (12 mahine)`, `${inrShort(prev)} → ${inrShort(yr)} (12 months)`), tag: "" });
  const quiet = c.last_contacted ? days(c.last_contacted.slice(0, 10), T) : null;
  if (quiet == null || quiet > 90) why.push({ i: "📵", t: quiet == null ? L("Kabhi call log nahi hua", "No call ever logged") : L(`${quiet} din se baat nahi`, `No call in ${quiet} days`), s: "", tag: "" });
  let save = null;
  if (uRatio != null && seats >= 3 && uRatio <= 0.6) { const n = Math.max(1, used + 1); save = { n, keep: perSeat * n, from: seats }; }

  return { ...c, groups, yr, prev, yearly, totalAdsk, since: [c.first_won, ...(c.rens || []).map((r) => r.start), ...A.map((s) => s.start)].filter(Boolean).sort()[0] || buys[0]?.d || c.created,
    subs, guessed, synced, quoted: !!quoted, aSeats: subs.reduce((s, x) => s + (x.qty || 0), 0), nextEnd, toEnd, rTot, rOk, rLate, lapsed, seats, used, uRatio, lastUse, prodUse, U, payDays, overdue, sc, wsum, score, band, opp, why, save, lastItems, lastBuy,
    upsell: opp.filter((o) => o.i !== "📝" && o.i !== "💤").reduce((s, o) => s + (o.v || 0), 0) };
}

// adsk_health takes 1.5–4 s when the database is cold (first open of the day) → the page opens from the copy
// saved on this device (shown at once) and the fresh data comes in the background (Watchtower #5)
const CKEY = "adsk_health", CMAX = 3 * DAY;
function apply(rows, env) {
  ENV = env === "live" ? "live" : "stg";
  const T = TODAY();
  const yearly = rows.map((c) => (c.buys || []).filter((b) => b.d > plus(T, -365)).reduce((s, b) => s + +b.v, 0)).filter((v) => v > 0).sort((a, b) => a - b);
  const p90 = yearly.length ? yearly[Math.floor(yearly.length * 0.9)] : 500000;
  try { localStorage.setItem(p90Key, String(p90)); } catch { /* fine */ }
  DATA = rows.map((c) => analyse(c, p90));
  return DATA;
}
async function load(force) {
  if (DATA && !force && Date.now() - LOADED < 5 * 60e3) return DATA;
  const [{ data, error }, { data: st }] = await Promise.all([sb.rpc("adsk_health", {}), sb.from("settings").select("value").eq("key", "autodesk").maybeSingle()]);
  if (error) throw error;
  const rows = data || [], env = st?.value?.env;
  apply(rows, env); LOADED = Date.now();
  dataSave(S.me?.id, CKEY, { rows, env })?.catch?.(() => {});
  return DATA;
}
// the saved copy (only when nothing is in memory yet) → true when the page could be drawn from it
async function fromCache() {
  if (DATA) return true;
  try {
    const c = await dataGet(S.me?.id, CKEY);
    if (!c?.data?.rows || Date.now() - c.at > CMAX) return false;
    apply(c.data.rows, c.data.env); LOADED = 0; // stale on purpose: load() fetches the fresh data next
    return true;
  } catch { return false; }
}
const p90Saved = () => { try { return +localStorage.getItem(p90Key) || 500000; } catch { return 500000; } };

// ---------------------------------------------------------------- page
export async function viewAdsk(el, params = {}) {
  el.innerHTML = `<div class="ad-page"><button class="btn sm ad-back" id="adBack">← ${h(L("Wapas", "Back"))}</button><div class="ad-top"><div><h2 class="ad-h">🅰 ${h(L("Autodesk — customer health", "Autodesk — customer health"))}</h2>
      <div class="mu ad-sub">${h(L("Autodesk ki subscriptions + CRM ke won quotations, renewals aur payments se — har customer ka score", "From Autodesk subscriptions + won quotations, renewals and payments in the CRM — a score for every customer"))}<span class="ad-sync" id="adSync" hidden> · ⟳ ${h(L("naya data aa raha hai…", "refreshing…"))}</span></div></div>
      <div class="ad-tools"><input class="input ad-q" id="adQ" placeholder="${h(L("Customer dhundho…", "Find a customer…"))}" value="${h(F.q)}">
      ${isMgr() ? `<select class="input ad-own" id="adOwn"><option value="">${h(L("Sab salespeople", "All salespeople"))}</option>${(S.team || []).filter((u) => u.active).map((u) => `<option value="${u.id}" ${F.owner === u.id ? "selected" : ""}>${h(u.full_name)}</option>`).join("")}</select>` : ""}
      ${isMgr() ? `<button class="btn" id="adUse">📊 ${h(L("Usage file", "Usage file"))}</button>` : ""}</div></div>
    <div id="adBody"><div class="skel" style="height:110px;margin-bottom:14px"></div><div class="skel" style="height:420px"></div></div></div>`;
  let qt; $("#adQ", el).oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { F.q = e.target.value.trim(); draw(el); }, 200); };
  $("#adOwn", el)?.addEventListener("change", (e) => { F.owner = e.target.value; draw(el); });
  // Back: a filtered list goes back to both lists first, else to the page you came from (home if opened directly)
  $("#adBack", el).onclick = () => { if (F.band) { F.band = ""; draw(el); } else if (history.length > 1) history.back(); else location.hash = "#/"; };
  if ($("#adUse", el)) $("#adUse", el).onclick = () => usageBox(() => load(true).then(() => draw(el)).catch(fail));
  const fresh = !!DATA && Date.now() - LOADED < 5 * 60e3;
  if (!fresh && await fromCache()) {
    // drawn at once from the saved copy; the fresh data replaces it when it comes
    const sync = $("#adSync", el); if (sync) sync.hidden = false;
    load(true).then(() => { if (el.isConnected && $("#adBody", el)) draw(el); }).catch(() => {}).finally(() => { const x = $("#adSync", el); if (x) x.hidden = true; });
  } else {
    try { await load(); } catch (e) { $("#adBody", el).innerHTML = `<div class="empty">${h(e.message || String(e))}</div>`; return; }
  }
  if (!el.isConnected) return;
  if (params.id) { const c = DATA.find((x) => x.id === +params.id); if (c) { F.band = ""; F.q = ""; $("#adQ", el).value = ""; F.open[c.band === "strong" ? "a" : "b"] = c.id; if (c.band === "okay" || c.band === "lapsed") F.band = c.band; } }
  draw(el);
  if (params.id) setTimeout(() => $(`[data-adc="${+params.id}"]`, el)?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
}

function pick() {
  const q = F.q.toLowerCase();
  return DATA.filter((c) => (!F.owner || c.owner_id === F.owner) && (!q || (c.company || "").toLowerCase().includes(q) || (c.city || "").toLowerCase().includes(q)));
}

function draw(el) {
  const box = $("#adBody", el); if (!box || !DATA) return;
  const all = pick(), B = BAND();
  const n = (b) => all.filter((c) => c.band === b).length;
  const upsell = all.filter((c) => c.band === "strong" || c.band === "okay").reduce((s, c) => s + c.upsell, 0);
  // at risk: the "at risk" customers + anyone whose renewal is within 60 days with no quotation sent
  const hot = (c) => !c.lapsed && c.toEnd != null && c.toEnd <= 60 && !c.quoted;
  const atRisk = all.filter((c) => c.band === "risk" || hot(c)).reduce((s, c) => s + c.yearly, 0);
  const ideas = all.filter((c) => c.band === "strong" || c.band === "okay").reduce((s, c) => s + c.opp.filter((o) => o.i !== "📝" && o.i !== "💤").length, 0);
  const winBack = all.filter((c) => c.band === "lapsed").reduce((s, c) => s + (c.groups[c.groups.length - 1]?.v || 0), 0);
  const kpi = (k, num_, lab, cls) => `<button class="ad-kpi ${cls || ""} ${F.band === k ? "on" : ""}" data-band="${k}"><b>${num_}</b><span>${lab}</span></button>`;
  const usageOn = all.some((c) => c.U.length);
  let html = `<div class="ad-kpis">
      ${kpi("strong", num(n("strong")), `${B.strong[0]} ${h(B.strong[1])}`, "good")}
      ${kpi("okay", num(n("okay")), `${B.okay[0]} ${h(B.okay[1])}`, "warn")}
      ${kpi("risk", num(n("risk")), `${B.risk[0]} ${h(B.risk[1])}`, "bad")}
      ${kpi("lapsed", num(n("lapsed")), `${B.lapsed[0]} ${h(B.lapsed[1])} · ${inrShort(winBack)}`, "")}
      <div class="ad-kpi money"><b>${upsell ? inrShort(upsell) : num(ideas)}</b><span>${h(upsell ? L("Upsell ho sakta hai", "Upsell possible") : L("Upsell ke mauke", "Upsell ideas"))}</span></div>
      <div class="ad-kpi money bad"><b>${inrShort(atRisk)}</b><span>${h(L("Renewal value khatre mein", "Renewal value at risk"))}</span></div></div>
    ${ENV === "stg" && all.some((c) => c.synced) ? `<div class="ad-note warn">🧪 ${h(L("Subscriptions abhi Autodesk Staging (test) data se aa rahi hain — Live keys ke baad asli customers ki aayengi.", "Subscriptions come from Autodesk Staging (test) data for now — real customers' come with the Live keys."))}</div>` : ""}
    ${usageOn ? "" : `<div class="ad-note">🔌 ${h(L("Usage (seats, users, kaunsa product chala) Autodesk Live keys ke baad yahin apne aap aayega — tab tak score baaki 4 cheezon se bana hai.", "Usage (seats, users, which product runs) comes here by itself with the Autodesk Live keys — until then the score uses the other 4 parts."))} ${isMgr() ? `<button class="btn sm" data-usage>📊 ${h(L("Usage file daalo", "Import usage file"))}</button>` : ""}</div>`}`;
  if (!all.length) html += `<div class="empty">${h(DATA.length ? L("Is filter mein koi customer nahi", "No customer matches") : L("Abhi koi Autodesk customer nahi — Autodesk subscription, won quotation ya renewal aate hi yahan dikhega", "No Autodesk customer yet — they show here once an Autodesk subscription, won quotation or renewal comes in"))}</div>`;
  else if (F.band) {
    const list = all.filter((c) => c.band === F.band).sort(F.band === "lapsed" ? (a, b) => (b.groups[b.groups.length - 1]?.v || 0) - (a.groups[a.groups.length - 1]?.v || 0) : F.band === "strong" ? (a, b) => b.score - a.score || b.yearly - a.yearly : (a, b) => (a.toEnd ?? 9999) - (b.toEnd ?? 9999) || (a.score ?? 50) - (b.score ?? 50));
    html += `<div class="ad-col one"><div class="ad-col-h">${B[F.band][0]} ${h(B[F.band][1])} <span class="mu">· ${num(list.length)}</span><span class="sp"></span><button class="btn sm ghost" data-band="">${h(L("← Dono list", "← Both lists"))}</button></div>${colHtml(list, "a", 60)}</div>`;
  } else {
    const best = all.filter((c) => c.band === "strong").sort((a, b) => b.score - a.score || b.yearly - a.yearly);
    const need = all.filter((c) => c.band === "risk" || (c.band === "okay" && !c.lapsed && c.toEnd != null && c.toEnd <= 45 && !c.quoted)).sort((a, b) => (a.toEnd ?? 9999) - (b.toEnd ?? 9999) || b.yearly - a.yearly);
    if (F.open.a == null && best[0]) F.open.a = best[0].id;
    if (F.open.b == null && need[0]) F.open.b = need[0].id;
    html += `<div class="ad-cols">
      <div class="ad-col"><div class="ad-col-h">🚀 ${h(L("Best customers — zyada business, time pe renewal + payment", "Best customers — most business, renew and pay on time"))}</div>${colHtml(best, "a", 12)}</div>
      <div class="ad-col"><div class="ad-col-h">⚠️ ${h(L("Dhyan do — renewal paas, kam use, late payment", "Need attention — renewal near, low use, late pay"))}</div>${colHtml(need, "b", 12)}</div></div>`;
  }
  html += `<div class="ad-legend mu">${h(L("100 mein score", "Score out of 100"))}: ${Object.entries(W).map(([k, w]) => `${h(PART()[k])} <b>${w}</b>`).join(" · ")} · ${h(L("jis cheez ka data nahi, woh chhod ke baaki 100 tak badhaye", "a part with no data is left out and the rest scaled to 100"))}</div>`;
  box.innerHTML = html;
  wire(el, box);
}

function colHtml(list, col, cap) {
  if (!list.length) return `<div class="empty" style="padding:24px">${h(L("Koi nahi", "None"))}</div>`;
  const key = "show" + col, lim = F[key] || cap;
  return list.slice(0, lim).map((c) => (F.open[col] === c.id ? cardHtml(c, col) : rowHtml(c, col))).join("")
    + (list.length > lim ? `<button class="btn ghost ad-more" data-more="${col}" data-cap="${cap}">${h(L(`${list.length - lim} aur dikhao`, `Show ${list.length - lim} more`))}</button>` : "");
}

const ring = (c, size = 56) => `<span class="ad-ring ${c.band}" style="--p:${c.score ?? 0};--s:${size}px" aria-label="${h(c.score == null ? L("Score ke liye data kam", "Not enough data for a score") : L("Score", "Score") + " " + c.score)}"><b>${c.score ?? "–"}</b></span>`;
const subsLine = (c) => c.subs.length ? c.subs.slice(0, 3).map((s) => `${s.name}${s.qty ? " × " + num(s.qty) : ""}`).join(" · ") : L("Subscription pata nahi", "No subscription on record");

function rowHtml(c, col) {
  const tag = c.band === "strong" && col !== "b" ? (c.opp[0] ? c.opp[0].t : "") : c.why[0] ? (c.why[0].tag || c.why[0].t) : "";
  return `<button class="ad-row" data-adc="${c.id}" data-col="${col}">${ring(c, 42)}<span class="ad-rt"><b>${h(c.company)}</b>
      <small class="mu">${c.yearly ? inrShort(c.yearly) + L("/saal", "/yr") + " · " : ""}${h(subsLine(c))}${c.uRatio != null ? ` · ${L("seats", "seats")} ${c.used}/${c.seats}` : ""} · ${h(userName(c.owner_id))}</small></span>
      ${tag ? `<span class="ad-tag ${col === "b" ? "risk" : c.band}">${h(tag)}</span>` : ""}${c.toEnd != null && c.toEnd <= 60 && !c.lapsed ? `<span class="ad-tag due">${h(c.toEnd < 0 ? L("Renewal nikal gaya", "Renewal passed") : L(`${c.toEnd} din`, `Renews in ${c.toEnd} d`))}</span>` : ""}</button>`;
}

function cardHtml(c, col) {
  const B = BAND()[c.band], P = PART();
  const bars = c.prodUse.length ? (() => { const t = c.prodUse.reduce((s, p) => s + p.used, 0) || 1; return c.prodUse.slice(0, 4).map((p) => `<div class="ad-bar"><span>${h(p.name)}</span><i style="--w:${Math.round(p.used / t * 100)}%"></i><b>${Math.round(p.used / t * 100)}%</b></div>`).join(""); })() : "";
  const good = (c.band === "strong" || c.band === "okay") && col !== "b";     // the "need attention" column always says why
  const list = good ? c.opp : c.why;
  const listH = good ? L("💡 Mauke", "💡 Opportunities") : c.band === "lapsed" ? L("💤 Wapas kaise laayein", "💤 How to win back") : L("⚠️ Khatra kyun", "⚠️ Why at risk");
  const items = (c.band === "lapsed" ? c.opp : list).slice(0, 5);
  return `<div class="ad-card ${c.band}" data-adc="${c.id}" data-col="${col}">
    <div class="ad-ch">${ring(c, 64)}<div class="ad-ct"><b>${h(c.company)}</b><small class="mu">${h([c.area, c.city].filter(Boolean).join(", "))}${c.city || c.area ? " · " : ""}${h(L("Owner", "Owner"))}: ${h(userName(c.owner_id))} · ${h(L("Customer since", "Customer since"))} ${h((c.since || "").slice(0, 4))}</small></div>
      <span class="badge ${B[2]}">${h(B[1])}</span><button class="btn ghost icon sm" data-fold="${col}" aria-label="${h(L("Band karo", "Collapse"))}">${ic("x")}</button></div>
    <div class="ad-sec"><div class="ad-sh">${h(L("Hamare saath business", "Business with us"))}</div><div class="ad-grid">
      <div><b>${c.yearly ? inrShort(c.yearly) : "—"}</b><small>${h(L("Autodesk / saal", "Autodesk / year"))}</small></div>
      <div><b>${c.totalAdsk ? inrShort(c.totalAdsk) : "—"}</b><small>${h(L("Total", "Total since"))} ${h((c.since || "").slice(0, 4))}</small></div>
      <div><b>${c.rTot ? `${c.rOk} / ${c.rTot}` : "—"}</b><small>${h(L("Renewal time pe", "Renewals on time"))}</small></div>
      <div><b>${c.payDays != null ? c.payDays + " " + L("din", "days") : c.overdue ? inrShort(c.overdue) : "—"}</b><small>${h(c.payDays != null ? L("Avg. payment", "Avg. payment") : c.overdue ? L("Overdue", "Overdue") : L("Payment data nahi", "No payment data"))}</small></div></div></div>
    <div class="ad-sec"><div class="ad-sh">${h(L("Subscriptions", "Subscriptions"))}${c.synced ? ` <span class="ad-src">${h(L("Autodesk se", "from Autodesk"))}${ENV === "stg" ? " · Staging" : ""}</span>` : ""}${c.guessed ? ` <span class="mu" title="${h(L("Renewal list mein nahi — aakhri won quotation se", "Not in the renewals list — from the last won quotation"))}">~ ${h(L("aakhri quotation se", "from the last quotation"))}</span>` : ""}</div>
      <div class="ad-chips">${c.subs.length ? c.subs.map((s) => `<span class="ad-chip">${h(s.name)}${s.qty ? " × " + num(s.qty) : ""}</span>`).join("") : `<span class="mu">${h(L("Koi active subscription nahi", "No active subscription"))}</span>`}</div>
      ${c.nextEnd ? `<div class="ad-next ${c.toEnd != null && c.toEnd <= 45 ? "soon" : ""}">${h(L("Agla renewal", "Next renewal"))}: <b>${h(fmt(c.nextEnd))}</b> · ${h(c.toEnd < 0 ? L(`${-c.toEnd} din pehle`, `${-c.toEnd} days ago`) : L(`${c.toEnd} din`, `${c.toEnd} days`))}</div>` : ""}</div>
    <div class="ad-sec"><div class="ad-sh">${h(L("Autodesk se usage", "Usage from Autodesk"))}</div>
      ${c.U.length ? `<div class="ad-grid two"><div><b>${c.used} / ${c.seats}${c.uRatio != null ? ` · ${Math.round(c.uRatio * 100)}%` : ""}</b><small>${h(L("Seats use mein", "Seats in use"))}</small></div>
        <div><b>${c.lastUse ? h(fmt(c.lastUse)) : c.U.some((u) => u.days != null) ? Math.max(...c.U.map((u) => +u.days || 0)) + " / 30" : "—"}</b><small>${h(c.lastUse ? L("Aakhri use", "Last used") : L("Active din", "Active days"))}</small></div></div>${bars ? `<div class="ad-bars">${bars}</div>` : ""}<small class="mu">${h(L("File", "File"))}: ${h(fmt(c.U[0].at))}</small>`
        : `<div class="ad-off">🔌 ${h(L("Usage abhi nahi — Autodesk Live keys ke baad yahin apne aap aayega (seats in use, active users, kaunsa product chala).", "No usage yet — it comes here by itself with the Autodesk Live keys (seats in use, active users, which product runs)."))}</div>`}</div>
    <div class="ad-sec"><div class="ad-sh">${h(listH)}</div>${items.length ? items.map((o) => `<div class="ad-li"><span class="i">${o.i}</span><span class="t"><b>${h(o.t)}</b>${o.s ? `<small class="mu">${h(o.s)}</small>` : ""}</span>${o.v ? `<b class="v">${inrShort(o.v)}</b>` : o.tag ? `<span class="ad-tag ${good ? c.band : "risk"}">${h(o.tag)}</span>` : ""}</div>`).join("") : `<div class="mu" style="font-size:13px">${h(L("Kuch khaas nahi", "Nothing stands out"))}</div>`}
      ${c.save ? `<div class="ad-li save"><span class="i">💡</span><span class="t"><b>${h(L(`Account bachao: ${c.save.from} ki jagah ${c.save.n} seats offer karo`, `Save the account: offer ${c.save.n} seats instead of ${c.save.from}`))}</b><small class="mu">${h(L("Bill chhota, par customer (aur AMC) humare paas", "A smaller bill, but we keep the customer (and the AMC)"))}</small></span><b class="v">${h(L("Bacha", "Keep"))} ${inrShort(c.save.keep)}</b></div>` : ""}</div>
    <div class="ad-parts">${Object.keys(W).map((k) => `<span class="${c.sc[k] == null ? "off" : ""}" title="${h(P[k])}">${h(P[k])} <b>${c.sc[k] == null ? "—" : Math.round(c.sc[k] * W[k])}/${W[k]}</b></span>`).join("")}</div>
    <div class="ad-acts">
      <button class="btn primary" data-adq="${c.id}">📝 ${h(c.save ? L("Right-size quotation", "Right-size quotation") : L("Quotation banao", "Make quotation"))}</button>
      <div class="ad-acts2"><button class="btn" data-adl="${c.id}">👤 ${h(L("Customer", "Customer"))}</button>
      ${c.phone ? `<a class="btn" href="${h(telHref(c.phone))}" data-adcall="${c.id}">📞 ${h(L("Call", "Call"))}</a>` : ""}
      <button class="btn" data-adchat="${c.id}">💬 ${h(L("Chat", "Chat"))}</button></div></div></div>`;
}

function wire(el, box) {
  $$("[data-band]", box).forEach((b) => b.onclick = () => { F.band = F.band === b.dataset.band ? "" : b.dataset.band; draw(el); });
  $$("[data-more]", box).forEach((b) => b.onclick = () => { const k = "show" + b.dataset.more; F[k] = (F[k] || +b.dataset.cap) + 30; draw(el); });
  $$(".ad-row", box).forEach((b) => b.onclick = () => { F.open[b.dataset.col] = +b.dataset.adc; draw(el); $(`.ad-card[data-adc="${b.dataset.adc}"]`, box)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); });
  $$("[data-fold]", box).forEach((b) => b.onclick = () => { F.open[b.dataset.fold] = -1; draw(el); });
  $$("[data-usage]", box).forEach((b) => b.onclick = () => $("#adUse", el)?.click());
  const byId = (b, k) => DATA.find((c) => c.id === +b.dataset[k]);
  $$("[data-adl]", box).forEach((b) => b.onclick = () => import("./main.js").then((m) => m.openLead(+b.dataset.adl)).catch(fail));
  $$("[data-adcall]", box).forEach((b) => b.addEventListener("click", () => import("./main.js").then((m) => m.openLead(+b.dataset.adcall)).catch(() => {})));
  $$("[data-adchat]", box).forEach((b) => b.onclick = () => import("./chat.js").then((m) => m.openChatPanel("lead", +b.dataset.adchat)).catch(fail));
  $$("[data-adq]", box).forEach((b) => b.onclick = () => makeQuote(byId(b, "adq")));
}

// a quotation with the customer + the Autodesk lines of their last purchase (seats cut down for a right-size)
function makeQuote(c) {
  if (!c) return;
  const items = (c.lastItems || []).map((it) => ({ desc: String(it.desc || "").slice(0, 300), hsn: "997331", qty: +it.qty || 1, price: +it.price || 0, tax: 18 }));
  if (c.save && items.length) { const tot = items.reduce((s, i) => s + i.qty, 0); if (tot > c.save.n) { let left = c.save.n; items.forEach((i, k) => { const q = k === items.length - 1 ? left : Math.max(0, Math.round(i.qty * c.save.n / tot)); i.qty = Math.max(0, Math.min(q, left)); left -= i.qty; }); } }
  import("./pg-quotes.js").then((m) => m.quoteEditor({ lead_id: c.id, to_party: { name: c.company, contact: c.contact_name, email: c.email, address: c.address || [c.area, c.city].filter(Boolean).join(", "), state: c.state || "Maharashtra", gstin: c.gstin || "" }, items: items.filter((i) => i.qty > 0) })).catch(fail);
}

// ---------------------------------------------------------------- lead drawer: one line
export async function adskLine(box, leadId) {
  try {
    const { data } = await sb.rpc("adsk_health", { p_lead: leadId });
    const raw = (data || [])[0]; if (!raw || !box.isConnected) return;
    const c = analyse(raw, p90Saved()), B = BAND()[c.band];
    const d = document.createElement("a"); d.className = "row lp-row ad-lp"; d.href = `#/autodesk/${leadId}`;
    d.innerHTML = `🅰 <span style="flex:1">${h(L("Autodesk health", "Autodesk health"))} <span class="mu" style="font-size:12px">· ${h((c.why[0] || c.opp[0])?.t || "")}</span></span><span class="badge ${B[2]}">${h(B[1])}</span><b>${c.score ?? "–"}</b>`;
    const tgt = box.querySelector(".card-b"); if (tgt) tgt.prepend(d);
  } catch { /* the line is a bonus */ }
}

// ---------------------------------------------------------------- usage file (Autodesk Account → Reports, or own sheet)
const UCOLS = [
  ["company", L("Company *", "Company *"), /company|customer|account ?name|organi[sz]ation|end ?user|team|client/i],
  ["product", L("Product *", "Product *"), /product|offering|software|plan|subscription|item/i],
  ["seats", L("Seats kharide", "Seats bought"), /seats? ?(purchased|bought|total|owned)|quantity|qty|licen[cs]es|total ?seats|^seats$/i],
  ["used", L("Seats use mein", "Seats in use"), /assigned|in ?use|used|active ?(seats|users)|consumed/i],
  ["user", L("User / email (har line ek user)", "User / email (one user per line)"), /user ?(name|email)?$|email|login/i],
  ["days", L("Active din", "Active days"), /days|active ?days|usage ?days/i],
  ["last", L("Aakhri use", "Last used"), /last ?(used|use|login|active|access)|recent/i],
  ["gstin", "GSTIN", /gst/i],
];
export function usageBox(done) {
  if (!isMgr()) { toast(L("Usage file sirf Admin / Manager daal sakte hain", "Only an Admin / Manager can import the usage file"), "bad"); return; }
  let sheets = [], sh = 0, hdr = 0, map = {}, plan = [], leads = null;
  const m = modal({ title: L("📊 Autodesk usage file", "📊 Autodesk usage file"), wide: true,
    body: `<p class="mu" style="margin:0 0 10px;font-size:13px">${h(L("Autodesk Account → Reports → Seat usage / Users export (Excel / CSV), ya apni sheet: Company, Product, Seats, Seats in use (ya har line ek user + last used). Pehle preview, phir import — Undo bhi hai.", "Autodesk Account → Reports → seat usage / users export (Excel / CSV), or your own sheet: Company, Product, Seats, Seats in use (or one user per line + last used). You see a preview first, then import — with Undo."))}</p>
      <label class="dropzone" id="auDrop"><input type="file" id="auF" accept=".xlsx,.xls,.csv,.txt" class="sr"><b>${h(L("File chuno ya yahan chhodo", "Pick a file or drop it here"))}</b><div class="mu" style="font-size:12.5px">Excel / CSV</div></label>
      <div id="auMap"></div><div id="auPrev"></div><div id="auHist" class="mu" style="font-size:12.5px;margin-top:10px"></div>`,
    foot: `<button class="btn" data-close>${h(L("Band karo", "Close"))}</button><button class="btn primary" id="auGo" disabled>${h(L("Import karo", "Import"))}</button>` });
  const hist = async () => {
    const { data } = await sb.from("adsk_usage").select("batch, period_end, created_at").order("created_at", { ascending: false }).limit(1000);
    const by = new Map(); (data || []).forEach((r) => { const x = by.get(r.batch) || { ...r, n: 0 }; x.n++; by.set(r.batch, x); });
    const b = $("#auHist", m); if (!b) return;
    b.innerHTML = [...by.values()].slice(0, 5).map((x) => `<div class="row" style="gap:8px;padding:3px 0">📄 ${h(fmt(x.period_end))} · ${num(x.n)} ${h(L("lines", "lines"))} · ${h(ago(x.created_at))}<span class="sp" style="flex:1"></span><button class="btn sm ghost" data-undo="${x.batch}">${h(L("Hatao", "Remove"))}</button></div>`).join("");
    $$("[data-undo]", b).forEach((u) => u.onclick = () => busy(u, async () => { const { error } = await sb.from("adsk_usage").delete().eq("batch", +u.dataset.undo); if (error) throw error; toast(L("Hata diya", "Removed")); hist(); done?.(); }));
  };
  hist();
  const inp = $("#auF", m), drop = $("#auDrop", m);
  inp.onchange = () => inp.files[0] && read(inp.files[0]);
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); e.dataTransfer.files[0] && read(e.dataTransfer.files[0]); });

  async function read(f) {
    try {
      const [{ readTableFile, headerRow }, R] = await Promise.all([import("./import.js"), import("./renup.js")]);
      sheets = await readTableFile(f);
      if (!sheets.length) throw new Error(L("File mein koi table nahi mili", "No table found in the file"));
      if (!leads) {
        leads = [];
        for (let from = 0; from < 50000; from += 1000) { const { data, error } = await sb.from("leads").select("id, company, gstin").order("id").range(from, from + 999); if (error) throw error; leads.push(...(data || [])); if (!data || data.length < 1000) break; }
        leads.byKey = new Map(); leads.byGst = new Map();
        leads.forEach((l) => { const k = R.coKey(l.company); if (k && !leads.byKey.has(k)) leads.byKey.set(k, l); if (l.gstin) leads.byGst.set(String(l.gstin).toUpperCase().replace(/\s/g, ""), l); });
        leads.coKey = R.coKey;
      }
      sh = 0; hdr = headerRow(sheets[0].rows); map = auto(sheets[0].rows[hdr] || []);
      drawMap(); build();
    } catch (e) { fail(e); }
  }
  function auto(hd) {
    const mp = {}, used = new Set();
    for (const [k, , re] of [UCOLS[7], UCOLS[6], UCOLS[2], UCOLS[3], UCOLS[5], UCOLS[0], UCOLS[1], UCOLS[4]]) { const i = hd.findIndex((c, j) => !used.has(j) && re.test(String(c || ""))); if (i >= 0) { mp[k] = i; used.add(i); } }
    return mp;
  }
  function drawMap() {
    const hd = sheets[sh].rows[hdr] || [];
    $("#auMap", m).innerHTML = `<div class="ad-map">${UCOLS.map(([k, lab]) => `<label><small>${h(lab)}</small><select class="input" data-mk="${k}"><option value="">—</option>${hd.map((c, i) => `<option value="${i}" ${map[k] === i ? "selected" : ""}>${h(String(c || "").slice(0, 40) || "#" + (i + 1))}</option>`).join("")}</select></label>`).join("")}</div>`;
    $$("[data-mk]", m).forEach((s) => s.onchange = () => { if (s.value === "") delete map[s.dataset.mk]; else map[s.dataset.mk] = +s.value; build(); });
  }
  function build() {
    const rows = sheets[sh].rows.slice(hdr + 1), cell = (r, k) => (map[k] == null ? "" : String(r[map[k]] ?? "").trim());
    const nn = (v) => { const x = parseFloat(String(v).replace(/[^\d.]/g, "")); return isFinite(x) ? Math.round(x) : null; };
    const agg = new Map(); let miss = 0, missNames = new Set();
    const T = TODAY();
    for (const r of rows) {
      const co = cell(r, "company"), pr = cell(r, "product"); if (!co || !pr) continue;
      const g = cell(r, "gstin").toUpperCase().replace(/\s/g, "");
      const lead = (g && leads.byGst.get(g)) || leads.byKey.get(leads.coKey(co));
      if (!lead) { miss++; missNames.add(co); continue; }
      const key = lead.id + "|" + pr.toLowerCase(), x = agg.get(key) || { lead_id: lead.id, company: lead.company, product: pr.slice(0, 200), seats: null, used: null, active_days: null, last_used: null, users: new Set(), act: new Set() };
      const lastRaw = cell(r, "last"); let last = null;
      if (lastRaw) { const d = new Date(lastRaw); if (!isNaN(d)) last = iso(d); else { const m2 = lastRaw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); if (m2) last = `${m2[3]}-${m2[2].padStart(2, "0")}-${m2[1].padStart(2, "0")}`; } }
      if (last && !/^\d{4}-\d{2}-\d{2}$/.test(last)) last = null;
      if (map.user != null && map.seats == null && map.used == null) {          // one line per user
        const u = cell(r, "user") || String(x.users.size); x.users.add(u.toLowerCase());
        if (last && days(last, T) <= 30) x.act.add(u.toLowerCase());
      } else {
        const s = nn(cell(r, "seats")), u = nn(cell(r, "used"));
        if (s != null) x.seats = (x.seats || 0) + s; if (u != null) x.used = (x.used || 0) + u;
      }
      const d = nn(cell(r, "days")); if (d != null) x.active_days = Math.min(366, Math.max(x.active_days || 0, d));
      if (last && (!x.last_used || last > x.last_used)) x.last_used = last;
      agg.set(key, x);
    }
    plan = [...agg.values()].map((x) => { if (x.users.size) { x.seats = x.users.size; x.used = map.last != null ? x.act.size : x.users.size; } return x; });
    $("#auPrev", m).innerHTML = `<div class="ad-prev-h"><b>${num(plan.length)}</b> ${h(L("customer + product lines milein", plan.length === 1 ? "customer + product line matched" : "customer + product lines matched"))}${miss ? ` · <span class="bad-t">${num(miss)} ${h(L("lines ka customer CRM mein nahi", miss === 1 ? "line with a customer not in the CRM" : "lines with a customer not in the CRM"))}</span>` : ""}</div>
      <div class="tbl-wrap" style="max-height:260px;overflow:auto"><table class="tbl"><thead><tr><th>${h(L("Customer", "Customer"))}</th><th>${h(L("Product", "Product"))}</th><th>${h(L("Seats", "Seats"))}</th><th>${h(L("Use mein", "In use"))}</th><th>${h(L("Aakhri use", "Last used"))}</th></tr></thead><tbody>
      ${plan.slice(0, 200).map((x) => `<tr><td>${h(x.company)}</td><td>${h(x.product)}</td><td>${x.seats ?? "—"}</td><td>${x.used ?? "—"}</td><td>${h(x.last_used ? fmt(x.last_used) : "—")}</td></tr>`).join("")}</tbody></table></div>
      ${missNames.size ? `<small class="mu">${h(L("Nahi mile", "Not found"))}: ${h([...missNames].slice(0, 8).join(", "))}${missNames.size > 8 ? " …" : ""}</small>` : ""}`;
    const go = $("#auGo", m); go.disabled = !plan.length;
    go.onclick = () => busy(go, async () => {
      const batch = Date.now(), rows2 = plan.map((x) => ({ lead_id: x.lead_id, product: x.product, seats: x.seats, used: x.used == null ? null : Math.min(x.used, x.seats ?? x.used), active_days: x.active_days, last_used: x.last_used, period_end: T, batch }));
      for (let i = 0; i < rows2.length; i += 500) { const { error } = await sb.from("adsk_usage").insert(rows2.slice(i, i + 500)); if (error) throw error; }
      closeModal(); done?.();
      toastAction(L(`${rows2.length} usage lines aa gayi`, `${rows2.length} usage lines imported`), L("Undo", "Undo"), async () => { const { error } = await sb.from("adsk_usage").delete().eq("batch", batch); if (error) return fail(error); toast(L("Hata diya", "Removed")); done?.(); });
    });
  }
}
