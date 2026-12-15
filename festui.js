// =====================================================================
//  festui.js · the CRM's OWN festive look (screens only — nothing a customer sees)
//   Same calendar as fest.js (5 days before → 2 days after). Today: Christmas + New Year.
//   · <html data-fest="christmas"> → thin gold line on the top bar, a glow on the logo star
//   · Dashboard: the greeting becomes a festive card (soft snow / gold sparkle, calm)
//   · Won 🎉 confetti in the festival's colours (fx.js reads <html data-fest>)
//   Admin switch: settings "festive_ui" { on, off: [keys] } · anyone: Profile → "Festive look" (localStorage)
// =====================================================================
import { festOn, festMeta } from "./fest.js";
import { h } from "./core.js";
import { L } from "./i18n.js";

export const FEST_UI = {
  christmas: { tag: () => L("Christmas week", "Christmas week"), hi: (n) => `Merry Christmas, ${n}` },
  newyear: { tag: () => L("Naya saal", "New Year"), hi: (n, d) => `Happy New Year ${d ? d.slice(0, 4) : ""}, ${n}`.replace("  ", " ") },
};
const OFF_KEY = "gn.festui.off";
export const festUiMine = () => { try { return localStorage.getItem(OFF_KEY) !== "1"; } catch { return true; } };
export const setFestUiMine = (on) => { try { on ? localStorage.removeItem(OFF_KEY) : localStorage.setItem(OFF_KEY, "1"); } catch { /* storage blocked */ } };

/** the festival the CRM is dressed for right now → { key, date } or null */
export function festUiNow(settings = {}, day) {
  const cfg = settings.festive_ui || {};
  if (cfg.on === false || !festUiMine()) return null;
  const f = festOn(day, { on: true, off: cfg.off || [], dates: settings.festive?.dates || {} });
  return f && FEST_UI[f.key] ? f : null;
}
/** dress / undress the app shell (call on load and when settings change) */
export function applyFestUi(settings) {
  const f = festUiNow(settings);
  if (f) document.documentElement.dataset.fest = f.key; else delete document.documentElement.dataset.fest;
  return f;
}
const daysTo = (iso) => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) / 864e5);

/** the Dashboard greeting card (null when no festival) — `acts` = the buttons' HTML */
export function festHeroHtml(f, name, acts = "") {
  if (!f) return "";
  const u = FEST_UI[f.key], m = festMeta(f.key, f.date);
  const ny = f.key === "christmas" ? daysTo(`${+f.date.slice(0, 4) + 1}-01-01`) : null, left = daysTo(f.date);
  const sub = f.key === "christmas"
    ? (left > 0 ? L(`Christmas mein ${left} din · naye saal mein ${ny}`, `${left} days to Christmas · ${ny} to the New Year`) : left === 0 ? L(`Aaj Christmas hai · naye saal mein ${ny} din`, `It’s Christmas today · ${ny} days to the New Year`) : L(`Naye saal mein ${ny} din`, `${ny} days to the New Year`))
    : L("Naya saal, naye records — shubh shuruaat!", "A new year, new records — have a great start!");
  const date = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  return `<section class="fhero fh-${f.key}" aria-label="${h(m.n)}">
    <canvas class="fh-fx" aria-hidden="true"></canvas>
    ${art(f.key)}
    <div class="fh-txt"><div class="fh-tag">✦ ${h(u.tag())}</div><h2>${h(u.hi(name, f.date))}</h2><div class="fh-sub">${h(date)} · ${h(sub)}</div></div>
    ${acts ? `<div class="fh-acts">${acts}</div>` : ""}
  </section>`;
}
// quiet line art on the right — gold strokes, no cartoon
function art(key) {
  if (key === "christmas") {
    const tree = (x, s, o) => `<g transform="translate(${x} ${118 - 96 * s}) scale(${s})" opacity="${o}">
      <path d="M48 6 L22 46 H36 L14 78 H30 L6 110 H90 L66 78 H82 L60 46 H74 Z" fill="none" stroke="currentColor" stroke-width="${1.6 / s}" stroke-linejoin="round"/>
      <path d="M48 110 v10" stroke="currentColor" stroke-width="${1.6 / s}"/></g>`;
    return `<svg class="fh-art" viewBox="0 0 300 132" aria-hidden="true">
      ${tree(118, .9, .55)}${tree(170, 1.08, .9)}${tree(226, .72, .45)}
      <path d="M218 11 l2.4 5.6 6 .5 -4.6 3.9 1.4 5.9 -5.2 -3.2 -5.2 3.2 1.4 -5.9 -4.6 -3.9 6 -.5z" fill="#e9c46a" class="fh-star"/>
      <path d="M0 0 C36 24 72 24 104 4" fill="none" stroke="currentColor" stroke-width="1" opacity=".35"/>
      ${[[16, 11], [44, 17], [74, 15]].map(([x, y], i) => `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + 14 + i * 4}" stroke="currentColor" stroke-width=".8" opacity=".45"/><circle cx="${x}" cy="${y + 19 + i * 4}" r="${4.2 - (i % 2)}" fill="${i % 2 ? "#e9c46a" : "#c2413a"}" opacity=".9"/>`).join("")}
    </svg>`;
  }
  return `<svg class="fh-art" viewBox="0 0 300 132" aria-hidden="true">
    ${[[210, 46, 30], [262, 30, 18], [160, 30, 16]].map(([x, y, r]) => `<g transform="translate(${x} ${y})" class="fh-burst">${Array.from({ length: 12 }, (_, i) => { const a = i * Math.PI / 6;
      return `<line x1="${(Math.cos(a) * r * .35).toFixed(1)}" y1="${(Math.sin(a) * r * .35).toFixed(1)}" x2="${(Math.cos(a) * r).toFixed(1)}" y2="${(Math.sin(a) * r).toFixed(1)}" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`; }).join("")}<circle r="1.8" fill="#e9c46a"/></g>`).join("")}
    <text x="292" y="120" text-anchor="end" class="fh-yr">${new Date().getMonth() === 11 ? new Date().getFullYear() + 1 : new Date().getFullYear()}</text>
  </svg>`;
}
/** soft snow (Christmas) or slow gold sparkle (New Year) inside the card; stops itself when the card goes */
export function wireFestHero(root) {
  const box = root.querySelector(".fhero"); if (!box) return;
  const cv = box.querySelector(".fh-fx"), c = cv.getContext("2d"), snow = box.classList.contains("fh-christmas");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let W = 0, H = 0, P = [];
  const size = () => { const r = box.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; c.setTransform(d, 0, 0, d, 0, 0); };
  size();
  const n = Math.round(Math.min(48, W / (snow ? 26 : 30)));
  P = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, r: snow ? .6 + Math.random() * 1.4 : .6 + Math.random() * 1.3, v: .15 + Math.random() * .35, s: Math.random() * 6.3, t: Math.random() * 6.3 }));
  const draw = () => {
    c.clearRect(0, 0, W, H);
    for (const p of P) {
      if (!calm) { if (snow) { p.y += p.v; p.s += .012; p.x += Math.sin(p.s) * .25; if (p.y > H + 3) { p.y = -3; p.x = Math.random() * W; } } else p.t += .03; }
      c.globalAlpha = snow ? .22 + p.r / 6 : .25 + .55 * Math.abs(Math.sin(p.t));
      c.fillStyle = snow ? "#ffffff" : "#f5d98b";
      c.beginPath(); c.arc(p.x, p.y, p.r, 0, 6.3); c.fill();
    }
  };
  if (calm) return draw();
  let last = 0;
  const loop = (t) => { if (!box.isConnected) return; if (!document.hidden && t - last > 30) { last = t; draw(); } requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
  addEventListener("resize", () => box.isConnected && size(), { passive: true });
}
