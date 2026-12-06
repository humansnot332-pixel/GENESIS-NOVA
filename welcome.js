// =====================================================================
//  welcome.js · New-joiner introduction (migration 135).
//   On a person's first login the CRM introduces itself — nobody has to sit with them:
//   1 Welcome (role, team, joining date)  2 Your people (reports to, HOD, team, a note from the boss)
//   3 Your office day (timings, punch in / out, late, week off, leave)  4 Your work (target, daily flow, pages)
//   5 Ready → the 1-minute screen guide (tour.js) or straight to work.
//   Replay any time: Profile → Replay guide.
// =====================================================================
import { sb, S, h, ic, roleLabel } from "./core.js";
import { L } from "./i18n.js";
import { avatar } from "./avatars.js";
import { ruleText } from "./rules.js";

const first = (u) => String(u?.full_name || "").split(" ")[0];
const person = (id) => (id && S.teamById?.get(id)) || null;
const live = (u) => u && u.active !== false && u.id !== S.me.id;
const t12 = (hhmm) => { const [a, b] = String(hhmm || "").split(":").map(Number); if (Number.isNaN(a)) return hhmm || ""; return `${((a + 11) % 12) + 1}:${String(b || 0).padStart(2, "0")} ${a < 12 ? "am" : "pm"}`; };
const addMin = (hhmm, m) => { const [a, b] = String(hhmm).split(":").map(Number); const t = a * 60 + (b || 0) + m; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
const hm = (m) => `${Math.floor(m / 60)}h${m % 60 ? ` ${String(m % 60).padStart(2, "0")}m` : ""}`;
const ord = (n) => ({ 1: "1st", 2: "2nd", 3: "3rd" }[n] || n + "th");

// who this person goes to: set by the Admin, else the team's Manager / the Director
export function myPeople(me = S.me) {
  const team = me.team_id ? S.teamsById?.get(me.team_id) : null;
  const director = (S.team || []).find((u) => u.active !== false && u.designation === "Director");
  const boss = [person(me.reports_to), person(team?.manager_id)].find(live) || null;
  let hod = [person(me.hod_id), director].find(live) || null;
  if (hod && boss && hod.id === boss.id) hod = null;
  const mates = team ? (S.team || []).filter((u) => u.team_id === team.id && u.active !== false && u.id !== me.id) : [];
  return { team, boss, hod, mates };
}

const contact = (u) => {
  const wa = String(u.whatsapp || u.phone || "").replace(/\D/g, ""), ph = String(u.phone || "").replace(/[^\d+]/g, "");
  return `${ph ? `<a class="btn sm" href="tel:${h(ph)}">${ic("phone")}${L("Call", "Call")}</a>` : ""}${wa.length >= 10 ? `<a class="btn sm" href="https://wa.me/${h(wa.length === 10 ? "91" + wa : wa)}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ""}`;
};
const pcard = (u, tag, why) => `<div class="wl-p"><div class="wl-pt">${h(tag)}</div>
  <div class="wl-pr">${avatar(u, 52)}<div class="wl-pn"><b>${h(u.full_name)}</b><span>${h([u.designation && u.designation !== roleLabel(u) ? u.designation : "", roleLabel(u)].filter(Boolean).join(" · "))}</span></div></div>
  <p>${h(why)}</p><div class="wl-pc">${contact(u)}</div></div>`;

const leaveLine = (lp) => {
  const n = +lp.casual_per_month || 0, carry = { month: L("mahine ke end tak", "until the month ends"), always: L("kabhi khatam nahi hoti", "never lapse") }[lp.carry] || L("31 Dec tak chalti hai", "carry on till 31 Dec");
  return (n ? L(`Har mahine ${n} casual leave milti hai, bachi hui ${carry}. `, `${n} casual leave every month; unused ones ${carry}. `) : "")
    + L("Attendance → Leave apply karo, pehle se.", "Apply in Attendance → Leave, in advance.");
};
// what a day looks like, by role
const FLOW = () => ({
  telecaller: [
    [L("“Aaj ki calling” kholo", "Open “Today's calling”"), L("Aaj ke follow-ups + naye leads ek list mein.", "Today's follow-ups + fresh leads in one list.")],
    [L("Lead lock karo → call karo", "Lock a lead → call"), L("Jo lock karta hai wahi call karta hai. Har call ka result likho.", "Whoever locks it calls it. Log the result of every call.")],
    [L("Agla follow-up set karo", "Set the next follow-up"), L("Customer ne baad mein bola? Date daalo — CRM yaad dilayega.", "Customer said later? Put a date — the CRM reminds you.")],
    [L("Interested? Quotation / RFQ", "Interested? Quotation / RFQ"), L("Requirement likho aur sales ko do, ya khud quotation banao.", "Note the requirement and pass it to sales, or make the quotation.")],
  ],
  sales: [
    [L("Subah: follow-ups + RFQs", "Morning: follow-ups + RFQs"), L("“Aaj ki calling” aur RFQs pe pehle nazar.", "Check “Today's calling” and RFQs first.")],
    [L("Quotation bhejo", "Send quotations"), L("Lead / RFQ se quotation banao, mail ya WhatsApp karo — customer kholega toh 👁 dikhega.", "Make it from a lead / RFQ, mail or WhatsApp it — 👁 shows when the customer opens it.")],
    [L("PO aaya? OBF bharo", "Got the PO? Fill the OBF"), L("Order Booking Form → Director approve karega.", "Order Booking Form → the Director approves it.")],
    [L("Payment + renewal ka dhyan", "Follow payments + renewals"), L("Orders aur Renewals page pe jo due hai wo follow karo.", "Follow up what's due on Orders and Renewals.")],
  ],
  presales: [
    [L("RFQs dekho", "Check RFQs"), L("Customer ko kya chahiye — product, version, quantity samjho.", "Understand what the customer needs — product, version, quantity.")],
    [L("Sahi product + rate", "Right product + price"), L("Products & prices se rate aur specs lo.", "Take prices and specs from Products & prices.")],
    [L("Quotation / demo mein sales ki madad", "Help sales with quotes / demos"), L("Technical sawaal aur demo aap sambhalo.", "You handle technical questions and demos.")],
  ],
  manager: [
    [L("Dashboard + Daily report", "Dashboard + Daily report"), L("Team ne aaj kitni calls, quotations ki — roz shaam 5:50 ka summary phone pe.", "What your team did today — a 5:50 pm summary on your phone.")],
    [L("Requests approve karo", "Approve requests"), L("Leave, lock aur attendance tickets aapke paas aate hain.", "Leave, lock and attendance requests come to you.")],
    [L("Team ko aage badhao", "Push the team"), L("Pipeline aur Reports se dekho kaun peeche hai.", "See who's behind on Pipeline and Reports.")],
  ],
  admin: [
    [L("Sab kuch aapke haath mein", "Everything is yours"), L("Team, pages, automation, settings — Admin section mein.", "Team, pages, automation, settings — in the Admin section.")],
    [L("Roz: Dashboard + Daily report", "Daily: Dashboard + Daily report"), L("Office ka poora haal ek jagah.", "The whole office in one place.")],
  ],
});

function slides(cfg, lp = {}, coSet = {}, OR = {}) {
  const me = S.me, { team, boss, hod, mates } = myPeople(me);
  const co = (coSet.name || S.settings?.company?.name || "Genesis Infoserve").replace(/\s+(private|pvt\.?)\s+limited$|\s+ltd\.?$/i, "");
  const joined = me.joined_on || me.created_at;
  const jd = joined ? new Date(joined).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "";
  const start = cfg?.start || "09:30", end = cfg?.end || "18:00", grace = cfg?.grace_min ?? 15, full = cfg?.full_min || 510, half = cfg?.half_min || 255;
  const off = [cfg?.sun_off !== false ? L("Har Sunday", "Every Sunday") : "", (cfg?.sat_off || []).length ? L(`${cfg.sat_off.map(ord).join(" & ")} Saturday`, `${cfg.sat_off.map(ord).join(" & ")} Saturday`) : ""].filter(Boolean).join(" + ");
  const role = me.role === "admin" ? "admin" : me.role;
  const pages = [...document.querySelectorAll(".nav a[href^='#/']")].map((a) => ({ k: a.getAttribute("href").slice(2), ic: a.querySelector("svg")?.outerHTML || "", t: (a.querySelector("span:not(.badge)")?.textContent || "").trim() })).filter((p, i, all) => p.t && all.findIndex((x) => x.k === p.k) === i);
  const note = me.welcome_note && (boss || hod);
  return [
    { k: "hi", tab: L("Swagat", "Welcome"), html: `
      <div class="wl-hero">${avatar(me, 84, "wl-me")}<div class="wl-conf" aria-hidden="true">${"<i></i>".repeat(14)}</div></div>
      <h2 class="wl-h">${h(L(`Swagat hai, ${first(me)}! 🎉`, `Welcome aboard, ${first(me)}! 🎉`))}</h2>
      <p class="wl-sub">${h(L(`${co} parivaar mein aapka swagat hai.`, `Great to have you at ${co}.`))}</p>
      <div class="wl-tags"><span>${ic("users")}${h(roleLabel(me))}</span>${me.designation && me.designation !== roleLabel(me) ? `<span>${h(me.designation)}</span>` : ""}${team ? `<span>${h(team.name)} ${L("team", "team")}</span>` : ""}${jd ? `<span>${ic("calendar")}${h(L(`Joining: ${jd}`, `Joined ${jd}`))}</span>` : ""}</div>
      <div class="wl-box"><b>${h(L("Hum kya karte hain", "What we do"))}</b><p>${coSet.about ? h(coSet.about) : h(L("Autodesk, Adobe, Microsoft software, laptops, workstations, networking aur AMC — companies ko bechte hain aur baad mein support dete hain.", "We sell Autodesk, Adobe and Microsoft software, laptops, workstations, networking and AMC to companies — and support them after the sale."))}</p>
        <b>${h(L("Genesis Nova kya hai", "What Genesis Nova is"))}</b><p>${h(L("Hamara CRM — calling, quotations, orders, renewals, attendance sab yahin. Agle 2 minute mein ye khud aapko sab samjha dega.", "Our CRM — calling, quotations, orders, renewals, attendance, all here. In the next 2 minutes it walks you through everything itself."))}</p></div>` },
    { k: "people", tab: L("Aapke log", "Your people"), html: `
      <h2 class="wl-h">${h(L("Aap kisko report karoge", "Who you work with"))}</h2>
      <p class="wl-sub">${h(L("Koi bhi sawaal ho — inse poocho.", "Any question at all — ask them."))}</p>
      ${note ? `<blockquote class="wl-note">${avatar(boss || hod, 30)}<div><p>“${h(me.welcome_note)}”</p><cite>— ${h((boss || hod).full_name)}</cite></div></blockquote>` : ""}
      <div class="wl-pp">${boss ? pcard(boss, L("Aap inko report karte ho", "You report to"), L("Roz ka kaam, leave, doubts — sabse pehle inse baat karo.", "Daily work, leave, doubts — talk to them first.")) : ""}
        ${hod ? pcard(hod, L("Aapke HOD", "Your HOD"), L("Department ke head. Jo baat manager se na sulje, wo inke paas.", "Head of the department. Anything your manager can't settle goes to them.")) : ""}
        ${!boss && !hod ? `<div class="wl-p wl-none">${h(L("Abhi tak reporting set nahi hai — Admin Team page se set karega.", "Reporting isn't set yet — the Admin sets it on the Team page."))}</div>` : ""}</div>
      ${mates.length ? `<div class="wl-team"><b>${h(L(`${team.name} team · ${mates.length + 1} log`, `${team.name} team · ${mates.length + 1} people`))}</b>
        <div class="wl-mates">${mates.slice(0, 10).map((u) => `<span title="${h(u.full_name + " · " + roleLabel(u))}">${avatar(u, 34)}<i>${h(first(u))}</i></span>`).join("")}${mates.length > 10 ? `<span class="wl-more">+${mates.length - 10}</span>` : ""}</div></div>` : ""}` },
    { k: "day", tab: L("Office ka din", "Your day"), html: `
      <h2 class="wl-h">${h(L("Aapka office ka din", "Your office day"))}</h2>
      <p class="wl-sub">${h(L("Attendance CRM khud lagata hai — alag se kuch nahi karna.", "The CRM marks your attendance itself — nothing extra to do."))}</p>
      <ol class="wl-tl">
        <li><time>${t12(start)}</time><div><b>${h(L("Office shuru · CRM kholo = Punch in", "Office starts · open the CRM = punch in"))}</b><span>${h(L(`${t12(addMin(start, grace))} ke baad aaye toh Late.`, `After ${t12(addMin(start, grace))} counts as late.`))}</span></div></li>
        <li><time>${hm(full)}</time><div><b>${h(L("Poora din", "A full day"))}</b><span>${h(L(`${hm(half)} se kam = half day. Beech mein = short.`, `Under ${hm(half)} = half day. In between = short.`))}</span></div></li>
        <li><time>${t12(end)}</time><div><b>${h(L("Jaate waqt Punch out", "Punch out when you leave"))}</b><span>${h(L("Attendance page pe — din mein sirf ek baar.", "On the Attendance page — once a day."))}</span></div></li>
      </ol>
      <div class="wl-rules">
        ${off ? `<div>🗓️ <span><b>${h(L("Week off", "Week off"))}</b> ${h(off)}</span></div>` : ""}
        ${(OR.auto || []).filter((r) => r.on !== false).map((r) => `<div>⚡ <span><b>${h(r.name)}</b> ${h(ruleText(r))}</span></div>`).join("")}
        <div>🌴 <span><b>${h(L("Leave", "Leave"))}</b> ${h(leaveLine(lp))}</span></div>
        <div>🎫 <span><b>${h(L("Bahar kaam kiya / punch bhool gaye?", "Worked outside / forgot to punch?"))}</b> ${h(L("us din pe click karke ticket raise karo", "click that day and raise a ticket"))}</span></div>
        ${cfg?.loc?.on ? `<div>📍 <span><b>${h(L("Location", "Location"))}</b> ${h(L("CRM office se kholo — bahar se khula toh din nahi ginega", "Open the CRM from the office — outside doesn't count"))}</span></div>` : ""}
        ${(OR.text || []).map((t) => `<div>📜 <span><b>${h(t.title)}</b> ${h(t.body || "")}</span></div>`).join("")}
      </div>
      <p class="wl-foot">📋 ${h(L("Saare rules kabhi bhi: menu → Attendance → Office Rules", "All the rules any time: menu → Attendance → Office Rules"))}</p>` },
    { k: "work", tab: L("Aapka kaam", "Your work"), html: `
      <h2 class="wl-h">${h(L("Aapka roz ka kaam", "How your day goes"))}</h2>
      ${me.daily_target ? `<div class="wl-goal"><b>${me.daily_target}</b><span>${h(L("calls roz ka target", "calls a day — your target"))}</span></div>` : ""}
      <ol class="wl-steps">${(FLOW()[role] || FLOW().telecaller).map(([t, d]) => `<li><b>${h(t)}</b><span>${h(d)}</span></li>`).join("")}</ol>
      ${pages.length ? `<div class="wl-pg"><b>${h(L(`Aapke ${pages.length} pages`, `Your ${pages.length} pages`))}</b><div>${pages.map((p) => `<span>${p.ic}${h(p.t)}</span>`).join("")}</div></div>` : ""}` },
    { k: "go", tab: L("Shuru", "Ready"), html: `
      <div class="wl-hero"><div class="wl-big" aria-hidden="true">🚀</div></div>
      <h2 class="wl-h">${h(L("Bas, aap ready ho!", "You're all set!"))}</h2>
      <p class="wl-sub">${h(L("Ab screen pe dikha dete hain kya kahan hai — 1 minute.", "Now let us show you what's where on the screen — 1 minute."))}</p>
      <div class="wl-go"><button type="button" class="wl-opt pri" data-wl="tour"><span>🧭</span><b>${h(L("Screen ka guide dikhao", "Show me around"))}</b><i>${h(L("1 minute · har button samjhao", "1 minute · every button explained"))}</i></button>
        <button type="button" class="wl-opt" data-wl="done"><span>📞</span><b>${h(L("Seedha kaam shuru", "Start working"))}</b><i>${h(L("Baad mein bhi dekh sakte ho", "You can watch it later"))}</i></button></div>
      ${me.role !== "admin" ? `<div class="wl-next"><span>📁</span><div><b>${h(L("Uske baad: apne documents", "After that: your documents"))}</b><p>${h(L("“My Documents” mein Aadhaar, PAN, bank passbook aur padhai ke documents upload karo. HR aapka offer letter wahin bhejega — accept karna hai.", "Upload your Aadhaar, PAN, bank passbook and education documents in “My Documents”. HR sends your offer letter there — you accept it there."))}</p></div></div>` : ""}
      <p class="wl-foot">${ic("history")} ${h(L("Ye intro dobara: Profile → Replay guide", "See this again: Profile → Replay guide"))}</p>` },
  ];
}

export async function startWelcome({ replay = false } = {}) {
  if (document.querySelector(".wl, .tour")) return;
  // always the rules as they are right now: office timings / late / week off (attendance settings), leave policy, company
  const [{ data: cfg }, { data: st }] = await Promise.all([sb.rpc("att_cfg").then((r) => r, () => ({ data: null })),
    sb.from("settings").select("key, value").in("key", ["leave_policy", "company", "office_rules"]).then((r) => r, () => ({ data: null }))]);
  const set = Object.fromEntries((st || []).map((r) => [r.key, r.value || {}]));
  const S_ = slides(cfg || {}, set.leave_policy || S.settings?.leave_policy || {}, set.company || {}, set.office_rules || {});
  let i = 0;
  const root = document.createElement("div");
  root.className = "wl"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", L("Welcome", "Welcome"));
  root.innerHTML = `<div class="wl-card" tabindex="-1">
      <div class="wl-top"><div class="wl-steps-h">${S_.map((s, k) => `<button type="button" data-go="${k}"><i>${k + 1}</i><span>${h(s.tab)}</span></button>`).join("")}</div>
        <button type="button" class="wl-x" data-wl="done" aria-label="${h(L("Band karo", "Close"))}">${ic("x")}</button></div>
      <div class="wl-bar"><i></i></div>
      <div class="wl-body"></div>
      <div class="wl-f"><button type="button" class="btn ghost" data-wl="skip">${h(L("Skip", "Skip"))}</button><span style="flex:1"></span>
        <button type="button" class="btn" data-wl="back">${h(L("Peeche", "Back"))}</button><button type="button" class="btn primary" data-wl="next"></button></div></div>`;
  document.body.append(root);
  const body = root.querySelector(".wl-body"), card = root.querySelector(".wl-card"), prevFocus = document.activeElement;
  const draw = (dir = 1) => {
    body.innerHTML = `<div class="wl-s ${dir < 0 ? "back" : ""}" data-k="${S_[i].k}">${S_[i].html}</div>`;
    body.scrollTop = 0;
    root.querySelectorAll("[data-go]").forEach((b, k) => { b.classList.toggle("on", k === i); b.classList.toggle("done", k < i); });
    root.querySelector(".wl-bar i").style.width = `${((i + 1) / S_.length) * 100}%`;
    const last = i === S_.length - 1;
    root.querySelector('[data-wl="back"]').hidden = !i;
    root.querySelector('[data-wl="skip"]').hidden = last;
    const nx = root.querySelector('[data-wl="next"]'); nx.hidden = last; nx.textContent = L("Aage →", "Next →");
    (last ? root.querySelector('[data-wl="tour"]') : nx)?.focus();
  };
  const close = (tour) => {
    removeEventListener("keydown", key, true);
    root.classList.add("out"); setTimeout(() => root.remove(), 220);
    try { localStorage.setItem("crm_tour_" + S.me.id, "1"); } catch { /* private mode */ }
    if (!S.me.tour_done_at) { S.me.tour_done_at = new Date().toISOString(); sb.from("profiles").update({ tour_done_at: S.me.tour_done_at }).eq("id", S.me.id).then(() => {}, () => {}); }
    // first time (not a replay): intro → screen guide → My Documents (documents + offer letter)
    const toFile = !replay && S.me.role !== "admin" ? () => { location.hash = "#/myfile"; } : null;
    if (tour) setTimeout(() => import("./tour.js").then((t) => t.startTour({ replay: true, intro: false, then: toFile })), 260);
    else if (toFile) toFile();
    else prevFocus?.focus?.();
  };
  const go = (d) => { const n = i + d; if (n < 0 || n >= S_.length) return; i = n; draw(d); };
  const key = (e) => {
    if (e.key === "Escape") { e.preventDefault(); close(false); }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
  };
  root.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]"); if (g) { const n = +g.dataset.go; const d = n - i; i = n; return draw(d || 1); }
    const a = e.target.closest("[data-wl]")?.dataset.wl;
    if (a === "next") go(1); else if (a === "back") go(-1); else if (a === "skip") { i = S_.length - 1; draw(1); }
    else if (a === "tour") close(true); else if (a === "done") close(false);
  });
  addEventListener("keydown", key, true);
  draw();
  card.focus();
}
