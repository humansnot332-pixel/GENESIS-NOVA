// =====================================================================
//  taskalert.js — ⏰ a card pops up when a task / follow-up call reaches its time (v347).
//  Only my own work. It stays until it is ticked, moved to later or closed; closing counts for every tab of this browser.
//  What fell due earlier today while the CRM was closed shows on opening it. Older ones stay on the Tasks page.
//  A quotation that went out: 2 days later "no reply yet" (migration 217) — mail / done (again in 2 days) / later. It keeps
//  coming back for a week when nobody was there on the day.
//  The bell + phone notification come from the server: task_due_tick(), every minute (migration 214).
// =====================================================================
import { sb, S, h, HOOK, OPEN_STATUSES, toast, fail, busy, ago, dt } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = () => "tk_seen:" + S.me?.id, EVERY = 5 * 60e3, MAX = 3;
let list = [], timer = null, iv = null, seq = 0, onVis = null, onSt = null;
const kOf = (x) => `${x.k}${x.id}|${+new Date(x.at)}`;                 // moved to a new time → a new alert
const seen = () => { try { return JSON.parse(localStorage.getItem(KEY())) || {}; } catch { return {}; } };
function markSeen(xs) {
  const now = Date.now(), s = Object.fromEntries(Object.entries(seen()).filter(([, t]) => now - t < 2 * 864e5));
  xs.forEach((x) => { s[kOf(x)] = now; });
  try { localStorage.setItem(KEY(), JSON.stringify(s)); } catch { /* private window: this visit only */ }
  list = list.filter((x) => !xs.includes(x));
}
const time = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** what is due today up to a few minutes from now; the card itself opens at the exact minute */
export async function checkDue() {
  if (!S.me) return;
  const n = ++seq, uid = S.me.id, d0 = new Date(); d0.setHours(0, 0, 0, 0);
  const from = d0.toISOString(), to = new Date(Date.now() + EVERY + 60e3).toISOString();
  const [t, f, q] = await Promise.all([
    sb.from("tasks").select("id, title, due_at, lead_id, leads(company)").eq("assignee_id", uid).eq("done", false).gte("due_at", from).lte("due_at", to).order("due_at").limit(50),
    sb.from("leads").select("id, company, next_follow_up").eq("owner_id", uid).in("status", OPEN_STATUSES).gte("next_follow_up", from).lte("next_follow_up", to).order("next_follow_up").limit(50),
    sb.from("quote_fu").select("quote_id, due_at, sent_at, quotations!inner(quote_no, status, lead_id, to_party, leads(company))").eq("user_id", uid).eq("quotations.status", "sent")
      .gte("due_at", new Date(+d0 - 7 * 864e5).toISOString()).lte("due_at", to).order("due_at").limit(50)]);
  if (q.error) console.warn(q.error);
  if (n !== seq || S.me?.id !== uid || t.error || f.error) return;      // a newer check is running / logged out / no network: the next check tries again
  const qs = (q.data || []).map((x) => ({ k: "q", id: x.quote_id, at: x.due_at, title: `${x.quotations.quote_no} — ${x.quotations.leads?.company || x.quotations.to_party?.name || ""}`, sent: x.sent_at, lead: x.quotations.lead_id }));
  const twin = new Set(qs.map((x) => `${x.lead}|${+new Date(x.at)}`));      // the same reminder on the customer: once is enough
  list = [...qs, ...(t.data || []).map((x) => ({ k: "t", id: x.id, at: x.due_at, title: x.title, co: x.leads?.company, lead: x.lead_id })),
    ...(f.data || []).filter((x) => !twin.has(`${x.id}|${+new Date(x.next_follow_up)}`)).map((x) => ({ k: "f", id: x.id, at: x.next_follow_up, title: "Follow-up call", co: x.company, lead: x.id }))]
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  draw();
}

function draw() {
  clearTimeout(timer);
  const s = seen(), now = Date.now(), left = list.filter((x) => !s[kOf(x)]);
  const due = left.filter((x) => +new Date(x.at) <= now), next = left.find((x) => +new Date(x.at) > now);
  if (next) timer = setTimeout(draw, Math.max(500, +new Date(next.at) - now + 200));
  let box = $("#tkAlert");
  if (!due.length) return box?.remove();
  const sig = L("hi", "en") + due.map(kOf).join();
  if (box?.dataset.sig === sig) return;                                  // nothing new: buttons under the finger don't move
  if (!box) { box = document.createElement("section"); box.id = "tkAlert"; box.className = "tk-al"; box.setAttribute("role", "alert"); document.body.append(box); }
  box.dataset.sig = sig;
  box.innerHTML = `<div class="tk-al-h"><span aria-hidden="true">⏰</span><b>${due.length > 1 ? L(`${due.length} kaam ka time ho gaya`, `${due.length} tasks are due`) : due[0].k === "q" ? L("Quotation ka follow-up karo", "Follow up on your quotation") : L("Task ka time ho gaya", "Task due now")}</b>
      <button type="button" class="tk-al-x" data-x aria-label="${h(L("Band karo", "Close"))}">✕</button></div>
    ${due.slice(0, MAX).map((x, i) => `<div class="tk-al-r"><div class="tk-al-t">${h(x.title)}</div>
      <div class="mu tk-al-s">${x.k === "q" ? h(L("Customer ka abhi tak reply nahi aaya", "No reply from the customer yet")) + (x.sent ? ` · ${L("bheji", "sent")} ${h(ago(x.sent))}` : "") : h(time(x.at))}${x.co && !x.title.includes(x.co) ? " · " + h(x.co) : ""}</div>
      <div class="tk-al-b">${x.k === "t" ? `<button type="button" class="btn sm primary" data-done="${i}">✔ ${L("Ho gaya", "Done")}</button>` : ""}
        ${x.k === "q" ? `<button type="button" class="btn sm primary" data-qm="${i}">✉️ ${L("Follow-up mail", "Follow-up mail")}</button><button type="button" class="btn sm" data-qd="${i}" title="${h(L("Call / WhatsApp kar liya — 2 din baad phir yaad dilayenge", "Called / messaged — you're reminded again in 2 days"))}">✔ ${L("Kar liya", "Done")}</button>` : ""}
        ${x.lead ? `<button type="button" class="btn sm ${x.k === "f" ? "primary" : ""}" data-open="${i}">${L("Customer kholo", "Open customer")}</button>` : ""}
        <select class="input tk-al-l" data-later="${i}" aria-label="${h(L("Baad mein yaad dilao", "Remind me later"))}"><option value="">${L("Baad mein", "Later")}</option><option value="10">${L("10 min baad", "In 10 min")}</option><option value="60">${L("1 ghante baad", "In 1 hour")}</option><option value="day">${L("Kal isi time", "Tomorrow, same time")}</option></select></div></div>`).join("")}
    ${due.length > MAX ? `<button type="button" class="tk-al-m" data-all>${L(`+${due.length - MAX} aur — poori list kholo`, `+${due.length - MAX} more — open the full list`)}</button>` : ""}`;
  const changed = () => { draw(); if (["tasks", "today", "dashboard"].includes(S.route)) HOOK.softRefresh?.(); HOOK.refreshBadges?.(); };
  const gone = () => toast(L("Ye task ab list mein nahi hai", "This task is no longer on the list"), true);
  $("[data-x]", box).onclick = () => { markSeen(due); draw(); };
  $("[data-all]", box)?.addEventListener("click", () => { markSeen(due); draw(); HOOK.go("#/tasks"); });
  $$("[data-done]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const x = due[+b.dataset.done];
    const { data, error } = await sb.from("tasks").update({ done: true, done_at: new Date().toISOString() }).eq("id", x.id).select("id");
    if (error) throw error;
    if (data?.length) toast("Done ✔"); else gone();
    markSeen([x]); changed();
  }));
  $$("[data-qm]", box).forEach((b) => b.onclick = () => busy(b, async () => { const x = due[+b.dataset.qm]; await HOOK.quoteFollowMail(x.id); markSeen([x]); draw(); }));
  $$("[data-qd]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const x = due[+b.dataset.qd], { data: at, error } = await sb.rpc("quote_fu_set", { p_quote: x.id, p_done: true });
    if (error) throw error;
    if (at) toast(L(`✔ Ho gaya — jawab na aaya toh ${dt(at)} ko phir yaad dilayenge`, `✔ Done — no answer, and you're reminded again on ${dt(at)}`)); else gone();
    markSeen([x]); changed();
  }));
  $$("[data-open]", box).forEach((b) => b.onclick = () => { const x = due[+b.dataset.open]; markSeen([x]); draw(); HOOK.openLead(x.lead); });
  $$("[data-later]", box).forEach((sl) => sl.onchange = async () => {
    const x = due[+sl.dataset.later], v = sl.value; if (!v) return;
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
