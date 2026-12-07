// =====================================================================
//  rules.js · #/rules  Office Rules (migration 139)
//   Everyone reads; Admin + HR (att_boss) edit. Set once → the CRM applies them by itself:
//   office timing + week off (settings.attendance) · leave (leave_policy_save) · holidays ·
//   office-location check + morning reminder · automatic rules (office_rules.auto → salary sheet,
//   Attendance page, phone / CRM message) · written rules (office_rules.text → also in the new-joiner intro)
// =====================================================================
import { sb, S, h, ic, toast, modal, closeModal, confirmBox, busy, isAdmin } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const boss = () => isAdmin() || S.me?.role === "hr";
const IST = "Asia/Kolkata";
const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: IST });
export const t12 = (x) => { if (!x) return "—"; const [a, b] = String(x).split(":").map(Number); return `${(a % 12) || 12}:${String(b || 0).padStart(2, "0")} ${a < 12 ? "am" : "pm"}`; };
const hm = (min) => { min = Math.round(+min || 0); const m = min % 60; return `${Math.floor(min / 60)}h${m ? ` ${String(m).padStart(2, "0")}m` : ""}`; };
const dn = (x) => { const v = Math.round((+x || 0) * 100) / 100; return v === 0.5 ? "½" : v % 1 === 0.5 ? `${Math.floor(v)}½` : String(v); };
const days = (x) => `${dn(x)} ${L("din", +x === 1 || +x === 0.5 ? "day" : "days")}`;
const nth = (n) => n + (["st", "nd", "rd"][n - 1] || "th");
const lateAt = (c) => { const [a, b] = String(c.start || "09:30").split(":").map(Number), t = a * 60 + (b || 0) + (+c.grace_min || 0); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
export const weekOffText = (c) => { const sat = (c.sat_off || []).map(nth);
  return [c.sun_off !== false ? L("Har Sunday", "Every Sunday") : "", sat.length ? `${sat.join(" & ")} Saturday` : ""].filter(Boolean).join(" + ") || L("Koi fixed chhutti nahi", "No fixed week off"); };

// ---------------------------------------------------------------- automatic rules in words
export const METRIC = {
  late: () => L("late", "late marks"),
  absent: () => L("absent din", "absent days"),
  half: () => L("half day", "half days"),
  short: () => L("short din", "short days"),
  outside: () => L("office ke bahar wale din", "days outside the office"),
};
export function ruleText(r) {
  const d = +r.deduct || 0, cut = d ? L(`−${days(d)} salary`, `−${days(d)} pay`) : L("sirf warning", "a warning only");
  if (r.kind === "in_after") return L(`${t12(r.at)} ke baad aaye → ${cut} (us din ka)`, `Coming in after ${t12(r.at)} → ${cut} (for that day)`);
  if (r.kind === "out_before") return L(`${t12(r.at)} se pehle gaye → ${cut} (us din ka)`, `Leaving before ${t12(r.at)} → ${cut} (for that day)`);
  const m = (METRIC[r.metric] || (() => r.metric))();
  if (r.mode === "over") return L(`Mahine mein ${r.n} se zyada ${m} → har extra pe ${cut}`, `More than ${r.n} ${m} in a month → ${cut} for each one over`);
  return +r.n === 1 ? L(`Har ${m} pe ${cut}`, `Each of the ${m} → ${cut}`) : L(`Mahine mein har ${r.n} ${m} → ${cut}`, `Every ${r.n} ${m} in a month → ${cut}`);
}
const KIND_IC = { count: "🔢", in_after: "⏰", out_before: "🚪" };
const PRESETS = [
  { name: L("Late ka rule", "Late rule"), kind: "count", metric: "late", mode: "every", n: 3, deduct: 0.5 },
  { name: L("10:30 ke baad = half day", "After 10:30 = half day"), kind: "in_after", at: "10:30", deduct: 0.5 },
  { name: L("3 se zyada absent", "More than 3 absents"), kind: "count", metric: "absent", mode: "over", n: 3, deduct: 1 },
  { name: L("Jaldi nikle = half day", "Left early = half day"), kind: "out_before", at: "17:00", deduct: 0.5 },
];

// ---------------------------------------------------------------- data
const R = { year: null };
async function load() {
  const y = R.year ||= +todayIso().slice(0, 4);
  const [{ data: cfg, error }, { data: lp }, { data: or }, { data: hol }, { data: st }] = await Promise.all([
    sb.rpc("att_cfg"), sb.rpc("leave_cfg").then((r) => r, () => ({ data: null })), sb.rpc("office_rules").then((r) => r, () => ({ data: null })),
    sb.from("holidays").select("day, name").gte("day", `${y}-01-01`).lte("day", `${y}-12-31`).order("day"),
    boss() ? sb.from("settings").select("value").eq("key", "attendance").maybeSingle() : Promise.resolve({ data: null })]);
  if (error) throw error;
  Object.assign(R, { cfg: cfg || {}, lp: lp || { casual_per_month: 1, carry: "year", compoff_days: 90 }, rules: { auto: or?.auto || [], text: or?.text || [] }, hol: hol || [], raw: st?.value || {} });
}

export async function viewRules(el) {
  el.innerHTML = `<div class="skel"><div class="sk-row"><i></i><i></i><i></i></div></div>`;
  await load();
  draw(el);
}

function draw(el) {
  const c = R.cfg, lp = R.lp, B = boss(), ed = (k) => B ? `<button type="button" class="btn sm" data-ed="${k}">${ic("edit")}${L("Badlo", "Edit")}</button>` : "";
  const li = (k, v) => `<li><span>${h(k)}</span><b>${v}</b></li>`;
  const CARRY = { month: L("mahine ke end pe lapse", "lapses at month end"), year: L("31 Dec tak carry", "carries till 31 Dec"), always: L("hamesha carry", "always carries") };
  const auto = B ? R.rules.auto : R.rules.auto.filter((r) => r.on !== false), text = R.rules.text;
  el.innerHTML = `<div class="or-page">
    <div class="or-head"><div><h2>📋 ${L("Office Rules", "Office Rules")}</h2>
      <p class="mu">${h(B ? L("Ek baar set karo — attendance, salary sheet, reminder aur messages khud in rules se chalenge. Sab log ye page dekh sakte hain.", "Set them once — attendance, the salary sheet, reminders and messages follow these rules by themselves. Everyone can read this page.")
        : L("Office ke saare rules ek jagah. Attendance aur salary inhi se chalti hai.", "All the office rules in one place. Attendance and salary follow them."))}</p></div>
      ${B ? `<span class="badge good">✏️ ${L("Aap badal sakte ho", "You can edit")}</span>` : ""}</div>
    <div class="or-grid">
      <div class="card or-card"><div class="card-h"><h3>⏰ ${L("Office timing", "Office timing")}</h3><span class="sp"></span>${ed("time")}</div><div class="card-b"><ul class="or-list">
        ${li(L("Office", "Office hours"), `${t12(c.start)} – ${t12(c.end)}`)}
        ${li(L("Poora din", "Full day"), `${hm(c.full_min)} ${L("office mein", "in office")}`)}
        ${li(L("Half day", "Half day"), `${L("", "under ")}${hm(c.half_min)}${L(" se kam", "")}`)}
        ${li("Short", L(`${hm(c.half_min)} – ${hm(c.full_min)} (poora din gina)`, `${hm(c.half_min)} – ${hm(c.full_min)} (counted as a full day)`))}
        ${li("Late", L(`${t12(lateAt(c))} ke baad (${c.grace_min ?? 15} min chhoot)`, `after ${t12(lateAt(c))} (${c.grace_min ?? 15} min grace)`))}
        ${li(L("Week off", "Week off"), h(weekOffText(c)))}</ul>
        <p class="mu or-note">${h(L("Din = pehli baar CRM khola → aakhri baar dikhe. Kuch galat ho toh Attendance pe ticket raise karo.", "A day = first CRM open → last seen. If something is wrong, raise a ticket on the Attendance page."))}</p></div></div>
      <div class="card or-card"><div class="card-h"><h3>🌴 ${L("Leave", "Leave")}</h3><span class="sp"></span>${ed("leave")}</div><div class="card-b"><ul class="or-list">
        ${li(L("Casual leave", "Casual leave"), +lp.casual_per_month ? L(`+${days(lp.casual_per_month)} har mahine ki 1 tarikh`, `+${days(lp.casual_per_month)} on the 1st of every month`) : L("Nahi", "None"))}
        ${li(L("Bachi hui leave", "Unused leave"), h(CARRY[lp.carry] || ""))}
        ${li("Comp-off", +lp.compoff_days ? L(`${lp.compoff_days} din valid`, `valid ${lp.compoff_days} days`) : L("kabhi expire nahi", "never expires"))}
        ${li(L("Kaise", "How"), L("CRM pe pehle apply → approval", "Apply on the CRM in advance → approval"))}</ul></div></div>
      <div class="card or-card"><div class="card-h"><h3>📍 ${L("Location + reminder", "Location + reminder")}</h3><span class="sp"></span>${ed("loc")}</div><div class="card-b"><ul class="or-list">
        ${li(L("Sirf office se", "Only from the office"), c.loc?.on ? `✅ ${L("On", "On")} <small class="mu">(${[(c.loc.ips || []).length ? L(`${c.loc.ips.length} office internet`, `${c.loc.ips.length} office internet${c.loc.ips.length === 1 ? "" : "s"}`) : "", c.loc.lat != null ? `GPS ${c.loc.radius || 200} m` : ""].filter(Boolean).join(" · ")})</small>` : L("Off", "Off"))}
        ${li(L("Subah ka reminder", "Morning reminder"), c.remind?.on !== false ? L(`${t12(c.remind?.at || "10:00")} tak CRM nahi khola → phone pe`, `CRM not opened by ${t12(c.remind?.at || "10:00")} → on the phone`) : L("Off", "Off"))}</ul>
        ${c.loc?.on ? `<p class="mu or-note">${h(L("Office ke internet ya office ki location se CRM khola tabhi din gina jayega. Field work ho toh ticket raise karo.", "A day counts only when the CRM is opened from the office internet or the office location. For field work, raise a ticket."))}</p>` : ""}</div></div>
      <div class="card or-card"><div class="card-h"><h3>🎫 ${L("Attendance ticket", "Attendance tickets")}</h3><span class="sp"></span>${ed("ticket")}</div><div class="card-b"><ul class="or-list">
        ${li(L("Ticket window", "Ticket window"), L(`us din ke baad ${tkDays(c)} din tak`, `${tkDays(c)} days after the day`))}
        ${li(L("Uske baad", "After that"), L("pehle request likho → approve → ticket", "write a request first → approved → ticket"))}
        ${li(L("Request kaun dekhega", "Reviewed by"), h(tkWho(c)))}</ul>
        <p class="mu or-note">${h(L(`Jaise 1 Dec ka ticket ${1 + tkDays(c)} Dec tak seedha raise hoga. Uske baad request likhni padegi.`, `E.g. a ticket for 1 Dec can be raised directly till ${1 + tkDays(c)} Dec. After that, a request is needed.`))}</p></div></div>
      <div class="card or-card"><div class="card-h"><h3>🎉 ${L("Holidays", "Holidays")}</h3><span class="sp"></span>
          <div class="or-yr"><button type="button" class="btn sm ghost" data-yr="-1" aria-label="Previous year">‹</button><b>${R.year}</b><button type="button" class="btn sm ghost" data-yr="1" aria-label="Next year">›</button></div></div><div class="card-b">
        ${B ? `<div class="row or-hadd"><input class="input" type="date" id="hoD" min="${R.year}-01-01" max="${R.year}-12-31"><input class="input" id="hoN" maxlength="80" placeholder="${h(L("jaise Diwali", "e.g. Diwali"))}"><button class="btn primary" id="hoAdd">＋</button></div>` : ""}
        <div class="or-hol">${R.hol.map((x) => `<div class="${x.day < todayIso() ? "past" : ""}"><b>${h(new Date(x.day + "T00:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }))}</b><span>${h(x.name)}</span>${B ? `<button type="button" class="btn sm ghost icon" data-hdel="${x.day}" aria-label="Remove">✕</button>` : ""}</div>`).join("")
          || `<div class="mu">${L("Is saal ki holiday list abhi nahi daali", "This year's holiday list isn't added yet")}</div>`}</div></div></div>
    </div>
    <div class="card or-card or-auto"><div class="card-h"><h3>⚡ ${L("Automatic rules", "Automatic rules")} <span class="badge">${auto.filter((r) => r.on !== false).length}</span></h3><span class="sp"></span>
        ${B ? `<button type="button" class="btn sm primary" id="orNew">＋ ${L("Naya rule", "New rule")}</button>` : ""}</div><div class="card-b">
      <p class="mu or-note" style="margin-top:0">${h(L("Ye rules khud lagte hain — salary sheet mein katega, Attendance page pe dikhega, aur us bande ko message jayega.", "These apply by themselves — counted in the salary sheet, shown on the Attendance page, and the person gets a message."))}</p>
      ${auto.map((r) => `<div class="or-rule ${r.on === false ? "off" : ""}"><span class="or-ric">${KIND_IC[r.kind] || "⚡"}</span><div class="or-rtx"><b>${h(r.name)}</b><span>${h(ruleText(r))}</span>
          ${r.on === false ? `<small class="mu">${L("Band hai", "Turned off")}</small>` : ""}</div>
        ${B ? `<div class="or-ract"><label class="switch-row or-sw" title="${h(L("On / off", "On / off"))}"><input type="checkbox" data-ron="${h(r.id)}" ${r.on !== false ? "checked" : ""}><span class="sw"></span></label>
          <button type="button" class="btn sm ghost icon" data-redit="${h(r.id)}" aria-label="Edit">${ic("edit")}</button><button type="button" class="btn sm ghost icon" data-rdel="${h(r.id)}" aria-label="Delete">${ic("trash")}</button></div>` : ""}</div>`).join("")
        || `<div class="mu or-empty">${h(B ? L("Abhi koi automatic rule nahi. “＋ Naya rule” se banao — jaise “3 late = ½ din”.", "No automatic rules yet. Make one with “＋ New rule” — e.g. “3 lates = ½ day”.") : L("Koi automatic rule nahi.", "No automatic rules."))}</div>`}</div></div>
    <div class="card or-card or-text"><div class="card-h"><h3>📜 ${L("Office ke aur rules", "Other office rules")}</h3><span class="sp"></span>
        ${B ? `<button type="button" class="btn sm" id="orTxNew">＋ ${L("Rule likho", "Add a rule")}</button>` : ""}</div><div class="card-b">
      ${text.map((t, i) => `<div class="or-tx"><span class="or-n">${i + 1}</span><div class="or-rtx"><b>${h(t.title)}</b>${t.body ? `<p>${h(t.body)}</p>` : ""}</div>
        ${B ? `<div class="or-ract"><button type="button" class="btn sm ghost icon" data-tedit="${h(t.id)}" aria-label="Edit">${ic("edit")}</button><button type="button" class="btn sm ghost icon" data-tdel="${h(t.id)}" aria-label="Delete">${ic("trash")}</button></div>` : ""}</div>`).join("")
        || `<div class="mu or-empty">${h(B ? L("Dress code, phone use, chhutti ka process… jo bhi likhoge sabko dikhega (naye joiner ke intro mein bhi).", "Dress code, phone use, leave process… whatever you write here everyone sees (also in the new-joiner intro).") : L("Abhi kuch nahi likha.", "Nothing written yet."))}</div>`}</div></div>
  </div>`;
  wire(el);
}

// ---------------------------------------------------------------- wiring
const saveRules = async (next) => {
  const { data, error } = await sb.rpc("office_rules_save", { p: next }); if (error) throw error;
  R.rules = { auto: data?.auto || [], text: data?.text || [] };
};
const saveAtt = async (patch) => {
  const v = { ...R.raw, ...patch, late_every: 0 };
  const { error } = await sb.from("settings").upsert({ key: "attendance", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() }); if (error) throw error;
};
function wire(el) {
  $$("[data-yr]", el).forEach((b) => b.onclick = () => busy(b, async () => { R.year += +b.dataset.yr; await load(); draw(el); }));
  if (!boss()) return;
  const redraw = async () => { await load(); draw(el); };
  $$("[data-ed]", el).forEach((b) => b.onclick = () => ({ time: timeForm, leave: leaveForm, loc: locForm, ticket: tkForm })[b.dataset.ed](redraw));
  $("#hoAdd", el)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const d = $("#hoD", el).value, n = $("#hoN", el).value.trim(); if (!d || !n) return toast(L("Date aur naam dono daalo", "Enter the date and the name"), true);
    const { error } = await sb.from("holidays").upsert({ day: d, name: n }); if (error) throw error; toast("🎉 " + L("Holiday add hua", "Holiday added")); await redraw();
  }));
  $$("[data-hdel]", el).forEach((x) => x.onclick = () => busy(x, async () => {
    if (!(await confirmBox(L("Ye holiday hatana hai?", "Remove this holiday?"), L("Haan, hatao", "Yes, remove"), { danger: true }))) return;
    const { error } = await sb.from("holidays").delete().eq("day", x.dataset.hdel); if (error) throw error; await redraw();
  }));
  const A = () => R.rules.auto.map((r) => ({ ...r }));
  $("#orNew", el)?.addEventListener("click", () => ruleForm(null, () => draw(el)));
  $$("[data-redit]", el).forEach((b) => b.onclick = () => ruleForm(R.rules.auto.find((r) => r.id === b.dataset.redit), () => draw(el)));
  $$("[data-ron]", el).forEach((x) => x.onchange = async () => {
    x.disabled = true;
    try { await saveRules({ auto: A().map((r) => r.id === x.dataset.ron ? { ...r, on: x.checked } : r), text: R.rules.text });
      toast(x.checked ? L("✔ Rule on", "✔ Rule turned on") : L("Rule band", "Rule turned off")); }
    catch (e) { toast(e?.message || String(e), true); }
    draw(el);
  });
  $$("[data-rdel]", el).forEach((b) => b.onclick = () => busy(b, async () => {
    const r = R.rules.auto.find((x) => x.id === b.dataset.rdel);
    if (!(await confirmBox(L(`“${r?.name}” rule hatana hai? Salary sheet mein ab ye nahi katega.`, `Delete the “${r?.name}” rule? The salary sheet stops counting it.`), L("Haan, hatao", "Yes, delete"), { danger: true }))) return;
    await saveRules({ auto: A().filter((x) => x.id !== b.dataset.rdel), text: R.rules.text }); toast(L("Rule hata diya", "Rule deleted")); draw(el);
  }));
  $("#orTxNew", el)?.addEventListener("click", () => textForm(null, () => draw(el)));
  $$("[data-tedit]", el).forEach((b) => b.onclick = () => textForm(R.rules.text.find((t) => t.id === b.dataset.tedit), () => draw(el)));
  $$("[data-tdel]", el).forEach((b) => b.onclick = () => busy(b, async () => {
    if (!(await confirmBox(L("Ye rule hatana hai?", "Delete this rule?"), L("Haan, hatao", "Yes, delete"), { danger: true }))) return;
    await saveRules({ auto: R.rules.auto, text: R.rules.text.filter((t) => t.id !== b.dataset.tdel) }); toast(L("Rule hata diya", "Rule deleted")); draw(el);
  }));
}

// ---------------------------------------------------------------- automatic rule: make / edit
const DED = [0, 0.5, 1, 1.5, 2, 3];
function ruleForm(r, done) {
  const isNew = !r; r = r ? { ...r } : { ...PRESETS[0], name: "", on: true, notify: true };
  const m = modal({ title: isNew ? L("Naya automatic rule", "New automatic rule") : L("Rule badlo", "Edit rule"), body: `
    ${isNew ? `<div class="or-pre"><span class="mu">${L("Jaldi shuru:", "Quick start:")}</span>${PRESETS.map((p, i) => `<button type="button" class="chip" data-pre="${i}">${h(p.name)}</button>`).join("")}</div>` : ""}
    <label class="f">${L("Rule ka naam", "Rule name")}</label><input class="input" id="rfName" maxlength="80" placeholder="${h(L("jaise Late ka rule", "e.g. Late rule"))}">
    <label class="f">${L("Kab lagega", "When does it apply")}</label>
    <div class="or-kinds">${[["count", "🔢", L("Mahine ki ginti", "A count in the month")], ["in_after", "⏰", L("Is time ke baad aaye", "Came in after a time")], ["out_before", "🚪", L("Is time se pehle gaye", "Left before a time")]]
      .map(([k, i, t]) => `<label class="or-kind"><input type="radio" name="rfKind" value="${k}"><span>${i} ${h(t)}</span></label>`).join("")}</div>
    <div id="rfCount" class="grid2 or-f3">
      <div><label class="f">${L("Kya ginna hai", "What to count")}</label><select class="input" id="rfMetric">${Object.entries(METRIC).map(([k, f]) => `<option value="${k}">${h(f())}</option>`).join("")}</select></div>
      <div><label class="f">${L("Kaise", "How")}</label><select class="input" id="rfMode"><option value="every">${L("Har N pe", "Every N")}</option><option value="over">${L("N se zyada hone pe (har extra)", "Over N (each extra one)")}</option></select></div>
      <div><label class="f">N</label><input class="input" type="number" id="rfN" min="0" max="31" step="1"></div></div>
    <div id="rfTime" class="grid2"><div><label class="f">${L("Time", "Time")}</label><input class="input" type="time" id="rfAt"></div></div>
    <div class="grid2"><div><label class="f">${L("Salary kitni kategi", "Pay deducted")}</label><select class="input" id="rfDed">${DED.map((d) => `<option value="${d}">${d ? days(d) : L("Kuch nahi — sirf warning", "Nothing — a warning only")}</option>`).join("")}</select></div></div>
    <label class="check" id="rfNoteRow"><input type="checkbox" id="rfNotify"> ${L("Us bande ko CRM + phone pe message bhejo", "Message the person on the CRM + phone")}</label>
    <div class="or-prev" id="rfPrev"></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="rfSave">${isNew ? L("Rule banao", "Create rule") : "Save"}</button>` });
  const fill = (x) => {
    $("#rfName", m).value = x.name || ""; $$("[name=rfKind]", m).forEach((i) => i.checked = i.value === x.kind);
    $("#rfMetric", m).value = x.metric || "late"; $("#rfMode", m).value = x.mode || "every"; $("#rfN", m).value = x.n ?? 3;
    $("#rfAt", m).value = x.at || "10:30"; $("#rfDed", m).value = String(+x.deduct || 0); $("#rfNotify", m).checked = x.notify !== false; sync();
  };
  const read = () => { const kind = $("[name=rfKind]:checked", m)?.value || "count";
    return { ...r, name: $("#rfName", m).value.trim(), kind, metric: kind === "count" ? $("#rfMetric", m).value : null, mode: kind === "count" ? $("#rfMode", m).value : null,
      n: kind === "count" ? Math.round(+$("#rfN", m).value) : null, at: kind === "count" ? null : $("#rfAt", m).value, deduct: +$("#rfDed", m).value, notify: $("#rfNotify", m).checked }; };
  function sync() {
    const x = read();
    $("#rfCount", m).hidden = x.kind !== "count"; $("#rfTime", m).hidden = x.kind === "count";
    $$(".or-kind", m).forEach((k) => k.classList.toggle("on", k.querySelector("input").checked));
    // a message goes out the moment it happens: lates and coming in late. The rest show in the salary sheet.
    $("#rfNoteRow", m).hidden = !(x.kind === "in_after" || (x.kind === "count" && x.metric === "late"));
    $("#rfPrev", m).innerHTML = `<span class="mu">${L("Sabko aise dikhega:", "Everyone will see:")}</span><b>${h(x.name || "…")}</b> — ${h(ruleText(x))}`;
  }
  m.addEventListener("input", sync); m.addEventListener("change", sync);
  $$("[data-pre]", m).forEach((b) => b.onclick = () => fill({ ...PRESETS[+b.dataset.pre], notify: true }));
  fill(r);
  $("#rfSave", m).onclick = (e) => busy(e.currentTarget, async () => {
    const x = read();
    if (!x.name) return toast(L("Rule ka naam likho", "Give the rule a name"), true);
    if (x.kind === "count" && !(x.n >= (x.mode === "every" ? 1 : 0) && x.n <= 31)) return toast(L("N 1 se 31 tak", "N must be 1 to 31"), true);
    if (x.kind !== "count" && !/^\d{2}:\d{2}$/.test(x.at || "")) return toast(L("Time daalo", "Enter the time"), true);
    const list = R.rules.auto.map((y) => ({ ...y }));
    if (isNew) list.push({ ...x, id: "", on: true }); else list.splice(list.findIndex((y) => y.id === r.id), 1, x);
    await saveRules({ auto: list, text: R.rules.text });
    closeModal(); toast(isNew ? L("⚡ Rule ban gaya — ab khud lagega", "⚡ Rule created — it applies by itself now") : L("✔ Rule save", "✔ Rule saved")); done();
  });
}

// ---------------------------------------------------------------- written rule
function textForm(t, done) {
  const isNew = !t;
  const m = modal({ title: isNew ? L("Naya rule likho", "Write a new rule") : L("Rule badlo", "Edit rule"), body: `
    <label class="f">${L("Heading", "Heading")}</label><input class="input" id="tfT" maxlength="80" placeholder="${h(L("jaise Dress code", "e.g. Dress code"))}" value="${h(t?.title || "")}">
    <label class="f">${L("Rule", "Rule")}</label><textarea class="input" id="tfB" rows="5" maxlength="1500" placeholder="${h(L("jaise Mon–Fri formal, Saturday smart casual", "e.g. Formal Mon–Fri, smart casual on Saturday"))}">${h(t?.body || "")}</textarea>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="tfSave">Save</button>` });
  $("#tfSave", m).onclick = (e) => busy(e.currentTarget, async () => {
    const x = { id: t?.id || "", title: $("#tfT", m).value.trim(), body: $("#tfB", m).value.trim() };
    if (!x.title) return toast(L("Heading likho", "Write a heading"), true);
    const list = R.rules.text.map((y) => ({ ...y }));
    if (isNew) list.push(x); else list.splice(list.findIndex((y) => y.id === t.id), 1, x);
    await saveRules({ auto: R.rules.auto, text: list });
    closeModal(); toast(L("✔ Rule save", "✔ Rule saved")); done();
  });
}

// ---------------------------------------------------------------- timing / leave / location forms
function timeForm(done) {
  const c = R.cfg;
  const m = modal({ title: "⏰ " + L("Office timing", "Office timing"), body: `<div class="grid2">
      <div><label class="f">${L("Office shuru", "Office starts")}</label><input class="input" type="time" id="cfS" value="${h(c.start)}"></div>
      <div><label class="f">${L("Office khatam", "Office ends")}</label><input class="input" type="time" id="cfE" value="${h(c.end)}"></div>
      <div><label class="f">${L("Poora din (ghante)", "Full day (hours)")}</label><input class="input" type="number" step="0.25" min="4" max="12" id="cfF" value="${(c.full_min || 510) / 60}"></div>
      <div><label class="f">${L("Half day se kam (ghante)", "Half day below (hours)")}</label><input class="input" type="number" step="0.25" min="1" max="8" id="cfH" value="${(c.half_min || 255) / 60}"></div>
      <div><label class="f">${L("Late ki chhoot (min)", "Late grace (min)")}</label><input class="input" type="number" min="0" max="120" id="cfG" value="${c.grace_min ?? 15}"></div></div>
    <label class="f">${L("Saturday off", "Saturdays off")}</label><div class="chips">${[1, 2, 3, 4, 5].map((n) => `<label class="chip ${(c.sat_off || []).includes(n) ? "on" : ""}"><input type="checkbox" class="sr" data-sat="${n}" ${(c.sat_off || []).includes(n) ? "checked" : ""}>${nth(n)}</label>`).join("")}</div>
    <label class="check" style="margin-top:8px"><input type="checkbox" id="cfSun" ${c.sun_off !== false ? "checked" : ""}> ${L("Har Sunday chhutti", "Every Sunday off")}</label>
    <p class="mu or-note">${h(L("Late ke baad salary katna ho toh neeche “Automatic rules” mein rule banao.", "To cut pay for lates, make a rule under “Automatic rules”."))}</p>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="cfSave">Save</button>` });
  $$("[data-sat]", m).forEach((x) => x.onchange = () => x.parentElement.classList.toggle("on", x.checked));
  $("#cfSave", m).onclick = (e) => busy(e.currentTarget, async () => {
    const v = { start: $("#cfS", m).value || "09:30", end: $("#cfE", m).value || "18:00", full_min: Math.round(+$("#cfF", m).value * 60) || 510, half_min: Math.round(+$("#cfH", m).value * 60) || 255,
      grace_min: Math.max(0, Math.min(120, Math.round(+$("#cfG", m).value || 0))), sat_off: $$("[data-sat]", m).filter((x) => x.checked).map((x) => +x.dataset.sat), sun_off: $("#cfSun", m).checked };
    if (v.end <= v.start) return toast(L("Office khatam hone ka time shuru ke baad ho", "The end time must be after the start"), true);
    if (v.half_min >= v.full_min) return toast(L("Half day ke ghante poore din se kam hone chahiye", "Half-day hours must be less than a full day"), true);
    if (!(await confirmBox(L("Naye rules sabke attendance pe lagu honge (purane din bhi isi hisaab se dikhenge). Save karna hai?", "The new rules apply to everyone's attendance (past days are shown by them too). Save?"), L("Haan, save", "Yes, save")))) return;
    await saveAtt(v); closeModal(); toast(L("✔ Timing save", "✔ Timing saved")); await done();
  });
}
function leaveForm(done) {
  const c = R.lp, CARRY = { month: L("Mahine ke end tak — bachi hui lapse", "Until month end — unused lapses"), year: L("Saal ke end (31 Dec) tak carry", "Carries until 31 Dec"), always: L("Hamesha carry — kabhi lapse nahi", "Always carries — never lapses") };
  const m = modal({ title: "🌴 " + L("Leave rules", "Leave rules"), body: `<div class="grid2">
      <div><label class="f">${L("Casual leave har mahine (din)", "Casual leave per month (days)")}</label><input class="input" type="number" id="lpPer" min="0" max="5" step="0.5" value="${h(c.casual_per_month)}"></div>
      <div><label class="f">${L("Bachi hui casual leave", "Unused casual leave")}</label><select class="input" id="lpCarry">${Object.entries(CARRY).map(([k, v]) => `<option value="${k}" ${c.carry === k ? "selected" : ""}>${h(v)}</option>`).join("")}</select></div>
      <div><label class="f">${L("Comp-off kitne din valid (0 = hamesha)", "Comp-off valid for (days, 0 = forever)")}</label><input class="input" type="number" id="lpCo" min="0" max="730" step="1" value="${h(c.compoff_days)}"></div></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="lpSave">Save</button>` });
  $("#lpSave", m).onclick = (e) => busy(e.currentTarget, async () => {
    const v = { casual_per_month: Math.round(+$("#lpPer", m).value * 2) / 2, carry: $("#lpCarry", m).value, compoff_days: Math.round(+$("#lpCo", m).value) };
    if (!(await confirmBox(L("Naye leave rules sab pe lagu honge (agle mahine ki 1 tarikh se credit naye hisaab se). Save karna hai?", "The new leave rules apply to everyone (credits from the 1st of next month follow them). Save?"), L("Haan, save", "Yes, save")))) return;
    const { error } = await sb.rpc("leave_policy_save", { p: v }); if (error) throw error;
    closeModal(); toast(L("✔ Leave rules save", "✔ Leave rules saved")); await done();
  });
}
// attendance ticket window + who reviews late requests (migration 146: settings.attendance.ticket_days / late_reviewer)
const tkDays = (c) => Math.max(1, +c.ticket_days || 4);
const tkWho = (c) => c.late_reviewer && S.teamById.get(c.late_reviewer)?.active !== false && S.teamById.get(c.late_reviewer) ? S.teamById.get(c.late_reviewer).full_name : L("Admin / HR (koi bhi)", "Admin / HR (any)");
function tkForm(done) {
  const c = R.cfg, ppl = S.team.filter((u) => u.active).sort((a, b) => (a.full_name || "").localeCompare(b.full_name || ""));
  const m = modal({ title: "🎫 " + L("Attendance ticket", "Attendance tickets"), body: `
    <label class="f">${L("Ticket window (din)", "Ticket window (days)")}</label><input class="input" type="number" min="1" max="30" id="tkDays" value="${tkDays(c)}">
    <p class="mu or-note">${h(L("Kisi din ka ticket us din ke baad itne din tak seedha raise ho sakta hai. Uske baad employee ko request likhni padegi.", "A day's ticket can be raised directly for this many days after it. After that the employee must write a request."))}</p>
    <label class="f">${L("Late request kaun approve karega", "Who approves late requests")}</label>
    <select class="input" id="tkRev"><option value="">${h(L("Admin / HR (koi bhi)", "Admin / HR (any)"))}</option>${ppl.map((u) => `<option value="${h(u.id)}" ${u.id === c.late_reviewer ? "selected" : ""}>${h(u.full_name)}</option>`).join("")}</select>
    <p class="mu or-note">${h(L("Isi bande ko request jayegi (CRM + phone notification). Admin hamesha decide kar sakta hai. Apni khud ki request ye khud approve nahi kar sakta — wo Admin / HR ke paas jayegi.", "Requests go to this person (CRM + phone notification). An Admin can always decide. Their own requests go to Admin / HR instead."))}</p>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="tkSave">Save</button>` });
  $("#tkSave", m).onclick = (e) => busy(e.currentTarget, async () => {
    const n = Math.round(+$("#tkDays", m).value); if (!(n >= 1 && n <= 30)) return toast(L("1 se 30 din ke beech", "Between 1 and 30 days"), true);
    await saveAtt({ ticket_days: n, late_reviewer: $("#tkRev", m).value || null }); closeModal(); toast(L("✔ Ticket rules save", "✔ Ticket rules saved")); await done();
  });
}
function locForm(done) {
  const c = R.cfg, LOC = { ips: [...(c.loc?.ips || [])], lat: c.loc?.lat ?? null, lng: c.loc?.lng ?? null };
  const m = modal({ title: "📍 " + L("Location + reminder", "Location + reminder"), wide: true, body: `
    <div class="cf-sec" style="margin-top:0;padding-top:0;border-top:0"><b>🔔 ${L("Subah ka reminder", "Morning reminder")}</b>
      <label class="check"><input type="checkbox" id="cfRm" ${c.remind?.on !== false ? "checked" : ""}> ${L("Is time tak CRM nahi khola toh phone pe reminder, aur Admins ko list", "CRM not opened by this time → a reminder on their phone, and the list to Admins")}</label>
      <div class="grid2"><div><label class="f">${L("Kab", "When")}</label><input class="input" type="time" id="cfRmAt" value="${h(c.remind?.at || "10:00")}"></div></div></div>
    <div class="cf-sec"><b>📍 ${L("Sirf office se attendance", "Attendance only from the office")}</b>
      <label class="check"><input type="checkbox" id="cfLoc" ${c.loc?.on ? "checked" : ""}> ${L("Din tabhi gina jayega jab CRM office ke internet ya office ki location se khula ho", "A day counts only when the CRM was opened from the office internet or the office location")}</label>
      <div class="cf-loc" id="cfLocBox" ${c.loc?.on ? "" : "hidden"}>
        <label class="f">${L("Office ka internet (IP)", "Office internet (IP)")}</label><div class="cf-ips" id="cfIps"></div>
        <div class="row" style="gap:8px;flex-wrap:wrap"><input class="input" id="cfIpN" placeholder="${h(L("jaise 49.36.12.34", "e.g. 49.36.12.34"))}" style="max-width:200px"><button class="btn sm" id="cfIpAdd">＋ ${L("Add", "Add")}</button><button class="btn sm" id="cfIpMe">📶 ${L("Ye internet office ka hai", "This internet is the office's")}</button></div>
        <label class="f">${L("Office ki location (phone GPS ke liye)", "Office location (for phone GPS)")}</label>
        <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><span class="mu" id="cfGeoTxt"></span><button class="btn sm" id="cfGeo">📍 ${L("Main abhi office mein hoon — yahi location", "I'm in the office now — use this spot")}</button>
          <label class="mu" for="cfRad">${L("Daayra (m)", "Radius (m)")}</label><input class="input" type="number" id="cfRad" min="50" max="2000" step="50" value="${+c.loc?.radius || 200}" style="width:90px"></div>
        <p class="mu" style="font-size:12px;margin:6px 0 0">${h(L("Office ke Wi-Fi ka IP sabse pakka tarika hai. Phone pe mobile data ho toh GPS se check hoga (location permission maangega). Internet wala IP badalta ho (dynamic IP) toh GPS bhi set karo.", "The office Wi-Fi IP is the surest way. On a phone with mobile data the GPS is checked (it asks for location permission). If the office IP changes (dynamic IP), set the GPS spot too."))}</p></div></div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="cfSave">Save</button>` });
  const drawLoc = () => {
    const ipBox = $("#cfIps", m);
    ipBox.innerHTML = LOC.ips.map((ip, i) => `<span class="chip on">${h(ip)}<button type="button" class="cf-x" data-ipx="${i}" aria-label="Remove">✕</button></span>`).join("") || `<span class="mu">${L("Abhi koi IP nahi", "No IP yet")}</span>`;
    $$("[data-ipx]", ipBox).forEach((b) => b.onclick = () => { LOC.ips.splice(+b.dataset.ipx, 1); drawLoc(); });
    $("#cfGeoTxt", m).textContent = LOC.lat != null ? `✔ ${(+LOC.lat).toFixed(5)}, ${(+LOC.lng).toFixed(5)}` : L("Abhi set nahi", "Not set yet");
  };
  drawLoc();
  $("#cfLoc", m).onchange = (e) => { $("#cfLocBox", m).hidden = !e.target.checked; };
  const addIp = (ip) => { ip = String(ip || "").trim(); if (!/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return toast(L("IP sahi nahi lag raha", "That doesn't look like an IP"), true); if (!LOC.ips.includes(ip)) LOC.ips.push(ip); drawLoc(); };
  $("#cfIpAdd", m).onclick = () => { addIp($("#cfIpN", m).value); $("#cfIpN", m).value = ""; };
  $("#cfIpMe", m).onclick = (e) => busy(e.currentTarget, async () => { const { data: ip, error } = await sb.rpc("my_ip"); if (error) throw error; if (!ip) return toast(L("IP nahi mila", "Couldn't find the IP"), true); addIp(ip); toast(L(`📶 ${ip} add hua — Save dabao`, `📶 ${ip} added — press Save`)); });
  $("#cfGeo", m).onclick = (e) => busy(e.currentTarget, () => new Promise((res) => {
    if (!navigator.geolocation) { toast(L("Is device pe location nahi hai", "No location on this device"), true); return res(); }
    navigator.geolocation.getCurrentPosition((p) => { LOC.lat = +p.coords.latitude.toFixed(6); LOC.lng = +p.coords.longitude.toFixed(6); drawLoc();
      toast(L(`📍 Location li (±${Math.round(p.coords.accuracy)} m) — Save dabao`, `📍 Location taken (±${Math.round(p.coords.accuracy)} m) — press Save`)); res(); },
      () => { toast(L("Location nahi mili — permission do", "Couldn't get the location — allow it"), true); res(); }, { enableHighAccuracy: true, timeout: 15e3 });
  }));
  $("#cfSave", m).onclick = (e) => busy(e.currentTarget, async () => {
    const locOn = $("#cfLoc", m).checked;
    if (locOn && !LOC.ips.length && LOC.lat == null) return toast(L("Location check ke liye office ka IP ya location set karo", "Set the office IP or location for the location check"), true);
    await saveAtt({ remind: { on: $("#cfRm", m).checked, at: $("#cfRmAt", m).value || "10:00" },
      loc: { on: locOn, ips: LOC.ips, lat: LOC.lat, lng: LOC.lng, radius: Math.max(50, Math.min(2000, Math.round(+$("#cfRad", m).value || 200))),
        since: locOn ? (c.loc?.on && c.loc?.since ? c.loc.since : todayIso()) : null } });
    closeModal(); toast(L("✔ Save", "✔ Saved")); await done();
  });
}
