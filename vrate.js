// Vendor rate page (no login): a vendor opens the private link from our WhatsApp / email,
// types a rate per item and sends it → straight into the CRM (rate_ask_open / rate_ask_reply, migration 190).
// The vendor sees only their own request — never another vendor's rates, our cost or our margin.
import { CONFIG } from "./config.js";

const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const API = String(CONFIG.SUPABASE_URL || "").replace(/\/$/, "");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const token = (location.hash.slice(1) || new URLSearchParams(location.search).get("t") || "").replace(/[^0-9a-f]/g, "").slice(0, 64);
const rpc = (fn, body) => fetch(API + "/rest/v1/rpc/" + fn, {
  method: "POST", body: JSON.stringify(body),
  headers: { apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: "Bearer " + CONFIG.SUPABASE_ANON_KEY, "Content-Type": "application/json" },
}).then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.message || "Something went wrong"); return j; });

let D = null;
const dmy = (t) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

async function start() {
  if (token.length !== 64) return fatal("This link is not complete — please open it again from the message we sent.");
  try { D = await rpc("rate_ask_open", { p_token: token }); } catch { return fatal("Couldn't open the request — check your internet and try again."); }
  if (!D) return fatal("This link is not valid any more — please ask our team for a new one.");
  if (D.company) { $("#coName").textContent = D.company; document.title = "Send your rates — " + D.company; }
  draw();
}
function fatal(t) { $("#card").innerHTML = `<h1>Rate request</h1><p class="msg">${esc(t)}</p>`; }

function draw() {
  const r = D.rates || {};
  $("#card").innerHTML = `<h1>Your best rates, please</h1>
    <p class="mu" style="margin:0 0 4px">Hello <b>${esc(D.vendor)}</b> — please type your <b>rate per unit (₹, without GST)</b> for each item. Leave it empty or tick “Not available” if you don't have it.</p>
    <p class="mu small" style="margin:0">${esc(D.title)} · ${D.expired ? "closed" : "open till " + esc(dmy(D.expires_at))}${D.replied_at ? " · you sent rates on " + esc(dmy(D.replied_at)) : ""}</p>
    ${D.note ? `<p class="small" style="margin:8px 0 0">📝 ${esc(D.note)}</p>` : ""}
    <form id="f" novalidate style="margin-top:8px">
      ${(D.items || []).map((it, i) => { const v = r[it.k], na = it.k in r && v === null;
        return `<div class="it ${na ? "off" : ""}" data-k="${esc(it.k)}"><div><b>${esc(it.desc)}</b><span class="q">Qty ${esc(it.qty)}</span></div>
          <input type="number" min="0" step="1" inputmode="decimal" id="r${i}" aria-label="Rate for ${esc(it.desc)}" placeholder="₹ rate" value="${v ? esc(v) : ""}" ${na || D.expired ? "disabled" : ""}>
          <label class="na"><input type="checkbox" ${na ? "checked" : ""} ${D.expired ? "disabled" : ""}> Not available</label></div>`; }).join("")}
      <div class="tot"><span>Total (all items × qty, without GST)</span><span id="tot">—</span></div>
      <label for="note">Note (stock, delivery days, warranty…)</label>
      <textarea id="note" maxlength="1000" placeholder="e.g. Stock in 3 days, 3-year warranty" ${D.expired ? "disabled" : ""}>${esc(D.my_note || "")}</textarea>
      <div class="msg" id="msg" role="alert" hidden></div>
      ${D.expired ? `<p class="msg">This request has closed — please send any rates on WhatsApp.</p>` : `<button type="submit" id="go">${D.replied_at ? "Update my rates" : "Send rates"}</button>`}
    </form>`;
  const total = () => {
    let s = 0; (D.items || []).forEach((it, i) => { const x = +$("#r" + i).value; if (x > 0 && !$("#r" + i).disabled) s += x * (+it.qty || 1); });
    $("#tot").textContent = s ? inr(s) : "—";
  };
  $$(".it").forEach((row) => {
    const box = row.querySelector(".na input"), num = row.querySelector("input[type=number]");
    box.addEventListener("change", () => { num.disabled = box.checked; row.classList.toggle("off", box.checked); if (box.checked) num.value = ""; total(); });
    num.addEventListener("input", total);
  });
  total();
  $("#f").addEventListener("submit", send);
}
function say(t) { const m = $("#msg"); m.textContent = t; m.hidden = !t; }
async function send(e) {
  e.preventDefault();
  const rates = {};
  (D.items || []).forEach((it, i) => {
    const row = $$(".it")[i], na = row.querySelector(".na input").checked, x = +$("#r" + i).value;
    if (na) rates[it.k] = null; else if (x > 0) rates[it.k] = Math.round(x * 100) / 100;
  });
  if (!Object.values(rates).some((x) => x > 0)) return say("Please fill in at least one rate.");
  if (Object.values(rates).some((x) => x >= 1e7)) return say("A rate looks too big — please check it.");
  say("");
  const b = $("#go"); b.disabled = true; b.textContent = "Sending…";
  try {
    const j = await rpc("rate_ask_reply", { p_token: token, p_rates: rates, p_note: $("#note").value.trim() || null });
    D.rates = rates; D.my_note = $("#note").value.trim(); D.replied_at = new Date().toISOString();
    $("#card").hidden = true; $("#done").hidden = false;
    $("#doneText").textContent = `${j?.n || ""} rate${j?.n === 1 ? "" : "s"} reached our team. Thank you — we'll get back to you with the order.`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    say(String(err.message || err));
    b.disabled = false; b.textContent = D.replied_at ? "Update my rates" : "Send rates";
  }
}
$("#again").addEventListener("click", () => { $("#done").hidden = true; $("#card").hidden = false; draw(); });
start();
