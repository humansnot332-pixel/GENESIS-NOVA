// =====================================================================
//  taskalert.js — ⏰ a card pops up when a task / follow-up call reaches its time (v347).
//  Only my own work. It stays until it is ticked, moved to later or closed; closing counts for every tab of this browser.
//  What fell due earlier today while the CRM was closed shows on opening it. Older ones stay on the Tasks page.
//  A quotation that went out: 2 days later "no reply yet" (migration 217) — mail / done (again in 2 days) / later. It keeps
//  coming back for a week when nobody was there on the day.
//  An OBF (v351): waiting for approval → everybody who may approve it, until somebody decides (closed: back the next working
//  morning; opened without a decision: back in an hour). Approved / sent back → the person who made it.
//  The bell + phone notification come from the server: task_due_tick(), every minute (migration 214); obf_submit / obf_decide.
// =====================================================================
import { sb, S, h, HOOK, OPEN_STATUSES, toast, fail, busy, ago, dt, inr, userName } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = () => "tk_seen:" + S.me?.id, EVERY = 5 * 60e3, MAX = 3;
let list = [], timer = null, iv = null, seq = 0, onVis = null, onSt = null;
const kOf = (x) => `${x.k}${x.id}|${+new Date(x.at)}`;                 // moved to a new time → a new alert
// kept per alert: a time > 0 = closed then; < 0 = hidden until then (an OBF that still waits for a decision)
const seen = () => { try { return JSON.parse(localStorage.getItem(KEY())) || {}; } catch { return {}; } };
const hid = (s, x) => { const t = s[kOf(x)]; return !!t && (t > 0 || Date.now() < -t); };
function markSeen(xs, until = 0) {
  const now = Date.now(), s = Object.fromEntries(Object.entries(seen()).filter(([k, t]) => now - Math.abs(t) < (k[0] === "o" ? 10 : 2) * 864e5));
  xs.forEach((x) => { s[kOf(x)] = until ? -until : now; });
  try { localStorage.setItem(KEY(), JSON.stringify(s)); } catch { /* private window: this visit only */ }
  list = list.filter((x) => !xs.includes(x));
}
const time = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const nextMorning = () => { const d = new Date(); d.setHours(10, 0, 0, 0); do d.setDate(d.getDate() + 1); while (d.getDay() === 0); return +d; };
// ✕: an OBF that still waits comes back the next working morning, everything else is gone
const shut = (xs) => { const w = xs.filter((x) => x.wait); markSeen(xs.filter((x) => !x.wait)); if (w.length) markSeen(w, nextMorning()); };

// ---- OBF
let apr = null;                                                          // may I approve OBFs? { id, ok }
async function approver(uid) {
  if (S.me.role === "admin") return true;
  if (apr?.id === uid) return apr.ok;
  const { data, error } = await sb.rpc("is_obf_approver");
  if (!error) apr = { id: uid, ok: !!data };
  return !!data;
}
/** OBFs that need me: somebody else's to approve + the answer to mine (sent back: for a week, approved: 2 days) */
async function obfDue(uid) {
  const C = "id, obf_no, status, customer, grand_total, subtotal, contribution, owner_id, submitted_at, decided_at, decided_by, decision_note";
  const [w, d] = await Promise.all([
    approver(uid).then((ok) => (ok ? sb.from("obfs").select(C).eq("status", "pending").neq("owner_id", uid).order("submitted_at").limit(20) : { data: [] })),
    sb.from("obfs").select(C).eq("owner_id", uid).in("status", ["approved", "rejected"]).gte("decided_at", new Date(Date.now() - 7 * 864e5).toISOString()).order("decided_at", { ascending: false }).limit(20)]);
  if (w.error || d.error) console.warn(w.error || d.error);
  const mine = (d.data || []).filter((o) => o.decided_by !== uid && (o.status === "rejected" || Date.now() - new Date(o.decided_at) < 2 * 864e5));
  return [...(w.data || []), ...mine].map((o) => ({ k: "o", id: o.id, at: o.status === "pending" ? o.submitted_at : o.decided_at, st: o.status, wait: o.status === "pending", title: `OBF ${o.obf_no || ""} — ${o.customer?.name || ""}`, o }));
}
function obfLine({ o, st, at }) {
  if (st === "rejected") return `↩️ ${L("Wapas aaya", "Sent back")}${o.decision_note ? ` — “${o.decision_note}”` : ""} · ${userName(o.decided_by)}`;
  if (st === "approved") return `✅ ${L("Approve ho gaya — billing shuru karo", "Approved — start billing")} · ${inr(o.grand_total)} · ${userName(o.decided_by)}`;
  const pct = +o.subtotal > 0 && o.contribution != null ? ` (${((o.contribution * 100) / o.subtotal).toFixed(1)}%)` : "";
  return `${inr(o.grand_total)} · Contribution ${inr(o.contribution)}${pct} · ${userName(o.owner_id)} · ${ago(at)}`;
}
function headOf(due) {
  const x = due[0], n = due.length;
  if (n > 1) return due.every((y) => y.wait) ? L(`${n} OBF approve karne hain`, `${n} OBFs need your approval`)
    : due.some((y) => y.k === "o") ? L(`${n} cheezein dekhni hain`, `${n} things need you`) : L(`${n} kaam ka time ho gaya`, `${n} tasks are due`);
  if (x.k === "o") return x.wait ? L("OBF approve karna hai", "An OBF needs your approval") : x.st === "rejected" ? L("Aapka OBF wapas aaya", "Your OBF was sent back") : L("Aapka OBF approve ho gaya", "Your OBF is approved");
  return x.k === "q" ? L("Quotation ka follow-up karo", "Follow up on your quotation") : L("Task ka time ho gaya", "Task due now");
}
// a new window closes the one that is open: work that isn't saved yet must not go with it
const windowFree = () => { if (!$("[data-modal]")) return true; toast(L("Pehle khuli window save ya band karo", "Save or close the open window first"), true); return false; };

/** what is due today up to a few minutes from now; the card itself opens at the exact minute */
export async function checkDue() {
  if (!S.me) return;
  const n = ++seq, uid = S.me.id, d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const from = d0.toISOString(), to = new Date(Date.now() + EVERY + 60e3).toISOString();
  const [t, f, q, os] = await Promise.all([
    sb.from("tasks").select("id, title, due_at, lead_id, leads(company)").eq("assignee_id", uid).eq("done", false).gte("due_at", from).lte("due_at", to).order("due_at").limit(50),
    sb.from("leads").select("id, company, next_follow_up").eq("owner_id", uid).in("status", OPEN_STATUSES).gte("next_follow_up", from).lte("next_follow_up", to).order("next_follow_up").limit(50),
    sb.from("quote_fu").select("quote_id, due_at, sent_at, quotations!inner(quote_no, status, lead_id, to_party, leads(company))").eq("user_id", uid).eq("quotations.status", "sent")
      .gte("due_at", new Date(+d0 - 7 * 864e5).toISOString()).lte("due_at", to).order("due_at").limit(50),
    obfDue(uid).catch((e) => { console.warn(e); return []; })]);
  if (q.error) console.warn(q.error);
  if (n !== seq || S.me?.id !== uid || t.error || f.error) return;      // a newer check is running / logged out / no network: the next check tries again
  const qs = (q.data || []).map((x) => ({ k: "q", id: x.quote_id, at: x.due_at, title: `${x.quotations.quote_no} — ${x.quotations.leads?.company || x.quotations.to_party?.name || ""}`, sent: x.sent_at, lead: x.quotations.lead_id }));
  const twin = new Set(qs.map((x) => `${x.lead}|${+new Date(x.at)}`));      // the same reminder on the customer: once is enough
  list = [...os, ...[...qs, ...(t.data || []).map((x) => ({ k: "t", id: x.id, at: x.due_at, title: x.title, co: x.leads?.company, lead: x.lead_id })),
    ...(f.data || []).filter((x) => !twin.has(`${x.id}|${+new Date(x.next_follow_up)}`)).map((x) => ({ k: "f", id: x.id, at: x.next_follow_up, title: "Follow-up call", co: x.company, lead: x.id }))]
    .sort((a, b) => new Date(a.at) - new Date(b.at))];
  draw();
}

function draw() {
  clearTimeout(timer);
  const s = seen(), now = Date.now(), left = list.filter((x) => !hid(s, x));
  const isDue = (x) => x.k === "o" || +new Date(x.at) <= now, due = left.filter(isDue), next = left.find((x) => !isDue(x));
  if (next) timer = setTimeout(draw, Math.max(500, +new Date(next.at) - now + 200));
  let box = $("#tkAlert");
  if (!due.length) return box?.remove();
  const sig = L("hi", "en") + due.map(kOf).join();
  if (box?.dataset.sig === sig) return;                                  // nothing new: buttons under the finger don't move
  if (!box) { box = document.createElement("section"); box.id = "tkAlert"; box.className = "tk-al"; box.setAttribute("role", "alert"); document.body.append(box); }
  box.dataset.sig = sig;
  box.innerHTML = `<div class="tk-al-h"><span aria-hidden="true">${due[0].k === "o" ? "📋" : "⏰"}</span><b>${headOf(due)}</b>
      <button type="button" class="tk-al-x" data-x aria-label="${h(L("Band karo", "Close"))}">✕</button></div>
    ${due.slice(0, MAX).map((x, i) => `<div class="tk-al-r"><div class="tk-al-t">${h(x.title)}</div>
      <div class="mu tk-al-s">${x.k === "o" ? h(obfLine(x)) : x.k === "q" ? h(L("Customer ka abhi tak reply nahi aaya", "No reply from the customer yet")) + (x.sent ? ` · ${L("bheji", "sent")} ${h(ago(x.sent))}` : "") : h(time(x.at))}${x.co && !x.title.includes(x.co) ? " · " + h(x.co) : ""}</div>
      <div class="tk-al-b">${x.k === "t" ? `<button type="button" class="btn sm primary" data-done="${i}">✔ ${L("Ho gaya", "Done")}</button>` : ""}
        ${x.k === "q" ? `<button type="button" class="btn sm primary" data-qm="${i}">✉️ ${L("Follow-up mail", "Follow-up mail")}</button><button type="button" class="btn sm" data-qd="${i}" title="${h(L("Call / WhatsApp kar liya — 2 din baad phir yaad dilayenge", "Called / messaged — you're reminded again in 2 days"))}">✔ ${L("Kar liya", "Done")}</button>` : ""}
        ${x.lead ? `<button type="button" class="btn sm ${x.k === "f" ? "primary" : ""}" data-open="${i}">${L("Customer kholo", "Open customer")}</button>` : ""}
        ${x.k === "o" ? `<button type="button" class="btn sm primary" data-obf="${i}">${x.wait ? L("Dekho aur approve karo", "Review and approve") : x.st === "rejected" ? L("OBF theek karo", "Fix the OBF") : L("OBF kholo", "Open the OBF")}</button>` : ""}
        <select class="input tk-al-l" ${x.k === "o" && !x.wait ? "hidden" : ""} data-later="${i}" aria-label="${h(L("Baad mein yaad dilao", "Remind me later"))}"><option value="">${L("Baad mein", "Later")}</option><option value="10">${L("10 min baad", "In 10 min")}</option><option value="60">${L("1 ghante baad", "In 1 hour")}</option><option value="day">${x.k === "o" ? L("Kal subah", "Tomorrow morning") : L("Kal isi time", "Tomorrow, same time")}</option></select></div></div>`).join("")}
    ${due.length > MAX ? `<button type="button" class="tk-al-m" data-all>${L(`+${due.length - MAX} aur — poori list kholo`, `+${due.length - MAX} more — open the full list`)}</button>` : ""}`;
  const changed = () => { draw(); if (["tasks", "today", "dashboard"].includes(S.route)) HOOK.softRefresh?.(); HOOK.refreshBadges?.(); };
  const gone = () => toast(L("Ye task ab list mein nahi hai", "This task is no longer on the list"), true);
  $("[data-x]", box).onclick = () => { shut(due); draw(); };
  $("[data-all]", box)?.addEventListener("click", () => { const o = due.slice(MAX).every((x) => x.k === "o"); shut(due); draw(); HOOK.go(o ? "#/obf" : "#/tasks"); });
  $$("[data-obf]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const x = due[+b.dataset.obf]; if (!windowFree()) return;
    const m = await import("./obf.js"); await m.openObf(x.id);
    markSeen([x], x.wait ? Date.now() + 3600e3 : 0); draw();
  }));
  $$("[data-done]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const x = due[+b.dataset.done];
    const { data, error } = await sb.from("tasks").update({ done: true, done_at: new Date().toISOString() }).eq("id", x.id).select("id");
    if (error) throw error;
    if (data?.length) toast("Done ✔"); else gone();
    markSeen([x]); changed();
  }));
  $$("[data-qm]", box).forEach((b) => b.onclick = () => busy(b, async () => { const x = due[+b.dataset.qm]; if (!windowFree()) return; await HOOK.quoteFollowMail(x.id); markSeen([x]); draw(); }));
  $$("[data-qd]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const x = due[+b.dataset.qd], { data: at, error } = await sb.rpc("quote_fu_set", { p_quote: x.id, p_done: true });
    if (error) throw error;
    if (at) toast(L(`✔ Ho gaya — jawab na aaya toh ${dt(at)} ko phir yaad dilayenge`, `✔ Done — no answer, and you're reminded again on ${dt(at)}`)); else gone();
    markSeen([x]); changed();
  }));
  $$("[data-open]", box).forEach((b) => b.onclick = () => { const x = due[+b.dataset.open]; markSeen([x]); draw(); HOOK.openLead(x.lead); });
  $$("[data-later]", box).forEach((sl) => sl.onchange = async () => {
    const x = due[+sl.dataset.later], v = sl.value; if (!v) return;
    if (x.k === "o") { markSeen([x], v === "day" ? nextMorning() : Date.now() + v * 60e3); draw(); return toast(L("⏰ OBF phir yaad dilaya jayega", "⏰ You'll be reminded of the OBF again")); }
    const at = v === "day" ? new Date(x.at) : new Date(Date.now() + v * 60e3);
    if (v === "day") { const t = new Date(x.at); at.setTime(Date.now()); at.setHours(t.getHours(), t.getMinutes(), 0, 0); do at.setDate(at.getDate() + 1); while (at.getDay() === 0); }   // Sunday is off → Monday
    sl.disabled = true;
    const q = x.k === "q" ? sb.rpc("quote_fu_set", { p_quote: x.id, p_at: at.toISOString() }).then((r) => ({ error: r.error, data: r.data ? [r.data] : [] })) : x.k === "t" ? sb.from("tasks").update({ due_at: at.toISOString() }) : sb.from("leads").update({ next_follow_up: at.toISOString() });
    const { data, error } = await (x.k === "q" ? q : q.eq("id", x.id).select("id"));
    if (error) { sl.disabled = false; sl.value = ""; return fail(error); }
    markSeen([x]); changed(); checkDue();
    if (!data?.length) return gone();
    const when = (at.toDateString() === new Date().toDateString() ? "" : at.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) + ", ") + time(at);
    toast(L(`⏰ ${when} pe phir yaad dilaya jayega`, `⏰ You'll be reminded again at ${when}`));
  });
}

export function startTaskAlerts() {
  stopTaskAlerts(); checkDue();
  iv = setInterval(() => !document.hidden && checkDue(), EVERY);
  onVis = () => !document.hidden && checkDue(); document.addEventListener("visibilitychange", onVis);
  onSt = (e) => e.key === KEY() && draw(); addEventListener("storage", onSt);     // closed in another tab
}
export function stopTaskAlerts() {
  seq++; clearTimeout(timer); clearInterval(iv); list = []; $("#tkAlert")?.remove();
  if (onVis) document.removeEventListener("visibilitychange", onVis);
  if (onSt) removeEventListener("storage", onSt);
  onVis = onSt = null;
}
