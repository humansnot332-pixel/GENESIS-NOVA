// =====================================================================
//  pcard.js · team profile card (migration 150), loaded on first use
//   Tap a person's photo / name (anything with data-act="person" data-uid="…") → their card:
//   phone = slides up from the bottom, computer = slides in from the right.
//   ✦ Signature people (can_anim_avatar: IT Head, Director, Admins switched on in Team) get the
//   black + red card with a spinning ring, their message + highlights, and — if they turned it on —
//   a 1-second intro picture that floats in the middle, a soft "snap", then glides into their ring.
// =====================================================================
import { S, h, sb, online, ago, roleLabel, waHref, canSig, toast, friendly, ic, HOOK } from "./core.js";
import { L } from "./i18n.js";
import * as AV from "./avatars.js";
import { ACT } from "./main.js";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const person = (id) => S.teamById?.get(id) || (S.me?.id === id ? S.me : null);
const hue = (id) => { let n = 0; for (const ch of String(id)) n = (n * 31 + ch.charCodeAt(0)) % 360; return n; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const wide = () => matchMedia("(min-width: 820px) and (min-height: 520px)").matches;   // laptop / desktop: a big card in the middle

// ---------------------------------------------------------------- intro pictures (kept in memory per change)
const INTRO = new Map();      // `${id}|${intro_at}` → { img, w, h }
export async function introOf(u) {
  const k = `${u.id}|${u.intro_at}`;
  if (INTRO.has(k)) return INTRO.get(k);
  const { data } = await sb.from("profile_intros").select("img, w, h").eq("user_id", u.id).maybeSingle();
  if (!data?.img) return null;
  const im = new Image(); im.src = data.img;
  await im.decode().catch(() => {});
  const r = { img: data.img, w: data.w || im.naturalWidth || 16, h: data.h || im.naturalHeight || 9 };
  INTRO.set(k, r); return r;
}
export const dropIntroCache = (id) => { for (const k of INTRO.keys()) if (k.startsWith(id + "|")) INTRO.delete(k); };

// ---------------------------------------------------------------- the snap (a short click, made in the browser — no file)
function snapSound() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)(), n = Math.floor(ac.sampleRate * 0.07);
    const buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 7);
    const s = ac.createBufferSource(); s.buffer = buf;
    const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2400; bp.Q.value = 1.1;
    const g = ac.createGain(); g.gain.value = 1.3; s.connect(bp).connect(g).connect(ac.destination); s.start();
    const o = ac.createOscillator(), og = ac.createGain(), t = ac.currentTime;
    o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.12);
    og.gain.setValueAtTime(0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(og).connect(ac.destination); o.start(); o.stop(t + 0.15);
    setTimeout(() => ac.close().catch(() => {}), 600);
  } catch { /* no audio — fine */ }
}

// ---------------------------------------------------------------- card html
const bday = (b) => { const [m, d] = String(b || "").split("-"); return m && d ? `${+d} ${MON[+m - 1]}` : ""; };
const isBday = (b) => { const t = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(5); return b && b === t; };
function tenure(d) {
  if (!d) return "";
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 864e5);
  if (days < 1) return L("aaj se team mein", "joined today");
  if (days < 31) return L(`${days} din se team mein`, `${days} day${days === 1 ? "" : "s"} in the team`);
  const mo = Math.floor(days / 30.44), y = Math.floor(mo / 12), r = mo % 12;
  if (!y) return L(`${mo} mahine se`, `${mo} month${mo === 1 ? "" : "s"}`);
  return L(`${y} saal${r ? ` ${r} mahine` : ""} se`, `${y} year${y === 1 ? "" : "s"}${r ? ` ${r} month${r === 1 ? "" : "s"}` : ""}`);
}
const dmy = (d) => new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const teamName = (id) => S.teamsById?.get(id)?.name || "";
const sw = (id, on, label) => `<label class="pc-sw"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span class="sw"></span><span>${label}</span></label>`;

function cardHtml(u, sig) {
  const me = u.id === S.me?.id, on = online(u), boss = u.reports_to && person(u.reports_to);
  const tm = u.team_id ? S.team.filter((x) => x.team_id === u.team_id && x.active !== false) : [];
  const wa = waHref(u.whatsapp || u.phone), role = u.designation || roleLabel(u);
  const hl = Array.isArray(u.sig_hl) ? u.sig_hl.filter((x) => x && (x.v || x.l)) : [];
  const newbie = u.joined_on && Date.now() - new Date(u.joined_on).getTime() < 30 * 864e5;
  const chips = [
    on ? `<span class="pc-chip ok">● Online</span>` : u.last_seen ? `<span class="pc-chip">${h(L("Last seen ", "Last seen ") + ago(u.last_seen))}</span>` : "",
    u.birthday ? `<span class="pc-chip bd">🎂 ${h(bday(u.birthday))}${isBday(u.birthday) ? " · " + h(L("aaj!", "today!")) : ""}</span>` : "",
    u.location ? `<span class="pc-chip">📍 ${h(u.location)}</span>` : ""].join("");
  const rows = [
    boss ? `<button type="button" class="pc-li" data-go="${h(boss.id)}"><span class="k">👤</span><span class="v">${h(L("Report karte hain", "Reports to"))}<small>${h(boss.full_name)}${boss.designation ? " · " + h(boss.designation) : ""}</small></span>${AV.avatar(boss, 26)}<span class="go">›</span></button>` : "",
    tm.length ? `<div class="pc-li"><span class="k">👥</span><span class="v">${h(teamName(u.team_id))}<small>${tm.length} ${h(L("log", tm.length === 1 ? "person" : "people"))}</small></span><span class="pc-stack">${tm.filter((x) => x.id !== u.id).slice(0, 3).map((x) => AV.avatar(x, 24)).join("")}</span></div>` : "",
    u.joined_on ? `<div class="pc-li"><span class="k">🗓</span><span class="v">${h(L("Joined ", "Joined ") + dmy(u.joined_on))}${newbie ? ` <span class="pc-new">🌱 ${h(L("Naya", "New"))}</span>` : ""}<small>${h(tenure(u.joined_on))}</small></span></div>` : ""].join("");
  return `
  <div class="pc-hero">
  <div class="pc-cover"${sig ? "" : ` style="--avh:${hue(u.id)}"`}><span class="pc-shine"></span>
    <button type="button" class="pc-x" data-x aria-label="${h(L("Band karo", "Close"))}">✕</button>
    ${sig ? `<span class="pc-wm">GENESIS<br>NOVA</span><span class="pc-tag">✦ Signature</span>` : ""}</div>
  <div class="pc-pic ${on && !sig ? "on" : ""}">${AV.avatar(u, 128, "pc-av")}</div>
  <div class="pc-head">
    <div class="pc-nm">${h(u.full_name)}${sig ? `<span class="pc-seal" title="Signature">✓</span>` : ""}${me ? `<span class="pc-you">${h(L("Aap", "You"))}</span>` : ""}</div>
    <div class="pc-ds">${h(role)}${u.team_id && teamName(u.team_id) ? " · " + h(teamName(u.team_id)) : sig ? " · Genesis Infoserve" : ""}</div>
    ${chips ? `<div class="pc-chips">${chips}</div>` : ""}
  </div></div>
  <div class="pc-main">
    ${sig && u.sig_note ? `<div class="pc-note"><span class="q">“</span><div class="hd">${h(L(`${u.full_name.split(" ")[0]} ka message`, `A note from ${u.full_name.split(" ")[0]}`))}</div><p>${h(u.sig_note)}</p></div>` : ""}
    ${u.about ? `<div class="pc-about">${h(u.about)}</div>` : ""}
    ${sig && hl.length ? `<div class="pc-hl">${hl.map((x) => `<div><b>${h(x.v || "")}</b><span>${h(x.l || "")}</span></div>`).join("")}</div>` : ""}
    <div class="pc-acts">
      ${me ? `<button type="button" class="pc-act p" data-edit>✏️<span>${h(L("Profile badlo", "Edit profile"))}</span></button>`
           : `<button type="button" class="pc-act p" data-dm>${ic("chat")}<span>Message</span></button>`}
      ${wa ? `<a class="pc-act" href="${h(wa)}" target="_blank" rel="noopener">${ic("wa")}<span>WhatsApp</span></a>` : ""}
      ${u.email ? `<a class="pc-act" href="mailto:${h(u.email)}" title="${h(u.email)}">${ic("mail")}<span>Mail</span></a>` : ""}</div>
    ${rows ? `<div class="pc-list">${rows}</div>` : ""}
    ${me && sig ? `<div class="pc-own"><div class="t">✦ ${h(L("Sirf aapko dikhta hai", "Only you see this"))}</div>
      ${sw("pcIntro", u.sig_intro !== false, h(L("Intro chalao (card khulne se pehle)", "Play my intro (before my card opens)")))}
      ${sw("pcSound", u.sig_sound !== false, h(L("Snap ki aawaz", "Snap sound")))}
      <div class="pc-own-b">${u.intro_at ? `<button type="button" class="btn sm" data-replay>▶ ${h(L("Intro dekho", "Watch my intro"))}</button>` : ""}
        <label class="btn sm ${u.intro_at ? "" : "pc-cta"}">🎞 ${h(u.intro_at ? L("Intro badlo", "Change intro") : L("Intro photo / GIF lagao", "Add an intro picture / GIF"))}<input type="file" accept="image/*" data-introf hidden></label></div>
      ${u.intro_at ? "" : `<div class="mu">${h(L("Intro photo lagate hi card khulne se pehle animation chalega.", "Once you add an intro picture, the animation plays before your card opens."))}</div>`}</div>` : ""}
  </div>`;
}

// ---------------------------------------------------------------- open / close
let ROOT = null, busyRun = false;
function close() {
  const r = ROOT; if (!r) return; ROOT = null;
  r.classList.remove("on");
  document.removeEventListener("keydown", onKey);
  setTimeout(() => r.remove(), 450);
}
const onKey = (e) => { if (e.key === "Escape") close(); };
const rectOf = (el) => el.getBoundingClientRect();

export async function openPerson(id, from = null, { intro = true } = {}) {
  const u = person(id); if (!u || busyRun) return;
  if (ROOT) { ROOT.remove(); ROOT = null; }
  const sig = canSig(u);
  const root = document.createElement("div");
  root.className = `pc-root ${wide() ? "wide" : "up"}`;
  root.innerHTML = `<div class="pc-dim" data-x></div><div class="pc-sheet ${sig ? "sig" : ""}" role="dialog" aria-modal="true" aria-label="${h(u.full_name)}">${cardHtml(u, sig)}</div>`;
  document.body.appendChild(root); ROOT = root;
  document.addEventListener("keydown", onKey);
  const sheet = root.querySelector(".pc-sheet");
  wire(root, u);
  if (sig && u.intro_at) introOf(u).then((p) => { const c = sheet.querySelector(".pc-cover"); if (p && c) { c.style.backgroundImage = `url("${p.img}")`; c.classList.add("img"); } }).catch(() => {});
  else if (sig) { const c = sheet.querySelector(".pc-cover"), a = AV.avatarImg(u.id); if (c && a) { c.style.backgroundImage = `url("${a}")`; c.classList.add("img", "soft"); } }

  let pic = null;
  if (sig && intro && u.sig_intro !== false && u.intro_at && !calm()) {
    busyRun = true;
    try { pic = await Promise.race([introOf(u), wait(1800).then(() => null)]); } catch { pic = null; }
    if (!pic) busyRun = false;
  }
  if (!pic) { requestAnimationFrame(() => requestAnimationFrame(() => { root.classList.add("on"); sheet.querySelector(".pc-pic")?.classList.add("boost"); })); return; }
  try { await playIntro(root, sheet, u, pic, from); } finally { busyRun = false; }
}

function wire(root, u) {
  root.addEventListener("click", async (e) => {
    if (e.target.closest("[data-x]")) return close();
    const go = e.target.closest("[data-go]"); if (go) return openPerson(go.dataset.go);
    if (e.target.closest("[data-edit]")) { close(); return ACT.profile(); }
    if (e.target.closest("[data-replay]")) return openPerson(u.id, root.querySelector(".pc-pic"), { intro: true });
    const dm = e.target.closest("[data-dm]");
    if (dm) {
      dm.disabled = true;
      const { data, error } = await sb.rpc("chat_open", { p_users: [u.id] });
      dm.disabled = false;
      if (error || !data) return toast(error ? friendly(error) : L("Chat nahi khula", "Couldn't open the chat"), true);
      close(); location.hash = "#/chat/" + data;
    }
  });
  const save = async (k, el) => {
    const v = el.checked, upd = { [k]: v };
    const { error } = await sb.from("profiles").update(upd).eq("id", S.me.id);
    if (error) { el.checked = !v; return toast(friendly(error), true); }
    Object.assign(S.me, upd); const t = S.teamById?.get(S.me.id); if (t) Object.assign(t, upd);
    toast(k === "sig_intro" ? (v ? L("✦ Intro ON — card khulne se pehle chalega", "✦ Intro ON — it plays before your card opens") : L("Intro OFF — card seedha khulega", "Intro OFF — your card opens straight away"))
      : (v ? L("🔊 Snap ki aawaz ON", "🔊 Snap sound ON") : L("🔇 Snap ki aawaz OFF", "🔇 Snap sound OFF")));
  };
  root.querySelector("#pcIntro")?.addEventListener("change", (e) => save("sig_intro", e.target));
  root.querySelector("[data-introf]")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    const lb = e.target.closest("label"); lb.classList.add("busy");
    try {
      const turnOn = S.me.sig_intro === false ? sb.from("profiles").update({ sig_intro: true }).eq("id", S.me.id) : null;   // together with the upload
      await Promise.all([setMyIntro(await introFromFile(f)), turnOn]);
      if (turnOn) { S.me.sig_intro = true; const t = S.teamById?.get(S.me.id); if (t) t.sig_intro = true; }
      toast(L("🎞 Intro lag gaya — dekho", "🎞 Intro saved — watch it"));
      openPerson(S.me.id, root.querySelector(".pc-pic"), { intro: true });
    } catch (er) { toast(/not an image/.test(er?.message) ? L("Ye photo nahi hai", "That isn't a picture") : /too big/.test(er?.message) ? L("Bahut bhaari hai (GIF 2 MB tak) — chhota GIF lo", "Too heavy (GIF up to 2 MB) — use a smaller GIF") : friendly(er), true); }
    finally { lb.classList.remove("busy"); }
  });
  root.querySelector("#pcSound")?.addEventListener("change", (e) => save("sig_sound", e.target));
}

// ---------------------------------------------------------------- the intro
async function playIntro(root, sheet, u, pic, from) {
  const vw = innerWidth, vh = innerHeight, ratio = pic.h / pic.w;
  let W = ratio > 1 ? Math.min(280, vw * 0.68) : Math.min(380, vw - 40), H = W * ratio;
  if (H > vh * 0.62) { H = vh * 0.62; W = H / ratio; }
  const mid = { x: (vw - W) / 2, y: (vh - H) / 2 - 28, w: W, h: H };
  const toward = (r) => `translate(${r.left + r.width / 2 - (mid.x + W / 2)}px, ${r.top + r.height / 2 - (mid.y + H / 2)}px) scale(${r.width / W})`;
  const src = from && document.contains(from) ? rectOf(from) : { left: vw / 2 - 24, top: vh / 2 - 24, width: 48, height: 48 };

  const box = document.createElement("div");
  box.className = "pc-intro";
  box.innerHTML = `<div class="pc-glow"></div><div class="pc-frame"><img alt="" src="${pic.img}"><div class="pc-grain"></div></div>
    <div class="pc-ttl">${h(u.full_name.toUpperCase())}<small>✦ SIGNATURE</small></div><div class="pc-skip">${h(L("tap = skip", "tap = skip"))}</div>`;
  root.appendChild(box);
  const fr = box.querySelector(".pc-frame"), glow = box.querySelector(".pc-glow"), ttl = box.querySelector(".pc-ttl");
  Object.assign(fr.style, { left: mid.x + "px", top: mid.y + "px", width: W + "px", height: H + "px", transform: toward(src), opacity: 0, filter: "blur(14px)" });
  Object.assign(glow.style, { left: mid.x + W / 2 - 170 + "px", top: mid.y + H / 2 - 170 + "px" });
  ttl.style.top = mid.y + H + 18 + "px";
  if (!box.querySelector(".pc-grain").style.background) box.querySelector(".pc-grain").style.background = `url(${grainUrl()})`;
  void fr.offsetWidth;
  box.classList.add("on");
  fr.classList.add("in"); Object.assign(fr.style, { transform: "none", opacity: 1, filter: "none" });
  let skip; const skipped = new Promise((r) => (skip = r));
  box.addEventListener("pointerdown", () => skip(), { once: true });
  await Promise.race([wait(1250), skipped]);
  // snap
  if (u.sig_sound !== false) snapSound();
  box.classList.add("snap"); glow.classList.add("go");
  await wait(160);
  // the card comes in; the picture glides into the ring and melts into it
  const ringEl = sheet.querySelector(".pc-pic");
  sheet.style.transition = "none"; root.classList.add("on"); const ring = rectOf(ringEl);
  root.classList.remove("on"); void sheet.offsetWidth; sheet.style.transition = "";
  root.classList.add("on");
  await wait(40);
  fr.classList.replace("in", "go"); Object.assign(fr.style, { transform: toward(ring), opacity: 0, filter: "blur(3px)" });
  box.classList.add("out");
  await wait(380);
  ringEl.classList.add("boost");
  await wait(420);
  box.remove();
}
let GRAIN = null;
function grainUrl() {
  if (GRAIN) return GRAIN;
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), d = g.createImageData(128, 128);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0); return (GRAIN = c.toDataURL());
}

// ---------------------------------------------------------------- data-act="person"
ACT.person = (t) => {
  const id = t.dataset.uid; if (!id) return;
  t.closest("dialog[open]")?.close();            // e.g. the chat's "who's in it" box: the card opens on top of the page
  openPerson(id, t.querySelector(".av") || t);
};

// ---------------------------------------------------------------- my intro picture (My profile → ✦ Signature)
export const INTRO_MAX = 2900000;      // data URL characters
/** a still picture → WebP (≤ 900 px); a GIF is kept as it is (if it fits) */
export async function introFromFile(f) {
  if (!/^image\//.test(f.type)) throw new Error("not an image");
  const readUrl = () => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
  const size = (url) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok([im.naturalWidth, im.naturalHeight, im]); im.onerror = () => no(new Error("not an image")); im.src = url; });
  if (f.type === "image/gif") {
    const url = await readUrl(); if (url.length > INTRO_MAX) throw new Error("too big");
    const [w, hh] = await size(url); return { img: url, w, h: hh };
  }
  const src = URL.createObjectURL(f);
  try {
    const [w0, h0, im] = await size(src), k = Math.min(1, 900 / Math.max(w0, h0)), w = Math.round(w0 * k), hh = Math.round(h0 * k);
    const c = document.createElement("canvas"); c.width = w; c.height = hh;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, w, hh);
    let url = c.toDataURL("image/webp", 0.86);
    if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/jpeg", 0.86);
    if (url.length > INTRO_MAX) throw new Error("too big");
    return { img: url, w, h: hh };
  } finally { URL.revokeObjectURL(src); }
}
export async function setMyIntro(v) {
  const { error } = v ? await sb.from("profile_intros").upsert({ user_id: S.me.id, img: v.img, w: v.w, h: v.h, updated_at: new Date().toISOString() })
    : await sb.from("profile_intros").delete().eq("user_id", S.me.id);
  if (error) throw error;
  const { data } = await sb.from("profiles").select("intro_at").eq("id", S.me.id).maybeSingle();
  dropIntroCache(S.me.id);
  S.me.intro_at = data?.intro_at || null; const t = S.teamById?.get(S.me.id); if (t) t.intro_at = S.me.intro_at;
  if (v && S.me.intro_at) INTRO.set(`${S.me.id}|${S.me.intro_at}`, { img: v.img, w: v.w || 16, h: v.h || 9 });   // v208: no download of what we just sent
  HOOK.profileSignal({ intro: 1 });
}
