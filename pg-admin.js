// =====================================================================
//  pg-admin.js · Team, Company settings, Automation, Audit log (from main.js, loaded on first use)
// =====================================================================
import { loadTeam, sb, isAdmin, S, online, h, ic, roleLabel, waHref, num, ago, CATEGORIES, POSTS, canAnim, postOf, modal, ROLE_OPTS, toast, busy, formData, callFn, friendly, closeModal, confirmBox, fail, download, OPEN_STATUSES, toastAction, bannerBase, bannerCfg, userName, dOnly, isMgr, dt, copyText, copyNote } from "./core.js";
import { L } from "./i18n.js";
import { FESTS, LUNAR, festMeta, festNext, todayIso } from "./fest.js";
import { FEST_UI, applyFestUi, festUiToday } from "./festui.js";
import { CONFIG } from "./config.js";
import * as AV from "./avatars.js";
import * as LG from "./logins.js";
import * as TM from "./teams.js";
import { openHandover, startOutlookAutoSync, outlookConnect, gmailSetup, outlookReady } from "./comms.js";
import { SCENES } from "./login-fx.js";
import * as SF from "./safety.js";
import { VIEWS, rolePages, PAGEABLE, TITLES, $$, $, ACT, pwOk, softRefresh, refreshBadges, doUndo, TAGLINES, FX_NAMES, root, enquiryShareHtml, openLead, wireEnquiryShare } from "./main.js";

// ---------------------------------------------------------------------
//  TEAM (admin)
// ---------------------------------------------------------------------
// ---- everyone who isn't an Admin: read-only team directory (who's who, contact, message) ----
let dirQ = "";
async function teamDirectory(el) {
  const [tm] = await Promise.all([import("./teams.js"), loadTeam()]);
  const me = S.me?.id;
  const hay = (u) => [u.full_name, u.designation, roleLabel(u), tm.teamName(u.team_id), u.location, u.email].join(" ").toLowerCase();
  const card = (u) => {
    const on = online(u), boss = u.reports_to && S.teamById.get(u.reports_to), wa = waHref(u.whatsapp || u.phone);
    return `<div class="dir-card"><div class="tm-person"><span class="av-w pc-tap" data-act="person" data-uid="${h(u.id)}">${AV.avatar(u, 48)}<span class="dot ${on ? "on" : ""}" title="${on ? "Online" : "Offline"}"></span></span>
      <div class="tm-pi"><div class="tm-pn"><b class="pc-tap" data-act="person" data-uid="${h(u.id)}">${h(u.full_name)}</b>${u.id === me ? `<span class="badge">${L("Aap", "You")}</span>` : ""}</div>
        <div class="dir-role">${h(u.designation || roleLabel(u))}</div>
        <div class="dir-seen">${on ? `<span class="dir-on">● Online</span>` : u.last_seen ? h(L("Last seen ", "Last seen ") + ago(u.last_seen)) : ""}</div></div></div>
      ${u.team_id || u.location ? `<div class="tm-tags">${u.team_id ? `<span class="badge acc">${ic("users")} ${h(tm.teamName(u.team_id))}</span>` : ""}${u.location ? `<span class="badge">📍 ${h(u.location)}</span>` : ""}</div>` : ""}
      ${u.about ? `<p class="dir-about">${h(u.about)}</p>` : ""}
      ${boss ? `<div class="dir-line">${L("Report karte hain", "Reports to")} <b>${h(boss.full_name)}</b></div>` : ""}
      <div class="dir-acts">${u.id !== me ? `<button class="btn sm primary" data-dm="${h(u.id)}">${ic("chat")} Message</button>` : ""}
        ${wa ? `<a class="btn sm icon" href="${h(wa)}" target="_blank" rel="noopener" title="WhatsApp" aria-label="WhatsApp">${ic("wa")}</a>` : ""}
        ${u.email ? `<a class="btn sm icon" href="mailto:${h(u.email)}" title="${h(u.email)}" aria-label="Email">${ic("mail")}</a>` : ""}</div></div>`;
  };
  const act = S.team.filter((u) => u.active !== false);
  el.innerHTML = `<div class="toolbar"><span class="mu">${act.length} ${L("log", "people")} · ${act.filter(online).length} online</span><span class="sp" style="flex:1"></span>
    <input class="input dir-q" id="dirQ" type="search" placeholder="${h(L("Naam / role / team dhundo…", "Search name, role, team…"))}" aria-label="${h(L("Team mein dhundo", "Search the team"))}"></div>
  <div class="dir-grid" id="dirGrid"></div>`;
  const grid = $("#dirGrid", el), qi = $("#dirQ", el);
  const draw = () => { const q = dirQ.trim().toLowerCase(), list = act.filter((u) => !q || hay(u).includes(q));
    grid.innerHTML = list.length ? list.map(card).join("") : `<div class="empty">${h(L("Koi nahi mila", "No one found"))}</div>`; };
  qi.value = dirQ; qi.oninput = () => { dirQ = qi.value; draw(); };
  grid.onclick = async (e) => {
    const b = e.target.closest("[data-dm]"); if (!b || b.disabled) return;
    b.disabled = true;
    const { data, error } = await sb.rpc("chat_open", { p_users: [b.dataset.dm] });
    b.disabled = false;
    if (error || !data) return toast(error ? friendly(error) : L("Chat nahi khula", "Couldn't open the chat"), true);
    location.hash = "#/chat/" + data;
  };
  draw();
}

VIEWS.team = async (el) => {
  if (!isAdmin()) return teamDirectory(el);
  const [tm, M2, { data: m2 }, , { data: cnt0 }, { data: subs }, { data: ob }, { data: lc0 }] = await Promise.all([
    import("./teams.js"), import("./mfa.js"), sb.rpc("mfa_team"),
    loadTeam(),
    sb.rpc("open_lead_counts"),
    sb.from("push_subs").select("user_id"),
    sb.from("settings").select("value").eq("key", "obf").maybeSingle(),
    sb.rpc("login_counts"),          // together with the rest (it used to wait for them)
  ]);
  const lc = new Map((lc0 || []).map((x) => [x.user_id, x]));
  if (ob?.value) S.settings.obf = ob.value;
  const cnt = cnt0 || {};
  const phones = {}; (subs || []).forEach((x) => { phones[x.user_id] = (phones[x.user_id] || 0) + 1; });
  el.innerHTML = `<div class="toolbar"><span class="mu">${S.team.filter((u) => u.active).length} active users · ${S.team.filter(online).length} online</span><span class="sp" style="flex:1"></span>
    <span class="tb-acts"><button class="btn tm-dist" data-act="distribute" title="${h(L("Free pool ke leads team mein baanto (har user ko max 250)", "Share the free-pool leads across the team (up to 250 each)"))}">${ic("zap")} ${L("Pool auto-distribute", "Auto-distribute pool")}</button><button class="btn primary" data-act="addUser">${ic("userPlus")} ${L("Naya user", "Add user")}</button></span></div>
  ${M2.teamCard(m2, S.team.filter((u) => u.active))}
  ${isAdmin() ? tm.teamsCardHtml() : ""}
  <div class="card"><div class="tbl-wrap"><table class="tbl tm-tbl"><thead><tr><th>Naam</th><th>Role</th><th>${L("Access", "Access")}</th><th class="num">Target</th><th class="num">Open leads</th><th>Last seen</th><th></th></tr></thead><tbody>
  ${S.team.map((u) => { const lg = lc.get(u.id), tot = lg?.total || 0;
    const pg = u.role === "admin" ? L("Sab", "All") : u.pages ? `${u.pages.length} ${L("chune hue", "custom")}` : `${rolePages(u.role).length} ${L("default", "default")}`;
    const tags = (u.team_id ? `<span class="badge acc" title="Team">${ic("users")} ${h(tm.teamName(u.team_id))}</span>` : "")
      + (u.role !== "admin" && isApprover(u.id) ? `<span class="badge info" title="${h(L("OBF approve kar sakta hai", "Can approve OBFs"))}">${ic("check")} Director</span>` : "")
      + (phones[u.id] ? `<span class="badge" title="${h(L("Phone notification ON", "Phone notifications on") + " · " + phones[u.id])}">${ic("bell")} ${phones[u.id]}</span>` : "")
      + (M2.isOn(u.id) ? `<span class="badge good" title="${h(L("2-step login chalu hai", "2-step login is on"))}">🛡 2-step</span>` : "");
    return `<tr style="cursor:default"><td><div class="tm-person"><span class="av-w pc-tap" data-act="person" data-uid="${h(u.id)}">${AV.avatar(u, 40)}<span class="dot ${online(u) ? "on" : ""}" title="${online(u) ? "Online" : "Offline"}"></span></span>
      <div class="tm-pi"><div class="tm-pn"><b>${h(u.full_name)}</b>${u.designation ? `<span class="tm-pd">${h(u.designation)}</span>` : ""}${u.active ? "" : '<span class="badge bad">Disabled</span>'}</div>
        <div class="tm-pe" title="${h(u.email)}">${h(u.email)}</div>
        ${u.about || u.location ? `<div class="tm-pa">${u.location ? `<span>📍 ${h(u.location)}</span>` : ""}${u.about ? `<span title="${h(u.about)}">💬 ${h(u.about)}</span>` : ""}</div>` : ""}</div></div></td>
    <td><div class="tm-role">${h(roleLabel(u))}</div>${tags ? `<div class="tm-tags">${tags}</div>` : ""}</td>
    <td title="${h((u.role === "admin" ? PAGEABLE : u.pages || rolePages(u.role)).map((r) => TITLES[r]).join(", "))}"><div class="tm-acc"><span>${L("Pages", "Pages")}</span><b class="nw${u.pages ? " c" : ""}">${h(pg)}</b></div><div class="tm-acc"><span>${L("Categories", "Categories")}</span><b>${h((u.categories || []).join(", ") || L("Sab", "All"))}</b></div></td>
    <td class="num">${u.daily_target ? num(u.daily_target) : '<span class="mu">—</span>'}</td><td class="num">${num(cnt[u.id] || 0)}</td>
    <td><div class="tm-seen">${u.last_seen ? h(ago(u.last_seen)) : `<span class="mu">${L("Kabhi nahi", "Never")}</span>`}</div>${isAdmin() ? `<button type="button" class="lg-chip" data-logins="${u.id}" title="${h([L(`Pichhle 30 din: ${lg?.days30 || 0}`, `Last 30 days: ${lg?.days30 || 0}`), lg?.last_device].filter(Boolean).join(" · "))}">${ic("history")} ${num(tot)} ${tot === 1 ? "login" : "logins"}</button>` : ""}</td>
    <td><div class="tm-acts"><button class="btn sm icon" data-act="editUser" data-id="${u.id}" title="Edit" aria-label="Edit">${ic("edit")}</button>${u.id !== S.me.id ? `<button class="btn sm icon" data-act="pwUser" data-id="${u.id}" title="${h(L("Password badlo", "Change password"))}" aria-label="${h(L("Password badlo", "Change password"))}">${ic("key")}</button><button data-act="handover" data-id="${u.id}" title="${h(L("Handover: iske saare leads / RFQs / tasks kisi aur ko do", "Handover: move all their leads / RFQs / tasks to someone else"))}" aria-label="Handover" class="btn sm icon">${ic("swap")}</button><button class="btn sm icon ${u.active ? "danger" : "good"}" data-act="toggleUser" data-id="${u.id}" title="${u.active ? "Disable" : "Enable"}" aria-label="${u.active ? "Disable" : "Enable"}">${ic("power")}</button>` : ""}</div></td></tr>`; }).join("")}
  </tbody></table></div></div>
  <p class="mu" style="font-size:12.5px">🔒 Disable karte hi user ka login band, aur uske pending (new/contacted) leads pool mein wapas. Har change Audit log mein record hota hai.</p>`;
  if (isAdmin()) tm.wireTeams(el, () => VIEWS.team(el));
  M2.wireTeam(el, m2, () => VIEWS.team(el));
  $$("[data-logins]", el).forEach((b) => b.onclick = () => LG.openLogins(b.dataset.logins));
};
const catChecks = (sel = []) => `<div class="chips">${CATEGORIES.map((c) => `<label class="chip ${sel.includes(c) ? "on" : ""}"><input type="checkbox" class="sr" name="categories" data-multi="1" value="${h(c)}" ${sel.includes(c) ? "checked" : ""}>${h(c)}</label>`).join("")}</div><div class="mu" style="font-size:12px;margin-top:4px">Kuch select nahi = saari categories</div>`;
// page access picker (Team → add / edit user)
const PA_GROUPS = [
  [L("Sales", "Sales"), ["dashboard", "today", "leads", "pipeline", "rfqs", "inbox", "tasks"]],
  [L("Quotation aur order", "Quotes & orders"), ["quotes", "obf", "orders", "purchase"]],
  [L("After-sales", "After-sales"), ["renewals", "autodesk", "support"]],
  [L("Setup", "Setup"), ["products", "templates", "requests"]],
  [L("Reports", "Reports"), ["reports", "sales", "daily", "attendance"]],
  [L("HR", "HR"), ["hr"]],
];
function pageAccessHtml(role, pages) {
  const sel = pages || rolePages(role), known = PA_GROUPS.flatMap((g) => g[1]);
  const groups = [...PA_GROUPS.map(([t, ks]) => [t, ks.filter((k) => PAGEABLE.includes(k))]), [L("Baaki", "Other"), PAGEABLE.filter((k) => !known.includes(k))]].filter((g) => g[1].length);
  return `<div id="paBox" ${role === "admin" ? "hidden" : ""}>
    <div class="pa-head"><label class="f" style="margin:0">${L("Kaun se pages dikhenge", "Pages this person can open")}</label><span class="pa-n" id="paN"></span></div>
    <div class="pa-pre"><button type="button" data-pa="def">${L("Role ke hisaab se", "Role default")}</button><button type="button" data-pa="calling">${L("Sirf calling", "Calling only")}</button><button type="button" data-pa="all">${L("Sab", "All")}</button><button type="button" data-pa="none">${L("Koi nahi", "None")}</button></div>
    <div class="pa-grid">${groups.map(([t, ks], i) => `<div class="pa-g"><div class="pa-gh"><b>${h(t)}</b><button type="button" class="pa-gt" data-pg="${i}"></button></div>
      ${ks.map((r) => `<label class="pa-it ${sel.includes(r) ? "on" : ""}"><input type="checkbox" name="pages" data-multi="1" data-g="${i}" value="${r}" ${sel.includes(r) ? "checked" : ""}><span>${h(TITLES[r])}</span></label>`).join("")}</div>`).join("")}</div>
    <div class="mu" style="font-size:12px;margin-top:8px">${L("Data ke rules role se hi chalte hain (jaise cost price sirf Manager ko). Ye sirf menu mein dikhne wale pages tay karta hai.", "Data rules still follow the role (e.g. cost price only for Managers). This only decides which menu pages show.")}</div></div>
    <div id="paAdmin" class="mu" style="font-size:12.5px;margin-top:10px" ${role === "admin" ? "" : "hidden"}>${L("Admin ko hamesha saare pages dikhte hain.", "Admins always see every page.")}</div>`;
}
function wirePageAccess(m) {
  const boxes = () => $$("[name=pages]", m);
  const sync = () => {
    boxes().forEach((c) => c.parentElement.classList.toggle("on", c.checked));
    const n = boxes().filter((c) => c.checked).length, nEl = $("#paN", m);
    if (nEl) nEl.textContent = L(`${n} / ${boxes().length} pages`, `${n} of ${boxes().length} pages`);
    $$("[data-pg]", m).forEach((b) => { const g = boxes().filter((c) => c.dataset.g === b.dataset.pg); b.textContent = g.every((c) => c.checked) ? L("Hatao", "Clear") : L("Sab", "All"); });
  };
  const set = (list) => { boxes().forEach((c) => { c.checked = list.includes(c.value); }); sync(); };
  const role = () => { const v = $("[name=role]", m)?.value; return POSTS[v] ? "admin" : v; };
  $$("[data-pa]", m).forEach((b) => b.onclick = () => set(b.dataset.pa === "def" ? rolePages(role()) : b.dataset.pa === "calling" ? ["today", "leads", "tasks"] : b.dataset.pa === "all" ? PAGEABLE : []));
  $$("[data-pg]", m).forEach((b) => b.onclick = () => { const g = boxes().filter((c) => c.dataset.g === b.dataset.pg), on = !g.every((c) => c.checked); g.forEach((c) => { c.checked = on; }); sync(); });
  boxes().forEach((c) => c.addEventListener("change", sync));
  $("[name=role]", m)?.addEventListener("change", () => { const a = role() === "admin"; $("#paBox", m).hidden = a; $("#paAdmin", m).hidden = !a; set(rolePages(role())); });
  sync();
}
// OBF approvers (the Director): Admins always; others listed in settings obf.approvers
const isApprover = (id) => S.teamById?.get(id)?.role === "admin" || (S.settings.obf?.approvers || []).includes(id);
// reporting (migration 135): who this person reports to, their HOD, joining date, a welcome note — shown in their first-login introduction
const reportHtml = (u) => {
  const ppl = (S.team || []).filter((p) => p.active !== false && p.id !== u?.id);
  const opt = (sel) => ppl.map((p) => `<option value="${h(p.id)}" ${p.id === sel ? "selected" : ""}>${h(p.full_name)} · ${h(roleLabel(p))}</option>`).join("");
  return `<div class="sec-t" style="margin-top:16px">${L("Reporting + welcome", "Reporting + welcome")}</div>
  <div class="grid2"><div><label class="f">${L("Kisko report karega", "Reports to")}</label><select class="input" name="reports_to"><option value="">${L("Team ka Manager (apne aap)", "Team's Manager (auto)")}</option>${opt(u?.reports_to)}</select></div>
    <div><label class="f">HOD</label><select class="input" name="hod_id"><option value="">${L("Director (apne aap)", "Director (auto)")}</option>${opt(u?.hod_id)}</select></div>
    <div><label class="f">${L("Joining date", "Joining date")}</label><input class="input" type="date" name="joined_on" value="${h(u?.joined_on || (u ? "" : new Date().toLocaleDateString("en-CA")))}"></div></div>
  <label class="f">${L("Welcome message (intro mein dikhega)", "Welcome message (shown in their intro)")}</label>
  <textarea class="input" name="welcome_note" rows="2" maxlength="400" placeholder="${h(L("Jaise: Welcome Rahul! Pehle hafte Autodesk leads pe dhyan do, koi bhi doubt ho toh seedha mujhe call karo.", "e.g. Welcome Rahul! Focus on Autodesk leads in your first week — call me for any doubt."))}">${h(u?.welcome_note || "")}</textarea>
  <div class="mu" style="font-size:12px;margin-top:4px">${L("Naya banda pehli baar login karega toh CRM khud usko ye sab batayega — kisko report karna hai, office timing, kaam kaise karna hai.", "On their first login the CRM introduces all this itself — who they report to, office timings, how to work.")}</div>`;
};
const readReport = (f) => {
  f.reports_to ||= null; f.hod_id ||= null; f.joined_on ||= null;
  f.welcome_note = String(f.welcome_note || "").trim() || null;
  return f;
};
const approverHtml = (role, on) => `<div class="sec-t" style="margin-top:16px">${L("Khaas permission", "Special permission")}</div>
  <label class="pa-perm ${on || role === "admin" ? "on" : ""}" id="apChip"><input type="checkbox" id="uApprover" ${on || role === "admin" ? "checked" : ""} ${role === "admin" ? "disabled" : ""}>
    <span><b>${L("OBF approve kar sakta hai (Director)", "Can approve OBFs (Director)")}</b><small>${L("Customer ke order (OBF) ki approval request + roz subah ki hisaab list isko jaati hai. Admin hamesha approve kar sakta hai.", "Gets the OBF approval requests and the morning money list. Admins can always approve.")}</small></span></label>`;
function wireApprover(m) {
  const box = $("#uApprover", m), chip = $("#apChip", m); if (!box) return;
  box.onchange = () => {
    chip.classList.toggle("on", box.checked);
    const pg = $('[name=pages][value="obf"]', m);      // a Director must be able to open the OBF page
    if (box.checked && pg && !pg.checked) { pg.checked = true; pg.dispatchEvent(new Event("change")); }
  };
  $("[name=role]", m)?.addEventListener("change", (e) => { const a = e.target.value === "admin"; box.disabled = a; if (a) box.checked = true; chip.classList.toggle("on", box.checked); });
}
// animated (GIF) profile photo: only Admins; IT Head + Director always, other Admins by this switch
const animHtml = (u) => `<label class="pa-perm ${canAnim(u) ? "on" : ""}" id="anChip" style="margin-top:8px" ${u.role === "admin" ? "" : "hidden"}><input type="checkbox" id="uAnim" ${canAnim(u) ? "checked" : ""} ${postOf(u) ? "disabled" : ""}>
    <span><b>${L("Animated photo (GIF) laga sakta hai", "Can use an animated photo (GIF)")}</b><small id="anNote">${postOf(u) ? L("IT Head aur Director ko hamesha milta hai.", "The IT Head and the Director always have it.") : L("Sirf Admins ko. Baaki sabki photo still rehti hai.", "Admins only. Everyone else gets a still photo.")}</small></span></label>`;
function wireAnim(m, u) {
  const box = $("#uAnim", m), chip = $("#anChip", m); if (!box) return;
  box.onchange = () => chip.classList.toggle("on", box.checked);
  $("[name=role]", m)?.addEventListener("change", (e) => {
    const v = e.target.value, post = !!POSTS[v], adm = post || v === "admin";
    chip.hidden = !adm; box.disabled = post; if (post) box.checked = true; else if (!adm) box.checked = false; else if (postOf(u)) box.checked = !!u.anim_avatar;
    $("#anNote", m).textContent = post ? L("IT Head aur Director ko hamesha milta hai.", "The IT Head and the Director always have it.") : L("Sirf Admins ko. Baaki sabki photo still rehti hai.", "Admins only. Everyone else gets a still photo.");
    chip.classList.toggle("on", box.checked);
  });
}
async function saveApprover(uid, on) {
  const { data } = await sb.from("settings").select("value").eq("key", "obf").maybeSingle();
  const v = data?.value || {}, now = new Set(v.approvers || []);
  if (now.has(uid) === !!on) return;
  if (on) now.add(uid); else now.delete(uid);
  const nv = { ...v, approvers: [...now] };
  const { error } = await sb.from("settings").upsert({ key: "obf", value: nv, updated_by: S.me.id, updated_at: new Date().toISOString() });
  if (error) throw error;
  S.settings.obf = nv;
}
// what to store: null when it equals the role default (so later default changes still apply)
function pagesToSave(m, role) {
  if (role === "admin") return null;
  const list = $$("[name=pages]", m).filter((c) => c.checked).map((c) => c.value);
  const def = rolePages(role);
  return list.length === def.length && list.every((x) => def.includes(x)) ? null : list;
}
function genPw() { const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const r = crypto.getRandomValues(new Uint32Array(12)); return [...r].map((x) => a[x % a.length]).join("") + "7"; }
ACT.addUser = () => {
  const pw = genPw();
  const m = modal({
    title: "Naya user", body: `<form id="uf"><div class="grid2">
      <div><label class="f">Naam *</label><input class="input" name="full_name" maxlength="80" required></div>
      <div><label class="f">Email *</label><input class="input" name="email" type="email" maxlength="200" required></div>
      <div><label class="f">Role</label><select class="input" name="role">${ROLE_OPTS.map(([k, l]) => `<option value="${k}" ${k === "telecaller" ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label class="f">Daily call target</label><input class="input" name="daily_target" type="number" min="0" max="500" value="40"></div>
      ${S.teams?.length ? TM.teamSelectHtml(null) : ""}</div>
      <label class="f">Categories</label>${catChecks()}
      ${pageAccessHtml("telecaller", null)}
      ${reportHtml(null)}
      ${approverHtml("telecaller", false)}
      <label class="f">Temporary password</label><div class="row" style="flex-wrap:nowrap"><input class="input mono" name="password" value="${h(pw)}" minlength="10"><button type="button" class="btn icon" id="cpw" aria-label="Copy">${ic("copy")}</button></div>
      <div class="mu" style="font-size:12px;margin-top:4px">User ko ye password do; wo login ke baad Profile se badal sakta hai.</div></form>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="us">Create user</button>`,
  });
  $$(".chip input", m).forEach((c) => c.onchange = () => c.parentElement.classList.toggle("on", c.checked));
  $("#cpw", m).onclick = async () => copyNote(await copyText($("[name=password]", m).value));
  wirePageAccess(m); wireApprover(m);
  $("#us", m).onclick = (e) => busy(e.target, async () => {
    const f = formData($("#uf", m)); f.categories ||= [];
    if (!f.full_name || !f.email) return toast("Naam aur email daalo", true);
    if (!pwOk(f.password)) return toast("Password 10+ chars, letters + number", true);
    const post = POSTS[f.role] ? f.role : null; if (post) f.role = "admin";      // Director / IT Head = Admin rights + that designation
    const teamId = f.team_id ? +f.team_id : null; delete f.team_id;
    const rep = readReport({ ...f }); for (const k of ["reports_to", "hod_id", "joined_on", "welcome_note"]) delete f[k];
    const pages = pagesToSave(m, f.role); delete f.pages;
    if (pages && !pages.length) return toast(L("Kam se kam 1 page chuno", "Pick at least 1 page"), true);
    await callFn("admin-users", { action: "create", ...f });
    if (post || teamId) { const { error: de } = await sb.from("profiles").update({ ...(post ? { designation: POSTS[post] } : {}), ...(teamId ? { team_id: teamId } : {}) }).eq("email", f.email.trim().toLowerCase()); if (de) toast(friendly(de), true); }
    { const { error: re } = await sb.from("profiles").update({ reports_to: rep.reports_to, hod_id: rep.hod_id, joined_on: rep.joined_on, welcome_note: rep.welcome_note }).eq("email", f.email.trim().toLowerCase()); if (re) toast(friendly(re), true); }
    if (pages) { const { error: pe } = await sb.from("profiles").update({ pages }).eq("email", f.email.trim().toLowerCase()); if (pe) toast(L("User bana, par page access save nahi hua: ", "User created, but page access not saved: ") + friendly(pe), true); }
    if ($("#uApprover", m)?.checked && f.role !== "admin") {
      const { data: nu } = await sb.from("profiles").select("id").eq("email", f.email.trim().toLowerCase()).maybeSingle();
      if (nu?.id) await saveApprover(nu.id, true).catch((x) => toast(L("Director permission save nahi hui: ", "Director permission not saved: ") + friendly(x), true));
    }
    closeModal(); toast("User ban gaya ✔ — email + password share karo"); VIEWS.team($("#page"));
  });
};
ACT.editUser = (t) => {
  const u = S.teamById.get(t.dataset.id); if (!u) return;
  const m = modal({
    title: "Edit · " + u.full_name, body: `<form id="ef"><div class="grid2">
      <div><label class="f">Naam</label><input class="input" name="full_name" maxlength="80" value="${h(u.full_name)}"></div>
      <div><label class="f">Role</label><select class="input" name="role" ${u.id === S.me.id ? "disabled" : ""}>${ROLE_OPTS.map(([k, l]) => `<option value="${k}" ${k === (postOf(u) || u.role) ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label class="f">Daily target</label><input class="input" name="daily_target" type="number" min="0" max="500" value="${u.daily_target}"></div>
      ${S.teams?.length ? TM.teamSelectHtml(u.team_id) : ""}</div>
      <label class="f">Categories</label>${catChecks(u.categories || [])}
      ${pageAccessHtml(u.role, u.pages)}
      ${reportHtml(u)}${approverHtml(u.role, isApprover(u.id))}${animHtml(u)}</form>`,
    foot: `${u.id !== S.me.id ? `<button class="btn danger" id="udel">${ic("trash")} Delete</button>` : ""}<span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="es">Save</button>`,
  });
  $$(".chip input", m).forEach((c) => c.onchange = () => c.parentElement.classList.toggle("on", c.checked));
  $("#es", m).onclick = (e) => busy(e.target, async () => {
    const f = formData($("#ef", m)); f.categories ||= []; f.daily_target = +f.daily_target || 0;
    if ("team_id" in f) f.team_id = f.team_id ? +f.team_id : null;
    readReport(f);
    if (f.role && POSTS[f.role]) { f.designation = POSTS[f.role]; f.role = "admin"; }
    else if (f.role && postOf(u)) f.designation = null;              // was Director / IT Head, now another role
    f.pages = pagesToSave(m, f.role || u.role);
    if (f.pages && $("#uApprover", m)?.checked && !f.pages.includes("obf")) f.pages.push("obf");
    if (f.pages && !f.pages.length) return toast(L("Kam se kam 1 page chuno", "Pick at least 1 page"), true);
    if (u.id === S.me.id) delete f.role;
    const anim = $("#uAnim", m); if (anim) f.anim_avatar = (f.role || u.role) === "admin" && anim.checked;
    const { error } = await sb.from("profiles").update(f).eq("id", u.id); if (error) throw error;
    if ((f.role || u.role) !== "admin") await saveApprover(u.id, !!$("#uApprover", m)?.checked);
    closeModal(); toast("Saved ✔"); VIEWS.team($("#page"));
  });
  wirePageAccess(m); wireApprover(m); wireAnim(m, u);
  $("#udel", m)?.addEventListener("click", async () => {
    if (!(await confirmBox(await delUserText(u), L("Haan, delete karo", "Yes, delete"), { danger: true, title: L(`${u.full_name} ko permanent delete karna hai?`, `Delete ${u.full_name} permanently?`) }))) return;
    try { await callFn("admin-users", { action: "delete", user_id: u.id }); toast("Deleted"); VIEWS.team($("#page")); } catch (e) { fail(e); }
  });
};
// what really happens when a user is deleted, with the numbers of this person
async function delUserText(u) {
  const T = [["leads", "leads", "leads"], ["rfqs", "RFQ", "RFQs"], ["quotations", "quotations", "quotations"], ["orders", "orders", "orders"], ["renewals", "renewals", "renewals"]];
  const n = await Promise.all(T.map(([t]) => sb.from(t).select("id", { count: "exact", head: true }).eq("owner_id", u.id).then((r) => (r.error ? 0 : r.count || 0), () => 0)));
  const has = T.map(([, hi, en], i) => (n[i] ? `${num(n[i])} ${n[i] === 1 ? L(hi, en).replace(/s$/, "") : L(hi, en)}` : "")).filter(Boolean).join(", ");
  return (has ? L(`Uske naam par abhi: ${has}. Leads aur RFQ free pool mein jayenge, baaki bina naam ke reh jayenge. `, `Theirs right now: ${has}. Leads and RFQs go back to the free pool, the rest stays without an owner. `) : "")
    + L("Uski attendance, chhutti aur HR file bhi hat jayegi. Ye wapas nahi aayega. Sirf login band karna ho to Disable karo.", "Their attendance, leave and HR file are removed too. This cannot be undone. To only stop the login, use Disable.");
}
ACT.pwUser = async (t) => {
  const u = S.teamById.get(t.dataset.id), pw = genPw(), M2 = await import("./mfa.js");
  const m = modal({ title: "Password reset · " + u.full_name, body: `<label class="f">Naya password</label><input class="input mono" id="np" value="${h(pw)}">${M2.resetHtml(u.id)}`, foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="nps">Reset</button>` });
  M2.wireReset(m, u.id, () => VIEWS.team($("#page")));
  $("#nps", m).onclick = (e) => busy(e.target, async () => {
    const p = $("#np", m).value; if (!pwOk(p)) return toast("10+ chars, letters + number", true);
    const copied = copyText(p);      // at the tap itself, not after the server's answer
    await callFn("admin-users", { action: "reset_password", user_id: u.id, password: p });
    if (await copied) { closeModal(); return toast("Password reset ✔ (copied)"); }
    const w = modal({ title: L("Password badal gaya ✔ · ", "Password changed ✔ · ") + u.full_name,      // could not be copied → it stays on screen
      body: `<label class="f">${L("Naya password", "New password")}</label><div class="row" style="flex-wrap:nowrap"><input class="input mono" id="npv" value="${h(p)}" readonly><button type="button" class="btn icon" id="npc" aria-label="Copy">${ic("copy")}</button></div>
        <div class="mu" style="font-size:12px;margin-top:4px">${L("Band karne se pehle ise copy kar lo — ye dobara nahi dikhega.", "Copy it before you close this — it isn't shown again.")}</div>`,
      foot: `<button class="btn primary" data-close>${L("Ho gaya", "Done")}</button>` });
    $("#npc", w).onclick = async () => copyNote(await copyText(p));
  });
};
ACT.toggleUser = async (t) => {
  const u = S.teamById.get(t.dataset.id);
  if (u.active && !(await confirmBox(`${u.full_name} ko disable karna hai? Login turant band ho jayega.`, "Disable"))) return;
  busy(t, async () => {
    await callFn("admin-users", { action: "set_active", user_id: u.id, active: !u.active }); toast(u.active ? "Disabled" : "Enabled"); VIEWS.team($("#page"));
    if (!u.active) return;
    const { count } = await sb.from("leads").select("id", { count: "exact", head: true }).eq("owner_id", u.id).in("status", OPEN_STATUSES);
    if (count && (await confirmBox(L(`${u.full_name} ke paas ${count} open leads hain. Kisi aur ko handover karna hai?`, `${u.full_name} still holds ${count} open leads. Hand them over to someone?`), L("Haan, handover", "Yes, hand over")))) openHandover(u.id, () => VIEWS.team($("#page")));
  });
};
ACT.handover = (t) => openHandover(t.dataset.id, () => VIEWS.team($("#page")));
ACT.distribute = async (b) => {
  if (!(await confirmBox(L("Free pool ke leads team mein baant dein? (Galti ho to turant ↩ Undo kar sakte ho)", "Share the free-pool leads across the team? (You can ↩ Undo right after)"), L("Haan, baanto", "Yes, distribute")))) return;
  busy(b, async () => {
    const { data, error } = await sb.rpc("auto_distribute", { max_per_user: 250 }); if (error) throw error;
    softRefresh(); refreshBadges();
    if (!data) return toast(L("Pool mein baantne layak koi lead nahi", "No pool leads to distribute"));
    toastAction(L(`⚡ ${data} leads team mein baant diye`, `⚡ ${data} leads distributed`), "↩ Undo", () => doUndo(), 12000);
  });
};

// ---------------------------------------------------------------------
//  AUTOMATION (admin edits, manager views + runs)
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------
//  COMPANY SETTINGS (admin edits, manager views) — used on quotations,
//  the customer quote page, invoices and GST (CGST/SGST vs IGST)
// ---------------------------------------------------------------------
const CO_FIELDS = [
  ["name", "Company naam (quotation pe)", "Company name (on quotations)"], ["state", "State (GST ke liye zaroori)", "State (needed for GST)"],
  ["gstin", "GSTIN", "GSTIN"], ["pan", "PAN", "PAN"], ["address", "Address", "Address"],
  ["contact", "Contact person", "Contact person"], ["mobile", "Mobile", "Mobile"], ["email", "Email", "Email"], ["website", "Website", "Website"], ["msme", "MSME No. (quotation pe)", "MSME No. (on quotations)"],
  ["bank", "Bank", "Bank"], ["acno", "Account no.", "Account no."], ["ifsc", "IFSC", "IFSC"], ["branch", "Branch", "Branch"],
  ["upi", "UPI ID (payment QR ke liye — Chat → 📎 → UPI QR)", "UPI ID (for the payment QR — Chat → 📎 → UPI QR)"],
];
// ---- company seal / stamp: a see-through PNG put on PDFs from Chat → 📎 → PDF → Stamp (settings key "company_seal",
//      read only when a PDF is stamped — left out of the settings every page loads)
function sealCard(ro) {
  return `<div class="card sec" style="max-width:860px" id="sealCard"><div class="card-h"><h3>🔵 ${L("Company seal / stamp", "Company seal / stamp")}</h3></div>
    <div class="card-b"><p class="mu" style="font-size:12.5px;margin-top:0">${L("Seal ki saaf photo lagao (safed kaagaz pe). Safed hissa apne aap gayab ho jaata hai. Phir Chat → 📎 → PDF → 🖋 Stamp mein koi bhi PDF pe laga sakte hain.", "Add a clear photo of the seal (on white paper). The white part disappears by itself. Then anyone can put it on a PDF from Chat → 📎 → PDF → 🖋 Stamp.")}</p>
      <div class="row" style="gap:14px;align-items:center"><div class="tv-seal" id="sealImg"><span class="mu">…</span></div>
      ${ro ? "" : `<label class="btn sm" for="sealIn">🖼 ${L("Seal lagao / badlo", "Add / change the seal")}</label><input type="file" id="sealIn" accept="image/*" hidden><button class="btn sm ghost" id="sealDel" hidden>${L("Hatao", "Remove")}</button>`}</div></div></div>`;
}
async function wireSealCard(el, ro) {
  const box = $("#sealImg", el); if (!box) return;
  const show = (img) => { box.innerHTML = img ? `<img src="${h(img)}" alt="Seal">` : `<span class="mu">${L("Abhi koi seal nahi", "No seal yet")}</span>`; const d = $("#sealDel", el); if (d) d.hidden = !img; };
  const { data } = await sb.from("settings").select("value").eq("key", "company_seal").maybeSingle();
  show(data?.value?.img || "");
  if (ro) return;
  const save = async (img) => {
    const { error } = await sb.from("settings").upsert({ key: "company_seal", value: { img, at: new Date().toISOString() }, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    (await import("./ftools.js")).forgetSeal(); show(img);
  };
  $("#sealIn", el).addEventListener("change", (e) => busy(null, async () => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    const img = await (await import("./ftools.js")).toStampPng(f, 500);
    if (img.length > 400000) return toast(L("Seal ki photo bahut badi hai — chhoti / saaf photo lagao", "The seal photo is too big — use a smaller, cleaner photo"), true);
    await save(img); toast(L("🔵 Seal lag gaya ✔", "🔵 Seal saved ✔"));
  }));
  $("#sealDel", el).addEventListener("click", () => busy(null, async () => { await save(""); toast(L("Seal hata diya", "Seal removed")); }));
}
// ---- email banners: Admin keeps up to 5 and picks the one the whole team uses ----
const MAX_BANNERS = 5;
const bannerList = () => { const v = S.settings.email_banner || {}; return v.list?.length ? v.list : [{ id: "b1", name: "Geninfo", url: bannerBase(), link: bannerCfg().link }]; };
// ---- quotation PDF design: one choice for the whole office (settings key "quote_layout"; quote.js renderTpl / renderProposal)
const QLAYOUTS = [
  ["d", "D · Signature", "Grey + red — date / validity / reference in a grey strip, Grand Total in a red bar", "Grey + laal — date / validity / reference grey patti mein, Grand Total laal patti mein"],
  ["f", "F · Letterhead", "Company letterhead with a fully ruled table — like Tally / a CA's format", "Company letterhead jaisa, poori table lines ke saath — Tally / CA jaisa"],
  ["a", "A · Corporate", "Blue, info cards for Bill to / Ship to / quotation details", "Neela, Bill to / Ship to / details alag cards mein"],
  ["erp", "Purana ERP layout", "The old ERP proposal (blue bars)", "Purana ERP wala proposal (neeli bars)"],
];
function layoutCard(v, ro) {
  const cur = QLAYOUTS.some(([k]) => k === v.layout) ? v.layout : "d";
  return `<div class="card sec" style="max-width:860px" id="qlCard"><div class="card-h"><h3>🧾 ${L("Quotation design", "Quotation design")}</h3></div>
    <div class="card-b"><p class="mu" style="font-size:12.5px;margin-top:0">${L("Jo design yahan chunoge, <b>poore office ki har quotation</b> ki PDF / Print usi mein banegi. Sab details (HSN, GST, bank, terms, stamp) har design mein hain.", "The design picked here is used for <b>every quotation of the whole office</b> — its PDF and print. Every design carries all the details (HSN, GST, bank, terms, stamp).")}</p>
      <div class="ql-list">${QLAYOUTS.map(([k, n, en, hi]) => `<label class="ql-item${k === cur ? " on" : ""}"><input type="radio" name="qlPick" value="${k}"${k === cur ? " checked" : ""}${ro ? " disabled" : ""}><div><b>${h(n)}</b>${k === "d" ? ` <span class="badge">${L("default", "default")}</span>` : ""}<div class="mu">${h(L(hi, en))}</div></div></label>`).join("")}</div></div></div>`;
}
function wireLayoutCard(el) {
  $$("input[name=qlPick]", el).forEach((r) => r.addEventListener("change", () => busy(null, async () => {
    const value = { layout: r.value };
    const { error } = await sb.from("settings").upsert({ key: "quote_layout", value, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    S.settings.quote_layout = value;
    $$(".ql-item", el).forEach((x) => x.classList.toggle("on", x.querySelector("input").checked));
    toast(L(`✔ Quotation design: ${QLAYOUTS.find(([k]) => k === r.value)[1]} — ab poore office ki quotations isi mein`, `✔ Quotation design: ${QLAYOUTS.find(([k]) => k === r.value)[1]} — the whole office's quotations use it now`));
  })));
}
const fsDay = (iso) => { const d = new Date(iso + "T00:00:00"); return isNaN(d) ? "" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); };
// ---- the CRM's own festive look (settings key "festive_ui" { on, off: [keys] }) — screens only, festui.js.
//      Every festival on its own (2 days before → the festival day). Holi / Ganpati / Diwali move every year: their dates live in settings "festive".dates.
function crmFestCard(v, ro) {
  const off = new Set(v.off || []), today = todayIso(), cal = S.settings.festive || {};
  const now = festUiToday({ festive_ui: v, festive: cal });
  const info = FESTS.filter((f) => FEST_UI[f.k]).map((f) => ({ ...f, nx: festNext(f.k, today, cal) }));
  const soon = info.filter((f) => f.nx && !off.has(f.k)).sort((x, y) => x.nx.localeCompare(y.nx))[0];
  return `<div class="card sec" style="max-width:860px" id="fuCard"><div class="card-h"><h3>✨ ${L("CRM festive look", "CRM festive look")}</h3><span class="sp"></span>
      <label class="check"><input type="checkbox" id="fuOn" ${v.on !== false ? "checked" : ""} ${ro ? "disabled" : ""}> ${L("Chalu", "On")}</label></div>
    <div class="card-b">
      <p class="mu" style="font-size:12.5px;margin-top:0">${L("Har festival pe CRM khud sajta hai — festival ke rang (buttons, links, menu), top bar ke neeche patti, halki chamak, menu mein art, Dashboard pe greeting card, login screen. Festival se 2 din pehle se festival ke din tak, apne aap — agle din se normal. Sirf CRM screen — customer ko kuch nahi jaata.", "The CRM dresses itself for every festival — festival colours (buttons, links, menu), a band under the top bar, a soft sparkle, art in the menu, a greeting card on the Dashboard, the login screen. From 2 days before a festival to the day itself, automatically — back to normal the next day. Screens only — nothing goes to customers.")}</p>
      <div class="fs-now">${v.on === false ? L("⏸ Band hai — kisi ko nahi dikhega", "⏸ Off — nobody sees it") : now ? `✨ ${L("Abhi", "Now")}: <b>${FEST_UI[now.key].e} ${h(festMeta(now.key, now.date).n)}</b> <span class="mu">(${h(fsDay(now.date))})</span>` : soon ? `${L("Agla", "Next")}: <b>${FEST_UI[soon.k].e} ${h(soon.n)}</b> <span class="mu">(${h(fsDay(soon.nx))})</span>` : L("Abhi koi festival nahi", "No festival right now")}</div>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin-top:10px">${info.map((f) => `<button type="button" class="chip ${off.has(f.k) ? "" : "on"}" data-fuk="${f.k}" aria-pressed="${!off.has(f.k)}" ${ro || v.on === false ? "disabled" : ""} title="${h(f.nx ? fsDay(f.nx) : L("date daalo (neeche)", "set the date (below)"))}">${FEST_UI[f.k].e} ${h(f.n)}${f.nx ? ` <span style="font-weight:400;opacity:.75;margin-left:4px">· ${h(fsDay(f.nx).replace(/ \d{4}$/, ""))}</span>` : " ⚠"}</button>`).join("")}</div>
      <div class="row fu-dates" style="flex-wrap:wrap;gap:8px 16px;margin-top:12px;align-items:center"><span class="mu" style="font-size:12.5px">${L("Har saal badalti dates", "Dates that move every year")}:</span>
        ${info.filter((f) => LUNAR.includes(f.k)).map((f) => `<label class="row" style="gap:6px;font-size:13px">${FEST_UI[f.k].e} ${h(f.n)} <input class="input" type="date" style="width:auto;padding:5px 8px" data-fud="${f.k}" value="${h(cal.dates?.[f.k] || "")}" ${ro ? "disabled" : ""}></label>`).join("")}</div>
      ${info.some((f) => LUNAR.includes(f.k) && !f.nx) ? `<div class="fs-warn">⚠ ${h(info.filter((f) => LUNAR.includes(f.k) && !f.nx).map((f) => f.n).join(", "))} — ${L("agle saal ki date daalo", "set next year's date")}</div>` : ""}
      <p class="mu" style="font-size:12px;margin:10px 0 0">${L("Chip dabao = us festival pe on / off. Har koi apne liye top bar ke festival button se band kar sakta hai.", "Click a chip = on / off for that festival. Anyone can turn it off just for themselves with the festival button in the top bar.")}</p>
    </div></div>`;
}
function wireCrmFestCard(el) {
  const card = () => $("#fuCard", el);
  const save = (patch, msg) => busy(null, async () => {
    const v = { on: true, off: [], ...(S.settings.festive_ui || {}), ...patch };
    const { error } = await sb.from("settings").upsert({ key: "festive_ui", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    S.settings.festive_ui = v; applyFestUi(S.settings); toast(msg);
    card().outerHTML = crmFestCard(v, false); wireCrmFestCard(el);
  });
  $("#fuOn", card())?.addEventListener("change", (e) => save({ on: e.target.checked }, e.target.checked ? L("✔ CRM festive look ON — sabko dikhega", "✔ CRM festive look ON — for everyone") : L("CRM festive look OFF", "CRM festive look OFF")));
  $$("[data-fuk]", card()).forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.fuk, cur = S.settings.festive_ui?.off || [];
    save({ off: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] }, L("✔ Save ho gaya", "✔ Saved"));
  }));
  // the moving festivals' dates (settings "festive".dates — the key keeps only the calendar now)
  $$("[data-fud]", card()).forEach((x) => x.addEventListener("change", () => busy(null, async () => {
    if (x.value && !/^\d{4}-\d{2}-\d{2}$/.test(x.value)) return;
    const cur = S.settings.festive || {}, dates = { ...(cur.dates || {}) };
    if (x.value) dates[x.dataset.fud] = x.value; else delete dates[x.dataset.fud];
    const v = { ...cur, dates };
    const { error } = await sb.from("settings").upsert({ key: "festive", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    S.settings.festive = v; applyFestUi(S.settings); toast(L("✔ Date save ho gayi", "✔ Date saved"));
    card().outerHTML = crmFestCard(S.settings.festive_ui || {}, false); wireCrmFestCard(el);
  })));
}
// ---- mail open tracking switches (settings key "mail_track")
function trackCard(v, ro) {
  return `<div class="card sec" style="max-width:860px" id="mtCard"><div class="card-h"><h3>👁 ${L("Mail open tracking", "Mail open tracking")}</h3></div>
    <div class="card-b">
      <p class="mu" style="font-size:12.5px;margin-top:0">${L("CRM se gaye har mail mein ek chhoti invisible image aur tracked links jaate hain. Customer mail kholega toh bhejne wale ko popup aayega, lead pe 👁 line aayegi aur 10 minute mein call ka follow-up lag jayega. List: Inbox → 👁 Khole gaye.", "Every CRM mail carries a tiny invisible image and tracked links. When the customer opens it, the sender gets a popup, the lead gets a 👁 line and a call follow-up in 10 minutes. List: Inbox → 👁 Opened.")}</p>
      <label class="check"><input type="checkbox" id="mtOn" ${v.on !== false ? "checked" : ""} ${ro ? "disabled" : ""}> ${L("Mail open tracking chalu", "Mail open tracking on")}</label>
      <label class="check" style="margin-top:6px"><input type="checkbox" id="mtRc" ${v.receipt !== false ? "checked" : ""} ${ro ? "disabled" : ""}> ${L("Outlook se bheje mail mein <b>read receipt</b> bhi maango — classic Outlook images band rakhta hai, receipt se pakka pata chalta hai", "Also ask for a <b>read receipt</b> on mails sent from Outlook — classic Outlook blocks images, the receipt confirms the read")}</label>
      <p class="mu" style="font-size:12px;margin:10px 0 0">${L("Sirf customer ka kholna gina jata hai. Aapka ya office ke network se kholna, aur Google / Apple ki machine ka apne aap load karna nahi gina jata. Jahan pakka na ho wahan CRM “khola” nahi bolta: customer ke mail mein images band hon, ya mail Gmail se bheji ho aur Gmail mein hi khuli ho.", "Only the customer's opening is counted. Opening it yourself or from the office network, and Google / Apple servers loading it on their own, are not counted. Where it is not certain the CRM does not say “opened”: images blocked in the customer's mail, or a mail sent from Gmail and opened in Gmail.")}</p>
    </div></div>`;
}
function wireTrackCard(el) {
  const save = (patch, msg) => busy(null, async () => {
    const v = { on: true, receipt: true, ...(S.settings.mail_track || {}), ...patch };
    const { error } = await sb.from("settings").upsert({ key: "mail_track", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    S.settings.mail_track = v; toast(msg);
  });
  $("#mtOn", el)?.addEventListener("change", (e) => save({ on: e.target.checked }, e.target.checked ? L("✔ Mail open tracking ON", "✔ Mail open tracking ON") : L("Mail open tracking OFF", "Mail open tracking OFF")));
  $("#mtRc", el)?.addEventListener("change", (e) => save({ receipt: e.target.checked }, e.target.checked ? L("✔ Outlook read receipt ON", "✔ Outlook read receipt ON") : L("Outlook read receipt OFF", "Outlook read receipt OFF")));
}
function bannerCard(ro) {
  const v = S.settings.email_banner || {}, list = bannerList(), act = v.active || list[0]?.id;
  return `<div class="card sec" style="max-width:860px" id="ebCard"><div class="card-h"><h3>📧 ${L("Email banners", "Email banners")} <span class="mu" style="font-weight:500">(${list.length}/${MAX_BANNERS})</span></h3><span class="sp"></span>
      <label class="check"><input type="checkbox" id="ebOn" ${v.on !== false ? "checked" : ""} ${ro ? "disabled" : ""}> ${L("Har mail ke neeche lagao", "Add under every mail")}</label></div>
    <div class="card-b">
      <p class="mu" style="font-size:12.5px;margin-top:0">${L("Jo banner <b>chuna</b> hai, wahi poori team ke har CRM mail mein lagta hai — Gmail mein kholo dabao, draft template + banner ke saath khulta hai. Banner badlo, agle mail se sabke liye naya.", "The <b>selected</b> banner goes into every CRM mail of the whole team — press Open in Gmail and the draft opens with the template + banner. Change it and everyone's next mail uses the new one.")}</p>
      <div class="eb-list">${list.map((b) => `<label class="eb-item ${b.id === act ? "on" : ""}">
        <div class="eb-top"><input type="radio" name="ebAct" value="${h(b.id)}" ${b.id === act ? "checked" : ""} ${ro ? "disabled" : ""}><b>${h(b.name || L("Banner", "Banner"))}</b>${b.id === act ? `<span class="badge good">${L("Team ke liye ON", "In use by the team")}</span>` : ""}<span class="sp" style="flex:1"></span>
          ${ro ? "" : `<button type="button" class="btn sm ghost" data-ebedit="${h(b.id)}">${ic("file")} ${L("Edit", "Edit")}</button><button type="button" class="btn sm ghost danger" data-ebdel="${h(b.id)}" title="${h(L("Delete", "Delete"))}">${ic("trash")}</button>`}</div>
        <img src="${h(b.url)}" alt="${h(b.name || "")}"><div class="mu" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">🔗 ${h(b.link || "—")}</div></label>`).join("")}</div>
      ${ro ? "" : `<div class="row" style="margin-top:12px"><button class="btn primary" id="ebAdd" ${list.length >= MAX_BANNERS ? "disabled" : ""}>${ic("plus")} ${L("Naya banner", "Add banner")}</button>
        <span class="mu" style="font-size:12px">${list.length >= MAX_BANNERS ? L("Max 5 — naya daalne ke liye ek delete karo", "Max 5 — delete one to add another") : L("PNG / JPG, ~1000 × 250 px, 1 MB tak", "PNG / JPG, ~1000 × 250 px, up to 1 MB")}</span></div>
      <div class="mu" id="ebTeam" style="font-size:12.5px;margin-top:10px"></div>`}
    </div></div>`;
}
function wireBannerCard(el) {
  const card = $("#ebCard", el); if (!card) return;
  const redraw = () => { card.outerHTML = bannerCard(false); wireBannerCard(el); };
  // every change gets a new version → each person's Gmail script re-applies the signature
  const save = async (patch, msg) => {
    const cur = S.settings.email_banner || {}, list = patch.list || bannerList(), active = patch.active || cur.active || list[0]?.id;
    const a = list.find((b) => b.id === active) || list[0];
    const v = { ...cur, list, ...patch, active: a?.id || null, url: a?.url || null, link: a?.link || null, ver: `${a?.id || "none"}-${Date.now()}` };
    const { error } = await sb.from("settings").upsert({ key: "email_banner", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    S.settings.email_banner = v; toast(msg); redraw();
  };
  const upload = async (file) => {
    const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg"), path = `email-banner-${Date.now()}.${ext}`;
    const { error } = await sb.storage.from("brand").upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
    if (error) throw error;
    return sb.storage.from("brand").getPublicUrl(path).data.publicUrl;
  };
  const editor = (b) => {
    const isNew = !b;
    const m = modal({ title: isNew ? L("📧 Naya banner", "📧 Add banner") : L("📧 Banner edit", "📧 Edit banner"), body: `
      <label class="f">${L("Naam (sirf aapke liye)", "Name (just for you)")}</label><input class="input" id="bnName" maxlength="60" value="${h(b?.name || "")}" placeholder="${h(L("jaise Diwali offer", "e.g. Diwali offer"))}">
      <label class="f">${isNew ? L("Banner image *", "Banner image *") : L("Naya image (optional — khaali chhodo to wahi rahega)", "New image (optional — leave empty to keep it)")}</label>
      <input class="input" type="file" id="bnFile" accept="image/png,image/jpeg,image/gif,image/webp">
      <label class="f">${L("Banner pe click karne se kya khule", "Link when the banner is clicked")}</label><input class="input" id="bnLink" maxlength="300" value="${h(b?.link || S.settings.company?.website_url || "https://www.genesisinfoserve.com")}">
      <div class="sigprev" style="margin-top:12px"><img id="bnPrev" src="${h(b?.url || "")}" alt="" style="width:100%;max-width:760px;${b?.url ? "" : "display:none"}"></div>`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="bnSave">Save</button>` });
    let picked = null;
    $("#bnFile", m).onchange = (e) => {
      const f = e.target.files?.[0]; picked = null; if (!f) return;
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) return toast(L("Sirf PNG / JPG / GIF / WebP image", "Images only: PNG / JPG / GIF / WebP"), true);
      if (f.size > 1048576) return toast(L("Image 1 MB se chhoti honi chahiye", "The image must be under 1 MB"), true);
      picked = f; const i = $("#bnPrev", m); i.src = URL.createObjectURL(f); i.style.display = "";
    };
    $("#bnSave", m).onclick = (e) => busy(e.target, async () => {
      const link = $("#bnLink", m).value.trim(), name = $("#bnName", m).value.trim();
      if (link && !/^https?:\/\//i.test(link)) return toast(L("Link https:// se shuru hona chahiye", "The link must start with https://"), true);
      if (isNew && !picked) return toast(L("Banner image chuno", "Pick a banner image"), true);
      const url = picked ? await upload(picked) : b.url;
      const list = bannerList().slice();
      if (isNew) list.push({ id: "b" + Date.now().toString(36), name: name || L("Banner", "Banner") + " " + (list.length + 1), url, link });
      else Object.assign(list.find((x) => x.id === b.id), { name: name || b.name, url, link });
      closeModal();
      await save({ list }, isNew ? L("✔ Banner add ho gaya — team ke liye use karne ko use chuno", "✔ Banner added — select it to use it for the team") : L("✔ Banner update ho gaya", "✔ Banner updated"));
    });
  };
  $("#ebAdd", card)?.addEventListener("click", () => editor(null));
  $$("[data-ebedit]", card).forEach((x) => x.onclick = (e) => { e.preventDefault(); editor(bannerList().find((b) => b.id === x.dataset.ebedit)); });
  $$("[data-ebdel]", card).forEach((x) => x.onclick = async (e) => {
    e.preventDefault();
    const list = bannerList(), b = list.find((y) => y.id === x.dataset.ebdel), act = (S.settings.email_banner || {}).active || list[0]?.id;
    if (b.id === act) return toast(L("Ye banner abhi team use kar rahi hai — pehle doosra chuno, phir delete karo", "The team is using this banner — select another one first, then delete"), true);
    if (!(await confirmBox(L(`"${b.name}" banner delete karna hai?`, `Delete the "${b.name}" banner?`), "Delete"))) return;
    busy(x, () => save({ list: list.filter((y) => y.id !== b.id) }, L("🗑 Banner delete ho gaya", "🗑 Banner deleted")));
  });
  $$("input[name=ebAct]", card).forEach((r) => r.onchange = () => busy(null, () => save({ active: r.value }, L("✔ Team banner badla — agle mail se sabke liye", "✔ Team banner changed — everyone's next mail uses it"))));
  $("#ebOn", card).onchange = (e) => busy(null, () => save({ on: e.target.checked }, e.target.checked ? L("✔ Banner ON", "✔ Banner ON") : L("Banner OFF — mails bina banner ke", "Banner OFF — mails go without it")));
  // who already has it in their Gmail
  sb.rpc("banner_team_status").then(({ data }) => {
    const box = $("#ebTeam", card); if (!box || !data) return;
    const ok = data.filter((r) => r.sig_ok), todo = data.filter((r) => !r.sig_ok);
    box.innerHTML = `📬 ${L("Gmail ready (naya code)", "Gmail ready (new code)")}: <b>${ok.length}/${data.length}</b>${todo.length ? ` · ${L("baaki", "pending")}: ${todo.map((r) => h(userName(r.user_id)) + (r.connected ? "" : L(" (Gmail setup nahi)", " (no Gmail setup)"))).join(", ")}` : " ✔"}`;
  });
}

function brandCard(b, ro) {
  const cur = b.login_scene || "supernova", tg = b.tagline || TAGLINES[0], custom = !TAGLINES.includes(tg);
  return `<div class="card sec" style="max-width:860px"><div class="card-h"><h3>🎬 ${L("Login screen", "Login screen")}</h3></div><div class="card-b">
    <fieldset ${ro ? "disabled" : ""} style="border:0;padding:0;margin:0"><div class="grid2">
      <div><label class="f">Background</label><select class="input" id="brA">${SCENES.map((k) => `<option value="${k}" ${k === cur ? "selected" : ""}>${h(FX_NAMES[k])}</option>`).join("")}</select></div>
      <div><label class="f">Tagline</label><select class="input" id="brT">${TAGLINES.map((t) => `<option ${t === tg ? "selected" : ""}>${h(t)}</option>`).join("")}<option value="__c" ${custom ? "selected" : ""}>${L("Apni likho…", "Write your own…")}</option></select>
        <input class="input" id="brC" maxlength="80" value="${custom ? h(tg) : ""}" ${custom ? "" : "hidden"} style="margin-top:8px" placeholder="${h(L("Apni tagline", "Your tagline"))}"></div></div>
      ${ro ? "" : `<div class="row" style="margin-top:12px"><button class="btn primary" id="brSave">Save</button><span class="mu" style="font-size:12.5px">${L("Sabke login page pe agli baar se dikhega.", "Everyone sees it on the login page from their next visit.")}</span></div>`}</fieldset></div></div>`;
}
function wireBrandCard(el, b) {
  $("#brT", el)?.addEventListener("change", (e) => { $("#brC", el).hidden = e.target.value !== "__c"; });
  $("#brSave", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const t = $("#brT", el).value === "__c" ? $("#brC", el).value.trim() : $("#brT", el).value;
    if (!t) return toast(L("Tagline likho", "Write a tagline"), true);
    const sc = $("#brA", el).value, v = { login_scene: sc, login_animation: sc === "supernova" ? b.login_animation || "server" : sc, tagline: t.slice(0, 80) };
    const { error } = await sb.from("settings").upsert({ key: "branding", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    try { localStorage.setItem("crm_brand", JSON.stringify(v)); } catch { /* ignore */ }
    toast(L("Login screen saved ✔", "Login screen saved ✔"));
  }));
}
const redirectUrl = () => location.origin + location.pathname.replace(/[^/]*$/, "") + "auth-redirect.html";
function outlookCard(o, ro) {
  const ok = /^[0-9a-f-]{36}$/i.test(o.client_id || ""), cp = (v) => `<button class="btn sm" data-copy="${h(v)}">${ic("copy")} Copy</button>`;
  return `<div class="card sec" style="max-width:860px"><div class="card-h"><h3>📩 Outlook / Microsoft 365 setup</h3><span class="sp"></span>
    <span class="badge ${ok ? "good" : "warn"}">${ok ? L("Setup ho gaya", "Set up") : L("Setup baaki", "Not set up")}</span></div><div class="card-b">
    <p class="mu" style="margin-top:0">${h(L("Isse customers ke Outlook replies CRM Inbox mein aate hain. Ek baar Microsoft 365 Admin karega (~10 min, free). CRM mail padhta hai aur Outlook mein draft banata hai — khud kabhi bhejta ya delete nahi karta.", "This brings customers' Outlook replies into the CRM Inbox. A Microsoft 365 admin does it once (~10 min, free). The CRM reads mail and makes drafts in Outlook — it never sends or deletes by itself."))}</p>
    <ol class="steps">
      <li>${L("Kholo", "Open")} <a href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/CreateApplicationBlade" target="_blank" rel="noopener noreferrer"><b>Entra → App registrations → New registration</b></a> ${L("(office admin account se)", "(with the office admin account)")}</li>
      <li>Name: <span class="mono">Genesis CRM</span> ${cp("Genesis CRM")} · ${L("Supported accounts", "Supported accounts")}: <b>Accounts in this organizational directory only</b></li>
      <li>Redirect URI → <b>Single-page application (SPA)</b> → <span class="mono" style="word-break:break-all">${h(redirectUrl())}</span> ${cp(redirectUrl())} → <b>Register</b></li>
      <li><b>API permissions → Add a permission → Microsoft Graph → Delegated → Mail.Read + Mail.ReadWrite</b> → Add → <b>Grant admin consent</b> ${L("(isse kisi user ko alag permission nahi deni padegi)", "(so no user is asked for permission)")}</li>
      <li>${L("Overview page se dono IDs copy karke yahan paste karo aur Save:", "Copy both IDs from the Overview page, paste them here and Save:")}</li></ol>
    <fieldset ${ro ? "disabled" : ""} style="border:0;padding:0;margin:0"><div class="grid2">
      <div><label class="f">Application (client) ID</label><input class="input mono" id="olId" value="${h(o.client_id || "")}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" maxlength="36"></div>
      <div><label class="f">Directory (tenant) ID</label><input class="input mono" id="olTen" value="${h(o.tenant_id || "")}" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" maxlength="36"></div></div>
      <div class="row" style="margin-top:12px">${ro ? "" : `<button class="btn primary" id="olSave">Save</button>`}${ok ? `<button class="btn" id="olTest">🔗 ${L("Mera Outlook connect karke test karo", "Connect my Outlook & test")}</button>` : ""}</div></fieldset>
    ${!ro ? `<div class="olsrv">
      <div class="row" style="gap:8px"><h4 style="margin:0">⚡ ${L("Server sync — CRM band ho tab bhi replies + attachments", "Server sync — replies + attachments even while the CRM is closed")}</h4><span class="sp" style="flex:1"></span>
        <span class="badge ${o.server ? "good" : ""}" id="olSrvOn">${o.server ? L("Chalu · har minute", "On · every minute") : L("Band", "Off")}</span></div>
      <ol class="steps">
        ${ok ? "" : `<li>${L("Pehle upar wale steps karke Client ID + Tenant ID <b>Save</b> karo", "First do the steps above and <b>Save</b> the Client ID + Tenant ID")} — <b style="color:var(--bad)">${L("abhi baaki", "not done yet")}</b></li>`}
        <li>${L("Usi app mein", "In the same app")}: <b>API permissions → Add a permission → Microsoft Graph → Application permissions → Mail.Read + Mail.ReadWrite</b> → Add → <b>Grant admin consent</b> <span class="mu">(${L("Mail.ReadWrite se server har user ka Outlook draft banata hai — kisi ko browser mein login nahi karna padta, kabhi expire nahi hota", "with Mail.ReadWrite the server makes every user's Outlook draft — nobody has to log in in the browser, it never expires")})</span></li>
        <li><b>Certificates &amp; secrets → New client secret</b> (24 months) → ${L("uski <b>Value</b> copy karke neeche daalo", "copy its <b>Value</b> and paste it below")}</li>
        <li>${L("Directory (tenant) ID upar bhara hona chahiye", "The Directory (tenant) ID above must be filled")}${o.tenant_id ? " ✔" : ` — <b style="color:var(--bad)">${L("abhi khaali hai", "empty right now")}</b>`}</li>
        <li><b>${L("Server sync test karo", "Test server sync")}</b> — ${L("pass hote hi har minute apne aap chalega", "once it passes it runs every minute by itself")}</li></ol>
      <div class="row" style="gap:8px;align-items:flex-end">
        <div style="flex:1;min-width:220px"><label class="f">Client secret (Value)</label><input class="input mono" id="olSec" type="text" style="-webkit-text-security:disc" autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore maxlength="300" placeholder="${L("yahan paste karo — save ke baad dikhta nahi", "paste here — hidden once saved")}"></div>
        <button class="btn" id="olSecSave">${L("Secret save karo", "Save secret")}</button>
        <button class="btn primary" id="olSrvTest"${ok ? "" : " disabled"}>${L("Server sync test karo", "Test server sync")}</button></div>
      <div id="olSrvSt" class="mu" style="font-size:12.5px;margin-top:8px"></div>
      <div id="olDrSt" style="margin-top:8px"></div>
      <div id="olSrvRes"></div>
      <p class="mu" style="font-size:12px;margin:8px 0 0">${h(L("Application permission se app company ke mailboxes padh sakta hai; CRM sirf un logon ke inbox dekhta hai jinka mail app Outlook hai, aur unmein se sirf customers ke replies + enquiry mails rakhta hai. Chaho toh Exchange mein ApplicationAccessPolicy se ise sirf CRM users tak limit kar do.", "With an application permission the app can read the company's mailboxes; the CRM only looks at the inboxes of people whose mail app is Outlook, and keeps only customers' replies + enquiry mails. You can limit it to CRM users with an Exchange ApplicationAccessPolicy."))}</p>
    </div>` : ""}
    <p class="mu" style="font-size:12.5px;margin-bottom:0">${h(L("Save ke baad har Outlook user ko CRM ke upar “Outlook connect karo” ka 1-click button dikhega. Ek baar connect kiya toh browser band karne ke baad bhi connected rehta hai (logout karne pe hat jata hai).", "After saving, every Outlook user sees a 1-click “Connect Outlook” button at the top of the CRM. Once connected it stays connected after the browser is closed (logging out disconnects it)."))}</p>
  </div></div>`;
}
// server sync status: secret saved? + each Outlook user's last run
async function olSrvStatus(el) {
  const box = $("#olSrvSt", el); if (!box) return;
  const { data: s } = await sb.rpc("outlook_server_status");
  if (!s) return;
  const ago = (t) => t ? dOnly(t) + " " + new Date(t).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—";
  box.innerHTML = `${s.secret ? `🔑 ${L("Secret saved", "Secret saved")} ••••${h(s.secret_tail || "")}` : `🔑 ${L("Secret abhi nahi daala", "No secret yet")}`}
    <div class="mu" style="font-size:12.5px;margin-top:6px">${L("Server sirf unka mailbox padhta hai jinhone CRM se Outlook login kiya hai (Inbox → Outlook → Connect).", "The server reads only the mailboxes of people who logged in to Outlook from the CRM (Inbox → Outlook → Connect).")}</div>
    ${(s.users || []).length ? `<div class="olsrv-u">${s.users.map((u) => `<div class="row" style="gap:4px 8px;flex-wrap:wrap"><b>${h(u.name)}</b><span class="mono" style="overflow-wrap:anywhere">${h(u.email)}</span><span class="sp" style="flex:1"></span>
      ${u.on ? `<span class="badge good">🔗 ${L("login hai · padh raha", "logged in · read")}</span>
        ${u.run_at ? `<span class="badge ${u.ok ? "good" : "bad"}">${u.ok ? "✔ " + ago(u.run_at) : "✖ " + h(u.error || "")}</span>` : `<span class="badge">${L("abhi chala nahi", "not run yet")}</span>`}
        <button class="btn sm ghost" data-oloff="${u.id}" data-olname="${h(u.name)}">${L("Band karo", "Turn off")}</button>`
      : `<span class="badge">${L("login nahi · nahi padhta", "not logged in · not read")}</span>`}</div>`).join("")}</div>`
      : `<div>${L("Abhi kisi ne Outlook login nahi kiya — user Inbox → Outlook → Connect dabaye.", "Nobody has logged in to Outlook yet — the user presses Inbox → Outlook → Connect.")}</div>`}`;
  box.querySelectorAll("[data-oloff]").forEach((b) => b.onclick = async () => {
    if (!(await confirmBox(L(`${b.dataset.olname} ka Outlook server sync band karna hai? Unka mailbox ab nahi padha jayega (wo khud dobara Connect karke on kar sakte hain).`, `Turn off Outlook server sync for ${b.dataset.olname}? Their mailbox will no longer be read (they can Connect again themselves).`), L("Haan, band karo", "Yes, turn off")))) return;
    const { error } = await sb.rpc("outlook_link", { p_on: false, p_user: b.dataset.oloff });
    if (error) return toast(error.message, true);
    toast(L("✔ Band ho gaya", "✔ Turned off")); olSrvStatus(el).catch(() => {});
  });
}
// can the server make Outlook drafts? (Mail.ReadWrite application permission)
async function olDraftStatus(el) {
  const box = $("#olDrSt", el); if (!box) return;
  box.innerHTML = `<span class="badge">✏️ ${L("Draft permission check ho raha hai…", "Checking the draft permission…")}</span>`;
  const { data, error } = await sb.functions.invoke("outlook-draft", { body: { action: "check" } });
  let d = data; if (error) { try { d = await error.context.json(); } catch { d = { ok: false, error: error.message }; } }
  if (!box.isConnected) return;
  box.innerHTML = d?.drafts
    ? `<span class="badge good">✏️ ${L("Outlook drafts server se ban rahe hain ✔ — kisi user ko login nahi karna", "Outlook drafts are made by the server ✔ — no user needs to log in")}</span>`
    : d?.ok ? `<div class="banner" style="margin:0;background:var(--warn-soft, #fff4e0);border-color:transparent"><div>✏️ <b>${L("Draft permission nahi hai", "No draft permission")}</b> — ${L("Entra app → API permissions → Add → Microsoft Graph → <b>Application</b> → <b>Mail.ReadWrite</b> → Add → <b>Grant admin consent</b>. Phir yahan <b>Dobara check</b> dabao. Tab tak drafts sirf unke bante hain jinhone is browser mein Outlook connect kiya hai.", "Entra app → API permissions → Add → Microsoft Graph → <b>Application</b> → <b>Mail.ReadWrite</b> → Add → <b>Grant admin consent</b>. Then press <b>Check again</b> here. Until then drafts work only for people who connected Outlook in their browser.")} <button class="btn sm" id="olDrRe">${L("Dobara check", "Check again")}</button></div></div>`
    : `<span class="badge bad">✏️ ${h(d?.error || L("Draft check fail", "Draft check failed"))}</span> <button class="btn sm" id="olDrRe">${L("Dobara check", "Check again")}</button>`;
  $("#olDrRe", box)?.addEventListener("click", () => olDraftStatus(el).catch(() => {}));
}
function wireOutlookCard(el, o) {
  olSrvStatus(el).catch(() => {});
  if (/^[0-9a-f-]{36}$/i.test(o.client_id || "")) olDraftStatus(el).catch(() => {});
  $("#olSecSave", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const v = $("#olSec", el).value.trim(); if (!v) return toast(L("Pehle secret ki Value paste karo", "Paste the secret's Value first"), true);
    if (v.length < 30 || /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v)) { $("#olSec", el).value = ""; return toast(L("Ye client secret nahi hai: Value lagbhag 40 characters ki hoti hai (Secret ID nahi). Purana secret waise hi hai.", "This is not a client secret: the Value is about 40 characters (not the Secret ID). The saved secret is unchanged."), true); }
    const { data: now } = await sb.rpc("outlook_server_status");
    if (now?.secret && !(await confirmBox(L("Naya secret purane ki jagah aa jayega, aur purana wapas nahi aayega. Save karun?", "The new secret replaces the saved one, and the old one cannot be brought back. Save it?"), L("Haan, save karo", "Yes, save")))) return;
    const { error } = await sb.rpc("set_integration_key", { p_name: "ms_client_secret", p_value: v }); if (error) throw error;
    $("#olSec", el).value = ""; toast(L("Secret vault mein save ✔ — ab test karo", "Secret saved in the vault ✔ — now test it")); olSrvStatus(el);
  }));
  $("#olSrvTest", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const out = $("#olSrvRes", el);
    const { data, error } = await sb.functions.invoke("outlook-sync", { body: { action: "test" } });
    let d = data;
    if (error) { try { d = await error.context.json(); } catch { d = { ok: false, error: error.message }; } }
    if (d?.error) { out.innerHTML = `<div class="banner" style="margin-top:10px;background:var(--bad-soft);border-color:transparent"><div>✖ ${h(d.error)}</div></div>`; olSrvStatus(el); return; }
    const us = d?.users || [];
    out.innerHTML = `<div class="banner" style="margin-top:10px"><div>${us.length ? us.map((u) => u.ok
      ? `✔ <b>${h(u.email)}</b> — ${u.replies} ${L("naye replies", "new replies")}, ${u.files} files, ${u.receipts} read receipts, ${u.rfqs} RFQs`
      : `✖ <b>${h(u.email)}</b> — ${h(u.error)}`).join("<br>") : L("Kisi user ka mail app Outlook nahi hai", "Nobody's mail app is Outlook")}</div></div>`;
    if (us.some((u) => u.ok)) {
      S.settings.outlook = { ...(S.settings.outlook || {}), server: true };
      const b = $("#olSrvOn", el); if (b) { b.className = "badge good"; b.textContent = L("Chalu · har minute", "On · every minute"); }
      startOutlookAutoSync(); toast(L("✅ Server sync chalu — ab CRM band ho tab bhi Outlook replies aayenge", "✅ Server sync is on — Outlook replies now come in even while the CRM is closed"));
    }
    olSrvStatus(el);
  }));
  $$("[data-copy]", el).forEach((b) => b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copy).then(() => toast(L("Copied ✔", "Copied ✔")), () => prompt("Copy", b.dataset.copy)); });
  $("#olTest", el)?.addEventListener("click", (e) => busy(e.target, outlookConnect));
  $("#olSave", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const id = $("#olId", el).value.trim(), ten = $("#olTen", el).value.trim(), G = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (id && !G.test(id)) return toast(L("Client ID galat lag raha hai — 36 characters ka hota hai (xxxxxxxx-xxxx-…)", "Client ID looks wrong — it is 36 characters (xxxxxxxx-xxxx-…)"), true);
    if (ten && !G.test(ten)) return toast(L("Tenant ID galat lag raha hai", "Tenant ID looks wrong"), true);
    const v = { ...(S.settings.outlook || {}), client_id: id, tenant_id: ten };   // keep the server-sync switch
    const { error } = await sb.from("settings").upsert({ key: "outlook", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    S.settings.outlook = v; toast(L("Outlook setup saved ✔ — ab test button dabao", "Outlook setup saved ✔ — now press the test button")); VIEWS.company(el); startOutlookAutoSync();
  }));
}
// a big file in 2 MB pieces: a piece that breaks on the way is asked for again (up to 5 times), not the whole file
async function fetchPieces(url, size, onPct) {
  const STEP = 2 * 1048576, out = new Uint8Array(size), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  if (!size) { const r = await fetch(url); if (!r.ok) throw new Error("Backup download failed (" + r.status + ")"); return new Uint8Array(await r.arrayBuffer()); }
  let at = 0;
  while (at < size) {
    const end = Math.min(at + STEP, size) - 1;
    for (let n = 1; ; n++) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${at}-${end}` }, cache: "no-store", signal: AbortSignal.timeout(90000) });
        if (r.status !== 206 && r.status !== 200) throw Object.assign(new Error("Backup download failed (" + r.status + ")"), { stop: r.status < 500 && r.status !== 429 });
        const part = new Uint8Array(await r.arrayBuffer());
        if (r.status === 200 && part.length === size) { onPct(100); return part; }          // the server sent the whole file at once
        if (part.length !== end - at + 1) throw new Error("short piece");
        out.set(part, at); break;
      } catch (e) {
        if (e.stop) throw e;
        if (n >= 5) throw new Error(L(`Backup file poori nahi aayi (${Math.round(at / 1048576)} / ${Math.round(size / 1048576)} MB). VPN ya download manager band karke dobara dabao.`,
          `The backup file did not arrive fully (${Math.round(at / 1048576)} of ${Math.round(size / 1048576)} MB). Turn off any VPN or download manager and press again.`));
        await wait(600 * n);
      }
    }
    at = end + 1; onPct(Math.floor(at / size * 100));
  }
  return out;
}
// ---- backups (Admin): list, download, back up now ----
async function wireBackupCard(el) {
  const box = $("#bkList", el); if (!box) return;
  const { data, error } = await sb.storage.from("backups").list("", { limit: 60, sortBy: { column: "name", order: "desc" } });
  if (!$("#bkList", el)) return;
  // one row per backup: Excel (sheet per section) + full JSON copy
  const all = data || [], byBase = new Map();
  for (const f of all) { const m = f.name.match(/^(.+)\.(json\.gz|xlsx)$/); if (!m) continue; const g = byBase.get(m[1]) || {}; g[m[2] === "xlsx" ? "x" : "j"] = f; byBase.set(m[1], g); }
  const files = [...byBase.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const kb = (f) => f ? ((f.metadata?.size || 0) / 1024).toFixed(0) + " KB" : "";
  const newest = files[0] ? Date.parse(files[0][1].j?.created_at || files[0][1].x?.created_at || 0) : 0;
  const stale = !newest || Date.now() - newest > 26 * 3600e3;
  const when = newest ? h(new Date(newest).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })) : "";
  box.innerHTML = error ? `<div class="empty">${h(friendly(error))}</div>` : !files.length ? `<div class="empty">${L("Abhi koi backup nahi — upar \"Abhi backup lo\" dabao", "No backups yet — press \"Back up now\"")}</div>`
    : `${stale ? `<div class="bk-stale">⚠️ ${L(`Aakhri backup ${when} ka hai — raat ka backup nahi bana. Upar "Abhi backup lo" dabao.`, `The last backup is from ${when} — last night's backup did not run. Press "Back up now" above.`)}</div>` : ""}
      <div class="hlist">${(() => { const row = ([base, g]) => { const [d, t, k] = base.split("_");
        return `<div class="hrow"><div class="hmain"><div class="hsum">📦 ${h(new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }))} · ${h(t.slice(0, 2) + ":" + t.slice(2))}
          ${k === "manual" ? `<span class="badge">${L("haath se", "manual")}</span>` : `<span class="badge good">auto</span>`}</div><div class="mu" style="font-size:12px">${[g.x ? "Excel " + kb(g.x) : "", g.j ? "JSON " + kb(g.j) : ""].filter(Boolean).join(" · ")}</div></div>
          ${g.x ? `<button class="btn sm primary" data-bk="${h(g.x.name)}">${ic("download")} Excel</button>` : g.j ? `<button class="btn sm primary" data-bkx="${h(g.j.name)}" data-sz="${+g.j.metadata?.size || 0}" title="${h(L("Is backup se Excel banake download karo", "Make an Excel file from this backup and download it"))}">${ic("download")} Excel</button>` : ""}
          ${g.j ? `<button class="btn sm" data-bk="${h(g.j.name)}" title="${h(L("Poora data (restore ke liye)", "Full data (for restore)"))}">${ic("download")} JSON</button>` : ""}
          <button class="btn sm ghost icon" data-bkdel="${h(base)}" data-bkf="${h([g.x?.name, g.j?.name].filter(Boolean).join("|"))}" title="${h(L("Ye backup delete karo", "Delete this backup"))}" aria-label="Delete backup">${ic("trash")}</button></div>`; };
        // the newest 5 in view, the rest one click away (like Run history)
        return files.slice(0, 5).map(row).join("") + (files.length > 5 ? `<details class="au-more"><summary><span class="au-more-l">${L(`Baaki ${files.length - 5} dikhao`, `Show ${files.length - 5} more`)}</span><span class="au-more-h">${L("Kam dikhao", "Show less")}</span><span class="au-chev" aria-hidden="true">▾</span></summary><div>${files.slice(5).map(row).join("")}</div></details>` : ""); })()}</div>`;
  $$("[data-bk]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const { data: u, error: e } = await sb.storage.from("backups").createSignedUrl(b.dataset.bk, 120, { download: b.dataset.bk });
    if (e) throw e;
    const a = document.createElement("a"); a.href = u.signedUrl; a.rel = "noopener"; document.body.append(a); a.click(); a.remove();
  }));
  // Excel made in the browser from the JSON backup (the server only writes the JSON — it has 2 s of CPU)
  $$("[data-bkx]", box).forEach((b) => b.onclick = () => busy(b, async () => {
    const { data: u, error: e } = await sb.storage.from("backups").createSignedUrl(b.dataset.bkx, 900);
    if (e) throw e;
    const bytes = await fetchPieces(u.signedUrl, +b.dataset.sz || 0, (p) => { b.textContent = p + "%"; });
    b.textContent = L("Excel ban raha hai…", "Making Excel…");
    // the Excel maker is a separate file: a missed load is tried again under a fresh address
    const { backupToExcel } = await import("./bkxl.js").catch(() => import("./bkxl.js?r=" + Date.now())).catch(() => { throw new Error(L("Excel banane wali file load nahi hui. Page refresh karke dobara dabao.", "The Excel maker did not load. Refresh the page and press again.")); });
    const xl = await backupToExcel(bytes);
    const a = document.createElement("a"); a.href = URL.createObjectURL(xl); a.download = b.dataset.bkx.replace(/\.json\.gz$/, ".xlsx");
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }));
  $$("[data-bkdel]", box).forEach((b) => b.onclick = async () => {
    const [d, t] = b.dataset.bkdel.split("_");
    const label = new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) + " " + t.slice(0, 2) + ":" + t.slice(2);
    const last = files.length <= 1;
    if (!(await confirmBox(L(`${label} wala backup (Excel + JSON) hamesha ke liye delete karna hai? Ye wapas nahi aayega.${last ? " ⚠️ Ye aakhri backup hai!" : ""}`,
      `Permanently delete the ${label} backup (Excel + JSON)? This cannot be undone.${last ? " ⚠️ This is the only backup!" : ""}`), "Delete"))) return;
    busy(b, async () => {
      const { data: gone, error: e } = await sb.storage.from("backups").remove(b.dataset.bkf.split("|"));
      if (e) throw e;
      if (!gone?.length) throw new Error(L("Delete nahi hua — permission nahi hai", "Not deleted — no permission"));
      toast(L("🗑 Backup delete ho gaya", "🗑 Backup deleted")); wireBackupCard(el);
    });
  });
  const now = $("#bkNow", el);
  if (now) now.onclick = () => busy(now, async () => {
    const r = await callFn("backup", {});
    toast(L(`💾 Backup ho gaya: ${num(r.rows)} records · ${num(r.tables || 0)} tables · ${num(r.kb || 0)} KB`, `💾 Backed up: ${num(r.rows)} records · ${num(r.tables || 0)} tables · ${num(r.kb || 0)} KB`));
    wireBackupCard(el);
  });
}
// ---- PC backup (migration 159): an office PC copies the backups + every stored file every hour
const fmtMB = (b) => (+b || 0) >= 1073741824 ? ((+b) / 1073741824).toFixed(1) + " GB" : ((+b || 0) / 1048576).toFixed(1) + " MB";
async function wirePcb(el) {
  const box = $("#pcbBox", el); if (!box) return;
  const { data: st, error } = await sb.rpc("pcb_status");
  if (!$("#pcbBox", el)) return;
  if (error) { box.innerHTML = `<div class="empty">${h(friendly(error))}</div>`; return; }
  const head = `<div class="pcb-h"><b>💻 ${L("Office PC pe copy", "Copy on an office PC")}</b><span class="sp"></span>`;
  if (!st?.set_up) {
    box.innerHTML = `${head}</div>
      <p class="mu" style="margin:4px 0 10px;font-size:12.5px">${L("Ek office PC har ghante <b>saare backups + saari files</b> (mail / ticket attachments, HR documents, logo) apne aap ek folder mein copy karega. Folder Google Drive / OneDrive ke andar rakho toh cloud pe bhi copy rahegi. Supabase band ho jaye tab bhi data aapke paas.", "An office PC copies <b>every backup + every file</b> (mail / ticket attachments, HR documents, logo) into a folder every hour, by itself. Put the folder inside Google Drive / OneDrive and there's a cloud copy too. Even if Supabase goes away, the data stays with you.")}</p>
      <button class="btn primary sm" id="pcbNew">💻 ${L("PC backup set up karo", "Set up PC backup")}</button>`;
  } else {
    const age = st.last_ok ? (Date.now() - new Date(st.last_ok)) / 3600000 : null;
    const [cls, word] = st.error ? ["bad", L("Galti", "Error")] : age == null ? ["warn", L("Pehli copy ka intezaar", "Waiting for the first copy")]
      : age < 2 ? ["good", "Live"] : age < 48 ? ["warn", L("Late", "Late")] : ["bad", L("Ruka hua", "Stopped")];
    const pct = st.server_files ? Math.min(100, Math.round((st.files || 0) * 100 / st.server_files)) : 100;
    box.innerHTML = `${head}<span class="badge ${cls}">${h(word)}</span></div>
      <div class="pcb-grid">
        <div><span class="mu">${L("Aakhri copy", "Last copy")}</span><b>${st.last_ok ? h(ago(st.last_ok)) : "—"}</b></div>
        <div><span class="mu">PC</span><b>${h(st.pc || "—")}</b></div>
        <div><span class="mu">${L("PC pe files", "Files on the PC")}</span><b>${num(st.files || 0)} / ${num(st.server_files || 0)}</b></div>
        <div><span class="mu">${L("Size", "Size")}</span><b>${fmtMB(st.bytes)} / ${fmtMB(st.server_bytes)}</b></div>
      </div>
      <div class="pcb-bar"><i style="width:${pct}%"></i></div>
      ${st.error ? `<p class="pcb-err">⚠️ ${h(st.error)}</p>` : ""}
      ${age != null && age >= 48 ? `<p class="pcb-err">⚠️ ${L("2 din se copy nahi hui — backup wala PC on karo / internet dekho.", "No copy for 2 days — turn on the backup PC / check its internet.")}</p>` : ""}
      ${age == null && !st.error ? `<p class="mu" style="font-size:12.5px;margin:6px 0 0">${L("Dono files PC pe ek folder mein rakh ke <b>Install-GenesisBackup.bat</b> chalao — pehli copy ke baad yahan “Live” dikhega.", "Put both files in one folder on the PC and run <b>Install-GenesisBackup.bat</b> — after the first copy this shows “Live”.")}</p>` : ""}
      <p class="mu" style="font-size:12px;margin:8px 0 10px">${L(`Key …${h(st.hint || "")} · ${h(st.created_by || "")} ne ${h(dOnly(st.created_at))} ko banayi. PC se kuch delete nahi hota — CRM mein file hate toh bhi PC pe rahegi.`, `Key …${h(st.hint || "")} · made by ${h(st.created_by || "")} on ${h(dOnly(st.created_at))}. Nothing is ever deleted on the PC — a file removed from the CRM stays there.`)}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn sm" id="pcbNew">🔁 ${L("Naya setup (naya PC / file kho gayi)", "New setup (new PC / lost file)")}</button>
        <button class="btn sm danger" id="pcbOff">⏹ ${L("Band karo", "Turn off")}</button></div>`;
  }
  $("#pcbNew", box).onclick = (e) => busy(e.currentTarget, async () => {
    if (st?.set_up && !(await confirmBox(L("Naya setup banate hi purane PC ki file kaam karna band kar degi. Usi PC pe naya setup chalana hoga.", "A new setup stops the old PC's file at once. You'll need to run the new setup on the PC."), L("Haan, naya banao", "Yes, make a new one")))) return;
    await makePcb(); wirePcb(el);
  });
  const off = $("#pcbOff", box);
  if (off) off.onclick = () => busy(off, async () => {
    if (!(await confirmBox(L("PC ki file ab kaam nahi karegi. PC pe jo copy hai woh wahi rahegi. Task hatane ke liye PC pe Task Scheduler → “Genesis Nova Backup” delete kar do.", "The PC's file stops working. The copy already on the PC stays. To remove the task, delete “Genesis Nova Backup” in Task Scheduler on the PC."), L("Haan, band karo", "Yes, turn off"), { danger: true }))) return;
    const { error: e } = await sb.rpc("pcb_off"); if (e) throw e;
    toast(L("PC backup band ho gaya", "PC backup turned off")); wirePcb(el);
  });
}
// the two files with this CRM + a fresh key inside — the key is never shown or stored anywhere else
async function makePcb() {
  const [ps, bat] = await Promise.all(["pc-backup.ps1", "pc-backup-install.bat"].map(async (f) => {
    const r = await fetch(f, { cache: "no-store" }); if (!r.ok) throw new Error(L("Backup file nahi mili", "Couldn't get the backup file") + " (" + f + ")");
    return r.text();
  }));
  const { data: key, error } = await sb.rpc("pcb_new_key"); if (error) throw error;
  const crlf = (s) => s.replace(/\r?\n/g, "\r\n");
  const script = "\ufeff" + crlf(ps.replace("__CRM_URL__", CONFIG.SUPABASE_URL).replace("__CRM_ANON__", CONFIG.SUPABASE_ANON_KEY).replace("__BACKUP_KEY__", key));
  const installer = crlf(bat);
  const m = modal({
    title: L("PC backup tayyar", "PC backup ready"),
    body: `<p style="margin-top:0">${L("Dono files download karo aur backup wale PC pe <b>ek hi folder</b> mein rakho — jaise <b>D:\\GenesisNovaBackup</b>, ya Google Drive / OneDrive ke andar ek folder (tab cloud pe bhi copy rahegi):", "Download both files and put them in <b>one folder</b> on the backup PC — e.g. <b>D:\\GenesisNovaBackup</b>, or a folder inside Google Drive / OneDrive (then there's a cloud copy too):")}</p>
      <div class="tly-dl"><button class="btn primary" data-dl="ps">⬇️ 1 · GenesisNovaBackup.ps1</button><button class="btn primary" data-dl="bat">⬇️ 2 · Install-GenesisBackup.bat</button></div>
      <ol class="tly-ol">
        <li>${L("<b>Install-GenesisBackup.bat</b> pe double-click. Windows “protected your PC” bole toh <b>More info → Run anyway</b>.", "Double-click <b>Install-GenesisBackup.bat</b>. If Windows says “protected your PC”, click <b>More info → Run anyway</b>.")}</li>
        <li>${L("Pehli baar saari files aayengi (thoda time lagega). Uske baad har ghante sirf nayi files.", "The first run brings every file (takes a while). After that, only new files every hour.")}</li>
        <li>${L("Is card pe “Live” dikhega. Kuch galat ho toh usi folder ki <b>backup.log</b> kholo — wajah likhi hogi.", "This card then shows “Live”. If something goes wrong, open <b>backup.log</b> in that folder — it says why.")}</li>
        <li>${L("PC on rahega tabhi copy hogi. 2 din copy na ho toh Admins ko notification aayega.", "Copies happen only while the PC is on. If there's no copy for 2 days, Admins get a notification.")}</li>
      </ol>
      <p class="mu" style="font-size:12.5px;margin-bottom:0">🔐 ${L(".ps1 file mein backup ki key hai aur PC wale folder mein company ka saara data hoga — folder sirf Admin ke account mein rakho, file kisi ko mat bhejna. File kho jaye toh yahan se naya setup bana lo (purana band ho jayega).", "The .ps1 file holds the backup key, and the PC folder will hold all company data — keep it in an Admin's account only and don't send the file to anyone. If it's lost, make a new setup here (the old one stops).")}</p>`,
    foot: `<button class="btn" data-close>${L("Ho gaya", "Done")}</button>`,
  });
  $$("[data-dl]", m).forEach((b) => b.onclick = () => {
    if (b.dataset.dl === "ps") download("GenesisNovaBackup.ps1", script, "application/octet-stream");
    else download("Install-GenesisBackup.bat", installer, "application/octet-stream");
    b.classList.remove("primary"); b.textContent = "✔ " + b.textContent.replace(/^⬇️ /, "");
  });
}
VIEWS.company = async (el) => {
  const { data } = await sb.from("settings").select("key, value").in("key", ["company", "payment_terms_days", "outlook", "branding", "email_banner", "mail_track", "erp_access", "festive", "festive_ui", "quote_layout"]);
  const m = Object.fromEntries((data || []).map((r) => [r.key, r.value]));
  if (m.email_banner) S.settings.email_banner = m.email_banner;
  if (m.mail_track) S.settings.mail_track = m.mail_track;
  if (m.festive) S.settings.festive = m.festive;
  if (m.festive_ui) S.settings.festive_ui = m.festive_ui;
  const c = m.company || {}, ro = !isAdmin();
  el.innerHTML = `<div class="card" style="max-width:860px"><div class="card-h"><h3>🏢 ${L("Company details", "Company details")}</h3><span class="sp"></span>${ro ? `<span class="badge">${L("Read-only (Admin edit karega)", "Read-only (Admin edits)")}</span>` : ""}</div>
    <div class="card-b"><fieldset ${ro ? "disabled" : ""} style="border:0;padding:0;margin:0"><div class="grid2">
      ${CO_FIELDS.map(([k, hi, en]) => `<div ${k === "address" ? 'style="grid-column:1/-1"' : ""}><label class="f">${h(L(hi, en))}</label><input class="input" data-co="${k}" value="${h(c[k] || "")}" maxlength="${k === "address" ? 300 : 120}"></div>`).join("")}
      <div><label class="f">${L("Payment terms (din) — invoice due date ke liye", "Payment terms (days) — for invoice due dates")}</label><input class="input" type="number" min="0" max="365" id="coTerms" value="${h(m.payment_terms_days ?? 30)}"></div>
    </div>${ro ? "" : `<div class="row" style="margin-top:14px"><button class="btn primary" id="coSave">Save</button></div>`}</fieldset></div></div>
    ${sealCard(ro)}
    ${bannerCard(ro)}
    ${layoutCard(m.quote_layout || S.settings.quote_layout || {}, ro)}
    ${crmFestCard(m.festive_ui || S.settings.festive_ui || {}, ro)}
    ${trackCard(m.mail_track || {}, ro)}
    ${isMgr() ? `<div class="card sec" style="max-width:860px"><div class="card-h"><h3>📦 ${L("Purana ERP data", "Old ERP data")}</h3></div><div class="card-b">
      <p class="mu" style="font-size:12.5px;margin-top:0">${L("ERP se aayi quotations aur renewals abhi sirf Admin / Manager dekh sakte hain. Chalu karoge toh sab employees (team wale bhi) inhe <b>dekh</b> sakenge — badal nahi sakenge. Automation → <b>Privacy</b> “Sirf apna data” ON ho toh har employee ko sirf <b>apne naam se bani</b> ERP quotations (ERP mein “Banayi: naam”) + apne customers ki ERP history dikhegi.", "Quotations and renewals from the old ERP are for Admin / Manager only. Turn this on and every employee (team members too) can <b>see</b> them — not change them. With Automation → <b>Privacy</b> “Own data only” on, each employee sees only the ERP quotations <b>made under their own name</b> (“Banayi: name” in the ERP) + the ERP history of their own customers.")}</p>
      <label class="check"><input type="checkbox" id="erpPub" ${m.erp_access?.public ? "checked" : ""} ${ro ? "disabled" : ""}> ${L("ERP ka purana data sab employees ko dikhao", "Show the old ERP data to every employee")}</label></div></div>` : ""}
    ${brandCard(m.branding || {}, ro)}
    ${outlookCard(m.outlook || {}, ro)}
    ${isAdmin() ? `<div class="card" style="max-width:860px" id="bkCard"><div class="card-h"><h3>💾 ${L("Backup", "Backup")}</h3><span class="sp"></span>
      <button class="btn sm primary" id="bkNow">${L("Abhi backup lo", "Back up now")}</button></div>
      <div class="card-b"><p class="mu" style="margin-top:0">${L("Har raat 3 baje poore CRM ka apne aap backup hota hai — <b>Excel</b> (har section ki alag sheet) + <b>JSON</b> (restore ke liye). Private, sirf Admin download kar sakta hai. 30 din ke roz ke backup + har mahine ki 1 tarikh wala 1 saal tak rakha jaata hai. Hafte mein ek baar latest backup download karke company laptop / OneDrive pe bhi rakh lo.", "The whole CRM is backed up automatically every night at 3 AM — <b>Excel</b> (one sheet per section) + <b>JSON</b> (for restore). Private, only Admins can download. Daily backups are kept for 30 days, the 1st-of-month one for a year. Once a week, download the latest one and keep a copy on a company laptop / OneDrive too.")}</p>
      <div id="bkList"><div class="empty">Loading…</div></div>
      <div id="pcbBox" class="pcb"></div></div></div>` : ""}
    ${isAdmin() ? SF.healthCardHtml() : ""}
    <p class="mu" style="font-size:12.5px">💡 ${h(L("Ye details quotation print, customer ke online quotation page aur invoices pe aati hain. Customer ka state aapke state se alag ho toh IGST, warna CGST+SGST apne aap lagta hai.", "These details appear on printed quotations, the customer's online quotation page and invoices. IGST applies automatically when the customer's state differs from yours, otherwise CGST+SGST."))}</p>`;
  wireOutlookCard(el, m.outlook || {});
  wireBrandCard(el, m.branding || {});
  if (!ro) { wireBannerCard(el); wireTrackCard(el); wireCrmFestCard(el); wireLayoutCard(el); }
  wireSealCard(el, ro).catch(() => {});
  $("#erpPub", el)?.addEventListener("change", (e) => busy(null, async () => {
    const on = e.target.checked;
    const { error } = await sb.from("settings").upsert({ key: "erp_access", value: { public: on }, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) { e.target.checked = !on; throw error; }
    toast(on ? L("✔ ERP data ab sab employees ko dikhega", "✔ ERP data is now visible to every employee") : L("ERP data ab sirf Admin / Manager ko", "ERP data is now for Admin / Manager only"));
  }));
  if (isAdmin()) { wireBackupCard(el); wirePcb(el).catch(() => {}); SF.wireHealthCard(el).catch(() => {}); }
  $("#coSave", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const v = { ...c }; $$("[data-co]", el).forEach((i) => { v[i.dataset.co] = i.value.trim(); });
    if (!v.name || !v.state) return toast(L("Company naam aur State zaroori hai", "Company name and State are required"), true);
    if (v.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/i.test(v.gstin)) return toast(L("GSTIN sahi format mein nahi hai", "GSTIN format looks wrong"), true);
    if (v.upi && !/^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/.test(v.upi)) return toast(L("UPI ID sahi nahi lag rahi (jaise genesis@okhdfcbank)", "The UPI ID doesn't look right (like genesis@okhdfcbank)"), true);
    const now = new Date().toISOString(), terms = Math.min(365, Math.max(0, +$("#coTerms", el).value || 0));
    const { error } = await sb.from("settings").upsert([{ key: "company", value: v, updated_by: S.me.id, updated_at: now },
      { key: "payment_terms_days", value: terms, updated_by: S.me.id, updated_at: now }]);
    if (error) throw error;
    S.settings.company = v; S.settings.payment_terms_days = terms;
    toast(L("Company details saved ✔", "Company details saved ✔")); VIEWS.company(el);
  }));
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// ---- the four automations (migration 054): settings, Gmail readiness, and the log of what they did
const AU = [
  ["pay", "💰", () => L("Payment reminders", "Payment reminders"), () => L("Invoice due hone se pehle aur late hone par customer ko mail; 7 din late pe salesperson ko call ka task.", "A mail to the customer before the due date and when it's late; a call task for the salesperson at 7 days late.")],
  ["renew", "🔁", () => L("Renewal quotation", "Renewal quotations"), () => L("AMC / licence khatam hone se pehle renewal quotation ban ke online link ke saath customer ko jaati hai.", "Before an AMC / licence ends, a renewal quotation is made and mailed with the online link.")],
  ["followup", "📞", () => L("Quotation follow-up", "Quotation follow-ups"), () => L("Quotation bhejne ke baad follow-up mail; aakhri pe call task. Customer reply / accept kare toh ruk jaata hai.", "Follow-up mails after a quotation goes out; a call task at the end. Stops when the customer replies or accepts.")],
  ["vpo", "📦", () => L("Vendor PO", "Vendor POs"), () => L("OBF approve hote hi har vendor ka PO ban ke vendor ko mail; maal late ho toh yaad.", "When an OBF is approved each vendor gets a PO by mail; a reminder if the goods are late.")],
  ["digest", "📊", () => L("Director ki subah ki list", "Director's morning list"), () => L("Baaki paise, overdue invoices, OBF approval, expire hone wali quotations, late PO.", "Dues, overdue invoices, OBFs waiting, quotations expiring, late POs.")],
];
const AU_ACT = { email: ["📧", L("Mail gaya", "Mailed")], notify: ["🔔", L("Yaad dilaya", "Reminded")], made: ["📝", L("Bana", "Made")], skip: ["⏭", L("Roka", "Skipped")] };
const auRow = (r) => `<tr style="cursor:default"><td class="sub" style="width:90px">${h(ago(r.created_at))}</td><td style="width:28px">${(AU.find((a) => a[0] === r.kind) || [])[1] || "⚡"}</td>
      <td>${h(r.detail || "")}</td><td style="width:120px"><span class="badge ${r.action === "email" ? "good" : r.action === "skip" ? "" : "info"}">${(AU_ACT[r.action] || [])[0] || ""} ${h((AU_ACT[r.action] || [])[1] || r.action)}</span></td><td class="sub" style="width:120px">${h(r.user_id ? userName(r.user_id) : "")}</td></tr>`;
async function autoCard(root) {
  const box = $("#auBody", root); if (!box) return;
  const [{ data: st }, { data: log }, { data: gm }] = await Promise.all([
    sb.from("settings").select("value").eq("key", "automation").limit(1),
    sb.from("automation_log").select("*").order("created_at", { ascending: false }).limit(100),
    sb.rpc("auto_gmail_status"),
  ]);
  const cfg = st?.[0]?.value || {}, ro = !isAdmin(), dis = ro ? " disabled" : "";
  const ready = (gm || []).filter((x) => x.can_send).length, total = (gm || []).length;
  const notReady = (gm || []).filter((x) => !x.can_send).map((x) => userName(x.user_id)).join(", ");
  const list = (a) => (Array.isArray(a) ? a : []).join(", ");
  const extra = (k) => {
    const c = cfg[k] || {};
    if (k === "pay") return `<label>${L("Due se pehle", "Days before due")} <input class="input" type="number" min="0" max="30" data-au="pay.before" value="${h(c.before ?? 3)}"${dis}></label><label>${L("Late hone par (din)", "Days late")} <input class="input" data-au="pay.after" value="${h(list(c.after) || "1, 7, 15, 30")}"${dis}></label>`;
    if (k === "renew") return `<label>${L("Kitne din pehle", "Days before the end")} <input class="input" type="number" min="7" max="120" data-au="renew.days" value="${h(c.days ?? 30)}"${dis}></label>`;
    if (k === "followup") return `<label>${L("Bhejne ke kitne din baad", "Days after sending")} <input class="input" data-au="followup.days" value="${h(list(c.days) || "2, 5")}"${dis}></label>`;
    return "";
  };
  box.innerHTML = `<p class="mu" style="margin:0 0 12px;font-size:12.5px">${L("Roz subah ~10 baje (Mon–Sat) CRM khud chalata hai. Mail salesperson ke <b>apne Gmail</b> se jaata hai (banner + open tracking ke saath); jiska Gmail CRM se connect nahi, usko notification + task milta hai. Har reminder ek hi baar jaata hai.", "The CRM runs this every morning ~10 am (Mon–Sat). Mails go from the salesperson's <b>own Gmail</b> (banner + open tracking); anyone without a connected Gmail gets a notification + task instead. Every reminder goes only once.")}
      <br>📧 ${L("Auto-mail ke liye Gmail ready", "Gmail ready for auto-mail")}: <b>${ready} / ${total}</b>${notReady ? ` <span title="${h(notReady)}">· ${L("baaki", "not yet")}: ${h(notReady.length > 80 ? notReady.slice(0, 80) + "…" : notReady)} (Inbox → Gmail setup)</span>` : ""}</p>
    <div class="au-list">${AU.map(([k, icn, name, desc]) => { const c = cfg[k] || {}; return `<div class="au-row">
      <label class="au-on"><input type="checkbox" data-au="${k}.on"${c.on === false ? "" : " checked"}${dis}> <b>${icn} ${h(name())}</b></label>
      <div class="au-desc mu">${h(desc())}</div>
      <div class="au-opt">${["pay", "renew", "followup", "vpo"].includes(k) ? `<select class="input" data-au="${k}.mode"${dis}><option value="auto"${c.mode !== "review" ? " selected" : ""}>${L("Mail apne aap", "Mail automatically")}</option><option value="review"${c.mode === "review" ? " selected" : ""}>${L("Sirf salesperson ko yaad", "Only remind the salesperson")}</option></select>` : ""}${extra(k)}</div></div>`; }).join("")}</div>
    ${ro ? "" : `<button class="btn primary sm" id="auSave" style="margin-top:10px">${L("Save", "Save")}</button>`}
    <h4 style="margin:18px 0 6px">${L("Automation ne kya kiya", "What the automations did")}</h4>
    ${(log || []).length ? `<div class="tbl-wrap"><table class="tbl au-log"><tbody>${log.slice(0, 5).map(auRow).join("")}</tbody></table></div>
      ${log.length > 5 ? `<details class="au-more"><summary><span class="au-more-l">${L(`Baaki ${log.length - 5} dikhao`, `Show ${log.length - 5} more`)}</span><span class="au-more-h">${L("Kam dikhao", "Show less")}</span><span class="au-chev" aria-hidden="true">▾</span></summary>
        <div class="tbl-wrap"><table class="tbl au-log"><tbody>${log.slice(5).map(auRow).join("")}</tbody></table></div></details>` : ""}`
      : `<p class="mu" style="font-size:12.5px">${L("Abhi tak kuch nahi — kal subah se yahan dikhega.", "Nothing yet — it shows up here from tomorrow morning.")}</p>`}`;
  $("#auSave", box)?.addEventListener("click", (e) => busy(e.target, async () => {
    const v = structuredClone(cfg);
    $$("[data-au]", box).forEach((i) => {
      const [k, f] = i.dataset.au.split("."); v[k] ||= {};
      if (f === "on") v[k].on = i.checked;
      else if (f === "after" || f === "days" && k === "followup") v[k][f] = [...new Set(i.value.split(/[^0-9]+/).map(Number).filter((n) => n > 0 && n <= 120))].sort((a, b) => a - b);
      else if (i.type === "number") v[k][f] = Math.max(0, +i.value || 0);
      else v[k][f] = i.value;
    });
    if (!(v.pay?.after || []).length) v.pay.after = [1, 7, 15, 30];
    if (!(v.followup?.days || []).length) v.followup.days = [2, 5];
    const { error } = await sb.from("settings").upsert({ key: "automation", value: v, updated_by: S.me.id, updated_at: new Date().toISOString() });
    if (error) throw error;
    toast(L("✔ Automation settings save", "✔ Automation settings saved")); autoCard(root);
  }));
  const run = $("#auRun", root);
  if (run && !run.dataset.wired) {
    run.dataset.wired = "1";
    run.addEventListener("click", (e) => busy(e.target, async () => {
      if (!(await confirmBox(L("Abhi chalana hai? Jo reminders / mails due hain wo customers aur vendors ko abhi chale jayenge.", "Run it now? The reminders / mails that are due go to customers and vendors right now."), L("Haan, chalao", "Yes, run"), { icon: "⚡" }))) return;
      const { data: r, error } = await sb.rpc("auto_run_now"); if (error) throw error;
      toast(`⚡ ${L("Ho gaya", "Done")}: 💰 ${r.pay} · 🔁 ${r.renew} · 📞 ${r.followup} · 📦 ${r.po_late} · 📊 ${r.digest}`); autoCard(root);
    }));
  }
}
// one auto-lead run (Automation → Run history); the numbers never get cut off on a narrow card
const runRow = (r) => `<details class="run-row"><summary class="row"><span class="badge ${r.status === "ok" ? "good" : r.status === "running" ? "info" : "bad"}">${h(r.status)}</span><span class="run-d">${h(dt(r.started_at))}</span><span class="mono run-n">+${r.leads_added}L +${r.rfqs_added}R</span></summary><div class="mu" style="font-size:12px;margin-top:6px">${h(r.trigger)} · ${r.assigned} assigned</div><pre class="log">${h((r.log || []).join("\n"))}</pre></details>`;
// "Lead quality check" card (its own request: the page does not wait for it)
async function lqCard(el) {
  const { data: lq, error } = await sb.rpc("lead_quality"), box = $("#lqCard .card-b", el); if (!box) return;
  if (error || !lq) { box.innerHTML = `<p class="mu" style="margin:0">${L("Abhi load nahi hua", "Couldn't load")}</p>`; return; }
  box.innerHTML = `
        <p class="mu" style="margin-top:0">${L("Auto-lead CRM mein tabhi aata hai jab: <b>phone + email + website + address</b> chaaron ho, <b>website khule</b>, <b>company ka naam website pe ho</b>, aur <b>email company ke domain ka ho ya website pe likha ho</b>. Kuch kam ho to system website (aur Contact page) se dhoondhta hai; phir bhi na mile to reject.", "An automatic lead enters the CRM only when it has <b>phone + email + website + address</b>, the <b>website opens</b>, the <b>company name is on the website</b> and the <b>email is on the company domain or written on the website</b>. Missing details are looked up on the website (and its Contact page); otherwise it is rejected.")}</p>
        <div class="lq"><div><b>${num(lq.added_7d)}</b><span>${L("poore leads add (7 din)", "complete leads added (7 days)")}</span></div><div><b>${num(lq.from_site_7d)}</b><span>${L("website se details mili", "completed from website")}</span></div>
          <div><b>${num(lq.rejected_7d)}</b><span>${L("adhure reject", "incomplete, rejected")}</span></div><div><b>${num(lq.waiting)}</b><span>${L("check ho rahe hain", "being checked")}</span></div></div>
        ${lq.recent_rejected?.length ? `<details style="margin-top:10px"><summary class="mu" style="cursor:pointer">${L("Haal ke reject (kyun)", "Recent rejections (why)")}</summary>
          <div style="margin-top:6px">${lq.recent_rejected.map((x) => `<div class="mu" style="font-size:12.5px;padding:4px 0;border-bottom:1px solid var(--line)"><b style="color:var(--tx)">${h(x.company)}</b>${x.city ? " · " + h(x.city) : ""} — ${h(x.reason || "")}</div>`).join("")}</div></details>` : ""}`;
}
// A card further down asks for its data only when it comes near the screen: opening the page used to send ~17 requests at once and
// the small database answered all of them late (Watchtower #15). A card already seen loads straight away when the page is redrawn.
function onSight(el, sel, load) {
  const c = $(sel, el); if (!c) return;
  const seen = (el.__seen ||= new Set()), go = () => { seen.add(sel); load(); };
  if (seen.has(sel) || !("IntersectionObserver" in window)) return go();
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { rootMargin: "300px 0px" });
  io.observe(c);
}
VIEWS.automation = async (el) => {
  // Autodesk / Overture / Tally cards: their code loads only with this page (not at every app start)
  const [AD, { ovtCardHtml, wireOvt }, { tallyCardHtml, wireTally }, [{ data: sets, error: setE }, { data: runs }]] = await Promise.all([
    import("./autodesk.js"), import("./ovt.js"), import("./tally.js"), Promise.all([
    sb.from("settings").select("key, value").in("key", ["ingest", "privacy"]),
    sb.from("ingest_runs").select("*").order("started_at", { ascending: false }).limit(20),
  ])]);
  if (setE) throw setE;      // never show (and maybe save) empty settings
  const val = (k) => (sets || []).find((x) => x.key === k)?.value || {}, c = val("ingest"), ro = !isAdmin(), ownOnly = !!val("privacy").own_only;
  const nextRun = (() => { for (let i = 0; i < 8; i++) { const d = new Date(); d.setDate(d.getDate() + i); d.setHours(9, 0, 0, 0); if (d > new Date() && (c.days || []).includes(d.getDay())) return d; } return null; })();
  el.innerHTML = `
  <div class="kpis">
    <div class="card kpi"><div class="l">Automation</div><div class="v" style="font-size:20px">${c.enabled ? '<span class="badge good">ON</span>' : '<span class="badge bad">OFF</span>'}</div><div class="s">Run days: ${(c.days || []).map((d) => DAYS[d]).join(", ") || "—"} · 9:00 AM</div></div>
    <div class="card kpi"><div class="l">Next auto-run</div><div class="v" style="font-size:20px">${nextRun && c.enabled ? h(nextRun.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })) : "—"}</div></div>
    <div class="card kpi"><div class="l">Last run</div><div class="v" style="font-size:20px">${runs?.[0] ? h(ago(runs[0].started_at)) : "—"}</div><div class="s">${runs?.[0] ? `+${runs[0].leads_added} leads · +${runs[0].rfqs_added} RFQs` : ""}</div></div>
  </div>
  <div class="card sec priv-card ${ownOnly ? "on" : ""}" id="privCard"><div class="card-h"><h3>🔒 ${L("Privacy — kaun kya dekhe", "Privacy — who sees what")}</h3><span class="sp"></span>
    <span class="badge ${ownOnly ? "good" : ""}" id="privBadge">${ownOnly ? L("Sirf apna data · ON", "Own data only · ON") : L("Sab ko sab · OFF", "Everyone sees all · OFF")}</span></div>
    <div class="card-b">
      <label class="switch-row"><input type="checkbox" id="ownOnly" ${ownOnly ? "checked" : ""} ${ro ? "disabled" : ""}><span class="sw" aria-hidden="true"></span>
        <span><b>${L("Har employee sirf apna data dekhe", "Each employee sees only their own data")}</b><br><span class="mu" style="font-size:12.5px">${L("Admin aur bina team wale Manager ko hamesha sab dikhega · team Manager ko apni team ka", "Admins and team-less Managers always see everything · a team's Manager sees their team")}${ro ? " · " + L("sirf Admin badal sakta hai", "only the Admin can change this") : ""}</span></span></label>
      <div class="priv-grid">
        <div><b>✅ ${L("ON: employee ko dikhega", "ON: an employee sees")}</b><ul>
          <li>${L("Apne leads + free pool (jo kisi ke naam nahi) — naya lead lock kar sake", "Own leads + the free pool (no owner) — to pick new leads")}</li>
          <li>${L("Apne RFQs + bina owner wale RFQs", "Own RFQs + unclaimed RFQs")}</li>
          <li>${L("Apni quotations, OBF, orders, renewals, emails, tasks, visits", "Own quotations, OBFs, orders, renewals, emails, tasks, visits")}</li>
          <li>${L("Purana ERP data: apne naam se bani quotations + apne customers ki history (naam CRM profile jaisa hi hona chahiye)", "Old ERP data: quotations made under their own name + their customers' history (the name must match the CRM profile)")}</li>
          <li>${L("Tickets: jo use diye gaye / usne banaye / apne customers ke / bina engineer wale", "Tickets: assigned to / made by them, their customers', unassigned")}</li></ul></div>
        <div><b>🚫 ${L("ON: nahi dikhega", "ON: hidden")}</b><ul>
          <li>${L("Dusre employee ke leads, unki call history, unke RFQs", "Other employees' leads, their call history, their RFQs")}</li>
          <li>${L("Dusron ki quotations, OBF, renewals, ERP history", "Others' quotations, OBFs, renewals, ERP history")}</li>
          <li>${L("Search, Reports, Dashboard ki ginti mein bhi dusron ka data nahi aata", "Search, Reports and Dashboard counts leave others' data out too")}</li></ul></div>
        <div style="grid-column:1/-1" id="privOff"><b>👁 ${L("OFF: sab ko sab dikhega", "OFF: everyone sees all")}</b><ul>
          <li>${L("Har employee (team wale bhi) sab ke leads, call history, RFQs, quotations, renewals, orders, invoices, payments, proformas aur tickets <b>dekh</b> sakega — dusre ka record badal, bhej ya delete nahi sakega", "Every employee (team members too) can <b>see</b> everyone's leads, call history, RFQs, quotations, renewals, orders, invoices, payments, proformas and tickets — but not change, send or delete a colleague's")}</li>
          <li>${L("Phir bhi private: OBF, vendor PO, kharid rate / margin, emails, chat, tasks, visits, attendance, HR. HR role ko sales data nahi dikhta", "Still private: OBFs, vendor POs, buying rates / margin, emails, chat, tasks, visits, attendance, HR. The HR role sees no sales data")}</li></ul></div>
      </div>
      <p class="mu" style="font-size:12px;margin:8px 0 0">${L("Ye rule database mein laga hai — app ke bahar se bhi koi isse zyada nahi dekh sakta.", "This rule lives in the database — nobody can see more than this even from outside the app.")}</p>
    </div></div>
  <div class="card sec" id="autoCard"><div class="card-h"><h3>⚡ ${L("Auto follow-up & reminders", "Auto follow-ups & reminders")}</h3><span class="sp"></span>${isAdmin() ? `<button class="btn sm" id="auRun">▶ ${L("Abhi chalao", "Run now")}</button>` : ""}</div><div class="card-b" id="auBody"><div class="mu">…</div></div></div>
  <div class="card sec" id="rfqSrc"><div class="card-h"><h3>📨 ${L("RFQ apne aap — 5 raaste", "RFQs automatically — 5 ways")}</h3></div><div class="card-b"><div class="grid2">
    <div><b>1. IndiaMART</b> <span id="imState" class="mu">…</span>
      ${isAdmin() ? `<div class="row" style="gap:8px;margin-top:8px;flex-wrap:nowrap"><input class="input" id="imKey" type="password" autocomplete="off" placeholder="${L("IndiaMART CRM key yahan paste karo", "Paste the IndiaMART CRM key")}" style="flex:1;min-width:0"><button class="btn sm primary" id="imSave">Save</button></div>` : ""}
      <div class="row" style="gap:8px;margin-top:8px"><button class="btn sm" id="imTest">⚡ ${L("Abhi check karo", "Check now")}</button>${isAdmin() ? `<button class="btn sm ghost" id="imDel">${L("Key hatao", "Remove key")}</button>` : ""}</div>
      <p class="mu" style="font-size:12px;margin:8px 0 0">${L("Key kahan milegi: IndiaMART seller account → Lead Manager → Settings → <b>CRM Integration / Pull API</b> → Generate key (paid seller plan mein). Key daalte hi har 15 minute nayi enquiries RFQ + lead ban jaati hain.", "Where to get it: IndiaMART seller account → Lead Manager → Settings → <b>CRM Integration / Pull API</b> → Generate key (paid seller plans). Once saved, new enquiries become RFQs + leads every 15 minutes.")}</p></div>
    <div><b>2. Email</b> <span id="emState" class="mu">…</span>
      <p class="mu" style="font-size:12px;margin:6px 0 0">${L("IndiaMART / TradeIndia / JustDial ke alert mails aur customers ke “requirement / quotation” mails → apne aap RFQ. Jis mail mein phone number na ho uska RFQ nahi banta — us bande ko notification jaata hai. Har banda apna Gmail code ek baar update kare (Inbox → Gmail setup); Outlook wale bas connect karein.", "IndiaMART / TradeIndia / JustDial alert mails and customers' “requirement / quotation” mails → RFQs by themselves. A mail without a phone number doesn't make an RFQ — that person gets a notification instead. Everyone updates their Gmail code once (Inbox → Gmail setup); Outlook users just connect.")}</p>
      <button class="btn sm" id="emUpd" style="margin-top:8px">⚙️ ${L("Mera Gmail code update karo", "Update my Gmail code")}</button></div>
    <div style="grid-column:1/-1;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><b>5. TradeIndia · ExportersIndia · JustDial</b> <span class="mu" style="font-size:12.5px">${L("— portal ki enquiry → RFQ + lead", "— portal enquiries → RFQ + lead")}</span><div id="ptBox" class="pt-grid"><div class="mu">…</div></div></div>
    <div style="grid-column:1/-1;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"><b>3 + 4. ${L("Website form + WhatsApp link", "Website form + WhatsApp link")}</b> <span class="mu" style="font-size:12.5px">${L("— customer form bharta hai → RFQ", "— the customer fills the form → RFQ")}</span>${enquiryShareHtml()}</div>
  </div></div></div>
  ${AD.autodeskCardHtml()}
  ${ovtCardHtml()}
  ${tallyCardHtml()}
  <div class="cols">
    <div class="card"><div class="card-h"><h3>Settings</h3><span class="sp"></span>${ro ? '<span class="badge">Read-only (Admin edit karega)</span>' : ""}</div><div class="card-b"><fieldset id="af" ${ro ? "disabled" : ""} style="border:0;padding:0;margin:0">
      <label class="check"><input type="checkbox" id="aEn" ${c.enabled ? "checked" : ""}> <b>Auto leads & RFQs ON</b></label>
      <label class="f">Run days (alternate days default: Mon / Wed / Fri)</label>
      <div class="chips">${DAYS.map((d, i) => `<label class="chip ${(c.days || []).includes(i) ? "on" : ""}"><input type="checkbox" class="sr" data-day="${i}" ${(c.days || []).includes(i) ? "checked" : ""}>${d}</label>`).join("")}</div>
      <div class="grid2"><div><label class="f">Max naye leads per run</label><input class="input" id="aMax" type="number" min="5" max="300" value="${c.max_new_leads_per_run || 60}"></div>
        <div><label class="f">Sources</label><label class="check"><input type="checkbox" id="aO" ${c.sources?.osm !== false ? "checked" : ""}> OpenStreetMap <span class="badge good">free</span></label> &nbsp; <label class="check"><input type="checkbox" id="aG" ${c.sources?.google_places !== false ? "checked" : ""}> Google Places <span class="mu">(key)</span></label> &nbsp; <label class="check"><input type="checkbox" id="aI" ${c.sources?.indiamart !== false ? "checked" : ""}> IndiaMART</label></div></div>
      <label class="check" style="margin-top:12px"><input type="checkbox" id="aAs" ${c.auto_assign !== false ? "checked" : ""}> Naye leads team mein apne aap baanto (least-loaded first, category match)</label>
      <label class="f">Cities (comma separated)</label><input class="input" id="aCity" value="${h((c.cities || []).join(", "))}">
      <label class="f">Search queries — ek line = <span class="mono">query with {city} | Category | Industry | product1; product2</span></label>
      <textarea class="input mono" id="aQ" style="min-height:200px">${h((c.queries || []).map((q) => [q.q, q.category, q.industry, (q.products || []).join("; ")].join(" | ")).join("\n"))}</textarea>
      ${ro ? "" : `<div class="row" style="margin-top:14px"><button class="btn primary" id="aSave">Save settings</button></div>`}
    </fieldset></div></div>
    <div class="stack">
      <div class="card" id="lqCard"><div class="card-h"><h3>✔ ${L("Lead quality check", "Lead quality check")}</h3></div><div class="card-b"><p class="mu" style="margin:0">Loading…</p></div></div>
      <div class="card"><div class="card-h"><h3>Abhi chalao</h3></div><div class="card-b"><p class="mu" style="margin-top:0">Schedule ka wait kiye bina abhi naye leads/RFQs lao.</p><button class="btn primary" data-act="runIngest">${ic("play")} Run now</button> <button class="btn tm-dist" data-act="distribute">${ic("zap")} ${L("Pool distribute", "Distribute pool")}</button></div></div>
      <div class="card"><div class="card-h"><h3>Run history</h3><span class="sp"></span><button class="btn sm ghost" data-act="go" data-go="automation">${ic("refresh")}</button></div><div class="card-b" style="padding:4px 16px">
        ${(runs || []).length ? (runs || []).slice(0, 5).map(runRow).join("") + ((runs || []).length > 5 ? `<details class="au-more"><summary><span class="au-more-l">${L(`Baaki ${runs.length - 5} dikhao`, `Show ${runs.length - 5} more`)}</span><span class="au-more-h">${L("Kam dikhao", "Show less")}</span><span class="au-chev" aria-hidden="true">▾</span></summary><div>${runs.slice(5).map(runRow).join("")}</div></details>` : "") : '<div class="empty">Abhi tak koi run nahi</div>'}
      </div></div>
    </div>
  </div>`;
  $$(".chip input", el).forEach((x) => x.onchange = () => x.parentElement.classList.toggle("on", x.checked));
  // ---- automations card
  onSight(el, "#autoCard", () => autoCard(el));
  onSight(el, "#lqCard", () => lqCard(el));
  onSight(el, "#adskCard", () => AD.wireAutodesk(el, { openLead }).catch(() => { const b = $("#adskCard .card-b", el); if (b) b.innerHTML = `<p class="mu">${L("Autodesk data abhi load nahi hua", "Couldn't load the Autodesk data")}</p>`; }));
  onSight(el, "#ovtCard", () => wireOvt(el).catch(() => { const b = $("#ovtCard .card-b", el); if (b) b.innerHTML = `<p class="mu">${L("Overture data abhi load nahi hua", "Couldn't load the Overture data")}</p>`; }));
  onSight(el, "#tallyCard", () => wireTally(el, { openLead }).catch(() => { const b = $("#tallyCard .card-b", el); if (b) b.innerHTML = `<p class="mu">${L("Tally ka data abhi load nahi hua", "Couldn't load the Tally data")}</p>`; }));
  // ---- RFQ sources card
  wireEnquiryShare(el);
  const imShow = async () => {
    const { data: k } = await sb.rpc("integration_keys");
    const st = $("#imState", el); if (!st) return;
    st.innerHTML = k?.indiamart ? `<span class="badge good">✔ ${L("key saved", "key saved")} (…${h(k.indiamart_tail || "")})</span>` : `<span class="badge">${L("key nahi daali", "no key yet")}</span>`;
  };
  $("#imSave", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const v = $("#imKey", el).value.trim(); if (!v) return toast(L("Pehle key paste karo", "Paste the key first"), true);
    const { error } = await sb.rpc("set_integration_key", { p_name: "indiamart_crm_key", p_value: v }); if (error) throw error;
    $("#imKey", el).value = ""; toast(L("✔ IndiaMART key save — ab ⚡ Abhi check karo dabao", "✔ IndiaMART key saved — now press ⚡ Check now")); imShow();
  }));
  $("#imDel", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    if (!(await confirmBox(L("IndiaMART key hata dein? Phir IndiaMART se RFQ aana band ho jayega.", "Remove the IndiaMART key? IndiaMART RFQs will stop.")))) return;
    const { error } = await sb.rpc("set_integration_key", { p_name: "indiamart_crm_key", p_value: "" }); if (error) throw error;
    toast(L("Key hata di", "Key removed")); imShow();
  }));
  $("#imTest", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const { data, error } = await sb.functions.invoke("auto-ingest", { body: { only: "indiamart" } }); if (error) throw error;
    toast((data?.log || []).join(" · ") || L("Ho gaya", "Done"), data?.status === "error");
    if (data?.rfqsAdded) softRefresh();
  }));
  $("#emUpd", el)?.addEventListener("click", () => gmailSetup(() => VIEWS.automation(el)));
  $("#ownOnly", el)?.addEventListener("change", async (e) => {
    const on = e.target.checked, box = e.target;
    if (!(await confirmBox(on ? L("Har employee ko sirf apna data dikhega — sabke liye turant lagu. Karna hai?", "Each employee will see only their own data — for everyone, right away. Go ahead?")
                              : L("Sab employees ko sab ka data dikhne lagega (sirf dekhne ke liye). OBF, kharid rate aur mails private rahenge. Karna hai?", "Every employee will see everyone's data (view only). OBFs, buying rates and mails stay private. Go ahead?"), L("Haan", "Yes"), { icon: "🔒" }))) { box.checked = !on; return; }
    box.disabled = true;
    try {
      const { error } = await sb.from("settings").upsert({ key: "privacy", value: { own_only: on }, updated_by: S.me.id, updated_at: new Date().toISOString() });
      if (error) throw error;
      $("#privCard", el)?.classList.toggle("on", on);
      const b = $("#privBadge", el); if (b) { b.className = "badge " + (on ? "good" : ""); b.textContent = on ? L("Sirf apna data · ON", "Own data only · ON") : L("Sab ko sab · OFF", "Everyone sees all · OFF"); }
      toast(on ? L("🔒 Ab har employee sirf apna data dekhega", "🔒 Each employee now sees only their own data") : L("Ab sab employees sab data dekh sakte hain", "Everyone can see all data again"));
    } catch (err) { box.checked = !on; fail(err); } finally { box.disabled = false; }
  });
  onSight(el, "#rfqSrc", () => { imShow(); portalCard(el);
  Promise.all([sb.rpc("mail_status"), sb.from("mail_enquiry_log").select("result").gte("at", new Date(Date.now() - 7 * 864e5).toISOString()).limit(2000)]).then(([{ data: ms }, { data: lg }]) => {
    const st = $("#emState", el); if (!st) return;
    const g = !ms?.connected ? `<span class="badge">Gmail: ${L("connect nahi", "not connected")}</span>`
      : (ms.script_v || 1) >= 3 ? `<span class="badge good">Gmail ✔</span>` : `<span class="badge warn">Gmail: ${L("purana code", "old code")}</span>`;
    const o = outlookReady() ? ` <span class="badge ${localStorage.getItem("crm_ol_" + S.me.id) ? "good" : ""}">Outlook${localStorage.getItem("crm_ol_" + S.me.id) ? " ✔" : ""}</span>` : "";
    const c = (k) => (lg || []).filter((x) => x.result === k).length;
    st.innerHTML = g + o + ((lg || []).length ? ` <span class="mu" style="font-size:12px">· ${L("7 din", "7 days")}: ${c("rfq")} RFQ, ${c("incomplete")} ${L("adhuri", "incomplete")}</span>` : "");
  }, () => {}); });

  $("#aSave", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const queries = $("#aQ", el).value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [q, category, industry, products] = l.split("|").map((x) => (x || "").trim());
      return { q: q.slice(0, 120), category: CATEGORIES.includes(category) ? category : "IT Hardware", industry: (industry || "Company").slice(0, 60), products: (products || "").split(";").map((x) => x.trim()).filter(Boolean).slice(0, 8) };
    }).filter((q) => q.q).slice(0, 60);
    const v = {
      ...c, enabled: $("#aEn", el).checked, days: $$("[data-day]", el).filter((x) => x.checked).map((x) => +x.dataset.day),
      max_new_leads_per_run: Math.min(300, Math.max(5, +$("#aMax", el).value || 60)), auto_assign: $("#aAs", el).checked,
      sources: { ...(c.sources || {}), osm: $("#aO", el).checked, google_places: $("#aG", el).checked, indiamart: $("#aI", el).checked },
      cities: $("#aCity", el).value.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 30), queries,
    };
    if (!v.days.length && v.enabled) return toast("Kam se kam ek din choose karo", true);
    const { error } = await sb.from("settings").update({ value: v, updated_by: S.me.id, updated_at: new Date().toISOString() }).eq("key", "ingest");
    if (error) throw error; toast("Automation settings saved ✔"); VIEWS.automation(el);
  }));
};
ACT.runIngest = (b) => busy(b, async () => {
  if (!(await confirmBox(L("Abhi naye leads / RFQs laane hain? 1–2 minute lagenge aur naye leads team mein baant diye jayenge.", "Bring new leads / RFQs now? It takes 1–2 minutes and new leads get shared across the team."), L("Haan, chalao", "Yes, run"), { icon: "⚡" }))) return;
  toast(L("Chal raha hai… 1-2 minute lag sakte hain", "Running… this can take 1–2 minutes"));
  const r = await callFn("auto-ingest", {});
  if (r.skipped) toast("Skip: " + r.skipped, true);
  else toast(`✔ +${r.leadsAdded} leads, +${r.rfqsAdded} RFQs, ${r.assigned} assigned`);
  if (S.route === "automation") VIEWS.automation($("#page"));
  refreshBadges();
});

// ---------------------------------------------------------------------
//  AUDIT LOG (admin)
// ---------------------------------------------------------------------
VIEWS.audit = async (el) => {
  const page = +(el.dataset.p || 0);
  const tbl = el.dataset.t || "";
  // the list needs only a one-line summary (audit_short, migration 200); the full change JSON loads when a row is opened
  let q = sb.from("audit_log").select("id,at,actor,action,table_name,row_id,audit_short", { count: "estimated" }).order("at", { ascending: false }).range(page * 100, page * 100 + 99);
  if (tbl) q = q.eq("table_name", tbl);
  const { data, count, error } = await q; if (error) throw error;
  el.innerHTML = `<div class="toolbar"><div class="chips boxes">${["", "leads", "rfqs", "profiles", "quotations", "settings"].map((t) => `<button class="chip ${tbl === t ? "on" : ""}" data-at="${t}">${t || "All"}</button>`).join("")}</div><span class="sp" style="flex:1"></span><span class="mu">${num(count)} entries · 180 din tak rakhe jaate hain</span></div>
  <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kab</th><th>Kisne</th><th>Action</th><th>Table</th><th>ID</th><th>Changes</th></tr></thead><tbody>
  ${data.map((a) => `<tr data-aid="${a.id}" title="${h(L("Poora badlav dekhne ke liye click karo", "Click to see the full change"))}"><td class="sub" style="white-space:nowrap">${h(dt(a.at))}</td><td>${a.actor ? h(userName(a.actor)) : '<span class="mu">System</span>'}</td><td><span class="badge ${a.action === "delete" ? "bad" : a.action === "insert" ? "good" : ""}">${h(a.action)}</span></td><td>${h(a.table_name)}</td><td class="mono">${h(a.row_id || "")}</td><td class="mono" style="max-width:420px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(a.audit_short || "")}</td></tr>`).join("")}
  </tbody></table></div><div class="pager"><button class="btn sm" id="ap" ${page ? "" : "disabled"}>‹ Prev</button><span>Page ${page + 1}</span><button class="btn sm" id="an" ${(page + 1) * 100 < count ? "" : "disabled"}>Next ›</button></div></div>`;
  $$("[data-at]", el).forEach((b) => b.onclick = () => { el.dataset.t = b.dataset.at; el.dataset.p = 0; VIEWS.audit(el); });
  $$("tr[data-aid]", el).forEach((tr) => tr.addEventListener("click", async () => {
    const a = data.find((x) => String(x.id) === tr.dataset.aid); if (!a) return;
    const { data: row, error: e2 } = await sb.from("audit_log").select("changes").eq("id", a.id).maybeSingle();
    if (e2) return toast(friendly(e2), true);
    modal({ title: `${a.action} · ${a.table_name}${a.row_id ? " #" + a.row_id : ""}`, wide: true,
      body: `<p class="mu" style="margin:0 0 8px">${h(dt(a.at))} · ${a.actor ? h(userName(a.actor)) : "System"}</p><pre class="mono" style="white-space:pre-wrap;max-height:60vh;overflow:auto;margin:0">${h(JSON.stringify(row?.changes ?? null, null, 2))}</pre>` });
  }));
  $("#ap", el).onclick = () => { el.dataset.p = page - 1; VIEWS.audit(el); };
  $("#an", el).onclick = () => { el.dataset.p = page + 1; VIEWS.audit(el); };
};

// ---------------------------------------------------------------------
//  RFQ way 5 — TradeIndia / ExportersIndia (key → pull every 15 min) + JustDial (webhook link)
// ---------------------------------------------------------------------
const PT = {
  tradeindia: { name: "TradeIndia", ab: "TI", cls: "pt-ti",
    fields: [["userid", "User ID", "Paste here"], ["profile_id", "Profile ID", "Paste here"]],
    steps: () => [L("TradeIndia seller login → <b>My Dashboard</b>", "TradeIndia seller login → <b>My Dashboard</b>"),
      L("Inquiries &amp; Contacts → <b>My Inquiry API</b>", "Inquiries &amp; Contacts → <b>My Inquiry API</b>"),
      L("User ID, Profile ID aur Key yahan daalo → Save", "Copy the User ID, Profile ID and Key here → Save")] },
  exportersindia: { name: "ExportersIndia", ab: "EI", cls: "pt-ei",
    fields: [["email", L("Account ka email", "Account email"), "name@company.com"]],
    steps: () => [L("ExportersIndia seller panel → <b>Lead API / CRM integration</b>", "ExportersIndia seller panel → <b>Lead API / CRM integration</b>"),
      L("Email aur API key yahan daalo → Save", "Enter the email and API key here → Save"),
      L("Key na mile to account manager se “Lead API key” maango", "No key? Ask your account manager for the “Lead API key”")] },
};
const hookUrl = (src, tok) => `${CONFIG.SUPABASE_URL}/functions/v1/portal-leads?src=${src}&t=${tok}`;

async function portalCard(el) {
  const box = $("#ptBox", el); if (!box) return;
  const { data: st, error } = await sb.rpc("portal_status");
  if (error) { box.innerHTML = `<p class="mu">${L("Portal ka status load nahi hua", "Couldn't load the portal status")}</p>`; return; }
  const adm = isAdmin(), s = st || {};
  const badge = (p) => s[p]?.saved ? `<span class="badge good">✔ ${L("key saved", "key saved")} …${h(s[p].tail || "")}</span>` : `<span class="badge">${L("key nahi daali", "no key yet")}</span>`;
  const cnt = (p) => { const x = s[p] || {}; return `<span class="mu pt-cnt">${L(`7 din: ${num(x.rfqs_7d || 0)} RFQ`, `7 days: ${num(x.rfqs_7d || 0)} RFQ${x.rfqs_7d === 1 ? "" : "s"}`)}${x.last_at ? " · " + L("aakhri", "last") + " " + h(ago(x.last_at)) : ""}</span>`; };
  const steps = (arr) => `<ol class="pt-steps">${arr.map((t) => `<li>${t}</li>`).join("")}</ol>`;
  const pull = (p) => {
    const c = PT[p], x = s[p] || {};
    return `<div class="pt-tile" data-pt="${p}"><div class="pt-h"><span class="pt-logo ${c.cls}">${c.ab}</span><div class="pt-t"><b>${c.name}</b><span class="pt-sub">${badge(p)}${cnt(p)}</span></div></div>
      ${steps(c.steps())}
      ${adm ? `<div class="pt-f">${c.fields.map(([k, lab, ph]) => `<label class="pt-l">${h(lab)}<input class="input" data-k="${k}" autocomplete="off" placeholder="${h(ph || "")}" value="${h(x[k] || "")}"></label>`).join("")}
        <label class="pt-l"><span class="pt-lr">API key${x.saved ? `<button type="button" class="pt-x" data-pact="del">${L("Key hatao", "Remove key")}</button>` : ""}</span><input class="input" data-k="key" type="password" autocomplete="new-password" placeholder="${x.saved ? L("•••• saved · nayi paste karke badlo", "•••• saved · paste new to change") : L("Yahan paste karo", "Paste it here")}"></label>
        <details class="pt-adv"${x.url ? " open" : ""}><summary class="mu">${L("Portal ne pura API link diya hai?", "Did the portal give a full API link?")}</summary>
          <input class="input mono" data-k="url" autocomplete="off" placeholder="https://…" value="${h(x.url || "")}" aria-label="API link"></details></div>`
        : `<p class="mu pt-help">${L("Key sirf Admin daal sakta hai.", "Only an Admin can enter the key.")}</p>`}
      <div class="pt-foot">${adm ? `<button class="btn sm primary" data-pact="save">${L("Save", "Save")}</button>` : ""}<button class="btn sm" data-pact="test"${x.saved ? "" : ` disabled title="${L("Pehle key save karo", "Save the key first")}"`}>⚡ ${L("Abhi check karo", "Check now")}</button></div></div>`;
  };
  const link = adm && s.hook_token;
  const jd = `<div class="pt-tile" data-pt="justdial"><div class="pt-h"><span class="pt-logo pt-jd">JD</span><div class="pt-t"><b>JustDial</b><span class="pt-sub">${link ? `<span class="badge good">✔ ${L("link taiyaar", "link ready")}</span>` : ""}${cnt("justdial")}</span></div></div>
    ${steps([L("Neeche ka link <b>Copy</b> karo", "<b>Copy</b> the link below"),
      L("Apne <b>JustDial account manager</b> ko bhejo", "Send it to your <b>JustDial account manager</b>"),
      L("Bolo: “Lead API / CRM integration mein ye URL laga do”", "Ask them to set it as the “Lead API / CRM integration” URL")])}
    <p class="mu pt-help">${L("Key ki zarurat nahi — har naya JustDial lead turant RFQ ban jaayega.", "No key needed — every new JustDial lead becomes an RFQ right away.")}</p>
    ${link ? `<code class="pt-url" title="${L("Click karke copy karo", "Click to copy")}" data-pcopy="justdial">${h(hookUrl("justdial", s.hook_token))}</code>
      <div class="pt-foot"><button class="btn sm primary" data-pcopy="justdial">📋 ${L("Link copy karo", "Copy link")}</button></div>`
      : `<p class="mu pt-help">${L("Link sirf Admin ko dikhta hai.", "Only an Admin sees the link.")}</p>`}</div>`;
  box.innerHTML = pull("tradeindia") + pull("exportersindia") + jd + (link ? `<details class="pt-push"><summary class="mu">⚙ ${L("Advanced: TradeIndia / ExportersIndia ke push links", "Advanced: push links for TradeIndia / ExportersIndia")}</summary>
      <p class="mu pt-help">${L("Agar portal key ki jagah webhook / push URL maange to ye link do. Teeno link ek hi secret se chalte hain — “Naya link” dabate hi purane sab band.", "If a portal asks for a webhook / push URL instead of a key, give it this link. All three links share one secret — “New link” stops all the old ones at once.")}</p>
      ${["tradeindia", "exportersindia"].map((p) => `<div class="pt-prow"><span class="pt-ln">${PT[p].name}</span><code class="pt-url" data-pcopy="${p}">${h(hookUrl(p, s.hook_token))}</code><button class="btn sm" data-pcopy="${p}">📋 Copy</button></div>`).join("")}
      <button class="btn sm ghost" data-pact="rotate">🔄 ${L("Naya link banao", "Make a new link")}</button></details>` : "");

  box.querySelectorAll("[data-pcopy]").forEach((b) => b.onclick = async () => {
    try { await navigator.clipboard.writeText(hookUrl(b.dataset.pcopy, s.hook_token)); toast(L("Copied ✔", "Copied ✔")); }
    catch { toast(L("Copy nahi hua — link select karke copy karo", "Couldn't copy — select the link and copy it"), true); }
  });
  box.querySelectorAll("[data-pact]").forEach((b) => b.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const act = b.dataset.pact, tile = b.closest("[data-pt]"), p = tile?.dataset.pt, nm = PT[p]?.name;
    if (act === "rotate") {
      if (!(await confirmBox(L("Naya link banayein? Purane link (JustDial wala bhi) turant band — naya link phir se JustDial ko bhejna padega.", "Make a new link? The old links (JustDial's too) stop at once — you'll have to send the new link to JustDial again.")))) return;
      const { error } = await sb.rpc("portal_hook_rotate"); if (error) throw error;
      toast(L("✔ Naya link ban gaya", "✔ New link made")); return portalCard(el);
    }
    if (act === "save") {
      const v = {}; tile.querySelectorAll("[data-k]").forEach((i) => v[i.dataset.k] = i.value.trim());
      if (!v.key && !s[p]?.saved) return toast(L("Pehle key paste karo", "Paste the key first"), true);
      if (!v.key) return toast(L("Key dobara paste karo (purani key dikhai nahi jaati)", "Paste the key again (the saved key is never shown)"), true);
      const { error } = await sb.rpc("portal_set", { p_portal: p, p_cfg: v }); if (error) throw error;
      toast(L(`✔ ${nm} save — ab ⚡ Abhi check karo dabao`, `✔ ${nm} saved — now press ⚡ Check now`)); return portalCard(el);
    }
    if (act === "del") {
      if (!(await confirmBox(L(`${nm} key hata dein? Phir ${nm} se RFQ aana band ho jayega.`, `Remove the ${nm} key? ${nm} RFQs will stop.`)))) return;
      const { error } = await sb.rpc("portal_set", { p_portal: p, p_cfg: { key: "" } }); if (error) throw error;
      toast(L("Key hata di", "Key removed")); return portalCard(el);
    }
    if (act === "test") {
      const { data, error } = await sb.functions.invoke("auto-ingest", { body: { only: "portals", portal: p } }); if (error) throw error;
      toast((data?.log || []).join(" · ") || L("Ho gaya", "Done"), data?.status === "error");
      if (data?.rfqsAdded) { softRefresh(); portalCard(el); }
    }
  })));
}
