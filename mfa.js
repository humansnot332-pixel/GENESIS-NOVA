// =====================================================================
//  mfa.js · 2-step login (migration 256): the password + the 6-digit code from the phone
//   • the lock itself is in the database (session_ok / login_gate) — this file only asks for the code
//   • passGate(): may this login come in?  • stepHtml / wireStep: the code page after the password
//   • card(): "My profile" — switch it on (QR), off, remembered devices  • teamCard / resetFor: the Team page (Admins)
// =====================================================================
import { sb, S, h, toast, busy, confirmBox, copyText, closeModal, userName, ago, dt } from "./core.js";
import { L } from "./i18n.js";
import { parseUA } from "./logins.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const key = (uid) => "crm_2s_" + uid;                     // this browser's 30-day key (the database keeps only its hash)
const keep = (uid, t) => { try { if (t) localStorage.setItem(key(uid), t); else localStorage.removeItem(key(uid)); } catch { /* storage blocked: the code is asked every time */ } };
const label = () => { const p = parseUA(navigator.userAgent); return [p.browser, p.os].filter(Boolean).join(" · ") || "Device"; };
const wrong = (e) => (/invalid totp|verification_failed|mfa_verification/i.test(`${e?.code} ${e?.message}`) ? L("Code galat hai — app mein abhi jo dikh raha hai wo daalo", "Wrong code — type the one the app shows now")
  : e?.status === 429 || /rate/i.test(e?.code || "") ? L("Bahut baar try kiya. 1 minute ruko.", "Too many tries. Wait a minute.") : e?.message || L("Nahi hua", "Couldn't do it"));
const clean = (v) => String(v || "").replace(/\D/g, "").slice(0, 6);

/** ok | code | setup | locked | ended */
export async function passGate(session, remember = false) {
  const uid = session.user.id; let t = null;
  try { t = localStorage.getItem(key(uid)); } catch { /* fine */ }
  const { data, error } = await sb.rpc("login_gate", { p_trust: t, p_remember: remember, p_label: label() });
  if (error) throw error;
  if (data.trust) keep(uid, data.trust); else if (data.state === "code" && t) keep(uid, null);      // expired, or forgotten on purpose
  return data.state;
}
/** the code → this login becomes a full one. Throws with a plain message */
export async function stepUp(code) {
  code = clean(code); if (code.length !== 6) throw new Error(L("6 number ka code daalo", "Enter the 6-digit code"));
  const { data, error } = await sb.auth.mfa.listFactors(); if (error) throw error;
  const f = (data?.totp || [])[0]; if (!f) throw new Error(L("2-step chalu nahi hai", "2-step is not on"));
  const r = await sb.auth.mfa.challengeAndVerify({ factorId: f.id, code }); if (r.error) throw new Error(wrong(r.error));
  S.session = (await sb.auth.getSession()).data.session || S.session;
  return f.id;
}
export const needsCode = (e) => /insufficient_aal|aal2/i.test(`${e?.code} ${e?.message}`);

const codeIn = (id) => `<input class="input tf-code" id="${id}" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" placeholder="••••••" aria-label="${h(L("Phone ka 6 number ka code", "6-digit code from the phone"))}">`;
const keepBox = (id) => `<label class="tf-keep"><input type="checkbox" id="${id}" checked><span>${L("Is device ko 30 din yaad rakho <small>(apna PC / phone ho tabhi)</small>", "Remember this device for 30 days <small>(only your own PC / phone)</small>")}</span></label>`;

// ---------- the page after the password ----------
export function stepHtml(state) {
  const out = `<p class="auth-links"><a href="#" id="tfOut">← ${L("Wapas login par", "Back to sign in")}</a></p>`;
  if (state === "locked") return `<form id="tfF"><h1>🔒 ${L("1 ghante ke liye band", "Locked for an hour")}</h1>
    <p class="mu">${L("Bahut saare galat code daale gaye. 1 ghante baad try karo, ya kisi dusre Admin se bolo.", "Too many wrong codes were entered. Try again in an hour, or ask another Admin.")}</p>${out}</form>`;
  if (state === "setup") return `<form id="tfF"><h1>${L("2-step login lagao", "Set up 2-step login")}</h1>
    <p class="mu">${L("Admin ne ye zaroori kiya hai. Sirf ek baar, 1 minute ka kaam.", "Your Admin has made this compulsory. Once only, it takes a minute.")}</p><div id="tfSet"></div>${out}</form>`;
  return `<form id="tfF"><h1>${L("Phone ka code", "Code from your phone")}</h1>
    <p class="mu">${L("Authenticator app kholo → <b>Genesis Nova</b> ke neeche ka 6 number ka code daalo.", "Open your Authenticator app → type the 6 digits under <b>Genesis Nova</b>.")}</p>
    ${codeIn("tfC")}${keepBox("tfK")}<div class="err" id="err" role="alert"></div>
    <button class="btn primary nova-btn"><span>${L("Aage badho", "Continue")}</span></button>
    <p class="secure">📵 ${L("Phone kho gaya? Kisi dusre Admin se bolo: Team page → aapke naam ke aage 🔑 → 2-step hatao.", "Lost your phone? Ask another Admin: Team page → 🔑 next to your name → Remove 2-step.")}</p>${out}</form>`;
}
export function wireStep(state, { session, done, out }) {
  $("#tfOut").onclick = (e) => { e.preventDefault(); out(); };
  const f = $("#tfF"); f.addEventListener("submit", (e) => e.preventDefault());
  if (state === "setup") return setup($("#tfSet"), done);
  if (state !== "code") return;
  const c = $("#tfC"), er = $("#err"), b = $(".nova-btn", f); c.focus();
  let going = false;
  const go = async () => {
    if (going) return; going = b.disabled = true; er.textContent = "";
    try { await stepUp(c.value); const st = await passGate(S.session || session, $("#tfK").checked); done(st); }
    catch (e) { er.textContent = e.message; c.select(); }
    going = b.disabled = false;
  };
  f.addEventListener("submit", go);
  c.addEventListener("input", () => { if (clean(c.value).length === 6) go(); });
}

// ---------- switch it on ----------
async function setup(box, done) {
  box.innerHTML = `<div class="mu">${L("QR ban raha hai…", "Making the QR…")}</div>`;
  let d;
  try {
    const { data: l, error: e0 } = await sb.auth.mfa.listFactors(); if (e0) throw e0;
    for (const x of (l?.all || []).filter((y) => y.status !== "verified")) await sb.auth.mfa.unenroll({ factorId: x.id });      // a set-up that was left half way
    const r = await sb.auth.mfa.enroll({ factorType: "totp", issuer: "Genesis Nova", friendlyName: "Genesis Nova" }); if (r.error) throw r.error;
    d = r.data;
  } catch (e) { box.innerHTML = `<div class="err">${h(e.message)}</div>`; return; }
  let svg = ""; try { const m = await import("./qrcode.js"), q = (m.default || m.qrcode)(0, "M"); q.addData(d.totp.uri); q.make(); svg = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); } catch { /* the key below works too */ }
  if (!box.isConnected) return;
  const mob = matchMedia("(pointer: coarse)").matches;
  box.innerHTML = `<ol class="tf-steps">
    <li><b>${L("Phone mein app daalo", "Install the app on your phone")}</b><span>${L("Google Authenticator ya Microsoft Authenticator — dono free.", "Google Authenticator or Microsoft Authenticator — both are free.")}</span></li>
    <li><b>${L("App mein + dabao → QR scan karo", "In the app tap + → scan this QR")}</b><div class="tf-qr">${svg}</div>
      ${mob ? `<a class="btn sm" href="${h(d.totp.uri)}">📲 ${L("Isi phone ki app mein kholo", "Open in the app on this phone")}</a>` : ""}
      <details><summary>${L("Scan nahi ho raha?", "Can't scan it?")}</summary><span>${L("App mein “Enter a setup key” chuno aur ye key daalo:", "Choose “Enter a setup key” in the app and type this key:")}</span>
        <div class="row tf-key"><code>${h(d.totp.secret.replace(/(.{4})/g, "$1 ").trim())}</code><button type="button" class="btn sm" id="tfCopy">${L("Copy", "Copy")}</button></div></details></li>
    <li><b>${L("App mein dikh raha code yahan daalo", "Type the code the app shows")}</b>${codeIn("tfN")}${keepBox("tfNK")}</li></ol>
    <div class="err" id="tfErr" role="alert"></div><button type="button" class="btn primary" id="tfGo">🛡 ${L("Chalu karo", "Turn it on")}</button>`;
  $("#tfCopy", box).onclick = async () => toast((await copyText(d.totp.secret)) ? L("Copy ho gaya", "Copied") : L("Copy nahi hua", "Couldn't copy"));
  const c = $("#tfN", box), er = $("#tfErr", box), b = $("#tfGo", box);
  b.onclick = () => busy(b, async () => {
    er.textContent = ""; const code = clean(c.value);
    if (code.length !== 6) { er.textContent = L("6 number ka code daalo", "Enter the 6-digit code"); return c.focus(); }
    const r = await sb.auth.mfa.challengeAndVerify({ factorId: d.id, code }); if (r.error) { er.textContent = wrong(r.error); return c.select(); }
    S.session = (await sb.auth.getSession()).data.session || S.session;
    const { data, error } = await sb.rpc("mfa_on", { p_remember: $("#tfNK", box).checked, p_label: label() });
    if (error) { er.textContent = error.message; return; }
    keep(S.session.user.id, data.trust || null);
    done(data.state);
  });
  c.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); b.click(); } });
}

// ---------- My profile ----------
export async function card(box) {
  if (!box) return;
  const { data: d, error } = await sb.rpc("mfa_state");
  if (!box.isConnected) return;
  if (error || !d) { box.innerHTML = ""; return; }
  const again = () => card(box);
  if (!d.on) {
    box.innerHTML = `<div class="card set-row tf-off"><div class="sr-main"><div class="sr-t">${L("Abhi band hai", "Off right now")} <span class="badge warn">${L("Sirf password", "Password only")}</span></div>
      <div class="sr-d">${L("Chalu karoge to kisi ko aapka password pata chal bhi jaye, wo login nahi kar payega — aapke phone ka code chahiye hoga.", "With this on, someone who learns your password still can't get in — they would need the code from your phone.")}</div></div>
      <div class="sr-act"><button type="button" class="btn sm primary" id="tfOn">🛡 ${L("Chalu karo", "Turn on")}</button></div></div><div id="tfBox"></div>`;
    $("#tfOn", box).onclick = () => { $(".tf-off", box).hidden = true; setup($("#tfBox", box), () => { toast(L("🛡 2-step login chalu ho gaya", "🛡 2-step login is on")); again(); }); };
    return;
  }
  box.innerHTML = `<div class="card set-row"><div class="sr-main"><div class="sr-t">${L("Chalu hai", "It is on")} <span class="badge good">🛡 ${L("Password + phone code", "Password + phone code")}</span></div>
      <div class="sr-d">${h(dt(d.since))} ${L("se", "onwards")}.${d.need ? " " + L("Admin ne ise zaroori kiya hai.", "Your Admin has made it compulsory.") : ""}</div></div>
      ${d.need ? "" : `<div class="sr-act"><button type="button" class="btn sm" id="tfX">${L("Band karo", "Turn off")}</button></div>`}</div>
    <div class="tf-x" id="tfXb" hidden>${codeIn("tfXc")}<button type="button" class="btn danger" id="tfXg">${L("Code se band karo", "Turn off with the code")}</button><div class="err" id="tfXe" role="alert"></div></div>
    ${d.devices.length ? `<div class="tf-dev"><div class="mu">${L("Yaad rakhe hue devices (yahan code nahi maanga jata):", "Remembered devices (no code asked there):")}</div>
      ${d.devices.map((x) => `<div class="tf-d"><span>💻 ${h(x.label || "Device")} <small class="mu">· ${L("aakhri baar", "last used")} ${h(ago(x.last_at))}</small></span><button type="button" class="btn sm ghost" data-tff="${x.id}">${L("Bhool jao", "Forget")}</button></div>`).join("")}</div>` : ""}`;
  $$("[data-tff]", box).forEach((b) => b.onclick = () => busy(b, async () => { const { error: e } = await sb.rpc("mfa_forget", { p_id: +b.dataset.tff }); if (e) throw e; toast(L("Us device par ab code lagega", "That device will ask for the code now")); again(); }));
  const x = $("#tfX", box); if (x) x.onclick = () => { $("#tfXb", box).hidden = false; $("#tfXc", box).focus(); };
  const g = $("#tfXg", box); g.onclick = () => busy(g, async () => {
    const er = $("#tfXe", box); er.textContent = "";
    try {
      const id = await stepUp($("#tfXc", box).value), r = await sb.auth.mfa.unenroll({ factorId: id }); if (r.error) throw r.error;
      await sb.auth.refreshSession().catch(() => {});
      keep(S.me.id, null); await sb.rpc("mfa_off"); toast(L("2-step login band ho gaya", "2-step login is off")); again();
    } catch (e) { er.textContent = e.message; }
  });
}

// ---------- Team page (Admins) ----------
let on = {};
export const isOn = (uid) => !!on[uid];
export function teamCard(d, people) {
  on = d?.on || {}; if (!d) return "";
  const n = people.filter((u) => on[u.id]).length;
  return `<div class="card tf-team"><div class="tf-tt"><b>🛡 ${L("2-step login", "2-step login")}</b> <span class="badge ${n === people.length ? "good" : n ? "info" : "warn"}">${n} / ${people.length} ${L("log", "people")}</span>
      <div class="mu">${L("Password ke saath phone ka code. Har koi ise Mera profile se chalu kar sakta hai.", "The password plus a code from the phone. Everyone can switch it on in My profile.")}</div></div>
    <label><span class="mu">${L("Kiske liye zaroori", "Compulsory for")}</span><select class="input" id="tfNeed">${[["none", L("Kisi ke liye nahi", "Nobody")], ["admins", L("Sirf Admins", "Admins")], ["all", L("Sab ke liye", "Everyone")]].map(([k, t]) => `<option value="${k}" ${k === d.need ? "selected" : ""}>${t}</option>`).join("")}</select></label></div>`;
}
export function wireTeam(el, d, again) {
  const s = $("#tfNeed", el); if (!s) return;
  s.onchange = async () => {
    const v = s.value, ask = v === "none" ? L("2-step ab kisi ke liye zaroori nahi rahega. Jinhone chalu kiya hai unka chalu rahega.", "2-step will no longer be compulsory. It stays on for those who switched it on.")
      : L(`${v === "all" ? "Sab log" : "Saare Admins"} agle login par pehle 2-step lagayenge (phone mein Authenticator app chahiye), tabhi CRM khulega. Jo abhi andar hain unka kaam nahi rukega.`, `${v === "all" ? "Everyone" : "Every Admin"} will have to set up 2-step at their next login (an Authenticator app on the phone is needed) before the CRM opens. People working right now are not interrupted.`);
    if (!(await confirmBox(ask, L("Haan, karo", "Yes, do it")))) { s.value = d.need; return; }
    const { error } = await sb.rpc("mfa_policy", { p_need: v }); if (error) { s.value = d.need; return toast(error.message, true); }
    toast(L("Saved ✔", "Saved ✔")); again();
  };
}
/** in the "change password" window of a person who has 2-step */
export const resetHtml = (uid) => (isOn(uid) ? `<div class="tf-rs"><div><b>📵 ${L("Phone kho gaya?", "Lost the phone?")}</b><div class="mu">${L("2-step hata do; wo password se login karke naya phone jod lenge.", "Remove 2-step; they sign in with the password and add the new phone.")}</div></div><button type="button" class="btn sm danger" id="tfRs">${L("2-step hatao", "Remove 2-step")}</button></div>` : "");
export function wireReset(m, uid, again) {
  const b = $("#tfRs", m); if (!b) return;
  b.onclick = async () => {
    if (!(await confirmBox(L(`${userName(uid)} ka 2-step hatana hai? Pehle phone par baat karke pakka karo ki wahi bol rahe hain.`, `Remove 2-step for ${userName(uid)}? First call them and make sure it is really them asking.`), L("Haan, hatao", "Yes, remove"), { danger: true, icon: "📵" }))) return;
    busy(b, async () => { const { error } = await sb.rpc("mfa_reset", { p_user: uid }); if (error) throw error; closeModal(); toast(L("2-step hata diya, unke saare login band", "2-step removed, all their logins ended")); again(); });
  };
}
