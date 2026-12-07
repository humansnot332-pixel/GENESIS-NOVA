// =====================================================================
//  chat.js · #/chat  Team Chat (migration 141)
//   • A chat is read only by its members — an Admin too. Direct (2 people), Tagged (@people → a chat only
//     for them), Lead / RFQ / Quote / OBF chats (the 💬 Chat button on a record), Groups, 📢 Announcements
//     (only Admins write).
//   • @ tag people / @sales @presales …  · # attach a live CRM card · / commands (/task /remind /poll /urgent /later)
//   • reply, edit (↑ on an empty box), delete for everyone (+ Undo), reactions, polls, pin, message → task,
//     🔴 urgent (rings the phone again until read), ⏰ send later, seen ✓✓, online / typing…
//   • files + photos with the converter (compress / photos → 1 PDF / scan look), voice notes with written text,
//     a chat file → the lead's files / a ticket, search over every chat and file.
//   All writes go through the chat_* RPCs; the page is one module, loaded the first time it is used.
// =====================================================================
import { sb, S, h, L, isEn, ic, toast, toastAction, fail, confirmBox, isAdmin, online, inr, HOOK } from "./core.js";
import { avatar, paintAvatars } from "./avatars.js";

const BUCKET = "crm-files";
const EMO = ["👍", "✅", "🔥", "😂", "🙏", "❤️", "👀", "🎉"];
const GROUPS = { sales: "sales", presales: "presales", telecaller: "telecaller", manager: "manager", admin: "admin", backend: "backend", hr: "hr" };
const REC_IC = { lead: "👤", rfq: "📥", quote: "📄", obf: "🧾" };
const MAXF = 25 * 1024 * 1024;

// ---------------------------------------------------------------- shared state
const ST = { list: [], byId: new Map(), views: new Set(), live: null, listAt: 0, listP: null, approver: null };
const URLS = new Map();          // storage path → { url, exp }
const REC = new Map();           // "lead:12" → row | false (no access)
const me = () => S.me?.id;
const person = (id) => S.teamById?.get(id) || (id === me() ? S.me : null);
const first = (id) => String(person(id)?.full_name || L("Koi", "Someone")).trim().split(/\s+/)[0];
const full = (id) => person(id)?.full_name || L("Purana user", "Former user");
const memIds = (c) => (c?.members || []).map((m) => m.id);
const others = (c) => memIds(c).filter((x) => x !== me());

function titleOf(c) {
  if (!c) return "";
  if (c.kind === "announce") return "Announcements";
  if (c.name) return c.name;
  const o = others(c);
  if (c.kind === "dm") return full(o[0]);
  return o.map(first).join(", ") || L("Sirf aap", "Just you");
}
const tm = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
function dayLabel(t) {
  const d = new Date(t), n = new Date(), y = new Date(Date.now() - 864e5);
  if (d.toDateString() === n.toDateString()) return L("Aaj", "Today");
  if (d.toDateString() === y.toDateString()) return L("Kal", "Yesterday");
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: d.getFullYear() === n.getFullYear() ? undefined : "numeric" });
}
function shortWhen(t) {
  if (!t) return "";
  const d = new Date(t), n = new Date();
  if (d.toDateString() === n.toDateString()) return tm(t);
  if (n - d < 6 * 864e5) return d.toLocaleDateString("en-IN", { weekday: "short" });
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round((n || 0) / 1024)) + " KB");
const fIc = (f) => (f.voice ? "🎙" : /^image\//.test(f.mime) ? "🖼" : /pdf/.test(f.mime) ? "📕" : /sheet|excel|csv/.test(f.mime) ? "📊" : /word|document/.test(f.mime) ? "📝" : /^audio\//.test(f.mime) ? "🎧" : "📄");
const lastSeen = (u) => {
  if (!u) return "";
  if (online(u)) return L("🟢 online", "🟢 online");
  if (!u.last_seen) return L("abhi tak nahi dikhe", "not seen yet");
  const d = new Date(u.last_seen);
  return (d.toDateString() === new Date().toDateString() ? L("aaj ", "last seen today ") + tm(d) : L("aakhri baar ", "last seen ") + d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) + " " + tm(d));
};

// a small layer of our own (the CRM's modal() would close a Lead / RFQ window that is open behind the chat)
function layer(title, body, foot, { wide = false } = {}) {
  const w = document.createElement("div"); w.className = "chx-layer";
  w.innerHTML = `<div class="chx-scrim"></div><div class="chx-box ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${h(title)}">
    <div class="chx-h"><b>${h(title)}</b><button class="btn ghost icon" data-x aria-label="${h(L("Band karo", "Close"))}">${ic("x")}</button></div>
    <div class="chx-b">${body}</div>${foot ? `<div class="chx-f">${foot}</div>` : ""}</div>`;
  const close = () => { w.remove(); removeEventListener("keydown", key, true); };
  const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  addEventListener("keydown", key, true);
  w.querySelector(".chx-scrim").onclick = close; w.querySelector("[data-x]").onclick = close;
  w.addEventListener("click", (e) => { if (e.target.closest("[data-cancel]")) close(); });
  document.body.append(w);
  setTimeout(() => w.querySelector("input:not([type=checkbox]):not([type=file]),textarea,select")?.focus(), 30);
  w.close = close;
  return w;
}

// ---------------------------------------------------------------- data
async function loadList(force = false) {
  if (!force && ST.listP) return ST.listP;
  ST.listP = (async () => {
    const { data, error } = await sb.rpc("chat_list");
    if (error) throw error;
    ST.list = data || []; ST.byId = new Map(ST.list.map((c) => [c.id, c])); ST.listAt = Date.now();
    return ST.list;
  })().finally(() => setTimeout(() => { ST.listP = null; }, 0));
  return ST.listP;
}
async function signed(paths) {
  const need = [...new Set(paths)].filter((p) => p && !(URLS.get(p)?.exp > Date.now()));
  for (let i = 0; i < need.length; i += 50) {
    const part = need.slice(i, i + 50);
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(part, 3600);
    (data || []).forEach((d, k) => { if (d?.signedUrl) URLS.set(part[k], { url: d.signedUrl, exp: Date.now() + 3500e3 }); });
  }
}
const urlOf = (p) => URLS.get(p)?.url || "";

async function loadRecs(keys) {
  const need = [...new Set(keys)].filter((k) => !REC.has(k));
  if (!need.length) return;
  const by = {}; need.forEach((k) => { const [t, id] = k.split(":"); (by[t] ||= []).push(+id); });
  const Q = {
    lead: ["leads", "id, company, contact_name, status, owner_id, next_follow_up, city"],
    rfq: ["rfqs", "id, rfq_no, company, product, status, owner_id"],
    quote: ["quotations", "id, quote_no, status, grand_total, view_count, owner_id, lead_id"],
    obf: ["obfs", "id, obf_no, status, grand_total, customer, owner_id, lead_id"],
  };
  await Promise.all(Object.entries(by).map(async ([t, ids]) => {
    if (!Q[t]) return;
    const { data } = await sb.from(Q[t][0]).select(Q[t][1]).in("id", ids);
    const got = new Map((data || []).map((r) => [r.id, r]));
    ids.forEach((id) => REC.set(t + ":" + id, got.get(id) || false));
  }));
}
async function isApprover() {
  if (ST.approver === null) { const { data } = await sb.rpc("is_obf_approver"); ST.approver = !!data; }
  return ST.approver;
}
const recHref = (t, id) => ({ lead: "#/leads/", rfq: "#/rfqs/", quote: "#/quotes/", obf: "#/obf/" }[t] || "#/") + id;

// ---------------------------------------------------------------- realtime (one channel for every open chat)
function startLive() {
  if (ST.live || !S.me) return;
  ST.live = sb.channel("chat-live-" + me())
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, (p) => onMsg(p.new, true))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_messages" }, (p) => onMsg(p.new, false))
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_members" }, (p) => onMember(p.new))
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "chat_members" }, (p) => { if (p.old?.user_id === me()) chatGone(p.old.chat_id); })
    .subscribe();
}
let listT = null;
const listSoon = (ms = 400) => { clearTimeout(listT); listT = setTimeout(async () => { try { await loadList(true); ST.views.forEach((v) => { if (v.chat && !v.isPanel && !ST.byId.has(v.chat.id)) v.gone?.(); v.drawList?.(); }); } catch { /* next time */ } }, ms); };
function onMsg(m, isNew) {
  if (!m?.chat_id) return;
  let known = ST.byId.has(m.chat_id);
  ST.views.forEach((v) => v.chat?.id === m.chat_id && v.gotMsg(m, isNew));
  if (!known || isNew || m.sent) listSoon(known ? 350 : 50);
}
// a group was deleted (by someone else, or by me in another tab)
function chatGone(id) {
  if (!id) return;
  ST.byId.delete(id); ST.list = ST.list.filter((c) => c.id !== id);
  ST.views.forEach((v) => { if (v.chat?.id === id) v.gone?.(); v.drawList?.(); });
  listSoon(300);
}
function onMember(r) {
  const c = ST.byId.get(r.chat_id); if (!c) return;
  const mm = (c.members || []).find((x) => x.id === r.user_id);
  if (mm) mm.read = r.last_read_at; else if (!r.left_at) listSoon(100);
  if (r.user_id === me()) c.read_at = r.last_read_at;
  ST.views.forEach((v) => v.chat?.id === r.chat_id && v.drawTicks());
}

// ---------------------------------------------------------------- the page
export async function viewChat(el) {
  startLive();
  el.innerHTML = `<div class="ch-app" id="chApp">
    <aside class="ch-side">
      <div class="ch-side-h"><input class="input" id="chQ" placeholder="${h(L("Chat / message / file dhundo…", "Search chats, messages, files…"))}" aria-label="${h(L("Chat dhundo", "Search chats"))}">
        <button class="btn primary icon" id="chNew" title="${h(L("Naya chat", "New chat"))}" aria-label="${h(L("Naya chat", "New chat"))}">${ic("plus")}</button></div>
      <div class="ch-list" id="chList"><div class="skel" style="height:220px;margin:8px"></div></div>
    </aside>
    <section class="ch-main" id="chMain"><div class="ch-empty"><i>💬</i><b>${h(L("Team Chat", "Team Chat"))}</b><span>${h(L("Left se chat chuno, ya ＋ dabao. @naam likh ke tag karo — sirf tagged log dekhenge.", "Pick a chat on the left, or press ＋. Type @name to tag — only the tagged people will see it."))}</span></div></section>
  </div>`;
  const app = $1("#chApp", el);
  const fit = () => { if (!app.isConnected) return removeEventListener("resize", fit); const top = app.getBoundingClientRect().top + scrollY; app.style.height = Math.max(440, innerHeight - top - 8) + "px"; };
  fit(); addEventListener("resize", fit);
  const v = makeView($1("#chMain", el), { page: app });
  v.drawList = () => drawList(el, v);
  $1("#chNew", el).onclick = () => newChat((id) => openIn(el, v, id));
  let qt; $1("#chQ", el).oninput = () => { clearTimeout(qt); qt = setTimeout(() => drawList(el, v), 220); };
  try { await loadList(true); } catch (e) { $1("#chList", el).innerHTML = `<div class="empty">${h(e.message)}</div>`; return; }
  drawList(el, v);
  const want = +S.params?.id || 0;
  if (want && ST.byId.has(want)) openIn(el, v, want);
  else if (want) toast(L("Ye chat aapke liye nahi hai (ya hata diya)", "This chat isn't yours (or was removed)"), true);
  else if (innerWidth > 760 && ST.list[0]) openIn(el, v, ST.list[0].id);
  // keep the list fresh even if a realtime event was missed
  const tick = setInterval(() => { if (!app.isConnected) { clearInterval(tick); ST.views.delete(v); return; } if (document.visibilityState === "visible") listSoon(10); }, 60e3);
}
const $1 = (s, r = document) => r.querySelector(s);

function openIn(el, v, id) {
  const app = $1("#chApp", el); app?.classList.add("open");
  v.open(id);
  $$1("[data-cv]", el).forEach((b) => b.classList.toggle("on", +b.dataset.cv === id));
  if (location.hash !== "#/chat/" + id) history.replaceState(null, "", "#/chat/" + id);
}
const $$1 = (s, r = document) => [...r.querySelectorAll(s)];

async function drawList(el, v) {
  const box = $1("#chList", el); if (!box) return;
  const q = ($1("#chQ", el)?.value || "").trim().toLowerCase();
  const hit = (c) => !q || titleOf(c).toLowerCase().includes(q) || (c.last?.body || "").toLowerCase().includes(q);
  const secs = [["dm", L("Direct", "Direct")], ["tag", L("Tag waale chats", "Tagged chats")], ["record", L("Lead / RFQ / Quote ke chats", "Lead / RFQ / Quote chats")], ["group", L("Groups", "Groups")]];
  const kindOf = (c) => (c.kind === "announce" ? "group" : c.kind);
  const sorted = [...ST.list].sort((a, b) => (b.kind === "announce") - (a.kind === "announce") || 0);
  let html = secs.map(([k, lab]) => {
    const rows = (k === "group" ? sorted : ST.list).filter((c) => kindOf(c) === k && hit(c));
    if (!rows.length) return "";
    return `<div class="ch-sec"><span>${lab}</span><span class="n">${rows.length}</span></div>` + rows.map((c) => rowHtml(c, v)).join("");
  }).join("");
  if (!html && !q) html = `<div class="empty" style="padding:20px">${h(L("Abhi koi chat nahi — ＋ dabao", "No chats yet — press ＋"))}</div>`;
  box.innerHTML = html + (q.length >= 2 ? `<div class="ch-sec">${h(L("🔎 Messages + files", "🔎 Messages + files"))}</div><div id="chFound"><div class="mu" style="padding:6px 12px;font-size:12.5px">…</div></div>` : "");
  paintAvatars(box);
  $$1("[data-cv]", box).forEach((b) => b.onclick = () => openIn(el, v, +b.dataset.cv));
  if (q.length >= 2) {
    const { data } = await sb.rpc("chat_search", { p_q: q });
    const f = $1("#chFound", box); if (!f) return;
    const rows = (data || []).filter((r) => ST.byId.has(r.chat_id));
    f.innerHTML = rows.length ? rows.map((r) => `<button class="ch-found" data-found="${r.id}" data-fc="${r.chat_id}">
        <span class="t"><b>${h(titleOf(ST.byId.get(r.chat_id)))}</b> <small>${h(shortWhen(r.at))}</small></span>
        <span class="l">${h(first(r.user_id))}: ${h(r.body || "")}${r.fnames ? ` 📎 ${h(r.fnames)}` : ""}</span></button>`).join("")
      : `<div class="mu" style="padding:6px 12px;font-size:12.5px">${h(L("Kuch nahi mila", "Nothing found"))}</div>`;
    $$1("[data-found]", f).forEach((b) => b.onclick = () => { openIn(el, v, +b.dataset.fc); v.focusMsg = +b.dataset.found; });
  }
}
function lastLine(c) {
  const l = c.last; if (!l) return "";
  if (l.kind === "system") return l.body || "";          // "Mohnish added: Tarun" — not something "You" wrote
  const who = l.user_id === me() ? L("Aap: ", "You: ") : c.kind !== "dm" ? first(l.user_id) + ": " : "";
  if (l.deleted) return who + L("🚫 message hata diya", "🚫 message deleted");
  if (l.kind === "poll") return who + "📊 " + (l.q || "");
  return who + (l.body || (l.files ? "📎 " + (l.fnames || "file") : l.card ? (REC_IC[l.card] || "📎") + " card" : ""));
}
function rowHtml(c, v) {
  const o = others(c);
  const pic = c.kind === "dm" ? `<span class="av-w">${avatar(person(o[0]) || { id: o[0], full_name: "?" }, 40)}${online(person(o[0])) ? '<span class="dot ok"></span>' : ""}</span>`
    : c.kind === "announce" ? `<span class="ch-ic ann">📢</span>` : c.kind === "record" ? `<span class="ch-ic">${REC_IC[c.rec_type] || "📄"}</span>`
    : o.length < 2 ? `<span class="ch-ic grp">${h((titleOf(c).match(/[A-Za-z0-9]/g) || ["#"]).slice(0, 2).join("").toUpperCase())}</span>`
    : `<span class="ch-pair">${o.slice(0, 2).map((x) => avatar(person(x) || { id: x }, 26)).join("")}${o.length > 2 ? `<span class="more">+${o.length - 2}</span>` : ""}</span>`;
  const n = +c.unread || 0, sys = c.last?.kind === "system", line = lastLine(c);
  return `<button class="ch-row ${v.chat?.id === c.id ? "on" : ""} ${n ? "unread" : ""}" data-cv="${c.id}">${pic}
    <span class="t"><span class="r1"><b>${h(titleOf(c))}</b><small>${h(shortWhen(c.last?.at || c.last_at))}</small></span>
    <span class="r2"><span class="l ${sys ? "sys" : ""} ${line ? "" : "none"}">${h(line || L("Abhi koi message nahi", "No messages yet"))}</span>${c.muted ? `<span title="${h(L("Mute", "Muted"))}">🔕</span>` : ""}${n ? `<span class="ch-n ${c.urgent ? "urg" : c.mention ? "at" : ""}">${c.urgent ? "🔴" : c.mention ? "@" : ""}${n > 99 ? "99+" : n}</span>` : ""}</span></span></button>`;
}

// ---------------------------------------------------------------- a record's chat in a side panel (Lead / RFQ / Quote / OBF)
export async function openChatPanel(type, id, title = "") {
  startLive();
  let cid;
  try { const { data, error } = await sb.rpc("chat_record", { p_type: type, p_id: id }); if (error) throw error; cid = data; }
  catch (e) { return fail(e); }
  document.querySelector(".chp")?.remove();
  const p = document.createElement("aside"); p.className = "chp"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Team chat");
  p.innerHTML = `<div class="chp-in"></div>`;
  document.body.append(p);
  await loadList(true).catch(() => {});
  const v = makeView($1(".chp-in", p), { panel: p });
  v.open(cid);
  const key = (e) => { if (e.key === "Escape" && !document.querySelector(".chx-layer, .cfm-layer") && p.isConnected) { e.stopPropagation(); p.remove(); } };
  addEventListener("keydown", key, true);
  new MutationObserver((_, o) => { if (!p.isConnected) { ST.views.delete(v); v.stop(); removeEventListener("keydown", key, true); o.disconnect(); } }).observe(document.body, { childList: true });
}

// ---------------------------------------------------------------- one open chat (page or panel)
function makeView(root, opt = {}) {
  const v = { chat: null, msgs: [], byId: new Map(), reacts: new Map(), reply: null, edit: null, card: null, urgent: false, later: null, ment: new Map(), more: false, typing: new Map(), focusMsg: 0 };
  ST.views.add(v);
  let tyCh = null, readT = null, seenT = null;

  v.stop = () => { tyCh && sb.removeChannel(tyCh); tyCh = null; clearInterval(seenT); };
  v.open = async (id) => {
    v.stop();
    v.chat = ST.byId.get(id) || null; v.msgs = []; v.byId.clear(); v.reacts.clear(); v.reply = v.edit = v.card = null; v.urgent = false; v.later = null; v.more = false;
    if (!v.chat) { await loadList(true).catch(() => {}); v.chat = ST.byId.get(id) || null; }
    if (!v.chat) { root.innerHTML = `<div class="ch-empty"><i>🔒</i><b>${h(L("Ye chat nahi khula", "This chat didn't open"))}</b></div>`; return; }
    drawShell();
    await loadMsgs();
    // typing… (a broadcast, nothing is stored)
    tyCh = sb.channel("chat-ty-" + id, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "ty" }, ({ payload }) => { if (!payload?.u || payload.u === me()) return; v.typing.set(payload.u, Date.now()); drawTyping(); setTimeout(drawTyping, 4200); })
      .subscribe();
    seenT = setInterval(refreshSeen, 60e3); refreshSeen();
  };

  async function refreshSeen() {
    const ids = others(v.chat); if (!ids.length || !root.isConnected) return;
    const { data } = await sb.from("profiles").select("id, last_seen").in("id", ids.slice(0, 50));
    (data || []).forEach((r) => { const u = person(r.id); if (u) u.last_seen = r.last_seen; });
    const s = $1(".ch-sub", root); if (s) s.innerHTML = subLine();
  }
  function subLine() {
    const c = v.chat, o = others(c);
    if (c.kind === "dm") { const u = person(o[0]); return h(lastSeen(u)) + (u?.designation || u?.role ? " · " + h(u.designation || u.role) : ""); }
    const on = o.filter((x) => online(person(x))).length;
    const n = o.length + 1;
    return h(`${n} ${L("log", n === 1 ? "person" : "people")}${on ? ` · ${on} online` : ""}`);
  }

  function drawShell() {
    const c = v.chat, o = others(c);
    const pic = c.kind === "dm" ? `<span class="av-w pc-tap" data-act="person" data-uid="${h(o[0])}">${avatar(person(o[0]) || { id: o[0] }, 38)}${online(person(o[0])) ? '<span class="dot ok"></span>' : ""}</span>`
      : c.kind === "announce" ? `<span class="ch-ic big">📢</span>` : c.kind === "record" ? `<span class="ch-ic big">${REC_IC[c.rec_type]}</span>` : `<span class="ch-stack">${o.slice(0, 4).map((x) => avatar(person(x) || { id: x }, 26)).join("")}</span>`;
    const names = memIds(c).map((x) => (x === me() ? L("Aap", "You") : first(x)));
    const canWrite = c.kind !== "announce" || isAdmin();
    const whoBtn = `<button class="ch-who" data-who title="${h(memIds(c).map(full).join(", "))}">👁 ${h(L("Sirf", "Only"))} ${h(names.length > 4 ? names.slice(0, 3).join(", ") + ` +${names.length - 3}` : names.join(", "))}</button>`;
    root.innerHTML = `<div class="ch-head">
        ${opt.page ? `<button class="btn ghost icon ch-back" data-back aria-label="${h(L("Wapas", "Back"))}">‹</button>` : ""}
        ${pic}<div class="ch-ti"><b>${h(titleOf(c))}</b><div class="ch-sub mu">${subLine()}</div>${opt.panel ? whoBtn : ""}</div><span class="sp"></span>
        ${c.kind === "record" ? (opt.panel ? `<a class="btn ghost icon" href="${recHref(c.rec_type, c.rec_id)}" data-rec title="${h(L("Record kholo", "Open record"))}">↗</a>` : `<a class="btn sm" href="${recHref(c.rec_type, c.rec_id)}" data-rec>${h(L("Record kholo", "Open record"))}</a>`) : ""}
        ${opt.panel ? "" : whoBtn}
        ${opt.panel ? `<a class="btn ghost icon" href="#/chat/${c.id}" title="${h(L("Poora chat kholo", "Open in Team Chat"))}" data-full>⤢</a><button class="btn ghost icon" data-closep aria-label="${h(L("Band karo", "Close"))}">${ic("x")}</button>` : ""}
      </div>
      <div class="ch-pin" hidden></div>
      <div class="ch-msgs" aria-live="polite" tabindex="0"><div class="skel" style="height:120px;margin:12px"></div></div>
      <div class="ch-typing mu"></div>
      ${canWrite ? composerHtml() : `<div class="ch-ro mu">📢 ${h(L("Isme sirf Admin likhte hain — sab padhte hain", "Only Admins write here — everyone reads"))}</div>`}`;
    paintAvatars(root);
    $1("[data-back]", root)?.addEventListener("click", () => { opt.page?.classList.remove("open"); });
    $1("[data-closep]", root)?.addEventListener("click", () => opt.panel?.remove());
    $1("[data-full]", root)?.addEventListener("click", () => opt.panel?.remove());
    $1("[data-rec]", root)?.addEventListener("click", () => opt.panel?.remove());
    $1("[data-who]", root).onclick = () => membersBox();
    if (canWrite) wireComposer();
    const box = $1(".ch-msgs", root);
    box.addEventListener("scroll", () => { if (box.scrollTop < 40 && v.more && !v.loadingOld) loadOlder(); });
  }

  // ------------------------------------------------ messages
  async function loadMsgs() {
    const { data, error } = await sb.from("chat_messages").select("*").eq("chat_id", v.chat.id).order("at", { ascending: false }).order("id", { ascending: false }).limit(150);
    if (error) return fail(error);
    v.msgs = (data || []).reverse(); v.more = (data || []).length === 150;
    v.msgs.forEach((m) => v.byId.set(m.id, m));
    if (v.focusMsg && !v.byId.has(v.focusMsg)) await loadAround(v.focusMsg);
    await loadReacts(v.msgs.map((m) => m.id));
    await drawMsgs(true);
    markRead();
  }
  async function loadAround(id) {
    const { data: m } = await sb.from("chat_messages").select("at").eq("id", id).maybeSingle();
    if (!m) return;
    const { data } = await sb.from("chat_messages").select("*").eq("chat_id", v.chat.id).gte("at", new Date(new Date(m.at) - 3600e3).toISOString()).order("at").limit(400);
    (data || []).forEach((x) => { if (!v.byId.has(x.id)) { v.byId.set(x.id, x); v.msgs.push(x); } });
    v.msgs.sort((a, b) => new Date(a.at) - new Date(b.at) || a.id - b.id);
  }
  async function loadOlder() {
    v.loadingOld = true;
    const oldest = v.msgs[0]; if (!oldest) return;
    const { data } = await sb.from("chat_messages").select("*").eq("chat_id", v.chat.id).lt("at", oldest.at).order("at", { ascending: false }).limit(100);
    const rows = (data || []).reverse().filter((x) => !v.byId.has(x.id));
    v.more = (data || []).length === 100;
    rows.forEach((x) => v.byId.set(x.id, x)); v.msgs = [...rows, ...v.msgs];
    await loadReacts(rows.map((x) => x.id));
    const box = $1(".ch-msgs", root), before = box.scrollHeight;
    await drawMsgs(false);
    box.scrollTop = box.scrollHeight - before;
    v.loadingOld = false;
  }
  async function loadReacts(ids) {
    if (!ids.length) return;
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200);
      const { data } = await sb.from("chat_reactions").select("msg_id, user_id, emoji").in("msg_id", part);
      part.forEach((id) => v.reacts.set(id, []));
      (data || []).forEach((r) => v.reacts.get(r.msg_id).push(r));
    }
  }
  v.gotMsg = async (m, isNew) => {
    const had = v.byId.get(m.id);
    if (!m.sent && m.user_id !== me()) return;
    v.byId.set(m.id, m);
    if (had) { const i = v.msgs.findIndex((x) => x.id === m.id); if (i >= 0) v.msgs[i] = m; }
    else { v.msgs.push(m); v.msgs.sort((a, b) => new Date(a.at) - new Date(b.at) || a.id - b.id); }
    if (had && had.react_at !== m.react_at) await loadReacts([m.id]);
    if (m.task_id !== had?.task_id) { /* drawn below */ }
    if (m.id === v.chat.pin_msg || (!had && m.kind === "system")) { await loadList(true).catch(() => {}); v.chat = ST.byId.get(v.chat.id) || v.chat; }
    const box = $1(".ch-msgs", root), atEnd = box && box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    await drawMsgs(false);
    if (box && (atEnd || m.user_id === me())) box.scrollTop = box.scrollHeight;
    if (!had && m.user_id !== me()) { v.typing.delete(m.user_id); drawTyping(); markRead(); }
  };
  function markRead() {
    clearTimeout(readT);
    readT = setTimeout(async () => {
      if (!root.isConnected || document.visibilityState !== "visible" || !v.chat) return;
      const c = ST.byId.get(v.chat.id); if (c && !c.unread && Date.now() - (v.readAt || 0) < 20e3) return;
      v.readAt = Date.now();
      await sb.rpc("chat_read", { p_chat: v.chat.id });
      if (c) { c.unread = 0; c.mention = c.urgent = false; }
      ST.views.forEach((x) => x.drawList?.()); HOOK.refreshBadges?.();
    }, 600);
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && root.isConnected && v.chat) markRead(); });

  v.isPanel = !!opt.panel;
  v.gone = (msg) => {
    v.chat = null;
    if (opt.panel) { opt.panel.remove(); if (msg !== false) toast(L("🗑 Ye chat delete ho gaya", "🗑 This chat was deleted")); return; }
    opt.page?.classList.remove("open");
    root.innerHTML = `<div class="ch-empty"><i>🗑</i><b>${h(msg || L("Ye chat delete ho gaya", "This chat was deleted"))}</b></div>`;
    if (/^#\/chat\/\d+/.test(location.hash)) history.replaceState(null, "", "#/chat");
  };
  v.drawTicks = () => { $$1("[data-tk]", root).forEach((s) => { const m = v.byId.get(+s.dataset.tk); if (m) s.outerHTML = ticksHtml(m); }); bindTicks(); };
  function ticksHtml(m) {
    if (m.user_id !== me() || m.kind === "system" || m.deleted_at) return "";
    if (!m.sent) return `<span class="ch-tk later" data-tk="${m.id}" title="${h(L("Baad mein jayega", "Goes out later"))}">⏰</span>`;
    const mem = (v.chat.members || []).filter((x) => x.id !== me());
    const seen = mem.filter((x) => new Date(x.read) >= new Date(m.at));
    const all = mem.length && seen.length === mem.length;
    return `<button class="ch-tk ${all ? "all" : seen.length ? "some" : ""}" data-tk="${m.id}" title="${h(L("Dekha", "Seen by") + ": " + (seen.map((x) => first(x.id)).join(", ") || "—"))}">✓✓</button>`;
  }
  function bindTicks() { $$1("button[data-tk]", root).forEach((b) => b.onclick = (e) => { e.stopPropagation(); seenBox(v.byId.get(+b.dataset.tk)); }); }

  function textHtml(t, m) {
    const s = String(t || "");
    const re = /(https?:\/\/[^\s<>"]{3,300})|(@[A-Za-z][\w.-]{0,30})/g;
    let out = "", i = 0, x;
    while ((x = re.exec(s))) {
      out += h(s.slice(i, x.index));
      if (x[1]) out += `<a href="${h(x[1])}" target="_blank" rel="noopener noreferrer">${h(x[1])}</a>`;
      else {
        const n = x[2].slice(1).toLowerCase(), meName = first(me()).toLowerCase();
        const hitMe = n === meName || (m.mentions || []).includes(me()) && (S.me?.full_name || "").toLowerCase().startsWith(n);
        out += `<span class="ch-ment ${hitMe ? "me" : ""}">${h(x[2])}</span>`;
      }
      i = x.index + x[0].length;
    }
    return out + h(s.slice(i));
  }
  function filesHtml(m) {
    return (m.files || []).map((f, i) => {
      const img = /^image\//.test(f.mime), aud = /^audio\//.test(f.mime);
      return `${img ? `<button class="ch-thumb" data-img="${h(f.path)}" data-mi="${m.id}:${i}"><img alt="${h(f.name)}" data-src="${h(f.path)}"></button>` : ""}
        ${aud ? `<audio controls preload="none" data-asrc="${h(f.path)}"></audio>` : ""}
        <div class="ch-file"><span class="fi">${fIc(f)}</span><div class="fn"><b>${h(f.name)}</b><small>${kb(f.size)}${f.conv ? ` · <em>${h(L("chhota kiya", "compressed"))} ${h(f.conv)}</em>` : ""}</small></div>
        <button class="btn sm" data-dl="${m.id}:${i}" title="Download" aria-label="Download">⬇</button>
        <button class="btn sm ghost" data-fto="${m.id}:${i}" title="${h(L("Lead / ticket mein daalo", "Save to a lead / ticket"))}">📁</button></div>`;
    }).join("");
  }
  function cardHtml(m) {
    if (!m.card) return "";
    if (m.card.t === "poll") {
      const votes = (v.reacts.get(m.id) || []).filter((r) => r.emoji.startsWith("poll:")), total = votes.length;
      return `<div class="ch-poll"><b>📊 ${h(m.card.q)}</b>${(m.card.opts || []).map((o, i) => {
        const by = votes.filter((r) => r.emoji === "poll:" + i), mine = by.some((r) => r.user_id === me()), pc = total ? Math.round(by.length / total * 100) : 0;
        return `<button class="ch-opt ${mine ? "mine" : ""}" data-vote="${m.id}:${i}" title="${h(by.map((r) => first(r.user_id)).join(", "))}"><span class="bar" style="width:${pc}%"></span><span class="o">${mine ? "✔ " : ""}${h(o)}</span><span class="c">${by.length}</span></button>`;
      }).join("")}<small class="mu">${total} ${h(total === 1 ? "vote" : "votes")}</small></div>`;
    }
    return `<div class="ch-card" data-card="${m.card.t}:${m.card.id}" data-cmsg="${m.id}"><span class="mu">${REC_IC[m.card.t] || "📎"} …</span></div>`;
  }
  function fillCards() {
    $$1("[data-card]", root).forEach((el) => {
      const [t, id] = el.dataset.card.split(":"), r = REC.get(el.dataset.card);
      if (r === undefined) return;
      if (r === false) { el.innerHTML = `<span class="mu">🔒 ${h(L("Ye record aapko nahi dikhta", "You can't see this record"))}</span>`; return; }
      const st = r.status ? `<span class="badge">${h(String(r.status).replace(/_/g, " "))}</span>` : "";
      const line = t === "lead" ? [r.company, r.contact_name, r.city].filter(Boolean).join(" · ")
        : t === "rfq" ? [r.rfq_no, r.company, r.product].filter(Boolean).join(" · ")
        : t === "quote" ? [r.quote_no, r.grand_total ? inr(r.grand_total) : "", r.view_count ? `👁 ${r.view_count}×` : ""].filter(Boolean).join(" · ")
        : [r.obf_no, r.customer?.name, r.grand_total ? inr(r.grand_total) : ""].filter(Boolean).join(" · ");
      const appr = t === "obf" && r.status === "pending" && ST.approver;
      el.innerHTML = `<div class="ct">${REC_IC[t]} <b>${h(line || t + " #" + id)}</b> ${st}</div><div class="cm mu">${h(full(r.owner_id))}</div>
        <div class="cr"><a class="btn sm" href="${recHref(t, id)}" data-go>${h(L("Kholo", "Open"))}</a>${appr ? `<button class="btn sm primary" data-appr="${id}">✓ Approve</button><button class="btn sm" data-rej="${id}">↩ ${h(L("Wapas bhejo", "Send back"))}</button>` : ""}</div>`;
      $1("[data-go]", el)?.addEventListener("click", () => opt.panel?.remove());
      $1("[data-appr]", el)?.addEventListener("click", (e) => decideObf(+id, true, e.target));
      $1("[data-rej]", el)?.addEventListener("click", (e) => decideObf(+id, false, e.target));
    });
  }
  async function decideObf(id, yes, btn) {
    let note = null;
    if (!yes) { note = prompt(L("Wapas bhejne ki wajah?", "Why is it going back?")); if (!note?.trim()) return; }
    else if (!(await confirmBox(L("Ye OBF approve karein? Order, vendor PO aur renewals apne aap banenge.", "Approve this OBF? The order, vendor POs and renewals are made by themselves."), "✓ Approve", { icon: "🧾" }))) return;
    btn.disabled = true;
    const { data, error } = await sb.rpc("obf_decide", { p_id: id, p_approve: yes, p_note: note });
    if (error) { btn.disabled = false; return fail(error); }
    REC.delete("obf:" + id);
    await send({ text: yes ? `✅ ${L("OBF approve kar diya", "OBF approved")}${data?.order_no ? " · Order " + data.order_no : ""}` : `↩️ ${L("OBF wapas bheja", "OBF sent back")}: ${note}`, card: { t: "obf", id } });
    await loadRecs(["obf:" + id]); fillCards();
    toast(yes ? L("🧾 OBF approve ho gaya", "🧾 OBF approved") : L("↩️ OBF wapas gaya", "↩️ OBF sent back"));
  }

  async function drawMsgs(scrollEnd) {
    const box = $1(".ch-msgs", root); if (!box) return;
    const c = v.chat, many = memIds(c).length > 2;
    // a direct chat has one other person → no picture; in a group the picture sits on the LAST message of a run, the name on the FIRST
    const sameRun = (a, b) => a && b && a.kind !== "system" && b.kind !== "system" && a.user_id === b.user_id && dayLabel(a.at) === dayLabel(b.at);
    const runEnd = (i) => !sameRun(v.msgs[i], v.msgs[i + 1]), runStart = (i) => !sameRun(v.msgs[i - 1], v.msgs[i]);
    let day = "", html = v.more ? `<button class="btn sm ghost ch-older" data-older>${h(L("Purane messages", "Older messages"))}</button>` : "";
    if (!v.msgs.length) html += `<div class="ch-empty sm"><i>👋</i>${h(c.kind === "record" ? L("Is deal ki baat yahin karo — sab ek jagah rahega", "Talk about this deal here — it all stays in one place") : L("Pehla message bhejo", "Send the first message"))}</div>`;
    for (const [i, m] of v.msgs.entries()) {
      const dl = dayLabel(m.at); if (dl !== day) { day = dl; html += `<div class="ch-day">${h(dl)}</div>`; }
      if (m.kind === "system") { html += `<div class="ch-sys" data-mid="${m.id}">${h(m.body)} · ${h(tm(m.at))}</div>`; continue; }
      const mine = m.user_id === me(), q = m.reply_to ? v.byId.get(m.reply_to) : null;
      const rs = (v.reacts.get(m.id) || []).filter((r) => !r.emoji.startsWith("poll:"));
      const grp = {}; rs.forEach((r) => (grp[r.emoji] ||= []).push(r.user_id));
      html += `<div class="ch-m ${mine ? "me" : ""} ${m.urgent ? "urg" : ""} ${v.focusMsg === m.id ? "focus" : ""}" data-mid="${m.id}" tabindex="-1">
        ${mine || !many ? "" : runEnd(i) ? `<span class="pc-tap" data-act="person" data-uid="${h(m.user_id)}">${avatar(person(m.user_id) || { id: m.user_id }, 28)}</span>` : `<span class="ch-avsp"></span>`}
        <div class="ch-bub">${!mine && many && runStart(i) ? `<div class="nm">${h(full(m.user_id))}</div>` : ""}
          ${q ? `<button class="ch-q" data-goto="${q.id}"><b>${h(q.user_id === me() ? L("Aap", "You") : first(q.user_id))}:</b> ${h(q.deleted_at ? L("🚫 hata diya", "🚫 deleted") : (q.body || (q.files?.length ? "📎 " + q.files[0].name : q.card?.t === "poll" ? "📊 " + q.card.q : "…")).slice(0, 90))}</button>` : ""}
          ${m.deleted_at ? `<div class="tx del">🚫 ${h(L("Ye message hata diya gaya", "This message was deleted"))}</div>` : `
            ${m.urgent ? `<span class="badge bad">🔴 Urgent</span>` : ""}${m.body ? `<div class="tx">${textHtml(m.body, m)}</div>` : ""}
            ${cardHtml(m)}${filesHtml(m)}
            ${m.task_id ? `<a class="ch-task" href="#/tasks">✅ ${h(L("Task bana", "Task made"))} #${m.task_id}</a>` : ""}
            ${!m.sent ? `<div class="ch-later">⏰ ${h(L("Jayega", "Goes out"))} ${h(dayLabel(m.at))} ${h(tm(m.at))}</div>` : ""}
            ${Object.keys(grp).length ? `<div class="ch-reacts">${Object.entries(grp).map(([e, by]) => `<button class="${by.includes(me()) ? "mine" : ""}" data-react="${m.id}" data-e="${h(e)}" title="${h(by.map(first).join(", "))}">${h(e)} ${by.length}</button>`).join("")}</div>` : ""}`}
          <div class="meta">${m.edited_at && !m.deleted_at ? `<span>${h(L("edit kiya", "edited"))}</span>` : ""}<span>${h(tm(m.at))}</span>${ticksHtml(m)}</div>
          ${m.deleted_at || !m.sent ? (mine && !m.sent && !m.deleted_at ? `<div class="ch-acts"><button data-a="del" title="${h(L("Cancel karo", "Cancel"))}">🗑</button></div>` : "") : `<div class="ch-acts">
            <button data-a="reply" title="Reply">↩</button><button data-a="react" title="React">😊</button><button data-a="task" title="${h(L("Task banao", "Make a task"))}">✅</button>
            ${c.kind !== "announce" || isAdmin() ? `<button data-a="pin" title="Pin">📌</button>` : ""}
            ${mine && m.kind === "text" ? `<button data-a="edit" title="Edit">✏️</button>` : ""}${mine || isAdmin() ? `<button data-a="del" title="Delete">🗑</button>` : ""}</div>`}
        </div></div>`;
    }
    box.innerHTML = html;
    paintAvatars(box);
    // the pinned message
    const pin = $1(".ch-pin", root), pm = c.pin_msg ? v.byId.get(c.pin_msg) : null;
    if (pin) {
      pin.hidden = !c.pin_msg;
      if (c.pin_msg) {
        pin.innerHTML = `📌 <b>${h(L("Pinned", "Pinned"))}:</b> <button class="lnk" data-goto="${c.pin_msg}">${h(pm ? (pm.body || pm.card?.q || (pm.files?.[0]?.name ?? "…")).slice(0, 140) : L("ek message", "a message"))}</button>
          ${c.kind !== "announce" || isAdmin() ? `<button class="btn ghost icon sm" data-unpin aria-label="Unpin">${ic("x")}</button>` : ""}`;
        $1("[data-unpin]", pin)?.addEventListener("click", () => rpc("chat_pin", { p_chat: c.id, p_msg: null }));
      }
    }
    wireMsgs(box);
    // files: signed links, then pictures + voice
    const paths = v.msgs.flatMap((m) => (m.files || []).filter((f) => /^(image|audio)\//.test(f.mime)).map((f) => f.path));
    signed(paths).then(() => {
      $$1("img[data-src]", box).forEach((im) => { const u = urlOf(im.dataset.src); if (u) im.src = u; });
      $$1("audio[data-asrc]", box).forEach((a) => { const u = urlOf(a.dataset.asrc); if (u) a.src = u; });
    }).catch(() => {});
    const cards = v.msgs.filter((m) => m.card && m.card.t !== "poll" && !m.deleted_at).map((m) => m.card.t + ":" + m.card.id);
    if (cards.length) { if (cards.some((k) => k.startsWith("obf:"))) await isApprover(); loadRecs(cards).then(fillCards); }
    if (v.focusMsg) { const el = box.querySelector(`[data-mid="${v.focusMsg}"]`); v.focusMsg = 0; if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("focus"); setTimeout(() => el.classList.remove("focus"), 2400); return; } }
    if (scrollEnd !== false || scrollEnd === true) box.scrollTop = box.scrollHeight;
  }

  function wireMsgs(box) {
    $1("[data-older]", box)?.addEventListener("click", loadOlder);
    $$1("[data-goto]", root).forEach((b) => b.onclick = () => { const el = box.querySelector(`[data-mid="${b.dataset.goto}"]`); if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); el.classList.add("focus"); setTimeout(() => el.classList.remove("focus"), 1800); } });
    $$1("[data-react]", box).forEach((b) => b.onclick = () => rpc("chat_react", { p_msg: +b.dataset.react, p_emoji: b.dataset.e }));
    $$1("[data-vote]", box).forEach((b) => b.onclick = () => { const [id, i] = b.dataset.vote.split(":"); rpc("chat_react", { p_msg: +id, p_emoji: "poll:" + i }); });
    $$1(".ch-acts button", box).forEach((b) => b.onclick = (e) => { e.stopPropagation(); act(+b.closest("[data-mid]").dataset.mid, b.dataset.a, b); });
    $$1("[data-img]", box).forEach((b) => b.onclick = () => { const u = urlOf(b.dataset.img); if (u) lightbox(u, b.querySelector("img")?.alt || ""); });
    $$1("[data-dl]", box).forEach((b) => b.onclick = () => { const [id, i] = b.dataset.dl.split(":"); download(v.byId.get(+id)?.files?.[+i]); });
    $$1("[data-fto]", box).forEach((b) => b.onclick = () => { const [id, i] = b.dataset.fto.split(":"); fileTo(v.byId.get(+id), +i); });
    // phone: tap a bubble shows its buttons
    $$1(".ch-m", box).forEach((m) => m.addEventListener("click", (e) => { if (e.target.closest("button, a, audio")) return; $$1(".ch-m.show", box).forEach((x) => x !== m && x.classList.remove("show")); m.classList.toggle("show"); }));
    bindTicks();
  }

  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args); if (error) { fail(error); return null; }
    // show the change at once (realtime brings the same a moment later; this also covers a missed event)
    const id = args.p_msg;
    if (id && name !== "chat_pin") { const { data: row } = await sb.from("chat_messages").select("*").eq("id", id).maybeSingle(); if (row && v.chat?.id === row.chat_id) { v.byId.delete(id); v.msgs = v.msgs.filter((x) => x.id !== id); await loadReacts([id]); await v.gotMsg(row, false); } }
    if (name === "chat_pin" || name === "chat_add" || name === "chat_rename") { await loadList(true).catch(() => {}); if (v.chat) { v.chat = ST.byId.get(v.chat.id) || v.chat; await drawMsgs(false); } }
    return data === null || data === undefined || data === "" ? true : data;
  }

  async function act(id, a, btn) {
    const m = v.byId.get(id); if (!m) return;
    if (a === "reply") { v.reply = id; v.edit = null; drawCtx(); $1(".ch-in", root)?.focus(); }
    if (a === "react") {
      $$1(".ch-emo", root).forEach((x) => x.remove());
      const p = document.createElement("div"); p.className = "ch-emo";
      p.innerHTML = EMO.map((e) => `<button>${e}</button>`).join("");
      btn.closest(".ch-bub").append(p);
      $$1("button", p).forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); p.remove(); rpc("chat_react", { p_msg: id, p_emoji: b.textContent }); });
      setTimeout(() => addEventListener("click", function off() { p.remove(); removeEventListener("click", off); }), 0);
    }
    if (a === "edit") { v.edit = id; v.reply = null; const t = $1(".ch-in", root); t.value = m.body || ""; drawCtx(); t.focus(); grow(t); }
    if (a === "del") {
      if (!(await confirmBox(m.sent ? L("Ye message sabke liye hatana hai?", "Delete this message for everyone?") : L("Ye baad wala message cancel karein?", "Cancel this scheduled message?"), L("Haan, hatao", "Yes, delete"), { danger: true, icon: "🗑" }))) return;
      if (await rpc("chat_delete", { p_msg: id })) toastAction(L("🗑 Hata diya", "🗑 Deleted"), L("↩ Undo", "↩ Undo"), () => rpc("chat_undelete", { p_msg: id }), 25000);
    }
    if (a === "pin") { if (await rpc("chat_pin", { p_chat: v.chat.id, p_msg: id })) toast(L("📌 Upar pin ho gaya", "📌 Pinned to the top")); }
    if (a === "task") taskBox(m);
  }

  // ------------------------------------------------ dialogs
  function seenBox(m) {
    if (!m) return;
    const mem = (v.chat.members || []).filter((x) => x.id !== me());
    const seen = mem.filter((x) => new Date(x.read) >= new Date(m.at)), not = mem.filter((x) => !seen.includes(x));
    const row = (x, ok) => `<div class="ch-pp">${avatar(person(x.id) || { id: x.id }, 28)}<span>${h(full(x.id))}</span><span class="sp"></span><small class="mu">${ok ? "✓✓ " + h(dayLabel(x.read) + " " + tm(x.read)) : h(L("abhi nahi", "not yet"))}</small></div>`;
    const w = layer(L("Kisne padha", "Who read it"), `${seen.map((x) => row(x, true)).join("")}${not.length ? `<div class="ch-sec">${h(L("Abhi nahi padha", "Not read yet"))}</div>${not.map((x) => row(x, false)).join("")}` : ""}` || "—");
    paintAvatars(w);
  }
  function membersBox() {
    const c = v.chat;
    const canKick = c.kind === "group" && isAdmin();
    const rows = memIds(c).map((id) => `<div class="ch-pp"><span class="pc-tap" data-act="person" data-uid="${h(id)}">${avatar(person(id) || { id }, 30)}</span><span><b>${h(full(id))}</b>${id === me() ? ` (${h(L("aap", "you"))})` : ""}<br><small class="mu">${h(lastSeen(person(id)))}</small></span>${canKick && id !== me() ? `<span class="sp"></span><button class="btn sm ch-kick" data-kick="${h(id)}" title="${h(L("Group se nikalo", "Remove from the group"))}">${h(L("Nikalo", "Remove"))}</button>` : ""}</div>`).join("");
    const canAdd = ["group", "record"].includes(c.kind), canLeave = ["group", "record", "tag"].includes(c.kind);
    const canDrop = c.kind === "group" && (c.created_by === me() || isAdmin()), canClear = ["dm", "tag"].includes(c.kind);
    const acts = `${canAdd ? `<button class="btn primary sm" id="chAdd">＋ ${h(L("Log jodo", "Add people"))}</button>` : ""}${canLeave ? `<button class="btn danger sm" id="chLeave">${h(L("Chat chhodo", "Leave chat"))}</button>` : ""}${canDrop ? `<button class="btn danger sm" id="chDrop">🗑 ${h(L("Group delete karo", "Delete group"))}</button>` : ""}${canClear ? `<button class="btn danger sm" id="chClear">🗑 ${h(L("Chat delete karo", "Delete chat"))}</button>` : ""}`;
    const w = layer(L("Is chat mein kaun hai", "Who is in this chat"),
      `<div class="ch-set">
         ${c.kind === "group" ? `<div class="row"><input class="input" id="chName" value="${h(c.name || "")}" maxlength="80" aria-label="${h(L("Group ka naam", "Group name"))}"><button class="btn sm" id="chRen">${h(L("Naam badlo", "Rename"))}</button></div>` : ""}
         <label class="row check"><input type="checkbox" id="chMute" ${c.muted ? "checked" : ""}> 🔕 ${h(L("Mute — notification nahi (sirf @tag / urgent aayega)", "Mute — no notifications (only @tags / urgent)"))}</label>
         ${acts ? `<div class="ch-set-acts">${acts}</div>` : ""}
       </div>
       <div class="ch-sec">${h(L("Members", "Members"))} · ${memIds(c).length}</div>
       <p class="mu" style="margin:0 0 10px;font-size:12.5px">👁 ${h(L("Sirf ye log is chat ko padh sakte hain — Admin bhi nahi, jab tak woh member na ho.", "Only these people can read this chat — not even an Admin unless they are a member."))}</p>${rows}`,
      `<button class="btn" data-cancel>${h(L("Theek hai", "Done"))}</button>`);
    paintAvatars(w);
    $1("#chMute", w).onchange = async (e) => { if (await rpc("chat_mute", { p_chat: c.id, p_on: e.target.checked })) { c.muted = e.target.checked; listSoon(50); } };
    $1("#chRen", w)?.addEventListener("click", async () => { if (await rpc("chat_rename", { p_chat: c.id, p_name: $1("#chName", w).value })) { w.close(); await loadList(true); v.chat = ST.byId.get(c.id); drawShell(); drawMsgs(true); } });
    $1("#chLeave", w)?.addEventListener("click", async () => {
      if (!(await confirmBox(L("Ye chat chhod doge? Purane messages nahi dikhenge.", "Leave this chat? You won't see its messages any more."), L("Haan, chhodo", "Yes, leave"), { danger: true }))) return;
      if (await rpc("chat_leave", { p_chat: c.id })) { w.close(); await loadList(true); ST.views.forEach((x) => x.drawList?.()); if (opt.panel) opt.panel.remove(); else { root.innerHTML = `<div class="ch-empty"><i>👋</i></div>`; v.chat = null; } }
    });
    $$1("[data-kick]", w).forEach((b) => b.addEventListener("click", async () => {
      const id = b.dataset.kick;
      if (!(await confirmBox(L(`${full(id)} ko “${c.name || ""}” group se nikal dein? Woh is group ke messages nahi dekh payenge.`, `Remove ${full(id)} from “${c.name || ""}”? They won't see this group's messages any more.`), L("Haan, nikalo", "Yes, remove"), { danger: true, icon: "➖" }))) return;
      b.disabled = true;
      if (await rpc("chat_remove", { p_chat: c.id, p_user: id })) {
        toast(L(`➖ ${full(id)} group se nikal diye`, `➖ ${full(id)} removed from the group`));
        w.close(); await loadList(true); v.chat = ST.byId.get(c.id) || v.chat; drawShell(); drawMsgs(true); membersBox();
      } else b.disabled = false;
    }));
    $1("#chDrop", w)?.addEventListener("click", async (e) => {
      if (!(await confirmBox(L(`Group “${c.name || ""}” SABKE liye delete ho jayega — saare messages aur files hamesha ke liye. Wapas nahi aayega.`, `Delete the group “${c.name || ""}” for EVERYONE? All its messages and files go for good. This can't be undone.`), L("Haan, group delete karo", "Yes, delete the group"), { danger: true, icon: "🗑" }))) return;
      e.target.disabled = true;
      try { // files first (only while the group still exists may I remove them)
        const paths = [], root0 = `chat/${c.id}`;
        const { data: dirs } = await sb.storage.from(BUCKET).list(root0, { limit: 1000 });
        for (const d of dirs || []) {
          if (d.id) { paths.push(`${root0}/${d.name}`); continue; }
          const { data: fs } = await sb.storage.from(BUCKET).list(`${root0}/${d.name}`, { limit: 1000 });
          (fs || []).forEach((f) => paths.push(`${root0}/${d.name}/${f.name}`));
        }
        for (let i = 0; i < paths.length; i += 100) await sb.storage.from(BUCKET).remove(paths.slice(i, i + 100));
      } catch { /* the group still goes; a leftover file is unreadable once the group is gone */ }
      if (await rpc("chat_drop", { p_chat: c.id })) { w.close(); toast(L("🗑 Group delete ho gaya", "🗑 Group deleted")); chatGone(c.id); }
      else e.target.disabled = false;
    });
    $1("#chClear", w)?.addEventListener("click", async (e) => {
      if (!(await confirmBox(L("Ye chat sirf AAPKE liye delete hogi — purane messages aapko nahi dikhenge, doosre ke paas rahenge. Naya message aaya to chat wapas dikhegi (sirf naye messages).", "Delete this chat for YOU only? You won't see the old messages; the other person keeps them. If a new message comes, the chat comes back with only the new messages."), L("Haan, delete karo", "Yes, delete"), { danger: true, icon: "🗑" }))) return;
      e.target.disabled = true;
      if (await rpc("chat_clear", { p_chat: c.id })) { w.close(); toast(L("🗑 Chat delete ho gayi", "🗑 Chat deleted")); chatGone(c.id); }
      else e.target.disabled = false;
    });
    $1("#chAdd", w)?.addEventListener("click", () => { w.close(); pickPeople({ title: L("Log jodo", "Add people"), skip: memIds(c), ok: L("Jodo", "Add") }, async (ids) => { if (await rpc("chat_add", { p_chat: c.id, p_users: ids })) { await loadList(true); v.chat = ST.byId.get(c.id); drawShell(); drawMsgs(true); } }); });
  }
  function taskBox(m, pre = {}) {
    const ids = memIds(v.chat);
    const due = pre.due || (() => { const d = new Date(Date.now() + 864e5); d.setHours(11, 0, 0, 0); return d; })();
    const w = layer(L("✅ Message se task", "✅ Task from the message"), `
      <label class="lbl">${h(L("Kya karna hai", "What to do"))}</label><input class="input" id="tkT" maxlength="200" value="${h(pre.title || m.body || "")}">
      <div class="grid2" style="margin-top:10px"><div><label class="lbl">${h(L("Kisko", "Who"))}</label><select class="input" id="tkW">${ids.map((id) => `<option value="${id}" ${id === (pre.who || me()) ? "selected" : ""}>${h(id === me() ? L("Main khud", "Me") : full(id))}</option>`).join("")}</select></div>
      <div><label class="lbl">${h(L("Kab tak", "When"))}</label><input class="input" type="datetime-local" id="tkD" value="${localInput(due)}"></div></div>`,
      `<button class="btn" data-cancel>${h(L("Cancel", "Cancel"))}</button><button class="btn primary" id="tkGo">✅ ${h(L("Task banao", "Make the task"))}</button>`);
    $1("#tkGo", w).onclick = async (e) => {
      e.target.disabled = true;
      const d = new Date($1("#tkD", w).value);
      const r = await rpc("chat_task", { p_msg: m.id, p_assignee: $1("#tkW", w).value, p_due: isNaN(d) ? null : d.toISOString(), p_title: $1("#tkT", w).value });
      e.target.disabled = false;
      if (r) { w.close(); toast(L("✅ Task ban gaya — Follow-ups & tasks mein", "✅ Task made — on Follow-ups & tasks")); }
    };
  }

  // ------------------------------------------------ composer
  function composerHtml() {
    return `<div class="ch-comp">
      <div class="ch-ctx"></div>
      <div class="ch-chips">
        <button class="ch-chip ${v.urgent ? "on" : ""}" data-chip="urgent" title="${h(L("Padh na lein tab tak phone bajta rahega", "Their phone keeps ringing until they read it"))}">🔴 Urgent</button>
        <button class="ch-chip ${v.later ? "on" : ""}" data-chip="later">⏰ <span>${v.later ? h(dayLabel(v.later) + " " + tm(v.later)) : h(L("Baad mein bhejo", "Send later"))}</span></button>
        <button class="ch-chip" data-chip="poll">📊 Poll</button>
        <span class="mu ch-hint">${h(L("@ tag · # record · / commands", "@ tag · # record · / commands"))}</span>
      </div>
      <div class="ch-crow">
        <button class="ch-ib" data-attach title="${h(L("Files / photos", "Files / photos"))}" aria-label="${h(L("File jodo", "Attach"))}">📎</button>
        <button class="ch-ib" data-voice title="${h(L("Voice note (bolke likho)", "Voice note (speak to type)"))}" aria-label="Voice note">🎙</button>
        <textarea class="ch-in" rows="1" maxlength="4000" placeholder="${h(L("Message likho…", "Write a message…"))}" aria-label="Message"></textarea>
        <button class="ch-ib send" data-send aria-label="${h(L("Bhejo", "Send"))}">➤</button>
      </div>
      <div class="ch-pop" hidden></div>
      <input type="file" class="ch-file-in" multiple hidden accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip,.ppt,.pptx,.dwg">
    </div>`;
  }
  const grow = (t) => { t.style.height = "auto"; t.style.height = Math.min(160, t.scrollHeight) + "px"; };
  function drawCtx() {
    const box = $1(".ch-ctx", root); if (!box) return;
    const r = v.reply ? v.byId.get(v.reply) : null;
    box.innerHTML = r ? `<div class="ch-bar">↩ <b>${h(r.user_id === me() ? L("Aap", "You") : first(r.user_id))}:</b> <span class="mu">${h((r.body || r.files?.[0]?.name || "").slice(0, 100))}</span><button class="btn ghost icon sm" data-cx aria-label="Cancel">${ic("x")}</button></div>`
      : v.edit ? `<div class="ch-bar">✏️ <b>${h(L("Message edit kar rahe ho", "Editing a message"))}</b> <span class="mu">Esc = cancel</span><button class="btn ghost icon sm" data-cx aria-label="Cancel">${ic("x")}</button></div>` : "";
    if (v.card) box.innerHTML += `<div class="ch-bar">${REC_IC[v.card.t]} <b>${h(v.card.label)}</b> <span class="mu">${h(L("card judega", "card attached"))}</span><button class="btn ghost icon sm" data-cxc aria-label="Remove">${ic("x")}</button></div>`;
    $1("[data-cx]", box)?.addEventListener("click", () => { if (v.edit) $1(".ch-in", root).value = ""; v.reply = v.edit = null; drawCtx(); });
    $1("[data-cxc]", box)?.addEventListener("click", () => { v.card = null; drawCtx(); });
  }
  function drawChips() {
    const u = $1('[data-chip="urgent"]', root), l = $1('[data-chip="later"]', root);
    u?.classList.toggle("on", v.urgent);
    if (l) { l.classList.toggle("on", !!v.later); l.querySelector("span").textContent = v.later ? dayLabel(v.later) + " " + tm(v.later) : L("Baad mein bhejo", "Send later"); }
  }
  let pop = { items: [], i: 0, tok: null };
  function wireComposer() {
    const t = $1(".ch-in", root), popEl = $1(".ch-pop", root);
    let tyAt = 0;
    t.addEventListener("input", () => {
      grow(t); openPop();
      if (Date.now() - tyAt > 2500 && t.value.trim()) { tyAt = Date.now(); tyCh?.send({ type: "broadcast", event: "ty", payload: { u: me() } }); }
    });
    t.addEventListener("keydown", (e) => {
      if (!popEl.hidden && ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "Escape") { popEl.hidden = true; return; }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { pop.i = (pop.i + (e.key === "ArrowDown" ? 1 : -1) + pop.items.length) % pop.items.length; $$1(".po", popEl).forEach((d, i) => d.classList.toggle("on", i === pop.i)); $$1(".po", popEl)[pop.i]?.scrollIntoView({ block: "nearest" }); return; }
        choose(pop.i); return;
      }
      if (e.key === "Escape" && (v.edit || v.reply)) { e.preventDefault(); if (v.edit) t.value = ""; v.edit = v.reply = null; drawCtx(); return; }
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendBox(); return; }
      if (e.key === "ArrowUp" && !t.value) {
        const mine = [...v.msgs].reverse().find((m) => m.user_id === me() && !m.deleted_at && m.kind === "text" && m.sent);
        if (mine) { e.preventDefault(); act(mine.id, "edit"); }
      }
    });
    t.addEventListener("blur", () => setTimeout(() => { popEl.hidden = true; }, 150));
    t.addEventListener("paste", (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); converter(fs); } });
    root.addEventListener("dragover", (e) => { if (e.dataTransfer?.types?.includes("Files")) { e.preventDefault(); root.classList.add("drop"); } });
    root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove("drop"); });
    root.addEventListener("drop", (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); root.classList.remove("drop"); converter([...e.dataTransfer.files]); });
    $1("[data-send]", root).onclick = () => sendBox();
    $1("[data-attach]", root).onclick = () => converter([]);
    $1("[data-voice]", root).onclick = () => voice();
    $1('[data-chip="urgent"]', root).onclick = () => { v.urgent = !v.urgent; drawChips(); };
    $1('[data-chip="later"]', root).onclick = (e) => laterMenu(e.currentTarget);
    $1('[data-chip="poll"]', root).onclick = () => pollBox();
    $1(".ch-file-in", root).onchange = (e) => { const fs = [...e.target.files]; e.target.value = ""; converter(fs); };
    drawCtx();
  }
  function tokenAt() {
    const t = $1(".ch-in", root), s = t.value.slice(0, t.selectionStart), m = s.match(/(^|\s)([@#/])([^\s@#/]{0,30})$/);
    if (!m || (m[2] === "/" && m.index !== 0 && s.trim().length !== m[0].trim().length)) return null;
    return { ch: m[2], q: m[3].toLowerCase(), start: s.length - m[3].length - 1 };
  }
  let recT = null;
  async function openPop() {
    const tk = tokenAt(), popEl = $1(".ch-pop", root);
    pop.tok = tk;
    if (!tk) { popEl.hidden = true; return; }
    let head = "";
    if (tk.ch === "@") {
      head = L("Tag karo — sirf tagged log dekhenge", "Tag — only the tagged people will see it");
      const people = (S.team || []).filter((u) => u.active && u.id !== me() && (u.full_name || "").toLowerCase().includes(tk.q)).slice(0, 8)
        .map((u) => ({ ins: "@" + first(u.id) + " ", id: u.id, html: `${avatar(u, 24)} <b>${h(u.full_name)}</b> <span class="mu">${h(u.designation || u.role || "")}</span>${memIds(v.chat).includes(u.id) ? "" : ` <span class="badge">${h(L("chat ke bahar", "not in chat"))}</span>`}` }));
      const groups = Object.keys(GROUPS).filter((g) => g.startsWith(tk.q) && (S.team || []).some((u) => u.active && u.role === g && u.id !== me()))
        .map((g) => ({ ins: "@" + g + " ", grp: g, html: `👥 <b>@${g}</b> <span class="mu">${h((S.team || []).filter((u) => u.active && u.role === g && u.id !== me()).map((u) => first(u.id)).join(", "))}</span>` }));
      pop.items = [...people, ...groups];
    } else if (tk.ch === "#") {
      head = L("CRM record ka card jodo", "Attach a CRM record card");
      pop.items = [{ html: `<span class="mu">${h(L("Dhundh rahe hain…", "Searching…"))}</span>`, skip: true }];
      clearTimeout(recT);
      recT = setTimeout(async () => { const items = await recSearch(tk.q); if (pop.tok?.ch !== "#") return; pop.items = items.length ? items : [{ html: `<span class="mu">${h(L("Kuch nahi mila — company / number likho", "Nothing found — type a company or number"))}</span>`, skip: true }]; drawPop(head); }, 250);
    } else {
      head = "Commands";
      pop.items = [["task", "✅ /task @Rahul kal 11 baje call", L("message + task", "message + a task")], ["remind", "⏰ /remind 4pm GST bharna", L("mujhe yaad dilao (task)", "remind me (a task)")],
        ["poll", "📊 /poll Demo kab? Thu, Fri", L("team se vote", "ask the team to vote")], ["urgent", "🔴 /urgent …", L("phone baar-baar bajega", "rings their phone until read")],
        ["later", "⏰ /later", L("baad mein bhejo", "send later")], ["lead", "👤 /lead Mehta", L("lead ka card", "a lead card")]]
        .filter(([k]) => k.startsWith(tk.q)).map(([k, a, b]) => ({ ins: "/" + k + " ", cmd: k, html: `<b>${h(a)}</b> <span class="mu">${h(b)}</span>` }));
    }
    if (!pop.items.length) { popEl.hidden = true; return; }
    pop.i = 0; drawPop(head);
  }
  function drawPop(head) {
    const popEl = $1(".ch-pop", root);
    popEl.hidden = false;
    popEl.innerHTML = `<div class="ph">${h(head)}</div>` + pop.items.map((it, i) => `<div class="po ${i === pop.i ? "on" : ""}" data-pi="${i}">${it.html}</div>`).join("");
    paintAvatars(popEl);
    $$1("[data-pi]", popEl).forEach((d) => d.onmousedown = (e) => { e.preventDefault(); choose(+d.dataset.pi); });
  }
  async function recSearch(q) {
    const like = `%${q.replace(/[%_,()]/g, " ").trim()}%`;
    const out = [];
    const [l, r, qq, o] = await Promise.all([
      sb.from("leads").select("id, company, city, status").ilike("company", like).limit(5),
      sb.from("rfqs").select("id, rfq_no, company").or(`rfq_no.ilike.${like},company.ilike.${like}`).limit(4),
      sb.from("quotations").select("id, quote_no, grand_total").ilike("quote_no", like).limit(4),
      sb.from("obfs").select("id, obf_no, customer").ilike("obf_no", like).limit(3)]);
    (l.data || []).forEach((x) => out.push({ card: { t: "lead", id: x.id, label: x.company }, html: `👤 <b>${h(x.company)}</b> <span class="mu">${h([x.city, x.status].filter(Boolean).join(" · "))}</span>` }));
    (r.data || []).forEach((x) => out.push({ card: { t: "rfq", id: x.id, label: x.rfq_no || "RFQ" }, html: `📥 <b>${h(x.rfq_no || "RFQ #" + x.id)}</b> <span class="mu">${h(x.company || "")}</span>` }));
    (qq.data || []).forEach((x) => out.push({ card: { t: "quote", id: x.id, label: x.quote_no }, html: `📄 <b>${h(x.quote_no)}</b> <span class="mu">${x.grand_total ? h(inr(x.grand_total)) : ""}</span>` }));
    (o.data || []).forEach((x) => out.push({ card: { t: "obf", id: x.id, label: x.obf_no }, html: `🧾 <b>${h(x.obf_no)}</b> <span class="mu">${h(x.customer?.name || "")}</span>` }));
    return out;
  }
  function choose(i) {
    const it = pop.items[i], tk = pop.tok, t = $1(".ch-in", root);
    if (!it || it.skip || !tk) return;
    const tail = t.value.slice(t.selectionStart);
    if (it.card) { v.card = it.card; t.value = t.value.slice(0, tk.start) + tail; drawCtx(); }
    else {
      t.value = t.value.slice(0, tk.start) + it.ins + tail;
      if (it.id) v.ment.set(it.ins.trim().slice(1).toLowerCase(), it.id);
      if (it.cmd === "later") { t.value = t.value.replace(/^\/later\s*/, ""); laterMenu($1('[data-chip="later"]', root)); }
      if (it.cmd === "urgent") { t.value = t.value.replace(/^\/urgent\s*/, ""); v.urgent = true; drawChips(); }
      if (it.cmd === "poll" && !t.value.replace(/^\/poll\s*/, "").trim()) { t.value = ""; pollBox(); }
    }
    const pos = t.value.length - tail.length; t.focus(); t.setSelectionRange(pos, pos);
    $1(".ch-pop", root).hidden = true; grow(t);
  }
  function laterMenu(anchor) {
    $$1(".ch-menu", root).forEach((x) => x.remove());
    const at = (d, hh, mm = 0) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(hh, mm, 0, 0); return x; };
    const opts = [[L("Aaj 6 pm", "Today 6 pm"), at(0, 18)], [L("Kal 10 am", "Tomorrow 10 am"), at(1, 10)], [L("Kal 2 pm", "Tomorrow 2 pm"), at(1, 14)], [L("Somvar 10 am", "Monday 10 am"), at((8 - new Date().getDay()) % 7 || 7, 10)]].filter(([, d]) => d > Date.now() + 60e3);
    const m = document.createElement("div"); m.className = "ch-menu";
    m.innerHTML = opts.map(([l], i) => `<button data-li="${i}">${h(l)}</button>`).join("") + `<label>${h(L("Apna time", "Pick a time"))}<input type="datetime-local" class="input" data-lc></label>${v.later ? `<button data-lx>✕ ${h(L("Abhi bhejo", "Send now instead"))}</button>` : ""}`;
    anchor.after(m);
    const done = () => { m.remove(); drawChips(); };
    $$1("[data-li]", m).forEach((b) => b.onclick = () => { v.later = opts[+b.dataset.li][1]; done(); });
    $1("[data-lc]", m).onchange = (e) => { const d = new Date(e.target.value); if (!isNaN(d) && d > Date.now() + 60e3) { v.later = d; done(); } else toast(L("Aage ka time chuno", "Pick a time in the future"), true); };
    $1("[data-lx]", m)?.addEventListener("click", () => { v.later = null; done(); });
    setTimeout(() => addEventListener("click", function off(e) { if (!m.contains(e.target)) { m.remove(); removeEventListener("click", off); } }), 0);
  }
  function pollBox(q = "", opts = []) {
    const w = layer(L("📊 Poll — team se vote lo", "📊 Poll — ask the team to vote"), `
      <label class="lbl">${h(L("Sawaal", "Question"))}</label><input class="input" id="pq" maxlength="200" value="${h(q)}" placeholder="${h(L("Demo kab rakhein?", "When should we do the demo?"))}">
      <label class="lbl" style="margin-top:10px">${h(L("Options (2 se 6)", "Options (2 to 6)"))}</label>
      ${[0, 1, 2, 3, 4, 5].map((i) => `<input class="input" data-po maxlength="80" style="margin-bottom:6px" value="${h(opts[i] || "")}" placeholder="${h(L("Option", "Option") + " " + (i + 1))}">`).join("")}`,
      `<button class="btn" data-cancel>Cancel</button><button class="btn primary" id="pGo">📊 ${h(L("Poll bhejo", "Send the poll"))}</button>`);
    $1("#pGo", w).onclick = async () => {
      const qq = $1("#pq", w).value.trim(), oo = $$1("[data-po]", w).map((x) => x.value.trim()).filter(Boolean);
      if (!qq || oo.length < 2) return toast(L("Sawaal + kam se kam 2 options", "A question + at least 2 options"), true);
      w.close(); await send({ text: "", card: { t: "poll", q: qq, opts: oo.slice(0, 6) } });
    };
  }

  // who the @tags point at
  function tagged(text) {
    const ids = new Set();
    for (const t of text.match(/@[A-Za-z][\w.-]{0,30}/g) || []) {
      const n = t.slice(1).toLowerCase();
      if (GROUPS[n]) { (S.team || []).filter((u) => u.active && u.role === GROUPS[n]).forEach((u) => ids.add(u.id)); continue; }
      if (n === "all" || n === "sab") { memIds(v.chat).forEach((x) => ids.add(x)); continue; }
      if (v.ment.has(n)) { ids.add(v.ment.get(n)); continue; }
      const inChat = memIds(v.chat).filter((id) => first(id).toLowerCase() === n);
      const pool = inChat.length ? inChat : (S.team || []).filter((u) => u.active && (first(u.id).toLowerCase() === n || (u.full_name || "").toLowerCase().replace(/\s+/g, "") === n)).map((u) => u.id);
      if (pool.length === 1) ids.add(pool[0]);
    }
    ids.delete(me());
    return [...ids];
  }
  function parseWhen(s) {
    const t = s.toLowerCase(); let d = new Date(), set = false;
    if (/\b(kal|tomorrow)\b/.test(t)) { d.setDate(d.getDate() + 1); set = true; }
    if (/\b(parso|day after)\b/.test(t)) { d.setDate(d.getDate() + 2); set = true; }
    const m = t.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|baje|bje)?\b/);
    if (m && (m[3] || m[2]) && +m[1] <= 23) {
      let hh = +m[1]; const mm = +(m[2] || 0);
      if (m[3] === "pm" && hh < 12) hh += 12; if (m[3] === "am" && hh === 12) hh = 0;
      if ((m[3] === "baje" || m[3] === "bje" || !m[3]) && hh >= 1 && hh <= 7) hh += 12;   // "4 baje" in office = 4 pm
      d.setHours(hh, mm, 0, 0); set = true;
      if (!/\b(kal|tomorrow|parso|day after)\b/.test(t) && d < Date.now()) d.setDate(d.getDate() + 1);
    } else if (set) d.setHours(11, 0, 0, 0);
    return set ? d : null;
  }

  async function sendBox() {
    const t = $1(".ch-in", root); let text = t.value.trim();
    if (v.edit) {
      const id = v.edit;
      if (!text) return act(id, "del");
      if (await rpc("chat_edit", { p_msg: id, p_body: text })) { v.edit = null; t.value = ""; grow(t); drawCtx(); }
      return;
    }
    // /commands
    let task = null;
    const cm = text.match(/^\/(\w+)\s*([\s\S]*)$/);
    if (cm) {
      const [, cmd, rest] = cm;
      if (cmd === "remind") {
        const due = parseWhen(rest) || new Date(Date.now() + 3600e3), title = rest.replace(/\b(kal|tomorrow|aaj|today)\b/gi, "").replace(/\b\d{1,2}([:.]\d{2})?\s*(am|pm|baje|bje)?\b/i, "").trim() || L("Yaad dilana", "Reminder");
        const { error } = await sb.from("tasks").insert({ title: title.slice(0, 200), due_at: due.toISOString(), assignee_id: me(), created_by: me() });
        if (error) return fail(error);
        t.value = ""; grow(t); return toast(L(`⏰ Yaad dilayenge: ${dayLabel(due)} ${tm(due)}`, `⏰ Reminder set: ${dayLabel(due)} ${tm(due)}`));
      }
      if (cmd === "poll") { const [q, o = ""] = rest.split("?"); t.value = ""; return pollBox(q.trim() + (rest.includes("?") ? "?" : ""), o.split(/[,|]/).map((x) => x.trim()).filter(Boolean)); }
      if (cmd === "urgent") { v.urgent = true; text = rest.trim(); }
      if (cmd === "later") { t.value = rest; return laterMenu($1('[data-chip="later"]', root)); }
      if (cmd === "lead") { t.value = "#" + rest; t.setSelectionRange(t.value.length, t.value.length); return openPop(); }
      if (cmd === "task") {
        text = rest.trim();
        const who = tagged(text).find((id) => memIds(v.chat).includes(id) || true) || me();
        const due = parseWhen(text) || (() => { const d = new Date(Date.now() + 864e5); d.setHours(11, 0, 0, 0); return d; })();
        task = { who, due, title: text.replace(/@[A-Za-z][\w.-]{0,30}\s*/g, "").trim() };
      }
    }
    if (!text && !v.card) return;
    const ok = await send({ text, card: v.card, task });
    if (ok) { t.value = ""; grow(t); }
  }

  // the real send: picks the right chat for @tags, uploads files there, then chat_send
  async function send({ text = "", card = null, files = [], task = null } = {}) {
    let target = v.chat;
    const urgent = v.urgent, later = v.later, reply = v.reply;
    const ids = tagged(text), outside = ids.filter((x) => !memIds(target).includes(x));
    if (outside.length && target.kind !== "announce") {
      if (target.kind === "group" || target.kind === "record") {
        const names = outside.map(full).join(", ");
        if (!(await confirmBox(L(`${names} is chat mein nahi hain. Inhe jod dein? (Woh purane messages bhi dekh payenge)`, `${names} aren't in this chat. Add them? (They will see the earlier messages too)`), L("Haan, jodo", "Yes, add"), { icon: "➕", cancel: L("Bina jode bhejo", "Send without adding") }))) { /* send anyway, the tag just won't reach them */ }
        else { await rpc("chat_add", { p_chat: target.id, p_users: outside }); await loadList(true); target = v.chat = ST.byId.get(target.id) || target; }
      } else {
        const id = await rpc("chat_open", { p_users: ids });
        if (!id) return false;
        await loadList(true);
        if (id !== target.id) {
          toast(L(`🏷 Naya chat — sirf ${[S.me?.full_name, ...ids.map(full)].map((x) => String(x).split(" ")[0]).join(", ")} dekhenge`, `🏷 New chat — only ${[S.me?.full_name, ...ids.map(full)].map((x) => String(x).split(" ")[0]).join(", ")} can see it`));
          target = ST.byId.get(id);
          if (opt.page) { const el = opt.page.closest(".page") || document; setTimeout(() => openIn(el, v, id), 0); }
          else { v.open(id); }
        }
      }
    }
    const sendBtn = $1("[data-send]", root); if (sendBtn) sendBtn.disabled = true;
    try {
      const up = [];
      for (const f of files) {
        const safe = String(f.name || "file").replace(/[^\w.\- ()]+/g, "_").replace(/^[._ ]+/, "").slice(-120) || "file";
        const path = `chat/${target.id}/${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}/${safe}`;
        const { error } = await sb.storage.from(BUCKET).upload(path, f.blob, { contentType: f.blob.type || "application/octet-stream", upsert: false });
        if (error) { toast(`${f.name}: ${error.message}`, true); continue; }
        up.push({ path, name: f.name.slice(0, 200), size: f.blob.size, mime: (f.blob.type || "application/octet-stream").slice(0, 120), conv: f.conv || null, w: f.w || null, h: f.h || null, voice: !!f.voice });
      }
      if (files.length && !up.length && !text) return false;
      const ment = tagged(text).filter((x) => memIds(target).includes(x));
      const { data: mid, error } = await sb.rpc("chat_send", { p_chat: target.id, p_body: text, p_reply: reply, p_card: card ? (card.t === "poll" ? card : { t: card.t, id: card.id }) : null,
        p_files: up, p_urgent: urgent, p_at: later ? later.toISOString() : null, p_mentions: ment });
      if (error) { fail(error); return false; }
      if (task && mid) {
        const r = await rpc("chat_task", { p_msg: mid, p_assignee: memIds(target).includes(task.who) ? task.who : me(), p_due: task.due.toISOString(), p_title: task.title });
        if (r) toast(L(`✅ Task: ${full(task.who)} · ${dayLabel(task.due)} ${tm(task.due)}`, `✅ Task: ${full(task.who)} · ${dayLabel(task.due)} ${tm(task.due)}`));
      }
      if (urgent) toast(L("🔴 Urgent — padh na lein tab tak phone bajta rahega", "🔴 Urgent — their phone keeps ringing until they read it"));
      if (later) toast(L(`⏰ ${dayLabel(later)} ${tm(later)} ko jayega`, `⏰ Goes out ${dayLabel(later)} ${tm(later)}`));
      v.reply = null; v.card = null; v.urgent = false; v.later = null; v.ment.clear(); drawCtx(); drawChips();
      listSoon(250);
      // show it at once (realtime brings the same row a moment later)
      if (mid && target.id === v.chat?.id) { const { data: row } = await sb.from("chat_messages").select("*").eq("id", mid).maybeSingle(); if (row) v.gotMsg(row, true); }
      return true;
    } finally { if (sendBtn) sendBtn.disabled = false; }
  }

  // ------------------------------------------------ files: the converter
  function converter(start) {
    let picked = [], mode = "compress";
    const w = layer(L("📎 Files bhejo — converter ke saath", "📎 Send files — with the converter"), `
      <div class="chv-drop" id="cvDrop">${h(L("Photos / PDF / Excel yahan chhodo, ya", "Drop photos / PDF / Excel here, or"))} <button class="btn sm" id="cvPick">${h(L("Chuno", "Choose"))}</button>
        <button class="btn sm" id="cvCam">📷 ${h(L("Camera", "Camera"))}</button></div>
      <div id="cvList"></div><div class="chv-opts" id="cvOpts"></div>
      <input class="input" id="cvText" maxlength="4000" placeholder="${h(L("Saath mein message (optional)", "A message with it (optional)"))}" style="margin-top:8px">
      <p class="mu" id="cvNote" style="font-size:12px;margin:8px 0 0"></p>
      <input type="file" id="cvIn" multiple hidden><input type="file" id="cvCamIn" accept="image/*" capture="environment" hidden>`,
      `<button class="btn" data-cancel>Cancel</button><button class="btn primary" id="cvGo" disabled>${h(L("Bhejo", "Send"))}</button>`, { wide: true });
    const add = async (fs) => {
      for (const f of fs) { if (f.size > MAXF) { toast(`${f.name}: ${L("25 MB se badi file nahi", "files over 25 MB can't go")}`, true); continue; } picked.push({ f, prev: /^image\/(jpeg|png|webp|gif|bmp|heic)/.test(f.type) ? URL.createObjectURL(f) : null, out: null }); }
      await run();
    };
    const drawC = () => {
      const imgs = picked.filter((p) => p.prev);
      $1("#cvList", w).innerHTML = picked.map((p, i) => `<div class="chv-fl">${p.prev ? `<img src="${p.prev}" alt="">` : `<span class="fi">${fIc({ mime: p.f.type || "" })}</span>`}<div><b>${h(p.f.name)}</b><small class="mu">${kb(p.f.size)}${p.out ? ` → <b class="ok">${kb(p.out.size)}</b> (${Math.max(0, Math.round((1 - p.out.size / p.f.size) * 100))}% ${h(L("chhota", "smaller"))})` : ""}</small></div><button class="btn ghost icon sm" data-rm="${i}" aria-label="Remove">${ic("x")}</button></div>`).join("");
      const opts = [["compress", L("🗜 Chhota karo", "🗜 Compress"), L("Phone photo 3 MB → ~300 KB, padhne layak", "A 3 MB phone photo → ~300 KB, still readable")],
        ["pdf", L("📕 Photos → 1 PDF", "📕 Photos → 1 PDF"), L("Saare photos ek A4 PDF mein", "All photos in one A4 PDF")],
        ["scan", L("📄 Scan jaisa", "📄 Scan look"), L("Kaagaz ki photo → saaf black & white", "A paper photo → clean black & white")],
        ["as", L("📎 Waise hi", "📎 As is"), L("Koi badlaav nahi", "No changes")]];
      $1("#cvOpts", w).innerHTML = imgs.length ? opts.map(([k, a, b]) => `<button class="chv-opt ${mode === k ? "on" : ""}" data-mode="${k}"><b>${h(a)}</b><span>${h(b)}</span></button>`).join("") : "";
      $1("#cvNote", w).textContent = imgs.length ? L("Ye sab aapke phone / laptop pe hi hota hai — upload se pehle. Kam data, tez upload.", "All of this happens on your own phone / laptop, before the upload. Less data, faster upload.") : "";
      $1("#cvGo", w).disabled = !picked.length;
      $1("#cvGo", w).textContent = mode === "pdf" && imgs.length ? L("📕 PDF banao aur bhejo", "📕 Make the PDF and send") : L("Bhejo", "Send");
      $$1("[data-mode]", w).forEach((b) => b.onclick = async () => { mode = b.dataset.mode; await run(); });
      $$1("[data-rm]", w).forEach((b) => b.onclick = () => { const p = picked.splice(+b.dataset.rm, 1)[0]; p?.prev && URL.revokeObjectURL(p.prev); drawC(); });
    };
    const run = async () => {
      $1("#cvGo", w).disabled = true;
      for (const p of picked) { p.out = null; if (p.prev && mode !== "as") { try { p.out = await toJpeg(p.f, mode === "scan" ? 2000 : 1600, mode === "scan" ? 0.62 : 0.72, mode === "scan"); if (mode === "compress" && p.out.size >= p.f.size) p.out = null; } catch { p.out = null; } } }
      drawC();
    };
    $1("#cvPick", w).onclick = () => $1("#cvIn", w).click();
    $1("#cvCam", w).onclick = () => $1("#cvCamIn", w).click();
    $1("#cvIn", w).onchange = (e) => { add([...e.target.files]); e.target.value = ""; };
    $1("#cvCamIn", w).onchange = (e) => { add([...e.target.files]); e.target.value = ""; };
    const drop = $1("#cvDrop", w);
    ["dragover", "dragenter"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("on"); }));
    drop.addEventListener("dragleave", () => drop.classList.remove("on"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("on"); add([...e.dataTransfer.files]); });
    $1("#cvGo", w).onclick = async (e) => {
      e.target.disabled = true; e.target.textContent = "…";
      const text = $1("#cvText", w).value.trim(), files = [];
      const imgs = picked.filter((p) => p.out);
      if (mode === "pdf" && imgs.length) {
        const list = await Promise.all(imgs.map(async (p) => ({ w: p.out.w, h: p.out.h, bytes: new Uint8Array(await p.out.blob.arrayBuffer()) })));
        const pdf = jpegsToPdf(list), before = imgs.reduce((a, p) => a + p.f.size, 0);
        files.push({ name: `Photos_${imgs.length}_${new Date().toISOString().slice(0, 10)}.pdf`, blob: pdf, conv: `${kb(before)} → ${kb(pdf.size)}` });
        picked.filter((p) => !p.out).forEach((p) => files.push({ name: p.f.name, blob: p.f }));
      } else for (const p of picked) {
        if (p.out && mode !== "as" && p.out.size < p.f.size) files.push({ name: p.f.name.replace(/\.\w+$/, "") + (mode === "scan" ? "_scan" : "") + ".jpg", blob: p.out.blob, conv: `${kb(p.f.size)} → ${kb(p.out.size)}`, w: p.out.w, h: p.out.h });
        else files.push({ name: p.f.name, blob: p.f });
      }
      const ok = await send({ text, files });
      picked.forEach((p) => p.prev && URL.revokeObjectURL(p.prev));
      if (ok) { w.close(); toast(L("📎 Bhej diya", "📎 Sent")); } else { e.target.disabled = false; drawC(); }
    };
    drawC();
    if (start?.length) add(start); else if (!start) $1("#cvIn", w).click();
  }

  // ------------------------------------------------ voice note: record + the words written as you speak
  async function voice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    let rec = null, chunks = [], stream = null, sr = null, text = "", interim = "", t0 = Date.now(), timer = null, lang = isEn() ? "en-IN" : "hi-IN";
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { stream = null; }
    if (!stream && !SR) return toast(L("Mic nahi mila — browser ko mic ki permission do", "No microphone — allow the mic for this site"), true);
    const w = layer(L("🎙 Voice note", "🎙 Voice note"), `
      <div class="chv-rec"><span class="dot rec"></span><b id="vT">0:00</b><span class="sp"></span>
        ${SR ? `<select class="input" id="vL" style="width:auto;height:30px"><option value="hi-IN">Hinglish / हिंदी</option><option value="en-IN">English</option></select>` : ""}</div>
      <textarea class="input" id="vX" rows="4" placeholder="${h(SR ? L("Bolte jao — yahan likha aayega (badal bhi sakte ho)", "Keep talking — the words appear here (you can edit them)") : L("Is browser mein likhna nahi hota — sirf awaaz jayegi", "This browser can't write it out — only the audio goes"))}"></textarea>`,
      `<button class="btn" data-cancel>Cancel</button><button class="btn primary" id="vGo">■ ${h(L("Roko aur bhejo", "Stop and send"))}</button>`);
    if ($1("#vL", w)) $1("#vL", w).value = lang;
    const stopAll = () => { clearInterval(timer); try { sr?.stop(); } catch { /* ok */ } sr = null; if (rec?.state === "recording") rec.stop(); stream?.getTracks().forEach((t) => t.stop()); };
    const obs = new MutationObserver(() => { if (!w.isConnected) { stopAll(); obs.disconnect(); } }); obs.observe(document.body, { childList: true });
    timer = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); $1("#vT", w).textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; if (s >= 300) $1("#vGo", w).click(); }, 500);
    if (stream && window.MediaRecorder) {
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((x) => MediaRecorder.isTypeSupported?.(x)) || "";
      rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data); rec.start(1000);
    }
    const startSR = () => {
      if (!SR) return;
      sr = new SR(); sr.lang = lang; sr.continuous = true; sr.interimResults = true;
      sr.onresult = (e) => { interim = ""; for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) text += e.results[i][0].transcript + " "; else interim += e.results[i][0].transcript; } $1("#vX", w).value = (text + interim).trim(); };
      sr.onend = () => { if (sr && w.isConnected) try { sr.start(); } catch { /* ok */ } };
      try { sr.start(); } catch { /* ok */ }
    };
    startSR();
    $1("#vL", w)?.addEventListener("change", (e) => { lang = e.target.value; const s = sr; sr = null; try { s?.stop(); } catch { /* ok */ } setTimeout(startSR, 250); });
    $1("#vX", w).addEventListener("input", (e) => { text = e.target.value + " "; interim = ""; });
    $1("#vGo", w).onclick = async (e) => {
      e.target.disabled = true;
      const secs = Math.round((Date.now() - t0) / 1000);
      const words = $1("#vX", w).value.trim();
      const got = new Promise((ok) => { if (rec && rec.state === "recording") { rec.onstop = ok; } else ok(); });
      stopAll(); await got;
      const files = chunks.length ? [{ name: `voice_${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.${(rec.mimeType || "").includes("mp4") ? "m4a" : (rec.mimeType || "").includes("ogg") ? "ogg" : "webm"}`, blob: new Blob(chunks, { type: (rec.mimeType || "audio/webm").split(";")[0] }), voice: true }] : [];
      if (!files.length && !words) { w.close(); return; }
      const ok = await send({ text: `🎙 ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}${words ? " — “" + words + "”" : ""}`, files });
      if (ok) w.close(); else e.target.disabled = false;
    };
  }

  // ------------------------------------------------ a chat file → the lead's files / a ticket
  async function fileTo(m, i) {
    const f = m?.files?.[i]; if (!f) return;
    let leadId = v.chat.rec_type === "lead" ? v.chat.rec_id : m.card?.t === "lead" ? m.card.id : null;
    if (!leadId && (v.chat.rec_type || m.card?.t)) {
      const t = v.chat.rec_type || m.card.t, id = v.chat.rec_type ? v.chat.rec_id : m.card.id;
      const tbl = { rfq: "rfqs", quote: "quotations", obf: "obfs" }[t];
      if (tbl) { const { data } = await sb.from(tbl).select("lead_id").eq("id", id).maybeSingle(); leadId = data?.lead_id || null; }
    }
    let lead = null;
    if (leadId) { const { data } = await sb.from("leads").select("id, company").eq("id", leadId).maybeSingle(); lead = data; }
    const w = layer(L("📁 File kahan rakhein", "📁 Where should the file go"), `
      <div class="ch-file"><span class="fi">${fIc(f)}</span><div class="fn"><b>${h(f.name)}</b><small>${kb(f.size)}</small></div></div>
      ${lead ? `<button class="btn" id="ftLead" style="width:100%;margin-top:10px">👤 ${h(L("Lead ki files mein", "Into the lead's files"))}: <b>${h(lead.company)}</b></button>` : ""}
      <label class="lbl" style="margin-top:12px">${h(L("Ya lead dhundo", "Or find a lead"))}</label><input class="input" id="ftQ" placeholder="${h(L("Company ka naam", "Company name"))}"><div id="ftR"></div>
      <label class="lbl" style="margin-top:12px">${h(L("Ya ticket number", "Or a ticket number"))}</label><div class="row"><input class="input" id="ftT" placeholder="TKT-…" style="flex:1"><button class="btn" id="ftTGo">🛠 ${h(L("Ticket mein", "Into the ticket"))}</button></div>`,
      `<button class="btn" data-cancel>Cancel</button>`);
    const blobOf = async () => { await signed([f.path]); const r = await fetch(urlOf(f.path)); if (!r.ok) throw new Error("download " + r.status); return r.blob(); };
    const toLead = async (lid, name) => {
      try {
        const blob = await blobOf(), safe = f.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "file", path = `lead/${lid}/${crypto.randomUUID().slice(0, 8)}-${safe}`;
        const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: f.mime, upsert: false }); if (error) throw error;
        const { error: e2 } = await sb.from("crm_files").insert({ path, name: f.name.slice(0, 200), mime: f.mime, size: blob.size, lead_id: lid, user_id: me(), note: L("Team chat se", "From team chat") }); if (e2) throw e2;
        w.close(); toast(L(`📁 ${name} ki files mein rakh diya`, `📁 Saved to ${name}'s files`));
      } catch (e) { fail(e); }
    };
    $1("#ftLead", w)?.addEventListener("click", () => toLead(lead.id, lead.company));
    let qt; $1("#ftQ", w).oninput = (e) => { clearTimeout(qt); qt = setTimeout(async () => {
      const q = e.target.value.trim(); if (q.length < 2) return ($1("#ftR", w).innerHTML = "");
      const { data } = await sb.from("leads").select("id, company, city").ilike("company", `%${q.replace(/[%_,()]/g, " ")}%`).limit(6);
      $1("#ftR", w).innerHTML = (data || []).map((l) => `<button class="ch-found" data-fl="${l.id}" data-fn="${h(l.company)}"><b>${h(l.company)}</b> <small class="mu">${h(l.city || "")}</small></button>`).join("") || `<div class="mu" style="padding:6px">—</div>`;
      $$1("[data-fl]", w).forEach((b) => b.onclick = () => toLead(+b.dataset.fl, b.dataset.fn));
    }, 250); };
    $1("#ftTGo", w).onclick = async () => {
      const no = $1("#ftT", w).value.trim(); if (!no) return;
      const { data: t } = await sb.from("tickets").select("id, ticket_no").or(/^\d+$/.test(no) ? `id.eq.${no},ticket_no.ilike.%${no}` : `ticket_no.ilike.%${no.replace(/[%_,()]/g, "")}%`).limit(1).maybeSingle();
      if (!t) return toast(L("Ticket nahi mila", "Ticket not found"), true);
      try { const blob = await blobOf(); const { uploadTicketFiles } = await import("./files.js"); const n = await uploadTicketFiles(t.id, [new File([blob], f.name, { type: f.mime })]); if (n) { w.close(); toast(L(`🛠 ${t.ticket_no} mein rakh diya`, `🛠 Saved to ${t.ticket_no}`)); } }
      catch (e) { fail(e); }
    };
  }

  function drawTyping() {
    const el = $1(".ch-typing", root); if (!el) return;
    const now = Date.now(), who = [...v.typing].filter(([, t]) => now - t < 4000).map(([u]) => first(u));
    el.textContent = who.length ? (who.length === 1 ? who[0] + L(" likh rahe hain…", " is typing…") : who.join(", ") + L(" likh rahe hain…", " are typing…")) : "";
  }
  return v;
}

// ---------------------------------------------------------------- new chat: pick people (+ a group name)
function newChat(go) {
  pickPeople({ title: L("Naya chat", "New chat"), group: true, ok: L("Chat shuru karo", "Start chat") }, async (ids, name) => {
    const { data, error } = await sb.rpc("chat_open", { p_users: ids, p_name: name || null });
    if (error) return fail(error);
    await loadList(true); ST.views.forEach((x) => x.drawList?.()); go(data);
  });
}
function pickPeople({ title, skip = [], group = false, ok }, done) {
  const people = (S.team || []).filter((u) => u.active && u.id !== me() && !skip.includes(u.id));
  const w = layer(title, `
    <input class="input" id="ppQ" placeholder="${h(L("Naam dhundo…", "Search a name…"))}">
    <div class="ch-roles">${Object.keys(GROUPS).filter((g) => people.some((u) => u.role === g)).map((g) => `<button class="chip" data-role="${g}">@${g}</button>`).join("")}</div>
    <div class="ch-ppl" id="ppL">${people.map((u) => `<label class="ch-pp" data-n="${h((u.full_name || "").toLowerCase())}"><input type="checkbox" value="${u.id}">${avatar(u, 30)}<span><b>${h(u.full_name)}</b><br><small class="mu">${h(u.designation || u.role || "")} · ${h(lastSeen(u))}</small></span></label>`).join("")}</div>
    ${group ? `<label class="lbl" style="margin-top:10px">${h(L("Group ka naam (2+ log ho to optional)", "Group name (optional, for 2+ people)"))}</label><input class="input" id="ppName" maxlength="80" placeholder="${h(L("Khali = sirf tagged chat", "Empty = a private tagged chat"))}">
      <p class="mu" style="font-size:12px;margin:6px 0 0">👁 ${h(L("Sirf chune hue log is chat ko dekh sakenge.", "Only the people you pick can see this chat."))}</p>` : ""}`,
    `<span class="mu" id="ppN"></span><span class="sp" style="flex:1"></span><button class="btn" data-cancel>Cancel</button><button class="btn primary" id="ppGo" disabled>${h(ok)}</button>`);
  paintAvatars(w);
  const sel = () => $$1("#ppL input:checked", w).map((x) => x.value);
  const upd = () => { const n = sel().length; $1("#ppGo", w).disabled = !n; $1("#ppN", w).textContent = n ? `${n} ${L("chune", "picked")}` : ""; };
  $1("#ppL", w).onchange = upd;
  $1("#ppQ", w).oninput = (e) => { const q = e.target.value.toLowerCase(); $$1("[data-n]", w).forEach((r) => { r.hidden = !r.dataset.n.includes(q); }); };
  $$1("[data-role]", w).forEach((b) => b.onclick = () => { people.filter((u) => u.role === b.dataset.role).forEach((u) => { const c = $1(`#ppL input[value="${u.id}"]`, w); if (c) c.checked = true; }); upd(); });
  $1("#ppGo", w).onclick = () => { const ids = sel(); const name = $1("#ppName", w)?.value.trim(); w.close(); done(ids, name); };
}

// ---------------------------------------------------------------- small helpers
function localInput(d) { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60e3); return z.toISOString().slice(0, 16); }
async function download(f) {
  if (!f) return;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(f.path, 600, { download: f.name });
  if (error || !data?.signedUrl) return toast(L("File nahi khuli", "Couldn't open the file"), true);
  const a = document.createElement("a"); a.href = data.signedUrl; a.target = "_blank"; a.rel = "noopener"; document.body.append(a); a.click(); a.remove();
}
function lightbox(url, alt) {
  const w = document.createElement("div"); w.className = "chx-layer lb";
  w.innerHTML = `<div class="chx-scrim"></div><img src="${h(url)}" alt="${h(alt)}"><button class="btn icon" aria-label="Close">${ic("x")}</button>`;
  const close = () => { w.remove(); removeEventListener("keydown", key, true); };
  const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  w.onclick = close; addEventListener("keydown", key, true); document.body.append(w);
}
async function toJpeg(file, max = 1600, q = 0.72, bw = false) {
  const bmp = await createImageBitmap(file); const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
  const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height);
  if (bw) { const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data; for (let i = 0; i < p.length; i += 4) { const y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; const x = y > 150 ? 255 : y < 90 ? 0 : (y - 90) * 4.25; p[i] = p[i + 1] = p[i + 2] = x; } g.putImageData(d, 0, 0); }
  const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", q)); return { blob, w: cv.width, h: cv.height, size: blob.size };
}
// photos → one A4 PDF: each photo is a JPEG page (written by hand, no library)
function jpegsToPdf(list) {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const put = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put("\nendobj\n"); };
  put("%PDF-1.4\n");
  const n = list.length, pages = list.map((_, i) => 3 + i * 3);
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Kids [${pages.map((p) => p + " 0 R").join(" ")}] /Count ${n} >>`));
  for (let i = 0; i < n; i++) {
    const { w, h: hh, bytes } = list[i], pg = 3 + i * 3, ct = pg + 1, im = pg + 2;
    const s = Math.min(555 / w, 802 / hh), dw = (w * s).toFixed(2), dh = (hh * s).toFixed(2), x = ((595 - w * s) / 2).toFixed(2), y = ((842 - hh * s) / 2).toFixed(2);
    const cs = `q ${dw} 0 0 ${dh} ${x} ${y} cm /Im${i} Do Q`;
    obj(pg, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${ct} 0 R >>`));
    obj(ct, () => put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(im, () => { put(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${hh} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`); put(bytes); put("\nendstream"); });
  }
  const xref = len, total = 3 + n * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n` + Array.from({ length: total - 1 }, (_, i) => String(offs[i + 1]).padStart(10, "0") + " 00000 n \n").join(""));
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}
