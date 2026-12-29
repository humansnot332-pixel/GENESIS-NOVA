// =====================================================================
//  Smart company search (v234) — one search for every company box.
//  The server (search_leads) finds words in any order, ignores "&", dots and "Pvt Ltd",
//  forgives small typos and puts the best match first (then my own leads, open ones, recent ones).
//  search_leads_unseen says how many matches sit outside your view (other team's category /
//  someone else's lock) — no names — so "not found" explains itself.
// =====================================================================
import { sb, h, STATUS } from "./core.js";
import { L } from "./i18n.js";

export const findLeads = (q, limit = 10, hidden = false) =>
  sb.rpc("search_leads", { p_q: String(q || "").trim(), p_limit: limit, p_hidden: hidden });

// "🔒 1 more match in Design software — your team doesn't see that category" (or "" when nothing is hidden)
export async function unseenNote(q) {
  if (String(q || "").trim().length < 3) return "";
  const { data } = await sb.rpc("search_leads_unseen", { p_q: String(q).trim() });
  if (!Array.isArray(data) || !data.length) return "";
  const n = data.reduce((a, x) => a + (+x.n || 0), 0), locked = data.reduce((a, x) => a + (+x.locked || 0), 0);
  const cats = [...new Set(data.filter((x) => +x.n > +x.locked).map((x) => x.category))].filter((c) => c && c !== "—");
  const parts = [];
  if (cats.length) parts.push(L(`${cats.join(", ")} category mein — aapki team ko ye category nahi dikhti`, `in ${cats.join(", ")} — your team doesn't see that category`));
  if (locked) parts.push(L(`${locked} kisi aur ke paas locked`, `${locked} locked by someone else`));
  return `🔒 ${n} ${L(n > 1 ? "aur match" : "aur match", n > 1 ? "more matches" : "more match")} ${parts.join(" · ")}. ${L("Chahiye to manager / admin se bolo.", "Ask a manager / admin if you need it.")}`;
}

/**
 * A dropdown of companies under a text box. opts:
 *   onPick(lead)  — what to do with the chosen lead
 *   limit, hidden — how many rows / include renewal-only (hidden) customers
 *   minLen        — letters before it searches (2)
 *   empty         — text when nothing is found
 * Keys: ↑ ↓ to move, Enter to pick, Esc to close. Returns { close, search }.
 */
export function leadSuggest(inp, opts = {}) {
  const { onPick, limit = 10, hidden = true, minLen = 2 } = opts;
  inp.setAttribute("autocomplete", "off"); inp.removeAttribute("list");
  inp.setAttribute("role", "combobox"); inp.setAttribute("aria-autocomplete", "list"); inp.setAttribute("aria-expanded", "false");
  const box = document.createElement("div"); box.className = "lsg"; box.hidden = true; box.setAttribute("role", "listbox");
  box.id = "lsg" + Math.random().toString(36).slice(2, 8); inp.setAttribute("aria-controls", box.id);
  // on <body> (a modal's transform would break position:fixed); a modal's list goes away with the modal
  if (inp.closest("[data-modal]")) box.dataset.modal = "1";
  document.body.append(box);
  let rows = [], sel = 0, t = 0, seq = 0;
  const place = () => {
    const r = inp.getBoundingClientRect(), below = innerHeight - r.bottom;
    box.style.left = Math.max(6, r.left) + "px"; box.style.width = Math.max(260, r.width) + "px";
    if (below < 240 && r.top > below) { box.style.top = ""; box.style.bottom = (innerHeight - r.top + 4) + "px"; box.style.maxHeight = Math.min(340, r.top - 12) + "px"; }
    else { box.style.bottom = ""; box.style.top = (r.bottom + 4) + "px"; box.style.maxHeight = Math.min(340, below - 12) + "px"; }
  };
  const close = () => { box.hidden = true; inp.setAttribute("aria-expanded", "false"); inp.removeAttribute("aria-activedescendant"); };
  const mark = (v) => {      // bold the typed words inside the name
    const ws = String(inp.value || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);
    let s = h(v); ws.forEach((w) => { s = s.replace(new RegExp(`(${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"), "<mark>$1</mark>"); });
    return s;
  };
  const draw = (note = "") => {
    box.innerHTML = rows.map((l, i) => `<div class="lsg-i${i === sel ? " on" : ""}" role="option" id="${box.id}-${i}" aria-selected="${i === sel}" data-i="${i}">
        <div class="lsg-t">${mark(l.company)}</div>
        <div class="lsg-s">${h([l.contact_name, l.city || l.area, STATUS[l.status]?.l || l.status, l.category].filter(Boolean).join(" · "))}</div></div>`).join("")
      + (!rows.length ? `<div class="lsg-e">${h(opts.empty || L("Koi company nahi mili", "No company found"))}</div>` : "")
      + (note ? `<div class="lsg-n">${h(note)}</div>` : "");
    box.hidden = false; inp.setAttribute("aria-expanded", "true"); place();
    if (rows.length) inp.setAttribute("aria-activedescendant", `${box.id}-${sel}`);
    box.querySelector(".lsg-i.on")?.scrollIntoView({ block: "nearest" });
  };
  const search = async () => {
    const q = inp.value.trim(), my = ++seq;
    if (q.length < minLen || /#\d+$/.test(q)) return close();
    const { data, error } = await findLeads(q, limit, hidden);
    if (my !== seq || error) return;
    rows = data || []; sel = 0; draw();
    if (rows.length < 3) { const note = await unseenNote(q).catch(() => ""); if (my === seq && note) draw(note); }
  };
  const pick = (i) => { const l = rows[i]; if (!l) return; close(); onPick?.(l); };
  inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(search, 200); });
  inp.addEventListener("focus", () => { if (rows.length && inp.value.trim().length >= minLen && !/#\d+$/.test(inp.value)) draw(); });
  inp.addEventListener("blur", () => setTimeout(close, 150));
  inp.addEventListener("keydown", (e) => {
    if (box.hidden) { if (e.key === "ArrowDown" && rows.length) { draw(); e.preventDefault(); } return; }
    if (e.key === "ArrowDown") { sel = Math.min(rows.length - 1, sel + 1); draw(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    else if (e.key === "Enter" && rows.length) { e.preventDefault(); e.stopPropagation(); pick(sel); }
    else if (e.key === "Escape") { e.stopPropagation(); close(); }
  });
  box.addEventListener("mousedown", (e) => { const r = e.target.closest("[data-i]"); if (!r) return; e.preventDefault(); pick(+r.dataset.i); });
  // typed before this list was wired up (slow net, fast fingers) → search what is already there
  if (document.activeElement === inp && inp.value.trim().length >= minLen && inp.value !== inp.defaultValue) t = setTimeout(search, 60);
  addEventListener("resize", () => { if (!box.hidden) place(); });
  document.addEventListener("scroll", () => { if (!box.hidden) place(); }, true);
  return { close, search };
}
