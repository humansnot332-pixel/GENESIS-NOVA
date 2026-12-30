// The CRM can be switched off from the Developer Panel (migration 233): settings.app_off = { on, msg, at, by }.
// Everyone except the panel's owner (by) then sees one message over the whole screen. The page underneath is left as it was:
// what somebody was typing is there again the moment the CRM is switched on.
import { sb, S, ic } from "./core.js";
import { L } from "./i18n.js";

let wall = null, note = null, timer = 0;
const val = () => S.settings?.app_off;
async function ask() {
  try { const { data, error } = await sb.from("settings").select("value").eq("key", "app_off").maybeSingle(); if (!error && S.me) { S.settings.app_off = data?.value; showOff(); } } catch { /* no internet: as it was */ }
}
export function clearOff() {
  clearInterval(timer); timer = 0; note?.remove(); note = null;
  if (wall) { const w = wall; wall = null; w.close?.(); w.remove(); }
}
let signOut = () => {};
export const onOffSignOut = (f) => { signOut = f; };
export function showOff() {
  const v = val(), mine = v?.by && v.by === S.me?.id;
  if (!v?.on || !S.me) return clearOff();
  timer ||= setInterval(() => { if (!document.hidden) ask(); }, 60e3);
  if (mine) {
    if (wall) { const w = wall; wall = null; w.close?.(); w.remove(); }
    if (note?.isConnected) return;
    note = document.createElement("div"); note.className = "off-note"; note.setAttribute("role", "status");
    note.textContent = L("CRM sab ke liye band hai, sirf aapke liye khula hai. Developer Panel se Enable karo.", "The CRM is disabled for everyone except you. Enable it in the Developer Panel.");
    return document.body.append(note);
  }
  note?.remove(); note = null;
  if (!wall) {
    wall = document.createElement("dialog"); wall.className = "off-wall"; wall.setAttribute("aria-label", L("CRM band hai", "CRM is closed"));
    wall.innerHTML = `<img src="icon-192.png" alt="" width="64" height="64"><p></p><div><button class="btn primary" type="button" data-again>${L("Dobara dekho", "Try again")}</button><button class="btn" type="button" data-out>${ic("logout")} Logout</button></div>`;
    wall.addEventListener("cancel", (e) => e.preventDefault());
    for (const t of ["keydown", "keyup", "keypress"]) wall.addEventListener(t, (e) => e.stopPropagation());   // the CRM's own shortcuts rest too
    wall.addEventListener("close", () => { if (wall) setTimeout(showOff, 0); });                               // a second Esc closes a dialog in Chrome
    wall.querySelector("[data-again]").onclick = async (e) => { const b = e.currentTarget; b.disabled = true; await ask(); setTimeout(() => { b.disabled = false; }, 800); };
    wall.querySelector("[data-out]").onclick = () => signOut();
  }
  const p = wall.querySelector("p"), m = String(v.msg || L("CRM thodi der ke liye band hai.", "The CRM is closed for a short time.")); if (p.textContent !== m) p.textContent = m;
  if (!wall.isConnected) document.body.append(wall);
  if (!wall.open) wall.showModal ? wall.showModal() : wall.setAttribute("open", "");
}
