// =====================================================================
//  Festival calendar — which festival is on (2 days before → the festival day; normal again the next day). Used by the CRM's
//  festive look (festui.js). Holi / Ganpati / Diwali move every year: settings "festive".dates
//  { holi, ganpati, diwali: "YYYY-MM-DD" }, set by the Admin in Company settings → CRM festive look.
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
export const FEST_BEFORE = 2, FEST_AFTER = 0;   // 2 days before → the festival day (office is shut that day, so the look comes early)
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
