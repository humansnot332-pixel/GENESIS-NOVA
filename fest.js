// =====================================================================
//  Festival themes — subtle corner decorations on the email banner and a thin
//  festive strip on top of the quotation, from 5 days before a festival to 2 days after.
//  Admin: settings key "festive" = { on, off: [keys], dates: { holi, ganpati, diwali: "YYYY-MM-DD" } }
//  (the server has the same rule in public.fest_key — migration 167).
//  No imports: the public quotation page (quote.js) uses this file too.
// =====================================================================
export const FESTS = [
  { k: "christmas", n: "Christmas", md: "12-25", c: "#8c1c24", g: "Season’s Greetings", s: "Warm wishes for Christmas & the New Year", spark: "#d4a640" },
  { k: "newyear", n: "New Year", md: "01-01", c: "#1e2a4a", g: "Happy New Year", s: "Thank you for your trust", spark: "#d4a640" },
  { k: "sankranti", n: "Makar Sankranti", md: "01-14", c: "#0b5f8a", g: "Happy Makar Sankranti", s: "Til-gul ghya, god god bola" },
  { k: "republic", n: "Republic Day", md: "01-26", c: "#1f3c88", g: "Happy Republic Day", s: "Proud to serve India’s businesses · Jai Hind" },
  { k: "holi", n: "Holi", c: "#a3195b", g: "Happy Holi", s: "Wishing you a colourful year ahead" },
  { k: "independence", n: "Independence Day", md: "08-15", c: "#1f3c88", g: "Happy Independence Day", s: "Jai Hind" },
  { k: "ganpati", n: "Ganesh Chaturthi", c: "#9a3412", g: "Ganpati Bappa Morya", s: "Shubh Ganesh Chaturthi", spark: "#d4a640" },
  { k: "diwali", n: "Diwali", c: "#7a2e0b", g: "Shubh Deepawali", s: "Wishing you light, prosperity & success", spark: "#d4a640" },
];
export const LUNAR = ["holi", "ganpati", "diwali"];            // the date changes every year → Admin sets it
export const FEST_BEFORE = 5, FEST_AFTER = 2;
const byKey = Object.fromEntries(FESTS.map((f) => [f.k, f]));
const DAY = 864e5;
const dayNum = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;
export const todayIso = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));

/** every date a festival falls on around `day` (fixed ones: last / this / next year) */
function festDates(f, day, cfg) {
  if (f.md) { const y = +day.slice(0, 4); return [y - 1, y, y + 1].map((x) => `${x}-${f.md}`); }
  const d = cfg?.dates?.[f.k]; return isIso(d) ? [d] : [];
}
/** the festival whose window holds `day` (closest one wins; on a tie the coming one) → { key, date } or null */
export function festOn(day = todayIso(), cfg = {}) {
  if (!isIso(day) || cfg?.on === false) return null;
  const off = new Set(cfg?.off || []), n = dayNum(day);
  let best = null, bestScore = Infinity;
  for (const f of FESTS) {
    if (off.has(f.k)) continue;
    for (const d of festDates(f, day, cfg)) {
      const diff = dayNum(d) - n;
      if (diff > FEST_BEFORE || diff < -FEST_AFTER) continue;
      const score = Math.abs(diff) * 2 + (diff < 0 ? 1 : 0);
      if (score < bestScore) { bestScore = score; best = { key: f.k, date: d }; }
    }
  }
  return best;
}
export const festKey = (day, cfg) => festOn(day, cfg)?.key || null;
/** name / greeting / colour for a festival (New Year gets its year) */
export function festMeta(key, date = null) {
  const f = byKey[key]; if (!f) return null;
  return key === "newyear" && isIso(date) ? { ...f, g: `${f.g} ${date.slice(0, 4)}` } : f;
}
/** the next date of each festival from `day` (for the Admin screen) */
export function festNext(key, day = todayIso(), cfg = {}) {
  const f = byKey[key]; if (!f) return null; const n = dayNum(day);
  return festDates(f, day, cfg).find((d) => dayNum(d) - n >= -FEST_AFTER) || null;
}

// ---------------------------------------------------------------------
//  Drawing (SVG). Every kit draws at a top-left corner (x →, y ↓); a bottom kit draws upwards (y < 0).
// ---------------------------------------------------------------------
let uid = 0;
function rng(seed) { let s = seed % 2147483646 + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const rad = (d) => d * Math.PI / 180;
const defs = (u) => `<defs>
<radialGradient id="${u}gold" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fff6d6"/><stop offset=".35" stop-color="#e9c46a"/><stop offset=".8" stop-color="#a87a22"/><stop offset="1" stop-color="#6e4a12"/></radialGradient>
<radialGradient id="${u}red" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#ffb3b3"/><stop offset=".35" stop-color="#d9363e"/><stop offset=".85" stop-color="#8a1218"/><stop offset="1" stop-color="#4a070b"/></radialGradient>
<radialGradient id="${u}glow"><stop offset="0" stop-color="#ffd36b" stop-opacity=".9"/><stop offset=".45" stop-color="#ffc04d" stop-opacity=".35"/><stop offset="1" stop-color="#ffb030" stop-opacity="0"/></radialGradient>
<radialGradient id="${u}flame" cx=".5" cy=".75" r=".7"><stop offset="0" stop-color="#fffbe8"/><stop offset=".35" stop-color="#ffe27a"/><stop offset=".75" stop-color="#ff9d1c"/><stop offset="1" stop-color="#e0560b"/></radialGradient>
<linearGradient id="${u}clay" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d08a45"/><stop offset=".5" stop-color="#9a4a1a"/><stop offset="1" stop-color="#4a1d08"/></linearGradient>
<radialGradient id="${u}mo" cx=".4" cy=".35"><stop offset="0" stop-color="#ffc24d"/><stop offset=".6" stop-color="#ff8a00"/><stop offset="1" stop-color="#c14f00"/></radialGradient>
<radialGradient id="${u}my" cx=".4" cy=".35"><stop offset="0" stop-color="#fff07a"/><stop offset=".6" stop-color="#ffc400"/><stop offset="1" stop-color="#c98500"/></radialGradient>
<linearGradient id="${u}leaf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f8f3a"/><stop offset="1" stop-color="#1f5422"/></linearGradient>
<filter id="${u}blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9"/></filter>
</defs>`;
function pine(r, len, depth = 0) {
  let s = `<path d="M0 0 Q${len * .5} ${len * .04} ${len} 0" stroke="#4a3520" stroke-width="${depth ? 1 : 1.6}" fill="none"/>`;
  const G = ["#173d22", "#1f4d2b", "#2e6b3a", "#3c7d45", "#245a30"];
  for (let i = 2; i < len; i += 2.6) {
    const taper = 1 - .55 * (i / len);
    for (const side of [-1, 1]) {
      const a = rad(side * (38 + r() * 18)), l = (10 + r() * 6) * taper;
      s += `<line x1="${i.toFixed(1)}" y1="0" x2="${(i + Math.cos(a) * l).toFixed(1)}" y2="${(Math.sin(a) * l).toFixed(1)}" stroke="${G[Math.floor(r() * G.length)]}" stroke-width="1.5" stroke-linecap="round"/>`;
    }
  }
  if (!depth) for (const [p, ang] of [[.35, 32], [.55, -30]]) s += `<g transform="translate(${len * p} 0) rotate(${ang})">${pine(r, len * .42, 1)}</g>`;
  return s;
}
const branch = (r, x, y, ang, len) => `<g transform="translate(${x} ${y}) rotate(${ang})">${pine(r, len)}</g>`;
const bauble = (u, x, top, cy, rr, col) => `<line x1="${x}" y1="${top}" x2="${x}" y2="${cy - rr - 2}" stroke="#b08a3c" stroke-width=".8"/>
<rect x="${x - rr * .28}" y="${cy - rr - 3}" width="${rr * .56}" height="3.2" rx=".8" fill="#c9a14a"/><circle cx="${x}" cy="${cy}" r="${rr}" fill="url(#${u}${col})"/>
<ellipse cx="${x - rr * .35}" cy="${cy - rr * .4}" rx="${rr * .22}" ry="${rr * .14}" fill="#fff" opacity=".7"/>`;
function sparkle(u, x, y, s, col) {
  const p = `M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z`;
  return `<circle cx="${x}" cy="${y}" r="${s * .9}" fill="url(#${u}glow)" opacity=".55"/><path d="${p}" fill="${col}"/>`;
}
const diya = (u, x, y, sc) => `<g transform="translate(${x} ${y}) scale(${sc})"><circle cx="60" cy="40" r="38" fill="url(#${u}glow)"/>
<path d="M60 12 C67 25 72 36 60 54 C48 36 53 25 60 12Z" fill="url(#${u}flame)"/><path d="M60 30 C63 37 63 44 60 52 C57 44 57 37 60 30Z" fill="#fff" opacity=".7"/>
<path d="M14 56 Q60 52 106 56 Q100 84 60 88 Q20 84 14 56Z" fill="url(#${u}clay)"/><path d="M14 56 Q60 63 106 56" stroke="#efb070" stroke-width="2" fill="none" opacity=".8"/></g>`;
function quadPts(p0, c, p1, n) { const a = []; for (let i = 0; i <= n; i++) { const t = i / n, m = 1 - t; a.push([m * m * p0[0] + 2 * m * t * c[0] + t * t * p1[0], m * m * p0[1] + 2 * m * t * c[1] + t * t * p1[1]]); } return a; }
function lights(u, p0, c, p1, n) {
  let s = `<path d="M${p0}Q${c} ${p1}" stroke="#5b4a32" stroke-width=".9" fill="none"/>`;
  quadPts(p0, c, p1, n).slice(1, -1).forEach(([x, y], i) => {
    s += `<circle cx="${x}" cy="${y + 5}" r="9" fill="url(#${u}glow)"/><path d="M${x - 2.2} ${y + 1}h4.4v2.2h-4.4z" fill="#6b5a3e"/><ellipse cx="${x}" cy="${y + 6.5}" rx="2.8" ry="4" fill="${i % 2 ? "#ffcf4a" : "#ffb02e"}"/><ellipse cx="${x - .8}" cy="${y + 5.2}" rx=".9" ry="1.4" fill="#fff8d8"/>`;
  });
  return s;
}
const marigolds = (u, pts, rr) => pts.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rr}" fill="url(#${u}${i % 2 ? "my" : "mo"})"/>`).join("");
const leaf = (u, x, y, l, a) => `<path transform="translate(${x} ${y}) rotate(${a})" d="M0 0 Q${l * .45} ${-l * .22} ${l} 0 Q${l * .45} ${l * .22} 0 0Z" fill="url(#${u}leaf)"/>`;
const kite = (x, y, s, rot, c1, c2) => `<g transform="translate(${x} ${y}) rotate(${rot})"><path d="M0 ${-s} L${s * .8} 0 L0 ${s} Z" fill="${c1}"/><path d="M0 ${-s} L${-s * .8} 0 L0 ${s} Z" fill="${c2}"/>
<path d="M0 ${-s}V${s}M${-s * .8} 0H${s * .8}" stroke="#3b2f22" stroke-width=".7" opacity=".6"/><path d="M0 ${s} l-4 6 l8 0 z" fill="${c1}"/></g>`;
function chakra(x, y, sz) {
  let sp = ""; for (let i = 0; i < 24; i++) { const a = rad(i * 15); sp += `<line x1="0" y1="0" x2="${(44 * Math.cos(a)).toFixed(1)}" y2="${(44 * Math.sin(a)).toFixed(1)}"/>`; }
  return `<g transform="translate(${x} ${y}) scale(${sz / 100})" stroke="#1f3c88" stroke-width="2" fill="none"><circle r="46" stroke-width="4"/>${sp}<circle r="6" fill="#1f3c88"/></g>`;
}
function sash(flipY) {
  const band = (d, w, col, st) => `<polygon points="0,${d} ${d},0 ${d + w},0 0,${d + w}" fill="${col}"${st ? ` stroke="#dfe2e6" stroke-width=".6"` : ""}/>`;
  return `<g${flipY ? ` transform="scale(1 -1)"` : ""}>${band(48, 11, "#ff9933")}${band(59, 11, "#ffffff", 1)}${band(70, 11, "#138808")}${chakra(19, 19, 28)}</g>`;
}
function confetti(r, n, w, h) {
  const C = ["#d4a640", "#f1d58a", "#b8862b", "#c9ced8", "#1e2a4a"]; let s = "";
  for (let i = 0; i < n; i++) {
    const x = (Math.pow(r(), 1.6) * w).toFixed(1), y = (Math.pow(r(), 1.6) * h).toFixed(1);
    s += `<rect x="${x}" y="${y}" width="2.6" height="6" rx=".6" fill="${C[Math.floor(r() * C.length)]}" transform="rotate(${Math.floor(r() * 180)} ${x} ${y})"/>`;
  }
  return s;
}
function powder(u, r, cols) {
  let s = cols.map((c, i) => `<circle cx="${8 + i * 26 + r() * 10}" cy="${4 + r() * 22}" r="${26 + r() * 14}" fill="${c}" opacity=".42" filter="url(#${u}blur)"/>`).join("");
  for (let i = 0; i < 34; i++) s += `<circle cx="${(Math.pow(r(), 1.4) * 140).toFixed(1)}" cy="${(Math.pow(r(), 1.4) * 70).toFixed(1)}" r="${(.6 + r() * 1.6).toFixed(1)}" fill="${cols[i % cols.length]}" opacity=".8"/>`;
  return s;
}
const KITS = {
  christmas: { top: (u, r) => branch(r, -8, -6, 24, 105) + branch(r, -6, -4, 62, 80) + branch(r, -10, 6, 8, 70) + bauble(u, 60, 14, 46, 9, "red") + bauble(u, 26, 32, 66, 7, "gold") },
  newyear: { top: (u, r) => confetti(r, 22, 120, 70) + `<path d="M8 4 c18 4 10 18 26 20 s10 18 26 18" stroke="#d4a640" stroke-width="1.4" fill="none"/><path d="M4 18 c14 6 4 16 18 22 s4 18 18 22" stroke="#9aa3b8" stroke-width="1.1" fill="none"/>`,
    bottom: (u, r) => confetti(r, 14, 90, -50) },
  sankranti: { top: () => `<path d="M-4 96 Q20 60 46 46" stroke="#9ca3af" stroke-width=".7" fill="none"/>${kite(48, 30, 17, -18, "#f59e0b", "#e11d48")}<path d="M-4 70 Q50 40 96 22" stroke="#9ca3af" stroke-width=".6" fill="none"/>${kite(98, 14, 10, 12, "#0ea5e9", "#facc15")}` },
  republic: { top: () => sash(false), bottom: () => sash(true), outer: true },
  holi: { top: (u, r) => powder(u, r, ["#ec4899", "#facc15", "#22c55e"]), bottom: (u, r) => `<g transform="scale(1 -1)">${powder(u, r, ["#6366f1", "#f97316", "#ec4899"])}</g>` },
  ganpati: { top: (u, r) => { let s = "";
    for (let x = 2; x < 150; x += 16) s += leaf(u, x, 0, 15, 70 + r() * 30);
    s += marigolds(u, quadPts([0, 7], [70, 50], [148, 7], 16), 4.6);
    return s + marigolds(u, Array.from({ length: 9 }, (_, i) => [7, 10 + i * 8.6]), 4.4) + marigolds(u, Array.from({ length: 6 }, (_, i) => [20, 10 + i * 8.6]), 4); } },
  diwali: { top: (u) => lights(u, [0, 2], [72, 46], [150, 2], 9) + lights(u, [0, 2], [20, 60], [46, 2], 4), bottom: (u) => diya(u, 4, -48, .46) + diya(u, 52, -34, .3) },
};
KITS.independence = KITS.republic;
const slot = (u, x, y, mir, sc, fn, seed) => fn ? `<g transform="translate(${x} ${y}) scale(${mir ? -sc : sc} ${sc})">${fn(u, rng(seed * 97 + Math.round(x)))}</g>` : "";

/** the decorations over the 975×244 email banner (Geninfo layout: divider at x 324) */
export function bannerOverlay(key) {
  const t = KITS[key], f = byKey[key]; if (!t) return "";
  const u = "fb" + (++uid), D = 324;
  let s = defs(u);
  if (t.outer) s += slot(u, 0, 0, false, 1, t.top, 1) + slot(u, 975, 244, true, 1, t.bottom, 6);
  else s += slot(u, 0, 0, false, 1, t.top, 1) + slot(u, D, 0, true, .82, t.top, 2) + slot(u, D + 3, 0, false, .82, t.top, 3) + slot(u, 975, 0, true, .88, t.top, 4)
    + slot(u, 0, 244, false, .9, t.bottom, 5) + slot(u, 975, 244, true, .9, t.bottom, 6);
  if (f.spark) s += [[210, 26, 7], [160, 46, 4], [286, 196, 5], [392, 26, 5], [904, 112, 6], [952, 146, 4], [24, 196, 4], [372, 134, 4], [248, 48, 3.5]].map(([x, y, z]) => sparkle(u, x, y, z, f.spark)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 975 244" width="975" height="244">${s}</svg>`;
}
/** one corner of the quotation strip (W×H px; right = mirrored) */
function corner(key, right, W, H) {
  const t = KITS[key], f = byKey[key], u = "fq" + (++uid), sc = .62;
  const fn = right ? (t.outer ? null : t.top) : t.top, fb = right ? t.bottom : (t.outer ? null : t.bottom);
  const x = right ? W : 0;
  let s = defs(u) + slot(u, x, 0, right, sc, fn, right ? 2 : 1) + slot(u, x, H, right, sc, fb, right ? 4 : 3);
  if (f.spark) s += (right ? [[W - 120, 50, 4], [W - 150, 20, 3]] : [[118, 24, 5], [150, 52, 3]]).map(([a, b, z]) => sparkle(u, a, b, z, f.spark)).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block;flex:none">${s}</svg>`;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
/** the festive strip on top of the quotation (HTML, inline styles only — the PDF drawer reads them as they are) */
export function quoteStrip(key, date = null) {
  const f = festMeta(key, date); if (!f || !KITS[key]) return "";
  const H = 74, W = 170;
  // a flex row (not absolute corners): the PDF drawer (html2canvas) dropped an absolutely placed right corner
  return `<div class="festh" style="display:flex;align-items:stretch;height:${H}px;margin:0 0 12px;background:#fff;border-bottom:1px solid ${f.c}33;overflow:hidden">
${corner(key, false, W, H)}<div style="flex:1;min-width:0;text-align:center;padding-top:14px">
<div style="color:${f.c};font:400 22px/1.15 Georgia,'Times New Roman',serif">${esc(f.g)}</div>
<div style="margin-top:5px;color:#6b6e74;font:500 9.5px/1.2 Inter,system-ui,sans-serif;letter-spacing:1.8px;text-transform:uppercase">${esc(f.s)} · Team Genesis</div></div>${corner(key, true, W, H)}</div>`;
}
