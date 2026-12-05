// =====================================================================
//  attendance.js · Attendance page (migration 112)
//   Me:   today (live hours vs 8h30), the month as a calendar (click a day), leave, attendance tickets
//   Team: (Admin / Director / IT Head; a team Manager his team) approvals, the team's month grid,
//         holidays and the office rules
//   Migration 121: Salary sheet (+ Excel), dashboard "Aaj office" card, late rule, morning reminder,
//         office location check (office internet IP / phone GPS)
//   Leave balance (migration 120): casual leave every month + comp-off (reward) — own card for everyone,
//         everyone's balances + policy + give comp-off for Admins
// =====================================================================
import { sb, S, h, ic, toast, modal, closeModal, confirmBox, busy, isAdmin, userName, num, loadScript, download } from "./core.js";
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
// HR = Admin for attendance only (approve leaves / tickets, payroll, holidays, office timings)
const attBoss = () => isAdmin() || S.me?.role === "hr";
const canTeam = () => attBoss() || (S.me?.role === "manager");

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
  outside:    ["📍", L("Office ke bahar se", "Outside the office"), "out"],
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

// ---------------------------------------------------------------- late rule: "2 late — the next one cuts ½ day"
function lateLine(past, cfg) {
  const ev = +cfg.late_every || 0, ded = +cfg.late_deduct || 0.5;
  if (!ev) return "";
  const n = past.filter((d) => d.late && !d.override_note && !d.leave_kind && !["off_worked", "off", "holiday"].includes(d.status)).length;
  if (!n) return "";
  const cut = Math.floor(n / ev) * ded, toNext = ev - (n % ev);
  return `<div class="at-lateln ${cut ? "bad" : toNext === 1 ? "warn" : ""}">⏰ ${h(L(`Is mahine ${n} baar late`, `Late ${n} time${n === 1 ? "" : "s"} this month`))}
    ${cut ? ` · <b>${h(L(`${dn(cut)} din katega`, `${dn(cut)} day${cut === 1 ? "" : "s"} deducted`))}</b>` : ""}
    <span class="mu"> · ${h(toNext === 1 ? L(`agla late = −${dn(ded)} din`, `the next late = −${dn(ded)} day`) : L(`har ${ev} late pe −${dn(ded)} din`, `every ${ev} lates = −${dn(ded)} day`))}</span></div>`;
}

// ---------------------------------------------------------------- dashboard: "Aaj office" — who's off / not in / late
export async function dashCard(box, pre) {
  if (!box) return;
  const { data: t, error } = await (pre || sb.rpc("att_today"));
  if (error || !t || !box.isConnected) return;
  const chip = (id, extra = "") => `<span class="da-c">${avatar(S.teamById.get(id), 22)}<span>${h(userName(id))}</span>${extra ? `<small>${extra}</small>` : ""}</span>`;
  const kindL = (x) => x.kind ? (x.kind === "wfh" ? "WFH" : KIND[x.kind]?.replace(/ \(.*\)/, "") || x.kind) : "";
  const leaveTxt = (x) => [kindL(x), x.half ? (x.half === "first" ? L("pehla half", "first half") : L("doosra half", "second half")) : "", x.to && x.to > t.day ? L(`${short(x.to)} tak`, `till ${short(x.to)}`) : ""].filter(Boolean).map(h).join(" · ");
  const late = (t.in || []).filter((x) => x.late), out = t.loc ? (t.in || []).filter((x) => !x.office) : [];
  const rows = [
    t.leave.length && `<div class="da-r"><b>🌴 ${L("Aaj chhutti pe", "On leave today")}</b><div>${t.leave.map((x) => chip(x.id, leaveTxt(x))).join("")}</div></div>`,
    t.boss && t.work && t.started && t.not_in?.length && `<div class="da-r"><b>🕙 ${L("Abhi tak nahi aaye", "Not in yet")}</b><div>${t.not_in.map((id) => chip(id)).join("")}</div></div>`,
    t.boss && late.length && `<div class="da-r"><b>⏰ ${L("Aaj late aaye", "Late today")}</b><div>${late.map((x) => chip(x.id, h(tm(x.at)))).join("")}</div></div>`,
    t.boss && out.length && `<div class="da-r"><b>📍 ${L("Office ke bahar se", "Outside the office")}</b><div>${out.map((x) => chip(x.id)).join("")}</div></div>`,
    t.week.length && `<div class="da-r"><b>📅 ${L("Agle 7 din chhutti", "Leave in the next 7 days")}</b><div>${t.week.map((x) => chip(x.id, h(short(x.from) + (x.to > x.from ? " – " + short(x.to) : "")) + (kindL(x) ? " · " + h(kindL(x)) : ""))).join("")}</div></div>`,
  ].filter(Boolean);
  if (!t.boss && !rows.length) return;
  const inN = (t.in || []).length;
  box.innerHTML = `<div class="card dash-att"><div class="card-h"><h3>🗓 ${L("Aaj office", "Today at the office")}</h3><span class="sp"></span><a href="#/attendance" class="mu">Attendance →</a></div><div class="card-b">
    ${t.boss ? `<div class="da-k">
      <div class="ok"><b>${num(inN)}<small>/${num(t.people)}</small></b><span>${L("aa gaye", "in")}</span></div>
      <div class="warn"><b>${num(late.length)}</b><span>${L("late", "late")}</span></div>
      <div class="lv"><b>${num(t.leave.length)}</b><span>${L("chhutti pe", "on leave")}</span></div>
      <div class="bad"><b>${t.work && t.started ? num(t.not_in?.length || 0) : "—"}</b><span>${L("abhi tak nahi aaye", "not in yet")}</span></div>
      ${t.loc ? `<div class="out"><b>${num(out.length)}</b><span>${L("office ke bahar se", "outside the office")}</span></div>` : ""}</div>` : ""}
    ${!t.work ? `<p class="mu" style="margin:6px 0 0">☕ ${L("Aaj office ki chhutti hai", "The office is off today")}</p>` : ""}
    ${rows.join("") || (t.work ? `<p class="mu" style="margin:8px 0 0">🎉 ${L("Aaj koi chhutti pe nahi", "Nobody is on leave today")}</p>` : "")}</div></div>`;
}

// ---------------------------------------------------------------- salary sheet (Admins)
const lopOf = (x, ev, ded) => { const late = ev ? Math.floor((+x.late || 0) / ev) * ded : 0;
  return { late, total: (+x.absent || 0) + 0.5 * (+x.half || 0) + (+x.outside || 0) + (+x.lwp || 0) + late }; };
// a card that opens like a dropdown: big header (icon, title, one-line summary, action, "View details" ⌄)
const fdOpen = (k) => { try { return localStorage.getItem("gn.fd." + k) === "1"; } catch { return false; } };
const foldHead = (ico, title, meta, act = "") => `<summary class="fd-sum"><span class="fd-ic">${ico}</span><span class="fd-tx"><b>${title}</b><small>${meta}</small></span>
  <span class="fd-r">${act}<span class="fd-tog"><span class="fd-l" data-c="${h(L("Details dekho", "View details"))}" data-o="${h(L("Band karo", "Hide"))}"></span><i></i></span></span></summary>`;
function wireFolds(box) {
  $$("details.fd[data-fd]", box).forEach((d) => d.addEventListener("toggle", () => { try { localStorage.setItem("gn.fd." + d.dataset.fd, d.open ? "1" : "0"); } catch { /* private mode */ } }));
  $$(".fd-sum button", box).forEach((b) => b.addEventListener("click", (e) => e.preventDefault()));   // a button in the header doesn't fold the card
}
function payCard(pay) {
  const ev = +pay.late_every || 0, ded = +pay.late_deduct || 0.5, loc = !!pay.cfg?.loc?.on, running = pay.today < addMonth(pay.month, 1) && pay.today >= pay.month;
  const ppl = pay.people || [], cut = ppl.filter((x) => lopOf(x, ev, ded).total > 0).length;
  const meta = `${ppl.length} ${L("log", "people")} · ${cut ? `<span class="fd-warn">${cut} ${L("ki salary kategi", "with deductions")}</span>` : L("kisi ki salary nahi kategi", "no deductions")}${running ? ` · ⏳ ${L("mahina chal raha hai", "month still running")}` : ""}`;
  return `<details class="card sec at-pay fd" data-fd="pay" ${fdOpen("pay") ? "open" : ""}>${foldHead("💰", `${L("Salary sheet", "Salary sheet")} — ${h(mLabel(pay.month))}`, meta, `<button type="button" class="btn sm primary" id="payXl">⬇ Excel</button>`)}
    ${running ? `<p class="at-pay-note">⏳ ${h(L("Mahina abhi chal raha hai — aage ke din abhi gine nahi gaye. Salary ke liye mahina khatam hone ke baad download karo.", "The month isn't over — the days ahead aren't counted yet. Download it for salary after the month ends."))}</p>` : ""}
    <div class="tbl-wrap"><table class="tbl pay-tbl"><thead><tr><th>${L("Naam", "Name")}</th><th class="num">Present</th><th class="num" title="${h(L("8h30 se kam — poora din gina", "Under 8h30 — counted as a full day"))}">Short</th><th class="num">${L("Half day", "Half day")}</th><th class="num">Absent</th>
      ${loc ? `<th class="num">${L("Bahar se", "Outside")}</th>` : ""}<th class="num">${L("Leave (paid)", "Leave (paid)")}</th><th class="num">LWP</th><th class="num">Late</th><th class="num">${L("Katega", "Deduction")}</th><th class="num">${L("Payable din", "Payable days")}</th></tr></thead><tbody>
      ${(pay.people || []).map((x) => { const lop = lopOf(x, ev, ded), u = S.teamById.get(x.id);
        return `<tr><td><button type="button" class="at-person" data-person="${x.id}">${avatar(u || { full_name: x.name }, 26)}<span>${h(x.name)}</span></button></td>
          <td class="num">${num(x.present)}</td><td class="num">${x.short || ""}</td><td class="num">${x.half || ""}</td><td class="num ${+x.absent ? "at-a" : ""}">${+x.absent ? dn(x.absent) : ""}</td>
          ${loc ? `<td class="num">${x.outside || ""}</td>` : ""}<td class="num">${+x.paid_leave ? dn(x.paid_leave) : ""}</td><td class="num">${+x.lwp ? dn(x.lwp) : ""}</td>
          <td class="num">${x.late || ""}${lop.late ? `<small class="pay-sub">−${dn(lop.late)}</small>` : ""}</td><td class="num">${lop.total ? `<b class="pay-cut">−${dn(lop.total)}</b>` : "—"}</td>
          <td class="num"><b>${dn(pay.days - lop.total)}</b><small class="pay-sub">/ ${pay.days}</small></td></tr>`; }).join("")}
    </tbody></table></div>
    <p class="mu at-pay-rule">${h(L(`Katega = absent + ½ × half day + LWP${loc ? " + office ke bahar wale din" : ""}${ev ? ` + late rule (har ${ev} late = ${dn(ded)} din)` : ""}. Short (8h30 se kam) aur paid leave poore din gine. Week off / holiday paid.`,
      `Deduction = absent + ½ × half days + LWP${loc ? " + days outside the office" : ""}${ev ? ` + late rule (every ${ev} lates = ${dn(ded)} day)` : ""}. Short days (under 8h30) and paid leave count as full days. Week offs / holidays are paid.`))}</p></details>`;
}
const CODE_FILL = { P: "DCFCE7", S: "FEF3C7", H: "FFEDD5", A: "FEE2E2", OUT: "FCE7F3", L: "DBEAFE", "½L": "DBEAFE", LWP: "FECACA", "½LWP": "FECACA", W: "CFFAFE", O: "F1F5F9", HO: "F3E8FF", OW: "D1FAE5" };
async function payExcel(pay) {
  await loadScript("xlsx-style.min.js");
  const X = window.XLSX; if (!X?.utils) throw new Error("Excel library did not load");
  const ev = +pay.late_every || 0, ded = +pay.late_deduct || 0.5, loc = !!pay.cfg?.loc?.on;
  const HEAD = { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: "0F766E" } }, alignment: { vertical: "center", horizontal: "center", wrapText: true },
    border: { bottom: { style: "thin", color: { rgb: "D7DEE6" } } } };
  const TITLE = { font: { bold: true, sz: 14, color: { rgb: "0F766E" } } };
  const style = (ws, r, c, st) => { const a = X.utils.encode_cell({ r, c }); if (ws[a]) ws[a].s = st; };
  // sheet 1 — the salary sheet
  const cols = ["Name", "Team", "Role", "Days in month", "Week offs + holidays", "Present", "Short (under 8h30)", "Half days", "Absent", ...(loc ? ["Outside office"] : []),
    "Paid leave", "LWP (unpaid)", "WFH", "Worked on a day off", "Late", "Late deduction", "Total deduction", "Payable days", "Casual leave left", "Comp-off left"];
  const rows = (pay.people || []).map((x) => { const lop = lopOf(x, ev, ded);
    return [x.name, x.team || "", x.role || "", pay.days, +x.off || 0, +x.present || 0, +x.short || 0, +x.half || 0, +x.absent || 0, ...(loc ? [+x.outside || 0] : []),
      +x.paid_leave || 0, +x.lwp || 0, +x.wfh || 0, +x.off_worked || 0, +x.late || 0, lop.late, lop.total, pay.days - lop.total, +x.bal?.casual || 0, +x.bal?.compoff || 0]; });
  const running = pay.today < addMonth(pay.month, 1) && pay.today >= pay.month;
  const aoa = [[`Attendance & salary sheet — ${mLabel(pay.month)}`], [running ? `Month not over yet (made on ${pay.today}) — days ahead are not counted.` : `Made on ${pay.today}`], [], cols, ...rows];
  const ws = X.utils.aoa_to_sheet(aoa);
  ws["!cols"] = cols.map((c, i) => ({ wch: i === 0 ? 24 : i < 3 ? 14 : Math.max(9, Math.min(16, c.length + 2)) }));
  ws["!rows"] = [{ hpt: 22 }, {}, {}, { hpt: 32 }];
  ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: cols.length - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: cols.length - 1 } }];
  ws["!autofilter"] = { ref: X.utils.encode_range({ s: { r: 3, c: 0 }, e: { r: 3 + rows.length, c: cols.length - 1 } }) };
  ws["!freeze"] = { xSplit: 1, ySplit: 4 };
  style(ws, 0, 0, TITLE); style(ws, 1, 0, { font: { italic: true, color: { rgb: running ? "B45309" : "64748B" } } });
  cols.forEach((_, c) => style(ws, 3, c, HEAD));
  const pc = cols.indexOf("Payable days"), tc = cols.indexOf("Total deduction");
  rows.forEach((_, i) => { const r = 4 + i;
    cols.forEach((__, c) => style(ws, r, c, { fill: i % 2 ? { fgColor: { rgb: "F7F9FB" } } : undefined, alignment: { horizontal: c < 3 ? "left" : "center" },
      font: c === pc ? { bold: true, color: { rgb: "0F766E" } } : c === tc && rows[i][c] ? { bold: true, color: { rgb: "DC2626" } } : undefined })); });
  // sheet 2 — day by day
  const days = Array.from({ length: pay.days }, (_, i) => i + 1);
  const dow = days.map((d) => "MTWTFSS"[(new Date(pay.month.slice(0, 8) + String(d).padStart(2, "0") + "T00:00:00").getDay() + 6) % 7]);
  const g = [[`Day by day — ${mLabel(pay.month)}`], [], ["Name", ...days], ["", ...dow], ...(pay.people || []).map((x) => [x.name, ...(x.codes || [])])];
  const ws2 = X.utils.aoa_to_sheet(g);
  ws2["!cols"] = [{ wch: 24 }, ...days.map(() => ({ wch: 5 }))];
  ws2["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 12 } }]; ws2["!freeze"] = { xSplit: 1, ySplit: 4 };
  style(ws2, 0, 0, TITLE);
  [2, 3].forEach((r) => g[r].forEach((_, c) => style(ws2, r, c, HEAD)));
  (pay.people || []).forEach((x, i) => (x.codes || []).forEach((code, j) => {
    const k = String(code).replace("*", "");
    style(ws2, 4 + i, j + 1, { alignment: { horizontal: "center" }, fill: CODE_FILL[k] ? { fgColor: { rgb: CODE_FILL[k] } } : undefined, font: code.includes("*") ? { bold: true, color: { rgb: "B45309" } } : undefined });
  }));
  // sheet 3 — what the codes and numbers mean
  const leg = [["Codes & rules"], [], ["P", "Present (full day)"], ["S", "Short — under the full-day hours, counted as a full day"], ["H", "Half day (½ deducted)"], ["A", "Absent (1 deducted)"],
    ...(loc ? [["OUT", "Opened the CRM only from outside the office (1 deducted unless an Admin approved a ticket)"]] : []),
    ["L / ½L", "Paid leave (casual / comp-off / sick / earned)"], ["LWP / ½LWP", "Leave without pay (deducted)"], ["W", "Work from home (paid)"], ["O", "Week off"], ["HO", "Holiday"], ["OW", "Worked on a day off"],
    ["*", "Late that day" + (ev ? ` — every ${ev} lates in a month = ${dn(ded)} day deducted` : "")], [],
    ["Office hours", `${pay.cfg.start}–${pay.cfg.end}, full day ${hm(pay.cfg.full_min)}, half day under ${hm(pay.cfg.half_min)}, late after ${pay.cfg.start} + ${pay.cfg.grace_min} min`],
    ["Payable days", "Days in month − absent − ½ × half days − LWP" + (loc ? " − outside-office days" : "") + (ev ? " − late deduction" : "")]];
  const ws3 = X.utils.aoa_to_sheet(leg); ws3["!cols"] = [{ wch: 14 }, { wch: 90 }]; style(ws3, 0, 0, TITLE);
  leg.forEach((r, i) => { if (CODE_FILL[r[0]] || CODE_FILL[String(r[0]).split(" ")[0]]) style(ws3, i, 0, { font: { bold: true }, fill: { fgColor: { rgb: CODE_FILL[r[0]] || CODE_FILL[String(r[0]).split(" ")[0]] } }, alignment: { horizontal: "center" } }); });
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, "Salary sheet"); X.utils.book_append_sheet(wb, ws2, "Day by day"); X.utils.book_append_sheet(wb, ws3, "Codes & rules");
  const buf = X.write(wb, { type: "array", bookType: "xlsx", compression: true, cellStyles: true });
  download(`Salary-sheet-${pay.month.slice(0, 7)}.xlsx`, buf, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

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
      ${!own && attBoss() ? `<button class="btn sm" data-give="${A.user}:casual">± ${L("Casual badlo", "Adjust casual")}</button><button class="btn sm primary" data-give="${A.user}:compoff">🎁 ${L("Comp-off do", "Give comp-off")}</button>` : ""}
      <button class="btn sm ghost" id="lbHist" aria-expanded="false">📜 ${L("History", "History")}</button></div>
    <div class="card-b"><div class="lb-tiles">
      <div class="lb-t cas"><span class="lb-ic">🌴</span><div class="lb-v"><b>${dn(b.casual)}</b><small>${dayW(b.casual)}</small></div><span class="lb-l">${L("Casual leave bachi", "Casual leave left")}</span><span class="lb-s">+${dn(c.casual_per_month)} ${L("har mahine", "every month")} · ${h(CARRY[c.carry] || "")}</span></div>
      <div class="lb-t co"><span class="lb-ic">🎁</span><div class="lb-v"><b>${dn(b.compoff)}</b><small>${dayW(b.compoff)}</small></div><span class="lb-l">${L("Comp-off bacha", "Comp-off left")}</span><span class="lb-s">${h(exp)}</span></div>
      <div class="lb-t used"><span class="lb-ic">📅</span><div class="lb-v"><b>${dn(+b.used_casual + +b.used_compoff)}</b><small>${dayW(+b.used_casual + +b.used_compoff)}</small></div><span class="lb-l">${L("Is saal li", "Taken this year")}</span><span class="lb-s">Casual ${dn(b.used_casual)} · Comp-off ${dn(b.used_compoff)}</span></div></div>
      ${pend ? `<p class="lb-pend">⏳ ${h([+b.pending_casual ? `Casual ${dn(b.pending_casual)}` : "", +b.pending_compoff ? `Comp-off ${dn(b.pending_compoff)}` : ""].filter(Boolean).join(" · "))} ${h(L("din pending — approve hote hi balance se katega", "pending — taken from the balance when approved"))}</p>` : ""}
      <div class="lb-hist" id="lbList" hidden>${ledgerList(lv.ledger, !own && attBoss())}</div></div></div>`;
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
  const td = todayIso(), c = lt.cfg || {}, adm = attBoss();
  const worked = new Map((lt.people || []).map((p) => [p.id, new Set(p.worked || [])]));
  const sug = adm ? (att.people || []).flatMap((p) => p.days.filter((d) => d.s === "off_worked" && d.d <= td && !worked.get(p.id)?.has(d.d)).map((d) => ({ id: p.id, d: d.d }))) : [];
  const ppl = lt.people || [], pendN = ppl.filter((p) => (+p.bal?.pending_casual || 0) + (+p.bal?.pending_compoff || 0) > 0).length;
  const lmeta = `${ppl.length} ${L("log", "people")}${pendN ? ` · <span class="fd-warn">${pendN} ${L("pending", "pending")}</span>` : ""}${sug.length ? ` · 💪 ${sug.length} ${L("comp-off sujhav", "comp-off to check")}` : ""}`;
  return `<details class="card sec at-lbt fd" id="lbFold" data-fd="leave" ${fdOpen("leave") ? "open" : ""}>${foldHead("🌴", `Leave balance — ${L("sabka", "everyone")}`, lmeta, adm ? `<button type="button" class="btn sm primary" data-give=":compoff">🎁 ${L("Comp-off do", "Give comp-off")}</button>` : "")}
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
        <div class="row" style="margin-top:10px"><button class="btn primary" id="lpSave">Save</button></div></details>` : ""}</div></details>`;
}
function wireTeamBal(box, el) {
  $$("[data-give]", box).forEach((b) => b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const [u, k, wd] = b.dataset.give.split(":"); giveForm({ user: u || null, kind: k, work_day: wd }, el); });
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
      ${canTeam() ? `<div class="qtabs at-tabs" role="tablist"><button class="qtab ${A.tab === "me" ? "on" : ""}" data-at-tab="me" role="tab" aria-selected="${A.tab === "me"}">${ic("calendar")}${L("Mera attendance", "My attendance")}</button><button class="qtab ${A.tab === "team" ? "on" : ""}" data-at-tab="team" role="tab" aria-selected="${A.tab === "team"}">${ic("users")}Team<span class="qtab-n" id="atPend"></span></button></div>` : ""}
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
  const mine = !A.user || A.user === S.me.id;
  const [{ data, error }, { data: lv }, { data: pr }] = await Promise.all([sb.rpc("attendance_month", { p_user: A.user, p_month: A.m }), sb.rpc("my_leave", { p_user: A.user }),
    mine ? sb.from("attendance").select("punched_out_at").eq("user_id", S.me.id).eq("day", todayIso()).maybeSingle() : Promise.resolve({ data: null })]);
  if (error) throw error;
  if (lv && (!A.user || A.user === S.me.id)) A.lv = lv;
  const box = $("#atBody", el); if (!box) return;
  const cfg = data.cfg, days = data.days || [], td = todayIso(), who = A.user && A.user !== S.me.id ? S.teamById.get(A.user) : S.me;
  const T = days.find((d) => d.day === td);
  if (T) T.out = mine ? pr?.punched_out_at || null : null;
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
      ${(() => { const sh = cnt("short"), hd = cnt("half_day"), sub = [sh ? `${num(sh)} ${L("short", "short")}` : "", hd ? `${num(hd)} ${L("half day", "half day")}` : ""].filter(Boolean).join(" · ");
        return `<div class="at-chip ok"><b>${num(cnt("present", "off_worked"))}</b><span>${h(ST.present[1].replace(/ \(.*\)/, ""))}</span>${sub ? `<small class="at-sub">+ ${sub}</small>` : ""}</div>`; })()}
      <div class="at-chip abs"><b>${num(cnt("absent"))}</b><span>${h(ST.absent[1].replace(/ \(.*\)/, ""))}</span></div>
      <div class="at-chip leave"><b>${num(cnt("leave", "half_leave", "wfh"))}</b><span>${h(ST.leave[1].replace(/ \(.*\)/, ""))}</span></div>
      <div class="at-chip"><b>${num(past.filter((d) => d.late).length)}</b><span>⏰ ${L("Late", "Late")}</span></div>
      <div class="at-chip" title="${h(L("Office mein kul", "Total in office") + ": " + hm(totalMin))}"><b>${avgIn != null ? `${String(Math.floor(avgIn / 60) % 12 || 12).padStart(2, "0")}:${String(avgIn % 60).padStart(2, "0")}` : "—"}</b><span>${L("Avg login", "Avg login")}</span></div></div>
    ${lateLine(past, cfg)}
    ${lv ? balCard(lv, !A.user || A.user === S.me.id) : ""}
    <div class="card at-cal"><div class="at-wk">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<span>${d}</span>`).join("")}</div>
      <div class="at-grid">${'<span class="at-pad"></span>'.repeat(startPad)}${days.map((d) => { const x = ST[d.status] || ST.upcoming, n = +d.day.slice(8);
        return `<button type="button" class="at-day ${x[2]} ${d.day === td ? "is-today" : ""}" data-day="${d.day}" title="${h(dLabel(d.day) + " · " + (x[1] || ""))}">
          <span class="at-n">${n}</span>${d.late ? `<span class="at-late" title="Late">⏰</span>` : ""}${d.req_status ? `<span class="at-tk ${d.req_status}" title="Ticket">🎫</span>` : ""}
          ${d.first_seen && !["leave", "wfh"].includes(d.status) ? `<span class="at-in"><span class="t-l">${tm(d.first_seen)}</span><span class="t-s">${tm(d.first_seen).replace(/\u00a0?[ap]m$/i, "").replace(/^0/, "")}</span></span><span class="at-h">${hm(d.span_min)}</span>` : `<span class="at-lbl">${x[0]} ${h(d.holiday || (["off", "leave", "half_leave", "wfh", "absent"].includes(d.status) ? x[1] : ""))}</span>`}
          ${d.first_seen && d.span_min != null && !["today", "leave", "wfh"].includes(d.status) ? `<i class="at-bar" style="--p:${Math.min(100, Math.round(d.span_min / full * 100))}%"></i>` : ""}</button>`; }).join("")}</div>
      <div class="at-leg">${["present", "short", "half_day", "absent", "leave", "wfh", "off", "holiday", "off_worked", ...(cfg.loc?.on ? ["outside"] : [])].map((k) => `<span class="at-lg ${ST[k][2]}"><i></i>${h(ST[k][1])}</span>`).join("")}</div></div>
    <div class="cols at-req">
      <div class="card"><div class="card-h"><h3>🌴 ${L("Meri leaves", "My leaves")}</h3></div><div class="card-b">${reqList(data.leaves, "leave")}</div></div>
      <div class="card"><div class="card-h"><h3>🎫 ${L("Attendance tickets", "Attendance tickets")}</h3></div><div class="card-b">${reqList(data.tickets, "ticket")}</div></div></div>
    <p class="mu at-rule">ℹ️ ${h(L(`Office ${cfg.start}–${cfg.end} · poora din = ${hm(full)} office mein (pehli baar CRM khola → aakhri baar dikhe) · ${cfg.start} + ${cfg.grace_min} min ke baad = late · ${hm(cfg.half_min)} se kam = half day · beech mein = “Short” (half day nahi) — ticket raise karo, Admin decide karega. Har Sunday + ${(cfg.sat_off || []).map((n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th")).join(" & ")} Saturday chhutti.`,
      `Office ${cfg.start}–${cfg.end} · a full day = ${hm(full)} in office (first CRM open → last seen) · after ${cfg.start} + ${cfg.grace_min} min = late · under ${hm(cfg.half_min)} = half day · in between = “Short” (not a half day) — raise a ticket and an Admin decides. Every Sunday + ${(cfg.sat_off || []).map((n) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th")).join(" & ")} Saturday off.`))}</p>`;
  $("#atBack", box)?.addEventListener("click", () => { A.user = null; A.tab = "team"; viewAttendance(el); });
  $$("[data-day]", box).forEach((b) => b.onclick = () => dayModal(days.find((d) => d.day === b.dataset.day), data, el));
  wireReqs(box, el); wireBal(box, el);
  $$("[data-at]", el).forEach((b) => b.onclick = () => b.dataset.at === "leave" ? leaveForm(data, el) : ticketForm(null, data, el));
  if (T && !A.user && T.first_seen && !T.out) liveTick(box, T, cfg);
  $("#atPunch", box)?.addEventListener("click", (e) => punch(e.currentTarget, T, cfg, el));
  if (canTeam()) sb.rpc("attendance_team", { p_month: A.m }).then(({ data: t }) => { const n = (t?.pending?.leaves?.length || 0) + (t?.pending?.tickets?.length || 0); const b = $("#atPend", el); if (b && n) { b.textContent = n; b.classList.add("on"); } }, () => {});
}

function todayCard(T, cfg) {
  const full = cfg.full_min || 510;
  return `<div class="card at-today"><div class="at-ring ${T.out && T.span_min >= full ? "done" : ""}" id="atRing" style="--p:${T.out ? Math.min(100, Math.round((T.span_min || 0) / full * 100)) : 0}"><div><b id="atWorked">${T.first_seen ? hm(T.span_min) : "—"}</b><span>/ ${hm(full)}</span></div></div>
    <div class="at-tdm"><div class="at-tdt at-tdh"><span>${T.first_seen ? `${L("Aaj", "Today")} · ${T.late ? `<span class="at-pill short">⏰ Late</span>` : `<span class="at-pill ok">✅ ${L("Time pe aaye", "On time")}</span>`}` : pill(T.status)}</span>
        ${T.first_seen ? (T.out ? `<span class="at-outd">✓ ${L("Punch out ho gaya", "Punched out")} · ${tm(T.out)}</span>`
          : `<button type="button" class="btn at-punch" id="atPunch">${ic("power")}${L("Punch out", "Punch out")}</button>`) : ""}</div>
      <div class="at-tdr"><div><span>${L("Aaye", "In")}</span><b>${tm(T.first_seen)}</b></div><div><span>${T.out ? L("Punch out", "Punched out") : L("Abhi tak", "Last seen")}</span><b id="atLast">${tm(T.out || T.last_seen)}</b></div>
        <div><span>${L("Poora din hoga", "Full day at")}</span><b>${T.first_seen ? tm(new Date(new Date(T.first_seen).getTime() + full * 60e3)) : cfg.end}</b></div>
        <div><span>${L("CRM active", "CRM active")}</span><b>${hm(T.active_min)}</b></div></div>
      ${cfg.loc?.on ? (T.office_at ? `<div class="at-loc ok">📍 ${h(L(`Office se — ${tm(T.office_at)} (${T.office_how === "gps" ? "GPS" : "office internet"})`, `In the office — ${tm(T.office_at)} (${T.office_how === "gps" ? "GPS" : "office internet"})`))}</div>`
        : T.first_seen ? `<div class="at-loc bad">📍 ${h(L("Abhi office ke bahar se khula hai. Office pahunch ke CRM kholo (office ka Wi-Fi ya phone ka location on). Bahar ka kaam hai toh baad mein ticket raise karo.", "Opened from outside the office. Open the CRM once you're in (office Wi-Fi, or phone location on). Field work? Raise a ticket later."))}</div>` : "") : ""}
      <div class="mu" style="font-size:12px">${h(L("Jaate waqt Punch out dabao. Bhool gaye toh CRM aakhri baar jab khula tha wahi out time maana jayega. Kaam bahar se kiya toh baad mein ticket raise karo.", "Press Punch out when you leave. Forgot? The last time the CRM was open counts as your out time. Worked from outside? Raise a ticket later."))}</div></div></div>`;
}
// Punch out: once a day. It fixes today's out time; the CRM staying open later doesn't move it. (Punch in = the first CRM open of the day.)
async function punch(btn, T, cfg, el) {
  const full = cfg.full_min || 510, min = T?.first_seen ? Math.max(0, Math.round((Date.now() - new Date(T.first_seen).getTime()) / 60e3)) : 0;
  const short = min < full, half = min < (cfg.half_min || 270);
  const msg = (short ? L(`Abhi sirf ${hm(min)} hue hain (poora din ${hm(full)}). Aaj ${half ? "half day" : "short"} ginega. `, `Only ${hm(min)} so far (a full day is ${hm(full)}). Today counts as ${half ? "a half day" : "short"}. `) : L(`Aaj ${hm(min)} hue. `, `${hm(min)} today. `))
    + L(`Punch out sirf ek baar hota hai — uske baad aaj ka out time ${tm(new Date())} hi rahega.`, `You can punch out only once — today's out time will stay ${tm(new Date())}.`);
  if (!(await confirmBox(msg, L("Haan, punch out", "Yes, punch out"), { title: L("Punch out karna hai?", "Punch out now?"), icon: "⏻", danger: short }))) return;
  await busy(btn, async () => {
    const { error } = await sb.rpc("att_punch", { p_out: true });
    if (error) throw error;
    toast(L(`👋 Punch out ho gaya — ${tm(new Date())}`, `👋 Punched out — ${tm(new Date())}`));
    viewAttendance(el);
  });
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
  // the 8h30 bar: today it runs from the first CRM open till now
  const full = data.cfg.full_min || 510, span = d.status === "today" && d.first_seen ? Math.max(0, Math.round((Date.now() - new Date(d.first_seen).getTime()) / 60e3)) : d.span_min;
  const m = modal({ title: `📅 ${dLabel(d.day, { weekday: "long", day: "numeric", month: "long" })}`, body: `
    <div class="at-dm">${pill(d.status)}${d.late ? ` <span class="at-pill short">⏰ Late</span>` : ""}${d.holiday ? ` <span class="at-pill hol">🎉 ${h(d.holiday)}</span>` : ""}</div>
    <div class="at-dg"><div><span>${L("Punch in", "Punch in")}</span><b>${tm(d.first_seen)}</b></div>
      <div><span>${L("Punch out", "Punch out")}</span><b id="dmOut">—</b></div>
      <div><span>${L("Aakhri baar CRM", "Last seen")}</span><b>${tm(d.last_seen)}</b></div>
      <div><span>${L("CRM active", "CRM active")}</span><b>${hm(d.active_min)}</b></div></div>
    ${span != null && !["leave", "wfh"].includes(d.status) ? `<div class="at-meter"><i style="width:${Math.min(100, Math.round(span / full * 100))}%"></i><span>${hm(span)} / ${hm(full)}</span></div>` : ""}
    ${d.status === "leave" && d.first_seen ? `<p class="mu" style="font-size:12.5px">ℹ️ ${h(L(`Is din leave thi — phir bhi CRM ${tm(d.first_seen)} se ${tm(d.last_seen)} tak khula tha. Attendance mein leave hi gini jayegi.`, `This was a leave day — the CRM was still open from ${tm(d.first_seen)} to ${tm(d.last_seen)}. The day counts as leave.`))}</p>` : ""}
    ${d.leave_kind ? `<p>🌴 ${h(KIND[d.leave_kind] || d.leave_kind)}${d.leave_half ? ` · ${d.leave_half === "first" ? L("pehla half", "first half") : L("doosra half", "second half")}` : ""}</p>` : ""}
    ${d.override_note ? `<p class="mu">🛠 ${L("Theek kiya gaya", "Corrected")}: ${h(d.override_note)}</p>` : ""}
    ${data.cfg.loc?.on && d.first_seen && !d.office_at && !["leave", "wfh", "off", "holiday"].includes(d.status) && (!data.cfg.loc.since || d.day >= data.cfg.loc.since) ? `<p class="at-loc bad">📍 ${h(L("Office ke bahar se khola", "Opened from outside the office"))}</p>` : ""}
    ${d.status === "outside" ? `<p class="mu" style="font-size:12.5px">📍 ${h(L("Ye din tab tak nahi gina jayega jab tak Admin ticket approve na kare. Client visit / field work tha toh ticket raise karo.", "This day doesn't count until an Admin approves a ticket. Was it a client visit / field work? Raise a ticket."))}</p>` : ""}
    ${d.req_status ? `<p>🎫 ${L("Ticket", "Ticket")}: ${reqPill(d.req_status)}</p>` : ""}
    ${d.status === "short" ? `<p class="mu" style="font-size:12.5px">⏳ ${h(L("Short = 8h30 se kam, par half day nahi. Bahar / ghar se kaam kiya tha toh ticket raise karo.", "Short = under 8h30, but not a half day. Worked from outside / home? Raise a ticket."))}</p>` : ""}`,
    foot: `${canLeave ? `<button class="btn" id="dmLeave">🌴 ${L("Is din leave lo", "Leave on this day")}</button>` : ""}${canTicket ? `<button class="btn primary" id="dmTicket">🎫 ${L("Ticket raise karo", "Raise a ticket")}</button>` : ""}<button class="btn" data-close>${L("Band karo", "Close")}</button>` });
  if (d.first_seen) sb.from("attendance").select("punched_out_at").eq("user_id", A.user || S.me.id).eq("day", d.day).maybeSingle()
    .then(({ data: r }) => { const b = $("#dmOut", m); if (b && r?.punched_out_at) b.textContent = tm(r.punched_out_at); });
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
  const [{ data, error }, { data: lt }, { data: pay }, { data: hol }, { data: st }, done] = await Promise.all([
    sb.rpc("attendance_team", { p_month: A.m }), sb.rpc("leave_team").then((r) => r, () => ({ data: null })),
    attBoss() ? sb.rpc("att_payroll", { p_month: A.m }).then((r) => r, () => ({ data: null })) : Promise.resolve({ data: null }), sb.from("holidays").select("*").gte("day", A.m.slice(0, 4) + "-01-01").order("day"),
    sb.from("settings").select("value").eq("key", "attendance").maybeSingle(), doneLoad()]);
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
          ${attBoss() ? `<div class="at-apb"><button class="btn sm" data-dec="leave:${r.id}:0">✕ ${L("Reject", "Reject")}</button><button class="btn sm primary" data-dec="leave:${r.id}:1">✓ ${L("Approve", "Approve")}</button></div>` : reqPill("pending")}</div>`).join("")}
      ${(P.tickets || []).map((r) => `<div class="at-ap">${avatar(S.teamById.get(r.user_id), 34)}<div class="at-apm"><b>${h(userName(r.user_id))}</b> · 🎫 ${h(dLabel(r.day))}
          <div>${h(ISSUE[r.issue] || r.issue)}${r.in_time ? ` · ${h(r.in_time.slice(0, 5))}` : ""}${r.out_time ? ` – ${h(r.out_time.slice(0, 5))}` : ""} · ${r.want === "half_day" ? "🌓 Half day" : "✅ " + L("Poora din", "Full day")}</div><div class="mu">“${h(r.reason)}”</div></div>
          ${attBoss() ? `<div class="at-apb"><button class="btn sm" data-dec="ticket:${r.id}:0">✕ ${L("Reject", "Reject")}</button><button class="btn sm primary" data-dec="ticket:${r.id}:1">✓ ${L("Approve", "Approve")}</button></div>` : reqPill("pending")}</div>`).join("")}
    </div></div>` : ""}
    <div class="card at-team"><div class="tbl-wrap"><table class="tbl at-tt"><thead><tr><th>${L("Naam", "Name")}</th>${Array.from({ length: nDays }, (_, i) => { const d = people[0].days[i].d; return `<th class="${d === td ? "is-today" : ""}">${+d.slice(8)}<small>${"MTWTFSS"[(new Date(d + "T00:00:00").getDay() + 6) % 7]}</small></th>`; }).join("")}
        <th title="Present">P</th><th title="Short">S</th><th title="Half day">H</th><th title="Absent">A</th><th title="Leave">L</th><th title="Late">⏰</th></tr></thead><tbody>
      ${people.map((p) => { const u = S.teamById.get(p.id), t = tally(p.days.filter((d) => d.d <= td));
        return `<tr><td><button type="button" class="at-person" data-person="${p.id}">${avatar(u, 26)}<span>${h(u?.full_name || "—")}</span></button></td>
          ${p.days.map((d) => `<td><span class="at-dot ${(ST[d.s] || ST.upcoming)[2]} ${d.late ? "late" : ""}" title="${h(dLabel(d.d) + " · " + ((ST[d.s] || [])[1] || "") + (d.in ? " · " + tm(d.in) + " · " + hm(d.span) : ""))}"></span></td>`).join("")}
          <td class="num"><b>${t.P}</b></td><td class="num">${t.S || ""}</td><td class="num">${t.H || ""}</td><td class="num at-a">${t.A || ""}</td><td class="num">${t.L || ""}</td><td class="num">${t.late || ""}</td></tr>`; }).join("")}
    </tbody></table></div><div class="at-leg">${["present", "short", "half_day", "absent", "leave", "off", "holiday", "off_worked", ...(cfg.loc?.on ? ["outside"] : [])].map((k) => `<span class="at-lg ${ST[k][2]}"><i></i>${h(ST[k][1])}</span>`).join("")}<span class="at-lg"><i class="late"></i>⏰ Late</span></div></div>
    ${pay ? payCard(pay) : ""}
    ${lt ? teamBalCard(lt, data) : ""}
    ${doneCard(done)}
    ${attBoss() ? `
      <div class="card at-holc"><div class="card-h"><h3>🎉 ${L("Holidays", "Holidays")} ${h(A.m.slice(0, 4))}</h3></div><div class="card-b">
        <div class="row" style="gap:8px;flex-wrap:nowrap"><input class="input" type="date" id="hoD" style="max-width:170px"><input class="input" id="hoN" maxlength="80" placeholder="${h(L("jaise Diwali", "e.g. Diwali"))}"><button class="btn primary" id="hoAdd">+</button></div>
        <div class="at-hol">${(hol || []).map((x) => `<div><b>${h(dLabel(x.day, { day: "numeric", month: "short", weekday: "short" }))}</b><span>${h(x.name)}</span><button class="btn sm ghost icon" data-hdel="${x.day}" aria-label="Remove">✕</button></div>`).join("") || `<div class="mu">${L("Abhi koi holiday nahi daala", "No holidays added yet")}</div>`}</div></div></div>
      <details class="card at-rules" ${A.rulesOpen ? "open" : ""}><summary class="card-h"><h3>⚙️ ${L("Office ke rules", "Office rules")}</h3><span class="mu at-rsum">${h(rulesLine(cfg))}</span><span class="sp"></span><span class="btn sm at-redit">${A.rulesOpen ? L("Band karo", "Close") : "✏️ " + L("Badlo", "Edit")}</span></summary>
      <div class="card-b"><div class="at-rgrid"><div class="at-rc"><div class="grid2">
        <div><label class="f">${L("Office shuru", "Office starts")}</label><input class="input" type="time" id="cfS" value="${h(cfg.start)}"></div>
        <div><label class="f">${L("Office khatam", "Office ends")}</label><input class="input" type="time" id="cfE" value="${h(cfg.end)}"></div>
        <div><label class="f">${L("Poora din (ghante)", "Full day (hours)")}</label><input class="input" type="number" step="0.25" min="4" max="12" id="cfF" value="${(cfg.full_min || 510) / 60}"></div>
        <div><label class="f">${L("Half day se kam (ghante)", "Half day below (hours)")}</label><input class="input" type="number" step="0.25" min="1" max="8" id="cfH" value="${(cfg.half_min || 255) / 60}"></div>
        <div><label class="f">${L("Late ki chhoot (min)", "Late grace (min)")}</label><input class="input" type="number" min="0" max="120" id="cfG" value="${cfg.grace_min ?? 15}"></div>
        <div><label class="f">${L("Saturday off", "Saturdays off")}</label><div class="chips">${[1, 2, 3, 4, 5].map((n) => `<label class="chip ${(cfg.sat_off || []).includes(n) ? "on" : ""}"><input type="checkbox" class="sr" data-sat="${n}" ${(cfg.sat_off || []).includes(n) ? "checked" : ""}>${n}${["st", "nd", "rd", "th", "th"][n - 1]}</label>`).join("")}</div></div></div>
        <label class="check" style="margin-top:8px"><input type="checkbox" id="cfSun" ${cfg.sun_off !== false ? "checked" : ""}> ${L("Har Sunday chhutti", "Every Sunday off")}</label>
        </div><div class="at-rc"><div class="cf-sec"><b>⏰ ${L("Late ka rule", "Late rule")}</b><div class="grid2">
          <div><label class="f">${L("Kitne late pe katega (0 = band)", "Deduct after how many lates (0 = off)")}</label><input class="input" type="number" min="0" max="10" id="cfLe" value="${+cfg.late_every || 0}"></div>
          <div><label class="f">${L("Kitna katega", "How much is deducted")}</label><select class="input" id="cfLd"><option value="0.5" ${+cfg.late_deduct !== 1 ? "selected" : ""}>${L("½ din", "½ day")}</option><option value="1" ${+cfg.late_deduct === 1 ? "selected" : ""}>${L("1 din", "1 day")}</option></select></div></div></div>
        <div class="cf-sec"><b>🔔 ${L("Subah ka reminder", "Morning reminder")}</b>
          <label class="check"><input type="checkbox" id="cfRm" ${cfg.remind?.on !== false ? "checked" : ""}> ${L("Is time tak CRM nahi khola toh phone pe reminder, aur Admins ko list", "CRM not opened by this time → a reminder on their phone, and the list to Admins")}</label>
          <div class="grid2"><div><label class="f">${L("Kab", "When")}</label><input class="input" type="time" id="cfRmAt" value="${h(cfg.remind?.at || "10:00")}"></div></div></div>
        </div><div class="at-rc"><div class="cf-sec"><b>📍 ${L("Sirf office se attendance", "Attendance only from the office")}</b>
          <label class="check"><input type="checkbox" id="cfLoc" ${cfg.loc?.on ? "checked" : ""}> ${L("Din tabhi gina jayega jab CRM office ke internet ya office ki location se khula ho", "A day counts only when the CRM was opened from the office internet or the office location")}</label>
          <div class="cf-loc" id="cfLocBox" ${cfg.loc?.on ? "" : "hidden"}>
            <label class="f">${L("Office ka internet (IP)", "Office internet (IP)")}</label><div class="cf-ips" id="cfIps"></div>
            <div class="row" style="gap:8px"><input class="input" id="cfIpN" placeholder="${h(L("jaise 49.36.12.34", "e.g. 49.36.12.34"))}" style="max-width:200px"><button class="btn sm" id="cfIpAdd">＋ ${L("Add", "Add")}</button><button class="btn sm" id="cfIpMe">📶 ${L("Ye internet office ka hai", "This internet is the office's")}</button></div>
            <label class="f">${L("Office ki location (phone GPS ke liye)", "Office location (for phone GPS)")}</label>
            <div class="row" style="gap:8px;align-items:center"><span class="mu" id="cfGeoTxt"></span><button class="btn sm" id="cfGeo">📍 ${L("Main abhi office mein hoon — yahi location", "I'm in the office now — use this spot")}</button>
              <label class="mu" for="cfRad">${L("Daayra (m)", "Radius (m)")}</label><input class="input" type="number" id="cfRad" min="50" max="2000" step="50" value="${+cfg.loc?.radius || 200}" style="width:90px"></div>
            <p class="mu" style="font-size:12px;margin:6px 0 0">${h(L("Office ke Wi-Fi ka IP sabse pakka tarika hai. Phone pe mobile data ho toh GPS se check hoga (location permission maangega). Internet wala IP badalta ho (dynamic IP) toh GPS bhi set karo.", "The office Wi-Fi IP is the surest way. On a phone with mobile data the GPS is checked (it asks for location permission). If the office IP changes (dynamic IP), set the GPS spot too."))}</p></div></div>
        </div></div><div class="row at-rsave"><button class="btn primary" id="cfSave">Save</button></div></div></details>` : ""}`;
  $$("[data-person]", box).forEach((b) => b.onclick = () => { A.user = b.dataset.person; A.tab = "me"; viewAttendance(el); });
  wireFolds(box);
  if (lt) { A.lv = { ...(A.lv || {}), cfg: lt.cfg }; wireTeamBal(box, el); }
  $("#payXl", box)?.addEventListener("click", (e) => busy(e.currentTarget, async () => { await payExcel(pay); toast(L("⬇ Salary sheet download ho gayi", "⬇ Salary sheet downloaded")); }));
  // "Apply for leave" / "Attendance ticket" on the Team tab → open them on my own page
  $$("[data-at]", el).forEach((b) => b.onclick = () => { A.tab = "me"; A.user = null; viewAttendance(el).then(() => $(`[data-at="${b.dataset.at}"]`, el)?.click()); });
  $$("[data-dec]", box).forEach((b) => b.onclick = () => decide(b.dataset.dec, el));
  wireDone(box, done);
  $(".at-rules", box)?.addEventListener("toggle", (e) => { A.rulesOpen = e.target.open; $(".at-redit", e.target).textContent = e.target.open ? L("Band karo", "Close") : "✏️ " + L("Badlo", "Edit"); });
  $$("[data-sat]", box).forEach((x) => x.onchange = () => x.parentElement.classList.toggle("on", x.checked));
  // office location check: IP list + GPS spot (saved with the rules)
  const LOC = { ips: [...(cfg.loc?.ips || [])], lat: cfg.loc?.lat ?? null, lng: cfg.loc?.lng ?? null };
  const drawLoc = () => {
    const ipBox = $("#cfIps", box); if (!ipBox) return;
    ipBox.innerHTML = LOC.ips.map((ip, i) => `<span class="chip on">${h(ip)}<button type="button" class="cf-x" data-ipx="${i}" aria-label="Remove">✕</button></span>`).join("") || `<span class="mu">${L("Abhi koi IP nahi", "No IP yet")}</span>`;
    $$("[data-ipx]", ipBox).forEach((b) => b.onclick = () => { LOC.ips.splice(+b.dataset.ipx, 1); drawLoc(); });
    $("#cfGeoTxt", box).textContent = LOC.lat != null ? `✔ ${(+LOC.lat).toFixed(5)}, ${(+LOC.lng).toFixed(5)}` : L("Abhi set nahi", "Not set yet");
  };
  drawLoc();
  $("#cfLoc", box)?.addEventListener("change", (e) => { $("#cfLocBox", box).hidden = !e.target.checked; });
  const addIp = (ip) => { ip = String(ip || "").trim(); if (!/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return toast(L("IP sahi nahi lag raha", "That doesn't look like an IP"), true); if (!LOC.ips.includes(ip)) LOC.ips.push(ip); drawLoc(); };
  $("#cfIpAdd", box)?.addEventListener("click", () => { addIp($("#cfIpN", box).value); $("#cfIpN", box).value = ""; });
  $("#cfIpMe", box)?.addEventListener("click", (e) => busy(e.currentTarget, async () => { const { data: ip, error: er } = await sb.rpc("my_ip"); if (er) throw er; if (!ip) return toast(L("IP nahi mila", "Couldn't find the IP"), true); addIp(ip); toast(L(`📶 ${ip} add hua — Save dabao`, `📶 ${ip} added — press Save`)); }));
  $("#cfGeo", box)?.addEventListener("click", (e) => busy(e.currentTarget, () => new Promise((res) => {
    if (!navigator.geolocation) { toast(L("Is device pe location nahi hai", "No location on this device"), true); return res(); }
    navigator.geolocation.getCurrentPosition((p) => { LOC.lat = +p.coords.latitude.toFixed(6); LOC.lng = +p.coords.longitude.toFixed(6); drawLoc();
      toast(L(`📍 Location li (±${Math.round(p.coords.accuracy)} m) — Save dabao`, `📍 Location taken (±${Math.round(p.coords.accuracy)} m) — press Save`)); res(); },
      () => { toast(L("Location nahi mili — permission do", "Couldn't get the location — allow it"), true); res(); }, { enableHighAccuracy: true, timeout: 15e3 });
  })));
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
      half_min: Math.round(+$("#cfH", box).value * 60) || 255, grace_min: Math.max(0, +$("#cfG", box).value || 0), sat_off: $$("[data-sat]", box).filter((x) => x.checked).map((x) => +x.dataset.sat), sun_off: $("#cfSun", box).checked,
      late_every: Math.max(0, Math.min(10, Math.round(+$("#cfLe", box).value || 0))), late_deduct: +$("#cfLd", box).value === 1 ? 1 : 0.5,
      remind: { on: $("#cfRm", box).checked, at: $("#cfRmAt", box).value || "10:00" } };
    const locOn = $("#cfLoc", box).checked;
    if (locOn && !LOC.ips.length && LOC.lat == null) return toast(L("Location check ke liye office ka IP ya location set karo", "Set the office IP or location for the location check"), true);
    v.loc = { on: locOn, ips: LOC.ips, lat: LOC.lat, lng: LOC.lng, radius: Math.max(50, Math.min(2000, Math.round(+$("#cfRad", box).value || 200))),
      since: locOn ? (cfg.loc?.on && cfg.loc?.since ? cfg.loc.since : todayIso()) : null };
    if (v.half_min >= v.full_min) return toast(L("Half day ke ghante poore din se kam hone chahiye", "Half-day hours must be less than a full day"), true);
    if (!(await confirmBox(L("Naye rules sabke attendance pe lagu honge (purane din bhi isi hisaab se dikhenge). Save karna hai?", "The new rules apply to everyone's attendance (past days are shown by them too). Save?"), L("Haan, save", "Yes, save")))) return;
    const { error: er } = await sb.from("settings").upsert({ key: "attendance", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() }); if (er) throw er;
    toast(L("✔ Rules save", "✔ Rules saved")); viewAttendance(el);
  }));
}
// ---------------------------------------------------------------- decided leaves + tickets (history for Admins / team Managers)
async function doneLoad() {
  const pick = "id,user_id,status,decided_by,decided_at,note,reason,created_at";
  const [lv, tk] = await Promise.all([
    sb.from("leave_requests").select(pick + ",from_day,to_day,kind,half").not("decided_at", "is", null).order("decided_at", { ascending: false }).limit(150),
    sb.from("att_requests").select(pick + ",day,issue,want,in_time,out_time").not("decided_at", "is", null).order("decided_at", { ascending: false }).limit(150)]);
  return [...(lv.data || []).map((r) => ({ ...r, k: "leave" })), ...(tk.data || []).map((r) => ({ ...r, k: "ticket" }))]
    .sort((a, b) => (b.decided_at || "").localeCompare(a.decided_at || ""));
}
const D = { k: "", s: "", q: "", n: 12 };
function doneCard(rows) {
  const chip = (g, v, t) => `<button type="button" class="chip ${D[g] === v ? "on" : ""}" data-dn="${g}:${v}">${t}</button>`;
  return `<div class="card sec at-done"><div class="card-h"><h3>✅ ${L("Approve / reject kiye hue", "Approved & rejected")} <span class="badge">${rows.length}</span></h3><span class="sp"></span>
      <label class="srch at-dq"><input class="input" id="dnQ" type="search" placeholder="${h(L("Naam se dhoondo…", "Search by name…"))}" value="${h(D.q)}"></label></div>
    <div class="card-b"><div class="chips at-dnf"><button type="button" class="chip ${!D.k && !D.s ? "on" : ""}" data-dn="all">${L("Sab", "All")}</button><span class="at-dsep"></span>${chip("k", "leave", "🌴 " + L("Leaves", "Leaves"))}${chip("k", "ticket", "🎫 " + L("Tickets", "Tickets"))}<span class="at-dsep"></span>${chip("s", "approved", "✓ " + L("Approved", "Approved"))}${chip("s", "rejected", "✕ " + L("Rejected", "Rejected"))}${chip("s", "cancelled", L("Baad mein cancel", "Cancelled later"))}</div>
      <div id="dnList"></div></div></div>`;
}
function doneList(rows) {
  const q = D.q.trim().toLowerCase();
  const f = rows.filter((r) => (!D.k || r.k === D.k) && (!D.s || r.status === D.s) && (!q || userName(r.user_id).toLowerCase().includes(q) || userName(r.decided_by).toLowerCase().includes(q)));
  if (!f.length) return `<div class="mu" style="padding:10px 0">${rows.length ? L("Is filter mein kuch nahi", "Nothing matches this filter") : L("Abhi tak kuch approve / reject nahi hua", "Nothing approved or rejected yet")}</div>`;
  const when = (t) => new Date(t).toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return f.slice(0, D.n).map((r) => `<div class="at-dn">${avatar(S.teamById.get(r.user_id), 28)}<div class="at-apm">
      <div class="at-dn1"><b>${h(userName(r.user_id))}</b> · ${r.k === "leave"
        ? `🌴 ${h(KIND[r.kind] || r.kind)} · ${h(dLabel(r.from_day))}${r.to_day > r.from_day ? " – " + h(dLabel(r.to_day)) : ""}${r.half ? ` (${r.half === "first" ? L("pehla half", "first half") : L("doosra half", "second half")})` : ""}`
        : `🎫 ${h(dLabel(r.day))} · ${h(ISSUE[r.issue] || r.issue)}${r.in_time ? ` · ${h(r.in_time.slice(0, 5))}` : ""}${r.out_time ? `–${h(r.out_time.slice(0, 5))}` : ""} · ${r.want === "half_day" ? "🌓 Half day" : L("Poora din", "Full day")}`}</div>
      <div class="mu at-dn2">${r.reason ? `“${h(r.reason)}” · ` : ""}${r.note ? `💬 ${h(r.note)} · ` : ""}${r.status === "rejected" ? L("Reject:", "Rejected by") : L("Approve:", "Approved by")} <b>${h(userName(r.decided_by) || "—")}</b>, ${h(when(r.decided_at))}</div></div>
      <div class="at-rqa">${reqPill(r.status)}</div></div>`).join("")
    + (f.length > D.n ? `<button type="button" class="btn sm ghost at-more" id="dnMore">${L(`Aur dikhao (${f.length - D.n})`, `Show more (${f.length - D.n})`)}</button>` : "");
}
function wireDone(box, rows) {
  const card = $(".at-done", box); if (!card) return;
  const draw = () => { $("#dnList", card).innerHTML = doneList(rows); $("#dnMore", card)?.addEventListener("click", () => { D.n += 20; draw(); }); };
  // one "All"; Leaves / Tickets and Approved / Rejected / Cancelled combine — click an on chip again to turn it off
  $$("[data-dn]", card).forEach((b) => b.onclick = () => {
    if (b.dataset.dn === "all") { D.k = ""; D.s = ""; } else { const [g, v] = b.dataset.dn.split(":"); D[g] = D[g] === v ? "" : v; }
    D.n = 12; $$("[data-dn]", card).forEach((x) => { const [g, v] = x.dataset.dn.split(":"); x.classList.toggle("on", g === "all" ? !D.k && !D.s : D[g] === v); }); draw(); });
  $("#dnQ", card).oninput = (e) => { D.q = e.target.value; D.n = 12; draw(); };
  draw();
}
function rulesLine(c) {
  const t = (x) => { if (!x) return "—"; const [H, M] = x.split(":").map(Number); return `${(H % 12) || 12}:${String(M).padStart(2, "0")} ${H < 12 ? "am" : "pm"}`; };
  const sat = (c.sat_off || []).map((n) => n + ["st", "nd", "rd", "th", "th"][n - 1]);
  return [`${t(c.start)} – ${t(c.end)}`, `${L("chhoot", "grace")} ${c.grace_min ?? 15} min`,
    [sat.length ? `${sat.join(", ")} Sat` : "", c.sun_off !== false ? L("Sunday", "Sundays") : ""].filter(Boolean).join(" + ") + " " + L("off", "off"),
    +c.late_every ? `${L("har", "every")} ${c.late_every} late = ${+c.late_deduct === 1 ? "1" : "½"} ${L("din", "day")}` : "",
    c.loc?.on ? "📍 " + L("sirf office", "office only") : ""].filter(Boolean).join(" · ");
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
