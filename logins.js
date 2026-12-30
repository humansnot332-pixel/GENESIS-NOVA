// =====================================================================
//  logins.js · login record (migration 109)
//   • logLogin(): the app tells the server it opened — a new login session = a new row
//     (device / OS / browser from here, IP + user agent from the request itself)
//   • loginHistoryHtml / wireLoginHistory: the list — in "Mera profile" for me, from the Team page for Admins
//   • "Bahar karo": sign another device out (own sessions; Admins anyone's)
// =====================================================================
import { sb, S, h, num, toast, confirmBox, userName, modal, dt, ago } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** what device / OS / browser a user agent string is */
export function parseUA(ua) {
  const s = String(ua || "");
  const ipad = /iPad/.test(s) || (/Macintosh/.test(s) && typeof navigator !== "undefined" && ua === navigator.userAgent && navigator.maxTouchPoints > 1);
  const and = /Android ([\d.]+)/.exec(s), ios = /(?:iPhone|CPU) OS (\d+)/.exec(s);
  const os = ipad ? "iPadOS" : /Windows NT 10/.test(s) ? "Windows" : /Windows/.test(s) ? "Windows" : and ? "Android " + and[1].split(".")[0]
    : /iPhone|iPod/.test(s) ? "iOS" + (ios ? " " + ios[1] : "") : /CrOS/.test(s) ? "ChromeOS" : /Mac OS X/.test(s) ? "macOS" : /Linux/.test(s) ? "Linux" : "";
  const browser = /Edg(A|iOS)?\//.test(s) ? "Edge" : /OPR\/|Opera/.test(s) ? "Opera" : /SamsungBrowser/.test(s) ? "Samsung Internet"
    : /FxiOS|Firefox\//.test(s) ? "Firefox" : /CriOS|Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "";
  const device = ipad || /Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s)) ? "Tablet" : /Mobi|iPhone|iPod|Android/.test(s) ? "Phone" : s ? "Computer" : "";
  const m = /Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build|\))/i.exec(s);
  return { device, os, browser, model: m && m[1] !== "K" ? m[1].trim() : "" };
}

/** a random id this browser keeps — the same browser shows up as the same device */
function deviceKey() {
  try {
    let k = localStorage.getItem("crm_dev");
    if (!k) { k = (crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).replace(/-/g, "").slice(0, 24); localStorage.setItem("crm_dev", k); }
    return k;
  } catch { return null; }
}

/** this login session's id (from my access token) */
export const mySession = () => { try { return JSON.parse(atob(S.session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id || null; } catch { return null; } };

/** the app opened → record it (once per login session; later opens only move "last used") */
export async function logLogin() {
  const info = parseUA(navigator.userAgent);
  try {   // Chrome / Edge tell the real model + OS version when asked
    const hi = await navigator.userAgentData?.getHighEntropyValues?.(["model", "platformVersion"]);
    if (hi?.model) info.model = hi.model;
    if (hi?.platformVersion && /Windows/.test(info.os)) info.os = +hi.platformVersion.split(".")[0] >= 13 ? "Windows 11" : "Windows 10";
  } catch { /* fine */ }
  info.app = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  info.key = deviceKey();
  return sb.rpc("log_login", { p_info: info }).then(() => {}, () => {});
}

const ICON = { Phone: "📱", Tablet: "📟", Computer: "💻" };
const label = (r) => {
  const p = r.device || r.os || r.browser ? r : { ...r, ...parseUA(r.ua) };
  return { ic: ICON[p.device] || "🖥", name: [p.browser, p.os].filter(Boolean).join(" · ") || L("Pata nahi", "Unknown device"), model: p.model || "" };
};

/** the list for one person — one line per device (its logins folded inside) */
export async function loginHistoryHtml(userId) {
  const { data, error } = await sb.rpc("login_history", { p_user: userId || null, p_limit: 100 });
  if (error) throw error;
  const d = data || {}, rows = d.rows || [], cur = mySession(), own = !userId || userId === S.me.id;
  const groups = new Map();
  rows.forEach((r) => { const k = r.device_key || r.session_id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });   // rows come newest first
  const devs = [...groups.values()].map((g) => {
    const top = g[0], here = g.some((r) => r.session_id === cur), live = g.filter((r) => r.active && r.session_id !== cur);
    return { g, top, here, live, on: here || g.some((r) => r.active), last: g.reduce((m, r) => (r.last_at > m ? r.last_at : m), top.last_at) };
  }).sort((a, b) => (b.here - a.here) || (b.on - a.on) || (b.last > a.last ? 1 : -1));
  return `<div class="lg-sum"><div><b>${num(d.total || 0)}</b><span>${L("kul login", "logins in all")}</span></div><div><b>${num(d.days30 || 0)}</b><span>${L("pichhle 30 din", "last 30 days")}</span></div>
      <div><b>${num(devs.length)}</b><span>${L("devices", "devices")}</span></div><div><b>${num(devs.filter((x) => x.on).length)}</b><span>${L("abhi logged in", "signed in now")}</span></div></div>
    <div class="lg-list">${devs.map((x) => { const l = label(x.top), n = x.g.length;
      return `<div class="lg-row ${x.on ? "on" : ""}"><span class="lg-ic" aria-hidden="true">${l.ic}</span>
        <div class="lg-m"><div class="lg-t"><b>${h(l.name)}</b>${l.model ? ` <span class="mu">· ${h(l.model)}</span>` : ""}${x.top.app ? ` <span class="badge">📲 App</span>` : ""}
          ${x.here ? `<span class="badge good">${L("Ye device", "This device")}</span>` : x.on ? `<span class="badge info">${L("Logged in", "Signed in")}</span>` : `<span class="badge">${L("Logout", "Signed out")}</span>`}</div>
          <small>🔑 ${L("Aakhri login", "Last login")}: ${h(dt(x.top.first_at))} · ${L("Aakhri baar use", "Last used")}: ${h(ago(x.last))}${x.top.ip ? ` · IP ${h(x.top.ip)}` : ""}</small>
          ${n > 1 ? `<details class="lg-more"><summary>${L(`Is device pe ${n} baar login`, `${n} logins on this device`)}</summary>${x.g.map((r) => `<div>${h(dt(r.first_at))}${r.ip ? ` · IP ${h(r.ip)}` : ""} · ${r.session_id === cur ? L("abhi wala", "this one") : r.active ? L("chalu", "signed in") : L("band", "ended")}</div>`).join("")}</details>` : ""}</div>
        ${x.live.length ? `<button type="button" class="btn sm danger" data-endses="${h(x.live.map((r) => r.session_id).join(","))}" data-lbl="${h(l.name)}">${x.here ? L("Baaki bahar karo", "Sign out the others") : L("Bahar karo", "Sign out")}</button>` : ""}</div>`; }).join("")
      || `<div class="empty" style="padding:16px">${L("Abhi tak koi login record nahi", "No logins recorded yet")}</div>`}</div>
    ${own ? `<p class="mu" style="font-size:12px;margin:8px 0 0">🛡 ${L("Koi device aapka nahi lagta? Turant password badlo aur us device ko “Bahar karo” — uske phone notifications bhi band ho jayenge.", "A device that isn't yours? Change your password now and “Sign out” that device — its phone notifications stop too.")}</p>` : ""}`;
}
export function wireLoginHistory(box, userId) {
  $$("[data-endses]", box).forEach((b) => b.onclick = async () => {
    const who = userId && userId !== S.me.id ? userName(userId) + " — " : "";
    if (!(await confirmBox(L(`${who}${b.dataset.lbl} ko bahar karna hai? Us device pe dobara login karna padega.`, `Sign out ${who}${b.dataset.lbl}? That device will have to log in again.`), L("Haan, bahar karo", "Yes, sign out"), { danger: true, icon: "🚪" }))) return;
    b.disabled = true;
    for (const sid of b.dataset.endses.split(",").filter(Boolean)) {
      const { data, error } = await sb.rpc("end_session", { p_session: sid });
      if (error || !data?.ok) { b.disabled = false; return toast(error?.message || L("Nahi hua", "Couldn't do it"), true); }
    }
    toast(L("🚪 Device bahar kar diya", "🚪 Device signed out"));
    box.innerHTML = await loginHistoryHtml(userId); wireLoginHistory(box, userId);
  });
}
/** fill a box with the list (profile window) */
export async function fillLogins(box, userId) {
  if (!box) return;
  box.innerHTML = `<div class="mu" style="padding:8px 0">${L("Login record aa raha hai…", "Loading the login record…")}</div>`;
  try { box.innerHTML = await loginHistoryHtml(userId); wireLoginHistory(box, userId); }
  catch (e) { box.innerHTML = `<div class="mu">${h(e.message || L("Load nahi hua", "Couldn't load"))}</div>`; }
}
/** Admins: someone's logins in a window (Team page) */
export function openLogins(userId) {
  const m = modal({ title: `🔐 ${L("Logins", "Logins")} · ${userName(userId)}`, wide: true, body: `<div id="lgBox"></div>` });
  fillLogins($("#lgBox", m), userId);
}

// ---------------------------------------------------------------- signed out from another device / by an Admin
// the database already refuses an ended session; here the app notices (every minute, and as soon as the
// phone / tab comes back to the front) and logs itself out with a clear message
let watching = false, checking = false;
export function watchSession(onKicked) {
  if (watching) return; watching = true;
  const check = async () => {
    if (checking || document.hidden || !S.me) return; checking = true;
    try { const { data, error } = await sb.rpc("session_alive"); if (!error && data === false) { watching = false; onKicked(); } }
    catch { /* offline — try again later */ } finally { checking = false; }
  };
  setInterval(check, 60e3);
  // 2 s later: the page the person opens first gets its data first (an ended session gets nothing from the database anyway)
  const soon = () => { if (!document.hidden) setTimeout(check, 2000); };
  document.addEventListener("visibilitychange", soon);
  addEventListener("focus", soon);
}
export const KICK_KEY = "crm_kicked";
