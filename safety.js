// =====================================================================
//  safety.js · crash protection + the "other way" when the server is unreachable
//   · offline copy: the last good view of each page (and my profile / team) is kept on this device
//     (IndexedDB). If the server / internet is down, the app opens from it — read-only, marked
//     "Offline copy" — so phone numbers, leads, renewals stay visible. Cleared on logout.
//   · net banner: shown while the server can't be reached; on recovery the page reloads its data.
//   · error log: an unexpected JS error is recorded (log_client_error, migration 115) for the Admin's
//     "App health" card instead of silently breaking a page.
// =====================================================================
import { sb, h, ago, L, HOOK, isStale, toast, toastAction, friendly } from "./core.js";
import { CONFIG } from "./config.js";

// ---------- IndexedDB (tiny key/value) ----------
const DB = "gnova-safe", ST = "kv";
let dbP = null;
const db = () => dbP || (dbP = new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(ST);
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}).catch(() => null));
async function kv(mode, fn) {
  const d = await db(); if (!d) return null;
  return new Promise((res) => {
    try { const t = d.transaction(ST, mode), q = fn(t.objectStore(ST)); t.oncomplete = () => res(q?.result ?? null); t.onerror = t.onabort = () => res(null); }
    catch { res(null); }
  });
}
export const snapSave = (uid, route, html) => uid && html && html.length < 900000 && kv("readwrite", (s) => s.put({ html, at: Date.now() }, `p:${uid}:${route}`));
export const snapGet = (uid, route) => kv("readonly", (s) => s.get(`p:${uid}:${route}`));
export const bootSave = (uid, data) => uid && kv("readwrite", (s) => s.put({ ...data, at: Date.now() }, `b:${uid}`));
export const bootGet = (uid) => kv("readonly", (s) => s.get(`b:${uid}`));
// data cache for slow pages (shown at once, refreshed in the background) · same per-user store, cleared on logout
export const dataSave = (uid, key, data) => uid && kv("readwrite", (s) => s.put({ data, at: Date.now() }, `d:${uid}:${key}`));
export const dataGet = (uid, key) => uid ? kv("readonly", (s) => s.get(`d:${uid}:${key}`)) : Promise.resolve(null);
export const wipe = () => kv("readwrite", (s) => s.clear());

export const isNetErr = (e) => /Failed to fetch|NetworkError|Load failed|network|fetch failed|502|503|504|timeout/i.test(String(e?.message || e || ""));

// the page could not load: the offline copy (when the server is unreachable) or a card with "Try again"
export async function pageFallback(page, route, uid, err, retry) {
  if (!page.isConnected) return;
  if (isStale(err) && await healStale()) return;
  const net = isNetErr(err) || !navigator.onLine;
  const s = net ? await snapGet(uid, route) : null;
  if (!page.isConnected) return;
  if (s?.html) {
    page.innerHTML = `<div class="sf-copy">📴 <span><b>${L("Offline copy", "Offline copy")}</b> · ${L(`${ago(s.at)} ki`, `from ${ago(s.at)}`)} — ${L("server abhi nahi mil raha, isliye aakhri dekha hua data dikha rahe hain (sirf dekhne ke liye). Connection aate hi apne aap taaza ho jayega.", "the server can't be reached, so this is the last data you saw (view only). It refreshes by itself once the connection is back.")}</span><button class="btn sm" data-sf-retry>↻ ${L("Dobara try", "Try again")}</button></div><div class="sf-ro">${s.html}</div>`;
  } else {
    page.innerHTML = `<div class="sf-err"><div class="sf-ic">${net ? "📡" : "🛠️"}</div><b>${net ? L("Server / internet se connection nahi", "Can't reach the server / internet") : L("Ye page abhi load nahi hua", "This page didn't load")}</b>
      <p class="mu">${net ? L("Internet check karo. Connection aate hi ye page apne aap load ho jayega.", "Check the internet. This page loads by itself once the connection is back.") : L("Ek baar dobara try karo. Baar baar ho toh Admin ko batao — error record ho gaya hai.", "Try once more. If it keeps happening tell your Admin — the error was recorded.")}</p>
      ${net ? "" : `<p class="mu sf-why">${h(String(err?.message || err || "").slice(0, 180))}</p>`}
      <div class="row" style="gap:8px;justify-content:center"><button class="btn primary" data-sf-retry>↻ ${L("Dobara try", "Try again")}</button><a class="btn" href="#/dashboard">${L("Dashboard", "Dashboard")}</a></div></div>`;
  }
  page.querySelector("[data-sf-retry]")?.addEventListener("click", retry);
}

// ---------- the banner while the server can't be reached ----------
export function watchNet(onBack) {
  let bar = null, downAt = 0;
  const show = (down) => {
    if (down) {
      if (!downAt) downAt = Date.now();
      if (bar) return;
      bar = document.createElement("div"); bar.className = "sf-net"; bar.setAttribute("role", "status");
      bar.innerHTML = `<span class="sf-dot"></span><span>${!navigator.onLine ? L("Internet nahi hai", "No internet") : L("Server se connection toota", "Lost the connection to the server")} — ${L("apne aap dobara jod rahe hain… jo save nahi hua wo dobara karna padega.", "reconnecting by itself… anything not saved will need to be done again.")}</span>`;
      document.body.appendChild(bar);
    } else if (bar || downAt) {
      bar?.remove(); bar = null;
      const was = downAt; downAt = 0;
      if (was) onBack?.(Date.now() - was);
    }
  };
  addEventListener("crm:net", (e) => show(e.detail.down));
  addEventListener("offline", () => show(true));
  addEventListener("online", () => ping().then((ok) => show(!ok)));
  // while down: look every 15 s whether the server is back
  setInterval(() => { if (downAt && !document.hidden) ping().then((ok) => ok && show(false)); }, 15000);
}
async function ping() {
  try { const { error } = await sb.from("settings").select("key").limit(1); return !error || !/fetch|network/i.test(error.message); } catch { return false; }
}

// ---------- old + new files mixed (a deploy landed while the app was open / the phone kept an old copy) ----------
// The browser then says "Importing binding name 'x' is not found" / "does not provide an export named". Fix it
// by itself: drop the cached app files, ask for the new version and reload — at most once in 5 minutes.
// (only the "name not found" errors — a failed download can just be bad internet, and clearing the copy then would leave a blank app)
// ("import not found" also comes from sw.js: a file of this page's version is gone and the server already has a newer one)
export async function healStale() {
  if (!navigator.onLine) return false;
  try { if (Date.now() - (+sessionStorage.getItem("gn-heal") || 0) < 300e3) return false; sessionStorage.setItem("gn-heal", String(Date.now())); } catch { return false; }
  try { const ks = await caches.keys(); await Promise.all(ks.filter((k) => !/ffmpeg/.test(k)).map((k) => caches.delete(k))); } catch {}
  try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch {}
  location.reload(); return true;
}
// the same when it happens at a button: nothing open → the new version opens by itself; a form is open → only a button, so nothing typed is lost
let asked = 0;
HOOK.stale = (e) => {
  if (!document.querySelector("[data-modal], .drawer")) return healStale().then((fixing) => { if (!fixing) toast(friendly(e), true); });
  if (Date.now() - asked < 60e3) return; asked = Date.now();
  toastAction(L("🔄 CRM ka naya version aa gaya — ye kaam save karke reload karo", "🔄 A new version of the CRM is out — save this, then reload"), L("Reload", "Reload"), () => healStale().then((ok) => { if (!ok) location.reload(); }), 60000);
};

// ---------- unexpected errors → recorded for the Admin ----------
const NOISE = /Login khatam ho gaya|ResizeObserver|Script error\.?$|Non-Error promise rejection|AbortError|The user aborted|Failed to fetch|NetworkError|Load failed|cancelled|play\(\) request|chrome-extension|moz-extension/i;
export function catchErrors(getRoute) {
  const sent = new Map(); let n = 0;
  const send = (msg, stack) => {
    msg = String(msg || "").slice(0, 500); if (!msg || NOISE.test(msg) || NOISE.test(stack || "")) return;
    if (isStale(msg) && document.querySelector("[data-modal], .drawer")) return void HOOK.stale(msg);
    if (isStale(msg)) { healStale().then((fixing) => { if (!fixing) send2(msg, stack); }); return; }   // recorded only if it comes back after the fix
    send2(msg, stack);
  };
  const send2 = (msg, stack) => {
    const k = msg.slice(0, 120); if (sent.has(k) && Date.now() - sent.get(k) < 600e3) return;
    if (++n > 20) return;                      // never more than 20 a session
    sent.set(k, Date.now());
    sb.rpc("log_client_error", { p_msg: msg, p_stack: String(stack || "").slice(0, 2000), p_route: String(getRoute() || "").slice(0, 60), p_ua: navigator.userAgent.slice(0, 200) }).then(() => {}, () => {});
  };
  addEventListener("error", (e) => { if (e.target && e.target !== window) return; send(e.message, e.error?.stack || `${e.filename}:${e.lineno}`); });
  addEventListener("unhandledrejection", (e) => send(e.reason?.message || e.reason, e.reason?.stack));
  return send;
}

// slow pages → Watchtower (migration 173): a page that took more than 4 s to open, at most 10 a session
let slowN = 0, hiddenAt = document.hidden ? performance.now() : -1e9;
// a tab sent to the background (or a laptop put to sleep) mid-load is throttled by the browser — not a slow page
document.addEventListener("visibilitychange", () => { if (document.hidden) hiddenAt = performance.now(); });
// a new CRM version downloading in the background (~60 files right after a deploy) also slows the page down
// for that one load — not the page's fault, so it isn't sent either
let swBusyAt = -1e9;
// the browser keeps only 250 request timings, then stops noting them: a long session reported "0 requests"
try { performance.setResourceTimingBufferSize(1000); performance.addEventListener("resourcetimingbufferfull", () => performance.clearResourceTimings()); } catch {}
const swBusy = () => { swBusyAt = performance.now(); };
navigator.serviceWorker?.addEventListener("controllerchange", swBusy);
navigator.serviceWorker?.getRegistration?.().then((r) => r?.addEventListener("updatefound", swBusy), () => {});
// The browser itself stood still while a page was opening (PC just switched on or woke up, out of memory): the data had arrived, but no code
// ran for many seconds (Watchtower #3: data in 1 s, page "open" after 20 s; opened again: 0.15 s). While a page opens a timer fires every
// 250 ms; when it comes over a second late, that time was a standstill. Once is the PC's doing and is not reported; the same page twice in
// a row is (then it is our own page code that keeps the browser busy).
let tickT = 0, tickAt = 0, tickEnd = 0, gaps = [];
const stuck = new Set();                                                      // pages whose last opening was held up by a standstill
const tick = () => {
  const now = performance.now(); if (now - tickAt > 1250) gaps.push([tickAt, now]); tickAt = now;
  if (now > tickEnd) { clearInterval(tickT); tickT = 0; }
};
export function pageOpening() {
  if (tickT) tick();
  tickAt = performance.now(); tickEnd = tickAt + 60e3; gaps = gaps.slice(-20);
  tickT ||= setInterval(tick, 250);
}
// where the time went: requests since the page was opened, when the last one ended, the slowest one (path only), the connection
export function slowInfo(ms) {
  try {
    const now = performance.now(), t0 = now - ms;
    const rs = performance.getEntriesByType("resource").filter((r) => r.startTime >= t0 - 50 && r.startTime <= now && /^(fetch|xmlhttprequest|script|link)$/.test(r.initiatorType));
    const top = rs.slice().sort((x, y) => y.duration - x.duration)[0], last = Math.max(0, ...rs.map((r) => r.responseEnd - t0)), c = navigator.connection || {};
    return `${rs.length} requests, last ended at ${Math.round(last)} ms` + (top ? `; slowest ${new URL(top.name).pathname.split("/").pop().slice(0, 40)} ${Math.round(top.duration)} ms` : "") + (c.rtt != null ? `; net ${c.effectiveType} rtt ${c.rtt} down ${c.downlink}` : "");
  } catch { return null; }
}
// shown = the page was on screen at once (kept from the last visit) and only refreshed: never slow, but it tells whether the standstill is back
export function slowPage(route, ms, shown) {
  const end = performance.now(), from = end - ms;
  if (tickT) tick();
  if (!shown) pageTook(route, ms, from);
  const still = gaps.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, end) - Math.max(a, from)), 0), again = stuck.has(route);
  stuck.delete(route);
  if (ms < 4000 || document.hidden || !navigator.onLine || hiddenAt >= from - 500 || slowN >= 10) return;
  if (ms - still < 4000) { stuck.add(route); if (!again) return; } else if (shown) return;
  let info = slowInfo(ms);
  if (still) info = `browser stood still ${Math.round(still)} ms; ${info || ""}`;
  const send = () => { if (swBusyAt >= performance.now() - ms - 30e3 || ++slowN > 10) return;
    sb.rpc("log_slow_page", { p_route: String(route || "").slice(0, 40), p_ms: Math.round(ms), p_info: info }).then(() => {}, () => {}); };
  const sw = navigator.serviceWorker;
  if (!sw?.getRegistration) return send();
  sw.getRegistration().then((r) => { if (r?.installing || r?.waiting) swBusy(); send(); }, send);
}

// ---------- how fast the CRM is on this screen → Developer Panel → Speed (migration 246): every few minutes a handful of numbers, no names, no texts ----------
let sp = {}, spAt = performance.now(), spOn = false, spJam = false;
const spAdd = (k, v) => { sp[k] = (sp[k] || 0) + Math.round(v); };
const awake = (from) => !document.hidden && navigator.onLine && hiddenAt < from - 500 && !gaps.some(([a, b]) => b > from && b - a > 30e3);       // no background tab, no sleeping laptop in between
function pageTook(route, ms, from) {
  if (!spOn || ms > 120e3 || !awake(from) || swBusyAt >= from - 30e3) return;
  spAdd("pn", 1); spAdd("pms", ms); if (ms > (sp.pmx || 0)) { sp.pmx = Math.round(ms); sp.pw = String(route || "").slice(0, 40); }
}
async function speedSend() {
  const p = sp; if (!p.n && !p.pn) return;
  sp = {}; spAt = performance.now();
  if (p.up && !spJam) delete p.up;
  if ((await sb.auth.getSession()).data?.session) sb.rpc("speed_note", { p }).then(() => {}, () => {});
}
export function speedWatch() {
  if (spOn || !window.PerformanceObserver) return; spOn = true;
  const REST = CONFIG.SUPABASE_URL + "/rest/v1/", see = (type, fn) => { try { new PerformanceObserver((l) => l.getEntries().forEach(fn)).observe({ type }); return true; } catch { return false; } };
  see("resource", (r) => {
    if (!r.name.startsWith(REST) || !(r.duration > 0) || r.duration > 120e3 || !awake(r.startTime)) return;
    const w = r.name.slice(REST.length).split("?")[0].slice(0, 60); if (/^rpc\/(speed_note|.*_import|backup)/.test(w)) return;
    spAdd("n", 1); spAdd("ms", r.duration); if (r.duration > 1000) spAdd("slow", 1); if (r.duration > (sp.mx || 0)) { sp.mx = Math.round(r.duration); sp.w = w; }
  });
  spJam = !!PerformanceObserver.supportedEntryTypes?.includes("longtask") && see("longtask", (e) => { if (!document.hidden) spAdd("lt", e.duration); });
  let at = performance.now();
  setInterval(() => { const now = performance.now(), d = now - at; at = now; if (!document.hidden && hiddenAt < now - d && d < 15e3) spAdd("up", d);
    if (now - spAt > 290e3 || (sp.slow > 2 && now - spAt > 60e3)) speedSend(); }, 10e3);
  document.addEventListener("visibilitychange", () => { if (document.hidden && performance.now() - spAt > 60e3) speedSend(); });
}

// ---------- Admin: App health card ----------
export const healthCardHtml = () => `<div class="card" style="max-width:860px" id="sfCard"><div class="card-h"><h3>🩺 ${L("App health", "App health")}</h3><span class="sp"></span><span id="sfState"></span></div>
  <div class="card-b" id="sfBody"><div class="empty">Loading…</div></div></div>`;
export async function wireHealthCard(el) {
  const body = el.querySelector("#sfBody"); if (!body) return;
  const { data, error } = await sb.from("client_errors").select("*").gte("at", new Date(Date.now() - 7 * 864e5).toISOString()).order("last_at", { ascending: false }).limit(25);
  if (!body.isConnected) return;
  const st = el.querySelector("#sfState");
  if (error) { body.innerHTML = `<div class="empty">${h(error.message)}</div>`; return; }
  const total = (data || []).reduce((s, r) => s + (r.n || 1), 0);
  st.innerHTML = !total ? `<span class="badge good">✔ ${L("Sab theek", "All good")}</span>` : `<span class="badge ${total > 20 ? "bad" : "warn"}">${total} ${L("error (7 din)", "errors (7 days)")}</span>`;
  body.innerHTML = `<p class="mu" style="margin-top:0;font-size:13px">${L("App kahin atka / kisi page pe error aaya toh yahan record hota hai (kaun, kis page pe, kab). Page apne aap “Dobara try” card dikhata hai — app band nahi hota. Server down ho toh sabko aakhri dekha data (Offline copy) dikhta hai.", "When the app hits an error on some page it's recorded here (who, which page, when). The page shows a “Try again” card — the app never goes blank. If the server is down, everyone sees the last data they saw (Offline copy).")}</p>
    ${(data || []).length ? `<div class="sf-list">${data.map((r) => `<div class="sf-row"><div><b>${h(r.msg)}</b><small class="mu">${h(r.route || "—")} · ${h(r.who || "")} · ${h(ago(r.last_at))}${r.n > 1 ? ` · ${r.n}×` : ""}</small></div></div>`).join("")}</div>`
      : `<div class="empty" style="padding:10px">${L("Pichhle 7 din mein koi error nahi 🎉", "No errors in the last 7 days 🎉")}</div>`}`;
}
