// =====================================================================
//  Phone notifications (Web Push)
//  The installed app (or Chrome on Android) shows a notification when a
//  support ticket is given to this person — like any other phone app, even
//  when the app is closed or the person is logged out. Only the assignee
//  gets it. One-time setup per phone: open the app, log in, "Turn on".
// =====================================================================
import { sb, S, h, toast, busy, isMgr, callFn, HOOK } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s);
export const pushOk = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isPhone = () => isIOS() || /android|mobile/i.test(navigator.userAgent);
export const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const bytes = (s) => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); s += "=".repeat((4 - (s.length % 4)) % 4); return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
const sameKey = (a, b) => { if (!a || !b) return false; const x = new Uint8Array(a); return x.length === b.length && x.every((v, i) => v === b[i]); };
const device = () => {
  const u = navigator.userAgent;
  const os = /android/i.test(u) ? "Android" : isIOS() ? "iPhone" : /windows/i.test(u) ? "Windows" : /mac os/i.test(u) ? "Mac" : /linux/i.test(u) ? "Linux" : "Device";
  const br = /edg\//i.test(u) ? "Edge" : /samsungbrowser/i.test(u) ? "Samsung" : /firefox|fxios/i.test(u) ? "Firefox" : /opr\//i.test(u) ? "Opera"
    : /chrome|crios/i.test(u) ? "Chrome" : /safari/i.test(u) ? "Safari" : "Browser";
  return `${os} · ${br}${standalone() ? " app" : ""}`;
};
const reg = async () => (pushOk() ? (await navigator.serviceWorker.getRegistration().catch(() => null)) || null : null);

export async function pushState() {
  const r = await reg();
  const sub = r ? await r.pushManager.getSubscription().catch(() => null) : null;
  return { ok: pushOk() && !!r, perm: pushOk() ? Notification.permission : "unsupported", sub };
}
async function save(sub) {
  const j = sub.toJSON();
  const { error } = await sb.rpc("push_subscribe", { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: device() });
  if (error) throw error;
  // tie it to this device (the same id the login record keeps) → "Bahar karo" on this device also stops its notifications
  let key = null;
  try {
    key = localStorage.getItem("crm_dev");
    if (!key) { key = (crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).replace(/-/g, "").slice(0, 24); localStorage.setItem("crm_dev", key); }
  } catch { /* storage blocked */ }
  if (key) await sb.rpc("push_link", { p_endpoint: j.endpoint, p_key: key }).then(() => {}, () => {});
}
export async function enablePush() {
  if (!pushOk()) throw new Error(L("Is browser mein phone notification nahi chalte — Android par Chrome, iPhone par Home Screen wala app use karo",
    "This browser can't show phone notifications — use Chrome on Android, or the Home Screen app on iPhone"));
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error(L("Notification ki permission nahi mili — phone Settings → Apps → Genesis Nova / Chrome → Notifications ON karo",
    "Notifications are blocked — phone Settings → Apps → Genesis Nova / Chrome → turn Notifications on"));
  const r = await navigator.serviceWorker.ready;
  const { key } = await callFn("push-send", { action: "key" });
  if (!key) throw new Error(L("Push key nahi mili", "Push key not found"));
  const k = bytes(key);
  let sub = await r.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, k)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  sub ||= await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  await save(sub);
  return sub;
}
export async function disablePush() {
  const { sub } = await pushState();
  if (!sub) return;
  await sb.rpc("push_unsubscribe", { p_endpoint: sub.endpoint });
  await sub.unsubscribe().catch(() => {});
}
// after every login: this phone follows whoever is logged in now
export async function pushResync() {
  try { const { sub, perm } = await pushState(); if (sub && perm === "granted") await save(sub); } catch { /* offline etc. */ }
}

// ---------------------------------------------------------------- the card (Support page + profile)
export async function pushCard(box) {
  if (!box) return;
  const [st, { data: subs }] = await Promise.all([pushState(), sb.from("push_subs").select("id, user_id, device, ok_at, created_at").order("created_at", { ascending: false })]);
  const ios = isIOS(), inApp = standalone(), on = !!st.sub && st.perm === "granted";
  const mine = (subs || []).filter((d) => d.user_id === S.me.id);
  let btns = "", note = "";
  if (on) btns = `<button class="btn sm" data-pa="test">${L("Test bhejo", "Send test")}</button><button class="btn sm ghost" data-pa="off">${L("Band karo", "Turn off")}</button>`;
  else if (ios && !inApp) note = `<ol><li>${L("iPhone par <b>Safari</b> mein ye CRM kholo", "On iPhone open this CRM in <b>Safari</b>")}</li>
      <li>${L("Neeche <b>Share ⬆️</b> → <b>Add to Home Screen</b> → Add", "Tap <b>Share ⬆️</b> → <b>Add to Home Screen</b> → Add")}</li>
      <li>${L("Home Screen par <b>Genesis Nova</b> app kholo → login → yahan <b>Notification ON karo</b>", "Open the <b>Genesis Nova</b> app from the Home Screen → log in → <b>Turn on notifications</b> here")}</li></ol>`;
  else if (!pushOk()) note = `<p class="mu" style="margin:6px 0 0;font-size:12.5px">${L("Is browser mein notification nahi chalte. Android par <b>Chrome</b> mein kholo.", "This browser can't show notifications. On Android, open it in <b>Chrome</b>.")}</p>`;
  else if (st.perm === "denied") note = `<p class="mu" style="margin:6px 0 0;font-size:12.5px">⛔ ${L("Is phone par notifications block hain: phone <b>Settings → Apps → Genesis Nova (ya Chrome) → Notifications → ON</b>, phir ye page dobara kholo.", "Notifications are blocked on this device: phone <b>Settings → Apps → Genesis Nova (or Chrome) → Notifications → On</b>, then reopen this page.")}</p>`;
  else if (!st.ok) note = `<p class="mu" style="margin:6px 0 0;font-size:12.5px">${L("App abhi load ho raha hai — page ek baar reload karo.", "The app is still loading — reload the page once.")}</p>`;
  else btns = `<button class="btn sm primary" data-pa="on">${L("ON karo", "Turn on")}</button>`;
  if (!on && !inApp && HOOK.canInstall?.()) btns += `<button class="btn sm" data-pa="install">${L("App install karo", "Install app")}</button>`;
  if (!on && !inApp && !ios && isPhone() && !HOOK.canInstall?.() && pushOk())
    note += `<p class="mu" style="margin:6px 0 0;font-size:12.5px">📲 ${L("App ki tarah ke liye: Chrome menu <b>⋮ → Add to Home screen / Install app</b>.", "To use it like an app: Chrome menu <b>⋮ → Add to Home screen / Install app</b>.")}</p>`;
  let team = "", teamSum = "";
  if (isMgr()) {
    const by = new Map(); (subs || []).forEach((d) => by.set(d.user_id, (by.get(d.user_id) || 0) + 1));
    const act = (S.team || []).filter((u) => u.active);
    const yes = act.filter((u) => by.has(u.id)), no = act.filter((u) => !by.has(u.id));
    teamSum = L(`Team ${yes.length}/${act.length} ON`, `Team ${yes.length}/${act.length} on`);
    team = `<div class="devs"><b>${L("ON", "On")}:</b> ${yes.length ? yes.map((u) => `${h(u.full_name)} (${by.get(u.id)})`).join(", ") : "—"}</div>`
      + (no.length ? `<div class="devs"><b>${L("Abhi nahi", "Not yet")}:</b> ${no.map((u) => h(u.full_name)).join(", ")}</div>` : "");
  }
  const devSum = mine.length ? mine.map((d) => h(d.device || "Device")).join(", ") : "";
  const more = [devSum, teamSum].filter(Boolean).join(" · ");
  const why = L("Bell mein aane wale aapke notification (ticket, lock request, naye device se login, reminders) phone par bhi — app band ho tab bhi. Sirf aapke. Device logout = band.",
    "Your bell alerts (tickets, lock requests, new-device logins, reminders) also reach your phone, even with the app closed. Only yours. Signing a device out stops them.");
  box.innerHTML = `<div class="card set-row pushcard">
    <div class="sr-main"><div class="sr-t">${L("Phone notification", "Phone notifications")}
        <span class="sr-st ${on ? "on" : ""}"><i></i>${on ? L("Is device par ON", "On for this device") : L("Is device par OFF", "Off on this device")}</span></div>
      <div class="sr-d" title="${h(why)}">${L("Bell ke alerts phone par, app band ho tab bhi.", "Bell alerts on your phone, even with the app closed.")}${isMgr() ? " " + L("5:50 pm ka day summary bhi.", "Includes the 5:50 pm day summary.") : ""}</div></div>
    <div class="sr-act">${btns}</div>
    ${note ? `<div class="sr-note">${note}</div>` : ""}
    ${more ? `<details class="sr-more"><summary>${more}</summary>
      ${mine.length ? `<div class="devs"><b>${L("Aapke devices", "Your devices")}:</b> ${mine.map((d) => `${h(d.device || "Device")}${d.ok_at ? " ✔" : ""}`).join(" · ")}</div>` : ""}${team}
      <div class="devs">${h(why)}</div></details>` : ""}</div>`;
  box.querySelectorAll("[data-pa]").forEach((b) => b.onclick = (e) => busy(e.target, async () => {
    const a = b.dataset.pa;
    if (a === "on") { await enablePush(); toast(L("🔔 Notification ON — ek test bhej rahe hain…", "🔔 Notifications on — sending a test…")); await test(); }
    if (a === "test") await test();
    if (a === "off") { await disablePush(); toast(L("Is phone par notification band", "Notifications off on this device")); }
    if (a === "install") { await HOOK.install?.(); }
    pushCard(box);
  }));
}
async function test() {
  const r = await callFn("push-send", { action: "test" });
  if (r?.sent > 0) toast(L(`🔔 Test bheja (${r.sent} device) — 2-3 second mein phone par aayega`, `🔔 Test sent (${r.sent} device${r.sent > 1 ? "s" : ""}) — it should show in 2-3 seconds`));
  else toast(L("Test nahi gaya — Notification dobara ON karo", "The test didn't go out — turn notifications on again") + (r?.error ? ` (${r.error})` : ""), true);
}
