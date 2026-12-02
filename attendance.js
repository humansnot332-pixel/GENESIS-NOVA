// =====================================================================
//  attendance.js · Attendance page (migration 112)
//   Me:   today (live hours vs 8h30), the month as a calendar (click a day), leave, attendance tickets
//   Team: (Admin / Director / IT Head; a team Manager his team) approvals, the team's month grid,
//         holidays and the office rules
//   Leave balance (migration 120): casual leave every month + comp-off (reward) — own card for everyone,
//         everyone's balances + policy + give comp-off for Admins
// =====================================================================
import { sb, S, h, toast, modal, closeModal, confirmBox, busy, isAdmin, userName, num } from "./core.js";
import { L } from "./i18n.js";
import { avatar } from "./avatars.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const A = { m: null, user: null, tab: "me", lv: null };
const IST = "Asia/Kolkata";
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: IST });
const monthOf = (d) => d.slice(0, 7) + "-01";
const addMonth = (m, n) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 10); };
const tm = (t) => t ? new Date(t).toLocaleTimeString("en-IN", { timeZone: IST, hour: "2-digit", minute: "2-digit" }).replace(/\s/g, " ") : "—";
const hm = (min) => min == null ? "—" : `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, "0")}m`;
const dLabel = (d, o = { weekday: "short", day: "numeric", month: "short" }) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", o);
const mLabel = (m) => new Date(m + "T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const toMin = (t) => { const [a, b] = String(t || "0:0").split(":").map(Number); return a * 60 + b; };
const canTeam = () => isAdmin() || (S.me?.role === "manager");

export const ST = {
  present:    ["✅", L("Present", "Present"), "ok"],
  short:      ["⏳", L("Short (8h30 se kam)", "Short (under 8h30)"), "short"],
  half_day:   ["🌓", L("Half day", "Half day"), "half"],
  absent:     ["✖", L("Absent", "Absent"), "abs"],
  leave:      ["🌴", L("Leave", "Leave"), "leave"],
  half_leave: ["🌴", L("Half-day leave", "Half-day leave"), "leave"],
  wfh:        ["🏠", "WFH", "wfh"],
  off:        ["☕", L("Week off", "Week off"), "off"],
  holiday:    ["🎉", L("Holiday", "Holiday"), "hol"],
  off_worked: ["💪", L("Chhutti pe kaam", "Worked on a day off"), "okx"],
  today:      ["🟢", L("Aaj — chal raha hai", "Today — in progress"), "today"],
  not_yet:    ["…", L("Aaj abhi login nahi", "Not in yet today"), "none"],
  upcoming:   ["", "", "none"],
};
const KIND = { casual: L("Casual leave", "Casual leave"), compoff: L("Comp-off (reward)", "Comp-off (reward)"), sick: L("Sick leave", "Sick leave"), earned: L("Earned / Paid leave", "Earned / paid leave"), unpaid: L("Bina salary (LWP)", "Unpaid (LWP)"), wfh: L("Work from home", "Work from home") };
const ISSUE = {
  left_early: L("Jaldi nikla par kaam kiya (bahar / ghar se)", "Left early but worked (outside / from home)"),
  forgot_logout: L("CRM band nahi kiya / late tak kaam kiya", "Worked late — CRM wasn't open till the end"),
  missed_login: L("CRM kholna bhool gaya, office aaya tha", "Was in office, forgot to open the CRM"),
  worked_outside: L("Client visit / field work", "Client visit / field work"),
  other: L("Kuch aur", "Something else"),
};
const pill = (s) => { const x = ST[s] || ["", s, "none"]; return `<span class="at-pill ${x[2]}">${x[0]} ${h(x[1])}</span>`; };
const reqPill = (s) => `<span class="badge ${s === "approved" ? "good" : s === "rejected" ? "bad" : s === "pending" ? "warn" : ""}">${h({ pending: L("Pending", "Pending"), approved: L("Approved", "Approved"), rejected: L("Rejected", "Rejected"), cancelled: L("Cancel", "Cancelled") }[s] || s)}</span>`;

// ---------------------------------------------------------------- leave balance (casual every month + comp-off)
const dn = (x) => String(Math.round((+x || 0) * 10) / 10);
const dayW = (x) => L("din", Math.abs(+x) === 1 ? "day" : "days");
const CARRY = {
  month: L("Mahine ke end tak — bachi hui lapse", "Until month end — unused lapses"),
  year: L("Saal ke end (31 Dec) tak carry", "Carries until 31 Dec"),
  always: L("Hamesha carry — kabhi lapse nahi", "Always carries — never lapses"),
};
const avail = (b, k) => k === "casual" ? (+b.casual || 0) - (+b.pending_casual || 0) : k === "compoff" ? (+b.compoff || 0) - (+b.pending_compoff || 0) : null;
const short = (d) => dLabel(d, { day: "numeric", month: "short" });

function balCard(lv, own) {
  const b = lv.bal || {}, c = lv.cfg || {};
  const exp = b.next_expiry ? L(`${dn(b.next_expiry_days)} din ${short(b.next_expiry)} ko expire hoga`, `${dn(b.next_expiry_days)} ${+b.next_expiry_days === 1 ? "day expires" : "days expire"} on ${short(b.next_expiry)}`)
    : +b.compoff ? L("Expire nahi hoga", "Doesn't expire") : L("Admin reward mein deta hai", "An Admin gives it as a reward");
  const pend = (+b.pending_casual || 0) + (+b.pending_compoff || 0);
  return `<div class="card at-bal"><div class="card-h"><h3>🌴 ${own ? L("Meri chhuttiyan — balance", "My leave balance") : L("Leave balance", "Leave balance")}</h3><span class="sp"></span>
      ${!own && isAdmin() ? `<button class="btn sm" data-give="${A.user}:casual">± ${L("Casual badlo", "Adjust casual")}</button><button class="btn sm primary" data-give="${A.user}:compoff">🎁 ${L("Comp-off do", "Give comp-off")}</button>` : ""}
      <button class="btn sm ghost" id="lbHist" aria-expanded="false">📜 ${L("History", "History")}</button></div>
    <div class="card-b"><div class="lb-tiles">
      <div class="lb-t cas"><span class="lb-ic">🌴</span><div class="lb-v"><b>${dn(b.casual)}</b><small>${dayW(b.casual)}</small></div><span class="lb-l">${L("Casual leave bachi", "Casual leave left")}</span><span class="lb-s">+${dn(c.casual_per_month)} ${L("har mahine", "every month")} · ${h(CARRY[c.carry] || "")}</span></div>
      <div class="lb-t co"><span class="lb-ic">🎁</span><div class="lb-v"><b>${dn(b.compoff)}</b><small>${dayW(b.compoff)}</small></div><span class="lb-l">${L("Comp-off bacha", "Comp-off left")}</span><span class="lb-s">${h(exp)}</span></div>
      <div class="lb-t used"><span class="lb-ic">📅</span><div class="lb-v"><b>${dn(+b.used_casual + +b.used_compoff)}</b><small>${dayW(+b.used_casual + +b.used_compoff)}</small></div><span class="lb-l">${L("Is saal li", "Taken this year")}</span><span class="lb-s">Casual ${dn(b.used_casual)} · Comp-off ${dn(b.used_compoff)}</span></div></div>
      ${pend ? `<p class="lb-pend">⏳ ${h([+b.pending_casual ? `Casual ${dn(b.pending_casual)}` : "", +b.pending_compoff ? `Comp-off ${dn(b.pending_compoff)}` : ""].filter(Boolean).join(" · "))} ${h(L("din pending — approve hote hi balance se katega", "pending — taken from the balance when approved"))}</p>` : ""}
      <div class="lb-hist" id="lbList" hidden>${ledgerList(lv.ledger, !own && isAdmin())}</div></div></div>`;
}
function ledgerList(rows, admin) {
  if (!rows?.length) return `<div class="mu" style="padding:8px 0">${L("Abhi kuch nahi", "Nothing yet")}</div>`;
  const td = todayIso();
  return rows.map((r) => {
    let ic = "🌴", t = "";
    if (r.src === "monthly") t = L("Mahine ki casual leave", "Monthly casual leave") + " · " + mLabel(r.for_month);
    else if (r.src === "lapse") { ic = "⌛"; t = L("Bachi hui casual leave lapse", "Unused casual leave lapsed"); }
    else if (r.src === "adjust") { ic = "✏️"; t = L("Admin ne casual leave badli", "Casual leave adjusted by an Admin"); }
    else if (r.src === "grant") { ic = "🎁"; t = "Comp-off" + (r.work_day ? " · " + L("chhutti pe kaam", "worked on a day off") + " " + short(r.work_day) : "")
      + (r.expires_on ? " · " + (r.expires_on < td && +r.left_ > 0 ? L("expire ho gaya", "expired") + " " + short(r.expires_on) : L("valid", "valid till") + " " + short(r.expires_on)) : "")
      + (r.left_ != null && +r.left_ !== +r.days ? " · " + L(`${dn(r.left_)} bacha`, `${dn(r.left_)} left`) : ""); }
    else if (r.src === "leave") { ic = "🗓"; t = (r.kind === "compoff" ? "Comp-off" : "Casual") + " " + L("leave li", "leave taken") + (r.from_day ? " · " + short(r.from_day) + (r.to_day > r.from_day ? " – " + short(r.to_day) : "") + (r.half ? " (½)" : "") : ""); }
    const back = admin && ["grant", "adjust"].includes(r.src) && !(r.src === "grant" && +r.left_ !== +r.days);
    return `<div class="lb-row"><span class="lb-ri">${ic}</span><div class="lb-rm"><b>${h(t)}</b>${r.note ? `<div class="mu">“${h(r.note)}”${r.created_by ? " — " + h(userName(r.created_by)) : ""}</div>` : r.created_by && r.src !== "leave" ? `<div class="mu">${h(userName(r.created_by))}</div>` : ""}</div>
      <span class="mu lb-rd">${h(short(String(r.created_at).slice(0, 10)))}</span><span class="lb-n ${+r.days > 0 ? "pos" : "neg"}">${+r.days > 0 ? "+" : ""}${dn(r.days)}</span>
      ${back ? `<button class="btn sm ghost icon" data-back="${r.id}" title="${h(L("Wapas lo (galti se diya)", "Take back (given by mistake)"))}" aria-label="Take back">↩</button>` : ""}</div>`; }).join("");
}
function wireBal(box, el) {
  const btn = $("#lbHist", box), list = $("#lbList", box);
  btn?.addEventListener("click", () => { list.hidden = !list.hidden; btn.setAttribute("aria-expanded", String(!list.hidden)); });
  $$("[data-back]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    if (!(await confirmBox(L("Ye entry wapas leni hai? Balance se hat jayegi.", "Take this entry back? It comes off the balance."), L("Haan, wapas lo", "Yes, take back"), { danger: true }))) return;
    const { data, error } = await sb.rpc("leave_take_back", { p_id: +b.dataset.back }); if (error) throw error;
    toast(data?.ok ? L("↩ Wapas le liya", "↩ Taken back") : L("Ho nahi paaya", "Couldn't do it"), !data?.ok); viewAttendance(el);
  }));
  $$("[data-give]", box).forEach((b) => b.onclick = () => { const [u, k, wd] = b.dataset.give.split(":"); giveForm({ user: u, kind: k, work_day: wd }, el); });
}

// Admin: give comp-off / adjust casual leave
function giveForm(pre, el) {
  const people = [...(S.team || [])].filter((u) => u.active !== false).sort((a, b) => (a.full_name || "").localeCompare(b.full_name || ""));
  const m = modal({ title: pre.kind === "casual" ? `± ${L("Casual leave badlo", "Adjust casual leave")}` : `🎁 ${L("Comp-off do", "Give comp-off")}`, body: `
    <label class="f">${L("Kisko", "Who")}</label><select class="input" id="gvU">${people.map((u) => `<option value="${u.id}" ${u.id === pre.user ? "selected" : ""}>${h(u.full_name || u.email || "")}</option>`).join("")}</select>
    <label class="f">${L("Kya", "What")}</label><div class="chips" id="gvK"><label class="chip ${pre.kind !== "casual" ? "on" : ""}"><input type="radio" class="sr" name="gvk" value="compoff" ${pre.kind !== "casual" ? "checked" : ""}>🎁 Comp-off</label><label class="chip ${pre.kind === "casual" ? "on" : ""}"><input type="radio" class="sr" name="gvk" value="casual" ${pre.kind === "casual" ? "checked" : ""}>🌴 Casual leave</label></div>
    <div class="grid2"><div><label class="f">${L("Kitne din", "How many days")}</label><input class="input" type="number" id="gvD" step="0.5" min="0.5" max="30" value="1"></div>
      <div id="gvSignW"><label class="f">${L("Badhao ya ghatao", "Add or remove")}</label><div class="chips" id="gvS"><label class="chip on"><input type="radio" class="sr" name="gvs" value="1" checked>＋ ${L("Badhao", "Add")}</label><label class="chip"><input type="radio" class="sr" name="gvs" value="-1">－ ${L("Ghatao", "Remove")}</label></div></div>
      <div id="gvWdW"><label class="f">${L("Chhutti pe kaam kiya tha (optional)", "Worked on a day off (optional)")}</label><input class="input" type="date" id="gvW" value="${h(pre.work_day || "")}" max="${h(todayIso())}"></div></div>
    <label class="f">${L("Wajah (usko dikhega)", "Reason (they'll see it)")}</label><textarea class="input" id="gvN" rows="2" maxlength="300" placeholder="${h(L("jaise: Sunday expo pe kaam, target poora kiya…", "e.g. worked the Sunday expo, hit the target…"))}">${h(pre.work_day ? L(`Chhutti pe kaam — ${short(pre.work_day)}`, `Worked on a day off — ${short(pre.work_day)}`) : "")}</textarea>
    <p class="mu" id="gvHint" style="font-size:12px;margin:8px 0 0"></p>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="gvGo">${L("Save karo", "Save")}</button>` });
  const kind = () => $("[name=gvk]:checked", m).value;
  const upd = () => {
    $$("#gvK .chip, #gvS .chip", m).forEach((c) => c.classList.toggle("on", c.querySelector("input").checked));
    const co = kind() === "compoff", cd = +(A.lv?.cfg?.compoff_days ?? 90);
    $("#gvSignW", m).hidden = co; $("#gvWdW", m).hidden = !co;
    $("#gvHint", m).textContent = co ? (cd ? L(`Comp-off ${cd} din tak valid rahega, phir expire.`, `Comp-off stays valid for ${cd} days, then expires.`) : L("Comp-off kabhi expire nahi hoga.", "Comp-off never expires."))
      : L("Casual leave ka balance seedha badlega (jaise purana balance daalna).", "Changes the casual leave balance directly (e.g. to enter an opening balance).");
  };
  $$("#gvK input, #gvS input", m).forEach((x) => x.onchange = upd); upd();
  $("#gvGo", m).onclick = (e) => busy(e.target, async () => {
    const d = Math.round(+$("#gvD", m).value * 2) / 2;
    if (!(d > 0 && d <= 30)) { $("#gvD", m).focus(); return toast(L("Din 0.5 se 30 tak", "Days: 0.5 to 30"), true); }
    const co = kind() === "compoff";
    const { error } = await sb.rpc("leave_give", { p_user: $("#gvU", m).value, p_kind: kind(), p_days: co ? d : d * +$("[name=gvs]:checked", m).value,
      p_note: $("#gvN", m).value.trim() || null, p_work_day: co ? $("#gvW", m).value || null : null });
    if (error) throw error;
    closeModal(); toast(co ? L("🎁 Comp-off de diya — usko bata diya", "🎁 Comp-off given — they've been told") : L("✔ Balance badal diya — usko bata diya", "✔ Balance changed — they've been told")); viewAttendance(el);
  });
}

// everyone's balances (Admins: + give / adjust, + comp-off for days off they worked, + the policy)
function teamBalCard(lt, att) {
  const td = todayIso(), c = lt.cfg || {}, adm = isAdmin();
  const worked = new Map((lt.people || []).map((p) => [p.id, new Set(p.worked || [])]));
  const sug = adm ? (att.people || []).flatMap((p) => p.days.filter((d) => d.s === "off_worked" && d.d <= td && !worked.get(p.id)?.has(d.d)).map((d) => ({ id: p.id, d: d.d }))) : [];
  return `<div class="card sec at-lbt"><div class="card-h"><h3>🌴 Leave balance — ${L("sabka", "everyone")}</h3><span class="sp"></span>${adm ? `<button class="btn sm primary" data-give=":compoff">🎁 ${L("Comp-off do", "Give comp-off")}</button>` : ""}</div>
    ${sug.length ? `<div class="lb-sug"><b>💪 ${L("Chhutti pe kaam kiya — comp-off dena hai?", "Worked on a day off — give comp-off?")}</b>${sug.map((x) => `<span class="lb-sc">${avatar(S.teamById.get(x.id), 22)}${h(userName(x.id))} · ${h(dLabel(x.d))}<button class="btn sm" data-give="${x.id}:compoff:${x.d}">🎁 ${L("Do", "Give")}</button></span>`).join("")}</div>` : ""}
    <div class="tbl-wrap"><table class="tbl lb-tbl"><thead><tr><th>${L("Naam", "Name")}</th><th class="num">${L("Casual bachi", "Casual left")}</th><th class="num">${L("Comp-off bacha", "Comp-off left")}</th><th class="num">${L("Pending", "Pending")}</th><th class="num">${L("Is saal li", "Taken this year")}</th>${adm ? "<th></th>" : ""}</tr></thead><tbody>
      ${(lt.people || []).map((p) => { const u = S.teamById.get(p.id), b = p.bal || {}, pend = (+b.pending_casual || 0) + (+b.pending_compoff || 0);
        return `<tr><td><button type="button" class="at-person" data-person="${p.id}">${avatar(u, 26)}<span>${h(u?.full_name || "—")}</span></button></td>
          <td class="num"><b>${dn(b.casual)}</b></td><td class="num"><b>${dn(b.compoff)}</b>${b.next_expiry ? `<small class="mu lb-ex">⌛ ${h(short(b.next_expiry))}</small>` : ""}</td>
          <td class="num">${pend ? `<span class="badge warn">${dn(pend)}</span>` : ""}</td><td class="num">${dn(+b.used_casual + +b.used_compoff) === "0" ? "" : dn(+b.used_casual + +b.used_compoff)}</td>
          ${adm ? `<td class="lb-act"><button class="btn sm ghost" data-give="${p.id}:casual" title="${h(L("Casual leave badlo", "Adjust casual leave"))}">±</button><button class="btn sm" data-give="${p.id}:compoff">🎁</button></td>` : ""}</tr>`; }).join("")}
    </tbody></table></div>
    <div class="lb-foot"><span class="mu">🌴 +${dn(c.casual_per_month)} ${L("casual leave har mahine ki 1 tarikh ko", "casual leave on the 1st of every month")} · ${h(CARRY[c.carry] || "")} · 🎁 Comp-off ${+c.compoff_days ? L(`${c.compoff_days} din valid`, `valid ${c.compoff_days} days`) : L("kabhi expire nahi", "never expires")}</span>
      ${adm ? `<details class="lb-pol"><summary>⚙️ ${L("Leave rules badlo", "Change leave rules")}</summary><div class="grid2">
        <div><label class="f">${L("Casual leave har mahine (din)", "Casual leave per month (days)")}</label><input class="input" type="number" id="lpPer" min="0" max="5" step="0.5" value="${h(c.casual_per_month)}"></div>
        <div><label class="f">${L("Bachi hui casual leave", "Unused casual leave")}</label><select class="input" id="lpCarry">${Object.entries(CARRY).map(([k, v]) => `<option value="${k}" ${c.carry === k ? "selected" : ""}>${h(v)}</option>`).join("")}</select></div>
        <div><label class="f">${L("Comp-off kitne din valid (0 = hamesha)", "Comp-off valid for (days, 0 = forever)")}</label><input class="input" type="number" id="lpCo" min="0" max="730" step="1" value="${h(c.compoff_days)}"></div></div>
        <div class="row" style="margin-top:10px"><button class="btn primary" id="lpSave">Save</button></div></details>` : ""}</div></div>`;
}
function wireTeamBal(box, el) {
  $$("[data-give]", box).forEach((b) => b.onclick = () => { const [u, k, wd] = b.dataset.give.split(":"); giveForm({ user: u || null, kind: k, work_day: wd }, el); });
  $("#lpSave", box)?.addEventListener("click", (e) => busy(e.target, async () => {
    const v = { casual_per_month: Math.round(+$("#lpPer", box).value * 2) / 2, carry: $("#lpCarry", box).value, compoff_days: Math.round(+$("#lpCo", box).value) };
    if (!(await confirmBox(L("Naye leave rules sab pe lagu honge (agle mahine ki 1 tarikh se credit naye hisaab se). Save karna hai?", "The new leave rules apply to everyone (credits from the 1st of next month follow them). Save?"), L("Haan, save", "Yes, save")))) return;
    const { error } = await sb.rpc("leave_policy_save", { p: v }); if (error) throw error;
    toast(L("✔ Leave rules save", "✔ Leave rules saved")); viewAttendance(el);
  }));
}

// working days between two dates (for the leave form) — Sundays, 2nd / 4th Saturdays, holidays don't count
function workingDays(from, to, cfg, hol) {
  if (!from || !to || to < from) return 0;
  let n = 0; const hs = new Set((hol || []).map((x) => x.day));
  for (let d = new Date(from + "T00:00:00"); d <= new Date(to + "T00:00:00"); d.setDate(d.getDate() + 1)) {
    const iso = d.toLocaleDateString("en-CA"), dow = d.getDay(), nth = Math.floor((d.getDate() - 1) / 7) + 1;
    if (dow === 0 && cfg.sun_off !== false) continue;
    if (dow === 6 && (cfg.sat_off || []).includes(nth)) continue;
    if (hs.has(iso)) continue;
    n++;
  }
  return n;
}

export async function viewAttendance(el) {
  A.m ||= monthOf(todayIso());
  if (A.tab === "team" && !canTeam()) A.tab = "me";
  el.innerHTML = `<div class="at-top">
      ${canTeam() ? `<div class="qtabs at-tabs" role="tablist"><button class="qtab ${A.tab === "me" ? "on" : ""}" data-at-tab="me">🙋 ${L("Mera attendance", "My attendance")}</button><button class="qtab ${A.tab === "team" ? "on" : ""}" data-at-tab="team">👥 Team <span class="qtab-n" id="atPend"></span></button></div>` : ""}
      <div class="at-mon"><button class="btn sm" data-am="-1" aria-label="Previous month">‹</button><b>${h(mLabel(A.m))}</b><button class="btn sm" data-am="1" aria-label="Next month" ${A.m >= monthOf(todayIso()) ? "disabled" : ""}>›</button></div>
      <span class="sp" style="flex:1"></span>
      <button class="btn" data-at="leave">🌴 ${L("Leave apply karo", "Apply for leave")}</button><button class="btn" data-at="ticket">🎫 ${L("Attendance ticket", "Attendance ticket")}</button></div>
    <div id="atBody"><div class="skel"><div class="sk-row"><i></i><i></i><i></i></div></div></div>`;
  $$("[data-at-tab]", el).forEach((b) => b.onclick = () => { A.tab = b.dataset.atTab; A.user = null; viewAttendance(el); });
  $$("[data-am]", el).forEach((b) => b.onclick = () => { A.m = addMonth(A.m, +b.dataset.am); viewAttendance(el); });
  if (A.tab === "team") return drawTeam(el);
  return drawMe(el);
}

// ---------------------------------------------------------------- me (or the person an Admin opened)
async function drawMe(el) {
  const [{ data, error }, { data: lv }] = await Promise.all([sb.rpc("attendance_month", { p_user: A.user, p_month: A.m }), sb.rpc("my_leave", { p_user: A.user })]);
  if (error) throw error;
  if (lv && (!A.user || A.user === S.me.id)) A.lv = lv;
  const box = $("#atBody", el); if (!box) return;
  const cfg = data.cfg, days = data.days || [], td = todayIso(), who = A.user && A.user !== S.me.id ? S.teamById.get(A.user) : S.me;
  const T = days.find((d) => d.day === td);
  const past = days.filter((d) => d.day < td || d.day === td && d.first_seen);
  const cnt = (...s) => past.filter((d) => s.includes(d.status)).length;
  const work = past.filter((d) => !["off", "holiday", "upcoming", "not_yet"].includes(d.status));
  const inMins = work.filter((d) => d.first_seen).map((d) => toMin(new Date(d.first_seen).toLocaleTimeString("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit" })));
  const avgIn = inMins.length ? Math.round(inMins.reduce((a, b) => a + b, 0) / inMins.length) : null;
  const totalMin = past.reduce((a, d) => a + (d.span_min || 0), 0);
  const startPad = (new Date(days[0].day + "T00:00:00").getDay() + 6) % 7;   // Monday first
  const full = cfg.full_min || 510;
  box.innerHTML = `
    ${A.user && A.user !== S.me.id ? `<div class="banner at-who">${avatar(who, 30)}<div><b>${h(who?.full_name || "")}</b> ${L("ka attendance", "— attendance")}</div><span class="sp" style="flex:1"></span><button class="btn sm" id="atBack">← ${L("Team pe wapas", "Back to team")}</button></div>` : ""}
    ${T && !A.user && A.m === monthOf(td) ? todayCard(T, cfg) : ""}
    <div class="at-sum">
      ${[["present", cnt("present", "off_worked"), "ok"], ["short", cnt("short"), "short"], ["half_day", cnt("half_day"), "half"], ["absent", cnt("absent"), "abs"], ["leave", cnt("leave", "half_leave", "wfh"), "leave"]]
        .map(([k, n, c]) => `<div class="at-chip ${c}"><b>${num(n)}</b><span>${h(ST[k][1].replace(/ \(.*\)/, ""))}</span></div>`).join("")}
      <div class="at-chip"><b>${num(past.filter((d) => d.late).length)}</b><span>⏰ ${L("Late", "Late")}</span></div>
      <div class="at-chip"><b>${avgIn != null ? `${String(Math.floor(avgIn / 60) % 12 || 12).padStart(2, "0")}:${String(avgIn % 60).padStart(2, "0")}` : "—"}</b><span>${L("Avg login", "Avg login")}</span></div>
      <div class="at-chip" title="${h(hm(totalMin))}"><b>${num(Math.round(totalMin / 60))}h</b><span>${L("Office mein kul", "Total in office")}</span></div></div>
    ${lv ? balCard(lv, !A.user || A.user === S.me.id) : ""}
    <div class="card at-cal"><div class="at-wk">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<span>${d}</span>`).join("")}</div>
      <div class="at-grid">${'<span class="at-pad"></span>'.repeat(startPad)}${days.map((d) => { const x = ST[d.status] || ST.upcoming, n = +d.day.slice(8);
        return `<button type="button" class="at-day ${x[2]} ${d.day === td ? "is-today" : ""}" data-day="${d.day}" title="${h(dLabel(d.day) + " · " + (x[1] || ""))}">
          <span class="at-n">${n}</span>${d.late ? `<span class="at-late" title="Late">⏰</span>` : ""}${d.req_status ? `<span class="at-tk ${d.req_status}" title="Ticket">🎫</span>` : ""}
          ${d.first_seen ? `<span class="at-in"><span class="t-l">${tm(d.first_seen)}</span><span class="t-s">${tm(d.first_seen).replace(/\u00a0?[ap]m$/i, "").replace(/^0/, "")}</span></span><span class="at-h">${hm(d.span_min)}</span>` : `<span class="at-lbl">${x[0]} ${h(d.holiday || (["off", "leave", "half_leave", "wfh", "absent"].includes(d.status) ? x[1] : ""))}</span>`}
          ${d.first_seen && d.span_min != null && d.status !== "today" ? `<i class="at-bar" style="--p:${Math.min(100, Math.round(d.span_min / full * 100))}%"></i>` : ""}</button>`; }).join("")}</div>
      <div class="at-leg">${["present", "short", "half_day", "absent", "leave", "wfh", "off", "holiday", "off_worked"].map((k) => `<span class="at-lg ${ST[k][2]}"><i></i>${h(ST[k][1])}</span>`).join("")}</div></div>
    <div class="cols at-req">
      <div class="card"><div class="card-h"><h3>🌴 ${L("Meri leaves", "My leaves")}</h3></div><div class="card-b">${reqList(data.leaves, "leave")}</div></div>
      <div class="card"><div class="card-h"><h3>🎫 ${L("Attendance tickets", "Attendance tickets")}</h3></div><div class="card-b">${reqList(data.tickets, "ticket")}</div></div></div>
    <p class="mu at-rule">ℹ️ ${h(L(`Office ${cfg.start}–${cfg.end} · poora din = ${hm(full)} office mein (pehli baar CRM khola → aakhri baar dikhe) · ${cfg.start} + ${cfg.grace_min} min ke baad = late · ${hm(cfg.half_min)} se kam = half day · beech mein = “Short” (half day nahi) — ticket raise karo, Admin decide karega. Har Sunday + ${(cfg.sat_off || []).map((n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th")).join(" & ")} Saturday chhutti.`,
      `Office ${cfg.start}–${cfg.end} · a full day = ${hm(full)} in office (first CRM open → last seen) · after ${cfg.start} + ${cfg.grace_min} min = late · under ${hm(cfg.half_min)} = half day · in between = “Short” (not a half day) — raise a ticket and an Admin decides. Every Sunday + ${(cfg.sat_off || []).map((n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th")).join(" & ")} Saturday off.`))}</p>`;
  $("#atBack", box)?.addEventListener("click", () => { A.user = null; A.tab = "team"; viewAttendance(el); });
  $$("[data-day]", box).forEach((b) => b.onclick = () => dayModal(days.find((d) => d.day === b.dataset.day), data, el));
  wireReqs(box, el); wireBal(box, el);
  $$("[data-at]", el).forEach((b) => b.onclick = () => b.dataset.at === "leave" ? leaveForm(data, el) : ticketForm(null, data, el));
  if (T && !A.user && T.first_seen) liveTick(box, T, cfg);
  if (canTeam()) sb.rpc("attendance_team", { p_month: A.m }).then(({ data: t }) => { const n = (t?.pending?.leaves?.length || 0) + (t?.pending?.tickets?.length || 0); const b = $("#atPend", el); if (b && n) { b.textContent = n; b.classList.add("on"); } }, () => {});
}

function todayCard(T, cfg) {
  const full = cfg.full_min || 510;
  return `<div class="card at-today"><div class="at-ring" id="atRing" style="--p:0"><div><b id="atWorked">${T.first_seen ? hm(T.span_min) : "—"}</b><span>/ ${hm(full)}</span></div></div>
    <div class="at-tdm"><div class="at-tdt">${T.first_seen ? `${L("Aaj", "Today")} · ${T.late ? `<span class="at-pill short">⏰ Late</span>` : `<span class="at-pill ok">✅ ${L("Time pe aaye", "On time")}</span>`}` : pill(T.status)}</div>
      <div class="at-tdr"><div><span>${L("Aaye", "In")}</span><b>${tm(T.first_seen)}</b></div><div><span>${L("Abhi tak", "Last seen")}</span><b id="atLast">${tm(T.last_seen)}</b></div>
        <div><span>${L("Poora din hoga", "Full day at")}</span><b>${T.first_seen ? tm(new Date(new Date(T.first_seen).getTime() + full * 60e3)) : cfg.end}</b></div>
        <div><span>${L("CRM active", "CRM active")}</span><b>${hm(T.active_min)}</b></div></div>
      <div class="mu" style="font-size:12px">${h(L("CRM band karke chale gaye toh wahi time logout maana jayega. Kaam bahar se kiya toh baad mein ticket raise karo.", "If you close the CRM and leave, that's taken as your out time. Worked from outside? Raise a ticket later."))}</div></div></div>`;
}
// today's ring and hours move every minute while the page is open
function liveTick(box, T, cfg) {
  const full = cfg.full_min || 510, start = new Date(T.first_seen).getTime();
  const draw = () => { const ring = $("#atRing", box); if (!ring) return clearInterval(t);
    const min = Math.max(0, Math.round((Date.now() - start) / 60e3));
    ring.style.setProperty("--p", Math.min(100, Math.round(min / full * 100)));
    ring.classList.toggle("done", min >= full); $("#atWorked", box).textContent = hm(min); $("#atLast", box).textContent = tm(new Date()); };
  draw(); const t = setInterval(draw, 30e3);
}

function reqList(rows, kind) {
  if (!rows?.length) return `<div class="mu" style="padding:6px 0">${kind === "leave" ? L("Koi leave nahi", "No leaves") : L("Koi ticket nahi", "No tickets")}</div>`;
  return rows.slice(0, 12).map((r) => `<div class="at-rq">
      <div><b>${kind === "leave" ? h(dLabel(r.from_day, { day: "numeric", month: "short" }) + (r.to_day > r.from_day ? " – " + dLabel(r.to_day, { day: "numeric", month: "short" }) : "") + (r.half ? ` · ${r.half === "first" ? L("pehla half", "first half") : L("doosra half", "second half")}` : "")) : h(dLabel(r.day))}</b>
        <span class="mu"> · ${h(kind === "leave" ? KIND[r.kind] || r.kind : ISSUE[r.issue] || r.issue)}</span>${r.reason ? `<div class="mu at-rs">${h(r.reason)}</div>` : ""}${r.note ? `<div class="at-rs">💬 ${h(r.note)}${r.decided_by ? " — " + h(userName(r.decided_by)) : ""}</div>` : ""}</div>
      <div class="at-rqa">${reqPill(r.status)}${(r.user_id === S.me.id && (r.status === "pending" || (kind === "leave" && r.status === "approved" && r.from_day > todayIso()))) ? `<button class="btn sm ghost" data-cancel="${kind}:${r.id}">${L("Cancel", "Cancel")}</button>` : ""}</div></div>`).join("");
}
function wireReqs(box, el) {
  $$("[data-cancel]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const [k, id] = b.dataset.cancel.split(":");
    if (!(await confirmBox(k === "leave" ? L("Ye leave cancel karni hai?", "Cancel this leave?") : L("Ye ticket cancel karna hai?", "Cancel this ticket?"), L("Haan, cancel", "Yes, cancel"), { danger: true }))) return;
    const { error } = await sb.rpc(k === "leave" ? "leave_cancel" : "att_request_cancel", { p_id: +id }); if (error) throw error;
    toast(L("Cancel ho gaya", "Cancelled")); viewAttendance(el);
  }));
}

function dayModal(d, data, el) {
  if (!d) return;
  const td = todayIso(), x = ST[d.status] || ST.upcoming, own = !A.user || A.user === S.me.id;
  const canTicket = own && d.day <= td && d.day >= new Date(Date.now() - 45 * 864e5).toLocaleDateString("en-CA") && !["off", "holiday", "upcoming", "leave", "present"].includes(d.status) && d.req_status !== "pending";
  const canLeave = own && d.day > td && !["off", "holiday"].includes(d.status);
  const m = modal({ title: `📅 ${dLabel(d.day, { weekday: "long", day: "numeric", month: "long" })}`, body: `
    <div class="at-dm">${pill(d.status)}${d.late ? ` <span class="at-pill short">⏰ Late</span>` : ""}${d.holiday ? ` <span class="at-pill hol">🎉 ${h(d.holiday)}</span>` : ""}</div>
    <div class="at-dg"><div><span>${L("Aaye (pehli baar CRM)", "In (first CRM open)")}</span><b>${tm(d.first_seen)}</b></div><div><span>${L("Gaye (aakhri baar dikhe)", "Out (last seen)")}</span><b>${tm(d.last_seen)}</b></div>
      <div><span>${L("Office mein", "In office")}</span><b>${hm(d.span_min)}</b></div><div><span>${L("CRM active", "CRM active")}</span><b>${hm(d.active_min)}</b></div></div>
    ${d.span_min != null && !["today"].includes(d.status) ? `<div class="at-meter"><i style="width:${Math.min(100, Math.round(d.span_min / (data.cfg.full_min || 510) * 100))}%"></i><span>${hm(d.span_min)} / ${hm(data.cfg.full_min || 510)}</span></div>` : ""}
    ${d.leave_kind ? `<p>🌴 ${h(KIND[d.leave_kind] || d.leave_kind)}${d.leave_half ? ` · ${d.leave_half === "first" ? L("pehla half", "first half") : L("doosra half", "second half")}` : ""}</p>` : ""}
    ${d.override_note ? `<p class="mu">🛠 ${L("Theek kiya gaya", "Corrected")}: ${h(d.override_note)}</p>` : ""}
    ${d.req_status ? `<p>🎫 ${L("Ticket", "Ticket")}: ${reqPill(d.req_status)}</p>` : ""}
    ${d.status === "short" ? `<p class="mu" style="font-size:12.5px">⏳ ${h(L("Short = 8h30 se kam, par half day nahi. Bahar / ghar se kaam kiya tha toh ticket raise karo.", "Short = under 8h30, but not a half day. Worked from outside / home? Raise a ticket."))}</p>` : ""}`,
    foot: `${canLeave ? `<button class="btn" id="dmLeave">🌴 ${L("Is din leave lo", "Leave on this day")}</button>` : ""}${canTicket ? `<button class="btn primary" id="dmTicket">🎫 ${L("Ticket raise karo", "Raise a ticket")}</button>` : ""}<button class="btn" data-close>${L("Band karo", "Close")}</button>` });
  $("#dmTicket", m)?.addEventListener("click", () => ticketForm(d, data, el));
  $("#dmLeave", m)?.addEventListener("click", () => leaveForm(data, el, d.day));
}

function leaveForm(data, el, day) {
  const td = todayIso(), cfg = data.cfg;
  const m = modal({ title: `🌴 ${L("Leave apply karo", "Apply for leave")}`, body: `
    <label class="f">${L("Kis tarah ki", "Type")}</label><select class="input" id="lvK">${Object.entries(KIND).map(([k, v]) => { const a = A.lv ? avail(A.lv.bal || {}, k) : null;
      return `<option value="${k}">${h(v)}${a != null ? ` — ${h(L(`${dn(Math.max(0, a))} din bacha`, `${dn(Math.max(0, a))} day(s) left`))}` : ""}</option>`; }).join("")}</select>
    <div class="grid2"><div><label class="f">${L("Se", "From")}</label><input class="input" type="date" id="lvF" value="${h(day || td)}" min="${h(new Date(Date.now() - 30 * 864e5).toLocaleDateString("en-CA"))}"></div>
      <div><label class="f">${L("Tak", "To")}</label><input class="input" type="date" id="lvT" value="${h(day || td)}"></div></div>
    <div id="lvHalfW"><label class="f">${L("Poora din ya aadha?", "Full or half day?")}</label><div class="chips" id="lvHalf">
      <label class="chip on"><input type="radio" class="sr" name="lvh" value="" checked>${L("Poora din", "Full day")}</label><label class="chip"><input type="radio" class="sr" name="lvh" value="first">${L("Pehla half", "First half")}</label><label class="chip"><input type="radio" class="sr" name="lvh" value="second">${L("Doosra half", "Second half")}</label></div></div>
    <div class="at-cnt" id="lvCnt"></div>
    <label class="f">${L("Wajah", "Reason")}</label><textarea class="input" id="lvR" rows="2" maxlength="500" placeholder="${h(L("jaise: ghar pe function, tabiyat theek nahi…", "e.g. family function, not feeling well…"))}"></textarea>
    <p class="mu" style="font-size:12px;margin:8px 0 0">📨 ${h(L("Request Admin / Director / IT Head ke paas jayegi (bell + phone). Approve / reject hote hi aapko pata chalega.", "Goes to Admin / Director / IT Head (bell + phone). You're told as soon as it's approved / rejected."))}</p>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="lvGo">${L("Bhejo", "Send")}</button>` });
  const F = $("#lvF", m), T = $("#lvT", m);
  const upd = () => {
    if (T.value < F.value) T.value = F.value;
    const one = F.value === T.value; $("#lvHalfW", m).hidden = !one;
    const n = workingDays(F.value, T.value, cfg, data.holidays), half = one && $("[name=lvh]:checked", m)?.value;
    const k = $("#lvK", m).value, a = A.lv ? avail(A.lv.bal || {}, k) : null, need = half ? 0.5 : n, short_ = a != null && need > a;
    $("#lvCnt", m).innerHTML = (n ? `🗓 <b>${half ? "½" : n}</b> ${L("working din", "working day(s)")}${!half && n < (new Date(T.value) - new Date(F.value)) / 864e5 + 1 ? ` <span class="mu">(${L("chhutti / holiday nahi gine", "offs / holidays not counted")})</span>` : ""}` : `<span class="mu">${L("In dates mein koi working din nahi", "No working day in these dates")}</span>`)
      + (short_ ? `<div class="lb-warn">⚠️ ${h(L(`${KIND[k]}: sirf ${dn(Math.max(0, a))} din bacha hai. Kam din chuno, ya baaki ke liye "Bina salary (LWP)" chuno.`, `${KIND[k]}: only ${dn(Math.max(0, a))} day(s) left. Pick fewer days, or "Unpaid (LWP)" for the rest.`))}</div>` : "");
    $("#lvGo", m).disabled = !!short_;
  };
  [F, T, $("#lvK", m)].forEach((x) => x.onchange = upd);
  $$("#lvHalf input", m).forEach((x) => x.onchange = () => { $$("#lvHalf .chip", m).forEach((c) => c.classList.toggle("on", c.querySelector("input").checked)); upd(); });
  upd();
  $("#lvGo", m).onclick = (e) => busy(e.target, async () => {
    if (!workingDays(F.value, T.value, cfg, data.holidays)) return toast(L("In dates mein koi working din nahi", "No working day in these dates"), true);
    const one = F.value === T.value;
    const { error } = await sb.rpc("leave_apply", { p_from: F.value, p_to: T.value, p_kind: $("#lvK", m).value, p_half: one ? $("[name=lvh]:checked", m)?.value || null : null, p_reason: $("#lvR", m).value.trim() || null });
    if (error) throw error;
    closeModal(); toast(L("🌴 Leave request chali gayi — approve hote hi bataenge", "🌴 Leave request sent — you'll be told when it's decided")); viewAttendance(el);
  });
}

function ticketForm(d, data, el) {
  const td = todayIso();
  const m = modal({ title: `🎫 ${L("Attendance ticket", "Attendance ticket")}`, body: `
    <p class="mu" style="margin-top:0;font-size:12.5px">${h(L("Kisi din ki attendance galat lagi (jaldi nikle par kaam kiya, CRM kholna bhool gaye…)? Yahan likho — Admin dekh ke theek karega.", "A day's attendance looks wrong (left early but worked, forgot to open the CRM…)? Tell us here — an Admin checks and corrects it."))}</p>
    <div class="grid2"><div><label class="f">${L("Din", "Day")}</label><input class="input" type="date" id="tkD" value="${h(d?.day || td)}" max="${h(td)}" min="${h(new Date(Date.now() - 45 * 864e5).toLocaleDateString("en-CA"))}"></div>
      <div><label class="f">${L("Kya hua", "What happened")}</label><select class="input" id="tkI">${Object.entries(ISSUE).map(([k, v]) => `<option value="${k}" ${d?.status === "absent" && k === "missed_login" ? "selected" : ""}>${h(v)}</option>`).join("")}</select></div>
      <div><label class="f">${L("Asli aane ka time", "Actual in time")}</label><input class="input" type="time" id="tkIn" value="${h(d?.first_seen ? new Date(d.first_seen).toLocaleTimeString("en-GB", { timeZone: IST, hour: "2-digit", minute: "2-digit" }) : data.cfg.start)}"></div>
      <div><label class="f">${L("Asli jaane ka time", "Actual out time")}</label><input class="input" type="time" id="tkOut" value="${h(data.cfg.end)}"></div></div>
    <label class="f">${L("Kya chahiye", "Mark it as")}</label><div class="chips" id="tkW"><label class="chip on"><input type="radio" class="sr" name="tkw" value="present" checked>✅ ${L("Poora din", "Full day")}</label><label class="chip"><input type="radio" class="sr" name="tkw" value="half_day">🌓 Half day</label></div>
    <label class="f">${L("Detail", "Details")} *</label><textarea class="input" id="tkR" rows="3" maxlength="500" placeholder="${h(L("jaise: 3 baje client visit pe gaya, 6:30 tak wahi tha", "e.g. went for a client visit at 3, was there till 6:30"))}"></textarea>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="tkGo">${L("Ticket bhejo", "Send ticket")}</button>` });
  $$("#tkW input", m).forEach((x) => x.onchange = () => $$("#tkW .chip", m).forEach((c) => c.classList.toggle("on", c.querySelector("input").checked)));
  $("#tkGo", m).onclick = (e) => busy(e.target, async () => {
    const r = $("#tkR", m).value.trim(); if (r.length < 3) { $("#tkR", m).focus(); return toast(L("Thoda detail likho", "Write a few details"), true); }
    const { error } = await sb.rpc("att_request", { p_day: $("#tkD", m).value, p_issue: $("#tkI", m).value, p_want: $("[name=tkw]:checked", m).value, p_in: $("#tkIn", m).value || null, p_out: $("#tkOut", m).value || null, p_reason: r });
    if (error) throw error;
    closeModal(); toast(L("🎫 Ticket chala gaya — Admin decide karega", "🎫 Ticket sent — an Admin will decide")); viewAttendance(el);
  });
}

// ---------------------------------------------------------------- team
async function drawTeam(el) {
  const [{ data, error }, { data: lt }, { data: hol }, { data: st }] = await Promise.all([
    sb.rpc("attendance_team", { p_month: A.m }), sb.rpc("leave_team").then((r) => r, () => ({ data: null })), sb.from("holidays").select("*").gte("day", A.m.slice(0, 4) + "-01-01").order("day"),
    sb.from("settings").select("value").eq("key", "attendance").maybeSingle()]);
  if (error) throw error;
  const box = $("#atBody", el); if (!box) return;
  const td = todayIso(), people = data.people || [], P = data.pending || {}, cfg = data.cfg;
  const nDays = people[0]?.days?.length || 0;
  const pend = (P.leaves?.length || 0) + (P.tickets?.length || 0);
  const b = $("#atPend", el); if (b) { b.textContent = pend || ""; b.classList.toggle("on", !!pend); }
  const tally = (ds) => { const c = (...s) => ds.filter((d) => s.includes(d.s)).length; return { P: c("present", "off_worked"), S: c("short"), H: c("half_day"), A: c("absent"), L: c("leave", "half_leave", "wfh"), late: ds.filter((d) => d.late).length }; };
  box.innerHTML = `
    ${pend ? `<div class="card sec at-appr"><div class="card-h"><h3>📥 ${L("Approve karna hai", "Waiting for you")} <span class="badge warn">${pend}</span></h3></div><div class="card-b">
      ${(P.leaves || []).map((r) => `<div class="at-ap">${avatar(S.teamById.get(r.user_id), 34)}<div class="at-apm"><b>${h(userName(r.user_id))}</b> · 🌴 ${h(KIND[r.kind] || r.kind)}
          <div>${h(dLabel(r.from_day))}${r.to_day > r.from_day ? " – " + h(dLabel(r.to_day)) : ""}${r.half ? ` · ${r.half === "first" ? L("pehla half", "first half") : L("doosra half", "second half")}` : ""} · <b>${r.half ? "½" : workingDays(r.from_day, r.to_day, cfg, hol)}</b> ${L("din", "day(s)")}</div>${r.reason ? `<div class="mu">“${h(r.reason)}”</div>` : ""}</div>
          ${isAdmin() ? `<div class="at-apb"><button class="btn sm" data-dec="leave:${r.id}:0">✕ ${L("Reject", "Reject")}</button><button class="btn sm primary" data-dec="leave:${r.id}:1">✓ ${L("Approve", "Approve")}</button></div>` : reqPill("pending")}</div>`).join("")}
      ${(P.tickets || []).map((r) => `<div class="at-ap">${avatar(S.teamById.get(r.user_id), 34)}<div class="at-apm"><b>${h(userName(r.user_id))}</b> · 🎫 ${h(dLabel(r.day))}
          <div>${h(ISSUE[r.issue] || r.issue)}${r.in_time ? ` · ${h(r.in_time.slice(0, 5))}` : ""}${r.out_time ? ` – ${h(r.out_time.slice(0, 5))}` : ""} · ${r.want === "half_day" ? "🌓 Half day" : "✅ " + L("Poora din", "Full day")}</div><div class="mu">“${h(r.reason)}”</div></div>
          ${isAdmin() ? `<div class="at-apb"><button class="btn sm" data-dec="ticket:${r.id}:0">✕ ${L("Reject", "Reject")}</button><button class="btn sm primary" data-dec="ticket:${r.id}:1">✓ ${L("Approve", "Approve")}</button></div>` : reqPill("pending")}</div>`).join("")}
    </div></div>` : ""}
    <div class="card at-team"><div class="tbl-wrap"><table class="tbl at-tt"><thead><tr><th>${L("Naam", "Name")}</th>${Array.from({ length: nDays }, (_, i) => { const d = people[0].days[i].d; return `<th class="${d === td ? "is-today" : ""}">${+d.slice(8)}<small>${"MTWTFSS"[(new Date(d + "T00:00:00").getDay() + 6) % 7]}</small></th>`; }).join("")}
        <th title="Present">P</th><th title="Short">S</th><th title="Half day">H</th><th title="Absent">A</th><th title="Leave">L</th><th title="Late">⏰</th></tr></thead><tbody>
      ${people.map((p) => { const u = S.teamById.get(p.id), t = tally(p.days.filter((d) => d.d <= td));
        return `<tr><td><button type="button" class="at-person" data-person="${p.id}">${avatar(u, 26)}<span>${h(u?.full_name || "—")}</span></button></td>
          ${p.days.map((d) => `<td><span class="at-dot ${(ST[d.s] || ST.upcoming)[2]} ${d.late ? "late" : ""}" title="${h(dLabel(d.d) + " · " + ((ST[d.s] || [])[1] || "") + (d.in ? " · " + tm(d.in) + " · " + hm(d.span) : ""))}"></span></td>`).join("")}
          <td class="num"><b>${t.P}</b></td><td class="num">${t.S || ""}</td><td class="num">${t.H || ""}</td><td class="num at-a">${t.A || ""}</td><td class="num">${t.L || ""}</td><td class="num">${t.late || ""}</td></tr>`; }).join("")}
    </tbody></table></div><div class="at-leg">${["present", "short", "half_day", "absent", "leave", "off", "holiday", "off_worked"].map((k) => `<span class="at-lg ${ST[k][2]}"><i></i>${h(ST[k][1])}</span>`).join("")}<span class="at-lg"><i class="late"></i>⏰ Late</span></div></div>
    ${lt ? teamBalCard(lt, data) : ""}
    ${isAdmin() ? `<div class="cols">
      <div class="card"><div class="card-h"><h3>🎉 ${L("Holidays", "Holidays")} ${h(A.m.slice(0, 4))}</h3></div><div class="card-b">
        <div class="row" style="gap:8px;flex-wrap:nowrap"><input class="input" type="date" id="hoD" style="max-width:170px"><input class="input" id="hoN" maxlength="80" placeholder="${h(L("jaise Diwali", "e.g. Diwali"))}"><button class="btn primary" id="hoAdd">+</button></div>
        <div class="at-hol">${(hol || []).map((x) => `<div><b>${h(dLabel(x.day, { day: "numeric", month: "short", weekday: "short" }))}</b><span>${h(x.name)}</span><button class="btn sm ghost icon" data-hdel="${x.day}" aria-label="Remove">✕</button></div>`).join("") || `<div class="mu">${L("Abhi koi holiday nahi daala", "No holidays added yet")}</div>`}</div></div></div>
      <div class="card"><div class="card-h"><h3>⚙️ ${L("Office ke rules", "Office rules")}</h3></div><div class="card-b"><div class="grid2">
        <div><label class="f">${L("Office shuru", "Office starts")}</label><input class="input" type="time" id="cfS" value="${h(cfg.start)}"></div>
        <div><label class="f">${L("Office khatam", "Office ends")}</label><input class="input" type="time" id="cfE" value="${h(cfg.end)}"></div>
        <div><label class="f">${L("Poora din (ghante)", "Full day (hours)")}</label><input class="input" type="number" step="0.25" min="4" max="12" id="cfF" value="${(cfg.full_min || 510) / 60}"></div>
        <div><label class="f">${L("Half day se kam (ghante)", "Half day below (hours)")}</label><input class="input" type="number" step="0.25" min="1" max="8" id="cfH" value="${(cfg.half_min || 255) / 60}"></div>
        <div><label class="f">${L("Late ki chhoot (min)", "Late grace (min)")}</label><input class="input" type="number" min="0" max="120" id="cfG" value="${cfg.grace_min ?? 15}"></div>
        <div><label class="f">${L("Saturday off", "Saturdays off")}</label><div class="chips">${[1, 2, 3, 4, 5].map((n) => `<label class="chip ${(cfg.sat_off || []).includes(n) ? "on" : ""}"><input type="checkbox" class="sr" data-sat="${n}" ${(cfg.sat_off || []).includes(n) ? "checked" : ""}>${n}${["st", "nd", "rd", "th", "th"][n - 1]}</label>`).join("")}</div></div></div>
        <label class="check" style="margin-top:8px"><input type="checkbox" id="cfSun" ${cfg.sun_off !== false ? "checked" : ""}> ${L("Har Sunday chhutti", "Every Sunday off")}</label>
        <div class="row" style="margin-top:10px"><button class="btn primary" id="cfSave">Save</button></div></div></div></div>` : ""}`;
  $$("[data-person]", box).forEach((b) => b.onclick = () => { A.user = b.dataset.person; A.tab = "me"; viewAttendance(el); });
  if (lt) { A.lv = { ...(A.lv || {}), cfg: lt.cfg }; wireTeamBal(box, el); }
  // "Apply for leave" / "Attendance ticket" on the Team tab → open them on my own page
  $$("[data-at]", el).forEach((b) => b.onclick = () => { A.tab = "me"; A.user = null; viewAttendance(el).then(() => $(`[data-at="${b.dataset.at}"]`, el)?.click()); });
  $$("[data-dec]", box).forEach((b) => b.onclick = () => decide(b.dataset.dec, el));
  $$("[data-sat]", box).forEach((x) => x.onchange = () => x.parentElement.classList.toggle("on", x.checked));
  $("#hoAdd", box)?.addEventListener("click", (e) => busy(e.target, async () => {
    const d = $("#hoD", box).value, n = $("#hoN", box).value.trim(); if (!d || !n) return toast(L("Date aur naam dono daalo", "Enter the date and the name"), true);
    const { error: er } = await sb.from("holidays").upsert({ day: d, name: n }); if (er) throw er; toast("🎉 " + L("Holiday add hua", "Holiday added")); viewAttendance(el);
  }));
  $$("[data-hdel]", box).forEach((x) => x.onclick = () => busy(x, async () => {
    if (!(await confirmBox(L("Ye holiday hatana hai?", "Remove this holiday?"), L("Haan, hatao", "Yes, remove"), { danger: true }))) return;
    const { error: er } = await sb.from("holidays").delete().eq("day", x.dataset.hdel); if (er) throw er; viewAttendance(el);
  }));
  $("#cfSave", box)?.addEventListener("click", (e) => busy(e.target, async () => {
    const v = { ...(st?.value || {}), start: $("#cfS", box).value || "09:30", end: $("#cfE", box).value || "18:00", full_min: Math.round(+$("#cfF", box).value * 60) || 510,
      half_min: Math.round(+$("#cfH", box).value * 60) || 255, grace_min: Math.max(0, +$("#cfG", box).value || 0), sat_off: $$("[data-sat]", box).filter((x) => x.checked).map((x) => +x.dataset.sat), sun_off: $("#cfSun", box).checked };
    if (v.half_min >= v.full_min) return toast(L("Half day ke ghante poore din se kam hone chahiye", "Half-day hours must be less than a full day"), true);
    if (!(await confirmBox(L("Naye rules sabke attendance pe lagu honge (purane din bhi isi hisaab se dikhenge). Save karna hai?", "The new rules apply to everyone's attendance (past days are shown by them too). Save?"), L("Haan, save", "Yes, save")))) return;
    const { error: er } = await sb.from("settings").upsert({ key: "attendance", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() }); if (er) throw er;
    toast(L("✔ Rules save", "✔ Rules saved")); viewAttendance(el);
  }));
}
function decide(spec, el) {
  const [k, id, yes] = spec.split(":"), ok = yes === "1";
  const m = modal({ title: ok ? `✓ ${L("Approve", "Approve")}` : `✕ ${L("Reject", "Reject")}`, body: `<label class="f">${L("Note (us bande ko dikhega, optional)", "Note (the person sees it, optional)")}</label><textarea class="input" id="dcN" rows="2" maxlength="300"></textarea>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn ${ok ? "primary" : "danger"}" id="dcGo">${ok ? L("Approve karo", "Approve") : L("Reject karo", "Reject")}</button>` });
  $("#dcGo", m).onclick = (e) => busy(e.target, async () => {
    const { data, error } = await sb.rpc(k === "leave" ? "leave_decide" : "att_decide", { p_id: +id, p_approve: ok, p_note: $("#dcN", m).value.trim() || null });
    if (error) throw error;
    closeModal(); toast(data?.ok ? (ok ? L("✅ Approve ho gaya — usko bata diya", "✅ Approved — they've been told") : L("Reject kiya — usko bata diya", "Rejected — they've been told")) : L("Ye ab pending nahi hai", "It's no longer pending"), !data?.ok); viewAttendance(el);
  });
}
