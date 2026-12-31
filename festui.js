// =====================================================================
//  festui.js · the CRM's OWN festive look (screens only — nothing a customer sees)
//   Every festival in fest.js, on its own: 2 days before → the festival day; normal again the next day.
//   Christmas · New Year · Makar Sankranti · Republic Day · Holi · Independence Day · Ganpati · Diwali
//   (Holi / Ganpati / Diwali dates: Admin → Company settings → Festival dates.)
//   While on: <html data-fest="…"> → festival colours for buttons / links / active menu,
//   a thin festive band under the top bar, a few slow particles in the top bar, art in the sidebar,
//   the Dashboard greeting card, the login screen, festive 🎉 on a Won deal.
//   Switches: Admin → settings "festive_ui" { on, off: [keys] } · anyone: the festival button in the top bar (this device).
// =====================================================================
import { festOn, festMeta } from "./fest.js";
import { h } from "./core.js";
import { L } from "./i18n.js";

const GOLD = "#e9c46a";
const daysTo = (iso) => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) / 864e5);
const left = (f, a, b, c) => { const d = daysTo(f.date); return d > 1 ? L(`${a} mein ${d} din`, `${d} days to ${b}`) : d === 1 ? L(`Kal ${a} hai`, `${b} is tomorrow`) : d === 0 ? L(`Aaj ${a} hai`, `It’s ${b} today`) : c; };

// ---------------------------------------------------------------- art (viewBox 0 0 300 132) — calm line art, no cartoons
const tree = (x, s, o) => `<g transform="translate(${x} ${118 - 96 * s}) scale(${s})" opacity="${o}"><path d="M48 6 L22 46 H36 L14 78 H30 L6 110 H90 L66 78 H82 L60 46 H74 Z" fill="none" stroke="currentColor" stroke-width="${1.6 / s}" stroke-linejoin="round"/><path d="M48 110 v10" stroke="currentColor" stroke-width="${1.6 / s}"/></g>`;
const star = (x, y, r = 6, fill = GOLD, cls = "fh-star") => { let d = ""; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; d += (i ? "L" : "M") + (x + Math.cos(a) * rr).toFixed(1) + " " + (y + Math.sin(a) * rr).toFixed(1); } return `<path d="${d}Z" fill="${fill}" class="${cls}"/>`; };
const burst = (x, y, r) => `<g transform="translate(${x} ${y})" class="fh-burst">${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6; return `<line x1="${(Math.cos(a) * r * .35).toFixed(1)}" y1="${(Math.sin(a) * r * .35).toFixed(1)}" x2="${(Math.cos(a) * r).toFixed(1)}" y2="${(Math.sin(a) * r).toFixed(1)}" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`; }).join("")}<circle r="1.8" fill="${GOLD}"/></g>`;
const kite = (x, y, s, c1, c2, rot) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M0 -24 L18 0 L0 30 L-18 0 Z" fill="${c1}" fill-opacity=".9" stroke="#fff" stroke-opacity=".7" stroke-width="1"/><path d="M0 -24 V30 M-18 0 H18" stroke="#fff" stroke-opacity=".6" stroke-width=".9"/><path d="M0 30 l-5 9 h10 z" fill="${c2}"/><path d="M0 39 C-8 54 10 62 -4 80" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width=".9"/></g>`;
const chakra = (x, y, r) => `<g transform="translate(${x} ${y})" fill="none" stroke="currentColor"><circle r="${r}" stroke-width="2"/><circle r="${r * .18}" stroke-width="1.4"/>${Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12; return `<line x1="${(Math.cos(a) * r * .18).toFixed(1)}" y1="${(Math.sin(a) * r * .18).toFixed(1)}" x2="${(Math.cos(a) * r).toFixed(1)}" y2="${(Math.sin(a) * r).toFixed(1)}" stroke-width=".9"/>`; }).join("")}</g>`;
const diya = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-26 0 C-22 16 22 16 26 0 Z" fill="#b45309" stroke="${GOLD}" stroke-width="1.2"/><path d="M-26 0 H26" stroke="${GOLD}" stroke-width="1.2"/><path d="M0 -4 C-7 -14 -3 -24 0 -32 C3 -24 7 -14 0 -4 Z" fill="#fbbf24" class="fh-flame"/><path d="M0 -7 C-3 -12 -1 -17 0 -21 C1 -17 3 -12 0 -7 Z" fill="#fff7d6"/></g>`;
const marigold = (x, y, r, c) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${Array.from({ length: 8 }, (_, i) => `<circle cx="${(Math.cos(i * .785) * r * .55).toFixed(1)}" cy="${(Math.sin(i * .785) * r * .55).toFixed(1)}" r="${(r * .5).toFixed(1)}" fill="${c}"/>`).join("")}<circle r="${(r * .35).toFixed(1)}" fill="#9a3412" opacity=".55"/></g>`;
const toran = (w, n) => { let s = `<path d="M0 6 C${w / 4} 22 ${(3 * w) / 4} 22 ${w} 6" fill="none" stroke="#d4a640" stroke-width="1"/>`; for (let i = 0; i <= n; i++) { const t = i / n, x = t * w, y = 6 + 16 * 4 * t * (1 - t) * .75; s += `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + 10).toFixed(1)}" stroke="#d4a640" stroke-width=".7"/>` + marigold(x, y + 14, 5, i % 2 ? "#facc15" : "#f97316") + (i < n ? `<path d="M${(x + w / n / 2).toFixed(1)} ${(y + 4).toFixed(1)} l-4 9 l4 3 l4 -3 z" fill="#15803d"/>` : ""); } return s; };

const ART = {
  christmas: () => `<path d="M0 0 C36 24 72 24 104 4" fill="none" stroke="currentColor" stroke-width="1" opacity=".35"/>
    ${[[16, 11], [44, 17], [74, 15]].map(([x, y], i) => `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 14 + i * 4}" stroke="currentColor" stroke-width=".8" opacity=".45"/><circle cx="${x}" cy="${y + 19 + i * 4}" r="${4.2 - (i % 2)}" fill="${i % 2 ? GOLD : "#c2413a"}" opacity=".9"/>`).join("")}
    ${tree(118, .9, .55)}${tree(170, 1.08, .9)}${tree(226, .72, .45)}${star(221.8, 19, 6.5)}`,
  newyear: () => `${burst(150, 46, 30)}${burst(222, 30, 18)}${burst(88, 32, 16)}${star(262, 70, 4, GOLD)}${star(40, 80, 3, GOLD)}
    <text x="292" y="122" text-anchor="end" class="fh-yr">${new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear()}</text>`,
  sankranti: () => `<path d="M0 132 C60 90 120 120 150 70 S230 40 300 10" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width=".8"/>
    ${kite(150, 50, 1, "#f97316", "#facc15", -12)}${kite(232, 30, .72, "#facc15", "#ec4899", 10)}${kite(80, 62, .58, "#ec4899", "#f97316", -22)}`,
  republic: () => `<path d="M0 98 C70 80 120 116 190 96 S280 86 300 92" fill="none" stroke="#ff9933" stroke-width="5" opacity=".85"/>
    <path d="M0 108 C70 90 120 126 190 106 S280 96 300 102" fill="none" stroke="#f8fafc" stroke-width="5" opacity=".9"/>
    <path d="M0 118 C70 100 120 136 190 116 S280 106 300 112" fill="none" stroke="#22a33a" stroke-width="5" opacity=".85"/>${chakra(200, 48, 30)}`,
  holi: () => `<defs><filter id="fhb" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter></defs>
    <g filter="url(#fhb)" opacity=".85"><circle cx="110" cy="70" r="34" fill="#ec4899"/><circle cx="175" cy="48" r="30" fill="#facc15"/><circle cx="220" cy="92" r="32" fill="#22c55e"/><circle cx="150" cy="104" r="26" fill="#6366f1"/><circle cx="262" cy="40" r="22" fill="#f97316"/></g>
    ${[[96, 30, "#facc15"], [250, 112, "#ec4899"], [60, 100, "#22c55e"], [200, 18, "#6366f1"]].map(([x, y, c]) => `<circle cx="${x}" cy="${y}" r="3" fill="${c}"/>`).join("")}`,
  ganpati: () => `<g>${toran(300, 9)}</g>
    <g transform="translate(200 104)" fill="none" stroke="${GOLD}" stroke-width="1.4"><path d="M-22 14 C-28 -4 -8 -22 0 -34 C8 -22 28 -4 22 14 Z" fill="#9a3412" fill-opacity=".35"/><path d="M-11 13 C-12 -2 -4 -18 0 -30 M11 13 C12 -2 4 -18 0 -30 M0 14 V-30"/><path d="M-24 14 H24"/></g>`,
  diwali: () => `<path d="M0 4 C75 40 225 40 300 4" fill="none" stroke="#d4a640" stroke-width=".9" opacity=".7"/>
    ${Array.from({ length: 11 }, (_, i) => { const t = (i + .5) / 11, x = t * 300, y = 4 + 36 * 4 * t * (1 - t) * .75; return `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + 6).toFixed(1)}" stroke="#d4a640" stroke-width=".7"/><ellipse cx="${x.toFixed(1)}" cy="${(y + 11).toFixed(1)}" rx="3.2" ry="4.4" fill="${["#fbbf24", "#f97316", "#fde68a"][i % 3]}" class="fh-bulb fh-b${i % 4}"/>`; }).join("")}
    ${diya(120, 112, .8)}${diya(190, 108, 1)}${diya(256, 114, .7)}`,
};
ART.independence = ART.republic;

// ---------------------------------------------------------------- the band under the top bar (one repeating tile)
const BAND = {
  christmas: [60, 16, `<path d="M0 2 Q30 12 60 2" fill="none" stroke="#c9a54a" stroke-width="1"/><line x1="30" y1="7" x2="30" y2="9" stroke="#c9a54a"/><circle cx="30" cy="11.5" r="3" fill="#b91c1c"/><circle cx="12" cy="5.6" r="1.8" fill="#15803d"/><circle cx="48" cy="5.6" r="1.8" fill="#d4a640"/>`],
  newyear: [44, 14, `<rect x="4" y="3" width="5" height="2" rx="1" fill="#d4a640" transform="rotate(25 6 4)"/><circle cx="18" cy="9" r="1.6" fill="#1e40af"/><rect x="26" y="6" width="5" height="2" rx="1" fill="#94a3b8" transform="rotate(-30 28 7)"/><circle cx="38" cy="4" r="1.4" fill="#d4a640"/>`],
  sankranti: [80, 16, `<path d="M0 3 Q40 9 80 3" fill="none" stroke="#94a3b8" stroke-width=".7"/><path d="M40 4 l5 5 -5 6 -5 -6z" fill="#f97316"/><path d="M14 4 l3 3 -3 4 -3 -4z" fill="#facc15"/><path d="M66 4 l3 3 -3 4 -3 -4z" fill="#ec4899"/>`],
  republic: [30, 6, `<rect width="30" height="2" fill="#ff9933"/><rect y="2" width="30" height="2" fill="#f1f5f9"/><rect y="4" width="30" height="2" fill="#138808"/>`],
  holi: [56, 14, `<circle cx="6" cy="6" r="3" fill="#ec4899" opacity=".8"/><circle cx="18" cy="9" r="2.2" fill="#facc15"/><circle cx="29" cy="5" r="2.8" fill="#22c55e" opacity=".8"/><circle cx="41" cy="9" r="2" fill="#6366f1"/><circle cx="51" cy="5" r="2.4" fill="#f97316" opacity=".85"/>`],
  ganpati: [36, 18, `<path d="M0 2 Q18 8 36 2" fill="none" stroke="#c9a54a" stroke-width=".8"/><circle cx="18" cy="9.5" r="3.6" fill="#f97316"/><circle cx="18" cy="9.5" r="1.3" fill="#9a3412" opacity=".6"/><path d="M5 4 l-2 6 2 2 2 -2z" fill="#15803d"/><path d="M31 4 l-2 6 2 2 2 -2z" fill="#15803d"/>`],
  diwali: [40, 16, `<path d="M0 2 Q20 8 40 2" fill="none" stroke="#a16207" stroke-width=".8"/><line x1="20" y1="5" x2="20" y2="7" stroke="#a16207"/><ellipse cx="20" cy="10.5" rx="2.6" ry="3.6" fill="#f59e0b"/><ellipse cx="20" cy="10.5" rx="5" ry="5.5" fill="#fbbf24" opacity=".25"/>`],
};
BAND.independence = BAND.republic;
const bandUrl = (k) => { const b = BAND[k]; if (!b) return "none"; const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${b[0]}" height="${b[1]}" viewBox="0 0 ${b[0]} ${b[1]}">${b[2]}</svg>`; return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`; };

// ---------------------------------------------------------------- every festival: words, particles, emoji
//   p = particles: mode down | up | twinkle | drift · colours for dark / light backgrounds
const andThen = (f, s) => (daysTo(f.date) >= 0 ? " · " : "") + s;
export const FEST_UI = {
  christmas: { e: "🎄", tag: () => L("Christmas week", "Christmas week"), hi: (n) => `Merry Christmas, ${n}`,
    sub: (f) => { const ny = daysTo(`${+f.date.slice(0, 4) + 1}-01-01`); return left(f, "Christmas", "Christmas", L("Season’s greetings", "Season’s greetings")) + " · " + L(`naye saal mein ${ny} din`, `${ny} days to the New Year`); },
    p: { mode: "down", dark: ["#ffffff"], light: ["#9db4c8", "#c6d4e1"], r: [.6, 2] }, win: "🎄 Merry Christmas!" },
  newyear: { e: "🎆", tag: () => L("Naya saal", "New Year"), hi: (n, f) => `Happy New Year ${f.date.slice(0, 4)}, ${n}`, sub: () => L("Naya saal, naye records — shubh shuruaat!", "A new year, new records — have a great start!"),
    p: { mode: "twinkle", dark: ["#f5d98b", "#ffffff"], light: ["#c9a54a", "#93a3c0"], r: [.6, 1.6] }, win: "🎆 Happy New Year!" },
  sankranti: { e: "🪁", tag: () => "Makar Sankranti", hi: (n) => `Happy Makar Sankranti, ${n}`, sub: (f) => left(f, "Sankranti", "Sankranti", "") + andThen(f, "Til-gul ghya, god god bola"),
    p: { mode: "drift", dark: ["#facc15", "#f97316", "#ffffff"], light: ["#f59e0b", "#f97316", "#38bdf8"], r: [.8, 1.6] }, win: "🪁 Happy Sankranti!" },
  republic: { e: "🇮🇳", tag: () => "Republic Day", hi: (n) => `Happy Republic Day, ${n}`, sub: (f) => left(f, "Republic Day", "Republic Day", "") + andThen(f, "Jai Hind"),
    p: { mode: "down", dark: ["#ff9933", "#ffffff", "#22c55e"], light: ["#ff9933", "#b8c2cf", "#138808"], r: [.8, 1.8] }, win: "🇮🇳 Jai Hind!" },
  holi: { e: "🎨", tag: () => "Holi", hi: (n) => `Happy Holi, ${n}`, sub: (f) => left(f, "Holi", "Holi", "") + andThen(f, L("Rangon bhari shubhkamnayein", "Wishing you a colourful year")),
    p: { mode: "drift", dark: ["#ec4899", "#facc15", "#22c55e", "#818cf8", "#fb923c"], light: ["#ec4899", "#f59e0b", "#22c55e", "#6366f1", "#f97316"], r: [1, 2.6] }, win: "🎨 Happy Holi!" },
  independence: { e: "🇮🇳", tag: () => "Independence Day", hi: (n) => `Happy Independence Day, ${n}`, sub: (f) => left(f, "15 August", "15 August", "") + andThen(f, "Jai Hind"),
    p: { mode: "down", dark: ["#ff9933", "#ffffff", "#22c55e"], light: ["#ff9933", "#b8c2cf", "#138808"], r: [.8, 1.8] }, win: "🇮🇳 Jai Hind!" },
  ganpati: { e: "🌺", tag: () => "Ganeshotsav", hi: (n) => `Ganpati Bappa Morya, ${n}`, sub: (f) => left(f, "Ganesh Chaturthi", "Ganesh Chaturthi", "") + andThen(f, L("Shubh Ganesh Chaturthi", "Happy Ganesh Chaturthi")),
    p: { mode: "down", dark: ["#f97316", "#facc15"], light: ["#f97316", "#f59e0b"], r: [1, 2.2] }, win: "🌺 Ganpati Bappa Morya!" },
  diwali: { e: "🪔", tag: () => "Deepawali", hi: (n) => `Shubh Deepawali, ${n}`, sub: (f) => left(f, "Diwali", "Diwali", "") + andThen(f, L("Roshni, samriddhi aur safalta", "Light, prosperity and success")),
    p: { mode: "up", dark: ["#fbbf24", "#fde68a", "#f97316"], light: ["#f59e0b", "#d97706", "#f97316"], r: [.7, 1.8] }, win: "🪔 Shubh Deepawali!" },
};

// ---------------------------------------------------------------- on / off
const OFF_KEY = "gn.festui.off", CFG_KEY = "gn.festui.cfg";
export const festUiMine = () => { try { return localStorage.getItem(OFF_KEY) !== "1"; } catch { return true; } };
export const setFestUiMine = (on) => { try { on ? localStorage.removeItem(OFF_KEY) : localStorage.setItem(OFF_KEY, "1"); } catch { /* storage blocked */ } };
const cfgOf = (settings) => ({ on: settings?.festive_ui?.on !== false, off: settings?.festive_ui?.off || [], dates: settings?.festive?.dates || {} });
const savedCfg = () => { try { return JSON.parse(localStorage.getItem(CFG_KEY) || "null"); } catch { return null; } };
/** today's festival by the Admin switch + calendar (whatever my own switch says) → { key, date } or null */
export function festUiToday(settings, day) {
  const c = settings ? cfgOf(settings) : savedCfg() || { on: true, off: [], dates: {} };
  if (!c.on) return null;
  const f = festOn(day, { on: true, off: c.off, dates: c.dates });
  return f && FEST_UI[f.key] ? f : null;
}
/** the festival the CRM is dressed for right now (my own switch too) */
export const festUiNow = (settings, day) => (festUiMine() ? festUiToday(settings, day) : null);

let topFx = null, lastSettings = null, heroAt = -1e9;
// How much the decorations move (settings key "screen_fx", chosen in the Developer Panel). Stars and particles that never stop kept an old PC
// 50-95 % busy with the CRM only standing open. calm (normal): they move for a few seconds, then rest · full: all the time · off: never
export const fxMode = () => document.documentElement.dataset.fx || "calm";
const MOVE = 6500;
/** dress / undress the app (call on start and after a switch changes); returns the festival or null */
export function applyFestUi(settings) {
  if (settings) { lastSettings = settings; try { localStorage.setItem(CFG_KEY, JSON.stringify(cfgOf(settings))); } catch { /* ignore */ } }
  const st = settings || lastSettings, f = festUiNow(st), html = document.documentElement, fx = st?.screen_fx?.mode;
  html.dataset.fx = ["full", "off"].includes(fx) ? fx : "calm";
  if (f) { html.dataset.fest = f.key; html.dataset.festWin = FEST_UI[f.key].win; html.style.setProperty("--fest-band", bandUrl(f.key)); }
  else { delete html.dataset.fest; delete html.dataset.festWin; html.style.removeProperty("--fest-band"); }
  // sidebar art · particles in the top bar · my switch in the top bar
  document.querySelector(".fs-side")?.remove();
  const foot = document.querySelector("#side .side-foot");
  if (f && foot) foot.insertAdjacentHTML("beforebegin", `<div class="fs-side fs-${f.key}" aria-hidden="true"><svg viewBox="0 0 300 132">${ART[f.key]()}</svg></div>`);
  topFx?.stop(); topFx = null;
  const top = document.querySelector(".app .top");
  if (f && top) { let cv = top.querySelector(".fs-topfx"); if (!cv) { cv = document.createElement("canvas"); cv.className = "fs-topfx"; cv.setAttribute("aria-hidden", "true"); top.prepend(cv); } topFx = particles(top, cv, f.key, 16); }
  else top?.querySelector(".fs-topfx")?.remove();
  festButton(st);
  return f;
}
// the festival button in the top bar — on festival days, when the Admin has the look on; one click = my own on / off (this device)
function festButton(settings) {
  const top = document.querySelector(".app .top"); if (!top) return;
  let b = top.querySelector("#festBtn");
  const t = festUiToday(settings);
  if (!t) { b?.remove(); return; }
  if (!b) {
    b = document.createElement("button"); b.type = "button"; b.id = "festBtn"; b.className = "btn ghost icon fs-btn";
    (top.querySelector("#themeBtn") || top.lastElementChild).before(b);
    b.onclick = () => { const on = !festUiMine(); setFestUiMine(on); applyFestUi(); document.dispatchEvent(new CustomEvent("festui", { detail: { on } })); };
  }
  const on = festUiMine(), n = festMeta(t.key, t.date).n;
  b.textContent = FEST_UI[t.key].e; b.classList.toggle("off", !on); b.setAttribute("aria-pressed", String(on));
  b.title = on ? L(`${n} theme on hai — band karne ke liye dabao (sirf aapke liye)`, `${n} look is on — click to turn it off (just for you)`)
    : L(`${n} theme band hai — on karne ke liye dabao`, `${n} look is off — click to turn it on`);
  b.setAttribute("aria-label", b.title);
}

// ---------------------------------------------------------------- Dashboard greeting card
export function festHeroHtml(f, name, acts = "") {
  if (!f) return "";
  const u = FEST_UI[f.key], m = festMeta(f.key, f.date);
  const date = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  return `<section class="fhero fh-${f.key}" aria-label="${h(m.n)}">
    <canvas class="fh-fx" aria-hidden="true"></canvas>
    <svg class="fh-art" viewBox="0 0 300 132" aria-hidden="true">${ART[f.key]()}</svg>
    <div class="fh-txt"><div class="fh-tag">✦ ${h(u.tag())}</div><h2>${h(u.hi(name, f))}</h2><div class="fh-sub">${h(date)} · ${h(u.sub(f))}</div></div>
    ${acts ? `<div class="fh-acts">${acts}</div>` : ""}
  </section>`;
}
export function wireFestHero(root) {
  const box = root.querySelector(".fhero"); if (!box) return;
  const key = [...box.classList].find((c) => c.startsWith("fh-"))?.slice(3);
  // the dashboard is drawn again whenever something changes: the card moves on the first look, not every time
  const again = fxMode() === "calm" && performance.now() - heroAt < 3e5; box.classList.toggle("fh-rest", again); if (!again) heroAt = performance.now();
  particles(box, box.querySelector(".fh-fx"), key, 0, true, again);
}
// ---------------------------------------------------------------- login screen (uses this device's last copy of the switches)
export function festLoginHtml() {
  const f = festUiNow(); if (!f) return "";
  return `<div class="fs-login"><span aria-hidden="true">${FEST_UI[f.key].e}</span> ${h(festMeta(f.key, f.date).g)} <small>· Team Genesis</small></div>`;
}
export function wireFestLogin(root) {
  const f = festUiNow(), art = root.querySelector(".auth-art");
  if (!f || !art) { delete document.documentElement.dataset.fest; return; }
  document.documentElement.dataset.fest = f.key;
  const cv = document.createElement("canvas"); cv.className = "fs-loginfx"; cv.setAttribute("aria-hidden", "true"); art.append(cv);
  particles(art, cv, f.key, 0, true);
}

// ---------------------------------------------------------------- particles (few, slow; still with "reduce motion"; pause when the tab is hidden)
function particles(box, cv, key, count, onDark = false, still = false) {
  const conf = FEST_UI[key]?.p; if (!cv || !conf) return null;
  const c = cv.getContext("2d"), calm = still || fxMode() === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dark = () => onDark || document.documentElement.dataset.theme === "dark" || (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  let W = 0, H = 0, stop = false, go = 1;                                // go: 1 = moving, towards 0 = coming to rest
  const size = () => { const r = box.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = Math.max(1, W * d); cv.height = Math.max(1, H * d); c.setTransform(d, 0, 0, d, 0, 0); };
  size();
  const n = count || Math.round(Math.min(48, W / (conf.mode === "drift" ? 34 : 26)));
  const mk = (y) => ({ x: Math.random() * W, y: y ?? Math.random() * H, r: conf.r[0] + Math.random() * (conf.r[1] - conf.r[0]), v: .12 + Math.random() * .3, s: Math.random() * 6.3, t: Math.random() * 6.3, k: Math.floor(Math.random() * 9) });
  const P = Array.from({ length: n }, () => mk());
  const draw = () => {
    c.clearRect(0, 0, W, H);
    const cols = dark() ? conf.dark : conf.light;
    for (const p of P) {
      if (!calm) {
        if (conf.mode === "down") { p.y += p.v * go; p.s += .012 * go; p.x += Math.sin(p.s) * .25 * go; if (p.y > H + 4) Object.assign(p, mk(-4)); }
        else if (conf.mode === "up") { p.y -= p.v * .8 * go; p.s += .02 * go; p.x += Math.sin(p.s) * .2 * go; p.t += .02 * go; if (p.y < -4) Object.assign(p, mk(H + 4)); }
        else if (conf.mode === "drift") { p.x += p.v * .7 * go; p.s += .01 * go; p.y += Math.sin(p.s) * .15 * go; if (p.x > W + 4) Object.assign(p, mk(), { x: -4 }); }
        else p.t += .03 * go;
      }
      c.globalAlpha = conf.mode === "twinkle" ? .2 + .6 * Math.abs(Math.sin(p.t)) : conf.mode === "up" ? .35 + .45 * Math.abs(Math.sin(p.t)) : .3 + p.r / 6;
      c.fillStyle = cols[p.k % cols.length];
      c.beginPath(); c.arc(p.x, p.y, p.r, 0, 6.3); c.fill();
    }
  };
  if (calm) { draw(); return { stop: () => {} }; }
  let last = 0, left = fxMode() === "full" ? Infinity : MOVE, rest = false;
  const loop = (t) => { if (stop || !cv.isConnected) return; if (!document.hidden && t - last > 33) { left -= last ? Math.min(100, t - last) : 0; last = t; go = Math.max(0, Math.min(1, left / 1500)); draw(); } if (left <= 0) { rest = true; return; } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  const rs = () => { if (cv.isConnected) { size(); if (rest) draw(); } }; addEventListener("resize", rs, { passive: true });
  return { stop: () => { stop = true; removeEventListener("resize", rs); } };
}
