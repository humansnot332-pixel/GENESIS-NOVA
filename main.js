// =====================================================================
//  Genesis CRM — app shell, router and all screens
// =====================================================================
import {
  sb, S, STATUSES, STATUS, OPEN_STATUSES, CATEGORIES, RFQ_STATUSES, ROLE, roleLabel, SOURCES, OUTCOMES, OUTCOME, isAdmin, isMgr, bossOf, mayEdit, h, inr, inrShort, num, ago, dt, dOnly, telHref, statusBadge, rfqBadge, userName, online, followBadge, toLocalInput, ic, toast, fail, modal, closeModal, askClose, confirmBox, formData, busy, toCSV, download, parseCSV, loadTeam, assignable, toastAction, friendly, netDown, HOOK, lockOf, canWork, ownsLead, activeLines, myLine, lockBadge, claim, claimFailMsg, claimOkMsg, lockHistoryHtml, maskPhone, maskEmail,
} from "./core.js";
import { copyText, copyNote, srchOr, quoteHits, onlyIds, srchBox, wireSrch, srchFilter } from "./core.js";

import * as FX from "./fx.js";
import { applyFestUi, festUiNow, festHeroHtml, wireFestHero, festLoginHtml, wireFestLogin } from "./festui.js";
import * as AV from "./avatars.js";
import * as LG from "./logins.js";
import * as SF from "./safety.js";
import { showOff, clearOff, onOffSignOut } from "./appoff.js";
import {
  openComposer, ensureWork, viewInbox, viewTemplates, viewRequests, askRelease, releasedMsg, dropsUsed, toggleNotifications, requestAccess, pitchLine, startOutlookAutoSync, outlookForget, outlookPause, openChip, draftTag, gmailSetup,
} from "./comms.js";
import {
  viewProducts, viewRenewals, viewOrders, viewSupport, viewDaily, viewDuplicates, leadPanel, leadPanelData, ticketForm, ticketView, renewalForm, orderForm,
} from "./biz.js";
import { CONFIG } from "./config.js";
import { SCRIPTS, SCRIPTS_EN } from "./data.js";
import { L, isEn, getLang, setLang, tr } from "./i18n.js";


import { dateState, dateRange, dateActive, dateBarHtml, wireDateBar, applyDates } from "./datebar.js";

import {
  pushResync,
} from "./push.js";
import { productPicker } from "./lprod.js";

// loaded when first needed (keeps the first load small)
const OBF = () => import("./obf.js"), VPO = () => import("./vpo.js");
const $ = (s, r = document) => r.querySelector(s);
// ---------- brand ----------
const APP = "Genesis Nova";
const STAR = `<svg viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="nvg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5eead4"/><stop offset=".6" stop-color="#7cc4ff"/><stop offset="1" stop-color="#fbbf24"/></linearGradient></defs><path fill="url(#nvg)" d="M16 1.5c1.1 7.4 3.4 11.6 14.5 14.5C19.4 18.9 17.1 23.1 16 30.5 14.9 23.1 12.6 18.9 1.5 16 12.6 13.1 14.9 8.9 16 1.5z"/></svg>`;
// the name as a logo: the O of NOVA is a ring with the star inside (login page + sidebar)
const WORD = `<span aria-hidden="true">GENESIS</span> <span class="nw" aria-hidden="true">N<svg class="nring" viewBox="0 0 80 80"><circle cx="40" cy="40" r="34"/><g transform="translate(40 40) scale(1.300) translate(-16 -16)"><path class="nstar" d="M16 1.5c1.1 7.4 3.4 11.6 14.5 14.5C19.4 18.9 17.1 23.1 16 30.5 14.9 23.1 12.6 18.9 1.5 16 12.6 13.1 14.9 8.9 16 1.5z"/></g></svg>VA</span>`;
const TAGLINES = ["From first call to final invoice.", "Smart IT. Smarter sales.", "Every lead. Every device. One place.", "Powering the people who power IT."];
const FX_NAMES = { supernova: "Supernova (real video)", network: "Live IT network", circuit: "Circuit board", globe: "Connected globe", server: "Data centre fly-through", radar: "Security radar", laptop: "Exploded laptop", hex: "Hex mesh", fiber: "Fiber optic" };
const EYE = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
let fx = null;
const brandCache = () => { try { return JSON.parse(localStorage.getItem("crm_brand") || "{}"); } catch { return {}; } };
// ---------- PWA: installable app (only on https; never during local tests) ----------
let installEvt = null;
if ("serviceWorker" in navigator && location.protocol === "https:") {
  const hadSW = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => {
    r.update().catch(() => {});
    // a tab left open for hours / the installed phone app: look for a new version every 10 min
    // and whenever the app comes back to the front (at most once a minute)
    let last = Date.now();
    const check = () => { if (Date.now() - last > 60e3) { last = Date.now(); r.update().catch(() => {}); } };
    setInterval(() => { last = 0; check(); }, 10 * 60e3);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    addEventListener("focus", check);
  }).catch(() => {});
  // a new version was deployed → load it (now if the user is idle, else ask + on the next page change)
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadSW) return;
    const busyNow = () => document.querySelector("[data-modal], .drawer") || document.activeElement?.matches("input, textarea, select");
    if (!busyNow()) return location.reload();
    toastAction(L("🔄 CRM ka naya version aa gaya", "🔄 A new version of the CRM is ready"), L("Abhi reload", "Reload now"), () => location.reload(), 60000);
    addEventListener("hashchange", () => location.reload(), { once: true });
  });
  // a phone notification was tapped while the app is open → go to that ticket
  navigator.serviceWorker.addEventListener("message", (e) => { const hsh = e.data?.type === "open" && String(e.data.hash || ""); if (hsh && /^#\/[a-z]/.test(hsh)) location.hash = hsh; });
}
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; const b = document.getElementById("installBtn"); if (b) b.hidden = false; });
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = $("#root");

// ---------------------------------------------------------------------
//  Theme
// ---------------------------------------------------------------------
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
}
try { applyTheme(localStorage.getItem("crm_theme")); } catch { /* storage blocked */ }
const isDark = () => document.documentElement.dataset.theme === "dark" ||
  (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
function toggleTheme() {
  const t = isDark() ? "light" : "dark"; applyTheme(t);
  try { localStorage.setItem("crm_theme", t); } catch { /* ignore */ }
  for (const b of [$("#themeBtn"), $("#themeBtn2")]) if (b) b.innerHTML = ic(isDark() ? "sun" : "moon");
}

// ---------------------------------------------------------------------
//  Auth screens
// ---------------------------------------------------------------------
let loginMode = "login";
let recovering = false;      // came from the "forgot password" mail: first the new password, nothing may be drawn over that form
const MFA = () => import("./mfa.js");      // 2-step login (migration 256): loads only for those who use it
/** the password was right but this login may not come in yet: the code page / the set-up page */
async function stepScreen(state, session) {
  if (state === "ok") return start();
  const M = await MFA();
  S.me = null; renderLogin("step", "", M.stepHtml(state));
  M.wireStep(state, { session, done: (st) => (st === "ok" ? (fx?.surge(), start()) : stepScreen(st, session)), out: () => { olWipe = true; sb.auth.signOut({ scope: "local" }).then(() => renderLogin(), () => renderLogin()); } });
}
const langSwitch = () => `<div class="langsw" role="group" aria-label="Language"><button type="button" class="${isEn() ? "on" : ""}" data-act="lang" data-v="en" aria-label="English"><span class="lw">English</span><span class="lsh">EN</span></button><button type="button" class="${isEn() ? "" : "on"}" data-act="lang" data-v="hinglish" aria-label="Hinglish"><span class="lw">Hinglish</span><span class="lsh">HI</span></button></div>`;
function renderLogin(mode = "login", msg = "", step = "") {
  loginMode = mode;
  stopApp();
  const bc = brandCache(), tag = bc.tagline || TAGLINES[0], small = matchMedia("(max-width: 860px)").matches;
  let scene = bc.login_scene || "supernova";
  root.innerHTML = `
  <div class="auth nova-auth${scene === "supernova" ? " nv-sky" : ""}">
    <div class="auth-sky" aria-hidden="true"><video muted loop playsinline disablepictureinpicture tabindex="-1" ${scene === "supernova" ? `poster="login/nova${small ? "-m" : ""}.webp"` : ""}></video></div>
    <div class="auth-art">
      <canvas id="authFx" aria-hidden="true"></canvas>
      <div class="auth-brand">
        <span class="eyebrow">Genesis Infoserve</span>
        <h1 class="nword" aria-label="Genesis Nova">${WORD}</h1>
        <p class="ntag" id="authTag">${h(tag)}</p>
        ${festLoginHtml()}
        <p class="nsub">${L("Leads, RFQs, quotations, orders aur support — poori Genesis team ka ek workspace.", "Leads, RFQs, quotations, orders and support — one workspace for the whole Genesis team.")}</p>
      </div>
      <small class="auth-copy">© ${new Date().getFullYear()} Genesis Infoserve Pvt. Ltd.</small>
    </div>
    <div class="auth-form"><div class="auth-lang">${langSwitch()}</div>
      ${mode === "step" ? step : mode === "login" ? `
      <form id="loginF" autocomplete="on">
        <h1>${L("Welcome back", "Welcome back")}</h1><p class="mu">${L("Apne office account se login karo.", "Sign in with your office account.")}</p>
        <label class="f" for="em">Email</label><input class="input" id="em" type="email" autocomplete="username" required maxlength="200">
        <label class="f" for="pw">Password</label><div class="pwf"><input class="input" id="pw" type="password" autocomplete="current-password" required maxlength="72"><button type="button" class="eye" id="eye" aria-label="Show password">${EYE}</button></div>
        <div class="err" id="err">${h(msg)}</div>
        <button class="btn primary nova-btn"><span>${L("Login karo", "Sign in")}</span></button>
        <p class="auth-links"><a href="#" id="forgot">${L("Password bhool gaye?", "Forgot password?")}</a></p>
        <p class="secure">🔒 ${L("Encrypted login · sirf Genesis team ke liye", "Encrypted sign-in · Genesis team only")}</p>
      </form>` : mode === "forgot" ? `
      <form id="forgotF">
        <h1>Password reset</h1><p class="mu">Email daalo — reset link bhejenge.</p>
        <label class="f" for="em">Email</label><input class="input" id="em" type="email" required>
        <div class="err" id="err">${h(msg)}</div>
        <button class="btn primary nova-btn"><span>Reset link bhejo</span></button>
        <p style="text-align:center;margin-top:14px"><a href="#" id="back">← Login</a></p>
      </form>` : `
      <form id="newPwF">
        <h1>Naya password</h1><p class="mu">Kam se kam 10 characters, letters + number.</p>
        <label class="f" for="pw">New password</label><input class="input" id="pw" type="password" autocomplete="new-password" required minlength="10">
        <label class="f" for="pw2">Confirm</label><input class="input" id="pw2" type="password" autocomplete="new-password" required>
        <div id="pw3w" hidden><label class="f" for="pw3">${L("Phone ka code (2-step)", "Code from your phone (2-step)")}</label><input class="input tf-code" id="pw3" inputmode="numeric" autocomplete="one-time-code" maxlength="7"></div>
        <div class="err" id="err">${h(msg)}</div>
        <button class="btn primary nova-btn"><span>Save password</span></button>
      </form>`}
    </div>
  </div>`;
  const err = (m) => { $("#err").textContent = m; };
  fx?.stop(); fx = null;
  wireFestLogin(root);                    // festival days: a festive line + a few particles on the login art
  // the background: the supernova video, or one of the drawn animations (Company settings → Login screen)
  const box = $(".nova-auth"), setScene = (m) => {
    scene = m; fx?.stop(true); fx = null; box.classList.toggle("nv-sky", m === "supernova");
    import("./login-fx.js").then((M) => {
      if (!box.isConnected || fx || scene !== m) return;
      try { fx = m === "supernova" ? M.startLoginVideo(box.querySelector(".auth-sky video")) : M.startLoginFx($("#authFx"), m); } catch { /* old browser: a still background */ }
    }).catch(() => {});
  };
  setScene(scene);
  (brandP ||= sb.rpc("public_branding").then((r) => r, () => ({}))).then(({ data }) => {
    if (!data) return;
    try { localStorage.setItem("crm_brand", JSON.stringify(data)); } catch { /* ignore */ }
    if (box.isConnected && data.login_scene && data.login_scene !== scene) setScene(data.login_scene);
    const t = $("#authTag"); if (t && data.tagline) t.textContent = data.tagline;
  }, () => {});
  $("#eye")?.addEventListener("click", () => { const p = $("#pw"); p.type = p.type === "password" ? "text" : "password"; });
  $("#loginF")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const k = "crm_lock", lock = JSON.parse(sessionStorage.getItem(k) || '{"n":0,"t":0}');
    if (Date.now() < lock.t) return err(L(`Bahut galat attempts. ${Math.ceil((lock.t - Date.now()) / 1000)} sec ruko.`, `Too many wrong attempts. Wait ${Math.ceil((lock.t - Date.now()) / 1000)} seconds.`));
    const b = e.submitter; b.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: $("#em").value.trim(), password: $("#pw").value });
    b.disabled = false;
    if (error) {
      lock.n++; if (lock.n >= 5) { lock.t = Date.now() + 60e3 * Math.min(10, lock.n - 4); }
      sessionStorage.setItem(k, JSON.stringify(lock));
      return err(/invalid/i.test(error.message) ? "Email ya password galat hai" : error.message);
    }
    sessionStorage.removeItem(k);
    fx?.surge();
  });
  $("#forgot")?.addEventListener("click", (e) => { e.preventDefault(); renderLogin("forgot"); });
  $("#back")?.addEventListener("click", (e) => { e.preventDefault(); renderLogin(); });
  $("#forgotF")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await sb.auth.resetPasswordForEmail($("#em").value.trim(), { redirectTo: location.origin + location.pathname });
    err(""); $("#forgotF").innerHTML = `<h1>Email check karo</h1><p class="mu">Agar ye email registered hai to reset link aa jayega.</p><p><a href="#" id="back">← Login</a></p>`;
    $("#back").onclick = (ev) => { ev.preventDefault(); renderLogin(); };
  });
  $("#newPwF")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const p = $("#pw").value;
    if (p !== $("#pw2").value) return err("Dono password same nahi hain");
    if (p.length < 10 || !/[a-z]/i.test(p) || !/\d/.test(p)) return err("10+ characters, letters aur number dono");
    if (!$("#pw3w").hidden) { try { await (await MFA()).stepUp($("#pw3").value); } catch (x) { return err(x.message); } }
    const { error } = await sb.auth.updateUser({ password: p });
    if (error && (await MFA()).needsCode(error)) { $("#pw3w").hidden = false; $("#pw3").focus(); return err(L("Is account par 2-step login hai — phone ka code bhi daalo", "This account has 2-step login — enter the code from your phone too")); }
    if (error) return err(error.message);
    recovering = false; toast("Password update ho gaya ✔"); history.replaceState(null, "", location.pathname); start();
  });
}

function renderPending() {
  stopApp();
  root.innerHTML = `<div class="auth-form" style="min-height:100vh"><div style="max-width:420px;text-align:center">
    <div class="logo" style="margin:auto">G</div><h1>Account activate nahi hai</h1>
    <p class="mu">Aapka login ban gaya hai, par Admin ne abhi tak access nahi diya. Admin se bolo Team page se aapko activate kare.</p>
    <button class="btn" id="lo">${ic("logout")} Logout</button></div></div>`;
  $("#lo").onclick = () => { olWipe = true; sb.auth.signOut({ scope: "local" }); };
}

// ---------------------------------------------------------------------
//  App lifecycle
// ---------------------------------------------------------------------
let timers = [], channels = [], liveKey = "", started = false;
let bootRest = null;   // team + settings, asked for together with my profile (one round trip instead of three)
// ⚡ instant start: the app is drawn from this device's last copy (me, team, settings — kept for the offline start)
//   while the fresh copy loads; when the fresh copy changes what the page shows, it is drawn again
let earlyBoot = null, earlyUid = null;
const bootSig = (m, st) => JSON.stringify([m?.role, m?.active, m?.pages, m?.team_id, m?.categories, m?.designation, m?.full_name,
  Object.keys(st || {}).sort().map((k) => [k, st[k]])]);
const teamAndSettings = () => Promise.all([loadTeam().then(() => null, (e) => e), sb.from("settings").select("key, value").neq("key", "company_seal")]);
// page code that loads on first use → fetched + compiled in the background once the app is idle (not run)
let warmed = false;
function warmPages() {
  if (warmed) return; warmed = true;
  const go = () => ["pg-quotes.js", "pg-profile.js", "find.js", "obf.js", "vpo.js", "rte.js", "qcheck.js", "qpick.js", "attendance.js", "rules.js", "chat.js", "welcome.js", "hr.js", "sales.js", "adsk.js", "proforma.js", "daysum.js", "teams.js", "pcard.js", ...(isMgr() ? ["pg-admin.js", "login-fx.js"] : []), ...(isAdmin() ? ["autodesk.js", "ovt.js", "tally.js", "import.js", "catimp.js", "renup.js"] : [])].forEach((f, i) => setTimeout(() => {
    const l = document.createElement("link"); l.rel = "modulepreload"; l.href = import.meta.resolve?.("./" + f) || f; document.head.appendChild(l);      // resolve → the address with this version (import map)
  }, i * 120));
  setTimeout(() => ["html2canvas.min.js", "jspdf.umd.min.js"].forEach((f) => fetch(f, { priority: "low" }).catch(() => {})), 12e3);      // the PDF libraries: once per device (sw.js keeps them)
  (window.requestIdleCallback || ((f) => setTimeout(f, 2500)))(go, { timeout: 6000 });
}
function stopApp() {
  bootRest = null; earlyBoot = null; earlyUid = null;
  timers.forEach(clearInterval); timers = []; TKA?.then((m) => m.stopTaskAlerts(), () => {}); TKA = null;
  liveOff();
  started = false; closeModal(); closeDrawer(); clearOff();
}
onOffSignOut(() => { olWipe = true; sb.auth.signOut({ scope: "local" }); });

// ---- crash safety (safety.js): the net banner + the offline start
let netOn = false;
function netWatch(offline = false) {
  if (netOn) return; netOn = true;
  SF.watchNet((ms) => {
    if (S.offline) return location.reload();               // opened from the offline copy → start properly now
    toast(L("✔ Connection wapas aa gaya", "✔ Back online"));
    if (ms > 3000) softRefresh(0);
  });
}
function startOffline(b) {
  S.offline = true; started = true;
  S.me = b.me; S.team = b.team || []; S.teamById = new Map(S.team.map((u) => [u.id, u]));
  S.teams = b.teams || []; S.teamsById = new Map(S.teams.map((t) => [t.id, t]));
  S.settings = b.settings || {};
  renderShell();
  route();
  showOff();
  netWatch(true);
  dispatchEvent(new CustomEvent("crm:net", { detail: { down: true } }));
}
let brandP = null; // the login screen can draw twice at boot → ask for the branding once
const ME_COLS = "id, email, full_name, role, active, daily_target, categories, phone, designation, signature, sig_style, mail_provider, outlook_on, lang, last_seen, pages, mail_webapp, tour_done_at, team_id, whatsapp, birthday, location, about, avatar_at, anim_avatar, reports_to, hod_id, joined_on, welcome_note, sig_intro, sig_sound, sig_note, sig_hl, intro_at, sig_card";
async function start() {
  fx?.stop(); fx = null;
  const { data: { session } } = await sb.auth.getSession();
  if (recovering) return;
  if (!session) return renderLogin();
  S.session = session;
  // 2-step login: has this login done its second step (or is this a remembered device)? Only for those who switched it on
  if (!started && session.user?.factors?.some((x) => x.status === "verified")) {
    const st = await MFA().then((M) => M.passGate(session)).catch(() => "ok");      // no answer → go on: the database still refuses everything
    if (recovering) return;
    if (st !== "ok" && st !== "ended") return stepScreen(st, session);
  }
  // my profile, the team and the settings in one round trip (they used to load one after the other);
  // a second start() running at the same time shares the same request
  if (!started && bootRest?.uid !== session.user.id) bootRest = { uid: session.user.id, p: teamAndSettings() };
  if (!started && (!/^#\/?[a-z]/.test(location.hash) || /^#\/?dashboard\b/.test(location.hash))) { try { dashPrefetch(session.user.id); } catch { /* the page asks itself */ } }
  const meP = sb.from("profiles").select(ME_COLS).eq("id", session.user.id).single();
  if (!started && earlyUid !== session.user.id) {
    earlyUid = session.user.id;
    const b = await Promise.race([SF.bootGet(session.user.id).catch(() => null), new Promise((r) => setTimeout(r, 250, null))]);
    if (!started && !recovering && b?.me?.active && b.me.id === session.user.id && Date.now() - (b.at || 0) < 3 * 864e5) {
      earlyBoot = b;
      S.me = b.me; S.team = b.team || []; S.teamById = new Map(S.team.map((u) => [u.id, u]));
      S.teams = b.teams || []; S.teamsById = new Map(S.teams.map((t) => [t.id, t]));
      S.settings = b.settings || {};
      try { renderShell(); route(); showOff(); } catch { earlyBoot = null; }
    }
  }
  const { data: me, error } = await meP;
  if (recovering) { bootRest = null; return; }
  if (error && SF.isNetErr(error)) {           // server / internet down → open from this device's offline copy
    bootRest = null;
    const b = await SF.bootGet(session.user.id);
    if (b?.me) return startOffline(b);
  }
  if (error || !me) {
    bootRest = null;
    const st = await MFA().then((M) => M.passGate(session)).catch(() => null);        // the database said no: does this login still owe a step?
    if (["code", "setup", "locked"].includes(st)) return stepScreen(st, session);
    if (st === "ended") return kicked();
    S.me = null; return renderLogin("login", "Profile load nahi hua: " + (error?.message || ""));
  }
  if (!me.active) { bootRest = null; return renderPending(); }
  S.me = me; meAt = Date.now(); // just loaded → the focus / visibility re-check can wait
  try { localStorage.setItem("crm_role_" + me.id, me.role); } catch { /* fine */ }
  // language: an explicit choice on this device wins (and is saved); otherwise follow the profile
  let chosen = null; try { chosen = localStorage.getItem("crm_lang"); } catch { /* ignore */ }
  if (chosen && chosen !== me.lang) { me.lang = getLang(); sb.from("profiles").update({ lang: me.lang }).eq("id", me.id).then(() => {}, () => {}); }
  else if (!chosen && me.lang && me.lang !== getLang()) setLang(me.lang);
  if (started) return;
  started = true;
  const rest = bootRest?.uid === me.id ? bootRest.p : teamAndSettings();
  bootRest = null;
  const [teamErr, { data: st }] = await rest;
  if (teamErr) fail(teamErr);
  S.settings = Object.fromEntries((st || []).map((r) => [r.key, r.value]));
  accessKey = JSON.stringify((st || []).filter((r) => ["erp_access", "privacy"].includes(r.key)).sort((a, b) => a.key.localeCompare(b.key)));
  // drawn already from this device's copy and nothing the page shows has changed → keep it (no second load)
  const same = earlyBoot && bootSig(earlyBoot.me, earlyBoot.settings) === bootSig(me, S.settings);
  earlyBoot = null;
  if (!same) { renderShell(); route(); }
  showOff();                                                             // switched off in the Developer Panel?
  SF.bootSave(me.id, { me, team: S.team, teams: S.teams, settings: S.settings });
  netWatch();
  setTimeout(() => started && loadAnnouncement(), 1500);
  // heartbeat: "I'm here" every minute. With the office location check on (migration 121) and an office GPS spot set,
  // a phone that isn't marked "in the office" yet today also sends its GPS fix (at most every 5 min; never again after a "no")
  let attLoc = null, gpsAt = 0, gpsNo = false;
  const gpsFix = () => new Promise((res) => {
    if (!navigator.geolocation) return res({});
    navigator.geolocation.getCurrentPosition((p) => res({ p_lat: p.coords.latitude, p_lng: p.coords.longitude, p_acc: p.coords.accuracy }),
      (e) => { if (e.code === 1) gpsNo = true; res({}); }, { enableHighAccuracy: true, timeout: 10e3, maximumAge: 120e3 });
  });
  const beat = async () => {
    let a = {};
    if (attLoc?.loc && attLoc.gps && !attLoc.in_office && !gpsNo && Date.now() - gpsAt > 300e3) { gpsAt = Date.now(); a = await gpsFix(); }
    try { const data = await reloadMe(true, a); if (data) { const first = !attLoc; attLoc = data; if (first && data.loc && data.gps && !data.in_office) setTimeout(beat, 1500); } } catch { /* next minute */ }
  };
  setTimeout(() => started && beat(), 3000);      // the page's own data first
  timers.push(setInterval(() => !document.hidden && beat(), 60e3));
  timers.push(setInterval(() => document.hidden && sb.rpc("att_ping").then(() => {}, () => {}), 240e3));
  timers.push(setInterval(() => !document.hidden && loadTeam().then(() => { updateOnline(); AV.syncAvatars().catch(() => {}); }).catch(() => {}), 600e3));      // a colleague's change comes with its live signal
  timers.push(setInterval(() => !document.hidden && refreshBadges(), 180e3));
  subscribeRealtime();
  startOutlookAutoSync();
  import("./tour.js").then((m) => m.maybeTour()).catch(() => {});      // new employee → a 1-minute guide, once
  setTimeout(launchSoon, 2500);                                          // "Introducing PC Builder" once, for those who can open it
  warmPages();
  const hrN = () => import("./hr.js").then((m) => m.hrNudge()).catch(() => {});   // My Documents: documents missing / offer to accept → menu badge
  setTimeout(hrN, 3500); timers.push(setInterval(() => !document.hidden && hrN(), 300e3));
  AV.syncAvatars().catch(() => {});
  LG.logLogin();
  { const p = TKA = import("./taskalert.js");      // ⏰ a card when my task / follow-up reaches its time
    p.then((m) => setTimeout(() => TKA === p && m.startTaskAlerts(), 2500), () => { if (TKA === p) TKA = null; }); }
  if (isMgr()) {      // 5:50 pm day summary pops up once a day on this device
    const ds = () => import("./daysum.js").then((m) => m.popupSummary()).catch(() => {});
    setTimeout(ds, 3000); timers.push(setInterval(() => !document.hidden && ds(), 60e3));
  }
  pushResync();            // this phone's notifications follow whoever is logged in now
}
HOOK.openLead = (id, o) => openLead(id, o);
HOOK.softRefresh = () => softRefresh();
HOOK.refreshBadges = () => refreshBadges();
HOOK.openRfq = (r) => rfqForm(r);
HOOK.newQuote = (q0) => quoteEditor(q0);
// Inbox → "Make ticket": the new ticket opens right away (with the mail's pictures / files)
HOOK.openTicket = (t) => ticketForm(t, (row) => row?.id && ticketView(row.id));
HOOK.go = (link) => { if (location.hash === link) route(); else location.hash = link; };

let TKA = null;       // taskalert.js, once it is loading
let olWipe = false;   // set by a deliberate logout (button / kicked out), not by the idle timer
const reportErr = SF.catchErrors(() => S.route);
sb.auth.onAuthStateChange((ev, session) => {
  if (ev === "PASSWORD_RECOVERY") { recovering = true; return renderLogin("newpw"); }
  // the Microsoft (Outlook tracking) sign-in is forgotten only on a real logout — an idle logout keeps it,
  // so people turn tracking on once in the morning, not after every coffee break (it stays tied to this CRM user)
  if (ev === "SIGNED_OUT") { if (olWipe) outlookForget(); else outlookPause(); olWipe = false; SF.wipe(); }
  if (ev === "SIGNED_OUT" || !session) {
    S.me = null;
    let kicked = false; try { kicked = sessionStorage.getItem("crm_kicked") === "1"; sessionStorage.removeItem("crm_kicked"); } catch { /* fine */ }
    return renderLogin("login", kicked ? L("🚪 Is device se aapko bahar kar diya gaya hai. Dobara login karo — aap nahi the toh password badlo.", "🚪 This device was signed out. Log in again — if that wasn't you, change your password.") : "");
  }
  if (ev === "SIGNED_IN" && !started) setTimeout(start, 0);
});

// idle auto-logout
let idleT;
const resetIdle = () => {
  clearTimeout(idleT);
  idleT = setTimeout(() => { if (S.me) { sb.auth.signOut({ scope: "local" }); toast("Inactivity ki wajah se logout"); } }, (CONFIG.IDLE_LOGOUT_MIN || 30) * 60e3);
};
["click", "keydown", "touchstart", "scroll"].forEach((e) => addEventListener(e, resetIdle, { passive: true }));
resetIdle();

// ---------------------------------------------------------------------
//  Shell
// ---------------------------------------------------------------------
const NAV = [
  ["Workspace"],
  ["dashboard", "Dashboard", "home"],
  ["today", "Aaj ki calling", "phone"],
  ["leads", "Leads", "list"],
  ["pipeline", "Pipeline", "kanban"],
  ["rfqs", "RFQs", "inbox"],
  ["inbox", "Inbox (replies)", "mail"],
  ["chat", "Team Chat", "chat", () => !!S.me],
  ["tasks", "Follow-ups & tasks", "check"],
  ["quotes", "Quotations", "file"],
  ["pcbuild", "PC Builder", "cpu"],
  ["obf", "OBF (order booking)", "check"],
  ["orders", "Orders & payments", "rupee"],
  ["purchase", "Vendor POs", "tag"],
  ["renewals", "Renewals", "refresh"],
  ["autodesk", "Autodesk health", "pulse"],
  ["support", "Support tickets", "tool"],
  ["products", "Products & prices", "tag"],
  ["templates", "Email / WA templates", "copy"],
  ["requests", "Locks & requests", "shield"],
  ["Insights"],
  ["reports", "Reports", "chart"],
  ["sales", "Customer sales", "rupee"],
  ["daily", "Daily report", "clock"],
  ["attendance", "Attendance", "calendar"],
  ["team", "Team", "users", () => !!S.me && !isAdmin()],            // employees: the team directory, under Insights
  ["myfile", "My Documents", "folder", () => !!S.me],
  ["hr", "People Desk", "briefcase"],
  ["Admin", () => isMgr()],
  ["team", "Team", "users", () => isAdmin()],                       // Admins: manage people, in the Admin section
  ["automation", "Automation", "bot", () => isMgr()],
  ["company", "Company settings", "file", () => isMgr()],
  ["import", "Data import", "upload", () => isMgr()],
  ["duplicates", "Duplicate cleaner", "merge", () => isMgr()],
  ["audit", "Audit log", "shield", () => isAdmin()],
];
const TITLES = Object.fromEntries(NAV.filter((n) => n.length >= 3 && typeof n[1] === "string").map((n) => [n[0], n[1]]));

// ---- page access: which menu pages a person can open ----
// pages any role can be given (the Admin section stays tied to the role)
const PAGEABLE = NAV.filter((n) => n.length >= 3 && typeof n[1] === "string" && !n[3]).map((n) => n[0]);
// default when an Admin hasn't picked pages for someone (profiles.pages is null)
const ROLE_PAGES = {
  telecaller: ["dashboard", "today", "leads", "tasks", "quotes", "obf", "templates", "requests", "inbox", "daily", "attendance"],
  presales: ["dashboard", "today", "leads", "rfqs", "inbox", "tasks", "quotes", "obf", "support", "products", "templates", "requests", "daily", "attendance"],
  // back office: order booking → orders / payments → vendor POs → renewals / support (no calling, no lead pool)
  backend: ["dashboard", "inbox", "tasks", "quotes", "obf", "orders", "purchase", "renewals", "support", "products", "templates", "sales", "autodesk", "daily", "attendance"],
  // HR: attendance admin for everyone (leaves, tickets, payroll, holidays) — no sales data
  hr: ["dashboard", "inbox", "tasks", "daily", "attendance", "hr"],
  sales: ["dashboard", "today", "leads", "pipeline", "rfqs", "inbox", "tasks", "quotes", "obf", "orders", "purchase", "renewals", "support", "products", "templates", "requests", "reports", "sales", "autodesk", "daily", "attendance"],
};
// People Desk (HR files, salaries) only when given: by default only Admins and the HR role
// pages only given by hand (Team → pages): People Desk, and PC Builder (the owner ticks who gets it)
const BY_HAND = ["hr", "pcbuild"];
const rolePages = (role) => (role === "admin" ? PAGEABLE : ROLE_PAGES[role] || PAGEABLE.filter((p) => !BY_HAND.includes(p)));
function canSee(r) {
  if (r === "rules") r = "attendance"; // Office Rules is a tab of Attendance (old #/rules links)
  if (!PAGEABLE.includes(r) || isAdmin()) return true;
  return (S.me?.pages || rolePages(S.me?.role)).includes(r);
}
const firstPage = () => PAGEABLE.find(canSee) || "dashboard";
HOOK.canSee = (r) => canSee(r);
const launchSoon = () => import("./launch.js").then((m) => m.maybeLaunch(canSee)).catch(() => {});
// a page can sit in the menu more than once (Team: Admin section for Admins, Insights for everyone else) — open if any entry allows it
const navOk = (r) => { const its = NAV.filter((n) => n[0] === r); return !its.length || its.some((n) => !n[3] || n[3]()); };

const navHtml = () => NAV.map((n) => {
          if (n.length <= 2 && typeof n[0] === "string" && !n[2]) return (n[1] && !n[1]()) ? "" : `<div class="nav-h">${h(n[0])}</div>`;
          if (n[3] && !n[3]()) return "";
          if (!canSee(n[0])) return "";
          return `<a href="#/${n[0]}" data-r="${n[0]}">${ic(n[2])}<span>${h(n[1])}</span>${n[0] === "rfqs" ? '<span class="badge info" id="rfqBadge" hidden></span>' : ""}${n[0] === "chat" ? '<span class="badge acc" id="chatBadge" hidden></span>' : ""}${n[0] === "today" ? '<span class="badge warn" id="dueBadge" hidden></span>' : ""}${n[0] === "inbox" ? '<span class="badge acc" id="inboxBadge" hidden></span>' : ""}${n[0] === "requests" ? '<span class="badge warn" id="reqBadge" hidden></span>' : ""}${n[0] === "support" ? '<span class="badge warn" id="tktBadge" hidden></span>' : ""}${n[0] === "renewals" ? '<span class="badge bad" id="renBadge" hidden></span>' : ""}${n[0] === "obf" ? '<span class="badge warn" id="obfBadge" hidden></span>' : ""}${n[0] === "myfile" ? '<span class="badge warn" id="hrBadge" hidden></span>' : ""}${n[0] === "hr" ? '<span class="badge warn" id="hrdBadge" hidden></span>' : ""}</a>`;
        }).join("");
function tidyNav() {
  $$(".nav .nav-h").forEach((hd) => { hd.hidden = false; const nx = hd.nextElementSibling; if (!nx || nx.classList.contains("nav-h")) hd.hidden = true; });
  $$(".nav a").forEach((a) => a.classList.toggle("on", a.dataset.r === S.route)); FX.navGlide();
}
// my own access (role / pages / target) was changed by an Admin → pick it up without a reload
let meAt = 0, meP = null;
// Admin flips "show old ERP data" / privacy → every open CRM drops its cached pages and redraws with the new access
let accessKey = null;
function accessChanged(note = true) {
  PAGE_CACHE.clear();
  import("./sales.js").then((m) => m.salesReset?.()).catch(() => {});
  if (note && !isMgr()) toast(L("🔄 Access badla — data update ho gaya", "🔄 Access changed — your data is updated"));
  softRefresh(60);
}
// v379 · one question to the server (pulse, migration 243) for all of it: "I'm here" (beat = the heartbeat's arguments), is this
// session still open, my profile / pages, the access switches, who is online. Gives back the heartbeat's answer.
async function reloadMe(force = false, beat = null) {
  if (!S.me || (!force && Date.now() - meAt < 30000)) return;
  if (meP) return meP;
  const uid = S.me.id;
  meP = (async () => {
    const { data } = await sb.rpc("pulse", { ...beat, p_beat: !!beat });
    if (!data || S.me?.id !== uid) return;
    if (data.alive === false) { kicked(); return; }
    const { me, acc } = data;
    seenNow(data.seen);
    if (acc) { const o = acc.findIndex((r) => r.key === "app_off"); S.settings.app_off = o < 0 ? null : acc.splice(o, 1)[0].value; showOff(); }
    if (acc) { const k = JSON.stringify(acc.sort((a, b) => a.key.localeCompare(b.key))); if (accessKey !== null && k !== accessKey) accessChanged(); accessKey = k; }
    if (!me) return data.beat;
    if (!me.active) { renderPending(); return; }
    const key = (x) => JSON.stringify([x.role, x.pages, x.categories, x.daily_target, x.full_name]);
    const changed = key(me) !== key(S.me);
    Object.assign(S.me, me);
    subscribeRealtime();                                                 // another role / team listens on other lines (does nothing when they are the same)
    if (!changed) return data.beat;
    await loadTeam().catch(() => {});
    const nav = $(".nav"); if (nav) { nav.innerHTML = navHtml(); tidyNav(); }
    launchSoon();                                                        // the Admin just gave a new page → its launch screen
    const rl = $(".side-foot .me small"); if (rl) rl.textContent = S.me.designation || roleLabel(S.me);
    refreshBadges();
    if (!canSee(S.route) || !navOk(S.route)) route(); else softRefresh(200);
    return data.beat;
  })().catch(() => {}).finally(() => { meP = null; meAt = Date.now(); });
  return meP;
}
// any request was refused because this login has ended → ask once, and log out here at once (not at the next minute check)
addEventListener("crm:out", () => { if (started && S.me) reloadMe(true); });
// this device was signed out (Mera profile → Logins / an Admin): the database refuses it already, here it logs itself out with a message
async function kicked() {
  try { sessionStorage.setItem(LG.KICK_KEY, "1"); } catch { /* fine */ }
  olWipe = true; await sb.auth.signOut({ scope: "local" }).catch(() => {});
  renderLogin("login", L("🚪 Is device se aapko bahar kar diya gaya hai. Dobara login karo — aap nahi the toh password badlo.", "🚪 This device was signed out. Log in again — if that wasn't you, change your password."));
}
// who is online: comes with the minute check; the Team page / Dashboard redraw (at most every 2 minutes) only when somebody came or left
let onKey = null, onAt = 0;
function seenNow(seen) {
  if (!seen) return;
  for (const [id, at] of Object.entries(seen)) { const u = S.teamById?.get(id); if (u && !(u.last_seen > at)) u.last_seen = at; }
  const k = (S.team || []).filter((u) => u.active && u.id !== S.me?.id && online(u)).map((u) => u.id).sort().join();
  if (k === onKey || Date.now() - onAt < 115e3) return;
  if (onKey !== null) updateOnline();
  onKey = k; onAt = Date.now();
}
// back in the CRM: the page the person clicks first gets its data first, these checks follow 2.5 s later (Watchtower #16: a rested
// database answered ~10 requests at once, all of them late)
const reloadMeSoon = () => { if (!document.hidden) setTimeout(() => !document.hidden && reloadMe(), 2500); };
addEventListener("visibilitychange", reloadMeSoon);
addEventListener("focus", reloadMeSoon);

function renderShell() {
  FX.initFx();
  PAGE_CACHE.clear();
  root.innerHTML = `
  <div class="app">
    <aside class="side" id="side">
      <div class="brand"><div class="logo nlogo-s">${STAR}</div><div><b class="bword" role="img" aria-label="Genesis Nova">${WORD}</b><small>by Genesis Infoserve</small></div></div>
      <nav class="nav" aria-label="Main">
        ${navHtml()}
      </nav>
      <div class="side-foot">
        <div class="me"><button type="button" class="me-btn" data-act="profile" title="${h(L("Mera profile", "My profile"))} — ${h(S.me.full_name)}${S.me.designation ? " · " + h(S.me.designation) : ""}">${AV.avatar(S.me, 36)}
            <span class="me-t"><b>${h(S.me.full_name)}</b><small>${h(S.me.designation || roleLabel(S.me))}</small></span></button>
          <button class="btn ghost icon me-theme" id="themeBtn2" data-act="theme" aria-label="Toggle theme">${ic(isDark() ? "sun" : "moon")}</button>
          <button class="btn ghost icon me-out" data-act="logout" title="Logout" aria-label="Logout">${ic("logout")}</button></div>
      </div>
    </aside>
    <div class="main">
      <div id="nprog" aria-hidden="true"></div>
      <header class="top">
        <button class="btn ghost icon menu-btn" data-act="menu" aria-label="Menu">${ic("menu")}</button>
        <h1 id="title"></h1><div class="sp"></div>
        <button class="search-btn" data-act="palette">${ic("search")}<span>${L("Kuch bhi dhoondo — lead, quotation, OBF…", "Search anything — leads, quotes, OBF…")}</span><kbd>${/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘ K" : "Ctrl K"}</kbd></button>
        <a class="lockchip" id="lockChip" href="#/requests" hidden title="${h(L("Mere active locks / limit", "My active locks / limit"))}">🔒 <b>0</b><span>/150</span><em hidden></em></a>
        <button class="btn ghost icon" data-act="history" title="${L("Undo / Recent changes (Ctrl+Z)", "Undo / Recent changes (Ctrl+Z)")}" aria-label="Undo and recent changes">${ic("history")}</button>
        <button class="btn ghost icon bell" id="bellBtn" data-act="bell" aria-label="Notifications">🔔<span class="badge bad" id="bellBadge" hidden></span></button>
        <button class="btn sm" id="installBtn" data-act="install" ${installEvt ? "" : "hidden"} title="${L("Phone / PC pe app install karo", "Install as an app on phone / PC")}">📲 ${L("App install", "Install app")}</button>
        ${langSwitch()}
        <button class="btn ghost icon" id="themeBtn" data-act="theme" aria-label="Toggle theme">${ic(isDark() ? "sun" : "moon")}</button>
        <button type="button" class="btn ghost icon top-me" data-act="profile" title="${h(L("Mera profile", "My profile"))}" aria-label="${h(L("Mera profile", "My profile"))}">${AV.avatar(S.me, 28)}</button>
      </header>
      <div id="banner"></div><div id="olBanner"></div>
      <main class="page" id="page" tabindex="-1"></main>
    </div>
  </div>`;
  tidyNav();      // hide menu headings left with no pages under them (page access)
  SF.speedWatch();           // how fast it is on this screen → Developer Panel
  applyFestUi(S.settings);   // festival days: festive colours, top-bar band + particles, sidebar art, my on/off button (festui.js)
  badgeAt = 0;               // asked by route(), right after the page
}

// festival look: my own on/off (top-bar button) redraws the Dashboard; a festival starting while the CRM is open (next morning) dresses it
document.addEventListener("festui", () => { if (S.route === "dashboard") softRefresh(0); });
addEventListener("visibilitychange", () => { if (!document.hidden && S.me && $(".app") && (festUiNow(S.settings)?.key || "") !== (document.documentElement.dataset.fest || "")) applyFestUi(S.settings); });

function updateOnline() { if (S.route === "team" || S.route === "dashboard") softRefresh(); }

// header badges: ONE server call (badge_counts) instead of seven. A plain page change (force = false) asks again only when I saved
// something since, or after a minute; changes made by others come with their live signal
let badgeAt = 0, badgeP = null;
async function refreshBadges(force = true) {
  if (!S.me) return;
  if (!force && Date.now() - badgeAt < 60e3 && !((window.__crmWriteAt || 0) > badgeAt)) return;
  if (badgeP) return badgeP;
  badgeP = (async () => {
    const { data, error } = await sb.rpc("badge_counts");
    if (error || !data) return;
    const set = (id, n) => { const b = $(id); if (b) { b.hidden = !n; b.textContent = n > 99 ? "99+" : n || ""; FX.bump(b); } };
    set("#rfqBadge", data.rfqs); set("#chatBadge", data.chat); set("#dueBadge", data.due); set("#inboxBadge", data.replies); set("#bellBadge", data.notif);
    set("#reqBadge", data.requests); set("#tktBadge", data.tickets); set("#renBadge", data.renewals); set("#obfBadge", data.obf);
    const c = $("#lockChip");
    if (c) {
      c.hidden = !data.locks && !data.expiring; c.querySelector("b").textContent = data.locks || 0; c.querySelector("span").textContent = "/" + (data.lock_max || 150);
      c.classList.toggle("hot", data.locks >= (data.lock_max || 150) * 0.9);
      const e = c.querySelector("em"); e.hidden = !data.expiring; e.textContent = "⏳" + (data.expiring || "");
      c.title = L(`${data.locks || 0} / ${data.lock_max} active locks${data.expiring ? ` · ${data.expiring} kal tak khatam` : ""}`, `${data.locks || 0} / ${data.lock_max} active locks${data.expiring ? ` · ${data.expiring} expire within 24h` : ""}`);
    }
  })().catch(() => {}).finally(() => { badgeP = null; badgeAt = Date.now(); });
  return badgeP;
}

async function loadAnnouncement() {
  const { data } = await sb.from("announcements").select("id, body, created_at, created_by").order("created_at", { ascending: false }).limit(1);
  const a = data?.[0], el = $("#banner");
  if (!el) return;
  let dismissed = ""; try { dismissed = localStorage.getItem("crm_ann") || ""; } catch { /* ignore */ }
  if (!a || dismissed === a.created_at || Date.now() - new Date(a.created_at).getTime() > 3 * 864e5) { el.innerHTML = ""; return; }
  el.innerHTML = `<div class="banner">📢 <div><b>${h(a.created_by ? userName(a.created_by) : "System")}:</b> <span ${a.created_by ? "data-raw" : ""}>${h(a.body)}</span></div><span class="right row" style="gap:6px;flex-wrap:nowrap">${isMgr() ? `<button class="btn ghost sm" data-act="delAnn" data-id="${a.id}" title="${h(L("Sab ke liye hatao", "Remove for everyone"))}">${ic("trash")} ${L("Delete", "Delete")}</button>` : ""}<button class="btn ghost sm" data-act="dismissAnn" data-v="${h(a.created_at)}" title="${h(L("Sirf mere liye chhupao", "Hide just for me"))}">Dismiss</button></span></div>`;
}

// ---------------------------------------------------------------------
//  Router
// ---------------------------------------------------------------------
const VIEWS = {};
const PAGE_CACHE = new Map();      // route → last rendered HTML (shown instantly on the next visit while fresh data loads)
function route() {
  if (!S.me) return;
  const [r, ...rest] = (location.hash.replace(/^#\/?/, "") || "dashboard").split("/");
  S.route = VIEWS[r] ? r : "dashboard";
  S.params = { id: rest[0] };
  if (!navOk(S.route)) { location.hash = "#/" + firstPage(); return; }
  if (!canSee(S.route)) { if (S.route !== firstPage() && Date.now() - (route.warned || 0) > 2000 && (route.warned = Date.now())) toast(L("Ye page aapke liye band hai — Admin se access maango", "You don't have access to this page — ask your Admin"), true); location.hash = "#/" + firstPage(); return; }
  $$(".nav a").forEach((a) => a.classList.toggle("on", a.dataset.r === S.route)); FX.navGlide();
  $("#title").textContent = TITLES[S.route] || "";
  document.title = tr(TITLES[S.route] || APP) + " · " + APP;
  $("#side")?.classList.remove("open");
  // every page gets a fresh container: a slow page that finishes late writes into its own
  // (now detached) box and can never overwrite the page the user has moved on to
  const old = $("#page"), page = old.cloneNode(false);
  if (old.dataset.r && !old.querySelector(":scope > .empty:only-child, :scope > .skel") && old.innerHTML.length < 600000) PAGE_CACHE.set(old.dataset.r, old.innerHTML);
  const cached = !S.params.id && PAGE_CACHE.get(S.route);
  page.className = "page";      // the copy must not take along a "still loading" look (faded, not clickable) of the page that was left
  page.dataset.r = S.route; page.classList.toggle("stale", !!cached);
  page.innerHTML = cached || SKELETON;
  old.replaceWith(page);
  closeDrawer();
  clearTimeout(route.bt); route.bt = setTimeout(() => { if (document.hidden) bgDirty = true; else refreshBadges(false); }, 1200);      // after the page's own data
  const bar = $("#nprog"), tok = (route.tok = (route.tok || 0) + 1);
  bar?.classList.remove("done"); bar?.classList.add("go");
  const barDone = () => { if (route.tok !== tok || !bar) return; bar.classList.replace("go", "done"); };
  // a link to one lead / quotation (notification, search, bell): open it right away, the list loads behind it
  if (S.params.id && S.route === "leads") openLead(+S.params.id);
  if (S.params.id && S.route === "quotes") ACT.quote({ dataset: { id: S.params.id } });
  // first visit since the CRM was opened: show this device's saved copy while the fresh data is on its way (slow net → no empty page)
  if (!cached && !S.params.id && SNAP_FIRST[S.route]) { const uid = S.me.id, ok = SNAP_FIRST[S.route];
    SF.snapGet(uid, S.route).then((s) => { if (!s?.html || Date.now() - s.at > 7 * 864e5 || !ok(s.html) || S.me?.id !== uid || route.tok !== tok || !page.querySelector(":scope > .skel")) return;
      page.innerHTML = s.html; page.classList.add("stale"); }).catch(() => {}); }
  SF.pageOpening();
  const rt = S.route, t0 = performance.now(), run = () => { try { return Promise.resolve(VIEWS[rt](page, false, S.params)); } catch (e) { return Promise.reject(e); } };
  run().finally(barDone).then(() => {
    page.classList.remove("stale");
    if (!page.isConnected) return;
    if (!S.offline && !netDown()) SF.slowPage(rt, performance.now() - t0, !!cached);   // > 4 s → Watchtower
    if (!cached) enterAnim(page);
    // some pages catch their own load errors and stay half empty → while the server is unreachable show the offline copy instead
    const offCheck = () => { if (page.isConnected && (netDown() || S.offline) && !page.querySelector(".sf-copy, .sf-err")) SF.pageFallback(page, rt, S.me?.id, new Error("Failed to fetch"), () => route()); };
    offCheck(); setTimeout(offCheck, 5500);
    if (!S.offline && !S.params.id) setTimeout(() => { if (page.isConnected && !netDown() && !page.querySelector(".sf-err, .sf-copy, .skel")) SF.snapSave(S.me?.id, rt, page.innerHTML); }, 3000);
    if (S.params.id && S.route === "rfqs") ACT.rfq({ dataset: { id: S.params.id } });
    if (S.params.id && S.route === "obf") OBF().then((m) => m.openObf(+S.params.id));
    if (S.params.id && S.route === "purchase") VPO().then((m) => m.openPo(+S.params.id));
  }).catch((e) => {
    page.classList.remove("stale");
    if (!SF.isNetErr(e)) { console.error(e); reportErr(e?.message || e, e?.stack); }
    if (page.isConnected) SF.pageFallback(page, rt, S.me?.id, e, () => route());
  });
}
// pages whose saved copy may be shown first: only the person's own file (Documents tab) and the RFQ inbox — no totals or lists an access change could alter
const SNAP_FIRST = { myfile: (html) => /data-tab="documents" class="on"/.test(html), rfqs: () => true };
// Back (the phone's button / the browser's arrow) with a window, drawer or photo open closes THAT, as Esc does — it doesn't change the
// page behind it. Every entry in the browser's history gets a number; landing on a smaller number = Back.
let navI = history.state?.nav || 0, navHold = 0;
const navStamp = () => { if (!history.state?.nav) history.replaceState({ ...history.state, nav: ++navI }, ""); else navI = history.state.nav; };
navStamp();
const somethingOpen = () => document.querySelector(".cfm-layer:not(.out), .chx-layer, .lbox, [data-modal], .drawer, #side.open");
addEventListener("hashchange", () => {
  if (navHold) { clearTimeout(navHold); navHold = 0; return; }        // back on the page we never left
  const from = navI, to = history.state?.nav;
  if (S.me && to && to < from && somethingOpen()) {
    navHold = setTimeout(() => { navHold = 0; navStamp(); route(); }, 700);   // couldn't return → go where Back leads
    history.go(from - to);
    if ($("#side")?.classList.contains("open")) $("#side").classList.remove("open");
    else document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    return;
  }
  navStamp(); route();
});
// shown while a page loads for the first time: grey bars in the shape of a toolbar + table
const SKELETON = `<div class="skel" aria-busy="true" aria-label="Loading"><div class="sk-bar"><i></i><i></i><i></i></div>${'<div class="sk-row"><i></i><i></i><i></i><i></i></div>'.repeat(7)}</div>`;
// cards fade up in sequence and whole-number KPIs count up — only when a page is opened
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function enterAnim(page) {
  if (reduceMotion()) return;
  page.classList.remove("enter"); void page.offsetWidth; page.classList.add("enter");
  setTimeout(() => page.classList.remove("enter"), 500);
  $$(".kpi .v", page).forEach((v) => {
    const m = v.textContent.trim().match(/^(₹?)([\d,]+)$/); if (!m) return;
    const to = +m[2].replace(/,/g, ""); if (!to || to > 1e7) return;
    const t0 = performance.now(), fmt = (n) => m[1] + n.toLocaleString("en-IN");
    const step = (t) => { const p = Math.min(1, (t - t0) / 450), e = 1 - Math.pow(1 - p, 3); v.textContent = fmt(Math.round(to * e)); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

let softT;
// re-draw the open page quickly; if the user is typing / has a popup open, try again shortly
let softTries = 0;
function softRefresh(delay = 300) {
  clearTimeout(softT);
  softT = setTimeout(() => {
    if (document.querySelector("[data-modal], .drawer") || document.activeElement?.matches("input,textarea,select")) {
      if (softTries++ < 40) softRefresh(1500);
      return;
    }
    softTries = 0;
    const page = $("#page"); if (page && VIEWS[S.route]) Promise.resolve(VIEWS[S.route](page, true)).catch(() => {});
  }, delay);
}

// ---------------------------------------------------------------------
//  Realtime
// ---------------------------------------------------------------------
// table -> pages that show it (leads, and what is only for me: ON_LIVE below)
const LIVE = {
  tasks: ["tasks", "today", "dashboard"], quotations: ["quotes", "dashboard", "daily"], products: ["products"],
  orders: ["orders"], invoices: ["orders"], payments: ["orders", "daily"], renewals: ["renewals"], tickets: ["support"],
  message_templates: ["templates"], lock_requests: ["requests"], rfqs: ["rfqs", "dashboard"],
  // v221 (migration 158): approvals that used to need a manual refresh
  att_requests: ["attendance"], att_late_asks: ["attendance"], leave_requests: ["attendance"],
  obfs: ["obf", "dashboard"], proformas: ["quotes"], purchase_orders: ["purchase"],
  emp_docs: ["hr", "myfile"], emp_letters: ["hr", "myfile"], emp_resign: ["hr", "myfile"],
};
// a deleted row fades out at once on every screen (then the page re-draws with fresh numbers)
const GONE = {
  leads: (id) => `[data-act="lead"][data-id="${id}"]`, quotations: (id) => `[data-act="quote"][data-id="${id}"]`,
  rfqs: (id) => `[data-act="rfq"][data-id="${id}"]`, invoices: (id) => `[data-iid="${id}"]`, orders: (id) => `[data-oid="${id}"]`,
  products: (id) => `[data-pid="${id}"]`, renewals: (id) => `[data-rid="${id}"]`, tickets: (id) => `[data-tid="${id}"]`,
  tasks: (id) => `[data-tdone="${id}"]`,
};
function fadeOut(row) { row.classList.add("rt-gone"); setTimeout(() => row.parentNode && row.parentNode.removeChild(row), 320); }
// a change I just made in this tab comes back over realtime ~1 s later — don't redraw a second time
const myEcho = () => Date.now() - (window.__crmWriteAt || 0) < 2500;
// ---- realtime pacing: with the whole team working, changes arrive every few seconds.
// My own change shows at once; a teammate's change redraws only what it touches; summary pages
// (dashboard, pipeline) redraw at most every 20 s; nothing runs while the tab is in the background.
let bgDirty = false, lazyT = null, lazyAt = 0, badgeT = null;
function badgesSoon(ms = 1500) {
  if (document.hidden) { bgDirty = true; return; }
  if (!badgeT) badgeT = setTimeout(() => { badgeT = null; refreshBadges(); }, ms);
}
function lazyRefresh(gap = 20000) {
  if (document.hidden) { bgDirty = true; return; }
  if (lazyT) return;
  lazyT = setTimeout(() => { lazyT = null; lazyAt = Date.now(); softRefresh(0); }, Math.max(1500, gap - (Date.now() - lazyAt)));
}
function liveRefresh(ms) { if (document.hidden) { bgDirty = true; return; } softRefresh(ms); }
const onScreen = (table, id) => id != null && !!GONE[table] && !!document.querySelector(GONE[table](id));
const BADGE_TABLES = new Set(["rfqs", "lock_requests", "tickets", "renewals", "obfs", "proformas", "att_requests", "att_late_asks", "leave_requests"]);
const SUMMARY = new Set(["dashboard", "pipeline", "daily", "reports"]);
// back to the app: redraw if something changed meanwhile — or if it was away 45 s+ (a phone / sleeping laptop drops the
// live connection, so changes made then never arrive); the redraw is one call for the open page
let hiddenAt = 0;
addEventListener("visibilitychange", () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (bgDirty || (hiddenAt && Date.now() - hiddenAt > 45e3)) { bgDirty = false; softRefresh(150); refreshBadges(); }
  hiddenAt = 0;
});
function onLive(table, routes, p) {
  if (p.eventType !== "DELETE" && myEcho()) { badgesSoon(400); return; }
  if (p.eventType === "DELETE") {
    const id = p.old?.id;
    const sel = id == null ? null : GONE[table]?.(id);
    if (sel) $$(sel).forEach((n) => {
      const row = n.tagName === "TR" || n.classList.contains("pitem") ? n : n.closest("tr, .row, .pitem") || n;
      if (!row.closest(".drawer, [data-modal]")) fadeOut(row);
    });
    const d = document.querySelector(".drawer");
    if (table === "leads" && d && id != null && +d.dataset.id === id) { closeDrawer(); toast(L("🗑 Ye lead delete ho gaya", "🗑 This lead was deleted")); }
    if (table === "quotations" && document.querySelector(`[data-modal] [data-act="delQuote"][data-id="${id}"]`)) { closeModal(); toast(L("🗑 Ye quotation delete ho gayi", "🗑 This quotation was deleted")); }
    if (table === "leads" && ["leads", "today", "pipeline", "dashboard", "tasks"].includes(S.route)) liveRefresh(450);
  }
  if (routes.includes(S.route)) { if (SUMMARY.has(S.route)) lazyRefresh(); else liveRefresh(600); }
  if (BADGE_TABLES.has(table) || table === "leads") badgesSoon();
}
// a lead / RFQ was locked or released (by anyone, anywhere) → its badge changes on this screen at once, no reload
function applyLock(entity, row) {
  if (!row?.id) return;
  const key = entity + ":" + row.id;
  $$(`[data-lock="${key}"]`).forEach((td) => { td.innerHTML = lockBadge(row); td.classList.remove("lk-flash"); void td.offsetWidth; td.classList.add("lk-flash"); });
  $$(`[data-lock-owner="${key}"]`).forEach((n) => { n.textContent = userName(row.owner_id); });
  if (entity === "lead") $$(`.kc[data-id="${row.id}"]`).forEach((c) => c.setAttribute("draggable", String(canWork(row))));
}
// someone changed their photo / intro / name → fetch the team again (one small call) and redraw the pictures — no refresh needed
let profT = null; const profIntro = new Set();
function onProfSignal(x) {
  if (!x?.id) return;
  if (x.intro) profIntro.add(x.id);
  clearTimeout(profT);
  profT = setTimeout(async () => {
    try {
      await loadTeam();
      if (x.id === S.me.id) await reloadMe();   // my other device
      if (profIntro.size) { const ids = [...profIntro]; profIntro.clear(); import("./pcard.js").then((p) => ids.forEach((i) => p.dropIntroCache(i))).catch(() => {}); }
      await AV.syncAvatars(); updateOnline();
    } catch { /* next team refresh */ }
  }, 400);
}
// v380 (migration 244) · the database itself says what changed, on private lines: "user:<me>", "staff" (everybody but HR) and "all" (those
// who see everything). A signal is only "this row of this table", sent to those who may see it; the page then asks for what it shows.
// (Before, the server looked through all changes twice a second for every open CRM — the largest load on the database.)
const ON_LIVE = {
  rfqs(p, r) {
    if (p.eventType === "INSERT") {
      if (r.id) sb.from("rfqs").select("company, product").eq("id", r.id).maybeSingle().then(({ data: x }) => x && toast(`📨 Naya RFQ: ${x.company} — ${x.product || ""}`), () => {});
      badgesSoon(300); if (["rfqs", "dashboard"].includes(S.route)) liveRefresh(300);
    } else if (r.lk) applyLock("rfq", p.new);
    onLive("rfqs", LIVE.rfqs, p);
  },
  leads(p, r) {
    const d = document.querySelector(".drawer"), upd = p.eventType === "UPDATE";
    if (upd && r.lk) applyLock("lead", p.new);      // the badge first, at once — the rest of the page follows
    if (p.eventType === "DELETE") onLive("leads", [], p);
    if (myEcho()) { badgesSoon(400); return; }     // my own change coming back: already on screen
    // someone else took / released the lead that is open on my screen → refresh it
    if (upd && r.id && d && +d.dataset.id === r.id && r.o !== r.w && !document.activeElement?.matches(".drawer input, .drawer textarea") && !document.querySelector("[data-modal]")) {
      if (r.o && r.o !== S.me.id) toast(`🔒 ${userName(r.o)} ne ye lead lock kar liya`);
      openLead(r.id, { queue: d.dataset.queue === "1" });
    }
    // mine (now or before) → redraw at once; a teammate's → only if it is on my screen, summaries every 20 s
    if ([r.o, r.w].includes(S.me.id)) { badgesSoon(); if (["leads", "today", "pipeline", "dashboard", "tasks"].includes(S.route)) liveRefresh(300); return; }
    if (SUMMARY.has(S.route)) lazyRefresh();
    else if (["leads", "today", "tasks"].includes(S.route) && (onScreen("leads", r.id) || (S.route === "leads" && (!r.id || p.eventType === "INSERT")))) liveRefresh(1500);
  },
  notifications(p, n) {
    if (n.kind === "task_due" && TKA) { TKA.then((m) => m.checkDue(), () => toast(n.title)); badgesSoon(300); return; }   // its card opens instead of the small message
    const obf = n.kind === "obf" && TKA;                          // the same for an OBF: to approve / approved / sent back
    if (obf) TKA.then((m) => m.checkDue(), () => toast(n.title));
    // team chat: no pop-up while that very chat is open on screen
    if (!obf && !(String(n.kind).startsWith("chat") && S.route === "chat" && location.hash === "#/chat/" + n.ref_id && document.visibilityState === "visible"))
      toast(n.title + (n.body ? " — " + n.body : ""));
    badgesSoon(300);
    if (n.kind === "access") reloadMe(true);
    if (n.kind === "mail_open" && S.route === "inbox") liveRefresh(300);
    else if (n.link && String(n.link).replace(/^#\//, "").split(/[/?]/)[0] === S.route) liveRefresh(400);
    if (S.route === "requests" && n.kind === "lock_request") softRefresh();
  },
  email_messages(p) {
    if (p.eventType === "INSERT") { if (["inbox", "dashboard"].includes(S.route)) liveRefresh(300); badgesSoon(300); return; }
    if (S.route === "inbox") liveRefresh(700);      // a sent mail was opened / replied to / confirmed as sent → the Sent list shows it without a refresh
    badgesSoon(700);
  },
  email_outbox(p, m) {
    if (m.status === "sent") toast(L(`✅ Mail chala gaya: ${m.subject}`, `✅ Mail sent: ${m.subject}`));
    else if (m.status === "failed") toast(L(`❌ Mail nahi gaya: ${m.subject} — ${m.error || ""}`, `❌ Mail failed: ${m.subject} — ${m.error || ""}`), true);
    if (S.route === "inbox") liveRefresh(500);
  },
  announcements: () => loadAnnouncement(),
  chat_messages(p, m) { HOOK.chatLive?.("chat_messages", p.eventType, m); if (p.eventType === "INSERT") badgesSoon(700); },
  chat_members(p, m) { HOOK.chatLive?.("chat_members", p.eventType, m); },
  async settings(p, x) {
    if (["erp_access", "privacy"].includes(x.key)) { accessKey = null; accessChanged(x.by !== S.me.id); return; }
    const { data } = await sb.from("settings").select("value").eq("key", x.key).maybeSingle();
    if (["quote_layout", "company"].includes(x.key) && data) S.settings[x.key] = data.value;      // the PDFs are drawn here: the new design / company details count at once
    if (x.key === "app_off") { S.settings.app_off = data?.value ?? null; showOff(); }
    if (x.key === "screen_fx") { S.settings.screen_fx = data?.value; applyFestUi(S.settings); }
    if (x.key === "app_fresh" && Date.now() - new Date(data?.value?.at || 0) < 120e3) setTimeout(freshStart, Math.random() * 600e3);      // one after the other within ten minutes: together they keep the small server busy
  },
  profiles(p, x) { if (!(x.id === S.me.id && myEcho())) onProfSignal(x); },
};
// Developer Panel → "Speed up now": this screen starts again with an empty memory and the newest version. Somebody who is typing, has a window
// open or is recording gets the message instead, and it happens when they change the page.
function freshStart() {
  const busy = document.querySelector("[data-modal], .drawer, .srec-dot, .dot.rec") || document.activeElement?.matches("input, textarea, select, [contenteditable]")
    || $$("#page input:not([type=checkbox], [type=radio], [type=hidden]), #page textarea").some((e) => e.value && e.value !== e.defaultValue);
  if (!busy) return location.reload();
  toastAction(L("⚡ CRM ko taaza karo — aur tez chalega", "⚡ Refresh the CRM — it will run faster"), L("Abhi reload", "Reload now"), () => location.reload(), 60000);
  addEventListener("hashchange", () => location.reload(), { once: true });
}
let obfT = 0;
function onSignal(m) {
  if (!m?.t || !S.me) return;
  const rows = m.r?.length ? m.r : [{}];      // very many rows at once: only "something changed"
  if (m.op === "LOCK") return rows.forEach((r) => applyLock(m.t === "rfqs" ? "rfq" : "lead", { id: r.id, owner_id: r.o || null, lock_until: r.lu || null }));
  const eventType = m.op === "BULK" ? "UPDATE" : m.op;
  for (const r of rows) {
    const p = { eventType, new: eventType === "DELETE" ? {} : { id: r.id, owner_id: r.o || null, lock_until: r.lu || null }, old: { id: r.id } };
    if (ON_LIVE[m.t]) Promise.resolve(ON_LIVE[m.t](p, r)).catch(() => {});
    else if (LIVE[m.t]) onLive(m.t, LIVE[m.t], p);
  }
  if (m.t === "obfs") { clearTimeout(obfT); obfT = setTimeout(() => TKA?.then((x) => x.checkDue(), () => {}), 700); }      // decided by somebody: its card goes everywhere
}
const liveLines = () => ["user:" + S.me.id, ...(S.me.role === "hr" ? [] : ["staff"]), ...(S.me.role === "admin" || (S.me.role === "manager" && !S.me.team_id) ? ["all"] : [])];
function liveOff() { channels.forEach((c) => sb.removeChannel(c)); channels = []; liveKey = ""; }
async function subscribeRealtime() {
  const lines = liveLines(); if (liveKey === lines.join()) return;
  liveOff(); const key = liveKey = lines.join();
  const { data } = await sb.auth.getSession().catch(() => ({}));
  if (liveKey !== key || !started) return;      // logged out meanwhile
  if (data?.session) sb.realtime.setAuth(data.session.access_token);      // a private line opens only with my own login
  let dropped = false;
  channels = lines.map((l) => sb.channel(l, { config: { private: true } }).on("broadcast", { event: "c" }, ({ payload }) => onSignal(payload)).subscribe((st) => {
    if (st === "CHANNEL_ERROR" || st === "TIMED_OUT" || st === "CLOSED") dropped = true;
    else if (st === "SUBSCRIBED" && dropped) { dropped = false; liveRefresh(300); badgesSoon(300); }
  }));
}

// ---------------------------------------------------------------------
//  Global click delegation
// ---------------------------------------------------------------------
const ACT = {};
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-act]");
  if (!t || !ACT[t.dataset.act]) return;
  e.preventDefault();
  // phone: a button inside the side menu (My profile, Logout…) closes the menu first
  if (!["menu", "theme"].includes(t.dataset.act) && t.closest("#side")) $("#side")?.classList.remove("open");
  // lazy actions return a promise: a failed load (old cached file, no network) shows an error instead of doing nothing
  try { const r = ACT[t.dataset.act](t, e); if (r && typeof r.catch === "function") r.catch(fail); } catch (x) { fail(x); }
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && S.me) { e.preventDefault(); ACT.palette(); }
  if (e.key === "Escape") { if (document.querySelector("[data-modal]")) askClose(); else closeDrawer(); }
});
ACT.theme = toggleTheme;

// ---------------------------------------------------------------------
//  UNDO / REDO  (server keeps the history; see migration 017)
// ---------------------------------------------------------------------
const afterUndo = () => { closeDrawer(); softRefresh(150); refreshBadges(); };
const undoMsg = (r, verb) => {
  const m = [`${verb}: ${String(r?.summary || "").split("\n")[0]}`];
  // the OBF number had been given to a newer OBF meanwhile (migration 227)
  for (const x of r?.moved || []) m.push(x.who === "new" ? L(`naya draft OBF ${x.no} ab ${x.to} hai`, `the newer draft OBF ${x.no} is now ${x.to}`) : L(`number ${x.no} naye OBF ke paas hai, isliye ye ${x.to} ban kar aaya`, `number ${x.no} is on a newer OBF, so this one came back as ${x.to}`));
  if (r?.restored && r?.skipped) m.push(L(`${r.skipped} record wapas nahi aaye (phone / number naye record par hai)`, `${r.skipped} record(s) stayed out (their phone / number is on a newer record)`));
  if (r?.conflicts) m.push(L(`${r.conflicts} field baad mein badle gaye the, wo nahi chhede`, `${r.conflicts} field(s) changed later were left as they are`));
  return m.join(" · ");
};
async function doUndo(tx) {
  const { data, error } = tx ? await sb.rpc("undo_tx", { p_tx: tx }) : await sb.rpc("undo_mine");
  if (error) return toast(friendly(error), true);
  toastAction("↩ " + undoMsg(data, L("Undo ho gaya", "Undone")), "↪ Redo", () => doRedo(data.tx));
  afterUndo(); return data;
}
async function doRedo(tx) {
  const { data, error } = tx ? await sb.rpc("redo_tx", { p_tx: tx }) : await sb.rpc("redo_mine");
  if (error) return toast(friendly(error), true);
  toastAction("↪ " + undoMsg(data, L("Redo ho gaya", "Redone")), "↩ Undo", () => doUndo(data.tx));
  afterUndo(); return data;
}
// after a delete / merge / bulk assign: offer Undo for a few seconds
let undoT;
addEventListener("crm:undoable", (e) => {
  if (!S.me) return;
  clearTimeout(undoT);
  undoT = setTimeout(() => {
    const k = e.detail?.kind, msg = k === "merge_leads" ? L("🔗 Merge ho gaya", "🔗 Merged") : k === "assign_leads" ? L("👤 Leads assign ho gaye", "👤 Leads assigned") : k === "undo_import" ? L("Import hata diya", "Import removed") : L("🗑 Delete ho gaya", "🗑 Deleted");
    toastAction(msg, "↩ Undo", () => doUndo());
  }, 250);
});
// Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) — not while typing in a field
document.addEventListener("keydown", (e) => {
  if (!S.me || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k !== "z" && k !== "y") return;
  if (document.activeElement?.matches("input, textarea, select, [contenteditable]")) return;
  e.preventDefault();
  if (k === "y" || e.shiftKey) doRedo(); else doUndo();
});
ACT.history = () => historyPanel("mine");
// Recycle bin filters (kept while the panel is reopened in this session)
const BIN_KINDS = [["leads", "Lead"], ["rfqs", "RFQ"], ["quotations", "Quotation"], ["obfs", "OBF"], ["purchase_orders", "Vendor PO"], ["orders", "Order"],
  ["invoices", "Invoice"], ["payments", "Payment"], ["proformas", "Proforma"], ["renewals", "Renewal"], ["tickets", "Ticket"], ["tasks", "Task"],
  ["products", "Product"], ["message_templates", "Template"]];
const BIN_LABEL = Object.fromEntries(BIN_KINDS);
const BINF = { kind: "", actor: "", days: 30, q: "" };
const binFiltered = () => !!(BINF.kind || BINF.actor || BINF.q || BINF.days !== 30);
async function historyPanel(scope) {
  const mgr = isMgr(), bin = scope === "bin";
  const people = (S.team || []).filter((u) => u.active !== false).sort((x, y) => String(x.full_name).localeCompare(String(y.full_name)));
  const binBar = bin ? `<div class="binf">
      <select class="input" id="bfKind" aria-label="${L("Kya delete hua", "What was deleted")}"><option value="">${L("Sab cheezein", "Everything")}</option>${BIN_KINDS.map(([k, n]) => `<option value="${k}" ${BINF.kind === k ? "selected" : ""}>${n}</option>`).join("")}</select>
      <select class="input" id="bfWho" aria-label="${L("Kisne delete kiya", "Deleted by")}"><option value="">${L("Sab log", "Everyone")}</option>${people.map((u) => `<option value="${u.id}" ${BINF.actor === u.id ? "selected" : ""}>${h(u.full_name)}</option>`).join("")}</select>
      <div class="chips boxes one">${[[1, L("Aaj", "Today")], [7, L("7 din", "7 days")], [30, L("30 din", "30 days")]].map(([d, n]) => `<button class="chip ${BINF.days === d ? "on" : ""}" data-bd="${d}">${n}</button>`).join("")}</div>
      <input class="input" id="bfQ" type="search" placeholder="${L("Dhoondo: customer, quotation no…", "Search: customer, quote no…")}" value="${h(BINF.q)}">
      <button class="btn sm ghost" id="bfClear" ${binFiltered() ? "" : "hidden"}>✕ ${L("Filter hatao", "Clear filters")}</button></div>` : "";
  const m = modal({
    title: L("↶ Undo · Recent changes", "↶ Undo · Recent changes"), wide: true,
    body: `<div class="chips boxes" style="margin:8px 0 12px"><button class="chip ${scope === "mine" ? "on" : ""}" data-hs="mine">${L("Mere changes (24 ghante)", "My changes (24 hours)")}</button>
      ${mgr ? `<button class="chip ${scope === "team" ? "on" : ""}" data-hs="team">${L("Poori team (30 din)", "Whole team (30 days)")}</button><button class="chip ${bin ? "on" : ""}" data-hs="bin">🗑 Recycle bin</button>` : ""}</div>
      ${binBar}<div id="hList"><div class="empty">Loading…</div></div>
      <p class="mu" style="font-size:12.5px;margin-top:12px">⌨️ <b>Ctrl+Z</b> = ${L("apna aakhri change undo", "undo your last change")} · <b>Ctrl+Y</b> = redo. ${L("Undo kabhi kisi aur ka baad wala change overwrite nahi karta.", "Undo never overwrites a change someone made later.")}</p>`,
  });
  $$("[data-hs]", m).forEach((b) => b.onclick = () => historyPanel(b.dataset.hs));
  const box = $("#hList", m); if (!box) return;
  let seq = 0;
  const load = async () => {
    const my = ++seq; box.classList.add("qbusy");
    const args = { p_scope: scope, p_limit: bin ? 100 : 60 };
    if (bin) Object.assign(args, { p_kind: BINF.kind || null, p_actor: BINF.actor || null, p_q: BINF.q || null, p_days: BINF.days });
    const { data, error } = await sb.rpc("recent_changes", args);
    if (my !== seq || !box.isConnected) return;
    box.classList.remove("qbusy");
    const clr = $("#bfClear", m); if (clr) clr.hidden = !binFiltered();
    if (error) { box.innerHTML = `<div class="empty">${h(friendly(error))}</div>`; return; }
    if (!data?.length) { box.innerHTML = `<div class="empty"><b>${bin ? (binFiltered() ? L("Is filter mein kuch nahi mila", "Nothing matches these filters") : L("Recycle bin khaali hai", "Recycle bin is empty")) : L("Abhi koi change nahi", "No changes yet")}</b></div>`; return; }
    // grouped by day (Aaj / Kal / weekday / date); title in bold, details below in plain words
    const dayOf = (t) => {
      const d = new Date(t), t0 = new Date(); t0.setHours(0, 0, 0, 0); const d0 = new Date(d); d0.setHours(0, 0, 0, 0);
      const diff = Math.round((t0 - d0) / 864e5);
      return diff <= 0 ? L("Aaj", "Today") : diff === 1 ? L("Kal", "Yesterday") : d0.toLocaleDateString("en-IN", diff < 7 ? { weekday: "long" } : { day: "numeric", month: "short" });
    };
    const time = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
    const more = data.length >= 100 ? "+" : "";
    let lastDay = "";
    box.innerHTML = `${bin ? `<div class="mu binf-n">${L(`${data.length}${more} delete mile`, `${data.length}${more} deleted item${data.length === 1 ? "" : "s"}`)}</div>` : ""}<div class="hlist">${data.map((r) => {
      const [title, det] = String(r.summary || "—").split("\n"), dd = dayOf(r.at);
      const head = dd !== lastDay ? `<div class="hday">${h(dd)}</div>` : ""; lastDay = dd;
      const tags = bin ? (r.kinds || []).map((k) => `<span class="badge">${h(BIN_LABEL[k] || k)}</span>`).join(" ") : "";
      return `${head}<div class="hrow ${r.undone ? "undone" : ""}">
        <div class="hmain"><div class="hsum">${tags ? tags + " " : ""}${h(title)}</div>${det ? `<div class="hdet">${h(det)}</div>` : ""}
          <div class="hmeta">${h(time(r.at))} · ${h(ago(r.at))}${scope !== "mine" ? " · " + h(r.actor ? userName(r.actor) : L("System", "System")) : ""}${r.undone ? ` · <span class="badge">${L("undo kiya hua", "undone")}</span>` : ""}</div></div>
        ${r.can ? `<button class="btn sm ${r.undone ? "" : bin ? "primary" : ""}" data-htx="${r.tx}" data-hdo="${r.undone ? "redo" : "undo"}">${r.undone ? "↪ Redo" : bin ? "♻️ " + L("Wapas lao", "Restore") : "↩ Undo"}</button>`
          : `<span class="mu" style="font-size:12px" title="${h(r.why || "")}">🔒</span>`}</div>`;
    }).join("")}</div>`;
    $$("[data-htx]", box).forEach((b) => b.onclick = () => busy(b, async () => {
      const ok = b.dataset.hdo === "redo" ? await doRedo(+b.dataset.htx) : await doUndo(+b.dataset.htx);
      if (ok) load();
    }));
  };
  if (bin) {
    $("#bfKind", m).onchange = (e) => { BINF.kind = e.target.value; load(); };
    $("#bfWho", m).onchange = (e) => { BINF.actor = e.target.value; load(); };
    $$("[data-bd]", m).forEach((b) => b.onclick = () => { BINF.days = +b.dataset.bd; $$("[data-bd]", m).forEach((x) => x.classList.toggle("on", x === b)); load(); });
    let qt; $("#bfQ", m).oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { BINF.q = e.target.value.trim(); load(); }, 300); };
    $("#bfClear", m).onclick = () => { Object.assign(BINF, { kind: "", actor: "", days: 30, q: "" }); historyPanel("bin"); };
  }
  load();
}
ACT.install = async (t) => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; t.hidden = true; };
HOOK.canInstall = () => !!installEvt;
HOOK.install = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; const b = document.getElementById("installBtn"); if (b) b.hidden = true; };
ACT.lang = (t) => {
  const v = t.dataset.v; if (v === getLang()) return;
  setLang(v);
  if (!S.me) return loginMode === "step" ? start() : renderLogin(loginMode);      // step = the 2-step code page: draw it again in the new language
  S.me.lang = v;
  sb.from("profiles").update({ lang: v }).eq("id", S.me.id).then(() => {}, () => {});
  closeModal(); closeDrawer(); renderShell(); route(); loadAnnouncement();
  toast(v === "en" ? "Language: English" : "Language: Hinglish");
};
ACT.menu = () => { $("#side").classList.toggle("open"); };
ACT.logout = async () => { if (await confirmBox("Logout karna hai?", "Logout")) { olWipe = true; sb.auth.signOut({ scope: "local" }); } };   // this device only (the library default logged out every device)
async function deleteAnnouncement(id) {
  if (!(await confirmBox(L("Ye announcement sab ke liye delete karna hai?", "Delete this announcement for everyone?"), "Delete"))) return false;
  const { data, error } = await sb.from("announcements").delete().eq("id", id).select("id");
  if (error) { fail(error); return false; }
  if (!data?.length) { toast(L("Delete nahi hua — sirf Manager / Admin kar sakte hain", "Not deleted — only Managers / Admins can"), true); return false; }
  toast(L("🗑 Announcement delete ho gaya", "🗑 Announcement deleted")); loadAnnouncement(); return true;
}
ACT.delAnn = (t) => deleteAnnouncement(+t.dataset.id);
ACT.dismissAnn = (t) => { try { localStorage.setItem("crm_ann", t.dataset.v); } catch { /* ignore */ } $("#banner").innerHTML = ""; };
ACT.lead = (t) => openLead(+t.dataset.id);
ACT.bell = (t) => toggleNotifications(t);
VIEWS.inbox = (el, soft, params) => viewInbox(el, params || { id: location.hash.split("/")[2] });
VIEWS.templates = (el) => viewTemplates(el);
VIEWS.import = async (el) => (await import("./import.js")).viewImport(el);
VIEWS.requests = (el) => viewRequests(el);
VIEWS.products = (el) => viewProducts(el);
VIEWS.renewals = (el) => viewRenewals(el);
VIEWS.orders = (el) => viewOrders(el);
VIEWS.obf = (el) => OBF().then((m) => m.viewObf(el));
VIEWS.purchase = (el) => VPO().then((m) => m.viewPurchase(el));
VIEWS.support = (el, soft, params) => viewSupport(el, soft, params);
VIEWS.daily = (el) => viewDaily(el);
VIEWS.attendance = (el) => import("./attendance.js").then((m) => m.viewAttendance(el));
VIEWS.pcbuild = (el, f, p) => import("./pcb.js").then((m) => m.viewPCB(el, f, p));
VIEWS.chat = (el) => import("./chat.js").then((m) => m.viewChat(el));
// 💬 Chat on a Lead / RFQ / Quote / OBF → that record's team chat, in a side panel (the window behind stays open)
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-recchat]"); if (!b) return;
  e.preventDefault(); const [t, id] = b.dataset.recchat.split(":");
  import("./chat.js").then((m) => m.openChatPanel(t, +id)).catch(fail);
});
// Office Rules live inside Attendance (tab) — old #/rules links open that tab
VIEWS.rules = () => import("./attendance.js").then((m) => { m.atTab("rules"); location.replace("#/attendance"); });
VIEWS.myfile = (el, _, p) => import("./hr.js").then((m) => m.viewMyFile(el, p));
VIEWS.hr = (el, _, p) => import("./hr.js").then((m) => m.viewHr(el, p));
VIEWS.autodesk = (el) => import("./adsk.js").then((m) => m.viewAdsk(el, S.params || {}));
VIEWS.sales = (el) => import("./sales.js").then((x) => x.viewSales(el, { barChart, openLead }));
VIEWS.duplicates = (el) => viewDuplicates(el);
ACT.go = (t) => { location.hash = "#/" + t.dataset.go; };

// ---------------------------------------------------------------------
//  Small chart helpers (single-series, hover tooltip)
// ---------------------------------------------------------------------
function barChart(data, { height = 190, fmt = num, label = "", hiLast = false } = {}) {
  if (!data.length) return `<div class="empty">Data nahi hai</div>`;
  const W = 640, H = height, pb = 24, pt = 18, max = Math.max(0, ...data.map((d) => d.v));
  // whole-number axis with at most ~4 steps: 0,1,2 / 0,5,10 / 0,25,50 …
  const ints = data.every((d) => Number.isInteger(d.v));
  const raw = Math.max(ints ? 1 : 0.0001, max / 4), mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw && (!ints || Number.isInteger(x))) || 10 * mag;
  const top = Math.max(step, Math.ceil(max / step) * step), ticks = [...Array(Math.round(top / step) + 1)].map((_, i) => i * step);
  const pl = Math.max(30, Math.ceil(Math.max(...ticks.map((t) => String(fmt(t)).length)) * 6.3) + 10);   // room for "₹1.5 Cr"
  const bw = (W - pl) / data.length, gap = Math.min(12, bw * 0.28), y = (v) => pt + (H - pt - pb) * (1 - v / top);
  const every = Math.ceil(data.length / 14), showVals = data.length <= 31, last = data.length - 1;
  const showLab = (i) => i === last || (i % every === 0 && last - i >= every);
  // value labels only where they don't run into each other — the biggest bars first, the rest in the tooltip
  const valOn = new Set();
  if (showVals) {
    const boxes = [];
    const tiny = data.length > 16 ? max * 0.06 : 0;   // many months: tiny bars keep their amount in the tooltip
    data.map((d, i) => ({ d, i })).filter((o) => o.d.v > tiny).sort((a, b) => b.d.v - a.d.v).forEach(({ d, i }) => {
      const cx = pl + i * bw + bw / 2, w2 = (String(fmt(d.v)).length * 7.2) / 2 + 5, yy = y(d.v) - 5;
      if (cx - w2 < pl - 4 || cx + w2 > W + 4) return;
      if (boxes.some((b) => cx - w2 < b.r && cx + w2 > b.l && Math.abs(yy - b.y) < 13)) return;
      boxes.push({ l: cx - w2, r: cx + w2, y: yy }); valOn.add(i);
    });
  }
  return `<div class="chart" role="img" aria-label="${h(label)}"><svg viewBox="0 0 ${W} ${H}">
    <g class="grid">${ticks.map((t) => `<line x1="${pl}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/>`).join("")}</g>
    <g class="axis">${ticks.map((t) => `<text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end">${h(fmt(t))}</text>`).join("")}
      ${data.map((d, i) => showLab(i) ? `<text x="${pl + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle" class="${hiLast && i === last ? "today" : ""}">${h(hiLast && i === last ? L("Aaj", "Today") : d.l)}</text>` : "").join("")}</g>
    ${data.map((d, i) => {
      const x = pl + i * bw + gap / 2, w = bw - gap, yy = y(d.v), hh = Math.max(0, H - pb - yy), r = Math.min(5, w / 2, hh);
      const path = hh > 0 ? `M${x},${H - pb} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + w - r} Q${x + w},${yy} ${x + w},${yy + r} V${H - pb} Z` : `M${x},${H - pb - 2} H${x + w} V${H - pb} H${x} Z`;
      const cls = (hh > 0 ? "bar" : "bar zero") + (hiLast && i === last ? " now" : "");
      return `<g class="col" tabindex="0" data-tip="${h(d.t || d.l)}" data-tv="${h(fmt(d.v))}"><rect class="hit" x="${pl + i * bw}" y="${pt - 14}" width="${bw}" height="${H - pt - pb + 14}"/><path class="${cls}" d="${path}"/>${valOn.has(i) ? `<text class="val" x="${x + w / 2}" y="${yy - 5}" text-anchor="middle">${h(fmt(d.v))}</text>` : ""}</g>`;
    }).join("")}
  </svg></div>`;
}
function hbars(rows, fmt = num) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return rows.map((r) => `<div class="hbar" title="${h(r.l)}: ${h(fmt(r.v))}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.l)}</span><span class="trk"><i style="width:${(r.v / max) * 100}%"></i></span><span class="n">${h(fmt(r.v))}</span></div>`).join("") || `<div class="mu">—</div>`;
}
// chart tooltip: hover on PC, tap on phone; sits above the bar, never on top of it
function chartTip(col) {
  $$(".chart .tip").forEach((x) => x.parentNode && x.parentNode.removeChild(x)); $$(".chart .col.on").forEach((x) => x.classList.toggle("on", false));
  const c = col?.closest(".chart"); if (!col || !c) return;
  col.classList.add("on");
  const bar = col.querySelector(".bar") || col, r = bar.getBoundingClientRect(), hr = col.querySelector(".hit").getBoundingClientRect(), cr = c.getBoundingClientRect();
  const tip = document.createElement("div"); tip.className = "tip";
  tip.innerHTML = `<b>${h(col.dataset.tv)}</b>${h(col.dataset.tip)}`; c.append(tip);
  const tw = tip.offsetWidth, cx = hr.left - cr.left + hr.width / 2;
  tip.style.left = Math.min(Math.max(cx, tw / 2 + 4), cr.width - tw / 2 - 4) + "px";
  tip.style.top = Math.max(tip.offsetHeight + 4, r.top - cr.top - 10) + "px";
}
// hover only for a real mouse — on phones a tap fires stray mouse events that would close the tip again
document.addEventListener("pointerover", (e) => { if (e.pointerType !== "mouse") return; const col = e.target.closest?.(".chart .col"); if (col || e.target.closest?.(".chart")) chartTip(col); else if (document.querySelector(".chart .tip")) chartTip(null); });
document.addEventListener("click", (e) => { const col = e.target.closest?.(".chart .col"); if (col || document.querySelector(".chart .tip")) chartTip(col || null); });
document.addEventListener("focusin", (e) => { const col = e.target.closest?.(".chart .col"); if (col) chartTip(col); });

// ---------------------------------------------------------------------
//  DASHBOARD
// ---------------------------------------------------------------------
/** calls per day for a date range (one bar per day up to ~2 months, else one per month) */
function callSeries(calls, from, to) {
  const dmap = {}; (calls || []).forEach((c) => { dmap[c.day] = (dmap[c.day] || 0) + +c.calls; });
  // one bar per day (up to ~2 months), else one bar per month
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const firstDay = Object.keys(dmap).sort()[0];
  const d0 = new Date((from || firstDay || today) + "T00:00:00"), d1 = new Date((to || today) + "T00:00:00");
  const spanDays = Math.max(1, Math.round((d1 - d0) / 864e5) + 1), byMonth = spanDays > 62;
  const series = [];
  if (!byMonth) for (let i = 0; i < spanDays; i++) { const d = new Date(d0); d.setDate(d0.getDate() + i); const k = d.toLocaleDateString("en-CA"); series.push({ l: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }), v: dmap[k] || 0, t: d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) }); }
  else { const mm = {}; Object.entries(dmap).forEach(([k, v]) => { mm[k.slice(0, 7)] = (mm[k.slice(0, 7)] || 0) + v; });
    for (let d = new Date(d0.getFullYear(), d0.getMonth(), 1); d <= d1; d.setMonth(d.getMonth() + 1)) { const k = d.toLocaleDateString("en-CA").slice(0, 7); series.push({ l: d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }), v: mm[k] || 0, t: d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }) }); } }
  series.endsToday = !byMonth && (!to || to === today);   // only then is the last bar "Today"
  return series;
}
const DD = dateState("dash", "month");
// the dashboard is the page most people land on → its data is asked for together with the profile at app start
// (one round trip saved); used only if it's fresh and for the same dates
let dashEarly = null;
// stats + range + calls + "Aaj office" in ONE request (migration 191): right after a login the database had to open
// many connections at once and every Dashboard call went slow (Watchtower #3). Same data, split back into 4 answers.
function dashAll(from, to) {
  const p = Promise.resolve(sb.rpc("dashboard_all", { p_from: from, p_to: to }));
  const part = (k) => p.then(({ data, error }) => ({ data: data?.[k] ?? null, error }));
  return { stats: part("stats"), calls: part("calls"), range: part("range"), att: part("att") };
}
function dashPrefetch(uid) {
  if (dashEarly && Date.now() - dashEarly.at < 8000) return;                 // start() can run twice at boot → ask once
  const { from, to } = dateRange(DD);
  // the follow-ups list depends on the role → use the role this person had last time (checked again when used)
  let role = null; try { role = localStorage.getItem("crm_role_" + uid); } catch { /* fine */ }
  const mgr = role === "admin" || role === "manager";
  const A = dashAll(from, to);
  dashEarly = { at: Date.now(), key: from + "|" + to, uid, mgr: role ? mgr : null, p: [A.stats, A.calls,
    role ? sb.from("leads").select("id, company, next_follow_up, status, owner_id").in("status", OPEN_STATUSES).not("next_follow_up", "is", null)
      .or(mgr ? "owner_id.not.is.null,owner_id.is.null" : `owner_id.eq.${uid}`).order("next_follow_up").limit(8) : null,
    applyDates(sb.from("rfqs").select("id, rfq_no, company, product, status, due_date, created_at").order("created_at", { ascending: false }).limit(6), "created_at", DD, true),
    A.range, A.att].map((q) => q && Promise.resolve(q)) };
}
const dashTake = (from, to) => { const e = dashEarly; dashEarly = null; return e && Date.now() - e.at < 8000 && e.key === from + "|" + to && e.uid === S.me?.id ? e : null; };
// 🎂 birthdays on the dashboard — today (with a WhatsApp wish) and tomorrow; my own birthday gets confetti once
function bdayHtml() {
  const { today, tomorrow } = AV.birthdays(); if (!today.length && !tomorrow.length) return "";
  const mine = today.some((u) => u.id === S.me.id), others = today.filter((u) => u.id !== S.me.id), first = (u) => h(String(u.full_name).split(" ")[0]);
  const wa = (u) => { const n = String(u.whatsapp || u.phone || "").replace(/\D/g, ""); return n.length >= 10 ? `https://wa.me/${n.length === 10 ? "91" + n : n}?text=${encodeURIComponent(`Happy birthday ${String(u.full_name).split(" ")[0]}! 🎂🎉`)}` : ""; };
  if (mine) { const k = "bday_fx_" + new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); try { if (!localStorage.getItem(k)) { localStorage.setItem(k, "1"); setTimeout(() => FX.celebrate(document.querySelector(".bday")), 500); } } catch { /* fine */ } }
  return `<div class="card bday">
    ${mine ? `<div class="bday-me">🎉 <b>Happy birthday, ${first(S.me)}!</b> <span>${L("Poori team ki taraf se dher saari shubhkamnayein 🎂", "Best wishes from the whole team 🎂")}</span></div>` : ""}
    ${others.map((u) => `<div class="bday-row"><span class="pc-tap" data-act="person" data-uid="${h(u.id)}">${AV.avatar(u, 34)}</span><span class="bday-t">🎂 ${L(`Aaj <b>${h(u.full_name)}</b> ka birthday hai`, `It's <b>${h(u.full_name)}</b>'s birthday today`)}</span>${wa(u) ? `<a class="btn sm" href="${wa(u)}" target="_blank" rel="noopener">💬 ${L("Wish karo", "Wish")}</a>` : ""}</div>`).join("")}
    ${tomorrow.length ? `<div class="bday-row mu">🎈 ${L("Kal birthday", "Birthday tomorrow")}: ${tomorrow.map((u) => `<b>${h(u.full_name)}</b>`).join(", ")}</div>` : ""}</div>`;
}
VIEWS.dashboard = async (el) => {
  const { from, to, label } = dateRange(DD), isToday = DD.p === "today";
  const E = dashTake(from, to), early = E?.p;
  const A = early ? null : dashAll(from, to);
  const attP = import("./attendance.js").then((m) => m).catch(() => null), attD = early ? early[5] : A.att;   // the "Aaj office" card loads alongside
  const [{ data: st }, { data: calls }, { data: fu }, { data: rf }, { data: rg }] = await Promise.all([
    early ? early[0] : A.stats,
    early ? early[1] : A.calls,
    early?.[2] && E.mgr === isMgr() ? early[2] : sb.from("leads").select("id, company, next_follow_up, status, owner_id").in("status", OPEN_STATUSES).not("next_follow_up", "is", null)
      .or(isMgr() ? "owner_id.not.is.null,owner_id.is.null" : `owner_id.eq.${S.me.id}`).order("next_follow_up").limit(8),
    early ? early[3] : applyDates(sb.from("rfqs").select("id, rfq_no, company, product, status, due_date, created_at").order("created_at", { ascending: false }).limit(6), "created_at", DD, true),
    early ? early[4] : A.range,
  ]);
  const s = st || {}, r = rg || {}, target = S.me.daily_target || 40, mine = s.my_calls_today || 0;

  // calls in the chosen dates
  const myCalls = (calls || []).filter((c) => isMgr() || c.user_id === S.me.id);
  const perDay = callSeries(myCalls, from, to), callsN = myCalls.reduce((a, c) => a + Number(c.calls), 0);
  const lb = isMgr() ? assignable().filter((u) => u.role !== "admin").map((u) => ({ u, c: myCalls.filter((c) => c.user_id === u.id).reduce((a, c) => a + Number(c.calls), 0) })).sort((a, b) => b.c - a.c) : [];
  const lbMax = Math.max(1, ...lb.map((x) => x.c));
  const drOn = dateActive(DD), bs = drOn ? r.by_status || {} : s.by_status || {};

  // festival days: the greeting becomes the festive card (festui.js); otherwise the plain line
  const fest = festUiNow(S.settings), first = S.me.full_name.split(" ")[0];
  const dashActs = `${isMgr() ? `<button class="btn" data-act="announce">📢 Announcement</button>` : ""}<a class="btn primary" href="#/today">${ic("phone")} Calling shuru karo</a>`;
  el.innerHTML = `
  ${fest ? festHeroHtml(fest, first, dashActs) : `<div class="row" style="margin-bottom:16px"><div><h2 style="margin:0;font-size:20px">${L("Namaste", "Hello")}, ${h(first)} 👋</h2><div class="mu">${new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div></div>
    <div class="right row">${dashActs}</div></div>`}
  ${bdayHtml()}
  <div id="dashAtt"></div>
  <div class="kpis">
    ${isMgr() ? "" : `<div class="card kpi" data-act="go" data-go="today"><div class="l">Meri calls aaj</div><div class="v">${num(mine)}<span class="mu" style="font-size:15px;font-weight:500"> / ${target}</span></div><div class="meter"><i style="width:${Math.min(100, (mine / Math.max(1, target)) * 100)}%"></i></div></div>`}
    ${isMgr() ? `<div class="card kpi"><div class="l">Team calls aaj</div><div class="v">${num(s.team_calls_today)}</div><div class="s">${S.team.filter(online).length} log online</div></div>` : ""}
    <div class="card kpi" data-act="go" data-go="tasks"><div class="l">Follow-ups (24 ghante)</div><div class="v">${num(s.followups_due)}</div><div class="s" style="color:${s.overdue ? "var(--bad)" : ""}">${num(s.overdue)} overdue</div></div>
    <div class="card kpi" data-act="go" data-go="rfqs"><div class="l">Open RFQs</div><div class="v">${num(s.rfqs_open)}</div><div class="s">${num(s.rfqs_new)} ${L("naye", "new")}</div></div>
    <div class="card kpi" data-act="go" data-go="leads"><div class="l">${isMgr() ? "Total leads" : "Mere active leads"}</div><div class="v">${num(isMgr() ? s.leads_total : s.my_leads)}</div><div class="s">${num(s.pool_free)} free pool mein · +${num(s.leads_new_week)} is hafte</div></div>
    <div class="card kpi" data-act="go" data-go="inbox"><div class="l">Unread replies</div><div class="v">${num(s.replies_unread)}</div><div class="s">${num(s.emails_today)} emails aaj bheje</div></div>
    ${s.requests_pending ? `<div class="card kpi" data-act="go" data-go="requests" style="border-color:var(--warn)"><div class="l">🙋 Lock requests</div><div class="v">${num(s.requests_pending)}</div><div class="s">Koi aapka lead maang raha hai</div></div>` : ""}
    <div class="card kpi" data-act="go" data-go="pipeline"><div class="l">Pipeline value</div><div class="v">${inrShort(s.pipeline_value)}</div><div class="s">Won (month): ${inrShort(s.won_value_month)}</div></div>
  </div>
  ${dateBarHtml("dash", DD)}
  <div class="kpis dr-kpis">
    <div class="card kpi" data-act="go" data-go="reports"><div class="l">${isMgr() ? L("Team calls", "Team calls") : L("Meri calls", "My calls")} · ${h(label)}</div><div class="v">${num(callsN)}</div><div class="s">${num(r.emails_sent)} ${L("emails bheje", "emails sent")}</div></div>
    <div class="card kpi" data-act="go" data-go="leads"><div class="l">${L("Naye leads", "New leads")} · ${h(label)}</div><div class="v">${num(r.leads_new)}</div></div>
    <div class="card kpi" data-act="go" data-go="rfqs"><div class="l">${L("RFQs aaye", "RFQs received")} · ${h(label)}</div><div class="v">${num(r.rfqs_new)}</div></div>
    <div class="card kpi" data-act="go" data-go="quotes"><div class="l">${L("Quotations", "Quotations")} · ${h(label)}</div><div class="v">${num(r.quotes)}</div><div class="s">${inrShort(r.quotes_value)} ${L("ki value", "value")}</div></div>
    <div class="card kpi" data-act="go" data-go="quotes"><div class="l">Won · ${h(label)}</div><div class="v" style="color:var(--good)">${inrShort(r.won_value)}</div><div class="s">${num(r.quotes_won)} ${L("quotations won", "quotations won")}</div></div>
    ${isMgr() ? `<div class="card kpi" data-act="go" data-go="orders"><div class="l">${L("Payment aaya", "Received")} · ${h(label)}</div><div class="v">${inrShort(r.received)}</div></div>` : ""}
  </div>
  <div class="cols">
    <div class="stack">
      <div class="card"><div class="card-h"><h3>${isMgr() ? "Team calls" : "Meri calls"} · ${h(label)}</h3></div><div class="card-b">${barChart(perDay, { label: "Calls per day", hiLast: perDay.endsToday })}</div></div>
      <div class="card"><div class="card-h"><h3>Lead status${drOn ? ` <span class="mu" style="font-weight:500">· ${h(L("is range mein aaye leads", "leads added in range"))}</span>` : ""}</h3><span class="sp"></span><a href="#/pipeline" class="mu">Pipeline →</a></div><div class="card-b">${hbars(STATUSES.map(([k, l]) => ({ l, v: bs[k] || 0 })))}</div></div>
    </div>
    <div class="stack">
      ${isMgr() ? `<div class="card"><div class="card-h"><h3>🏆 ${isToday ? "Aaj ka leaderboard" : `Leaderboard · ${h(label)}`}</h3></div><div class="card-b" style="padding-top:6px">
        ${lb.map(({ u, c }) => `<div class="row" style="padding:7px 0;border-bottom:1px solid var(--line);flex-wrap:nowrap"><span class="av-w pc-tap" data-act="person" data-uid="${h(u.id)}">${AV.avatar(u, 26)}<span class="dot ${online(u) ? "on" : ""}"></span></span><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(u.full_name)}</b><span class="meter" style="width:80px;margin:0"><i style="width:${Math.min(100, (c / (isToday ? Math.max(1, u.daily_target) : lbMax)) * 100)}%"></i></span><span class="mono" style="width:52px;text-align:right">${isToday ? `${c}/${u.daily_target}` : num(c)}</span></div>`).join("") || '<div class="mu">Abhi koi employee nahi</div>'}
      </div></div>` : ""}
      <div class="card"><div class="card-h"><h3>Aane wale follow-ups</h3></div><div class="card-b" style="padding:4px 16px">
        ${(fu || []).map((l) => `<div class="row" style="padding:9px 0;border-bottom:1px solid var(--line);cursor:pointer;flex-wrap:nowrap" data-act="lead" data-id="${l.id}"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(l.company)}</b>${followBadge(l.next_follow_up)}</div>`).join("") || '<div class="empty" style="padding:20px">Koi follow-up pending nahi 🎉</div>'}
      </div></div>
      <div class="card"><div class="card-h"><h3>Latest RFQs${drOn ? ` <span class="mu" style="font-weight:500">· ${h(label)}</span>` : ""}</h3><span class="sp"></span><a href="#/rfqs" class="mu">Sab →</a></div><div class="card-b" style="padding:4px 16px">
        ${(rf || []).map((r) => `<div style="padding:9px 0;border-bottom:1px solid var(--line);cursor:pointer" data-act="rfq" data-id="${r.id}"><div class="row" style="flex-wrap:nowrap"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.company)}</b>${rfqBadge(r.status)}</div><div class="mu" style="font-size:12.5px">${h(r.product || "")} · ${h(ago(r.created_at))}</div></div>`).join("") || '<div class="empty" style="padding:20px">Abhi koi RFQ nahi</div>'}
      </div></div>
    </div>
  </div>`;
  // a tile / link to a page this person can't open (e.g. Pipeline for a telecaller) is only a number, not a button
  $$('[data-act="go"]', el).forEach((c) => { if (!canSee(c.dataset.go)) { c.removeAttribute("data-act"); c.style.cursor = "default"; } });
  $$('.card-h a[href^="#/"]', el).forEach((c) => { if (!canSee(c.getAttribute("href").slice(2).split("/")[0])) c.remove(); });
  wireDateBar(el, "dash", DD, () => VIEWS.dashboard(el));
  if (fest) wireFestHero(el);
  attP.then((m) => m?.dashCard($("#dashAtt", el), attD)).catch(() => {});     // "Aaj office": who's off / not in / late
};
ACT.announce = () => {
  const m = modal({ title: "📢 Sab ko announcement", body: `<label class="f">Message (500 chars)</label><textarea class="input" id="annT" maxlength="500"></textarea>
    <div class="sec-t" style="margin-top:16px">${L("Pichhle announcements", "Recent announcements")}</div><div id="annList"><div class="empty">Loading…</div></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="annS">Send</button>` });
  const drawList = async () => {
    const box = $("#annList", m); if (!box) return;
    const { data } = await sb.from("announcements").select("id, body, created_at, created_by").order("created_at", { ascending: false }).limit(20);
    if (!$("#annList", m)) return;
    box.innerHTML = !data?.length ? `<div class="empty">${L("Koi announcement nahi", "No announcements")}</div>` : `<div class="hlist">${data.map((a) => `<div class="hrow">
        <div class="hmain"><div class="hdet" style="color:var(--tx)">${h(a.body)}</div><div class="hmeta">${h(a.created_by ? userName(a.created_by) : "System")} · ${h(ago(a.created_at))}</div></div>
        <button class="btn sm ghost icon" data-anndel="${a.id}" title="${h(L("Delete", "Delete"))}" aria-label="Delete announcement">${ic("trash")}</button></div>`).join("")}</div>`;
    $$("[data-anndel]", box).forEach((b) => b.onclick = async () => { if (await deleteAnnouncement(+b.dataset.anndel)) drawList(); });
  };
  drawList();
  m.querySelector("#annS").onclick = (e) => busy(e.target, async () => {
    const body = $("#annT").value.trim(); if (!body) return;
    const { error } = await sb.from("announcements").insert({ body, created_by: S.me.id, expires_at: new Date(Date.now() + 3 * 864e5).toISOString() });
    if (error) throw error; closeModal(); toast("Announcement bhej diya ✔");
  });
};

// ---------------------------------------------------------------------
//  TODAY — calling queue
// ---------------------------------------------------------------------
let queueIds = [];
// free leads of my team's products (or without a product): the others can be seen with the Privacy switch OFF, but not locked
const myPool = (q) => { const c = isAdmin() ? null : S.teamsById?.get(S.me.team_id)?.categories;
  return c?.length ? q.or(`category.is.null,category.in.(${c.map((x) => `"${String(x).replace(/["\\]/g, "\\$&")}"`).join(",")})`) : q; };
VIEWS.today = async (el) => {
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const cols = "id, company, contact_name, phone, city, area, industry, category, status, score, next_follow_up, call_count, last_contacted, source";
  const [{ data: due }, { data: fresh }, { data: pool }, { data: st }] = await Promise.all([
    sb.from("leads").select(cols).eq("owner_id", S.me.id).in("status", OPEN_STATUSES).lte("next_follow_up", end.toISOString()).order("next_follow_up").limit(100),
    sb.from("leads").select(cols).eq("owner_id", S.me.id).eq("status", "new").is("next_follow_up", null).order("score", { ascending: false }).order("created_at", { ascending: false }).limit(60),
    myPool(sb.from("leads").select(cols).is("owner_id", null).eq("status", "new")).order("score", { ascending: false }).order("created_at", { ascending: false }).limit(30),
    sb.rpc("dashboard_stats"),
  ]);
  const target = S.me.daily_target || 40, done = st?.my_calls_today || 0;
  queueIds = [...(due || []), ...(fresh || [])].map((l) => l.id);
  poolIds = (pool || []).map((l) => l.id);
  const card = (l) => `
    <div class="card qi" data-act="lead" data-id="${l.id}">
      <div style="min-width:0"><h4>${h(l.company)} ${l.score >= 70 ? '<span class="badge good">🔥 Hot</span>' : ""}</h4>
        <div class="meta"><span>${h([l.area, l.city].filter(Boolean).join(", "))}</span><span>${h(l.industry || l.category)}</span>${statusBadge(l.status)}${followBadge(l.next_follow_up)}${l.call_count ? `<span>${l.call_count} calls</span>` : ""}${l.source === "google_places" || l.source === "indiamart" ? '<span class="badge acc">🆕 Auto</span>' : ""}</div></div>
      <div class="acts">${l.owner_id ? (l.phone ? `<a class="btn" href="${h(telHref(l.phone))}" data-stop>${ic("phone")} ${h(l.phone)}</a>` : "") : `<span class="badge">🔓 Free</span>`}<button class="btn primary" data-act="lead" data-id="${l.id}">${l.owner_id ? "Open" : "🔒 Lock & open"}</button></div>
    </div>`;
  el.innerHTML = `
  ${isMgr() ? `<div class="row" style="margin-bottom:16px;justify-content:flex-end"><button class="btn primary" data-act="callNext" ${queueIds.length || poolIds.length ? "" : "disabled"}>${ic("next")} Next lead call karo</button></div>`
  : `<div class="card" style="padding:16px;margin-bottom:16px"><div class="row"><div><div class="mu">Aaj ka target</div><div style="font-size:24px;font-weight:700">${done} / ${target} calls</div></div>
    <div style="flex:1;min-width:160px"><div class="meter" style="height:10px"><i style="width:${Math.min(100, (done / target) * 100)}%"></i></div></div>
    <button class="btn primary" data-act="callNext" ${queueIds.length || poolIds.length ? "" : "disabled"}>${ic("next")} Next lead call karo</button></div></div>`}
  <div class="sec-t">⏰ Follow-ups due (${(due || []).length})</div>
  <div class="queue">${(due || []).map(card).join("") || '<div class="card empty">Koi follow-up due nahi</div>'}</div>
  <div class="sec-t" style="margin-top:22px">🆕 Fresh leads (${(fresh || []).length})</div>
  <div class="queue">${(fresh || []).map(card).join("") || `<div class="card empty"><b>${L("Aapke naam koi fresh lead nahi", "No fresh leads assigned to you")}</b>${L('Neeche free pool se lo — ya "Next lead" dabao, system apne aap agla free lead lock kar dega.', 'Pick one from the free pool below — or press "Call next lead" and the system locks the next free lead for you.')}</div>`}</div>
  <div class="sec-t" style="margin-top:22px">🔓 Free pool — jo pehle lock kare uska (${st?.pool_free ?? (pool || []).length})</div>
  <div class="queue">${(pool || []).map(card).join("") || `<div class="card empty">Pool khaali hai${isMgr() ? " — Automation se naye leads lao" : ""}</div>`}</div>`;
  $$("[data-stop]", el).forEach((a) => a.addEventListener("click", (e) => e.stopPropagation()));
};
let poolIds = [];
ACT.callNext = (b) => busy(b, async () => {
  if (queueIds.length) return openLead(queueIds[0], { queue: true });
  for (const id of poolIds.slice(0, 15)) {                 // grab the next free lead nobody else took — lock + load together
    const [r, bundle] = await Promise.all([claim("lead", id), leadBundle(id)]);
    if (r.ok) {
      poolIds = poolIds.filter((x) => x !== id); softRefresh();
      const [{ data: l }, { data: acts }, { data: tasks }, { data: lhist }, { data: mails }] = bundle;
      if (!l) return openLead(id, { queue: true });
      return openLead(id, { queue: true, have: { l: { ...l, owner_id: S.me.id, locked_at: new Date().toISOString(), lock_until: r.until || l.lock_until }, acts, tasks, lhist, mails } });
    }
    if (r.reason === "limit") return toast(claimFailMsg(r), true);
  }
  toast("Abhi koi free lead nahi mila — refresh karke dekho", true);
});

// ---------------------------------------------------------------------
//  LEAD DRAWER
// ---------------------------------------------------------------------
function closeDrawer() { $$(".drawer, .scrim:not(.m)").forEach((n) => n.remove()); }

let leadSeq = 0;   // only the latest openLead() call may draw (stops two drawers stacking on double-click / double route)
// a lock's end: a won customer's lock never ends ("infinity" in the database)
const lockTill = (u) => { const d = u ? new Date(u) : null; return !d || isNaN(d) || d.getFullYear() > 9000 ? L("hamesha ke liye (won)", "permanently (won)") : L("till ", "until ") + dt(u); };
// everything the lead drawer shows, in one round (also used to prefetch the next lead of the queue)
const leadBundle = (id) => Promise.all([
  sb.from("leads").select("*").eq("id", id).single(),
  sb.from("activities").select("*").eq("lead_id", id).order("created_at", { ascending: false }).limit(100),
  sb.from("tasks").select("*").eq("lead_id", id).eq("done", false).order("due_at"),
  sb.from("lock_history").select("*").eq("entity", "lead").eq("entity_id", id).order("at", { ascending: false }).limit(30),
  sb.from("email_messages").select("id, direction, counterpart, subject, snippet, intent, created_at, sent_at, sent_state, user_id").eq("lead_id", id).is("dropped_at", null).order("created_at", { ascending: false }).limit(20),
  sb.from("lead_lines").select("id, line, owner_id, lock_until, locked_at").eq("lead_id", id).order("id"),
]);
let nextPre = null;      // { id, p, at } the next queue lead, already loading
async function openLead(id, opt = {}) {
  const seq = ++leadSeq;
  const panelP = leadPanelData(id), salesP = Promise.resolve(sb.rpc("customer_sales", { p_from: null, p_to: null, p_q: null, p_cat: null, p_owner: null, p_lead: id, p_limit: 1 }));   // starts now (supabase queries are lazy)
  // opt.have = the drawer's own data, just changed on this screen (e.g. after "Lock & start") → draw at once, no refetch
  const hv = opt.have; opt = { ...opt, have: undefined };
  const pre = nextPre && nextPre.id === id && Date.now() - nextPre.at < 60e3 ? nextPre.p : null; if (pre) nextPre = null;
  const [{ data: l, error }, { data: acts }, { data: tasks }, { data: lhist }, { data: mails }, { data: lnRows }] = hv
    ? [{ data: hv.l, error: null }, { data: hv.acts }, { data: hv.tasks }, { data: hv.lhist }, { data: hv.mails }, { data: hv.lines }]
    : await (pre || leadBundle(id));
  // working through a queue: the next lead starts loading now, so "next" opens at once
  if (opt.queue && !hv) { const nx = queueIds.filter((x) => x !== id)[0]; if (nx && nextPre?.id !== nx) nextPre = { id: nx, p: leadBundle(nx), at: Date.now() }; }
  const lastDrop = (lhist || []).find((x) => !x.to_user && x.reason);
  if (error?.code === "PGRST116") {
    // privacy ON: someone else holds it → show who and offer a request (v230); details stay hidden
    const { data: pk } = await sb.rpc("locked_peek", { p_q: null, p_id: id, p_limit: 1 });
    if (seq === leadSeq && pk?.[0]) return requestAccess("lead", pk[0]);
    return toast(L("Ye lead nahi mila — shayad delete ho gaya hai ya aapke access mein nahi hai", "Lead not found — it may have been deleted or is outside your access"), true);
  }
  if (error) return fail(error);
  if (seq !== leadSeq) return;
  const SC = isEn() ? SCRIPTS_EN : SCRIPTS, sc = SC[l.category] || SC["IT Hardware"];
  const name = S.me.full_name.split(" ")[0];
  // v238 · product lines: someone else holds the lead, I hold my own line on it → call / mail / note / task / quote, not edit the lead
  const lines = activeLines(lnRows), mineLn = myLine(lines);
  l._myLine = !!mineLn;
  const lk = lockOf(l), canEdit = ownsLead(l), see = canWork(l), lineOnly = see && !canEdit;   // only the holder (or a manager / line holder) sees full contact
  const ownLn = lk.free ? null : l.owner_line;
  const takenLines = [ownLn, ...lines.map((x) => x.line)].filter(Boolean);
  const lineUntil = (u) => (new Date(u).getFullYear() > 9000 ? L("permanent (won)", "permanent (won)") : lockTill(u));
  const linesHtml = lk.free && !lines.length ? "" : `<div class="llines">
      ${lk.mine ? `<div class="llrow own"><span>🔒 ${L("Meri line", "My line")}</span><select class="input" id="ownLine" aria-label="${h(L("Meri product line", "My product line"))}"><option value="">${L("— sab / chuna nahi —", "— all / not set —")}</option>${CATEGORIES.filter((c) => c === ownLn || !lines.some((x) => x.line.toLowerCase() === c.toLowerCase())).map((c) => `<option ${c === ownLn ? "selected" : ""}>${h(c)}</option>`).join("")}</select><small>${L("Chuno to wo line koi aur nahi le payega", "Set it and nobody else can take that line")}</small></div>`
        : ownLn ? `<div class="llrow"><span>🔒 <b>${h(ownLn)}</b></span><span>${h(lk.holder)}</span></div>` : ""}
      ${lines.map((x) => `<div class="llrow${x.owner_id === S.me.id ? " llme" : ""}"><span>🧩 <b>${h(x.line)}</b></span><span>${h(x.owner_id === S.me.id ? L("Aap", "You") : userName(x.owner_id))} · <small>${h(lineUntil(x.lock_until))}</small></span>${mayEdit(x.owner_id) ? `<button class="btn sm ghost" data-llrel="${x.id}">🔓 ${x.owner_id === S.me.id ? L("Chhodo", "Release") : L("Hatao", "Remove")}</button>` : ""}</div>`).join("")}
      ${lk.other && !mineLn && !bossOf(l) ? `<button class="btn sm" data-pitch>🧩 ${L("Apna product pitch karo", "Pitch my product")}</button>` : ""}
    </div>`;
  // another person called / mailed / met this customer in the last day → say so before I call
  const recentOther = see ? (acts || []).find((a) => a.user_id && a.user_id !== S.me.id && ["call", "email", "whatsapp", "meeting"].includes(a.kind)
    && Date.now() - new Date(a.created_at).getTime() < 864e5) : null;
  // same lead already open (after a call / status change)? swap the content in place — no flicker, keep scroll
  const prevD = document.querySelector(".drawer"), same = prevD && +prevD.dataset.id === l.id;
  const keepTop = same ? prevD.querySelector(".drawer-b")?.scrollTop || 0 : 0;
  closeDrawer();
  const scrim = document.createElement("div"); scrim.className = "scrim" + (same ? " still" : ""); scrim.onclick = closeDrawer;
  const d = document.createElement("aside"); d.className = "drawer" + (same ? " still" : ""); d.setAttribute("role", "dialog"); d.setAttribute("aria-label", l.company);
  d.dataset.id = l.id; d.dataset.queue = opt.queue ? "1" : "";
  const actIc = { call: "📞", note: "📝", email: "✉️", whatsapp: "💬", meeting: "🤝", status: "🔁", assign: "👤", system: "⚙️" };
  d.innerHTML = `
    <div class="drawer-h">
      <div class="row" style="flex-wrap:nowrap;align-items:flex-start"><div style="min-width:0;flex:1"><h2>${h(l.company)}</h2>
        <div class="mu" style="font-size:13px">${h([l.contact_name, l.designation].filter(Boolean).join(" · "))}${l.contact_name ? " · " : ""}${h([l.area, l.city].filter(Boolean).join(", "))}</div></div>
        <button class="btn ghost icon" data-dclose aria-label="Close">${ic("x")}</button></div>
      <div class="row" style="margin-top:8px">${statusBadge(l.status)}<span class="badge">${h(l.category)}</span><span class="badge ${l.score >= 70 ? "good" : ""}">Score ${l.score}</span><span class="badge">${h(SOURCES[l.source] || l.source)}</span>${followBadge(l.next_follow_up)}</div>
      ${lk.mine ? `<div class="lockbar mine">🔒 <div><b>Aap is lead pe kaam kar rahe ho</b><small>Lock ${lk.until && new Date(lk.until).getFullYear() > 9000 ? "permanent (won)" : h(lockTill(lk.until))} · har call / email pe apne aap badhta hai</small></div><button class="btn sm" data-lk="release">🔓 Release</button></div>`
      : lk.other && mineLn ? `<div class="lockbar mine">🧩 <div><b>${L(`Aap is customer pe ${h(mineLn.line)} bech rahe ho`, `You're selling ${h(mineLn.line)} to this customer`)}</b><small>${L(`Lead ${h(lk.holder)} ke paas hai — status / details wahi badlenge. Aapki line ${h(lineUntil(mineLn.lock_until))} · har call / email pe badhti hai.`, `The lead is with ${h(lk.holder)} — they change its status / details. Your line ${h(lineUntil(mineLn.lock_until))} · renews with every call / email.`)}</small></div></div>`
      : lk.other ? `<div class="lockbar other">🔒 <div><b>${h(lk.holder)} is lead pe kaam kar raha/rahi hai</b><small>${L(`Locked ${h(ago(l.locked_at))} · ${h(lockTill(lk.until))}. Aap dekh sakte ho, par call / email / edit sirf ${h(lk.holder)} karega — ya apna product pitch karo (🧩 neeche).`, `Locked ${h(ago(l.locked_at))} · ${h(lockTill(lk.until))}. You can view it, but only ${h(lk.holder)} can call / email / edit — or pitch your own product (🧩 below).`)}</small></div>
          ${bossOf(l) ? `<button class="btn sm" data-lk="force">Force release</button>` : `<button class="btn sm primary" data-lk="request">🙋 Request access</button>`}</div>`
      : `<div class="lockbar free">🔓 <div><b>Free lead</b><small>Jo pehle lock karega, wahi kaam karega. Lock karte hi number dikhega.</small>${lastDrop ? `<small class="lastdrop">↩ ${L("Pichhli baar", "Last time")}: ${h(userName(lastDrop.from_user))} ${L("ne chhoda", "dropped it")} — “${h(lastDrop.reason)}” · ${h(ago(lastDrop.at))}</small>` : ""}</div><button class="btn sm primary" data-lk="claim">🔒 Lock karke shuru karo</button></div>`}
      ${linesHtml}
      ${recentOther ? `<div class="llwarn">⚠️ ${L(`<b>${h(userName(recentOther.user_id))}</b> ne ${h(ago(recentOther.created_at))} is customer se baat ki (${h(recentOther.kind)}) — call se pehle neeche Activity dekh lo`, `<b>${h(userName(recentOther.user_id))}</b> contacted this customer ${h(ago(recentOther.created_at))} (${h(recentOther.kind)}) — check the Activity below before you call`)}</div>` : ""}
      <div class="contact">
        ${l.phone ? (see ? `<a class="btn primary" href="${h(telHref(l.phone))}">${ic("phone")} ${h(l.phone)}</a><button class="btn icon" data-copy="${h(l.phone)}" title="Copy" aria-label="Copy number">${ic("copy")}</button>`
          : lk.free ? `<button class="btn primary" data-lk="claimcall">${ic("phone")} Lock & call</button>` : `<span class="btn" aria-disabled="true">${ic("phone")} ${h(maskPhone(l.phone))}</span>`) : ""}
        ${see || lk.free ? `<button class="btn" data-comp="email">${ic("mail")} Email</button><button class="btn" data-comp="whatsapp">${ic("wa")} WhatsApp</button>` : ""}
        <button class="btn" data-recchat="lead:${l.id}" title="${h(L("Is lead ke baare mein team se baat", "Talk to the team about this lead"))}">💬 Chat</button>
        ${see ? (l.alt_phones || []).map((p) => `<a class="btn sm" href="${h(telHref(p))}">${h(p)}</a>`).join("") : ""}
      </div>
    </div>
    <div class="drawer-b">
      <div class="lsales" id="lSales" hidden></div>
      ${canEdit || (l.products || []).length ? `<div class="lprods" id="lProds"></div>` : ""}
      ${see ? `<div class="card" style="padding:14px">
        <div class="sec-t" style="margin:0 0 8px">Call ka result${lineOnly ? ` <span class="mu" style="font-weight:400">· ${L("sirf aapki activity mein jayega", "goes to your activity only")}</span>` : ""}</div>
        <textarea class="input" id="callNote" placeholder="${h(L("Short note (optional) — kisse baat hui, kya bola…", "Short note (optional) — who you spoke to, what they said…"))}" maxlength="1000" style="min-height:56px;margin-bottom:8px"></textarea>
        <div class="outcomes">${OUTCOMES.filter(([k]) => !(lineOnly && ["won", "wrong_number"].includes(k))).map(([k, lab, tone]) => `<button class="btn ${tone === "good" ? "primary" : ""} ${tone === "bad" ? "danger" : ""}" data-out="${k}">${h(lab)}</button>`).join("")}</div>
        ${canEdit ? `<div class="row" style="margin-top:12px"><span class="mu" style="font-size:12.5px">Follow-up:</span>
          ${[["+3h", 3], ["Kal", 24], ["+3 din", 72], ["+1 hafta", 168]].map(([lab, hr]) => `<button class="chip" data-fu="${hr}">${lab}</button>`).join("")}
          <input type="datetime-local" class="input" id="fuAt" style="width:auto;height:28px" value="${h(toLocalInput(l.next_follow_up))}" aria-label="Follow-up date"><button class="btn sm" data-fu="custom">Set</button>
          ${l.next_follow_up ? `<button class="btn sm ghost" data-fu="clear">Clear</button>` : ""}</div>` : ""}
        ${opt.queue ? `<div class="row" style="margin-top:12px"><button class="btn right" data-next>${ic("next")} Skip → next lead</button></div>` : ""}
      </div>` : ""}

      <details class="card sec" ${l.call_count ? "" : "open"}><summary>🎯 Call script — ${h(l.category)}</summary><div class="card-b"><div class="script">
        <p><b>Intro:</b> ${L(`Namaste, main ${h(name)} bol raha/rahi hoon ${h(CONFIG.COMPANY)} se.`, `Hello, this is ${h(name)} from ${h(CONFIG.COMPANY)}.`)} ${h(sc.open)}</p>
        <p><b>Poocho:</b> ${h(sc.ask)}</p><p><b>Value:</b> ${h(sc.value)}</p><p><b>Close:</b> ${h(sc.close)}</p></div></div></details>

      <div class="card sec"><div class="card-h"><h3>Details</h3><span class="sp"></span>${canEdit ? `<button class="btn sm" data-edit>Edit</button>` : ""}</div><div class="card-b" id="ldet">
        <dl class="kv">
          <dt>Owner</dt><dd>${bossOf(l) ? `<select class="input" id="ownSel" style="height:30px">${'<option value="">— Unassigned —</option>' + assignable().map((u) => `<option value="${u.id}" ${u.id === l.owner_id ? "selected" : ""}>${h(u.full_name)} (${h(ROLE[u.role])})</option>`).join("")}</select>` : h(userName(l.owner_id))}</dd>
          <dt>Status</dt><dd>${canEdit ? `<select class="input" id="stSel" style="height:30px">${STATUSES.map(([k, lab]) => `<option value="${k}" ${k === l.status ? "selected" : ""}>${lab}</option>`).join("")}</select>` : statusBadge(l.status)}</dd>
          <dt>Deal value</dt><dd>${l.deal_value ? inr(l.deal_value) : "—"}</dd>
          <dt>Industry</dt><dd>${h(l.industry || "—")}</dd>
          ${l.gstin || l.address || l.state ? `<dt>GSTIN</dt><dd class="mono" data-raw>${h(l.gstin || "—")}</dd><dt>Address</dt><dd data-raw>${h([l.address, l.state, l.pincode].filter(Boolean).join(", ") || "—")}</dd>` : ""}
          <dt>Products</dt><dd>${(l.products || []).map((p) => `<span class="badge" style="margin:0 4px 4px 0">${h(p)}</span>`).join("") || "—"}</dd>
          <dt>Email</dt><dd>${h(see ? l.email || "—" : l.email ? maskEmail(l.email) : "—")}</dd>
          <dt>Emails</dt><dd>${l.email_count || 0} bheje · ${l.reply_count || 0} replies${l.last_reply_at ? " · last reply " + h(ago(l.last_reply_at)) : ""}</dd>
          <dt>Website</dt><dd>${l.website && /^https?:\/\//i.test(l.website) ? `<a href="${h(l.website)}" target="_blank" rel="noopener noreferrer">${h(l.website)}</a>` : h(l.website || "—")}</dd>
          <dt>Calls</dt><dd>${l.call_count} · last ${h(ago(l.last_contacted))}</dd>
          <dt>Added</dt><dd>${h(dOnly(l.created_at))} · ${h(SOURCES[l.source] || l.source)}</dd>
          <dt>Notes</dt><dd style="white-space:pre-wrap">${h(l.notes || "—")}</dd>
        </dl></div></div>

      <div class="card sec"><div class="card-h"><h3>Tasks</h3><span class="sp"></span>${see ? `<button class="btn sm" data-task>${ic("plus")} Task</button>` : ""}</div><div class="card-b" style="padding:6px 16px">
        ${(tasks || []).map((t) => `<label class="row check" style="padding:6px 0"><input type="checkbox" data-tdone="${t.id}"> <span style="flex:1">${h(t.title)}</span> ${followBadge(t.due_at)}</label>`).join("") || '<div class="mu" style="padding:8px 0">Koi open task nahi</div>'}
      </div></div>

      <div id="lFiles"></div>
      <div id="lpanel"></div>

      <div class="row sec">
        ${see ? `<button class="btn" data-note>${ic("file")} Note add karo</button>
        ${canEdit ? `<button class="btn" data-mkrfq>${ic("inbox")} RFQ banao</button>` : ""}
        <button class="btn" data-mkq>${ic("file")} Quotation banao</button>` : ""}
        ${isAdmin() ? `<button class="btn danger right" data-del>${ic("trash")} Delete</button>` : ""}
      </div>

      ${(mails || []).length ? `<div class="card sec"><div class="card-h"><h3>✉️ Emails</h3><span class="sp"></span><a href="#/inbox" class="mu">Inbox →</a></div><div class="card-b" style="padding:4px 16px">
        ${mails.map((e) => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line);flex-wrap:nowrap;cursor:${e.direction === "in" ? "pointer" : "default"}" ${e.direction === "in" ? `data-mail="${e.id}"` : ""}>
          <span>${e.direction === "in" ? "📩" : e.sent_state === "draft" ? "📝" : "📤"}</span><div style="min-width:0;flex:1"><div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${h(e.subject || "(no subject)")}</b>${draftTag(e)}</div>
          <div class="mu" style="font-size:12px">${e.direction === "in" ? "From " : "To "}${h(e.counterpart)} · ${h(ago(e.sent_at || e.created_at))} · ${h(userName(e.user_id))}</div></div></div>`).join("")}
      </div></div>` : ""}

      <details class="card sec"><summary>🔐 ${L("Lock history", "Lock history")} (${(lhist || []).length})</summary><div class="card-b" style="padding:4px 16px">${lockHistoryHtml(lhist)}</div></details>

      <div class="card sec"><div class="card-h"><h3>Activity</h3></div><div class="card-b" style="padding:4px 16px">
        <ul class="timeline">${(acts || []).map((a) => `<li><span class="ic">${actIc[a.kind] || "•"}</span><div><div>${a.outcome ? `<b>${h(OUTCOME[a.outcome]?.[1] || a.outcome)}</b> ` : ""}${h(a.body || (a.kind === "call" ? "" : a.kind))}</div><div class="t">${h(userName(a.user_id))} · ${h(dt(a.created_at))}</div></div></li>`).join("") || '<li><span></span><span class="mu">Abhi koi activity nahi</span></li>'}</ul>
      </div></div>
    </div>`;
  document.body.append(scrim, d);
  // files kept on the lead (e.g. a PO photo saved from the team chat)
  import("./files.js").then(async (F) => { const rows = await F.loadFiles("lead_id", l.id), box = d.querySelector("#lFiles"); if (!box || !rows.length) return;
    box.innerHTML = `<div class="card sec"><div class="card-h"><h3>📁 ${L("Files", "Files")} (${rows.length})</h3></div><div class="card-b">${F.filesHtml(rows)}</div></div>`; F.wireFiles(box, rows); }).catch(() => {});
  if (keepTop) { const b = d.querySelector(".drawer-b"); if (b) b.scrollTop = keepTop; }
  const reopen = () => openLead(id, opt);
  leadPanel($("#lpanel", d), l, reopen, panelP).catch(() => {});
  const after = () => { softRefresh(); refreshBadges(); };
  d.querySelector("[data-dclose]").onclick = closeDrawer;
  $$("[data-mail]", d).forEach((x) => x.onclick = () => { closeDrawer(); location.hash = "#/inbox/" + x.dataset.mail; });
  drawLeadProducts($("#lProds", d), l, canEdit, reopen);
  import("./sales.js").then((x) => x.leadSalesLine($("#lSales", d), l.id, salesP)).catch(() => {});
  $$("[data-comp]", d).forEach((b) => b.onclick = async () => {
    if (!(await ensureWork("lead", l))) return;
    openComposer({ channel: b.dataset.comp, lead: l, onSent: reopen });
  });
  $$("[data-lk]", d).forEach((b) => b.onclick = () => busy(b, async () => {
    const a = b.dataset.lk;
    if (a === "claim" || a === "claimcall") {
      // at once: the bar already says it is becoming yours (the server answers in a moment)
      const bar = $(".lockbar", d);
      if (bar) { bar.className = "lockbar mine pending"; bar.innerHTML = `🔒 <div><b>${L("Aapke naam lock ho raha hai…", "Locking it to you…")}</b><small>${h(S.me.full_name)}</small></div>`; }
      applyLock("lead", { id, owner_id: S.me.id, lock_until: new Date(Date.now() + 864e5).toISOString() });   // my screen: at once
      const r = await claim("lead", id);
      if (!r.ok) {
        applyLock("lead", l);                                                                                  // not mine after all → back
        if (r.reason === "company" && r.lead_id) toastAction(claimFailMsg(r), L("Wo lead kholo", "Open that lead"), () => openLead(r.lead_id), 9000);
        else toast(claimFailMsg(r), true);
        return reopen();
      }
      toast(claimOkMsg(r)); after();
      applyLock("lead", { id, owner_id: S.me.id, lock_until: r.until || l.lock_until });
      if (a === "claimcall" && l.phone) location.href = telHref(l.phone);
      // yours now: draw the drawer straight from what is already here (number, call buttons, edit) — no reload
      const now = new Date().toISOString();
      const l2 = { ...l, owner_id: S.me.id, locked_at: now, lock_until: r.until || l.lock_until };
      const h2 = [{ entity: "lead", entity_id: id, why: "claim", from_user: null, to_user: S.me.id, at: now, reason: null }, ...(lhist || [])];
      const out = await openLead(id, { ...opt, have: { l: l2, acts, tasks, lhist: h2, mails, lines: lnRows } });
      FX.lockFlash(); return out;
    }
    if (a === "release" || a === "force") {
      const why = await askRelease({ force: a === "force", holder: lk.holder, used: dropsUsed(lhist) });
      if (why === false) return;
      const bar = $(".lockbar", d);
      if (bar) { bar.className = "lockbar free pending"; bar.innerHTML = `🔓 <div><b>${L("Release ho raha hai…", "Releasing…")}</b></div>`; }
      applyLock("lead", { id, owner_id: null, lock_until: null });                                            // my screen: at once
      const { data, error: e1 } = await sb.rpc("release", { p_entity: "lead", p_id: id, p_reason: why });
      if (e1 || !data?.ok) applyLock("lead", l);
      if (e1) { reopen(); throw e1; }
      toast(a === "force" ? (data?.ok ? L("🔓 Lock hata diya — lead pool mein hai", "🔓 Lock removed — lead is in the pool") : L("Release nahi hua", "Couldn't release")) : releasedMsg(data), !data?.ok || !!data?.banned_until); after();
      if (data?.ok) { applyLock("lead", { id, owner_id: null, lock_until: null }); }
      if (opt.queue) return nextInQueue(id);
      if (!data?.ok) return reopen();
      // free now: draw straight from what's on screen (no reload)
      const now = new Date().toISOString();
      const h2 = [{ entity: "lead", entity_id: id, why: a === "force" ? "manager" : "release", from_user: l.owner_id, to_user: null, at: now, reason: why || null }, ...(lhist || [])];
      return openLead(id, { ...opt, have: { l: { ...l, owner_id: null, lock_until: null, locked_at: null }, acts, tasks, lhist: h2, mails, lines: lnRows } });
    }
    if (a === "request") return requestAccess("lead", l);
  }));
  // v238 · product lines
  d.querySelector("[data-pitch]")?.addEventListener("click", async () => { if (await pitchLine(l, takenLines)) reopen(); });
  $$("[data-llrel]", d).forEach((b) => b.onclick = () => busy(b, async () => {
    const x = lines.find((y) => y.id === +b.dataset.llrel); if (!x) return;
    if (!(await confirmBox(x.owner_id === S.me.id ? L(`“${x.line}” line chhodni hai? Number phir chhup jayega.`, `Release the “${x.line}” line? The number will be hidden again.`) : L(`${userName(x.owner_id)} ki “${x.line}” line hatani hai?`, `Remove ${userName(x.owner_id)}'s “${x.line}” line?`), L("Haan", "Yes"), { danger: true }))) return;
    const { data, error: e1 } = await sb.rpc("release_line", { p_id: x.id, p_reason: null });
    if (e1) throw e1;
    if (!data?.ok) return toast(L("Ye line aapki nahi hai", "This line isn't yours"), true);
    toast(L("🔓 Line chhod di", "🔓 Line released")); after(); reopen();
  }));
  $("#ownLine", d)?.addEventListener("change", async (e) => {
    const v = e.target.value || null;
    const { data: ok, error: e1 } = await sb.from("leads").update({ owner_line: v }).eq("id", id).select("id");
    if (e1) { e.target.value = ownLn || ""; return fail(e1); }
    if (!ok?.length) { toast("Lead ab aapke paas locked nahi hai", true); return reopen(); }
    l.owner_line = v; toast(v ? L(`🔒 Aapki line: ${v}`, `🔒 Your line: ${v}`) : L("Line hata di", "Line cleared"));
  });
  d.querySelector("[data-copy]")?.addEventListener("click", async (e) => copyNote(await copyText(e.currentTarget.dataset.copy)));

  const setFollow = async (at) => {
    const { data: ok, error: e } = await sb.from("leads").update({ next_follow_up: at }).eq("id", id).select("id");
    if (e) return fail(e);
    if (!ok?.length) { toast("Lead ab aapke paas locked nahi hai", true); return reopen(); }
    toast(at ? "Follow-up set: " + dt(at) : "Follow-up hata diya"); after(); reopen();
  };
  $$("[data-fu]", d).forEach((b) => b.onclick = () => {
    const v = b.dataset.fu;
    if (v === "clear") return setFollow(null);
    if (v === "custom") { const x = $("#fuAt", d).value; return x ? setFollow(new Date(x).toISOString()) : toast("Date choose karo", true); }
    setFollow(new Date(Date.now() + +v * 3600e3).toISOString());
  });

  $$("[data-out]", d).forEach((b) => b.onclick = () => busy(b, async () => {
    const [k, lab, , st, hrs] = OUTCOME[b.dataset.out];
    let value = null;
    if (k === "won" && !lineOnly) {
      const v = prompt("Deal value (₹) — optional", l.deal_value || "");
      if (v === null) return;
      value = Number(String(v).replace(/[^\d.]/g, "")) || null;
    }
    const { error: e1 } = await sb.from("activities").insert({ lead_id: id, kind: "call", outcome: k, body: $("#callNote", d).value.trim() || null });
    if (e1) throw e1;
    const upd = {};
    if (lineOnly) { toast("✔ " + lab); after(); return reopen(); }      // the lead's status / follow-up stay the holder's
    if (st) upd.status = st;
    if (hrs) upd.next_follow_up = new Date(Date.now() + hrs * 3600e3).toISOString();
    else if (st) upd.next_follow_up = null;
    if (value) upd.deal_value = value;
    if (Object.keys(upd).length) { const { error: e2 } = await sb.from("leads").update(upd).eq("id", id).select("id"); if (e2) throw e2; }
    if (k === "won") FX.celebrate(b);
    toast("✔ " + lab + (hrs ? L(" · follow-up " + (hrs < 24 ? hrs + " ghante" : Math.round(hrs / 24) + " din") + " baad", " · follow-up in " + (hrs < 24 ? hrs + " hours" : Math.round(hrs / 24) + " days")) : ""));
    after();
    if (opt.queue) return nextInQueue(id);
    reopen();
  }));
  d.querySelector("[data-next]")?.addEventListener("click", () => nextInQueue(id));

  $("#stSel", d)?.addEventListener("change", async (e) => {
    const v = e.target.value;
    if ((v === "won" || v === "lost") && !(await confirmBox(v === "won" ? L(`🎉 "${l.company}" — deal pakki? Status Won ho jayega.`, `🎉 "${l.company}" — deal won? The status becomes Won.`) : L(`"${l.company}" ko Lost mark karna hai?`, `Mark "${l.company}" as lost?`),
      v === "won" ? L("Haan, Won", "Yes, won") : L("Haan, Lost", "Yes, lost"), { danger: v === "lost", icon: v === "won" ? "🏆" : "" }))) { e.target.value = l.status; return; }
    const { data: ok, error: e1 } = await sb.from("leads").update({ status: v }).eq("id", id).select("id");
    if (e1) return fail(e1);
    if (!ok?.length) { toast("Lead ab aapke paas locked nahi hai", true); return reopen(); }
    await sb.from("activities").insert({ lead_id: id, kind: "status", body: `Status → ${STATUS[v].l}` });
    if (v === "won") FX.celebrate(e.target);
    toast("Status updated"); after(); reopen();
  });
  $("#ownSel", d)?.addEventListener("change", async (e) => {
    const to = e.target.value || null;
    if (!(await confirmBox(to ? L(`"${l.company}" ${userName(to)} ko dena hai?`, `Give "${l.company}" to ${userName(to)}?`) : L(`"${l.company}" ko free pool mein daalna hai?`, `Put "${l.company}" back in the free pool?`), L("Haan", "Yes")))) { e.target.value = l.owner_id || ""; return; }
    const { error: e1 } = await sb.rpc("assign_leads", { ids: [id], owner: to });
    if (e1) return fail(e1);
    toast("Assigned to " + userName(e.target.value || null)); after(); reopen();
  });
  d.querySelector("[data-edit]")?.addEventListener("click", () => leadForm(l, reopen));
  d.querySelector("[data-note]")?.addEventListener("click", () => {
    const m = modal({ title: "Note", body: `<textarea class="input" id="nt" maxlength="4000" style="min-height:120px"></textarea>`, foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="ns">Save</button>` });
    m.querySelector("#ns").onclick = (e) => busy(e.target, async () => {
      const body = $("#nt").value.trim(); if (!body) return;
      const { error: e1 } = await sb.from("activities").insert({ lead_id: id, kind: "note", body }); if (e1) throw e1;
      closeModal(); reopen();
    });
  });
  d.querySelector("[data-task]")?.addEventListener("click", () => taskForm({ lead_id: id, title: "Call back: " + l.company }, reopen));
  $$("[data-tdone]", d).forEach((c) => c.onchange = async () => {
    const { error: e1 } = await sb.from("tasks").update({ done: true, done_at: new Date().toISOString() }).eq("id", c.dataset.tdone);
    if (e1) { c.checked = false; return fail(e1); } toast("Task done ✔"); reopen();
  });
  d.querySelector("[data-mkrfq]")?.addEventListener("click", () => rfqForm({ lead_id: id, company: l.company, contact: l.contact_name, phone: l.phone, email: l.email, city: l.city }));
  d.querySelector("[data-mkq]")?.addEventListener("click", () => quoteEditor({ lead_id: id, to_party: { name: l.company, contact: l.contact_name, email: l.email, address: l.address || [l.area, l.city].filter(Boolean).join(", "), state: l.state || "Maharashtra", gstin: l.gstin || "" }, items: [] }));
  d.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (!(await confirmBox(L(`"${l.company}" ko permanently delete karna hai?`, `Permanently delete "${l.company}"?`), "Delete"))) return;
    const { error: e1 } = await sb.from("leads").delete().eq("id", id); if (e1) return fail(e1);
    closeDrawer(); toast("Deleted"); after();
  });
}

function nextInQueue(cur) {
  queueIds = queueIds.filter((x) => x !== cur);
  if (queueIds.length) openLead(queueIds[0], { queue: true });
  else { closeDrawer(); toast("🎉 Queue khatam!"); }
}

function leadForm(l = {}, done) {
  const isNew = !l.id;
  const m = modal({
    title: isNew ? "Naya lead" : "Edit lead", wide: true,
    body: `<form id="lf"><div class="ldup" id="lDup" aria-live="polite" hidden></div><div class="grid2">
      <div><label class="f">Company *</label><input class="input" name="company" required maxlength="200" value="${h(l.company || "")}"></div>
      <div><label class="f">Contact person</label><input class="input" name="contact_name" maxlength="120" value="${h(l.contact_name || "")}"></div>
      <div><label class="f">Phone</label><input class="input" name="phone" maxlength="40" value="${h(l.phone || "")}" inputmode="tel"></div>
      <div><label class="f">Email</label><input class="input" name="email" type="email" maxlength="200" value="${h(l.email || "")}"></div>
      <div><label class="f">Designation</label><input class="input" name="designation" maxlength="120" value="${h(l.designation || "")}"></div>
      <div><label class="f">Website</label><input class="input" name="website" maxlength="300" value="${h(l.website || "")}"></div>
      <div><label class="f">Area</label><input class="input" name="area" maxlength="120" value="${h(l.area || "")}"></div>
      <div><label class="f">City</label><input class="input" name="city" maxlength="80" value="${h(l.city || "Mumbai")}"></div>
      <div><label class="f">Industry / type</label><input class="input" name="industry" maxlength="80" value="${h(l.industry || "")}" placeholder="Architect, CA firm, Hospital…"></div>
      <div><label class="f">Category</label><select class="input" name="category">${CATEGORIES.map((c) => `<option ${c === l.category ? "selected" : ""}>${c}</option>`).join("")}</select></div>
      <div><label class="f">Deal value (₹)</label><input class="input" name="deal_value" type="number" min="0" step="1" value="${h(l.deal_value || "")}"></div>
      <div><label class="f">Tags (comma)</label><input class="input" name="tags" maxlength="200" value="${h((l.tags || []).join(", "))}"></div>
      <div><label class="f">GSTIN</label><input class="input" name="gstin" maxlength="15" value="${h(l.gstin || "")}" style="text-transform:uppercase"></div>
      <div><label class="f">State</label><input class="input" name="state" maxlength="60" value="${h(l.state || "")}"></div>
      <div><label class="f">Address</label><input class="input" name="address" maxlength="500" value="${h(l.address || "")}"></div>
      <div><label class="f">Pincode</label><input class="input" name="pincode" maxlength="12" value="${h(l.pincode || "")}"></div>
    </div>
    <label class="f">${L("Products (jo customer ko chahiye) — email / WhatsApp inhi ke hisaab se banega", "Products (what the customer needs) — the email / WhatsApp is written from these")}</label><div id="lpP"></div>
    <label class="f">Notes</label><textarea class="input" name="notes" maxlength="5000">${h(l.notes || "")}</textarea>
    ${isNew && isMgr() ? `<label class="f">${L("Ye lead kisko?", "Who gets this lead?")}</label><select class="input" name="give_to">
      <option value="pool">🔓 ${L("Free pool mein daalo (koi bhi telecaller le sakta hai)", "Free pool (any telecaller can take it)")}</option>
      <option value="me">🔒 ${L("Mere paas rakho", "Keep it with me")}</option>
      ${assignable().filter((u) => u.id !== S.me.id).map((u) => `<option value="${u.id}">👤 ${h(u.full_name)} ${L("ko assign karo", "")}</option>`).join("")}</select>` : ""}</form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="lsave">Save</button>`,
  });
  const pp = productPicker($("#lpP", m), l.products || []);
  // ---- "this lead is already in the CRM": checked while typing (company, phone, email, GSTIN) and again on Save
  const WHY = { gstin: L("GSTIN same", "Same GSTIN"), phone: L("Phone same", "Same phone"), email: L("Email same", "Same email"), name: L("Company naam same", "Same company name"),
    domain: L("Same company email domain", "Same company email domain"), similar: L("Naam milta-julta", "Similar name") };
  let dupes = [], dupT = 0, dupSeq = 0;
  const dupCache = new Map();          // the same text again (typing back, Save) → no second question to the server
  const dupArgs = () => { const f = formData($("#lf", m)); return { p_company: f.company || null, p_phone: f.phone || null, p_email: f.email || null, p_gstin: f.gstin || null, p_exclude: l.id || null }; };
  const checkDupes = async () => {
    const seq = ++dupSeq, a = dupArgs(), key = JSON.stringify(a);
    // nothing worth asking yet: a 1–2 letter name, a half-typed phone / email
    const useful = (a.p_company || "").trim().length >= 3 || (a.p_phone || "").replace(/\D/g, "").length >= 10 || /@.+\./.test(a.p_email || "") || (a.p_gstin || "").length >= 15;
    if (!useful) { dupes = []; drawDupes(); return dupes; }
    if (dupCache.has(key)) { dupes = dupCache.get(key); drawDupes(); return dupes; }
    const { data, error } = await sb.rpc("lead_dupes", a);
    if (!error) dupCache.set(key, data || []);
    if (seq !== dupSeq || !m.isConnected) return error ? dupes : data || [];      // an older answer
    dupes = error ? [] : data || []; drawDupes(); return dupes;
  };
  const drawDupes = () => {
    const box = $("#lDup", m); if (!box) return;
    box.hidden = !dupes.length;
    if (!dupes.length) { box.innerHTML = ""; box.dataset.sig = ""; return; }
    const strong = dupes.some((d) => d.strong);
    box.className = "ldup " + (strong ? "bad" : "warn");
    const sig = JSON.stringify(dupes); if (box.dataset.sig === sig) return; box.dataset.sig = sig;
    box.innerHTML = `<div class="ldup-h">${strong ? "⚠️ " + L("Ye lead pehle se CRM mein hai", "This lead is already in the CRM") : "🔎 " + L("Milte-julte leads pehle se hain — check kar lo", "Similar leads already exist — please check")}</div>
      ${dupes.map((d) => `<div class="ldup-r"><div><b>${h(d.company)}</b> <span class="mu">${h([d.city, String(d.status || "").replace(/_/g, " ")].filter(Boolean).join(" · "))}</span>
        <div class="ldup-w">${(d.why || []).map((w) => `<span class="badge ${["gstin", "phone", "email", "name"].includes(w) ? "bad" : "warn"}">${h(WHY[w] || w)}</span>`).join("")}
          <span class="mu">${d.mine ? L("· aapki lead", "· your lead") : d.owner ? `· ${d.locked ? "🔒 " : ""}${h(d.owner)}` : L("· free pool", "· free pool")}</span></div></div>
        <button type="button" class="btn sm" data-dopen="${d.id}">${L("Kholo", "Open")}</button></div>`).join("")}`;
    $$("[data-dopen]", box).forEach((b) => b.onclick = () => { closeModal(); openLead(+b.dataset.dopen); });
  };
  let dupAt = 0;
  ["company", "phone", "email", "gstin"].forEach((n) => $(`[name="${n}"]`, m)?.addEventListener("input", () => {
    clearTimeout(dupT); dupT = setTimeout(checkDupes, 220);
    if (Date.now() - dupAt > 350) { dupAt = Date.now(); checkDupes(); }        // a match on the first letters shows while still typing
  }));
  ["company", "phone", "email", "gstin"].forEach((n) => $(`[name="${n}"]`, m)?.addEventListener("blur", () => { clearTimeout(dupT); checkDupes(); }));      // leaving the box → ask at once
  if (!isNew) setTimeout(checkDupes, 300);
  m.querySelector("#lsave").onclick = (e) => busy(e.target, async () => {
    const f = formData($("#lf", m));
    if (!f.company) return toast("Company naam zaroori hai", true);
    // the final check, with what is in the form right now
    const ds = await checkDupes(), byPhone = ds.find((d) => (d.why || []).includes("phone"));
    if (byPhone) { $(`[name="phone"]`, m)?.focus(); return toast(L(`Ye phone number pehle se "${byPhone.company}" lead mein hai — wahi lead kholo (upar "Kholo")`, `This phone number is already on the lead "${byPhone.company}" — open that lead (above, "Open")`), true); }
    const hard = ds.find((d) => d.strong);
    // a strong match: say so in the form and ask for a second Save (the form stays as typed)
    const dupKey = JSON.stringify(ds.filter((d) => d.strong).map((d) => d.id));
    if (hard && isNew && m.dataset.dupOk !== dupKey) {
      m.dataset.dupOk = dupKey;
      const why = (hard.why || []).map((w) => WHY[w] || w).join(", ");
      $("#lDup", m)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      e.target.dataset.l = "⚠️ " + L("Haan, phir bhi naya banao", "Yes, add it anyway");
      return toast(L(`"${hard.company}" pehle se CRM mein hai (${why}) — upar "Kholo" dabao, ya pakka naya hai toh Save dobara dabao`,
        `"${hard.company}" is already in the CRM (${why}) — press "Open" above, or press Save again if it really is new`), true, 8000);
    }
    f.products = (await pp).get();
    if (f.gstin) f.gstin = f.gstin.toUpperCase().replace(/\s/g, "");
    f.tags = f.tags ? f.tags.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10) : [];
    f.deal_value = f.deal_value ? Number(f.deal_value) : null;
    let res;
    const give = f.give_to; delete f.give_to;
    if (isNew) {
      // telecaller: always their own. manager/admin: pool (default), self, or a chosen person
      const mine = !isMgr() || give === "me";
      res = await sb.from("leads").insert({ ...f, source: "manual", created_by: S.me.id, owner_id: mine ? S.me.id : null,
        ...(mine && isMgr() ? { locked_at: new Date().toISOString(), lock_until: new Date(Date.now() + 3 * 864e5).toISOString() } : {}) }).select("id").single();
      if (!res.error && give && give !== "pool" && give !== "me") {
        const { error } = await sb.rpc("assign_leads", { ids: [res.data.id], owner: give });
        if (error) toast(L("Lead bana, par assign nahi hua: ", "Lead saved, but not assigned: ") + friendly(error), true);
      }
    } else res = await sb.from("leads").update(f).eq("id", l.id).select("id").single();
    if (res.error) throw res.error;
    closeModal(); toast(isNew ? (give === "pool" ? L("Lead pool mein add ho gaya ✔", "Lead added to the pool ✔") : "Lead add ho gaya ✔") : "Saved ✔"); softRefresh();
    if (isNew) openLead(res.data.id); else done?.();
  });
}

// products a lead of this category usually needs — one tap adds them
const PROD_HINTS = {
  "Design software": ["AutoCAD LT", "SketchUp Pro", "Revit", "Lumion Pro", "Enscape", "AEC Collection"],
  "Security": ["Endpoint security / antivirus", "Firewall (UTM) supply & setup", "CCTV / IP camera installation", "Email security"],
  "IT Hardware": ["Laptops", "Desktops & Workstations", "Servers", "Printers & Plotters", "UPS & Power"],
  "Networking & CCTV": ["Networking", "CCTV & Surveillance", "Structured cabling", "Firewall (appliance)"],
};
// the strip at the top of the lead: its products + one-tap suggestions + the full picker
function drawLeadProducts(box, l, canEdit, reopen) {
  if (!box) return;
  const list = l.products || [];
  const has = (n) => list.some((x) => x.toLowerCase() === n.toLowerCase());
  const hints = canEdit ? (PROD_HINTS[l.category] || PROD_HINTS["Design software"]).filter((n) => !has(n)).slice(0, list.length ? 3 : 4) : [];
  box.classList.toggle("none", !list.length);
  box.innerHTML = `<div class="lprods-h"><span class="lprods-t">🏷️ ${L("Customer ko kya chahiye", "What the customer needs")}</span>
      ${canEdit ? `<button type="button" class="btn sm ${list.length ? "" : "primary"}" data-pedit>${list.length ? "✏️ " + L("Badlo", "Change") : "＋ " + L("Product jodo", "Add products")}</button>` : ""}</div>
    <div class="lprods-c">${list.map((p) => `<span class="pchip">${h(p)}${canEdit ? `<button type="button" data-pdel="${h(p)}" aria-label="${h(L("Hatao", "Remove") + " " + p)}">✕</button>` : ""}</span>`).join("")}
      ${hints.map((n) => `<button type="button" class="pchip add" data-padd="${h(n)}">＋ ${h(n)}</button>`).join("")}</div>
    ${list.length ? `<div class="lprods-f">✨ ${L("Email / WhatsApp inhi products ke hisaab se apne aap banega", "Email / WhatsApp are written for these products")}</div>`
      : canEdit ? `<div class="lprods-f">${L("Product chuno — Email / WhatsApp message unhi ke hisaab se apne aap banega", "Pick the products — the Email / WhatsApp message is written for them")}</div>` : ""}`;
  const save = async (products, btn) => {
    btn?.setAttribute("disabled", "");
    const { error } = await sb.from("leads").update({ products }).eq("id", l.id);
    if (error) { btn?.removeAttribute("disabled"); return fail(error); }
    l.products = products; drawLeadProducts(box, l, canEdit, reopen); softRefresh();
  };
  box.querySelector("[data-pedit]")?.addEventListener("click", () => editLeadProducts(l, reopen));
  box.querySelectorAll("[data-padd]").forEach((b) => b.onclick = () => save([...list, b.dataset.padd].slice(0, 20), b));
  box.querySelectorAll("[data-pdel]").forEach((b) => b.onclick = () => save(list.filter((x) => x !== b.dataset.pdel), b));
}

// the lead's products, changed from the drawer — the composer writes the email / WhatsApp from these
function editLeadProducts(l, done) {
  const m = modal({
    title: `${L("Products", "Products")} — ${l.company}`, wide: true,
    body: `<p class="mu" style="margin:0 0 10px;font-size:13px">${L("Jo customer ko chahiye wo chuno. Email / WhatsApp mein inhi products ki lines apne aap aayengi.", "Pick what the customer needs. The email / WhatsApp gets a line for each of these products.")}</p><div id="lpQ"></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="lpGo">Save</button>`,
  });
  const pp = productPicker($("#lpQ", m), l.products || []);
  setTimeout(() => $(".ppick-q", m)?.focus(), 50);
  $("#lpGo", m).onclick = (e) => busy(e.target, async () => {
    const products = (await pp).get();
    const { error } = await sb.from("leads").update({ products }).eq("id", l.id);
    if (error) throw error;
    closeModal(); toast(L("Products saved ✔", "Products saved ✔")); softRefresh(); done?.();
  });
}

// ---------------------------------------------------------------------
//  LEADS table
// ---------------------------------------------------------------------
const LF = { q: "", status: "", category: "", owner: "", source: "", city: "", page: 0, sort: "created_at", asc: false, sel: new Set() };
// Source filter: only sources that really have leads (a new one shows up with its first lead); the CRM's own lead finder = one option
const AUTO_SRC = ["osm", "google_places", "overture"];   // Overture Maps too (v219): one "found automatically" option, not two
let srcCounts = null;
function sourceOptions() {
  const c = srcCounts || {}, groups = new Map(); let auto = 0;
  for (const [k, n] of Object.entries(c)) {
    if (!n) continue;
    if (AUTO_SRC.includes(k)) { auto += n; continue; }
    const lab = SOURCES[k] || k, g = groups.get(lab) || { keys: [], n: 0 };
    g.keys.push(k); g.n += n; groups.set(lab, g);
  }
  const opt = (v, label, n) => `<option value="${h(v)}" ${LF.source === v ? "selected" : ""}>${h(label)}${n != null ? " · " + num(n) : ""}</option>`;
  const list = [...groups.entries()].sort((a, b) => b[1].n - a[1].n);
  let html = opt("", L("Sab sources", "All sources")) + (auto ? opt("auto", L("🤖 CRM (apne aap mili)", "🤖 CRM (found automatically)"), auto) : "")
    + list.map(([lab, g]) => opt(g.keys.sort().join(","), lab, g.n)).join("");
  // the chosen filter stays in the list even when it has no leads right now
  if (LF.source && !html.includes(`value="${h(LF.source)}"`)) html += opt(LF.source, LF.source === "auto" ? L("🤖 CRM (apne aap mili)", "🤖 CRM (found automatically)") : LF.source.split(",").map((k) => SOURCES[k] || k).join(" / "), 0);
  return html;
}
async function fillSources(el) {
  const { data } = await sb.rpc("lead_source_counts");
  if (!data) return;
  srcCounts = data;
  const x = $("#lsrc", el); if (x && document.activeElement !== x) x.innerHTML = sourceOptions();
}
const PAGE = 50;
const LD = dateState("leads");
const srchPat = (q) => { const w = String(q || "").split(/[^\p{L}\p{N}@.&'+-]+/u).filter(Boolean); return w.length ? `"*${w.join("*")}*"` : ""; };
// v234 · every typed word must be somewhere in these columns, in any order ("narayan associates" finds "Narayan & Associates");
// "&", dots, "Pvt Ltd" are skipped. Each word is its own .or() → PostgREST ANDs them.
const STOPW = new Set(["m", "s", "ms", "messrs", "the", "and", "of", "pvt", "private", "ltd", "limited", "llp", "inc", "co", "company", "corp", "corporation"]);
const srchWords = (q) => { const all = String(q || "").toLowerCase().split(/[^\p{L}\p{N}@]+/u).filter(Boolean); const k = all.filter((x) => !STOPW.has(x)); return (k.length ? k : all).slice(0, 8); };
const wordFilter = (q, text, cols, extra = () => []) => { srchWords(text).forEach((x) => { q = q.or([...cols.map((c) => `${c}.ilike."*${x.replace(/["\\]/g, "")}*"`), ...extra(x)].join(",")); }); return q; };
function leadQuery(sel, count, ids = null) {
  let q = sb.from("leads").select(sel, count ? { count: "exact" } : undefined).eq("hidden", false);   // renewal-only customers stay out of the list
  q = applyDates(q, "created_at", LD, true);
  // words in order, anything between them: "dr shah" finds "Dr. Shah", "mehta, pune" finds "Mehta Traders Pune";
  // quotes / commas / brackets can no longer break the search
  if (ids) q = q.in("id", ids.length ? ids : [0]);      // best-match mode: the server already searched (search_leads)
  else if (LF.q.trim()) {
    const d = LF.q.replace(/\D/g, "");
    if (/^[\d\s+()-]+$/.test(LF.q.trim()) && d.length >= 4) q = q.like("phone_norm", `*${d.slice(-10)}*`);
    else q = wordFilter(q, LF.q, ["company", "contact_name", "city", "area", "email", "gstin"]);
  }
  if (LF.status === "open") q = q.in("status", OPEN_STATUSES); else if (LF.status) q = q.eq("status", LF.status);
  if (LF.category) q = q.eq("category", LF.category);
  if (LF.source === "auto") q = q.in("source", AUTO_SRC);
  else if (LF.source.includes(",")) q = q.in("source", LF.source.split(","));
  else if (LF.source) q = q.eq("source", LF.source);
  if (LF.city) q = q.ilike("city", LF.city.replace(/[%_\\]/g, ""));
  if (LF.owner === "none") q = q.is("owner_id", null);
  else if (LF.owner === "me") q = q.eq("owner_id", S.me.id);
  else if (LF.owner === "others") q = q.not("owner_id", "is", null).neq("owner_id", S.me.id);
  else if (LF.owner) q = q.eq("owner_id", LF.owner);
  return q;
}
VIEWS.leads = async (el, soft) => {
  if (!soft || !$("#ltb", el)) {
    el.innerHTML = `
    <div class="toolbar">
      <input class="input grow" id="lq" placeholder="Search company, contact, phone, city…" value="${h(LF.q)}" aria-label="Search">
      <div class="tb-acts">
        ${isMgr() ? `<button class="btn" data-act="exportLeads">${ic("download")} Export</button>` : ""}
        <button class="btn" data-act="importLeads">${ic("upload")} Import</button>
        <button class="btn primary" data-act="newLead">${ic("plus")} Lead</button>
      </div>
    </div>
    <div class="filters" id="lfil">
      <select class="input" id="lst" aria-label="Status"><option value="">All status</option><option value="open" ${LF.status === "open" ? "selected" : ""}>Open (active)</option>${STATUSES.map(([k, l]) => `<option value="${k}" ${LF.status === k ? "selected" : ""}>${l}</option>`).join("")}</select>
      <select class="input" id="lcat" aria-label="Category"><option value="">All categories</option>${CATEGORIES.map((c) => `<option ${LF.category === c ? "selected" : ""}>${c}</option>`).join("")}</select>
      <select class="input" id="lcity" aria-label="City"><option value="">${L("Sab cities", "All cities")}</option>${LF.city ? `<option selected value="${h(LF.city)}">${h(LF.city)}</option>` : ""}</select>
      <select class="input" id="lsrc" aria-label="Source">${sourceOptions()}</select>
      <select class="input" id="lown" aria-label="Lock"><option value="">Sab leads</option><option value="me" ${LF.owner === "me" ? "selected" : ""}>🔒 Mere (locked by me)</option><option value="none" ${LF.owner === "none" ? "selected" : ""}>🔓 Free pool</option><option value="others" ${LF.owner === "others" ? "selected" : ""}>🔒 Doosron ke paas</option>${isMgr() ? assignable().map((u) => `<option value="${u.id}" ${LF.owner === u.id ? "selected" : ""}>👤 ${h(u.full_name)}</option>`).join("") : ""}</select>
      ${dateBarHtml("leads", LD)}
      <button class="btn ghost" id="lclr" ${LF.status || LF.category || LF.city || LF.source || LF.owner ? "" : "hidden"}>✕ ${L("Filters hatao", "Clear filters")}</button>
    </div>
    <div class="card"><div class="tbl-wrap" id="ltb"></div><div class="pager" id="lpg"></div></div>
    <div id="lpeek"></div>
    <div id="lbulk"></div>`;
    let t;
    $("#lq", el).oninput = (e) => { clearTimeout(t); t = setTimeout(() => {
      const was = LF.q.trim(); LF.q = e.target.value; LF.page = 0;
      if (LF.q.trim() && !was && LF.sort === "created_at" && !LF.asc) LF.sort = "rel";       // v234 · searching → best match first
      if (!LF.q.trim() && LF.sort === "rel") { LF.sort = "created_at"; LF.asc = false; }
      drawLeads(el); }, 300); };
    const FIL = [["#lst", "status"], ["#lcat", "category"], ["#lcity", "city"], ["#lsrc", "source"], ["#lown", "owner"]];
    const markClr = () => { const c = $("#lclr", el); if (c) c.hidden = !FIL.some(([, k]) => LF[k]); FIL.forEach(([sel, k]) => $(sel, el)?.classList.toggle("on", !!LF[k])); };
    FIL.forEach(([s, k]) => { const x = $(s, el); if (x) x.onchange = () => { LF[k] = x.value; LF.page = 0; LF.sel.clear(); markClr(); drawLeads(el); }; });
    $("#lclr", el).onclick = () => { FIL.forEach(([sel, k]) => { LF[k] = ""; const x = $(sel, el); if (x) x.value = ""; }); LF.page = 0; LF.sel.clear(); markClr(); drawLeads(el); };
    markClr();
    wireDateBar(el, "leads", LD, () => { LF.page = 0; LF.sel.clear(); drawLeads(el); });
    fillSources(el).catch(() => {});
    // City list (with lead counts) — filled after the page shows
    loadCities().then(({ data }) => {
      const x = $("#lcity", el); if (!x || !data) return;
      x.innerHTML = `<option value="">${L("Sab cities", "All cities")}</option>` + data.map((c) =>
        `<option value="${h(c.city)}" ${LF.city.toLowerCase() === c.city.toLowerCase() ? "selected" : ""}>${h(c.city)} (${num(c.n)})</option>`).join("");
    }, () => {});
  }
  await drawLeads(el);
};
let citiesAt = 0, citiesData = null;
const loadCities = () => (citiesData && Date.now() - citiesAt < 300e3 ? Promise.resolve({ data: citiesData })
  : sb.rpc("lead_cities").then((r) => { if (r.data) { citiesData = r.data; citiesAt = Date.now(); } return r; }));
let drawSeq = 0;
async function drawLeads(el) {
  const my = ++drawSeq;
  const COLS = "id, company, contact_name, phone, email, city, area, category, status, score, owner_id, lock_until, next_follow_up, last_contacted, deal_value, source, created_at, email_count, reply_count";
  let data, count, error;
  if (LF.q.trim() && LF.sort === "rel") {
    // v234 · "Best match": the server ranks (exact name → starts with → contains → words → typos), the filters still apply
    const { findLeads } = await import("./lsearch.js");
    const r0 = await findLeads(LF.q, 500);
    if (my !== drawSeq) return;
    if (r0.error) return fail(r0.error);
    const rank = new Map((r0.data || []).map((x, i) => [x.id, i]));
    const r1 = rank.size ? await leadQuery(COLS, false, [...rank.keys()]).limit(500) : { data: [] };
    ({ error } = r1);
    const all = (r1.data || []).sort((a, b) => rank.get(a.id) - rank.get(b.id));
    count = all.length; data = all.slice(LF.page * PAGE, LF.page * PAGE + PAGE);
  } else {
    ({ data, count, error } = await leadQuery(COLS, true)
      .order(LF.sort === "rel" ? "created_at" : LF.sort, { ascending: LF.sort === "rel" ? false : LF.asc, nullsFirst: false }).order("id", { ascending: false }).range(LF.page * PAGE, LF.page * PAGE + PAGE - 1));
  }
  if (my !== drawSeq) return;   // a newer search / filter already asked again
  if (error) return fail(error);
  if (!$("#ltb", el)) return;   // user already moved to another page while this was loading
  const th = (k, l, cls = "") => `<th class="${cls}" data-sort="${k}" aria-sort="${LF.sort === k ? (LF.asc ? "ascending" : "descending") : "none"}">${l}${LF.sort === k ? (LF.asc ? " ↑" : " ↓") : ""}</th>`;
  const relOn = LF.q.trim() && LF.sort === "rel";
  $("#ltb", el).innerHTML = !data.length ? `<div class="empty"><b>Koi lead nahi mila</b>Filters badal ke dekho<div class="mu" id="lunseen" style="margin-top:8px;font-size:12.5px"></div></div>` : `
    <table class="tbl"><thead><tr><th style="width:34px"><input type="checkbox" id="lall" aria-label="Select all"></th>
      ${th("company", "Company")}<th>Phone</th>${th("city", "City")}${th("status", "Status")}${th("score", "Score", "num")}<th>Lock</th>${th("next_follow_up", "Follow-up")}${th("deal_value", "Value", "num")}${th("created_at", "Added")}</tr></thead>
    <tbody>${data.map((l) => `<tr data-act="lead" data-id="${l.id}">
      <td data-nolink><input type="checkbox" data-sel="${l.id}" ${LF.sel.has(l.id) ? "checked" : ""} aria-label="Select"></td>
      <td><div class="co">${h(l.company)}${l.reply_count ? ` <span title="${L("Reply aaya", "Reply received")}">📩</span>` : l.email_count ? ` <span title="${L("Email bheja", "Email sent")}">📤</span>` : ""}</div><div class="sub">${h(l.contact_name || l.category)}</div></td>
      <td class="mono">${h(canWork(l) ? l.phone || "" : l.phone ? maskPhone(l.phone) : "")}</td><td>${h(l.city || "")}<div class="sub">${h(l.area || "")}</div></td>
      <td>${statusBadge(l.status)}</td><td class="num">${l.score}</td>
      <td data-lock="lead:${l.id}">${lockBadge(l)}</td>
      <td>${followBadge(l.next_follow_up) || '<span class="mu">—</span>'}</td>
      <td class="num">${l.deal_value ? inrShort(l.deal_value) : ""}</td>
      <td class="sub">${h(ago(l.created_at))}<div>${h(SOURCES[l.source] || l.source)}</div></td></tr>`).join("")}</tbody></table>`;
  const pages = Math.max(1, Math.ceil((count || 0) / PAGE));
  $("#lpg", el).innerHTML = `<span>${num(count)} leads</span>${LF.q.trim() ? `<button class="btn sm ${relOn ? "primary" : ""}" id="lrel" title="${h(L("Sabse sahi match upar", "Closest match on top"))}">🎯 ${L("Best match", "Best match")}</button>` : ""}<button class="btn sm" id="pp" ${LF.page ? "" : "disabled"}>‹ Prev</button><span>Page ${LF.page + 1} / ${pages}</span><button class="btn sm" id="pn" ${LF.page + 1 < pages ? "" : "disabled"}>Next ›</button>`;
  $("#lrel", el)?.addEventListener("click", () => { LF.sort = "rel"; LF.page = 0; drawLeads(el); });
  if (!data.length && LF.q.trim()) import("./lsearch.js").then((x) => x.unseenNote(LF.q)).then((n) => { const u = $("#lunseen", el); if (u && n && my === drawSeq) u.textContent = n; }).catch(() => {});
  $("#pp", el).onclick = () => { LF.page--; drawLeads(el); };
  $("#pn", el).onclick = () => { LF.page++; drawLeads(el); };
  $$("th[data-sort]", el).forEach((t) => t.onclick = () => { const k = t.dataset.sort; LF.asc = LF.sort === k ? !LF.asc : k === "company" || k === "city"; LF.sort = k; drawLeads(el); });
  $$("[data-nolink]", el).forEach((td) => td.addEventListener("click", (e) => e.stopPropagation(), true));
  $$("[data-sel]", el).forEach((c) => c.onchange = () => { c.checked ? LF.sel.add(+c.dataset.sel) : LF.sel.delete(+c.dataset.sel); drawBulk(el); });
  const all = $("#lall", el); if (all) all.onchange = () => { data.forEach((l) => all.checked ? LF.sel.add(l.id) : LF.sel.delete(l.id)); drawLeads(el); };
  drawBulk(el);
  drawPeek(el, my).catch(() => {});
}
// v230 · privacy ON: leads locked by someone else stay listed by name (company, city, who, till when)
// with a Request button. Contacts, phone, notes and history stay hidden (the server sends none of them).
async function drawPeek(el, my) {
  const box = $("#lpeek", el); if (!box) return;
  if (LF.owner === "me" || LF.owner === "none" || (LF.owner && LF.owner !== "others")) { box.innerHTML = ""; return; }
  const { data } = await sb.rpc("locked_peek", { p_q: LF.q.trim() || null, p_id: null, p_limit: 30 });
  if (my !== drawSeq || !$("#lpeek", el)) return;
  const rows = (data || []).filter((r) => !LF.city || String(r.city || "").toLowerCase() === LF.city.toLowerCase())
    .filter((r) => !LF.category || r.category === LF.category);
  if (!rows.length) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="card lpeek"><div class="card-h"><h3>🔒 ${L("Doosron ke paas locked", "Locked by others")}</h3><span class="mu" style="font-size:12px">${num(rows.length)}${rows.length >= 30 ? "+" : ""}</span><span class="sp"></span>
      <span class="mu" style="font-size:12px">${L("Details chhupi hain — chahiye to Request bhejo", "Details are hidden — send a request if you need it")}</span></div>
    <div class="tbl-wrap"><table class="tbl"><tbody>${rows.map((r, i) => `<tr data-pk="${i}">
      <td><div class="co">${h(r.company)}</div><div class="sub">${h(r.category || "")}</div></td><td>${h(r.city || "")}</td>
      <td>${lockBadge(r)}</td><td class="sub">${r.lock_until ? L("till", "till") + " " + h(dOnly(r.lock_until)) : ""}</td>
      <td class="num"><button class="btn sm" data-pkr="${i}">🙋 ${L("Request", "Request")}</button></td></tr>`).join("")}</tbody></table></div></div>`;
  $$("[data-pk]", box).forEach((tr) => tr.onclick = () => requestAccess("lead", rows[+tr.dataset.pk]));
}
function drawBulk(el) {
  const b = $("#lbulk", el); if (!b) return;
  if (!LF.sel.size) { b.innerHTML = ""; return; }
  b.innerHTML = `<div class="bulk"><b>${LF.sel.size} selected</b>
    <button class="btn sm" id="bMail">✉️ Bulk email</button>
    ${isMgr() ? `<select class="input" id="bOwn" aria-label="Assign to"><option value="">Assign to…</option><option value="__pool">— Free pool —</option>${assignable().map((u) => `<option value="${u.id}">${h(u.full_name)}</option>`).join("")}</select>
    <select class="input" id="bSt" aria-label="Set status"><option value="">Status set…</option>${STATUSES.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select>` : ""}
    <button class="btn sm" id="bClr">Clear</button></div>`;
  $("#bClr", b).onclick = () => { LF.sel.clear(); drawLeads(el); };
  $("#bMail", b).onclick = (e) => busy(e.target, async () => {
    const ids = [...LF.sel];
    if (ids.length > 50) return toast("Ek baar mein max 50 companies ko bulk email (Gmail limit) — kam select karo", true);
    const { data, error } = await sb.from("leads").select("id, company, email, owner_id, lock_until, status, email_count, reply_count").in("id", ids);
    if (error) throw error;
    const ok = data.filter((l) => canWork(l)), locked = data.length - ok.length;
    if (!ok.length) return toast("Bulk email sirf apne locked leads ko — pehle lock karo", true);
    if (!ok.some((l) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email || ""))) return toast("Selected leads mein kisi ka email address nahi hai", true);
    if (locked) toast(`${locked} leads skip (doosron ke / free) — sirf aapke ${ok.length} leads ko jayega`);
    openComposer({ channel: "email", bulk: ok, onSent: () => { LF.sel.clear(); drawLeads(el); } });
  });
  $("#bOwn", b)?.addEventListener("change", async (e) => {
    const v = e.target.value; if (!v) return;
    if (!(await confirmBox(v === "__pool" ? L(`${LF.sel.size} leads free pool mein daalne hain?`, `Put ${LF.sel.size} leads in the free pool?`) : L(`${LF.sel.size} leads ${userName(v)} ko dene hain?`, `Give ${LF.sel.size} leads to ${userName(v)}?`), L("Haan", "Yes")))) { e.target.value = ""; return; }
    const { data: n, error } = await sb.rpc("assign_leads", { ids: [...LF.sel], owner: v === "__pool" ? null : v });
    if (error) return fail(error);
    toast(`${n} leads assign ho gaye ✔`); LF.sel.clear(); drawLeads(el);
  });
  $("#bSt", b)?.addEventListener("change", async (e) => {
    const v = e.target.value; if (!v) return;
    if (!(await confirmBox(L(`${LF.sel.size} leads ka status "${STATUS[v]?.l || v}" karna hai?`, `Set ${LF.sel.size} leads to "${STATUS[v]?.l || v}"?`), L("Haan", "Yes"), { danger: v === "lost" }))) { e.target.value = ""; return; }
    const { error } = await sb.from("leads").update({ status: v }).in("id", [...LF.sel]);
    if (error) return fail(error);
    toast("Status updated ✔"); LF.sel.clear(); drawLeads(el);
  });
}
ACT.newLead = () => leadForm({});
ACT.exportLeads = (b) => busy(b, async () => {
  const rows = [];
  for (let p = 0; p < 40; p++) {
    const { data, error } = await leadQuery("*").order("id").range(p * 1000, p * 1000 + 999);
    if (error) throw error; rows.push(...data); if (data.length < 1000) break;
  }
  download(`leads-${isoDay()}.csv`, toCSV(rows, [
    ["company", "Company"], ["contact_name", "Contact"], ["designation", "Designation"], ["phone", "Phone"], ["email", "Email"], ["website", "Website"],
    ["area", "Area"], ["city", "City"], ["industry", "Industry"], ["category", "Category"], ["products", "Products"], ["status", "Status"], ["score", "Score"],
    [(r) => userName(r.owner_id), "Owner"], ["deal_value", "Deal value"], ["next_follow_up", "Next follow-up"], ["call_count", "Calls"], ["source", "Source"], ["notes", "Notes"], ["created_at", "Created"],
  ]));
  toast(`${rows.length} leads export ✔`);
});
ACT.importLeads = () => {
  const m = modal({
    title: "CSV se leads import", wide: true,
    body: `<p class="mu">Excel mein <b>File → Save As → CSV</b> karo. Columns (header row mein): <span class="mono">Company, Contact, Phone, Email, Area, City, Industry, Category, Products, Notes, Website</span>. Duplicate phone numbers apne aap skip honge.</p>
      <input type="file" id="csvF" accept=".csv,text/csv" class="input" style="padding:6px">
      ${isMgr() ? `<label class="f">Assign to</label><select class="input" id="csvOwn"><option value="">— Unassigned pool —</option>${assignable().map((u) => `<option value="${u.id}">${h(u.full_name)}</option>`).join("")}</select>` : ""}
      <div id="csvPrev" class="sec"></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="csvGo" disabled>Import</button>`,
  });
  let rows = [];
  const MAP = { company: /company|firm|name|organi/i, contact_name: /contact|person/i, phone: /phone|mobile|number|tel/i, email: /mail/i, area: /area|locality/i, city: /city/i, industry: /industry|type|segment/i, category: /category/i, products: /product/i, notes: /note|remark/i, website: /web|site|url/i };
  $("#csvF", m).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 5e6) return toast("File 5MB se badi hai", true);
    const g = parseCSV(await f.text()); if (g.length < 2) return toast("CSV khaali hai", true);
    const head = g[0].map((x) => x.trim()), idx = {};
    for (const [k, re] of Object.entries(MAP)) { const i = head.findIndex((x, j) => re.test(x) && !Object.values(idx).includes(j)); if (i >= 0) idx[k] = i; }
    if (idx.company == null) return toast("Company column nahi mila", true);
    rows = g.slice(1, 5001).map((r) => {
      const o = {}; for (const k in idx) o[k] = (r[idx[k]] || "").trim() || null;
      o.category = CATEGORIES.find((c) => c.toLowerCase() === String(o.category || "").toLowerCase()) || "IT Hardware";
      o.products = o.products ? o.products.split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [];
      if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) o.email = null;
      for (const k of ["company", "contact_name", "area", "city", "industry", "website"]) if (o[k]) o[k] = o[k].slice(0, 200);
      if (o.notes) o.notes = o.notes.slice(0, 5000);
      return o;
    }).filter((o) => o.company);
    $("#csvPrev", m).innerHTML = `<b>${rows.length} rows ready.</b> Mapped: ${Object.keys(idx).map((k) => `<span class="badge">${k} ← ${h(head[idx[k]])}</span>`).join(" ")}`;
    $("#csvGo", m).disabled = !rows.length;
  };
  $("#csvGo", m).onclick = (e) => busy(e.target, async () => {
    const own = $("#csvOwn", m)?.value || null;
    let ok = 0, dup = 0;
    const seen = new Set();
    rows = rows.filter((r) => { const k = String(r.phone || "").replace(/\D/g, "").slice(-10); if (k.length === 10) { if (seen.has(k)) { dup++; return false; } seen.add(k); } return true; });
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200).map((r) => ({ ...r, source: "import", owner_id: isMgr() ? own : S.me.id }));
      const { data, error } = await sb.from("leads").insert(chunk).select("id");
      if (!error) { ok += data.length; continue; }
      for (const r of chunk) { const { error: e2 } = await sb.from("leads").insert(r); if (e2) dup++; else ok++; }
    }
    closeModal(); toast(`${ok} imported, ${dup} duplicate/skip`); softRefresh();
  });
};

// ---------------------------------------------------------------------
//  PIPELINE (kanban, drag & drop)
// ---------------------------------------------------------------------
const PCOLS = ["new", "contacted", "interested", "quote_sent", "demo", "negotiation", "won"];
// the board fills the screen height and each column scrolls on its own (like Trello) → the side scroll bar is always
// in view at the bottom, and a side scroll moves one screen-high board instead of a 12,000 px tall page (that lagged)
function boardFit(el) {
  const board = $(".board", el); if (!board) return;
  const fit = () => { if (!board.isConnected) return removeEventListener("resize", fit);
    board.style.height = Math.max(380, innerHeight - (board.getBoundingClientRect().top + window.scrollY) - 14) + "px"; };
  fit(); addEventListener("resize", fit, { passive: true });
}
VIEWS.pipeline = async (el) => {
  const mineOnly = el.dataset.mine === "1" || !isMgr();
  let q = sb.from("leads").select("id, company, city, deal_value, status, owner_id, lock_until, next_follow_up, score").in("status", PCOLS).eq("hidden", false).order("score", { ascending: false }).limit(700);
  if (mineOnly) q = q.eq("owner_id", S.me.id);
  const { data, error } = await q; if (error) throw error;
  const by = Object.fromEntries(PCOLS.map((k) => [k, []])); data.forEach((l) => by[l.status]?.push(l));
  el.innerHTML = `
    <div class="toolbar">${isMgr() ? `<div class="chips boxes"><button class="chip ${mineOnly ? "" : "on"}" data-pm="0">Team</button><button class="chip ${mineOnly ? "on" : ""}" data-pm="1">Mine</button></div>` : ""}
      <span class="mu">Card ko drag karke status badlo · har column max 100 dikhte hain</span></div>
    <div class="board">${PCOLS.map((k) => `<div class="col" data-col="${k}">
      <div class="col-h">${statusBadge(k)} <span>${by[k].length}</span><small>${inrShort(by[k].reduce((a, l) => a + Number(l.deal_value || 0), 0))}</small></div>
      ${by[k].slice(0, 100).map((l) => `<div class="card kc" draggable="${canWork(l)}" data-id="${l.id}" data-act="lead"><b>${h(l.company)}</b><div class="sub">${h(l.city || "")}${l.deal_value ? " · " + inrShort(l.deal_value) : ""}</div><div class="row" style="margin-top:6px;gap:6px">${followBadge(l.next_follow_up)}${isMgr() ? `<span class="sub" data-lock-owner="lead:${l.id}">${h(userName(l.owner_id))}</span>` : ""}</div></div>`).join("")}
    </div>`).join("")}</div>`;
  $$("[data-pm]", el).forEach((b) => b.onclick = () => { el.dataset.mine = b.dataset.pm; VIEWS.pipeline(el); });
  boardFit(el);
  let dragId = null;
  $$(".kc", el).forEach((c) => {
    c.addEventListener("dragstart", (e) => { dragId = +c.dataset.id; c.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
    c.addEventListener("dragend", () => c.classList.remove("dragging"));
  });
  $$(".col", el).forEach((col) => {
    col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("drop"); });
    col.addEventListener("dragleave", () => col.classList.remove("drop"));
    col.addEventListener("drop", async (e) => {
      e.preventDefault(); col.classList.remove("drop");
      const st = col.dataset.col, l = data.find((x) => x.id === dragId); if (!l || l.status === st) return;
      if (!canWork(l)) return toast("Ye lead aapke paas locked nahi hai", true);
      const from = PCOLS.indexOf(l.status), to = PCOLS.indexOf(st), patch = { status: st };
      // someone else's lead (manager view) → make sure
      if (l.owner_id && l.owner_id !== S.me.id && !(await confirmBox(L(`"${l.company}" ${userName(l.owner_id)} ka lead hai. Status ${STATUS[l.status].l} → ${STATUS[st].l} karna hai?`, `"${l.company}" belongs to ${userName(l.owner_id)}. Change ${STATUS[l.status].l} → ${STATUS[st].l}?`), L("Haan, badlo", "Yes, change")))) return;
      // closing a deal: confirm + deal value
      if (st === "won") {
        const v = prompt(L(`🎉 "${l.company}" — deal pakki? Deal value (₹) daalo (optional):`, `🎉 "${l.company}" — deal won? Enter the deal value (₹) (optional):`), l.deal_value || "");
        if (v === null) return;
        const n = Number(String(v).replace(/[^\d.]/g, "")); if (n) patch.deal_value = n;
      } else if (l.status === "won") {
        if (!isMgr()) return toast(L("Won deal ko wapas sirf Manager le ja sakta hai", "Only a Manager can move a won deal back"), true);
        if (!(await confirmBox(L(`"${l.company}" Won tha — wapas ${STATUS[st].l} karna hai?`, `"${l.company}" was Won — move it back to ${STATUS[st].l}?`), L("Haan", "Yes")))) return;
      } else if (to - from > 2 && !(await confirmBox(L(`${STATUS[l.status].l} se seedha ${STATUS[st].l}? (${to - from - 1} steps chhod rahe ho)`, `Jump from ${STATUS[l.status].l} straight to ${STATUS[st].l}? (skipping ${to - from - 1} steps)`), L("Haan, badlo", "Yes, move")))) return;
      const { data: upd, error: e1 } = await sb.from("leads").update(patch).eq("id", dragId).select("id");
      if (e1) return fail(e1);
      if (!upd?.length) { toast("Lock badal gaya — status update nahi hua", true); return VIEWS.pipeline(el); }
      sb.from("activities").insert({ lead_id: dragId, kind: "status", body: `Status → ${STATUS[st].l} (pipeline)${patch.deal_value ? " · " + inr(patch.deal_value) : ""}` }).then(() => {});
      if (st === "won") FX.celebrate($(`.col[data-col="won"]`, el) || null);
      toastAction(`${l.company} → ${STATUS[st].l}`, "↩ Undo", () => doUndo().then(() => VIEWS.pipeline(el)));
      VIEWS.pipeline(el);
    });
  });
};

// ---------------------------------------------------------------------
//  RFQs
// ---------------------------------------------------------------------
const RF = { st: "open", q: "" };
const RQD = dateState("rfqs");
VIEWS.rfqs = async (el) => {
  let q = applyDates(sb.from("rfqs").select("*").order("created_at", { ascending: false }).limit(300), "created_at", RQD, true);
  if (RF.st === "open") q = q.in("status", ["new", "in_progress", "quoted", "negotiating"]); else if (RF.st !== "all") q = q.eq("status", RF.st);
  if (RF.q.trim()) q = wordFilter(q, RF.q, ["company", "product", "rfq_no", "city", "contact"]);
  const { data, error } = await q; if (error) throw error;
  const today = new Date(new Date().toDateString());
  el.innerHTML = `
    <div class="pg-head"><div class="seg" role="tablist" aria-label="RFQ status">${[["open", "Open"], ...RFQ_STATUSES.map(([k, l]) => [k, l]), ["all", "All"]].map(([k, l]) => `<button class="seg-b ${RF.st === k ? "on" : ""}" role="tab" aria-selected="${RF.st === k}" data-rs="${k}">${l}</button>`).join("")}</div>
      <div class="pg-acts"><button class="btn" data-act="rfqHook">🔗 ${L("Enquiry link", "Enquiry link")}</button>
      <button class="btn primary" data-act="newRfq">${ic("plus")} RFQ</button></div></div>
    <div class="toolbar"><input class="input grow" id="rq" placeholder="Search RFQ…" value="${h(RF.q)}" aria-label="Search RFQs">
      ${dateBarHtml("rfqs", RQD)}</div>
    <div class="card"><div class="tbl-wrap">${!data.length ? `<div class="empty"><b>Koi RFQ nahi</b>IndiaMART / website se naye RFQ apne aap yahan aayenge.</div>` : `
      <table class="tbl"><thead><tr><th>RFQ</th><th>Company</th><th>Requirement</th><th>Due</th><th>Status</th><th>Lock</th><th class="num">Quoted</th><th>Source</th></tr></thead><tbody>
      ${data.map((r) => {
        const dd = r.due_date ? Math.round((new Date(r.due_date) - today) / 864e5) : null;
        const open = !["won", "lost"].includes(r.status);
        return `<tr data-act="rfq" data-id="${r.id}"><td class="mono">${h(r.rfq_no)}<div class="sub">${h(ago(r.created_at))}</div></td>
        <td><div class="co">${h(r.company)}</div><div class="sub">${h([r.contact, r.city].filter(Boolean).join(" · "))}</div></td>
        <td>${h(r.product || "")}${r.qty ? ` <span class="sub">× ${h(r.qty)}</span>` : ""}<div class="sub" style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.details || "")}</div></td>
        <td>${dd === null ? "—" : open ? `<span class="badge ${dd < 0 ? "bad" : dd <= 2 ? "warn" : ""}">${dd < 0 ? "Overdue " + -dd + "d" : dd === 0 ? L("Aaj", "Today") : dd + L(" din", " days")}</span>` : h(dOnly(r.due_date))}</td>
        <td>${rfqBadge(r.status)}</td><td data-lock="rfq:${r.id}">${lockBadge(r)}</td>
        <td class="num">${r.quoted_value ? inrShort(r.quoted_value) : ""}</td><td class="sub">${h(SOURCES[r.source] || r.source)}</td></tr>`;
      }).join("")}</tbody></table>`}</div></div>`;
  $$("[data-rs]", el).forEach((b) => b.onclick = () => { RF.st = b.dataset.rs; VIEWS.rfqs(el); });
  wireDateBar(el, "rfqs", RQD, () => VIEWS.rfqs(el));
  wireSrch(el, "rq", (v) => { RF.q = v; return VIEWS.rfqs(el); }, 350);
};
ACT.newRfq = () => rfqForm({});
ACT.rfq = async (t) => {
  const { data, error } = await sb.from("rfqs").select("*").eq("id", +t.dataset.id).single();
  if (error) return fail(error); rfqForm(data);
};
// ---- public enquiry page (website "Get a Quote" button / WhatsApp link) → RFQs
const enquiryUrl = (src) => new URL("enquiry.html", location.href.split("#")[0]).href + (src ? "?src=" + src : "");
function enquiryShareHtml() {
  const plain = enquiryUrl(""), wa = enquiryUrl("whatsapp"), web = enquiryUrl("website");
  const btn = `<a href="${web}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 22px;border-radius:10px;background:#0f766e;color:#fff;font:600 15px Arial,sans-serif;text-decoration:none">Get a Quote</a>`;
  const waText = encodeURIComponent(L("Quotation ke liye apni requirement yahan bhejiye 👇\n", "Send us your requirement for a quotation 👇\n") + wa);
  return `<div class="row" style="gap:8px;flex-wrap:nowrap;margin-top:6px"><input class="input mono" readonly value="${h(plain)}" style="flex:1;min-width:0" aria-label="Enquiry link"><button class="btn sm primary" type="button" data-eqc="${h(plain)}">📋 Copy</button></div>
    <div class="row" style="gap:8px;margin-top:8px"><a class="btn sm" href="https://wa.me/?text=${waText}" target="_blank" rel="noopener noreferrer">💬 ${L("WhatsApp pe bhejo", "Share on WhatsApp")}</a><a class="btn sm" href="${h(plain)}" target="_blank" rel="noopener noreferrer">👀 ${L("Page dekho", "Open the page")}</a></div>
    <label class="f" style="margin-top:12px">${L("Website pe “Get a Quote” button — ye code website banane wale ko do", "“Get a Quote” button for your website — give this code to whoever runs the site")}</label>
    <pre class="log" style="white-space:pre-wrap;word-break:break-all;max-height:110px;margin:0">${h(btn)}</pre>
    <button class="btn sm" type="button" data-eqc="${h(btn)}" style="margin-top:6px">📋 ${L("Code copy karo", "Copy code")}</button>`;
}
function wireEnquiryShare(root) {
  root.querySelectorAll("[data-eqc]").forEach((b) => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.eqc); toast(L("Copied ✔", "Copied ✔")); }
    catch { toast(L("Copy nahi hua — select karke copy karo", "Couldn't copy — select it and copy"), true); }
  });
}
ACT.rfqHook = () => {
  const url = CONFIG.SUPABASE_URL + "/functions/v1/inbound-rfq";
  const m = modal({ title: L("Enquiry link — form bharte hi RFQ", "Enquiry link — every form becomes an RFQ"), wide: true, body: `
    <p style="margin-top:0">${L("Customer ye form bharta hai → CRM mein turant RFQ + lead ban jaata hai, sabko notification jaata hai. Same customer 3 din mein dobara bhare toh naya RFQ nahi banta.", "The customer fills this form → an RFQ + lead appears in the CRM at once and everyone is notified. The same customer filling it again within 3 days doesn't make a second RFQ.")}</p>
    ${enquiryShareHtml()}
    <details style="margin-top:14px"><summary class="mu">${L("Website developer ke liye (apna form / Zapier)", "For the website developer (own form / Zapier)")}</summary>
    <p>${L("Apni website ke enquiry form ko is URL pe <b>POST</b> karo. RFQ + lead apne aap ban jayega aur sabko live notification jayega.", "<b>POST</b> your website's enquiry form to this URL. An RFQ + lead is created automatically and everyone gets a live notification.")}</p>
    <div class="script mono" style="word-break:break-all">${h(url)}</div>
    <p class="mu">Fields: <span class="mono">company*, product*, contact, phone, email, city, qty, details, due_date</span>. ${L('Bot se bachne ke liye ek hidden field <span class="mono">website_url</span> khaali rakho. Website ka domain <span class="mono">ALLOWED_ORIGINS</span> secret mein hona chahiye; server-to-server (Zapier / Apps Script) ke liye header <span class="mono">x-webhook-secret</span> bhejo.', 'To stop bots, keep a hidden field <span class="mono">website_url</span> empty. Your website\'s domain must be in the <span class="mono">ALLOWED_ORIGINS</span> secret; for server-to-server (Zapier / Apps Script) send the header <span class="mono">x-webhook-secret</span>.')}</p>
    <pre class="log">&lt;form method="post" action="${h(url)}"&gt;
  &lt;input name="company" required&gt; &lt;input name="contact"&gt; &lt;input name="phone"&gt;
  &lt;input name="email" type="email"&gt; &lt;input name="product" required&gt; &lt;input name="qty"&gt;
  &lt;textarea name="details"&gt;&lt;/textarea&gt;
  &lt;input name="website_url" style="display:none" tabindex="-1" autocomplete="off"&gt;
  &lt;button&gt;Send enquiry&lt;/button&gt;
&lt;/form&gt;</pre></details>` });
  wireEnquiryShare(m);
};
function rfqForm(r) {
  const isNew = !r.id;
  const lk = lockOf(r), work = isNew || canWork(r);
  const m = modal({
    title: isNew ? "Naya RFQ" : `${r.rfq_no} · ${r.company}`, wide: true,
    body: `${isNew ? "" : lk.mine ? `<div class="lockbar mine" style="margin-top:12px">🔒 <div><b>Ye RFQ aapke paas hai</b><small>Lock ${h(lockTill(lk.until))}</small></div><button type="button" class="btn sm" id="rfRel">🔓 Release</button></div>`
      : lk.other ? `<div class="lockbar other" style="margin-top:12px">🔒 <div><b>${h(lk.holder)} is RFQ pe kaam kar raha/rahi hai</b><small>${L(`Aap dekh sakte ho, edit / quote / email sirf ${h(lk.holder)} karega.`, `You can view it, but only ${h(lk.holder)} can edit / quote / email.`)}</small></div>${bossOf(r) ? `<button type="button" class="btn sm" id="rfRel">Force release</button>` : `<button type="button" class="btn sm primary" id="rfReq">🙋 Request access</button>`}</div>`
      : `<div class="lockbar free" style="margin-top:12px">🔓 <div><b>Free RFQ</b><small>Lock karo — phir sirf aap is pe kaam karoge.</small></div><button type="button" class="btn sm primary" id="rfClaim">🔒 Lock karo</button></div>`}
    ${isNew ? "" : '<div id="rfMails"></div>'}
    <form id="rf"><fieldset ${work ? "" : "disabled"} style="border:0;padding:0;margin:0"><div class="grid2">
      <div><label class="f">Company *</label><input class="input" name="company" required maxlength="200" value="${h(r.company || "")}"></div>
      <div><label class="f">Contact</label><input class="input" name="contact" maxlength="120" value="${h(r.contact || "")}"></div>
      <div><label class="f">Phone</label><input class="input" name="phone" maxlength="40" value="${h(r.phone || "")}"></div>
      <div><label class="f">Email</label><input class="input" name="email" type="email" maxlength="200" value="${h(r.email || "")}"></div>
      <div><label class="f">Product *</label><input class="input" name="product" maxlength="200" value="${h(r.product || "")}"></div>
      <div class="grid2" style="gap:0 8px"><div><label class="f">Qty</label><input class="input" name="qty" maxlength="40" value="${h(r.qty || "")}"></div><div><label class="f">City</label><input class="input" name="city" maxlength="80" value="${h(r.city || "")}"></div></div>
      <div><label class="f">Due date</label><input class="input" name="due_date" type="date" value="${h(r.due_date || isoDay(new Date(Date.now() + 3 * 864e5)))}"></div>
      <div><label class="f">Status</label><select class="input" name="status">${RFQ_STATUSES.map(([k, l]) => `<option value="${k}" ${k === (r.status || "new") ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label class="f">Quoted value (₹)</label><input class="input" name="quoted_value" type="number" min="0" value="${h(r.quoted_value || "")}"></div>
      <div><label class="f">Lock / owner</label>${bossOf(r) ? `<select class="input" name="owner_id"><option value="">— Free pool —</option>${assignable().map((u) => `<option value="${u.id}" ${u.id === r.owner_id ? "selected" : ""}>${h(u.full_name)}</option>`).join("")}</select>` : `<input class="input" disabled value="${h(isNew ? "Aap (save pe)" : lk.free ? "Free" : lk.holder)}">`}</div>
    </div><label class="f">Details</label><textarea class="input" name="details" maxlength="5000">${h(r.details || "")}</textarea></fieldset>
    ${r.source && r.source !== "manual" ? `<p class="mu">Source: ${h(SOURCES[r.source] || r.source)} ${r.source_ref ? "· " + h(r.source_ref) : ""}</p>` : ""}</form>
    ${isNew ? "" : `<details class="card sec" id="rfH"><summary>🔐 ${L("Lock history", "Lock history")}</summary><div class="card-b" style="padding:4px 16px"><div class="mu">…</div></div></details>`}`,
    foot: `${!isNew && isAdmin() ? `<button class="btn danger" id="rfDel" title="${h(L("Admin: ye RFQ hamesha ke liye hatao", "Admin: delete this RFQ for good"))}">${ic("trash")}</button>` : ""}${r.lead_id ? `<button class="btn" id="rfLead">Lead kholo</button>` : ""}${!isNew ? `<button class="btn" data-recchat="rfq:${r.id}">💬 Chat</button>` : ""}${!isNew && work && r.phone ? `<a class="btn primary" id="rfCall" href="${h(telHref(r.phone))}">${ic("phone")} Call</a>` : ""}${!isNew && (work || lk.free) ? `<button class="btn" id="rfMail">${ic("mail")} Email</button><button class="btn" id="rfWa">${ic("wa")} WhatsApp</button><button class="btn" id="rfQ">${ic("file")} Quotation</button>` : ""}<span class="sp" style="flex:1"></span><button class="btn" data-close>Cancel</button>${work ? `<button class="btn primary" id="rfS">Save</button>` : ""}`,
  });
  const reload = async () => { const { data } = await sb.from("rfqs").select("*").eq("id", r.id).single(); if (data) rfqForm(data); };
  // ---- a new RFQ: "this customer already has an open RFQ / is already a lead" — checked while typing, like Add lead
  let rfDup = null, rfT = 0, rfSeq = 0, rfAt = 0, linkLead = null;
  const rfCache = new Map();
  const rfWHY = { phone: L("Phone same", "Same phone"), email: L("Email same", "Same email"), name: L("Company naam same", "Same company name"),
    domain: L("Same company email domain", "Same company email domain"), similar: L("Naam milta-julta", "Similar name"), gstin: L("GSTIN same", "Same GSTIN") };
  const rfArgs = () => { const f = formData($("#rf", m)); return { p_company: f.company || null, p_phone: f.phone || null, p_email: f.email || null, p_exclude: null }; };
  const rfDraw = () => {
    const box = $("#rfDup", m); if (!box) return;
    const rf = rfDup?.rfqs || [], ld = rfDup?.leads || [];
    box.hidden = !rf.length && !ld.length;
    if (box.hidden) { box.innerHTML = ""; box.dataset.sig = ""; return; }
    const strong = rf.some((d) => d.strong);
    box.className = "ldup " + (strong ? "bad" : "warn");
    const sig = JSON.stringify([rfDup, linkLead]); if (box.dataset.sig === sig) return; box.dataset.sig = sig;
    const why = (d) => (d.why || []).map((w) => `<span class="badge ${["gstin", "phone", "email", "name"].includes(w) ? "bad" : "warn"}">${h(rfWHY[w] || w)}</span>`).join("");
    const who = (d) => `<span class="mu">${d.mine ? L("· aapka", "· yours") : d.owner ? `· ${d.locked ? "🔒 " : ""}${h(d.owner)}` : L("· free pool", "· free pool")}</span>`;
    box.innerHTML = `${rf.length ? `<div class="ldup-h">${strong ? "⚠️ " + L("Is customer ka RFQ pehle se khula hai", "This customer already has an open RFQ") : "🔎 " + L("Milte-julte khule RFQ — check kar lo", "Similar open RFQs — have a look")}</div>
      ${rf.map((d) => `<div class="ldup-r"><div><b><span class="mono">${h(d.rfq_no)}</span> ${h(d.company)}</b> <span class="mu">${h([d.product, String(d.status || "").replace(/_/g, " ")].filter(Boolean).join(" · "))}</span>
        <div class="ldup-w">${why(d)} ${who(d)}</div></div><button type="button" class="btn sm" data-rfo="${d.id}">${L("Kholo", "Open")}</button></div>`).join("")}` : ""}
      ${ld.length ? `<div class="ldup-h" style="${rf.length ? "margin-top:10px" : ""}">👤 ${L("Ye customer pehle se lead hai", "This customer is already a lead")}</div>
      ${ld.slice(0, 3).map((d) => `<div class="ldup-r"><div><b>${h(d.company)}</b> <span class="mu">${h([d.city, String(d.status || "").replace(/_/g, " ")].filter(Boolean).join(" · "))}</span>
        <div class="ldup-w">${why(d)} ${who(d)}</div></div><span class="row" style="gap:6px;flex-wrap:nowrap">
        ${linkLead === d.id ? `<span class="badge good">✓ ${L("Isse judega", "Will be linked")}</span>` : `<button type="button" class="btn sm" data-rlink="${d.id}" title="${h(L("Naya RFQ isi lead se jud jayega", "The new RFQ is linked to this lead"))}">🔗 ${L("Isi lead se jodo", "Link to this lead")}</button>`}
        <button type="button" class="btn sm ghost" data-lopen="${d.id}">${L("Kholo", "Open")}</button></span></div>`).join("")}` : ""}`;
    $$("[data-rfo]", box).forEach((b) => b.onclick = () => ACT.rfq({ dataset: { id: b.dataset.rfo } }));
    $$("[data-lopen]", box).forEach((b) => b.onclick = () => { closeModal(); openLead(+b.dataset.lopen); });
    $$("[data-rlink]", box).forEach((b) => b.onclick = () => { linkLead = +b.dataset.rlink; rfDraw(); toast(L("🔗 RFQ save hote hi is lead se jud jayega", "🔗 The RFQ will be linked to this lead when saved")); });
  };
  const rfCheck = async () => {
    const seq = ++rfSeq, a = rfArgs(), key = JSON.stringify(a);
    const useful = (a.p_company || "").trim().length >= 3 || (a.p_phone || "").replace(/\D/g, "").length >= 10 || /@.+\./.test(a.p_email || "");
    if (!useful) { rfDup = null; rfDraw(); return rfDup; }
    if (rfCache.has(key)) { rfDup = rfCache.get(key); rfDraw(); return rfDup; }
    const { data, error } = await sb.rpc("rfq_check", a);
    if (!error) rfCache.set(key, data);
    if (seq !== rfSeq || !m.isConnected) return error ? rfDup : data;
    rfDup = error ? null : data; rfDraw(); return rfDup;
  };
  if (isNew) {
    const box = document.createElement("div"); box.id = "rfDup"; box.className = "ldup"; box.hidden = true; box.setAttribute("aria-live", "polite");
    $("#rf", m)?.prepend(box);
    ["company", "phone", "email"].forEach((n) => { const i = $(`#rf [name="${n}"]`, m); if (!i) return;
      i.addEventListener("input", () => { clearTimeout(rfT); rfT = setTimeout(rfCheck, 220); if (Date.now() - rfAt > 350) { rfAt = Date.now(); rfCheck(); } });
      i.addEventListener("blur", () => { clearTimeout(rfT); rfCheck(); }); });
    if (r.company || r.phone || r.email) setTimeout(rfCheck, 50);
  }
  $("#rfClaim", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    const x = await claim("rfq", r.id); if (!x.ok) toast(claimFailMsg(x), true); else { toast(claimOkMsg(x, "RFQ")); applyLock("rfq", { id: r.id, owner_id: S.me.id, lock_until: x.until }); }
    refreshBadges(); reload(); if (S.route === "rfqs") softRefresh();
  }));
  $("#rfRel", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    const why = await askRelease({ force: !lk.mine, holder: lk.holder }); if (why === false) return;
    const { data: rd, error } = await sb.rpc("release", { p_entity: "rfq", p_id: r.id, p_reason: why }); if (error) throw error;
    if (rd?.ok !== false) { applyLock("rfq", { id: r.id, owner_id: null, lock_until: null }); }
    toast(lk.mine ? releasedMsg(rd) : "🔓 Released", !!rd?.banned_until); reload(); if (S.route === "rfqs") softRefresh();
  }));
  $("#rfReq", m)?.addEventListener("click", () => requestAccess("rfq", r));
  $("#rfCall", m)?.addEventListener("click", () => { sb.rpc("touch_rfq", { p_id: r.id }).then(() => {}); });   // counts as "worked" for the 15-min rule
  $("#rfH", m)?.addEventListener("toggle", async (e) => {
    if (!e.target.open || e.target.dataset.done) return; e.target.dataset.done = "1";
    const { data } = await sb.from("lock_history").select("*").eq("entity", "rfq").eq("entity_id", r.id).order("at", { ascending: false }).limit(30);
    e.target.querySelector(".card-b").innerHTML = lockHistoryHtml(data);
  });
  const outreach = async (channel) => { if (!(await ensureWork("rfq", r))) return; openComposer({ channel, rfq: r, onSent: () => S.route === "rfqs" && softRefresh() }); };
  // last mails sent for this RFQ — and whether the customer opened them
  if (!isNew) sb.from("email_messages").select("id, subject, created_at, sent_at, sent_state, track_token, open_count, click_count, opened_at, last_open_at, open_via, receipt_at")
    .eq("rfq_id", r.id).eq("direction", "out").is("dropped_at", null).order("created_at", { ascending: false }).limit(3).then(({ data }) => {
      const box = $("#rfMails", m); if (!box || !data?.length) return;
      box.innerHTML = `<div class="card" style="padding:8px 12px;margin:10px 0 0">${data.map((e) => `<div class="row" style="gap:6px;font-size:12.5px;padding:3px 0;flex-wrap:nowrap">📧 <span class="mu" style="white-space:nowrap">${h(ago(e.sent_at || e.created_at))}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(e.subject || "")}</span>${draftTag(e) || openChip(e) || `<span class="badge">${L("Bheja", "Sent")}</span>`}</div>`).join("")}</div>`;
    }, () => {});
  $("#rfMail", m)?.addEventListener("click", () => outreach("email"));
  $("#rfWa", m)?.addEventListener("click", () => outreach("whatsapp"));
  $("#rfLead", m)?.addEventListener("click", () => { closeModal(); openLead(r.lead_id); });
  $("#rfDel", m)?.addEventListener("click", async () => {
    if (!(await confirmBox(L(`RFQ ${r.rfq_no} (${r.company}) permanently delete karna hai? Lead aur quotations rahenge. Ye wapas nahi aayega.`,
      `Delete RFQ ${r.rfq_no} (${r.company}) permanently? The lead and quotations stay. This cannot be undone.`), L("Haan, delete karo", "Yes, delete")))) return;
    const { data, error } = await sb.from("rfqs").delete().eq("id", r.id).select("id");
    if (error) return fail(error);
    if (!data?.length) return toast(L("Delete nahi hua — sirf Admin delete kar sakta hai", "Not deleted — only an Admin can delete it"), true);
    closeModal(); history.replaceState(history.state, "", "#/rfqs"); toast(L(`🗑 RFQ ${r.rfq_no} delete ho gaya`, `🗑 RFQ ${r.rfq_no} deleted`)); softRefresh();
  });
  $("#rfQ", m)?.addEventListener("click", async () => { if (!(await ensureWork("rfq", r))) return; quoteEditor({ rfq_id: r.id, lead_id: r.lead_id, to_party: { name: r.company, contact: r.contact, email: r.email, address: r.city, state: "Maharashtra" }, items: [{ desc: [r.product, r.details].filter(Boolean).join(" — ").slice(0, 300), hsn: "", qty: parseFloat(r.qty) || 1, price: 0, tax: 18 }] }); });
  $("#rfS", m)?.addEventListener("click", (e) => busy(e.target, async () => {
    const f = formData($("#rf", m));
    if (!f.company || !f.product) return toast("Company aur product zaroori", true);
    f.quoted_value = f.quoted_value ? Number(f.quoted_value) : null;
    if (!isMgr()) delete f.owner_id; else if (!f.owner_id) f.owner_id = null;
    // same customer already has an open RFQ (same phone / email / name)? said in the form; a second Save makes it anyway
    if (isNew) {
      const dd = (await rfCheck())?.rfqs?.filter((d) => d.strong) || [], dupKey = JSON.stringify(dd.map((d) => d.id));
      if (dd.length && m.dataset.dupOk !== dupKey) {
        m.dataset.dupOk = dupKey;
        $("#rfDup", m)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
        e.target.dataset.l = "⚠️ " + L("Haan, phir bhi naya banao", "Yes, create it anyway");
        return toast(L(`${dd[0].rfq_no} (${dd[0].company}) pehle se khula hai — upar "Kholo" dabao, ya alag requirement hai toh Save dobara dabao`,
          `${dd[0].rfq_no} (${dd[0].company}) is already open — press "Open" above, or press Save again if it's a different requirement`), true, 8000);
      }
    }
    const res = isNew ? await sb.from("rfqs").insert({ ...f, lead_id: linkLead || r.lead_id || null, source: "manual" }).select("id")
      : await sb.from("rfqs").update(f).eq("id", r.id).select("id");
    if (res.error) throw res.error;
    if (!res.data?.length) return toast("Save nahi hua — RFQ ab aapke paas locked nahi hai", true);
    closeModal(); toast("RFQ saved ✔"); refreshBadges(); if (S.route === "rfqs") VIEWS.rfqs($("#page"));
  }));
}

// ---------------------------------------------------------------------
//  TASKS
// ---------------------------------------------------------------------
// Follow-ups & tasks: both views (Mere / Team) are kept for a few minutes, so switching is instant;
// fresh data is fetched behind and drawn when it arrives. Opening / refreshing the page always loads fresh.
const TK_CACHE = new Map();
async function loadTasksData(all) {
  let q = sb.from("tasks").select("*, leads(company)").eq("done", false).order("due_at").limit(300);
  if (!all) q = q.eq("assignee_id", S.me.id);
  // 📨 quotations that went out in the last 60 days and are still open (not won / lost) — "Mere" = made by me, or (no maker) my lead's
  const QC = "id, quote_no, to_party, grand_total, sent_at, view_count, customer_response, owner_id, lead_id, items_text, import_batch, quote_fu(due_at, replied_at, reply_from, user_id), leads(company, owner_id, next_follow_up)";
  const qSince = new Date(Date.now() - 60 * 864e5).toISOString();
  const sentQ = (cols) => sb.from("quotations").select(cols).eq("status", "sent").eq("ren_draft", false).gte("sent_at", qSince).order("sent_at", { ascending: false }).limit(300);
  // ✅ done today: tasks ticked today + calls / mails / WhatsApp / status changes made today on leads
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);   // done-today window
  let dq = sb.from("tasks").select("id, title, lead_id, assignee_id, done_at, leads(company)").eq("done", true).gte("done_at", day0.toISOString()).order("done_at", { ascending: false }).limit(200);
  let aq = sb.from("activities").select("id, lead_id, user_id, kind, body, created_at, leads(company)").in("kind", DONE_KINDS).gte("created_at", day0.toISOString()).order("created_at", { ascending: false }).limit(300);
  if (!all) { dq = dq.eq("assignee_id", S.me.id); aq = aq.eq("user_id", S.me.id); }
  const [{ data: tasks, error }, { data: dTasks }, { data: dActs }, { data: fus }, ...qr] = await Promise.all([q, dq, aq,
    sb.from("leads").select("id, company, next_follow_up, owner_id, status").in("status", OPEN_STATUSES).not("next_follow_up", "is", null)
      .lte("next_follow_up", new Date(Date.now() + 7 * 864e5).toISOString()).or(all ? "owner_id.not.is.null,owner_id.is.null" : `owner_id.eq.${S.me.id}`).order("next_follow_up").limit(300),
    ...(all ? [sentQ(QC)] : [sentQ(QC).eq("owner_id", S.me.id), sentQ(QC.replace("leads(", "leads!inner(")).is("owner_id", null).eq("leads.owner_id", S.me.id)])]);
  if (error) throw error;
  const qerr = qr.find((r) => r.error)?.error; if (qerr) fail(qerr);
  const seen = new Set(), quotes = qr.flatMap((r) => r.data || []).filter((x) => !seen.has(x.id) && seen.add(x.id))
    .sort((a, b) => (a.sent_at < b.sent_at ? 1 : -1));
  // "🔁 Renewal: product — company" call tasks: show when that renewal actually ends (the task's own "Overdue" = the call is pending)
  const rIds = [...new Set((tasks || []).filter((t) => t.lead_id && t.title?.startsWith("🔁 Renewal:")).map((t) => t.lead_id))];
  const { data: rens } = rIds.length ? await sb.from("renewals").select("lead_id, product, end_date").in("lead_id", rIds).in("status", ["active", "unconfirmed"]) : { data: [] };
  return { tasks, dTasks, dActs, fus, quotes, rens };
}
VIEWS.tasks = async (el, o = {}) => {   // o.sw = a Mere / Team switch (cached view first), o.data = freshly loaded data to draw
  const all = el.dataset.all === "1" && isMgr(), key = `${S.me.id}:${all ? 1 : 0}`, okey = `${S.me.id}:${all ? 0 : 1}`;
  const hit = TK_CACHE.get(key), fresh = () => loadTasksData(all).then((d) => { TK_CACHE.set(key, { t: Date.now(), d }); return d; });
  let d = o.data;
  if (!d && o.sw && hit && Date.now() - hit.t < 5 * 60e3) {
    d = hit.d;
    fresh().then((nd) => {   // redraw with the newer data unless the user moved on or is typing in the search box
      if (!el.isConnected || S.route !== "tasks" || (el.dataset.all === "1" && isMgr()) !== all) return;
      if (el.contains(document.activeElement) && document.activeElement.tagName === "INPUT") return;
      VIEWS.tasks(el, { data: nd });
    }, () => {});
  } else if (!d) {
    el.classList.add("tk-busy");
    try { d = await fresh(); } finally { el.classList.remove("tk-busy"); }
    if ((el.dataset.all === "1" && isMgr()) !== all) return;   // switched again while this was loading
  }
  const oh = TK_CACHE.get(okey);
  // the other view (Mere / Team) is fetched when the pointer reaches its button: the click then shows it at once
  const warm = () => { if (warm.p || (oh && Date.now() - oh.t < 60e3)) return; warm.p = loadTasksData(!all).then((od) => TK_CACHE.set(okey, { t: Date.now(), d: od }), () => { warm.p = null; }); };
  const { tasks, dTasks, dActs, fus, quotes, rens } = d;
  const now = new Date(), end = new Date(); end.setHours(23, 59, 59, 999);
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const renOf = (t) => t.title?.startsWith("🔁 Renewal:") && (rens || []).filter((r) => r.lead_id === t.lead_id && t.title === `🔁 Renewal: ${r.product} — ${t.leads?.company}`.slice(0, 200)).sort((a, b) => a.end_date < b.end_date ? -1 : 1)[0];
  // the quotation's own follow-up (migration 217); the same moment on its customer is one reminder, not two
  const qfu = (x) => (Array.isArray(x.quote_fu) ? x.quote_fu[0] : x.quote_fu) || null;
  const wk = Date.now() + 7 * 864e5, qDue = (quotes || []).filter((x) => qfu(x)?.due_at && +new Date(qfu(x).due_at) <= wk);
  const twin = new Set(qDue.map((x) => `${x.lead_id}|${+new Date(qfu(x).due_at)}`));
  const items = [
    ...qDue.map((x) => ({ k: "q", id: x.id, at: qfu(x).due_at, title: "Quotation follow-up", no: x.quote_no, sub: x.leads?.company || x.to_party?.name || "", lead: x.lead_id, who: qfu(x).user_id || x.owner_id })),
    ...(tasks || []).map((t) => ({ k: "t", id: t.id, at: t.due_at, title: t.title, sub: t.leads?.company, lead: t.lead_id, who: t.assignee_id, ren: renOf(t) || null })),
    ...(fus || []).filter((l) => !twin.has(`${l.id}|${+new Date(l.next_follow_up)}`)).map((l) => ({ k: "f", id: l.id, at: l.next_follow_up, title: "Follow-up call", sub: l.company, lead: l.id, who: l.owner_id })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const qCo = (x) => x.leads?.company || x.to_party?.name || "";
  const qWho = (x) => (x.owner_id ? userName(x.owner_id) : x.leads?.owner_id ? userName(x.leads.owner_id) : "");
  const qRow = (x) => {
    const seenTxt = x.view_count ? `👁 ${L(`${x.view_count} baar dekhi`, `viewed ${x.view_count}×`)}` : L("abhi dekhi nahi", "not opened yet");
    const resp = x.customer_response === "accepted" ? ` <span class="badge good">✅ ${L("Accept ki", "Accepted")}</span>` : x.customer_response === "changes" ? ` <span class="badge warn">✏️ ${L("Changes maange", "Wants changes")}</span>` : "";
    const f = qfu(x);
    const fu = f?.due_at ? followBadge(f.due_at)
      : f?.replied_at ? `<span class="badge good" title="${h(L("Customer ka jawab aa gaya — unhe reply karo, follow-up 2 din baad apne aap wapas lag jayega", "The customer has answered — reply to them and the follow-up comes back by itself, 2 days later"))}">📩 ${L("Reply aaya", "Replied")} · ${h(ago(f.replied_at))}</span>`
      : !f && x.lead_id && x.leads?.next_follow_up ? followBadge(x.leads.next_follow_up)
      : `<button type="button" class="btn sm" data-qset="${x.id}" title="${h(L("2 din baad yaad dilane ke liye dabao", "Press to be reminded in 2 days"))}">⏰ ${L("Follow-up lagao", "Set follow-up")}</button>`;
    return `
      <div class="row" style="padding:11px 16px;border-bottom:1px solid var(--line);flex-wrap:nowrap">
        <span>📨</span>
        <div style="flex:1;min-width:0"><a href="#" class="mono" data-act="quote" data-id="${x.id}"><b>${h(x.quote_no)}</b></a> ${x.lead_id ? `<a href="#" data-act="lead" data-id="${x.lead_id}">${h(qCo(x))}</a>` : h(qCo(x))}${resp}
          <div class="mu" style="font-size:12px">${h(inr(x.grand_total))} · ${L("bheji", "sent")} ${h(ago(x.sent_at))} · ${h(seenTxt)}${all && qWho(x) ? ` · ${h(qWho(x))}` : ""}</div></div>${fu}</div>`;
  };
  const doneItems = [
    ...(dTasks || []).map((t) => ({ k: "t", id: t.id, at: t.done_at, title: t.title, sub: t.leads?.company, lead: t.lead_id, who: t.assignee_id })),
    ...(dActs || []).filter((a) => !(a.kind === "email" && /^📩/u.test(a.body || ""))).map((a) => ({ k: "a", kind: a.kind, id: a.id, at: a.created_at, title: actTitle(a), sub: a.leads?.company, lead: a.lead_id, who: a.user_id })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));
  const doneRow = (i) => `
      <div class="row" style="padding:9px 16px;border-bottom:1px solid var(--line);flex-wrap:nowrap">
        ${i.k === "t" ? `<input type="checkbox" checked data-tundo="${i.id}" title="${h(L("Galti se tick hua? Hatao — task wapas aa jayega", "Ticked by mistake? Untick — the task comes back"))}" aria-label="Undo" style="width:16px;height:16px;accent-color:var(--accent)">` : `<span>${DONE_IC[i.kind] || "•"}</span>`}
        <div style="flex:1;min-width:0"><span style="${i.k === "t" ? "text-decoration:line-through;color:var(--mu)" : ""}">${h(i.title)}</span> ${i.sub ? `<a href="#" data-act="lead" data-id="${i.lead}">${h(i.sub)}</a>` : ""}${all && i.who ? `<div class="mu" style="font-size:12px">${h(userName(i.who))}</div>` : ""}</div>
        <span class="mu" style="font-size:12px;white-space:nowrap">${h(new Date(i.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }))}</span></div>`;
  const tm = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const dayLbl = (t) => { const d = new Date(t), k = new Date(); k.setDate(k.getDate() + 1);
    const nice = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    return d.toDateString() === k.toDateString() ? `${L("Kal", "Tomorrow")} · ${nice}` : nice; };
  // section header + one plain line saying what the list is and what to do with it
  const sec = (id, title, n, hint) => `<div class="sec-t tk-sec" id="${id}">${title} <span class="tk-n">${n}</span></div>${hint ? `<div class="mu tk-hint">${hint}</div>` : ""}`;
  const draw = (s) => {
    el.dataset.tkq = s;
    const its = srchFilter(items, s, (i) => [i.title, i.no, i.sub, all ? userName(i.who) : ""]);
    // first what needs a person: due / overdue → customer replied → the coming ones by date → the rest
    const rank = (x) => { const f = qfu(x), t = f?.due_at ? +new Date(f.due_at) : 0; return t && t <= +end ? [0, t] : f?.replied_at ? [1, -new Date(f.replied_at)] : t ? [2, t] : [3, 0]; };
    const byNeed = (a, b) => { const p = rank(a), q = rank(b); return p[0] - q[0] || p[1] - q[1]; };
    const qs = srchFilter([...quotes].sort(byNeed), s, (x) => [x.quote_no, qCo(x), x.to_party?.contact, x.items_text, all ? qWho(x) : ""]);
    // today = anything dated today (even if its time has passed); overdue = an earlier day
    const today = [], later = [], over = [];
    its.forEach((i) => { const t = new Date(i.at); (t < day0 ? over : t <= end ? today : later).push(i); });
    over.sort((a, b) => new Date(b.at) - new Date(a.at));                 // most recent first — those are still worth saving
    const empty = (t) => `<div class="empty" style="padding:16px">${t}</div>`;
    const dn = srchFilter(doneItems, s, (i) => [i.title, i.sub, all ? userName(i.who) : ""]);
    const cnt = (f) => dn.filter(f).length, nT = cnt((i) => i.k === "t"), nC = cnt((i) => i.kind === "call"), nM = cnt((i) => i.kind === "email"), nW = cnt((i) => i.kind === "whatsapp");
    const sum = [nT && `${nT} task`, nC && `${nC} call`, nM && `${nM} mail`, nW && `${nW} WhatsApp`].filter(Boolean).join(" · ");
    const timeBadge = (i) => new Date(i.at) < now ? `<span class="badge warn">⏰ ${h(tm(i.at))} · ${L("time nikal gaya", "time passed")}</span>` : `<span class="badge">🕐 ${h(tm(i.at))}</span>`;
    const line = (i, badge) => `
      <div class="row tk-row">
        ${i.k === "t" ? `<input type="checkbox" data-tdone="${i.id}" aria-label="Done" title="${h(L("Ho gaya? Tick karo", "Done? Tick it"))}">` : i.k === "q" ? `<input type="checkbox" data-qdone="${i.id}" aria-label="Done" title="${h(L("Follow-up kar liya? Tick karo — jawab na aaye toh 2 din baad phir yaad dilayenge", "Followed up? Tick it — no answer, and you're reminded again in 2 days"))}">` : `<span title="${h(L("Customer ko call karna hai", "Call the customer"))}">📞</span>`}
        <div class="tk-main"><b>${h(i.k === "f" ? L("Follow-up call", "Follow-up call") : i.title)}</b> ${i.k === "q" ? `<a href="#" class="mono" data-act="quote" data-id="${i.id}">${h(i.no)}</a> ` : ""}${i.sub ? (i.lead ? `<a href="#" data-act="lead" data-id="${i.lead}">${h(i.sub)}</a>` : h(i.sub)) : ""}${i.ren ? renLine(i.ren) : ""}${all ? `<div class="mu" style="font-size:12px">${h(userName(i.who))}</div>` : ""}</div>${badge}</div>`;
    // upcoming, under a small header per day
    let lastDay = "";
    const laterHtml = later.map((i) => { const d = new Date(i.at).toDateString(), head = d !== lastDay ? `<div class="tk-day">${h(dayLbl(i.at))}</div>` : ""; lastDay = d; return head + line(i, `<span class="badge">🕐 ${h(tm(i.at))}</span>`); }).join("");
    const OVER_MAX = 20, showAll = el.dataset.tkover === "1";
    const overHtml = (showAll ? over : over.slice(0, OVER_MAX)).map((i) => line(i, i.ren ? `<span class="badge warn">📞 ${L("Call baaki", "Call pending")} · ${h(ago(i.at))}</span>` : followBadge(i.at))).join("")
      + (over.length > OVER_MAX && !showAll ? `<button class="btn ghost tk-more" data-tkover>${L(`Baaki ${over.length - OVER_MAX} bhi dikhao`, `Show the other ${over.length - OVER_MAX}`)}</button>` : "");
    const tile = (id, ic0, n, label, tone = "") => `<button type="button" class="${tone}" data-tkgo="${id}"><b>${ic0} ${n}</b><span>${label}</span></button>`;
    el.innerHTML = `<div class="toolbar">${isMgr() ? `<div class="chips boxes"><button class="chip ${all ? "" : "on"}" data-ta="0">Mere</button><button class="chip ${all ? "on" : ""}" data-ta="1">Team</button></div>` : ""}${srchBox("tkq", s, L("Search — company, task, quotation no., product…", "Search — company, task, quotation no., product…"))}<button class="btn primary" data-act="newTask">${ic("plus")} Task</button></div>
    <div class="tk-sum">
      ${tile("tkToday", "🟡", today.length, L("Aaj karna hai", "To do today"), today.length ? "warn" : "")}
      ${tile("tkQuote", "📨", qs.length, L("Quotation follow-up", "Quotation follow-ups"))}
      ${tile("tkLater", "📅", later.length, L("Aage (agle din)", "Coming up"))}
      ${tile("tkDone", "✅", dn.length, L("Aaj ho gaya", "Done today"), dn.length ? "good" : "")}
      ${tile("tkOver", "🔴", over.length, L("Overdue — reh gaya", "Overdue — missed"), over.length ? "bad" : "")}
    </div>
    ${sec("tkToday", "🟡 " + L("Aaj karna hai", "To do today"), today.length, L("Aaj ke task aur follow-up calls, time ke hisaab se. Task ho jaye toh ☐ tick karo · call ke baad customer kholke agla follow-up set karo.", "Today's tasks and follow-up calls, by time. Tick ☐ when a task is done · after a call, open the customer and set the next follow-up."))}
    <div class="card">${today.map((i) => line(i, i.ren && new Date(i.at) < now ? `<span class="badge warn">📞 ${L("Call baaki", "Call pending")}</span>` : timeBadge(i))).join("") || empty(L("Aaj ke liye kuch nahi bacha 🎉", "Nothing left for today 🎉"))}</div>
    ${sec("tkQuote", "📨 " + L("Quotation bheji — follow-up karo", "Quotations sent — follow up"), qs.length, L("Pichle 60 din mein bheji gayi quotations jo abhi Won / Lost nahi hui. Follow-up apne aap lagta hai: bhejne ke 2 din baad · customer ka reply aaya toh hat jata hai · aap jawab doge toh wapas lag jata hai.", "Quotations sent in the last 60 days that are not won / lost yet. The follow-up is set by itself, 2 days after sending · a reply from the customer removes it · once you write back it returns."))}
    <div class="card">${qs.map(qRow).join("") || empty("—")}</div>
    ${sec("tkLater", "📅 " + L("Aage — aane wale din", "Coming up"), later.length, L("Agle dino ke task aur calls, din ke hisaab se.", "Tasks and calls for the coming days, by day."))}
    <div class="card">${laterHtml || empty("—")}</div>
    ${sec("tkDone", "✅ " + L("Aaj ho gaya", "Done today"), dn.length, sum ? h(sum) + " · " + L("galti se tick hua task untick karo, wapas list mein aa jayega", "untick a task ticked by mistake to bring it back") : "")}
    <div class="card">${dn.map(doneRow).join("") || empty(L("Aaj abhi kuch complete nahi hua — task tick karo, ya call / mail / WhatsApp karo, yahan dikhega", "Nothing done yet today — tick a task, or call / mail / WhatsApp, and it shows here"))}</div>
    ${sec("tkOver", "🔴 " + L("Overdue — reh gaya", "Overdue — missed"), over.length, L("Pichli tareekh ke kaam jo abhi tak nahi hue (naye upar). Karo aur tick karo, ya customer kholke nayi follow-up date daalo.", "Earlier work still not done (newest first). Do it and tick it, or open the customer and set a new follow-up date."))}
    <div class="card">${overHtml || empty(L("Kuch overdue nahi 👍", "Nothing overdue 👍"))}</div>`;
    $$("[data-tkgo]", el).forEach((b) => b.onclick = () => $("#" + b.dataset.tkgo, el)?.scrollIntoView({ behavior: "smooth", block: "start" }));
    $("[data-tkover]", el)?.addEventListener("click", () => { el.dataset.tkover = "1"; draw(el.dataset.tkq || ""); });
    $$("[data-ta]", el).forEach((b) => { if (!b.classList.contains("on")) { b.onpointerenter = warm; b.onfocus = warm; } });
    $$("[data-ta]", el).forEach((b) => b.onclick = () => { if (el.dataset.all === b.dataset.ta) return; el.dataset.all = b.dataset.ta; $$("[data-ta]", el).forEach((c) => c.classList.toggle("on", c === b)); VIEWS.tasks(el, { sw: true }).catch(fail); });
    $$("[data-tdone]", el).forEach((c) => c.onchange = async () => { const { error: e1 } = await sb.from("tasks").update({ done: true, done_at: new Date().toISOString() }).eq("id", c.dataset.tdone); if (e1) return fail(e1); TK_CACHE.clear(); toast("Done ✔"); VIEWS.tasks(el); });
    $$("[data-qdone]", el).forEach((c) => c.onchange = async () => { c.disabled = true; const { data: at, error: e1 } = await sb.rpc("quote_fu_set", { p_quote: +c.dataset.qdone, p_done: true }); if (e1) { c.disabled = c.checked = false; return fail(e1); } TK_CACHE.clear(); toast(at ? L(`✔ Ho gaya — jawab na aaya toh ${dt(at)} ko phir yaad dilayenge`, `✔ Done — no answer, and you're reminded again on ${dt(at)}`) : "Done ✔"); VIEWS.tasks(el); refreshBadges(); });
    $$("[data-qset]", el).forEach((b) => b.onclick = () => busy(b, async () => { const { data: at, error: e1 } = await sb.rpc("quote_fu_set", { p_quote: +b.dataset.qset }); if (e1) throw e1; TK_CACHE.clear(); if (at) toast(L(`⏰ Follow-up lag gaya: ${dt(at)}`, `⏰ Follow-up set: ${dt(at)}`)); VIEWS.tasks(el); }));
    $$("[data-tundo]", el).forEach((c) => c.onchange = async () => { const { error: e1 } = await sb.from("tasks").update({ done: false, done_at: null }).eq("id", c.dataset.tundo); if (e1) return fail(e1); TK_CACHE.clear(); toast(L("↩ Task wapas list mein", "↩ Task back on the list")); VIEWS.tasks(el); });
    wireSrch(el, "tkq", draw);
  };
  draw(el.dataset.tkq || "");
};
// the lead work that counts as "done today" on the Tasks page
const DONE_KINDS = ["call", "email", "whatsapp", "status", "note", "meeting"];
const DONE_IC = { call: "📞", email: "✉️", whatsapp: "💬", status: "🔀", note: "📝", meeting: "🤝" };
function actTitle(a) {
  const b = String(a.body || "").replace(/\s+/g, " ").trim();
  if (a.kind === "email") { const sub = b.replace(/^✉️\s*Email bheja\s*→\s*[^·]*·?\s*/u, ""); return L("Mail bheja", "Mail sent") + (sub && sub !== b ? " — " + sub.slice(0, 80) : ""); }
  if (a.kind === "whatsapp") return L("WhatsApp kiya", "WhatsApp sent");
  if (a.kind === "call") return L("Call kiya", "Called") + (b ? " — " + b.replace(/^📞\s*/, "").slice(0, 80) : "");
  return b.slice(0, 100) || a.kind;
}
function renLine(r) {
  const d = Math.round((new Date(r.end_date + "T00:00:00") - new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00")) / 864e5);
  return `<div class="mu" style="font-size:12px;margin-top:2px">📅 ${L("Renewal khatam", "Renewal ends")} ${h(dOnly(r.end_date))} · <b style="color:${d < 0 ? "var(--bad,#dc2626)" : d <= 7 ? "var(--warn,#d97706)" : "inherit"}">${d < 0 ? L(`${-d} din pehle khatam`, `ended ${-d} days ago`) : d === 0 ? L("aaj", "today") : L(`${d} din baaki`, `${d} days left`)}</b> — ${L("customer ko call karke renew karwao, phir ✔ tick karo", "call the customer to renew, then tick ✔")}</div>`;
}
ACT.newTask = () => taskForm({});
function taskForm(t, done) {
  const m = modal({
    title: "Naya task",
    body: `<label class="f">Kya karna hai *</label><input class="input" id="tt" maxlength="200" value="${h(t.title || "")}">
      <label class="f">Kab</label><input class="input" id="td" type="datetime-local" value="${h(toLocalInput(new Date(Date.now() + 864e5)))}">
      ${isMgr() ? `<label class="f">Kisko</label><select class="input" id="tw">${assignable().map((u) => `<option value="${u.id}" ${u.id === S.me.id ? "selected" : ""}>${h(u.full_name)}</option>`).join("")}</select>` : ""}`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="ts">Save</button>`,
  });
  $("#ts", m).onclick = (e) => busy(e.target, async () => {
    const title = $("#tt", m).value.trim(), at = $("#td", m).value;
    if (!title || !at) return toast("Title aur time daalo", true);
    const { error } = await sb.from("tasks").insert({ title, due_at: new Date(at).toISOString(), lead_id: t.lead_id || null, assignee_id: $("#tw", m)?.value || S.me.id, created_by: S.me.id });
    if (error) throw error; closeModal(); toast("Task added ✔"); done ? done() : softRefresh();
  });
}

// ---------------------------------------------------------------------
//  Pages split out of main.js (smaller first load): each loads the first time it is opened
// ---------------------------------------------------------------------
function lazyPage(file, views, acts) {
  let p = null; const load = () => (p ||= import(file).catch((e) => { p = null; throw e; }));
  const wrap = (box, k) => { const stub = async (...a) => { await load(); if (box[k] === stub) throw new Error(file + ": " + k + " missing"); return box[k](...a); }; box[k] = stub; };
  views.forEach((k) => wrap(VIEWS, k)); acts.forEach((k) => wrap(ACT, k));
  return load;
}
const loadQuotes = lazyPage("./pg-quotes.js", ["quotes"], ["newQuote", "delQuote", "quote"]);
// other files call these through HOOK — the first call loads the quotations code
["quotesFor", "quoteFollowMail", "quotePdfView", "proformaPdf", "proformaView"].forEach((k) => { const stub = async (...a) => { await loadQuotes(); if (HOOK[k] === stub) throw new Error("pg-quotes.js: " + k + " missing"); return HOOK[k](...a); }; HOOK[k] = stub; });
lazyPage("./pg-admin.js", ["team", "company", "automation", "audit"], ["addUser", "editUser", "pwUser", "toggleUser", "handover", "distribute", "runIngest"]);
lazyPage("./pg-profile.js", [], ["profile"]);
lazyPage("./pcard.js", [], ["person"]);   // tap a photo / name → the person's card
const quoteEditor = (...a) => import("./pg-quotes.js").then((m) => m.quoteEditor(...a));
const isoDay = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
// ---------------------------------------------------------------------
//  REPORTS
// ---------------------------------------------------------------------
const RPD = dateState("reports", "month");
// v251 · Reports has two tabs: Sales (team / product / month, rsales.js) and Calls & email (the older report)
let RTAB = localStorage.getItem("gn.rtab") || "sales";
VIEWS.reports = async (el) => {
  el.innerHTML = `<div class="seg rtabs" role="tablist" aria-label="Reports">${[["sales", "💰 " + L("Sales", "Sales")], ["act", "📞 " + L("Calls & email", "Calls & email")]].map(([k, l]) => `<button class="seg-b ${RTAB === k ? "on" : ""}" role="tab" aria-selected="${RTAB === k}" data-rt="${k}">${h(l)}</button>`).join("")}</div><div id="rbody"></div>`;
  $$("[data-rt]", el).forEach((b) => b.onclick = () => { if (RTAB === b.dataset.rt) return; RTAB = b.dataset.rt; localStorage.setItem("gn.rtab", RTAB); VIEWS.reports(el).catch(fail); });
  const body = $("#rbody", el);
  if (RTAB === "sales") return import("./rsales.js").then((m) => m.viewSalesReport(body, { openLead }));
  return reportsActivity(body);
};
async function reportsActivity(el) {
  const { from, to, label } = dateRange(RPD);
  const [{ data: calls, error }, { data: st }, { data: em }] = await Promise.all([sb.rpc("calls_report_range", { p_from: from, p_to: to }), sb.rpc("dashboard_stats"), sb.rpc("email_report_range", { p_from: from, p_to: to })]);
  if (error) throw error;
  const users = new Map();
  (calls || []).forEach((c) => { const u = users.get(c.user_id) || { calls: 0, pos: 0, days: new Set() }; u.calls += +c.calls; u.pos += +c.positive; u.days.add(c.day); users.set(c.user_id, u); });
  const rows = [...users.entries()].map(([id, u]) => ({ id, name: userName(id), ...u, avg: u.calls / Math.max(1, u.days.size), conv: u.calls ? (u.pos / u.calls) * 100 : 0 })).sort((a, b) => b.calls - a.calls);
  const series = callSeries(calls, from, to);
  const bs = st?.by_status || {}, src = st?.by_source || {};
  const total = Object.values(bs).reduce((a, b) => a + b, 0), won = bs.won || 0;
  el.innerHTML = `
    <div class="toolbar">${dateBarHtml("reports", RPD)}<span class="sp" style="flex:1"></span><button class="btn" id="rexp">${ic("download")} Export CSV</button></div>
    <div class="kpis">
      <div class="card kpi"><div class="l">Total calls · ${h(label)}</div><div class="v">${num(rows.reduce((a, r) => a + r.calls, 0))}</div></div>
      <div class="card kpi"><div class="l">Positive outcomes</div><div class="v">${num(rows.reduce((a, r) => a + r.pos, 0))}</div><div class="s">interested / quote / demo / won</div></div>
      <div class="card kpi"><div class="l">Win rate (all leads)</div><div class="v">${total ? ((won / total) * 100).toFixed(1) : 0}%</div><div class="s">${num(won)} won / ${num(total)}</div></div>
      <div class="card kpi"><div class="l">Pipeline value</div><div class="v">${inrShort(st?.pipeline_value)}</div></div>
    </div>
    <div class="card"><div class="card-h"><h3>Calls per day</h3></div><div class="card-b">${barChart(series, { height: 210, label: "Calls per day", hiLast: series.endsToday })}</div></div>
    <div class="cols sec">
      <div class="card rp-team"><div class="card-h"><h3>${isMgr() ? "Team performance" : L("Meri performance", "My performance")}</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Naam</th><th class="num">Calls</th><th class="num">Avg / din</th><th class="num">Positive</th><th class="num">Conversion</th></tr></thead><tbody>
        ${rows.map((r) => `<tr style="cursor:default"><td class="co">${h(r.name)}</td><td class="num">${num(r.calls)}</td><td class="num">${r.avg.toFixed(1)}</td><td class="num">${num(r.pos)}</td><td class="num">${r.conv.toFixed(1)}%</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Is period mein koi call nahi</td></tr>`}</tbody></table></div></div>
      <div class="stack"><div class="card"><div class="card-h"><h3>Funnel</h3></div><div class="card-b">${hbars(STATUSES.map(([k, l]) => ({ l, v: bs[k] || 0 })))}</div></div>
        <div class="card"><div class="card-h"><h3>Lead sources</h3></div><div class="card-b">${hbars(Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ l: SOURCES[k] || k, v })))}</div></div></div>
    </div>
    <div class="card sec"><div class="card-h"><h3>✉️ Email performance · ${h(label)}</h3></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Naam</th><th class="num">Emails bheje</th><th class="num">Replies</th><th class="num">Companies jinhone reply kiya</th><th class="num">Reply rate</th></tr></thead><tbody>
      ${(em || []).sort((a, b) => b.sent - a.sent).map((r) => `<tr style="cursor:default"><td class="co">${h(userName(r.user_id))}</td><td class="num">${num(r.sent)}</td><td class="num">${num(r.replies)}</td><td class="num">${num(r.replied_contacts)}</td><td class="num">${r.sent ? ((r.replied_contacts / r.sent) * 100).toFixed(1) : "0.0"}%</td></tr>`).join("") || `<tr><td colspan="5" class="empty">Is period mein CRM se koi email nahi gaya</td></tr>`}
    </tbody></table></div></div>`;
  wireDateBar(el, "reports", RPD, () => reportsActivity(el));
  $("#rexp", el).onclick = () => download(`calls-report-${from || "start"}-to-${to || "today"}.csv`, toCSV((calls || []).map((c) => ({ ...c, name: userName(c.user_id) })), [["day", "Date"], ["name", "User"], ["calls", "Calls"], ["positive", "Positive"]]));
}

const pwOk = (p) => p && p.length >= 10 && /[a-z]/i.test(p) && /\d/.test(p);
// ---------------------------------------------------------------------
//  COMMAND PALETTE (Ctrl+K)
// ---------------------------------------------------------------------
// open a feature found in the palette: go to its page, then click its button or scroll to its card
const navIcon = (r) => NAV.find((n) => n[0] === r)?.[2] || "search";
async function waitFor(fn, ms = 6000) {
  for (let t = 0; t < ms; t += 120) { const x = fn(); if (x) return x; await new Promise((r) => setTimeout(r, 120)); }
  return null;
}
// bring a part of the page into view and mark it. Cards above it may still be loading and push it away, so its place is
// checked for a few seconds (`again` finds it if the page redraws) — until the person scrolls, clicks or types.
function flash(el, again) {
  if (!el) return;
  let box, was = null, n = 0;
  const mark = (e) => { box = e.closest(".card, .modal-b > div, label") || e; box.classList.remove("pal-flash"); void box.offsetWidth; box.classList.add("pal-flash"); const b = box; setTimeout(() => b.classList.remove("pal-flash"), 2200); };
  const TOP = 72;                                                         // the sticky top bar + a little air
  const show = (smooth) => { const tall = box.getBoundingClientRect().height > innerHeight - 2 * TOP; box.style.scrollMarginTop = TOP + "px"; box.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: tall ? "start" : "center" }); };
  const off = () => { const r = box.getBoundingClientRect(); return r.height > innerHeight - 2 * TOP ? Math.abs(r.top - TOP) > 8 : Math.abs(r.top + r.height / 2 - innerHeight / 2) > 24; };
  mark(el); show(!matchMedia("(prefers-reduced-motion: reduce)").matches);
  const route0 = location.hash, EV = ["wheel", "touchstart", "pointerdown", "keydown"], stop = () => { clearInterval(iv); EV.forEach((x) => removeEventListener(x, stop, true)); };
  const iv = setInterval(() => {
    if (++n > 25 || location.hash !== route0) return stop();
    if (!box.isConnected) { const e = again?.(); if (!e) return; mark(e); show(); was = null; return; }
    const top = Math.round(box.getBoundingClientRect().top);
    if (was === top && off()) show();                                     // it has settled, but not where it should be
    was = top;
  }, 200);
  EV.forEach((x) => addEventListener(x, stop, { capture: true, passive: true }));
}
async function goFeature(f) {
  const o = f.opts || {};
  if (o.fn === "theme") return ACT.theme();
  if (o.fn === "gmail") return gmailSetup();
  if (o.fn === "profile") {
    ACT.profile();
    if (o.focus) flash(await waitFor(() => document.querySelector(`.modal ${o.focus}`), 3000));
    return;
  }
  const before = $("#page")?.firstElementChild, moving = S.route !== f.route || location.hash.split("/").length > 2;
  if (moving) location.hash = "#/" + f.route;
  // wait until the new page has drawn (its content replaced), so we never click the old page
  await waitFor(() => S.route === f.route && $("#page")?.firstElementChild && (!moving || $("#page").firstElementChild !== before));
  if (o.pre) {
    const tab = await waitFor(() => $(`#page ${o.pre}`), 2500);
    if (tab && !tab.classList.contains("on")) { tab.click(); await new Promise((r) => setTimeout(r, 500)); }
  }
  if (o.click) {
    const b = await waitFor(() => $(`#page ${o.click}`) || document.querySelector(o.click));
    if (b) { b.scrollIntoView({ block: "center" }); b.click(); }
    return;
  }
  if (o.find || o.sel) {
    const words = [].concat(o.find || []).map((w) => w.toLowerCase()), t0 = Date.now();
    const text = (e) => e.textContent.toLowerCase().replace(/^[^a-z0-9]+/, "").trim();
    const find = (any) => {
      if (o.sel) return $(`#page ${o.sel.replace(/^#page /, "")}`);
      const heads = $$("#page h2, #page h3, #page h4, #page summary, #page .sec-t");
      for (const w of words) { const e = heads.find((x) => text(x).startsWith(w)) || heads.find((x) => text(x).includes(w)); if (e) return e; }
      return any ? $$("#page .card-h, #page button, #page .chip, #page label.f").find((e) => words.some((w) => text(e).includes(w))) : null;
    };
    const hit = await waitFor(() => (S.route !== f.route ? "left" : find(Date.now() - t0 > 2500)), 7000);   // a heading first; a button only when no heading comes
    if (hit === "left") return;
    if (!hit) return toast(L(`"${f.l}" abhi is page pe nahi hai — khali ya band ho sakta hai`, `"${f.l}" isn't on this page right now — it may be empty or turned off`));
    const fold = hit.closest("details"); if (fold && !fold.open) fold.open = true;   // a folded card (e.g. Salary sheet) opens
    flash(hit, () => find(true));
  }
}

ACT.palette = () => {
  const m = modal({ title: "Search", body: `<input class="input" id="pq" placeholder="${h(L("Company, phone, quotation, OBF, order, renewal… ya koi feature", "Company, phone, quotation, OBF, order, renewal… or any feature"))}" autocomplete="off" aria-label="${h(L("Dhoondo", "Search"))}"><div class="pal-list" id="pl" role="listbox"></div>` });
  m.classList.add("palette"); m.querySelector(".modal-h").hidden = true; m.querySelector(".modal-b").style.padding = "0";
  const inp = $("#pq", m), list = $("#pl", m); let items = [], sel = 0, t, seq = 0, shown = "", enter = false;   // shown = the text the list belongs to · enter = Enter was pressed before the list was ready
  const pages = NAV.filter((n) => n.length >= 3 && typeof n[1] === "string" && (!n[3] || n[3]()) && canSee(n[0])).map((n) => ({ route: n[0], title: n[1] }));
  const okFeature = (route, o = {}) => {
    if ((o.admin && !isAdmin()) || (o.mgr && !isMgr())) return false;
    if (route.startsWith("@")) return true;
    return pages.some((p) => p.route === route);
  };
  const where = (r) => (r === "@me" ? L("Mera profile", "My profile") : r === "@app" ? "App" : TITLES[r] || r);
  const navItems = pages.map((p) => ({ l: p.title, s: L("Page", "Page"), i: navIcon(p.route), go: () => { location.hash = "#/" + p.route; } }));
  let looking = false;      // some groups are still on their way
  const draw = () => {
    list.innerHTML = items.map((it, i) => `${it.head ? `<div class="pal-head">${h(it.head)}</div>` : ""}<div class="pal-item ${i === sel ? "on" : ""}" data-i="${i}" role="option" aria-selected="${i === sel}">${it.i ? `<span class="pal-ic">${ic(it.i)}</span>` : ""}<span class="pal-l">${h(it.l)}</span><small>${h(it.s)}</small></div>`).join("")
      || `<div class="empty">${looking ? L("Dhoondh raha hai…", "Searching…") : L("Kuch nahi mila — dusra shabd try karo", "Nothing found — try another word")}</div>`;
    list.querySelector(".pal-item.on")?.scrollIntoView({ block: "nearest" });
  };
  const run = async () => {
    const my = ++seq;
    const raw = inp.value.trim(), s = raw.replace(/[%,()*"\\]/g, " "), w = srchPat(s);
    if (!raw) { items = navItems; sel = 0; shown = ""; enter = false; return draw(); }
    const goNow = () => { if (!enter || !items.length) return false; enter = false; const it = items[0]; closeModal(); it.go(); return true; };
    const { findFeatures } = await import("./find.js"); if (my !== seq) return;
    const feats = findFeatures(raw, { pages, ok: okFeature, lang: getLang() }).map((f) => f.kind === "page"
      ? { l: f.l, s: L("Page", "Page"), i: navIcon(f.route), go: () => { location.hash = "#/" + f.route; } }
      : { l: f.l, s: where(f.route), i: f.route === "@me" ? "users" : f.route === "@app" ? "moon" : navIcon(f.route), go: () => goFeature(f) });
    if (feats.length) feats[0].head = L("Features aur pages", "Features & pages");
    looking = s.length >= 2 && !!w;
    items = feats; sel = 0; shown = raw; draw();
    if (goNow()) return;
    if (looking) {
      // v276 · one box finds everything you may open: leads, quotations, OBF, orders, renewals, RFQs, vendor POs, tickets
      const has = (r) => pages.some((p) => p.route === r), none = Promise.resolve({ data: [] });
      const desc = { ascending: false };
      // v379 · each group is drawn as soon as it and the groups above it are there (leads first), so nothing on screen moves down
      const head = (hd, xs) => { if (xs.length) xs[0].head = hd; return xs; };
      const leadsP = ["leads", "today", "quotes", "orders", "renewals", "support"].some(has) ? import("./lsearch.js").then((x) => x.findLeads(raw, 6)) : none;          // v234 · smart, best match first (HR has no sales pages → no customers)
      const lsP = Promise.resolve(leadsP).then((r) => r.data || [], () => []);
      const groups = [
        [lsP, L("Leads", "Leads"), (l) => ({ l: l.company, s: [l.city, STATUS[l.status]?.l].filter(Boolean).join(" · "), i: "list", go: () => openLead(l.id) })],
        [has("quotes") ? quoteHits(raw).then((ids) => srchOr(onlyIds(sb.from("quotations").select("id, quote_no, to_party, status, grand_total, quote_date"), ids), raw, ["search_text"]).order("quote_date", desc).order("id", desc).limit(5)) : none,
          L("Quotations", "Quotations"), (q) => ({ l: `${q.quote_no} · ${q.to_party?.name || ""}`, s: `${q.status} · ${inr(q.grand_total)}`, i: "file", go: () => { location.hash = "#/quotes/" + q.id; } })],
        [has("obf") ? srchOr(sb.from("obfs").select("id, obf_no, customer, status, grand_total"), raw, ["obf_no", "customer->>name", "po_no", "vendor_po"]).order("created_at", desc).limit(4) : none,
          "OBF", (o) => ({ l: `OBF ${o.obf_no || ""} · ${o.customer?.name || ""}`, s: `${o.status} · ${inr(o.grand_total)}`, i: "check", go: () => { location.hash = "#/obf/" + o.id; } })],
        [has("orders") ? srchOr(sb.from("orders").select("*, leads(company)"), raw, ["order_no", "po_number", "notes"]).order("created_at", desc).limit(4) : none,
          L("Orders", "Orders"), (o) => ({ l: `${o.order_no} · ${o.leads?.company || ""}`, s: `${o.status} · ${inr(o.amount)}${o.po_number ? " · PO " + o.po_number : ""}`, i: "rupee", go: () => { location.hash = "#/orders"; orderForm(o, () => softRefresh()); } })],
        // + the renewals of the companies found ("plan smart" → its M365 / Tally / AMC lines)
        [has("renewals") ? Promise.all([srchOr(sb.from("renewals").select("*, leads(company)"), raw, ["product", "vendor", "notes"]).order("end_date").limit(4),
          lsP.then((ls) => ls.length && my === seq ? sb.from("renewals").select("*, leads(company)").in("lead_id", ls.slice(0, 3).map((l) => l.id)).in("status", ["active", "unconfirmed"]).order("end_date").limit(6) : none)])
          .then(([{ data: a }, { data: b }]) => ({ data: [...(a || []), ...(b || []).filter((x) => !(a || []).some((y) => y.id === x.id))].slice(0, 6) })) : none,
          L("Renewals", "Renewals"), (r) => ({ l: `${r.product} · ${r.leads?.company || ""}`, s: `${r.status} · ${L("khatam", "ends")} ${dOnly(r.end_date)}`, i: "refresh", go: () => { location.hash = "#/renewals"; renewalForm(r, () => softRefresh()); } })],
        [has("rfqs") ? srchOr(sb.from("rfqs").select("id, rfq_no, company, product"), raw, ["company", "rfq_no", "product", "contact"]).order("created_at", desc).limit(4) : none,
          "RFQs", (r) => ({ l: `${r.rfq_no} · ${r.company}`, s: r.product || "RFQ", i: "inbox", go: () => ACT.rfq({ dataset: { id: r.id } }) })],
        [has("purchase") ? srchOr(sb.from("purchase_orders").select("id, po_no, vendor_name, status, grand_total"), raw, ["po_no", "vendor_name", "notes"]).order("created_at", desc).limit(3) : none,
          L("Vendor POs", "Vendor POs"), (p) => ({ l: `${p.po_no} · ${p.vendor_name || ""}`, s: `${p.status} · ${inr(p.grand_total)}`, i: "tag", go: () => { location.hash = "#/purchase/" + p.id; } })],
        [has("support") ? srchOr(sb.from("tickets").select("id, ticket_no, title, status"), raw, ["ticket_no", "title"]).order("created_at", desc).limit(3) : none,
          L("Tickets", "Tickets"), (t) => ({ l: `${t.ticket_no} · ${t.title}`, s: t.status, i: "tool", go: () => { location.hash = "#/support/" + t.id; } })],
      ].map(([q, hd, row]) => Promise.resolve(q).then((r) => head(hd, (Array.isArray(r) ? r : r?.data || []).map(row)), () => []));
      for (const g of groups) {
        const xs = await g;
        if (my !== seq) return;      // a newer search already ran
        if (!xs.length) continue;
        items = [...items, ...xs]; draw();
        if (goNow()) return;
      }
      looking = false; enter = false; draw();
    }
  };
  inp.oninput = () => { enter = false; clearTimeout(t); t = setTimeout(run, 160); };
  inp.onkeydown = (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(items.length - 1, sel + 1); draw(); e.preventDefault(); }
    if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    if (e.key === "Enter" && inp.value.trim() !== shown) { enter = true; clearTimeout(t); run(); return; }   // typed fast: open what was typed, not the list before it
    if (e.key === "Enter" && items[sel]) { const it = items[sel]; closeModal(); it.go(); }
  };
  list.onclick = (e) => { const r = e.target.closest("[data-i]"); if (r) { const it = items[+r.dataset.i]; closeModal(); it.go(); } };
  run();
};

// ---------------------------------------------------------------------
//  Boot
// ---------------------------------------------------------------------
if (CONFIG.SUPABASE_URL.includes("YOUR-PROJECT")) {
  root.innerHTML = `<div class="auth-form" style="min-height:100vh"><div style="max-width:480px"><div class="logo">G</div><h1>${L("Setup baaki hai", "Setup needed")}</h1><p class="mu">${L('<span class="mono">config.js</span> mein apna Supabase URL aur anon key daalo. Steps <span class="mono">SETUP.md</span> mein hain.', 'Put your Supabase URL and anon key in <span class="mono">config.js</span>. The steps are in <span class="mono">SETUP.md</span>.')}</p></div></div>`;
} else {
  start();
}

// used by the split-out pages (pg-*.js)
export { $, $$, ACT, FX_NAMES, PAGEABLE, TAGLINES, TITLES, VIEWS, closeDrawer, doUndo, enquiryShareHtml, isoDay, openLead, pwOk, refreshBadges, renderShell, rolePages, root, route, softRefresh, wireEnquiryShare };
