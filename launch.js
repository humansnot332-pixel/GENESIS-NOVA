// =====================================================================
//  launch.js · "Introducing …" — a full-screen launch moment for a new feature
//   Shown once (per person, per device) the first time someone can open the feature's page —
//   right after login, or the moment an Admin gives them the page (Team → pages).
//   Never on top of another window, the new-joiner welcome or the screen guide: it waits for them.
//   Add a feature: one entry in LAUNCHES.
// =====================================================================
import { S, h, L } from "./core.js";

const LAUNCHES = [{
  key: "pcbuild", route: "pcbuild", name: "PC Builder",
  tag: ["Requirement batao. Build, vendor rates aur quotation — ek minute mein.", "Tell it the need. Get the build, vendor rates and the quotation — in a minute."],
  points: [["⚡", "Auto build", "Kaam + budget → parts khud chune", "Use + budget → it picks the parts"],
    ["✅", "Compatibility check", "Socket, RAM, power, size — sab check", "Socket, RAM, power, size — all checked"],
    ["📲", "Vendor rates", "Ek click mein sab vendors se rate", "Rates from every vendor in one click"],
    ["📄", "1-click quotation", "Har part alag line, margin ke saath", "Every part its own line, with margin"]],
  cta: ["Abhi try karo", "Try it now"],
}];
const seenKey = (k) => `crm_launch_${k}_${S.me?.id}`;
const seen = (k) => { try { return !!localStorage.getItem(seenKey(k)); } catch { return true; } };
export const markSeen = (k) => { try { localStorage.setItem(seenKey(k), String(Date.now())); } catch { /* fine */ } };
// something else is on screen (a window, the welcome, the screen guide, the festive intro) → wait for it
const busy = () => document.querySelector("[data-modal], .drawer, .cfm-layer, .tour, .wl, .gl-launch");

let tries = 0, timer = 0;
// canSee(route) from main.js decides who gets it (role pages / pages the Admin ticked)
export function maybeLaunch(canSee, force = null) {
  clearTimeout(timer);
  const f = force ? LAUNCHES.find((x) => x.key === force) : LAUNCHES.find((x) => canSee(x.route) && !seen(x.key));
  if (!f || !S.me) return;
  if (!force && location.hash.startsWith("#/" + f.route)) return markSeen(f.key);   // already on it: nothing to announce
  if (!force && (busy() || document.hidden)) { if (tries++ < 40) timer = setTimeout(() => maybeLaunch(canSee), 15000); return; }
  show(f);
}

function show(f) {
  markSeen(f.key);
  const back = document.activeElement;
  const w = document.createElement("div");
  w.className = "gl-launch"; w.setAttribute("role", "dialog"); w.setAttribute("aria-modal", "true"); w.setAttribute("aria-labelledby", "glName");
  const first = String(S.me?.full_name || "").split(" ")[0];
  w.innerHTML = `<div class="gl-bg" aria-hidden="true"><i class="gl-orb a"></i><i class="gl-orb b"></i><i class="gl-orb c"></i><i class="gl-grid"></i></div>
    <button type="button" class="gl-x" data-gl-close aria-label="${h(L("Band karo", "Close"))}">✕</button>
    <div class="gl-in">
      <svg class="gl-chip" viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="glG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7cf3d6"/><stop offset=".5" stop-color="#7aa7ff"/><stop offset="1" stop-color="#c58bff"/></linearGradient></defs>
        <rect class="gl-s" x="30" y="30" width="60" height="60" rx="10"/><rect class="gl-s d1" x="44" y="44" width="32" height="32" rx="5"/>
        <path class="gl-s d2" d="M42 30V16M60 30V16M78 30V16M42 104V90M60 104V90M78 104V90M30 42H16M30 60H16M30 78H16M104 42H90M104 60H90M104 78H90"/></svg>
      <div class="gl-eye">${L(first ? `${h(first)}, aapke liye naya` : "Naya", first ? `New for you, ${h(first)}` : "New")}</div>
      <h1 class="gl-h"><span class="gl-intro">Introducing</span><span class="gl-name" id="glName">${h(f.name)}</span></h1>
      <p class="gl-tag">${h(L(...f.tag))}</p>
      <div class="gl-pts">${f.points.map(([i, t, hi, en], k) => `<div class="gl-pt" style="--d:${k}"><b><span aria-hidden="true">${i}</span> ${h(t)}</b><small>${h(L(hi, en))}</small></div>`).join("")}</div>
      <div class="gl-go"><a class="gl-btn" href="#/${f.route}" data-gl-go>${h(L(...f.cta))} <span aria-hidden="true">→</span></a><button type="button" class="gl-later" data-gl-close>${L("Baad mein", "Later")}</button></div>
    </div>`;
  const end = () => { removeEventListener("keydown", key, true); w.classList.add("out"); setTimeout(() => w.remove(), 450); if (back?.isConnected) back.focus?.({ preventScroll: true }); };
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); end(); } };
  w.addEventListener("click", (e) => { if (e.target.closest("[data-gl-close], [data-gl-go]")) end(); });
  addEventListener("keydown", key, true);
  document.body.append(w);
  requestAnimationFrame(() => w.classList.add("on"));
  setTimeout(() => w.querySelector("[data-gl-go]")?.focus({ preventScroll: true }), 1600);
}
