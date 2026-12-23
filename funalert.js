// =====================================================================
//  funalert.js · a one-time joke screen for ONE colleague, set by an Admin in settings → fun_alert
//   { id, to: <user id>, from: "name", until: <ISO time> }   — rename / delete the setting = it is off; kept as fun_alert_saved. To run it again: a new id + until
//   "ALERT! ALERT!" + a soft 3 s siren, then it always says it was a joke, and from whom. Esc closes it at any time.
//   Never while the person is typing / has a form open; once per device; a slow colour pulse, never a strobe.
// =====================================================================
import { sb } from "./core.js";
const DONE = "crm_funalert";
// still on? asked again right before showing, so switching it off also reaches a CRM that is already open
const stillOn = (id) => sb.from("settings").select("value").eq("key", "fun_alert").maybeSingle().then(({ data }) => data?.value?.id === id, () => false);
export function funAlert(cfg, me) {
  if (!cfg?.id || !me?.id || cfg.to !== me.id || !(new Date(cfg.until) > new Date())) return;
  const seen = () => { try { return localStorage.getItem(DONE) === String(cfg.id); } catch { return true; } };   // storage blocked → never (it would repeat)
  if (seen()) return;
  let keyAt = Date.now(); const onKey = () => { keyAt = Date.now(); };
  addEventListener("keydown", onKey, true);
  const stop = () => { clearInterval(iv); removeEventListener("keydown", onKey, true); };
  const iv = setInterval(() => {
    if (seen() || !(new Date(cfg.until) > new Date())) return stop();
    if (document.hidden || Date.now() - keyAt < 5000 || navigator.userActivation?.hasBeenActive === false) return;
    if (document.activeElement?.matches("input, textarea, select, [contenteditable]") || document.querySelector("[data-modal], .drawer, .cfm-layer, .gl-launch, .wl, .tour")) return;
    stop();
    stillOn(cfg.id).then((on) => { if (!on || seen()) return; try { localStorage.setItem(DONE, String(cfg.id)); } catch { return; } show(cfg.from || ""); });
  }, 1500);
}
function siren(sec) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
    o.type = "triangle"; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 0.15);
    for (let i = 0; i < sec * 2; i++) o.frequency.setValueAtTime(i % 2 ? 620 : 880, t + i * 0.5);
    g.gain.setValueAtTime(0.16, t + sec - 0.2); g.gain.linearRampToValueAtTime(0.0001, t + sec);
    o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + sec);
    return () => ctx.close().catch(() => {});
  } catch { return () => {}; }
}
function show(from) {
  const w = document.createElement("div"); w.className = "funal"; w.setAttribute("role", "alertdialog"); w.setAttribute("aria-modal", "true"); w.dataset.raw = "";
  w.innerHTML = `<div><div class="fa-ic">🚨</div><h1>ALERT!<br>ALERT!</h1></div>`;
  document.body.append(w);
  const quiet = siren(3);
  const close = () => { clearTimeout(t); removeEventListener("keydown", key, true); quiet(); w.remove(); };
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  addEventListener("keydown", key, true);
  const t = setTimeout(() => {
    w.classList.add("done"); w.innerHTML = `<div><div class="fa-ic">😄</div><h1>Mazaak tha!</h1><p></p><button type="button" class="btn">OK</button></div>`;
    w.querySelector("p").textContent = from ? "– " + from : "";
    const b = w.querySelector("button"); b.onclick = close; b.focus();
  }, 3000);
}
