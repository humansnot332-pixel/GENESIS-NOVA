// =====================================================================
//  hr.js · My Documents + People Desk (migrations 136, 137), loaded the first time it is opened
//   #/myfile          the person's own file: documents (upload) · company letters (offer → accept,
//                     appointment, CTC …) · personal + bank details · exit (resign, last day, F&F)
//   #/myfile/<tab>    straight to a tab (documents | letters | details | exit) — links from notifications
//   #/hr              People Desk (Admin / HR / anyone given the page): everyone's file at a glance, what needs doing
//   #/hr/<user id>    one person's file, HR side: verify documents, review + send letters, decide the
//                     resignation, exit date, Full & Final
//   Letters are drafted automatically (from the profile, the HR fields, the office rules and the company
//   settings); HR only checks and sends. A sent letter keeps the data it was made from.
// =====================================================================
import { sb, S, h, ic, toast, toastAction, modal, closeModal, confirmBox, busy, isAdmin, fail, roleLabel } from "./core.js";
import { L } from "./i18n.js";
import { avatar } from "./avatars.js";
import { fmtIN, amountWords } from "./qpick.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const IST = "Asia/Kolkata";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: IST });
const day0 = (iso) => String(iso || "").slice(0, 10);
const addDays = (iso, n) => { const d = new Date(day0(iso) + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (iso, n) => { const d = new Date(day0(iso) + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
const dt = (iso) => (iso ? new Date(day0(iso) + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const daysTo = (iso) => Math.round((new Date(day0(iso) + "T00:00:00Z") - new Date(today() + "T00:00:00Z")) / 864e5);
const rs = (v) => "₹ " + fmtIN(Math.round(+v || 0)).replace(/\.00$/, "");
const size = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round((n || 0) / 1024)) + " KB");
// Form 16: financial years (Apr–Mar). Default = the last finished FY (Form 16 comes by June for it)
const fyOf = (y) => `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const lastFy = () => { const [y, m] = today().split("-").map(Number); return fyOf(m >= 4 ? y - 1 : y - 2); };
const fyList = () => { const s0 = +lastFy().slice(0, 4); return [s0 + 1, s0, s0 - 1, s0 - 2, s0 - 3, s0 - 4].map(fyOf); };
const fySelect = (id, v = lastFy()) => `<select class="input" id="${id}" aria-label="${h(L("Financial year", "Financial year"))}">${fyList().map((f) => `<option value="${f}" ${f === v ? "selected" : ""}>FY ${f}</option>`).join("")}</select>`;
const cleanName = (n) => n.replace(/[^\w.\-]+/g, "_").replace(/^_+/, "").slice(-80) || "file";
const first = (n) => String(n || "").split(" ")[0];
const t12 = (hhmm) => { const [a, b] = String(hhmm || "").split(":").map(Number); if (Number.isNaN(a)) return hhmm || ""; return `${String(((a + 11) % 12) + 1).padStart(2, "0")}:${String(b || 0).padStart(2, "0")} ${a < 12 ? "AM" : "PM"}`; };
// People Desk: Admin / HR role, or anyone an Admin gave the page to (same rule as hr_boss() in the database)
const hrBoss = () => isAdmin() || S.me?.role === "hr" || (S.me?.pages || []).includes("hr");
const person = (id) => (id && S.teamById?.get(id)) || null;
const BUCKET = "hr-docs";
const MAXB = 15 * 1024 * 1024;

// ---------------------------------------------------------------- the documents a person gives
const GROUPS = () => [
  ["id", "🪪", L("Pehchaan (ID)", "Identity"), ""],
  ["bank", "🏦", L("Bank (salary ke liye)", "Bank (for salary)"), ""],
  ["edu", "🎓", L("Padhai", "Education"), L("★ Kam se kam apni sabse badi degree / marksheet", "★ At least your highest qualification")],
  ["job", "💼", L("Pichli naukri (agar thi)", "Previous job (if any)"), L("Fresher ho toh chhod do", "Skip if this is your first job")],
  ["other", "📎", L("Baaki", "Other"), ""],
];
const DOCS = () => [
  { k: "aadhaar", g: "id", t: L("Aadhaar card", "Aadhaar card"), req: true, d: L("Aage + peeche (ek PDF ya 2 photo)", "Front + back (one PDF or 2 photos)") },
  { k: "pan", g: "id", t: L("PAN card", "PAN card"), req: true, d: L("Salary / TDS ke liye zaroori", "Needed for salary / TDS") },
  { k: "photo", g: "id", t: L("Passport size photo", "Passport-size photo"), d: L("Saaf, saamne se", "Clear, front-facing") },
  { k: "passport", g: "id", t: L("Passport", "Passport"), d: L("Agar hai", "If you have one") },
  { k: "dl", g: "id", t: L("Driving licence", "Driving licence"), d: L("Agar hai", "If you have one") },
  { k: "address", g: "id", t: L("Abhi ke ghar ka address proof", "Current address proof"), d: L("Bijli bill / rent agreement — agar Aadhaar wala address alag hai", "Electricity bill / rent agreement — if it differs from Aadhaar") },
  { k: "bank", g: "bank", t: L("Passbook / cancelled cheque", "Passbook / cancelled cheque"), req: true, d: L("Naam, account no. aur IFSC saaf dikhna chahiye", "Name, account no. and IFSC must be readable") },
  { k: "edu_10", g: "edu", t: L("10th marksheet", "10th marksheet"), edu: true },
  { k: "edu_12", g: "edu", t: L("12th / diploma marksheet", "12th / diploma marksheet"), edu: true },
  { k: "edu_grad", g: "edu", t: L("Graduation degree / marksheets", "Graduation degree / marksheets"), edu: true },
  { k: "edu_pg", g: "edu", t: L("Post-graduation", "Post-graduation"), edu: true },
  { k: "prev_offer", g: "job", t: L("Pichla offer / appointment letter", "Previous offer / appointment letter") },
  { k: "prev_exp", g: "job", t: L("Experience letter", "Experience letter") },
  { k: "prev_relieve", g: "job", t: L("Relieving letter", "Relieving letter") },
  { k: "payslips", g: "job", t: L("Last 3 mahine ki salary slip", "Last 3 months' payslips") },
  { k: "other", g: "other", t: L("Kuch aur", "Anything else"), d: L("Certificate, NOC, medical …", "Certificates, NOC, medical …") },
];
const REQ = () => [["aadhaar", "Aadhaar"], ["pan", "PAN"], ["bank", L("Bank passbook", "Bank passbook")], ["edu", L("Padhai ka ek document", "An education document")]];
const docState = (files) => (files.some((f) => f.status === "ok") ? "ok" : files.some((f) => f.status === "pending") ? "pending" : files.length ? "bad" : "none");
const reqDone = (docs) => REQ().filter(([k]) => docs.some((d) => d.status !== "bad" && (k === "edu" ? d.kind.startsWith("edu") : d.kind === k)));
const DOC_BADGE = () => ({
  ok: ["good", L("✓ Verified", "✓ Verified")], pending: ["info", L("HR check karega", "With HR for checking")],
  bad: ["bad", L("Wapas bheja — dobara daalo", "Sent back — upload again")], none: ["", L("Abhi nahi daala", "Not uploaded")],
});

// ---------------------------------------------------------------- letters
const LETTERS = () => ({
  offer: { t: L("Offer letter", "Offer letter"), ic: "🤝", code: "OL" },
  appointment: { t: L("Appointment letter", "Appointment letter"), ic: "📜", code: "AL" },
  ctc: { t: L("CTC / salary structure", "CTC / salary structure"), ic: "💰", code: "CTC" },
  relieving: { t: L("Relieving letter", "Relieving letter"), ic: "🚪", code: "RL" },
  experience: { t: L("Experience letter", "Experience letter"), ic: "🏅", code: "EXP" },
  fnf: { t: L("Full & Final settlement", "Full & Final settlement"), ic: "🧾", code: "FNF" },
});
const ORDER = ["offer", "appointment", "ctc", "relieving", "experience", "fnf"];
const letterBadge = (l) => {
  if (l.status === "draft") return ["warn", L("Review karke bhejo", "Review & send")];
  if (l.status === "accepted") return ["good", L("✓ Accept kiya", "✓ Accepted") + " · " + dt(l.answered_at)];
  if (l.status === "declined") return ["bad", L("Mana kiya", "Declined") + " · " + dt(l.answered_at)];
  if (l.needs_accept) return ["warn", L("Accept karna baaki", "Waiting for acceptance")];
  return ["info", L("Mil gaya", "Received") + " · " + dt(l.sent_at)];
};

// CTC split (monthly ₹): Basic 40% · HRA 50% of Basic · Employer PF 12% of Basic (up to ₹15,000) ·
// Gratuity 4.81% of Basic · Special allowance = what's left.  Deductions: employee PF + Professional Tax (Maharashtra)
export function ctcSplit(annual) {
  const M = Math.round((+annual || 0) / 12);
  if (!M) return [];
  const basic = Math.round(M * 0.4), hra = Math.round(basic * 0.5), pfBase = Math.min(basic, 15000);
  const pfEr = Math.round(pfBase * 0.12), grat = Math.round(basic * 0.0481);
  const special = Math.max(0, M - basic - hra - pfEr - grat), gross = basic + hra + special;
  return [
    { k: "basic", label: "Basic salary", m: basic, grp: "earn" },
    { k: "hra", label: "House rent allowance (HRA)", m: hra, grp: "earn" },
    { k: "special", label: "Special allowance", m: special, grp: "earn" },
    { k: "pf_er", label: "Employer's PF contribution", m: pfEr, grp: "employer" },
    { k: "gratuity", label: "Gratuity", m: grat, grp: "employer" },
    { k: "pf_ee", label: "Employee's PF contribution", m: Math.round(pfBase * 0.12), grp: "deduct" },
    { k: "pt", label: "Professional tax", m: gross > 10000 ? 200 : gross > 7500 ? 175 : 0, grp: "deduct" },
  ];
}
const sumG = (parts, g) => (parts || []).filter((p) => p.grp === g).reduce((a, p) => a + (+p.m || 0), 0);
const ctcTot = (parts) => { const earn = sumG(parts, "earn"), er = sumG(parts, "employer"), ded = sumG(parts, "deduct"); return { earn, er, ctcM: earn + er, ded, net: earn - ded }; };

const hoursText = (c = {}) => {
  const sat = (c.sat_off || []).length ? ` (${(c.sat_off || []).map((n) => ({ 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 5: "5th" }[n])).join(" & ")} Saturday off)` : "";
  return `${t12(c.start || "09:30")} to ${t12(c.end || "18:00")}, Monday to Saturday${sat}${c.sun_off === false ? "" : "; Sunday weekly off"}`;
};
const lateText = (c = {}) => {
  const [a, b] = String(c.start || "09:30").split(":").map(Number), t = a * 60 + (b || 0) + (+c.grace_min || 0);
  const at = t12(`${Math.floor(t / 60)}:${t % 60}`);
  const W = { late: "late marks", absent: "absences", half: "half days", short: "short days", outside: "days marked outside the office" }, dd = (x) => `${x} day's pay`;
  const rules = (c.rules || []).filter((r) => r.on !== false && +r.deduct > 0).map((r) =>
    r.kind === "in_after" ? `reporting after ${t12(r.at)} is deducted as ${dd(r.deduct)}` : r.kind === "out_before" ? `leaving before ${t12(r.at)} is deducted as ${dd(r.deduct)}`
      : r.mode === "over" ? `each of the ${W[r.metric] || r.metric} beyond ${r.n} in a month is deducted as ${dd(r.deduct)}` : `every ${r.n} ${W[r.metric] || r.metric} in a month are deducted as ${dd(r.deduct)}`);
  return `Reaching after ${at} is marked late${rules.length ? "; " + rules.join("; ") : ""}. Attendance is recorded by punching in and out on the company CRM, as per the Office Rules published on it.`;
};
const leaveText = (lp = {}) => {
  const n = +lp.casual_per_month || 0, carry = { month: "lapse at the end of each month", always: "carry forward" }[lp.carry] || "carry forward till 31 December";
  return `${n ? `${n} casual leave every month (unused leave ${carry}); ` : ""}public holidays as per the company's holiday list. Leave is applied for in advance on the CRM and needs approval.`;
};

// ---------------------------------------------------------------- page state
const F = { uid: null, hr: false, tab: "documents", d: null };
const TABS = () => [["documents", "📁", L("Documents", "Documents")], ["letters", "📄", L("Letters", "Letters")], ["details", "🧾", L("Meri details", "My details")], ["exit", "🚪", L("Exit / resign", "Exit / resign")]];

async function load(uid) {
  const q = (p) => p.then((r) => { if (r.error) throw r.error; return r.data; });
  let [e, docs, letters, resign, cfg, st] = await Promise.all([
    q(sb.from("emp_hr").select("*").eq("user_id", uid).maybeSingle()),
    q(sb.from("emp_docs").select("*").eq("user_id", uid).order("uploaded_at")),
    q(sb.from("emp_letters").select("*").eq("user_id", uid).order("id")),
    q(sb.from("emp_resign").select("*").eq("user_id", uid).order("id", { ascending: false })),
    sb.rpc("att_cfg").then((r) => r.data || {}, () => ({})),
    sb.from("settings").select("key, value").in("key", ["company", "leave_policy", "office_rules"]).then((r) => r.data || [], () => []),
  ]);
  const p = uid === S.me.id ? { ...person(uid), ...S.me } : person(uid);
  if (!p) throw new Error(L("Ye employee nahi mila", "Employee not found"));
  // first time HR opens someone without a file → make it (employee code + letter drafts)
  if (!e && p.role !== "admin" && (hrBoss() || uid === S.me.id)) {
    await sb.rpc("hr_prepare", { p_user: uid });
    [e, letters] = await Promise.all([q(sb.from("emp_hr").select("*").eq("user_id", uid).maybeSingle()), q(sb.from("emp_letters").select("*").eq("user_id", uid).order("id"))]);
  }
  const set = Object.fromEntries(st.map((r) => [r.key, r.value]));
  const team = p.team_id ? S.teamsById?.get(p.team_id) : null;
  const boss = [person(p.reports_to), person(team?.manager_id)].find((u) => u && u.id !== uid) || null;
  return { p, e: e || {}, docs, letters, resign, cfg: { ...cfg, rules: set.office_rules?.auto || [] }, lp: set.leave_policy || {}, co: set.company || S.settings?.company || {}, team, boss };
}

// ---------------------------------------------------------------- views
export async function viewMyFile(el, params = {}) {
  F.uid = S.me.id; F.hr = false;
  if (TABS().some(([k]) => k === params.id)) F.tab = params.id; else if (F.uid !== F.last) F.tab = "documents";
  F.last = F.uid;
  F.d = await load(F.uid);
  draw(el);
}
export async function viewHr(el, params = {}) {
  if (!hrBoss()) { el.innerHTML = `<div class="empty"><b>${h(L("Ye page aapke liye band hai", "You don't have access to People Desk"))}</b></div>`; return; }
  if (params.id) {
    const [uid, tab] = String(params.id).split(":");
    F.uid = uid; F.hr = true;
    if (TABS().some(([k]) => k === tab)) F.tab = tab; else if (F.last !== uid) F.tab = "documents";
    F.last = uid;
    F.d = await load(uid);
    return draw(el);
  }
  return desk(el);
}

function status(d) {
  const { e, resign, p } = d, t = today(), open = resign.find((r) => ["submitted", "accepted"].includes(r.status));
  if (e.exit_date && e.exit_date < t) return ["bad", L("Exit ho gaya", "Exited") + " · " + dt(e.exit_date)];
  if (open?.status === "accepted" || e.exit_date) return ["warn", L("Notice period", "Notice period") + " · " + L("last day ", "last day ") + dt(open?.last_day || e.exit_date)];
  if (open) return ["warn", L("Resignation diya hai", "Resignation submitted")];
  const doj = p.joined_on || day0(p.created_at), pe = doj && addMonths(doj, e.probation_months ?? 6);
  if (pe && pe > t) return ["info", L("Probation", "On probation") + " · " + L("till ", "till ") + dt(pe)];
  return ["good", L("Active", "Active")];
}

function draw(el) {
  const d = F.d, { p, e, docs, letters, boss } = d, done = reqDone(docs), [sc, sl] = status(d);
  const doj = p.joined_on || day0(p.created_at);
  const toAccept = letters.find((l) => l.status === "sent" && l.needs_accept);
  const nTab = {
    documents: F.hr ? docs.filter((x) => x.status === "pending").length : REQ().length - done.length,
    letters: F.hr ? letters.filter((l) => l.status === "draft").length : letters.filter((l) => l.status === "sent" && l.needs_accept).length,
    exit: F.hr ? d.resign.filter((r) => r.status === "submitted").length : 0,
  };
  const pct = Math.round((done.length / REQ().length) * 100);
  const next = F.hr ? hrNext(d) : toAccept
    ? `<div class="hr-next warn"><span>📄</span><div><b>${h(L("Aapka offer letter aa gaya hai", "Your offer letter is here"))}</b><p>${h(L("Padho aur accept karo — joining date ", "Read it and accept — joining date "))}${h(dt(toAccept.data?.doj || doj))}</p></div><button type="button" class="btn primary" data-a="open" data-id="${toAccept.id}">${h(L("Offer dekho", "Open offer"))}</button></div>`
    : done.length < REQ().length
      ? `<div class="hr-next"><span>📁</span><div><b>${h(L("Apne documents upload karo", "Upload your documents"))}</b><p>${h(L("Baaki: ", "Still needed: "))}${h(REQ().filter((r) => !done.includes(r)).map((r) => r[1]).join(", "))}. ${h(L("Phone se photo bhi chalegi.", "A phone photo is fine."))}</p></div><button type="button" class="btn primary" data-tab="documents">${h(L("Upload karo", "Upload now"))}</button></div>`
      : "";
  el.innerHTML = `<div class="hr-page">
    ${F.hr ? `<a class="btn ghost sm hr-back" href="#/hr">← ${h(L("People Desk", "People Desk"))}</a>` : ""}
    <div class="card hr-head">
      ${avatar(p, 64)}
      <div class="hr-id"><h2>${h(p.full_name)}</h2>
        <div class="hr-role">${h([p.designation || roleLabel(p), e.department || d.team?.name].filter(Boolean).join(" · "))}${e.emp_code ? `<span class="hr-code">${h(e.emp_code)}</span>` : ""}</div>
        <div class="hr-facts">
          <span><i>${h(L("Joining", "Joined"))}</i><b>${h(dt(doj))}</b></span>
          <span><i>${h(L("Report karte ho", "Reports to"))}</i><b>${h(boss?.full_name || "—")}</b></span>
          <span><i>${h(L("Office", "Location"))}</i><b>${h(e.work_location || "Mumbai")}</b></span>
          <span><i>${h(L("Status", "Status"))}</i><b><span class="badge ${sc}">${h(sl)}</span></b></span>
        </div></div>
      <div class="hr-ring ${pct === 100 ? "full" : ""}" style="--p:${pct}" title="${h(L("Zaroori documents", "Required documents"))}"><div><b>${done.length}/${REQ().length}</b><span>${h(L("zaroori docs", "required docs"))}</span></div></div>
    </div>
    ${next}
    <div class="hr-tabs" role="tablist">${TABS().map(([k, i, t]) => `<button type="button" role="tab" data-tab="${k}" class="${F.tab === k ? "on" : ""}" aria-selected="${F.tab === k}"><span aria-hidden="true">${i}</span>${h(k === "details" && F.hr ? L("Details", "Details") : t)}${nTab[k] ? `<em>${nTab[k]}</em>` : ""}</button>`).join("")}</div>
    <div class="hr-body" id="hrBody"></div></div>`;
  drawTab(el);
  el.onclick = (ev) => onClick(ev, el);
  el.onchange = (ev) => onChange(ev, el);
}
function hrNext(d) {
  const items = [];
  const chk = d.docs.filter((x) => x.status === "pending").length, dr = d.letters.filter((l) => l.status === "draft"), rs_ = d.resign.find((r) => r.status === "submitted");
  if (rs_) items.push(["exit", "📝", L("Resignation aaya hai — decide karo", "Resignation received — decide"), L("Chahte hain last day: ", "Wants the last day on ") + dt(rs_.wish_last_day)]);
  if (chk) items.push(["documents", "🔎", L(`${chk} document check karne hain`, `${chk} document${chk > 1 ? "s" : ""} to verify`), L("Dekho aur ✓ / ✗ karo", "Look and ✓ / ✗ each one")]);
  if (dr.length) items.push(["letters", "✉️", L(`${dr.length} letter bhejne ke liye ready`, `${dr.length} letter${dr.length > 1 ? "s" : ""} ready to send`), dr.map((l) => LETTERS()[l.kind].t).join(", ")]);
  return items.length ? `<div class="hr-todo">${items.map(([t, i, a, b]) => `<button type="button" class="hr-next sm" data-tab="${t}"><span>${i}</span><div><b>${h(a)}</b><p>${h(b)}</p></div>${ic("next")}</button>`).join("")}</div>` : "";
}

function drawTab(el) {
  const box = $("#hrBody", el);
  box.innerHTML = { documents: tabDocs, letters: tabLetters, details: tabDetails, exit: tabExit }[F.tab]();
  box.classList.remove("in"); void box.offsetWidth; box.classList.add("in");
}

// ---- Documents
// ---- Form 16 (TDS certificate) — HR uploads, the employee only views / downloads (migration 154)
function f16Section() {
  const list = F.d.docs.filter((f) => f.kind === "form16").sort((a, b) => (b.fy || "").localeCompare(a.fy || "") || b.id - a.id);
  const rows = list.map((f) => `<li class="hr-f ok f16r"><b class="hr-fy">FY ${h(f.fy || "—")}</b>
      <div class="f16n"><button type="button" class="hr-fn" data-a="view" data-id="${f.id}">📄 <span>${h(f.name)}</span></button><small class="mu">${h(size(f.size))} · ${h(dt(f.uploaded_at))}</small></div>
      <span class="hr-fa"><button type="button" class="btn sm" data-a="f16dl" data-id="${f.id}">${ic("download")}${h(L("Download", "Download"))}</button>${F.hr ? `<button type="button" class="btn ghost icon sm" data-a="del" data-id="${f.id}" aria-label="${h(L("Hatao", "Delete"))}">${ic("trash")}</button>` : ""}</span></li>`).join("");
  const up = F.hr ? `<div class="hr-f16up">${fySelect("f16Fy")}<label class="btn sm hr-up primary">${ic("upload")}${h(L("Form 16 upload (PDF)", "Upload Form 16 (PDF)"))}<input type="file" class="sr" data-up="form16" accept="application/pdf"></label></div>` : "";
  const empty = `<p class="mu hr-f16e">${h(F.hr ? L("Abhi koi Form 16 nahi daala. FY chuno aur PDF upload karo — employee ko notification jayega.", "No Form 16 uploaded yet. Pick the FY and upload the PDF — the employee gets a notification.")
    : L("Abhi koi Form 16 nahi aaya. Har saal June tak HR yahan daalta hai — notification aayega.", "No Form 16 yet. HR puts it here every year by June — you'll get a notification."))}</p>`;
  return `<section class="hr-grp hr-f16"><div class="hr-gh"><span>🧾</span><b>${h(L("Form 16 (TDS certificate)", "Form 16 (TDS certificate)"))}</b><i>${h(L("Salary par kata TDS — ITR file karne ke liye", "TDS cut from your salary — for filing your ITR"))}</i></div>
    <div class="hr-doc ${list.length ? "ok" : ""}">${list.length ? `<ul class="hr-fl">${rows}</ul>` : empty}${up}</div></section>`;
}
function tabDocs() {
  const { docs } = F.d, B = DOC_BADGE(), mine = !F.hr;
  // one line per file: icon · name + size / date · actions. The card already shows the state, so a file shows its own only when there are more files.
  const fileRow = (f, many) => { const img = /^image\//.test(f.mime || ""), tip = (a, b) => `title="${h(L(a, b))}" aria-label="${h(L(a, b))}"`;
    const back = (txt) => `<button type="button" class="btn ${txt ? "" : "ghost icon "}sm" data-a="bad" data-id="${f.id}" ${tip("Wapas bhejo", "Send back")}>${ic("back")}${txt ? h(L("Wapas bhejo", "Send back")) : ""}</button>`;
    const del = F.hr || (mine && f.status !== "ok"), ask = F.hr && f.status !== "ok";
    return `<li class="hr-f hr-fr ${f.status}"><span class="hr-fi" aria-hidden="true">${ic(img ? "image" : "file")}</span>
      <div class="hr-fm"><button type="button" class="hr-fn" data-a="view" data-id="${f.id}" title="${h(f.name)}"><span>${h(f.name)}</span></button>
        <small><span>${h(size(f.size))} · ${h(dt(f.uploaded_at))}</span>${many ? `<span class="badge ${B[f.status][0]}">${h(f.status === "bad" ? L("Wapas bheja", "Sent back") : f.status === "ok" ? "✓ Verified" : L("Check baaki", "To check"))}</span>` : ""}</small></div>
      <span class="hr-fa">${F.hr && f.status === "ok" ? back(false) : ""}${del ? `<button type="button" class="btn ghost icon sm" data-a="del" data-id="${f.id}" ${tip("Hatao", "Delete")}>${ic("trash")}</button>` : ""}</span>
      ${f.note ? `<span class="hr-note">💬 ${h(f.note)}</span>` : ""}
      ${ask ? `<span class="hr-fask"><button type="button" class="btn sm ok" data-a="ok" data-id="${f.id}">${ic("ok")}${h(L("Sahi hai", "Verify"))}</button>${f.status !== "bad" ? back(true) : ""}</span>` : ""}</li>`; };
  return f16Section() + GROUPS().map(([g, gi, gt, gn]) => {
    const list = DOCS().filter((x) => x.g === g);
    return `<section class="hr-grp"><div class="hr-gh"><span>${gi}</span><b>${h(gt)}</b>${gn ? `<i>${h(gn)}</i>` : ""}</div><div class="hr-docs">${list.map((x) => {
      const files = docs.filter((f) => f.kind === x.k), st = docState(files), need = (x.req || (x.edu && !reqDone(docs).some((r) => r[0] === "edu"))) && st !== "ok" && st !== "pending";
      return `<div class="hr-doc ${st} ${need && x.req ? "need" : ""}">
        <div class="hr-dh"><div><b>${h(x.t)}${x.req ? `<i class="hr-star" title="${h(L("Zaroori", "Required"))}">★</i>` : ""}</b>${x.d ? `<span>${h(x.d)}</span>` : ""}</div>
          <span class="badge ${B[st][0]}">${h(B[st][1])}</span></div>
        ${files.length ? `<ul class="hr-fl">${files.map((f) => fileRow(f, files.length > 1)).join("")}</ul>` : ""}
        <label class="btn sm hr-up ${files.length ? "" : "primary"}">${ic("upload")}${h(files.length ? L("Aur daalo", "Add another") : L("Upload", "Upload"))}<input type="file" class="sr" data-up="${x.k}" accept="image/*,application/pdf" multiple></label>
      </div>`;
    }).join("")}</div></section>`;
  }).join("") + `<p class="hr-foot">🔒 ${h(L("Ye files sirf aap aur HR dekh sakte ho. PDF ya photo, 15 MB tak.", "Only you and HR can see these files. PDF or photo, up to 15 MB each."))}</p>`;
}

// ---- Letters
function tabLetters() {
  const { letters } = F.d, LT = LETTERS();
  const list = [...letters].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  if (!list.length) return `<div class="empty"><b>📭 ${h(L("Abhi koi letter nahi", "No letters yet"))}</b>${h(L("HR aapka offer letter, appointment letter aur CTC yahin bhejega — notification aayega.", "HR will send your offer letter, appointment letter and CTC here — you'll get a notification."))}</div>`;
  return `<div class="hr-letters">${list.map((l) => {
    const [bc, bl] = letterBadge(l), x = LT[l.kind];
    const sub = l.status === "draft" ? L("Apne aap bana — check karke bhejo", "Drafted automatically — check and send")
      : l.status === "accepted" ? `${L("Accept kiya", "Accepted by")} “${l.accept_name || ""}”`
      : l.status === "declined" ? (l.answer_note || L("Wajah nahi likhi", "No reason given")) : L("Bheja ", "Sent ") + dt(l.sent_at);
    return `<div class="hr-letter ${l.status} ${l.status === "sent" && l.needs_accept ? "ask" : ""}"><div class="hr-li">${x.ic}</div><div class="hr-lt"><b>${h(x.t)}</b><span>${h(sub)}</span></div>
      <span class="badge ${bc}">${h(bl)}</span>
      <div class="hr-la">${F.hr && l.status !== "accepted" ? `<button type="button" class="btn sm ${l.status === "draft" ? "primary" : ""}" data-a="edit" data-id="${l.id}">${h(l.status === "draft" ? L("Review & bhejo", "Review & send") : L("Badlo & dobara bhejo", "Edit & resend"))}</button>` : ""}
        <button type="button" class="btn sm ${!F.hr && l.status === "sent" && l.needs_accept ? "primary" : ""}" data-a="open" data-id="${l.id}">${h(!F.hr && l.status === "sent" && l.needs_accept ? L("Padho & accept karo", "Read & accept") : L("Kholo", "Open"))}</button>
        ${l.status !== "draft" ? `<button type="button" class="btn sm ghost" data-a="pdf" data-id="${l.id}">${ic("download")}PDF</button>` : ""}</div></div>`;
  }).join("")}</div>${F.hr ? `<p class="hr-foot">✨ ${h(L("Letters profile, CTC, office rules aur company settings se apne aap bante hain. Bhejne ke baad letter freeze ho jata hai.", "Letters are drafted from the profile, CTC, office rules and company settings. Once sent, a letter is frozen."))}</p>` : ""}`;
}

// ---- Details
const PERSONAL = () => [
  ["dob", L("Janam tithi", "Date of birth"), "date"], ["father_name", L("Pita / pati ka naam", "Father's / spouse's name"), "text", 80],
  ["address", L("Ghar ka address", "Home address"), "area", 400], ["emergency_name", L("Emergency contact — naam", "Emergency contact — name"), "text", 80],
  ["emergency_phone", L("Emergency contact — phone", "Emergency contact — phone"), "tel", 20],
];
const BANK = () => [
  ["bank_name", L("Bank ka naam", "Bank name"), "text", 80], ["bank_acct", L("Account number", "Account number"), "num", 20],
  ["bank_ifsc", "IFSC", "up", 11], ["pan_no", L("PAN number", "PAN number"), "up", 10], ["aadhaar_last4", L("Aadhaar ke last 4 number", "Aadhaar — last 4 digits"), "num", 4],
];
const fld = ([k, t, ty, max], v, dis = false) => `<div class="hr-fd ${ty === "area" ? "wide" : ""}"><label class="f" for="hf_${k}">${h(t)}</label>${ty === "area"
  ? `<textarea class="input" id="hf_${k}" name="${k}" maxlength="${max}" rows="2" ${dis ? "disabled" : ""}>${h(v ?? "")}</textarea>`
  : `<input class="input ${ty === "up" ? "up" : ""}" id="hf_${k}" name="${k}" type="${ty === "date" ? "date" : ty === "tel" ? "tel" : "text"}" ${ty === "num" ? 'inputmode="numeric"' : ""} ${max ? `maxlength="${max}"` : ""} value="${h(v ?? "")}" ${dis ? "disabled" : ""}>`}</div>`;
function tabDetails() {
  const { e } = F.d;
  const hrPart = F.hr
    ? `<form class="card hr-form" id="hrHrF"><div class="card-h"><h3>🏢 ${h(L("HR ki taraf se", "HR side"))}</h3><span class="sp"></span><button type="submit" class="btn sm primary">${h(L("Save", "Save"))}</button></div><div class="card-b hr-grid">
        ${fld(["emp_code", L("Employee code", "Employee code"), "up", 20], e.emp_code)}${fld(["department", L("Department", "Department"), "text", 60], e.department)}
        ${fld(["work_location", L("Office / location", "Office / location"), "text", 80], e.work_location)}${fld(["ctc_annual", L("CTC (₹ saal ka)", "CTC (₹ per year)"), "num", 10], e.ctc_annual ? Math.round(e.ctc_annual) : "")}
        ${fld(["probation_months", L("Probation (mahine)", "Probation (months)"), "num", 2], e.probation_months ?? 6)}${fld(["notice_days", L("Notice period (din)", "Notice period (days)"), "num", 3], e.notice_days ?? 30)}
      </div></form>`
    : `<div class="card"><div class="card-h"><h3>🏢 ${h(L("Company ki taraf se", "From the company"))}</h3></div><div class="card-b hr-kv">
        ${[[L("Employee code", "Employee code"), e.emp_code], [L("Department", "Department"), e.department], [L("Office", "Location"), e.work_location], [L("CTC (saal ka)", "CTC (per year)"), e.ctc_annual ? rs(e.ctc_annual) : null],
          [L("Probation", "Probation"), (e.probation_months ?? 6) + L(" mahine", " months")], [L("Notice period", "Notice period"), (e.notice_days ?? 30) + L(" din", " days")]]
          .map(([a, b]) => `<div><i>${h(a)}</i><b>${h(b || "—")}</b></div>`).join("")}</div></div>`;
  return `${hrPart}<form class="card hr-form" id="hrMeF"><div class="card-h"><h3>👤 ${h(F.hr ? L("Employee ki details", "Employee's details") : L("Meri details", "My details"))}</h3><span class="sp"></span><button type="submit" class="btn sm primary">${h(L("Save", "Save"))}</button></div>
      <div class="card-b"><div class="sec-t">${h(L("Personal", "Personal"))}</div><div class="hr-grid">${PERSONAL().map((f) => fld(f, e[f[0]])).join("")}</div>
      <div class="sec-t" style="margin-top:16px">${h(L("Bank — salary isi mein aayegi", "Bank — salary is paid here"))}</div><div class="hr-grid">${BANK().map((f) => fld(f, e[f[0]])).join("")}</div>
      <p class="hr-foot">🔒 ${h(L("Sirf aap aur HR dekh sakte ho.", "Only you and HR can see this."))}</p></div></form>`;
}

// ---- Exit
function tabExit() {
  const { e, resign, p } = F.d, t = today(), doj = p.joined_on || day0(p.created_at), pe = addMonths(doj, e.probation_months ?? 6);
  const open = resign.find((r) => ["submitted", "accepted"].includes(r.status)), past = resign.filter((r) => r !== open);
  const FN = { na: L("—", "—"), pending: L("Baaki", "Pending"), processing: L("Ho raha hai", "In process"), paid: L("✓ Ho gaya", "✓ Paid") };
  const steps = [
    [L("Joining", "Joined"), dt(doj), true],
    [L("Probation khatam", "Probation ends"), dt(pe), pe <= t],
    [L("Resign kiya", "Resigned"), e.resign_date ? dt(e.resign_date) : open ? dt(open.created_at) : "—", !!(e.resign_date || open)],
    [L("Last working day", "Last working day"), dt(open?.last_day || e.exit_date || open?.wish_last_day), !!(e.exit_date && e.exit_date <= t)],
    [L("Full & Final (FNF)", "Full & Final (F&F)"), e.fnf_status === "paid" ? `${rs(e.fnf_amount)} · ${dt(e.fnf_paid_on)}` : FN[e.fnf_status || "na"], e.fnf_status === "paid"],
  ];
  const tl = `<ol class="hr-tl">${steps.map(([a, b, ok], i) => `<li class="${ok ? "done" : ""} ${!ok && (i === 0 || steps[i - 1][2]) ? "now" : ""}"><i>${ok ? "✓" : i + 1}</i><b>${h(a)}</b><span>${h(b)}</span></li>`).join("")}</ol>`;
  let main = "";
  if (open?.status === "submitted") {
    main = `<div class="card hr-rs"><div class="card-h"><h3>📝 ${h(L("Resignation", "Resignation"))}</h3><span class="sp"></span><span class="badge warn">${h(L("HR ke paas", "With HR"))}</span></div><div class="card-b">
      <div class="hr-kv"><div><i>${h(L("Diya", "Submitted"))}</i><b>${h(dt(open.created_at))}</b></div><div><i>${h(L("Chahiye last day", "Wished last day"))}</i><b>${h(dt(open.wish_last_day))}</b></div></div>
      <p class="hr-reason">“${h(open.reason)}”</p>
      ${F.hr ? `<div class="hr-dec"><div class="grid2"><div><label class="f" for="rsLast">${h(L("Last working day (final)", "Last working day (final)"))}</label><input class="input" type="date" id="rsLast" value="${h(open.wish_last_day)}" min="${t}"></div>
          <div><label class="f" for="rsNote">${h(L("Note (employee ko dikhega)", "Note (the employee sees it)"))}</label><input class="input" id="rsNote" maxlength="400"></div></div>
          <p class="mu">${h(L(`Notice period ${e.notice_days ?? 30} din → normal last day `, `Notice period ${e.notice_days ?? 30} days → normal last day `))}${h(dt(addDays(day0(open.created_at), e.notice_days ?? 30)))}</p>
          <div class="row"><button type="button" class="btn primary" data-a="rsYes" data-id="${open.id}">✓ ${h(L("Accept karo", "Accept"))}</button><button type="button" class="btn" data-a="rsNo" data-id="${open.id}">${h(L("Mana karo", "Reject"))}</button></div></div>`
        : `<button type="button" class="btn" data-a="rsBack" data-id="${open.id}">↩ ${h(L("Resignation wapas lo", "Withdraw resignation"))}</button>`}
    </div></div>`;
  } else if (open?.status === "accepted" || e.exit_date) {
    const last = open?.last_day || e.exit_date, left = daysTo(last);
    main = `<div class="card hr-rs"><div class="card-h"><h3>🚪 ${h(L("Exit", "Exit"))}</h3><span class="sp"></span><span class="badge ${left < 0 ? "bad" : "warn"}">${h(left < 0 ? L("Exit ho gaya", "Exited") : left === 0 ? L("Aaj last day", "Last day today") : L(`${left} din baaki`, `${left} day${left > 1 ? "s" : ""} to go`))}</span></div><div class="card-b">
      <div class="hr-kv"><div><i>${h(L("Last working day", "Last working day"))}</i><b>${h(dt(last))}</b></div>${open ? `<div><i>${h(L("Resign kiya", "Resigned"))}</i><b>${h(dt(open.created_at))}</b></div>` : ""}<div><i>F&amp;F</i><b>${h(FN[e.fnf_status || "na"])}</b></div></div>
      ${open?.hr_note ? `<p class="hr-reason">💬 ${h(open.hr_note)}</p>` : ""}
      ${F.hr ? "" : `<p class="mu">${h(L("Last day tak kaam normal chalega. Handover apne manager ke saath karo. Relieving letter, experience letter aur F&F statement yahin Letters mein aayenge.", "Work goes on as normal till the last day. Do the handover with your manager. Your relieving letter, experience letter and F&F statement will come here under Letters."))}</p>`}
    </div></div>`;
  } else if (!F.hr) {
    const def = addDays(t, e.notice_days ?? 30);
    main = `<details class="card hr-resign"><summary><span>📝</span><b>${h(L("Resign karna hai?", "Want to resign?"))}</b><i>${h(L("Yahan se resignation do — HR aur aapke manager ko turant pata chalega", "Submit it here — HR and your manager are told right away"))}</i></summary>
      <form id="rsF" class="card-b"><label class="f" for="rsWhy">${h(L("Wajah", "Reason"))}</label><textarea class="input" id="rsWhy" rows="3" maxlength="1000" required placeholder="${h(L("Short mein likho…", "In a few words…"))}"></textarea>
        <label class="f" for="rsDay">${h(L("Aapka last working day", "Your last working day"))}</label><input class="input" type="date" id="rsDay" value="${def}" min="${t}" required>
        <p class="mu">${h(L(`Notice period ${e.notice_days ?? 30} din hai — normal last day `, `Your notice period is ${e.notice_days ?? 30} days — the normal last day is `))}<b>${h(dt(def))}</b>. ${h(L("HR final date fix karega.", "HR confirms the final date."))}</p>
        <button type="submit" class="btn cfm-bad">${h(L("Resignation submit karo", "Submit resignation"))}</button></form></details>`;
  }
  const fnf = F.hr ? `<form class="card hr-form" id="fnfF"><div class="card-h"><h3>🧾 ${h(L("Exit + Full & Final", "Exit + Full & Final"))}</h3><span class="sp"></span><button type="submit" class="btn sm primary">${h(L("Save", "Save"))}</button></div><div class="card-b hr-grid">
      <div class="hr-fd"><label class="f" for="fxExit">${h(L("Exit date (last working day)", "Exit date (last working day)"))}</label><input class="input" type="date" id="fxExit" name="exit_date" value="${h(e.exit_date || "")}"></div>
      <div class="hr-fd"><label class="f" for="fxSt">${h(L("F&F status", "F&F status"))}</label><select class="input" id="fxSt" name="fnf_status">${Object.entries({ na: L("Lagu nahi", "Not applicable"), pending: L("Baaki", "Pending"), processing: L("Ho raha hai", "In process"), paid: L("Paid", "Paid") }).map(([k, v]) => `<option value="${k}" ${e.fnf_status === k ? "selected" : ""}>${h(v)}</option>`).join("")}</select></div>
      <div class="hr-fd"><label class="f" for="fxAmt">${h(L("F&F amount (₹)", "F&F amount (₹)"))}</label><input class="input" id="fxAmt" name="fnf_amount" inputmode="decimal" value="${h(e.fnf_amount ?? "")}"></div>
      <div class="hr-fd"><label class="f" for="fxPaid">${h(L("Paid on", "Paid on"))}</label><input class="input" type="date" id="fxPaid" name="fnf_paid_on" value="${h(e.fnf_paid_on || "")}"></div>
      <div class="hr-fd wide"><label class="f" for="fxNote">${h(L("Note", "Note"))}</label><input class="input" id="fxNote" name="fnf_note" maxlength="400" value="${h(e.fnf_note || "")}"></div>
      ${e.exit_date && e.exit_date < t && F.d.p.active !== false ? `<p class="hr-foot wide">⚠️ ${h(L("Last day nikal gaya — Team page se iska login band kar do.", "The last day has passed — turn off this login on the Team page."))}</p>` : ""}
    </div></form>` : "";
  const hist = past.length ? `<div class="hr-past"><div class="sec-t">${h(L("Purani resignations", "Earlier resignations"))}</div>${past.map((r) => `<div><span class="badge">${h({ withdrawn: L("Wapas li", "Withdrawn"), rejected: L("Mana hui", "Not accepted") }[r.status] || r.status)}</span> ${h(dt(r.created_at))} — ${h(r.reason)}</div>`).join("")}</div>` : "";
  return `<div class="card hr-tlc"><div class="card-b">${tl}</div></div>${main}${fnf}${hist}`;
}

// ---------------------------------------------------------------- actions
const reload = async (el, tab) => { if (tab) F.tab = tab; F.d = await load(F.uid); draw(el); hrNudge(); };
async function onClick(ev, el) {
  const tb = ev.target.closest("[data-tab]");
  if (tb) { F.tab = tb.dataset.tab; $$(".hr-tabs [data-tab]", el).forEach((b) => { b.classList.toggle("on", b.dataset.tab === F.tab); b.setAttribute("aria-selected", b.dataset.tab === F.tab); }); drawTab(el); return; }
  const b = ev.target.closest("[data-a]"); if (!b) return;
  const a = b.dataset.a, id = +b.dataset.id, d = F.d;
  const doc = d.docs.find((x) => x.id === id), let_ = d.letters.find((x) => x.id === id);
  if (a === "view") return viewDoc(doc);
  if (a === "f16dl") return busy(b, async () => {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(doc.path, 120, { download: doc.name }); if (error || !data?.signedUrl) throw error || new Error(L("File nahi mili", "File not found"));
    const x = document.createElement("a"); x.href = data.signedUrl; x.rel = "noopener"; document.body.appendChild(x); x.click(); x.remove();
  });
  if (a === "del") {
    if (!(await confirmBox(`${doc.name} — ${L("ye file hata dein?", "delete this file?")}`, L("Hatao", "Delete"), { danger: true }))) return;
    return busy(b, async () => {
      const { error } = await sb.from("emp_docs").delete().eq("id", id); if (error) throw error;
      sb.storage.from(BUCKET).remove([doc.path]).then(() => {}, () => {});
      await reload(el);
    });
  }
  if (a === "ok") return busy(b, async () => { const { error } = await sb.from("emp_docs").update({ status: "ok", note: null }).eq("id", id); if (error) throw error; toast("✓ " + L("Verified", "Verified")); await reload(el); });
  if (a === "bad") return sendBack(doc, el);
  if (a === "open") return openLetter(let_, el);
  if (a === "pdf") return busy(b, () => letterPdf(let_));
  if (a === "edit") return editLetter(let_, el);
  if (a === "rsBack") {
    if (!(await confirmBox(L("Resignation wapas le rahe ho — pakka?", "Withdraw your resignation?"), L("Haan, wapas lo", "Yes, withdraw")))) return;
    return busy(b, async () => { const { error } = await sb.rpc("hr_resign_withdraw", { p_id: id }); if (error) throw error; toast(L("Resignation wapas le li", "Resignation withdrawn")); await reload(el); });
  }
  if (a === "rsYes" || a === "rsNo") {
    const yes = a === "rsYes", last = $("#rsLast", el).value, note = $("#rsNote", el).value;
    if (yes && !last) return toast(L("Last working day daalo", "Pick the last working day"), true);
    if (!(await confirmBox(yes ? L(`Accept karein? Last working day ${dt(last)}. Relieving, experience aur F&F letters ready ho jayenge.`, `Accept? Last working day ${dt(last)}. The relieving, experience and F&F letters will be drafted.`) : L("Resignation mana karein?", "Reject the resignation?"), yes ? L("Accept karo", "Accept") : L("Mana karo", "Reject"), { danger: !yes }))) return;
    return busy(b, async () => {
      const { error } = await sb.rpc("hr_resign_decide", { p_id: id, p_accept: yes, p_last_day: yes ? last : null, p_note: note || null }); if (error) throw error;
      toast(yes ? L("Accept ho gaya — exit letters ready", "Accepted — exit letters drafted") : L("Mana kar diya", "Rejected")); await reload(el);
    });
  }
}
async function onChange(ev, el) {
  const inp = ev.target.closest("input[data-up]"); if (!inp || !inp.files?.length) return;
  const kind = inp.dataset.up, files = [...inp.files]; inp.value = "";
  if (kind === "form16") return upF16(files[0], inp, el);
  const lab = inp.closest("label"); lab.classList.add("busy");
  let n = 0;
  try {
    for (const f of files) {
      if (!/^image\//.test(f.type) && f.type !== "application/pdf") { toast(`${f.name}: ${L("sirf PDF ya photo", "PDF or photo only")}`, true); continue; }
      if (f.size > MAXB) { toast(`${f.name}: ${L("15 MB se badi hai", "bigger than 15 MB")}`, true); continue; }
      const path = `${F.uid}/${kind}-${Date.now()}-${cleanName(f.name)}`;
      const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
      if (up.error) throw up.error;
      const { error } = await sb.from("emp_docs").insert({ user_id: F.uid, kind, name: f.name.slice(0, 200), path, mime: f.type, size: f.size });
      if (error) { sb.storage.from(BUCKET).remove([path]).then(() => {}, () => {}); throw error; }
      n++;
    }
    if (n) toast(`✓ ${n} ${L("file upload hui — HR check karega", n > 1 ? "files uploaded — HR will check them" : "file uploaded — HR will check it")}`);
  } catch (e) { fail(e); }
  lab.classList.remove("busy");
  if (n) await reload(el);
}
// one Form 16 PDF → storage + emp_docs row (the DB marks it verified and tells the employee)
async function putF16(uid, fy, f) {
  const path = `${uid}/form16-${fy}-${Date.now()}-${cleanName(f.name)}`;
  const up = await sb.storage.from(BUCKET).upload(path, f, { contentType: "application/pdf", upsert: false });
  if (up.error) throw up.error;
  const { error } = await sb.from("emp_docs").insert({ user_id: uid, kind: "form16", fy, name: f.name.slice(0, 200), path, mime: "application/pdf", size: f.size });
  if (error) { sb.storage.from(BUCKET).remove([path]).then(() => {}, () => {}); throw error; }
}
const isPdf = (f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
async function upF16(f, inp, el) {
  if (!f) return;
  if (!isPdf(f)) return toast(L("Form 16 sirf PDF mein", "Form 16 must be a PDF"), true);
  if (f.size > MAXB) return toast(`${f.name}: ${L("15 MB se badi hai", "bigger than 15 MB")}`, true);
  const fy = $("#f16Fy", el)?.value || lastFy();
  if (F.d.docs.some((d) => d.kind === "form16" && d.fy === fy) && !(await confirmBox(L(`FY ${fy} ka Form 16 pehle se hai. Ek aur daal dein? (Purana hatana ho to 🗑 dabao)`, `There's already a Form 16 for FY ${fy}. Add another one? (Use 🗑 to remove the old one)`), L("Haan, daalo", "Yes, add")))) return;
  const lab = inp.closest("label"); lab.classList.add("busy");
  try { await putF16(F.uid, fy, f); toast(`✓ ${L(`Form 16 (FY ${fy}) daal diya — employee ko notification gaya`, `Form 16 (FY ${fy}) uploaded — the employee is notified`)}`); await reload(el); }
  catch (e) { fail(e); }
  lab.classList.remove("busy");
}
// details forms
addEventListener("submit", (ev) => {
  const f = ev.target; if (!f.matches?.("#hrMeF, #hrHrF, #fnfF, #rsF") || !F.d) return;
  ev.preventDefault();
  const el = f.closest("#page") || f.closest(".hr-page")?.parentElement, btn = f.querySelector("[type=submit]");
  const val = (n) => f.elements[n]?.value.trim() ?? "";
  if (f.id === "hrMeF") return busy(btn, async () => {
    const row = { user_id: F.uid };
    for (const [k, , ty] of [...PERSONAL(), ...BANK()]) row[k] = (ty === "up" ? val(k).toUpperCase() : ty === "num" ? val(k).replace(/\s/g, "") : val(k)) || null;
    if (row.bank_acct && !/^[0-9]{6,20}$/.test(row.bank_acct)) throw new Error(L("Account number sirf number (6–20)", "Account number: digits only (6–20)"));
    if (row.bank_ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(row.bank_ifsc)) throw new Error(L("IFSC galat hai (jaise HDFC0000123)", "IFSC looks wrong (like HDFC0000123)"));
    if (row.pan_no && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(row.pan_no)) throw new Error(L("PAN galat hai (jaise ABCDE1234F)", "PAN looks wrong (like ABCDE1234F)"));
    if (row.aadhaar_last4 && !/^[0-9]{4}$/.test(row.aadhaar_last4)) throw new Error(L("Aadhaar ke sirf last 4 number", "Aadhaar: last 4 digits only"));
    if (row.emergency_phone && row.emergency_phone.replace(/\D/g, "").length < 10) throw new Error(L("Emergency phone 10 digit ka", "Emergency phone: 10 digits"));
    const { error } = await sb.from("emp_hr").upsert(row, { onConflict: "user_id" }); if (error) throw error;
    toast("✓ " + L("Save ho gaya", "Saved")); await reload(el);
  });
  if (f.id === "hrHrF") return busy(btn, async () => {
    const p = { emp_code: val("emp_code").toUpperCase(), department: val("department"), work_location: val("work_location"), ctc_annual: val("ctc_annual").replace(/[,\s₹]/g, ""), probation_months: val("probation_months"), notice_days: val("notice_days") };
    if (p.ctc_annual && !/^\d+(\.\d+)?$/.test(p.ctc_annual)) throw new Error(L("CTC sirf number", "CTC: a number only"));
    if (p.ctc_annual && +p.ctc_annual !== +F.d.e.ctc_annual) p.ctc_parts = ctcSplit(+p.ctc_annual);
    const { error } = await sb.rpc("hr_save", { p_user: F.uid, p }); if (error) throw error;
    toast("✓ " + L("Save ho gaya", "Saved")); await reload(el);
  });
  if (f.id === "fnfF") return busy(btn, async () => {
    const p = { exit_date: val("exit_date"), fnf_status: val("fnf_status"), fnf_amount: val("fnf_amount").replace(/[,\s₹]/g, ""), fnf_paid_on: val("fnf_paid_on"), fnf_note: val("fnf_note") };
    if (p.fnf_amount && !/^-?\d+(\.\d+)?$/.test(p.fnf_amount)) throw new Error(L("Amount sirf number", "Amount: a number only"));
    if (p.fnf_status === "paid" && !p.fnf_paid_on) p.fnf_paid_on = today();
    const { error } = await sb.rpc("hr_save", { p_user: F.uid, p }); if (error) throw error;
    toast("✓ " + L("Save ho gaya", "Saved")); await reload(el);
  });
  if (f.id === "rsF") return (async () => {
    const why = $("#rsWhy", f).value.trim(), day = $("#rsDay", f).value;
    if (why.length < 3) return toast(L("Wajah likho", "Write a reason"), true);
    if (!(await confirmBox(L(`Resignation submit karein? Last working day ${dt(day)}. HR aur aapke manager ko notification jayega.`, `Submit your resignation? Last working day ${dt(day)}. HR and your manager will be notified.`), L("Haan, submit karo", "Yes, submit"), { danger: true, icon: "📝" }))) return;
    await busy(btn, async () => { const { error } = await sb.rpc("hr_resign", { p_reason: why, p_last_day: day }); if (error) throw error; toast(L("Resignation HR ko chala gaya", "Resignation sent to HR")); await reload(el); });
  })();
}, true);

async function viewDoc(f) {
  if (!f) return;
  const [{ data: v }, { data: dl }] = await Promise.all([sb.storage.from(BUCKET).createSignedUrl(f.path, 600), sb.storage.from(BUCKET).createSignedUrl(f.path, 600, { download: f.name })]);
  if (!v?.signedUrl) return toast(L("File nahi khuli", "Couldn't open the file"), true);
  const img = /^image\//.test(f.mime || "");
  modal({ title: f.name, wide: img, body: img ? `<div class="hr-imgv"><img src="${h(v.signedUrl)}" alt="${h(f.name)}"></div>` : `<div class="empty"><b>📄 ${h(f.name)}</b>${h(size(f.size))} · PDF</div>`,
    foot: `<span class="mu">${h(f.kind === "form16" ? "Form 16 · FY " + (f.fy || "") : DOCS().find((x) => x.k === f.kind)?.t || "")} · ${h(dt(f.uploaded_at))}</span><span style="flex:1"></span><a class="btn" href="${h(v.signedUrl)}" target="_blank" rel="noopener">${h(L("Naye tab mein kholo", "Open in new tab"))}</a><a class="btn primary" href="${h(dl?.signedUrl || v.signedUrl)}">${ic("download")}${h(L("Download", "Download"))}</a>` });
}
function sendBack(doc, el) {
  const m = modal({ title: L("Document wapas bhejo", "Send the document back"),
    body: `<p class="mu">${h(doc.name)}</p><label class="f" for="sbNote">${h(L("Kya galat hai? (employee ko dikhega)", "What's wrong? (the employee sees this)"))}</label><textarea class="input" id="sbNote" rows="3" maxlength="300" placeholder="${h(L("Jaise: photo saaf nahi hai, peeche ka hissa bhi daalo", "e.g. the photo isn't clear, add the back side too"))}"></textarea>`,
    foot: `<button type="button" class="btn" data-close>${h(L("Cancel", "Cancel"))}</button><button type="button" class="btn primary" id="sbGo">${h(L("Wapas bhejo", "Send back"))}</button>` });
  $("#sbGo", m).onclick = (e) => busy(e.target, async () => {
    const note = $("#sbNote", m).value.trim(); if (note.length < 3) throw new Error(L("Wajah likho", "Write what's wrong"));
    const { error } = await sb.from("emp_docs").update({ status: "bad", note }).eq("id", doc.id); if (error) throw error;
    closeModal(); toast(L("Wapas bhej diya — employee ko notification gaya", "Sent back — the employee is notified")); await reload(el);
  });
}

// ---------------------------------------------------------------- letters: data → the letter
function defaults(kind, d) {
  const { p, e, cfg, lp, boss, team } = d;
  const base = {
    date: today(), name: p.full_name, code: e.emp_code || "", designation: p.designation || roleLabel(p), department: e.department || team?.name || "",
    location: e.work_location || "Mumbai", doj: p.joined_on || day0(p.created_at), boss: boss ? boss.full_name + (boss.designation ? ` (${boss.designation})` : "") : "", address: e.address || "", extra: "",
  };
  const pay = { ctc_annual: Math.round(+e.ctc_annual || 0), parts: e.ctc_parts?.length ? e.ctc_parts : ctcSplit(e.ctc_annual), probation: e.probation_months ?? 6, notice: e.notice_days ?? 30, hours: hoursText(cfg) };
  const open = d.resign.find((r) => r.status === "accepted");
  const exit = { resign_date: e.resign_date || day0(open?.created_at) || "", last_day: e.exit_date || open?.last_day || "" };
  return {
    offer: { ...base, ...pay, valid_till: addDays(today(), 7) },
    appointment: { ...base, ...pay, leave: leaveText(lp), late: lateText(cfg) },
    ctc: { ...base, ctc_annual: pay.ctc_annual, parts: pay.parts },
    relieving: { ...base, ...exit },
    experience: { ...base, ...exit, conduct: `During this period ${first(p.full_name)} was sincere, hardworking and a good team member, and the conduct was found to be good.` },
    fnf: { ...base, ...exit, paid_on: e.fnf_paid_on || "", mode: "Bank transfer", rows: [
      { label: "Salary for the days worked in the last month", amt: 0, t: "earn" }, { label: "Leave encashment", amt: 0, t: "earn" }, { label: "Incentive / bonus due", amt: 0, t: "earn" },
      { label: "Notice period shortfall", amt: 0, t: "ded" }, { label: "Advance / other recovery", amt: 0, t: "ded" }] },
  }[kind];
}
const dataOf = (l, d) => JSON.parse(JSON.stringify({ ...defaults(l.kind, d), ...(l.data || {}) }));   // a copy: editing never touches the letter until it is saved
const fnfTot = (rows) => { const earn = (rows || []).filter((r) => r.t !== "ded").reduce((a, r) => a + (+r.amt || 0), 0), ded = (rows || []).filter((r) => r.t === "ded").reduce((a, r) => a + (+r.amt || 0), 0); return { earn, ded, net: earn - ded }; };

const imgOk = (s) => typeof s === "string" && /^(data:image\/(png|jpe?g|webp|gif);base64,|https:\/\/)/.test(s);
function ctcTable(parts, annual) {
  const T = ctcTot(parts), row = (p) => `<tr><td>${h(p.label)}</td><td class="n">${rs(p.m)}</td><td class="n">${rs(p.m * 12)}</td></tr>`;
  const grp = (g) => (parts || []).filter((p) => p.grp === g).map(row).join("");
  return `<table class="hl-t"><thead><tr><th>Component</th><th class="n">Monthly</th><th class="n">Annual</th></tr></thead><tbody>
    <tr class="g"><td colspan="3">A. Earnings</td></tr>${grp("earn")}<tr class="s"><td>Gross salary (A)</td><td class="n">${rs(T.earn)}</td><td class="n">${rs(T.earn * 12)}</td></tr>
    <tr class="g"><td colspan="3">B. Employer's contributions</td></tr>${grp("employer")}<tr class="s"><td>Total (B)</td><td class="n">${rs(T.er)}</td><td class="n">${rs(T.er * 12)}</td></tr>
    <tr class="tot"><td>Cost to Company — CTC (A + B)</td><td class="n">${rs(T.ctcM)}</td><td class="n">${rs(T.ctcM * 12)}</td></tr>
    <tr class="g"><td colspan="3">C. Deductions from salary</td></tr>${grp("deduct")}<tr class="s"><td>Total deductions (C)</td><td class="n">${rs(T.ded)}</td><td class="n">${rs(T.ded * 12)}</td></tr>
    <tr class="tot net"><td>Estimated take-home (A − C)</td><td class="n">${rs(T.net)}</td><td class="n">${rs(T.net * 12)}</td></tr></tbody></table>
    <p class="hl-sm">Income tax (TDS) is deducted as per law and is not shown above. Professional tax as per the Maharashtra slab (₹300 in February).${annual && Math.abs(T.ctcM * 12 - annual) > 12 ? ` The components above add up to ${rs(T.ctcM * 12)} a year.` : ""}</p>`;
}
const P = (s) => `<p>${s}</p>`;
const B = (s) => `<b>${h(s || "—")}</b>`;
function letterHtml(kind, x, co, row) {
  const cn = co.name || "Genesis Infoserve Pvt. Ltd.", fn = first(x.name), LT = LETTERS()[kind];
  const contact = [co.mobile || co.contact, co.email, co.website].filter(Boolean).join(" · ");
  const head = `<header class="hl-lh">${imgOk(co.logo) ? `<img src="${h(co.logo)}" alt="">` : ""}<div><b>${h(cn)}</b>${co.address ? `<span>${h(co.address)}</span>` : ""}${contact ? `<span>${h(contact)}</span>` : ""}${co.gstin ? `<span>GSTIN ${h(co.gstin)}${co.pan ? " · PAN " + h(co.pan) : ""}</span>` : ""}</div></header>
    <div class="hl-meta"><span>Ref: ${h(`${(cn.match(/[A-Z]/g) || ["G"]).slice(0, 3).join("")}/HR/${LT.code}/${x.code || "—"}`)}</span><span>Date: ${h(dt(x.date))}</span></div>`;
  const to = `<div class="hl-to"><span>To,</span><b>${h(x.name)}</b>${x.code ? `<span>Employee code: ${h(x.code)}</span>` : ""}${x.address ? `<span>${h(x.address)}</span>` : ""}</div>`;
  const sign = `<div class="hl-sign"><span>For <b>${h(cn)}</b></span>${imgOk(co.stamp) ? `<img src="${h(co.stamp)}" alt="">` : `<div class="hl-gap"></div>`}<b>Authorised Signatory</b><span>Human Resources</span></div>`;
  const extra = x.extra ? x.extra.split(/\n+/).map((s) => P(h(s))).join("") : "";
  const ctcW = x.ctc_annual ? `${B(rs(x.ctc_annual))} (${h(amountWords(x.ctc_annual))})` : B("as discussed");
  let body = "";
  if (kind === "offer") {
    const acc = row?.status === "accepted" ? `<p>Accepted by <b>${h(row.accept_name)}</b> on ${h(dt(row.answered_at))} (accepted online on the company CRM).</p>` : `<p>Name: ______________________ &nbsp; Signature: ______________ &nbsp; Date: __________</p>`;
    body = `<h2 class="hl-sub">Subject: Offer of employment — ${h(x.designation)}</h2><p>Dear ${h(fn)},</p>
      ${P(`We are pleased to offer you the position of ${B(x.designation)}${x.department ? ` in the ${B(x.department)} department` : ""} at ${B(cn)}, based at our ${B(x.location)} office.${x.boss ? ` You will report to ${B(x.boss)}.` : ""}`)}
      ${P(`Your date of joining will be ${B(dt(x.doj))}.`)}
      ${P(`Your annual Cost to Company (CTC) will be ${ctcW}. The salary break-up is given in your CTC letter.`)}
      ${P(`You will be on probation for ${B(x.probation + " months")} from your date of joining. On completing it successfully, your employment will be confirmed in writing.`)}
      ${P(`Office hours: ${h(x.hours)}.`)}
      ${P(`This offer is subject to the verification of the documents you give us (identity, address, education and previous employment) and to a satisfactory reference check. A detailed appointment letter will be issued on joining.`)}
      ${extra}
      ${P(`Please accept this offer by ${B(dt(x.valid_till))}. We look forward to welcoming you to the team.`)}
      ${sign}<div class="hl-acc"><h3>Acceptance</h3><p>I have read and understood the above and accept the offer of employment on these terms.</p>${acc}</div>`;
  } else if (kind === "appointment") {
    const cl = [
      ["Position", `You are appointed as ${B(x.designation)}${x.department ? ` in the ${B(x.department)} department` : ""}, at our ${B(x.location)} office${x.boss ? `, reporting to ${B(x.boss)}` : ""}. The company may change your reporting or responsibilities, or transfer you to another office or a customer's site, as business needs.`],
      ["Date of joining and probation", `Your appointment is effective from ${B(dt(x.doj))}. You will be on probation for ${B(x.probation + " months")}, which the company may extend. Your confirmation will be given in writing.`],
      ["Remuneration", `Your Cost to Company (CTC) is ${ctcW} per year, as broken up in the annexure. Salary is paid monthly into your bank account, after deductions required by law. Your salary is confidential.`],
      ["Working hours and attendance", `${h(x.hours)}. ${h(x.late)}`],
      ["Leave", h(x.leave)],
      ["Notice period", `Either side may end this employment by giving ${B(x.notice + " days")}' written notice, or salary in place of the notice period. Resignation is submitted on the company CRM. On leaving, you will hand over your work and return all company property.`],
      ["Confidentiality", `Customer lists, contacts, prices, quotations, vendor terms and all data in the company CRM are confidential. You will not copy, share or take them, during or after your employment.`],
      ["Conduct", `You will follow the company's rules and policies as they stand from time to time. Misconduct, dishonesty or breach of these terms can lead to disciplinary action, including termination.`],
      ["Documents", `This appointment is based on the documents and details you have given us. If any of them is found to be false, the appointment may be withdrawn.`],
    ];
    body = `<h2 class="hl-sub">Subject: Letter of appointment</h2><p>Dear ${h(fn)},</p>
      ${P(`Further to our offer and your acceptance, we are pleased to appoint you on the following terms:`)}
      <ol class="hl-ol">${cl.map(([a, b]) => `<li><b>${h(a)}.</b> ${b}</li>`).join("")}</ol>${extra}
      ${P(`Please sign a copy of this letter as your acceptance. We wish you a long and rewarding career with us.`)}${sign}
      ${x.parts?.length ? `<div class="hl-annex" data-pdf-break><h2 class="hl-sub">Annexure — salary structure</h2>${P(`Name: ${B(x.name)} · Designation: ${B(x.designation)}`)}${ctcTable(x.parts, x.ctc_annual)}</div>` : ""}`;
  } else if (kind === "ctc") {
    body = `<h2 class="hl-sub">Subject: Salary structure (CTC)</h2><p>Dear ${h(fn)},</p>
      ${P(`Your annual Cost to Company (CTC) as ${B(x.designation)} is ${ctcW}. The break-up is below:`)}${ctcTable(x.parts, x.ctc_annual)}${extra}${sign}`;
  } else if (kind === "relieving") {
    body = `<h2 class="hl-sub">Subject: Relieving letter</h2><p>Dear ${h(fn)},</p>
      ${P(`This is with reference to your resignation${x.resign_date ? ` dated ${B(dt(x.resign_date))}` : ""}. We confirm that you are relieved from the services of ${B(cn)} at the close of working hours on ${B(dt(x.last_day))}.`)}
      ${P(`You worked with us as ${B(x.designation)} from ${B(dt(x.doj))} to ${B(dt(x.last_day))}. Your Full & Final settlement will be made as per company policy.`)}
      ${P(`Please remember that the confidentiality of the company's and its customers' information continues after you leave.`)}${extra}
      ${P(`We thank you for your contribution and wish you the very best for the future.`)}${sign}`;
  } else if (kind === "experience") {
    body = `<h2 class="hl-sub hl-c">To whom it may concern</h2>
      ${P(`This is to certify that ${B(x.name)}${x.code ? ` (employee code ${h(x.code)})` : ""} worked with ${B(cn)} as ${B(x.designation)}${x.department ? ` in the ${B(x.department)} department` : ""} from ${B(dt(x.doj))} to ${B(dt(x.last_day))}.`)}
      ${x.conduct ? P(h(x.conduct)) : ""}${extra}${P(`We wish ${h(fn)} every success in the future.`)}${sign}`;
  } else if (kind === "fnf") {
    const T = fnfTot(x.rows), r = (t) => (x.rows || []).filter((q) => (t === "ded") === (q.t === "ded")).map((q) => `<tr><td>${h(q.label)}</td><td class="n">${rs(q.amt)}</td></tr>`).join("");
    body = `<h2 class="hl-sub">Subject: Full & Final settlement</h2><p>Dear ${h(fn)},</p>
      ${P(`Here is your Full & Final settlement for your employment as ${B(x.designation)} from ${B(dt(x.doj))} to ${B(dt(x.last_day))}.`)}
      <table class="hl-t"><thead><tr><th>Particulars</th><th class="n">Amount</th></tr></thead><tbody>
        <tr class="g"><td colspan="2">A. Payable to you</td></tr>${r("earn")}<tr class="s"><td>Total (A)</td><td class="n">${rs(T.earn)}</td></tr>
        <tr class="g"><td colspan="2">B. Recoverable</td></tr>${r("ded")}<tr class="s"><td>Total (B)</td><td class="n">${rs(T.ded)}</td></tr>
        <tr class="tot net"><td>Net ${T.net < 0 ? "recoverable" : "payable"} (A − B)</td><td class="n">${rs(Math.abs(T.net))}</td></tr></tbody></table>
      ${P(`Amount in words: ${B(amountWords(Math.abs(T.net)))}.`)}
      ${x.paid_on ? P(`Paid on ${B(dt(x.paid_on))} by ${h(x.mode || "bank transfer")}.`) : P(`It will be paid by ${h(x.mode || "bank transfer")}.`)}
      ${extra}${P(`With this, all dues between you and the company are settled.`)}${sign}`;
  }
  return `<article class="hl-doc">${head}${kind === "experience" ? "" : to}${body}</article>`;
}
async function letterPdf(l) {
  const [{ htmlToPdf, saveBlob }] = await Promise.all([import("./qpdf.js")]);
  const x = dataOf(l, F.d), t = LETTERS()[l.kind].t;
  const r = await htmlToPdf((root) => { root.innerHTML = letterHtml(l.kind, x, F.d.co, l); }, { title: `${t} — ${x.name}` });
  saveBlob(r.blob, `${t.replace(/[^\w]+/g, "-")}-${x.name.replace(/[^\w]+/g, "-")}.pdf`);
}

function openLetter(l, el) {
  if (!l) return;
  const x = dataOf(l, F.d), ask = !F.hr && l.status === "sent" && l.needs_accept && l.user_id === S.me.id;
  const m = modal({ title: LETTERS()[l.kind].t, wide: true,
    body: `<div class="hl-wrap">${letterHtml(l.kind, x, F.d.co, l)}</div>${ask ? `<div class="hl-ask">
      <b>✍️ ${h(L("Offer accept karo", "Accept this offer"))}</b>
      <label class="hl-ck"><input type="checkbox" id="hlOk"> ${h(L("Maine offer padh liya hai aur in terms pe accept karta/karti hoon.", "I have read the offer and accept it on these terms."))}</label>
      <label class="f" for="hlName">${h(L("Apna poora naam likho (yahi aapka signature hai)", "Type your full name (this is your signature)"))}</label><input class="input" id="hlName" maxlength="80" autocomplete="name" placeholder="${h(F.d.p.full_name)}">
      <div class="row"><button type="button" class="btn primary" id="hlYes" disabled>✓ ${h(L("Accept karo", "Accept offer"))}</button><button type="button" class="btn ghost" id="hlNo">${h(L("Mana karna hai", "Decline"))}</button></div></div>` : ""}`,
    foot: `<span class="mu">${h(letterBadge(l)[1])}</span><span style="flex:1"></span><button type="button" class="btn" id="hlPdf">${ic("download")}PDF</button>${F.hr && l.status !== "accepted" ? `<button type="button" class="btn primary" id="hlEd">${h(l.status === "draft" ? L("Review & bhejo", "Review & send") : L("Badlo & dobara bhejo", "Edit & resend"))}</button>` : ""}` });
  $("#hlPdf", m).onclick = (e) => busy(e.target, () => letterPdf(l));
  $("#hlEd", m)?.addEventListener("click", () => editLetter(l, el));
  if (!ask) return;
  const ok = $("#hlOk", m), nm = $("#hlName", m), yes = $("#hlYes", m);
  const chk = () => { yes.disabled = !(ok.checked && nm.value.trim().length >= 3); };
  ok.onchange = chk; nm.oninput = chk;
  yes.onclick = () => busy(yes, async () => {
    const { error } = await sb.rpc("hr_letter_answer", { p_id: l.id, p_accept: true, p_name: nm.value.trim(), p_note: null }); if (error) throw error;
    closeModal(); toast("🎉 " + L("Offer accept ho gaya — welcome!", "Offer accepted — welcome aboard!")); await reload(el, "letters");
  });
  $("#hlNo", m).onclick = async () => {
    const mm = modal({ title: L("Offer mana karna", "Decline the offer"), body: `<label class="f" for="hlWhy">${h(L("Wajah (HR ko dikhegi)", "Reason (HR sees this)"))}</label><textarea class="input" id="hlWhy" rows="3" maxlength="400"></textarea>`,
      foot: `<button type="button" class="btn" data-close>${h(L("Cancel", "Cancel"))}</button><button type="button" class="btn cfm-bad" id="hlNoGo">${h(L("Mana karo", "Decline"))}</button>` });
    $("#hlNoGo", mm).onclick = (e) => busy(e.target, async () => {
      const why = $("#hlWhy", mm).value.trim(); if (why.length < 3) throw new Error(L("Wajah likho", "Write a reason"));
      const { error } = await sb.rpc("hr_letter_answer", { p_id: l.id, p_accept: false, p_name: null, p_note: why }); if (error) throw error;
      closeModal(); toast(L("HR ko bata diya", "HR has been told")); await reload(el, "letters");
    });
  };
}

// ---- HR: review a drafted letter, change what's needed (live preview), send
const FIELDS = () => ({
  date: [L("Letter ki date", "Letter date"), "date"], name: [L("Naam", "Name"), "text"], designation: [L("Designation", "Designation"), "text"], department: [L("Department", "Department"), "text"],
  location: [L("Office", "Location"), "text"], boss: [L("Report karega", "Reports to"), "text"], doj: [L("Joining date", "Date of joining"), "date"], ctc_annual: [L("CTC (₹ saal ka)", "CTC (₹ per year)"), "num"],
  probation: [L("Probation (mahine)", "Probation (months)"), "num"], notice: [L("Notice (din)", "Notice (days)"), "num"], hours: [L("Office timing", "Office hours"), "text"], valid_till: [L("Accept karne ki last date", "Accept by"), "date"],
  leave: [L("Leave", "Leave"), "area"], late: [L("Late / attendance", "Late / attendance"), "area"], resign_date: [L("Resign ki date", "Resigned on"), "date"], last_day: [L("Last working day", "Last working day"), "date"],
  conduct: [L("Remarks", "Remarks"), "area"], paid_on: [L("Paid on", "Paid on"), "date"], mode: [L("Kaise diya", "Paid by"), "text"], extra: [L("Extra paragraph (optional)", "Extra paragraph (optional)"), "area"],
});
const KF = {
  offer: ["date", "designation", "department", "location", "boss", "doj", "ctc_annual", "probation", "notice", "hours", "valid_till", "extra"],
  appointment: ["date", "designation", "department", "location", "boss", "doj", "ctc_annual", "probation", "notice", "hours", "late", "leave", "extra"],
  ctc: ["date", "designation", "ctc_annual", "extra"],
  relieving: ["date", "designation", "doj", "resign_date", "last_day", "extra"],
  experience: ["date", "designation", "department", "doj", "last_day", "conduct", "extra"],
  fnf: ["date", "designation", "doj", "last_day", "paid_on", "mode", "extra"],
};
function editLetter(l, el) {
  const d = F.d, x = dataOf(l, d), FD = FIELDS(), hasPay = ["offer", "appointment", "ctc"].includes(l.kind);
  const inp = (k) => { const [t, ty] = FD[k]; return `<div class="hr-fd ${ty === "area" ? "wide" : ""}"><label class="f" for="le_${k}">${h(t)}</label>${ty === "area" ? `<textarea class="input" id="le_${k}" data-k="${k}" rows="${k === "extra" ? 2 : 3}" maxlength="1500">${h(x[k] ?? "")}</textarea>` : `<input class="input" id="le_${k}" data-k="${k}" type="${ty === "date" ? "date" : "text"}" ${ty === "num" ? 'inputmode="numeric"' : ""} value="${h(x[k] ?? "")}">`}</div>`; };
  const partsHtml = () => `<div class="hl-parts"><div class="hl-ph"><b>${h(L("CTC breakup (mahine ka ₹)", "CTC breakup (₹ per month)"))}</b><button type="button" class="btn sm ghost" id="leSplit">↻ ${h(L("CTC se dobara", "Re-split from CTC"))}</button></div>
    ${(x.parts || []).map((p, i) => `<label class="hl-pr ${p.grp}"><span>${h(p.label)}</span><input class="input" data-pi="${i}" inputmode="numeric" value="${h(p.m)}"></label>`).join("")}<div class="hl-ptot" id="lePt"></div></div>`;
  const rowsHtml = () => `<div class="hl-parts"><div class="hl-ph"><b>${h(L("F&F hisaab (₹)", "F&F calculation (₹)"))}</b><button type="button" class="btn sm ghost" id="leRow">＋ ${h(L("Line", "Line"))}</button></div>
    ${(x.rows || []).map((r, i) => `<div class="hl-fr"><select class="input" data-ri="${i}" data-f="t"><option value="earn" ${r.t !== "ded" ? "selected" : ""}>＋</option><option value="ded" ${r.t === "ded" ? "selected" : ""}>−</option></select><input class="input" data-ri="${i}" data-f="label" value="${h(r.label)}" maxlength="120"><input class="input n" data-ri="${i}" data-f="amt" inputmode="decimal" value="${h(r.amt)}"></div>`).join("")}<div class="hl-ptot" id="lePt"></div></div>`;
  const m = modal({ title: `${LETTERS()[l.kind].ic} ${LETTERS()[l.kind].t} — ${d.p.full_name}`, wide: true,
    body: `<div class="hl-ed"><form class="hl-form" id="leF" autocomplete="off"><div class="hr-grid">${KF[l.kind].map(inp).join("")}</div><div id="leX">${hasPay ? partsHtml() : l.kind === "fnf" ? rowsHtml() : ""}</div></form>
      <div class="hl-prev"><div class="hl-pl">${h(L("Preview — employee ko aisa dikhega", "Preview — what the employee gets"))}</div><div class="hl-wrap" id="lePrev"></div></div></div>`,
    foot: `<span class="mu" id="leInfo">${h(l.status === "draft" ? L("Apne aap bana draft", "Auto-drafted") : L("Bheja ", "Sent ") + dt(l.sent_at))}</span><span style="flex:1"></span>
      <button type="button" class="btn" data-close>${h(L("Cancel", "Cancel"))}</button>${l.status === "draft" ? `<button type="button" class="btn" id="leSave">${h(L("Draft save", "Save draft"))}</button>` : ""}
      <button type="button" class="btn primary" id="leSend">✉️ ${h(L(`${first(d.p.full_name)} ko bhejo`, `Send to ${first(d.p.full_name)}`))}</button>` });
  m.classList.add("hl-modal");
  const read = () => {
    $$("[data-k]", m).forEach((i) => { const k = i.dataset.k; x[k] = FD[k][1] === "num" ? Math.max(0, Math.round(+String(i.value).replace(/[^\d.]/g, "") || 0)) : i.value; });
    $$("[data-pi]", m).forEach((i) => { x.parts[+i.dataset.pi].m = Math.round(+String(i.value).replace(/[^\d.]/g, "") || 0); });
    $$("[data-ri]", m).forEach((i) => { const r = x.rows[+i.dataset.ri]; if (i.dataset.f === "amt") r.amt = +String(i.value).replace(/[^\d.]/g, "") || 0; else r[i.dataset.f] = i.value; });
  };
  const paint = () => {
    $("#lePrev", m).innerHTML = letterHtml(l.kind, x, d.co, l);
    const pt = $("#lePt", m);
    if (pt && hasPay) { const T = ctcTot(x.parts), off = Math.abs(T.ctcM * 12 - x.ctc_annual) > 12; pt.innerHTML = `<span>CTC ${rs(T.ctcM)}/${L("mahina", "month")} = <b>${rs(T.ctcM * 12)}</b>/${L("saal", "year")}</span><span>${L("Haath mein", "Take-home")} ≈ <b>${rs(T.net)}</b></span>${off ? `<span class="bad">⚠ ${h(L("CTC se match nahi", "Doesn't match the CTC"))}</span>` : ""}`; }
    if (pt && l.kind === "fnf") { const T = fnfTot(x.rows); pt.innerHTML = `<span>${L("Net", "Net")} ${T.net < 0 ? L("wasooli", "recoverable") : L("dena hai", "payable")}: <b>${rs(Math.abs(T.net))}</b></span>`; }
  };
  const redrawX = () => { $("#leX", m).innerHTML = hasPay ? partsHtml() : rowsHtml(); paint(); };
  let lastCtc = x.ctc_annual;
  $("#leF", m).addEventListener("input", () => {
    read();
    if (hasPay && x.ctc_annual !== lastCtc) { lastCtc = x.ctc_annual; x.parts = ctcSplit(x.ctc_annual); $$("[data-pi]", m).forEach((i) => { i.value = x.parts[+i.dataset.pi]?.m ?? 0; }); if ($$("[data-pi]", m).length !== x.parts.length) return redrawX(); }
    paint();
  });
  $("#leF", m).addEventListener("change", (e) => { if (e.target.matches("select[data-ri]")) { read(); paint(); } });
  m.addEventListener("click", (e) => {
    if (e.target.closest("#leSplit")) { read(); x.parts = ctcSplit(x.ctc_annual); redrawX(); }
    if (e.target.closest("#leRow")) { read(); x.rows.push({ label: "", amt: 0, t: "earn" }); redrawX(); }
  });
  paint();
  const hrFields = () => {
    if (hasPay) return { designation: x.designation, joined_on: x.doj, department: x.department, work_location: x.location, ctc_annual: x.ctc_annual || "", ctc_parts: x.parts, probation_months: x.probation, notice_days: x.notice };
    if (l.kind === "fnf") return { fnf_amount: fnfTot(x.rows).net, ...(x.paid_on ? { fnf_paid_on: x.paid_on, fnf_status: "paid" } : {}) };
    return x.last_day ? { exit_date: x.last_day } : {};
  };
  const save = async (send) => {
    read();
    if (!x.name || !x.designation) throw new Error(L("Naam aur designation chahiye", "Name and designation are needed"));
    if (hasPay && !x.ctc_annual) throw new Error(L("CTC daalo", "Enter the CTC"));
    if (["relieving", "experience", "fnf"].includes(l.kind) && !x.last_day) throw new Error(L("Last working day daalo", "Enter the last working day"));
    const data = JSON.parse(JSON.stringify(x));
    const r1 = await sb.rpc("hr_save", { p_user: l.user_id, p: hrFields() }); if (r1.error) throw r1.error;
    const r2 = await sb.rpc(send ? "hr_letter_send" : "hr_letter_save", { p_id: l.id, p_data: data }); if (r2.error) throw r2.error;
  };
  $("#leSave", m)?.addEventListener("click", (e) => busy(e.target, async () => { await save(false); closeModal(); toast("✓ " + L("Draft save ho gaya", "Draft saved")); await reload(el, "letters"); }));
  $("#leSend", m).onclick = async (e) => {
    if (!(await confirmBox(L(`${LETTERS()[l.kind].t} ${d.p.full_name} ko bhej dein? Unhe notification jayega${l.needs_accept ? " aur unhe accept karna hoga" : ""}.`, `Send the ${LETTERS()[l.kind].t.toLowerCase()} to ${d.p.full_name}? They get a notification${l.needs_accept ? " and must accept it" : ""}.`), L("Haan, bhejo", "Yes, send"), { icon: "✉️" }))) return;
    busy(e.target, async () => { await save(true); closeModal(); toast("✉️ " + L("Bhej diya", "Sent")); await reload(el, "letters"); });
  };
}

// ---------------------------------------------------------------- People Desk
const DK = { f: "all", q: "", rows: null };
async function desk(el) {
  const { data, error } = await sb.rpc("hr_overview"); if (error) throw error;
  DK.rows = (data || []).filter((r) => r.role !== "admin" || r.has_file);
  drawDesk(el);
}
function deskState(r) {
  const t = today();
  if (r.exit_date && r.exit_date < t) return r.fnf === "pending" || r.fnf === "processing" ? ["bad", L("Exit · F&F baaki", "Exited · F&F pending")] : ["", L("Exit", "Exited") + " " + dt(r.exit_date)];
  if (r.resign?.status === "submitted") return ["warn", L("Resign kiya — decide karo", "Resigned — decide")];
  if (r.resign?.status === "accepted" || r.exit_date) return ["warn", L("Notice · last day ", "Notice · last day ") + dt(r.resign?.last_day || r.exit_date)];
  if (!r.active) return ["", L("Login band", "Login off")];
  return ["good", L("Active", "Active")];
}
const FILTERS = () => [
  ["check", "🔎", L("Documents check karne", "Documents to verify"), (r) => r.to_check > 0, (rs_) => rs_.reduce((a, r) => a + r.to_check, 0)],
  ["send", "✉️", L("Letters bhejne", "Letters to send"), (r) => r.drafts > 0, (rs_) => rs_.reduce((a, r) => a + (r.active ? r.drafts : 0), 0)],
  ["offer", "⏳", L("Offer accept baaki", "Offers awaiting acceptance"), (r) => r.offer === "sent"],
  ["docs", "📁", L("Documents adhoore", "Documents incomplete"), (r) => r.active && r.req_done < 4],
  ["resign", "📝", L("Resignation / notice", "Resignations / notice"), (r) => !!r.resign],
  ["fnf", "🧾", L("F&F baaki", "F&F pending"), (r) => ["pending", "processing"].includes(r.fnf)],
];
function drawDesk(el) {
  const rows = DK.rows, FL = FILTERS(), f = FL.find((x) => x[0] === DK.f);
  const q = DK.q.toLowerCase(), list = rows.filter((r) => (DK.f === "all" ? r.active || r.exit_date : DK.f === "exited" ? !r.active || (r.exit_date && r.exit_date < today()) : f[3](r))
    && (!q || [r.name, r.code, r.department, r.designation].some((v) => String(v || "").toLowerCase().includes(q))));
  el.innerHTML = `<div class="hr-desk">
    <div class="hr-tiles">${FL.map(([k, i, t, fn, cnt]) => { const n = cnt ? cnt(rows) : rows.filter(fn).length; return `<button type="button" class="card hr-tile ${DK.f === k ? "on" : ""} ${n ? "has" : ""}" data-f="${k}"><span>${i}</span><b>${n}</b><i>${h(t)}</i></button>`; }).join("")}</div>
    <div class="toolbar"><input class="input grow" id="hrQ" type="search" placeholder="${h(L("Naam / code / department dhoondo", "Search name / code / department"))}" value="${h(DK.q)}">
      <div class="chips boxes"><button type="button" class="chip ${DK.f === "all" ? "on" : ""}" data-f="all">${h(L("Sab", "Everyone"))}</button><button type="button" class="chip ${DK.f === "exited" ? "on" : ""}" data-f="exited">${h(L("Exit ho chuke", "Exited"))}</button></div>
      <button type="button" class="btn" id="f16Bulk">🧾 ${h(L("Form 16 bulk upload", "Form 16 bulk upload"))}</button></div>
    <div class="card"><div class="tbl-wrap"><table class="tbl hr-tbl"><thead><tr><th>${h(L("Employee", "Employee"))}</th><th>${h(L("Code", "Code"))}</th><th>${h(L("Joining", "Joined"))}</th><th>${h(L("Documents", "Documents"))}</th><th>${h(L("Letters", "Letters"))}</th><th>${h(L("Status", "Status"))}</th></tr></thead>
    <tbody>${list.map((r) => {
      const u = person(r.id) || { id: r.id, full_name: r.name }, [sc, sl] = deskState(r);
      const lt = r.drafts && r.active ? `<span class="badge warn">${r.drafts} ${h(L("bhejne", "to send"))}</span>` : r.offer === "sent" ? `<span class="badge info">${h(L("Offer: wait", "Offer: waiting"))}</span>` : r.offer === "accepted" ? `<span class="badge good">${h(L("Offer ✓", "Offer accepted"))}</span>` : r.offer === "declined" ? `<span class="badge bad">${h(L("Offer mana", "Offer declined"))}</span>` : `<span class="mu">—</span>`;
      return `<tr data-go="${h(r.id)}"><td><div class="hr-who">${avatar(u, 30)}<div><b class="co">${h(r.name)}</b><span class="sub">${h([r.designation || roleLabel({ role: r.role }), r.department].filter(Boolean).join(" · "))}</span></div></div></td>
        <td>${h(r.code || "—")}</td><td>${h(dt(r.joined_on))}</td>
        <td><div class="hr-mini"><i style="--p:${Math.round((r.req_done / 4) * 100)}"></i><span>${r.req_done}/4</span>${r.to_check ? `<span class="badge info">${r.to_check} ${h(L("check", "to check"))}</span>` : ""}</div></td>
        <td>${lt}</td><td><span class="badge ${sc}">${h(sl)}</span></td></tr>`;
    }).join("") || `<tr><td colspan="6"><div class="empty">${h(L("Koi nahi", "Nobody here"))}</div></td></tr>`}</tbody></table></div></div>
    <p class="hr-foot">✨ ${h(L("Naya user banate hi uska employee code + offer / appointment / CTC letter draft apne aap ban jaata hai — aapko bas check karke bhejna hai.", "When a new user is created, their employee code and offer / appointment / CTC drafts are made automatically — you only check and send."))}</p></div>`;
  el.onclick = (e) => {
    const fb = e.target.closest("[data-f]"); if (fb) { DK.f = DK.f === fb.dataset.f && fb.dataset.f !== "all" ? "all" : fb.dataset.f; return drawDesk(el); }
    if (e.target.closest("#f16Bulk")) return f16Bulk(el);
    const tr = e.target.closest("[data-go]"); if (tr) location.hash = "#/hr/" + tr.dataset.go;
  };
  el.onchange = null;
  const qi = $("#hrQ", el); qi.oninput = () => { DK.q = qi.value; const pos = qi.selectionStart; drawDesk(el); const n = $("#hrQ", el); n.focus(); n.setSelectionRange(pos, pos); };
}

// ---- Form 16 bulk: many PDFs → match each to an employee by PAN / employee code / name in the file name
const norm = (x) => String(x || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
function f16Match(fname, people) {
  const n = norm(fname.replace(/\.pdf$/i, "")), flat = n.replace(/ /g, "");
  const pans = flat.match(/[A-Z]{5}[0-9]{4}[A-Z]/g) || [];
  for (const pn of pans) { const p = people.find((x) => x.pan === pn); if (p) return [p.id, "PAN"]; }
  const words = n.split(" ");
  const byCode = people.filter((x) => x.code && (words.includes(norm(x.code).replace(/ /g, "")) || (norm(x.code).length >= 4 && flat.includes(norm(x.code).replace(/ /g, "")))));
  if (byCode.length === 1) return [byCode[0].id, L("Code", "Code")];
  const byName = people.filter((x) => { const w = norm(x.name).split(" ").filter((t) => t.length >= 3); return w.length && w.every((t) => words.includes(t)); });
  if (byName.length === 1) return [byName[0].id, L("Naam", "Name")];
  const byFirst = people.filter((x) => { const w = norm(x.name).split(" ").filter((t) => t.length >= 3); return w.length > 1 && w.slice(0, 2).every((t) => words.includes(t)); });
  if (byFirst.length === 1) return [byFirst[0].id, L("Naam", "Name")];
  return ["", ""];
}
async function f16Bulk(el) {
  const { data: eh, error } = await sb.from("emp_hr").select("user_id, pan_no, emp_code"); if (error) return fail(error);
  const ex = new Map((eh || []).map((r) => [r.user_id, r]));
  const people = DK.rows.map((r) => ({ id: r.id, name: r.name, code: r.code || ex.get(r.id)?.emp_code || "", pan: (ex.get(r.id)?.pan_no || "").toUpperCase(), off: !r.active }))
    .sort((a, b) => a.off - b.off || a.name.localeCompare(b.name));
  let items = [];
  const m = modal({ title: "🧾 " + L("Form 16 — sabka ek saath", "Form 16 — everyone at once"), wide: true,
    body: `<div class="f16b"><div class="f16b-top"><div><label class="f" for="f16bFy">${h(L("Financial year", "Financial year"))}</label>${fySelect("f16bFy")}</div>
      <label class="btn primary hr-up">${ic("upload")}${h(L("PDFs chuno", "Pick the PDFs"))}<input type="file" class="sr" id="f16bIn" accept="application/pdf" multiple></label></div>
      <p class="mu">${h(L("File ke naam mein PAN (jaise ABCDE1234F), employee code ya naam ho to apne aap match ho jayega. Jo match na ho, list se chuno.", "If the file name has the PAN (like ABCDE1234F), the employee code or the name, it matches by itself. Pick the rest from the list."))}</p>
      <div id="f16bList"></div></div>`,
    foot: `<span class="mu" id="f16bSum"></span><span style="flex:1"></span><button type="button" class="btn" data-close>${h(L("Cancel", "Cancel"))}</button><button type="button" class="btn primary" id="f16bGo" disabled>${h(L("Upload karo", "Upload"))}</button>` });
  const opts = (sel) => `<option value="">— ${h(L("chhodo", "skip"))} —</option>` + people.map((p) => `<option value="${h(p.id)}" ${p.id === sel ? "selected" : ""}>${h(p.name)}${p.code ? " · " + h(p.code) : ""}${p.off ? " (" + h(L("exit", "exited")) + ")" : ""}</option>`).join("");
  const sum = () => {
    const n = items.filter((x) => x.uid && !x.done).length, dup = new Set(), twice = items.filter((x) => x.uid && (dup.has(x.uid) || !dup.add(x.uid))).length;
    $("#f16bSum", m).textContent = items.length ? `${n} / ${items.length} ${L("match", "matched")}${twice ? " · ⚠️ " + L("ek employee ko 2 file", "one employee has 2 files") : ""}` : "";
    $("#f16bGo", m).disabled = !n;
  };
  const draw = () => {
    $("#f16bList", m).innerHTML = items.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${h(L("File", "File"))}</th><th>${h(L("Employee", "Employee"))}</th><th></th></tr></thead><tbody>${items.map((x, i) =>
      `<tr class="${x.done ? "f16ok" : ""}"><td><span class="co">📄 ${h(x.f.name)}</span><span class="sub">${h(size(x.f.size))}</span></td>
        <td><select class="input" data-i="${i}" aria-label="${h(L("Employee chuno", "Pick the employee"))}" ${x.done ? "disabled" : ""}>${opts(x.uid)}</select></td>
        <td>${x.done ? `<span class="badge good">✓ ${h(L("Ho gaya", "Done"))}</span>` : x.err ? `<span class="badge bad" title="${h(x.err)}">✗ ${h(L("Nahi hua", "Failed"))}</span>` : x.by ? `<span class="badge info">${h(x.by)}</span>` : x.uid ? "" : `<span class="badge warn">${h(L("Chuno", "Pick"))}</span>`}</td></tr>`).join("")}</tbody></table></div>` : "";
    sum();
  };
  $("#f16bIn", m).onchange = (e) => {
    const fs = [...e.target.files]; e.target.value = "";
    for (const f of fs) {
      if (!isPdf(f)) { toast(`${f.name}: ${L("sirf PDF", "PDF only")}`, true); continue; }
      if (f.size > MAXB) { toast(`${f.name}: ${L("15 MB se badi hai", "bigger than 15 MB")}`, true); continue; }
      if (items.some((x) => x.f.name === f.name && x.f.size === f.size)) continue;
      const [uid, by] = f16Match(f.name, people); items.push({ f, uid, by });
    }
    draw();
  };
  $("#f16bList", m).onchange = (e) => { const s0 = e.target.closest("select[data-i]"); if (!s0) return; const x = items[+s0.dataset.i]; x.uid = s0.value; x.by = ""; x.err = ""; draw(); };
  $("#f16bGo", m).onclick = (e) => busy(e.target, async () => {
    const fy = $("#f16bFy", m).value, todo = items.filter((x) => x.uid && !x.done);
    if (!(await confirmBox(L(`${todo.length} Form 16 (FY ${fy}) upload karein? Har employee ko notification jayega.`, `Upload ${todo.length} Form 16 file(s) for FY ${fy}? Each employee gets a notification.`), L("Haan, upload", "Yes, upload"), { icon: "🧾" }))) return;
    let ok = 0;
    for (const x of todo) { try { await putF16(x.uid, fy, x.f); x.done = true; ok++; } catch (er) { x.err = er.message || String(er); } draw(); }
    toast(ok === todo.length ? `✓ ${ok} ${L("Form 16 upload ho gaye", "Form 16 files uploaded")}` : `${ok} / ${todo.length} ${L("upload hue — baaki dobara try karo", "uploaded — try the rest again")}`, ok !== todo.length);
  });
}

// ---------------------------------------------------------------- nudges (menu badges + "your offer is here")
let nudged = false;
export async function hrNudge() {
  if (!S.me) return;
  try {
    const [{ data: lt }, { data: docs }] = await Promise.all([
      sb.from("emp_letters").select("id, kind").eq("user_id", S.me.id).eq("status", "sent").eq("needs_accept", true),
      sb.from("emp_docs").select("kind, status").eq("user_id", S.me.id),
    ]);
    const missing = S.me.role === "admin" ? 0 : REQ().length - reqDone(docs || []).length, n = (lt?.length || 0) + (missing > 0 ? 1 : 0);
    const b = document.getElementById("hrBadge"); if (b) { b.hidden = !n; b.textContent = lt?.length ? "!" : String(missing); }
    if (lt?.length && !nudged && S.route !== "myfile") { nudged = true; toastAction("📄 " + L("Aapka offer letter aa gaya hai", "Your offer letter is here"), L("Dekho", "Open"), () => { location.hash = "#/myfile/letters"; }, 12000); }
    if (hrBoss()) {
      const { data } = await sb.rpc("hr_overview");
      const k = (data || []).reduce((a, r) => a + r.to_check + (r.active ? r.drafts : 0) + (r.resign?.status === "submitted" ? 1 : 0), 0);
      const d = document.getElementById("hrdBadge"); if (d) { d.hidden = !k; d.textContent = k; }
    }
  } catch { /* a badge is not worth an error */ }
}
