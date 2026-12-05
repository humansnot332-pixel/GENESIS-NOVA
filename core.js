// =====================================================================
//  Genesis CRM — core: Supabase client, state, helpers, UI primitives
// =====================================================================
import { CONFIG } from "./config.js";
import { L, isEn } from "./i18n.js";
export { L, isEn };

if (!window.supabase) throw new Error("supabase-js failed to load");
// every successful delete / bulk change the user makes is announced, so the app can offer "↩ Undo"
const UNDO_TABLES = /\/rest\/v1\/(leads|rfqs|quotations|products|renewals|orders|invoices|payments|tickets|tasks|message_templates|email_messages|announcements)\?/;
const UNDO_RPC = /\/rest\/v1\/rpc\/(merge_leads|assign_leads|undo_import)\b/;
// look-ups sent as POST: they are not "my change", so they must not hide a teammate's live update
const READ_RPC = /\/rest\/v1\/rpc\/(mail_status|dashboard_stats|calls_report|stale_locks|recent_changes|public_branding|product_costs|lock_bans|lead_quality|lead_cities|heartbeat|find_duplicates|dup_groups|lead_dupes|rfq_dupes|customer_sales|email_report|daily_report|banner_team_status|badge_counts)\b/;
// server / internet trouble: a read is tried again (twice, after 1.2 s and 3 s) before it fails; a write is never
// repeated (it could land twice). Every failure / recovery is announced ("crm:net") → the app shows a banner.
const NET = { down: false, since: 0 };
export const netDown = () => NET.down;
function netState(down) {
  if (NET.down === down) return;
  NET.down = down; NET.since = Date.now();
  dispatchEvent(new CustomEvent("crm:net", { detail: { down } }));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function netFetch(input, init) {
  const url = typeof input === "string" ? input : input.url, m = String(init.method || "GET").toUpperCase();
  const safe = m === "GET" || m === "HEAD" || READ_RPC.test(url);
  const api = /\/(rest|auth|functions|storage)\/v1\//.test(url) && !/\/auth\/v1\/(token|logout)/.test(url);
  for (let n = 0; ; n++) {
    try {
      const res = await fetch(input, init);
      if (api && res.status >= 502 && res.status <= 504 && safe && n < 2) { await sleep(n ? 3000 : 1200); continue; }
      if (api) netState(res.status >= 502 && res.status <= 504);
      return res;
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      if (api) netState(true);
      if (!safe || n >= 2) throw e;
      await sleep(n ? 3000 : 1200);
    }
  }
}
async function crmFetch(input, init = {}) {
  const res = await netFetch(input, init);
  try {
    const url = typeof input === "string" ? input : input.url, m = String(init.method || "GET").toUpperCase();
    if (m !== "GET" && m !== "HEAD" && /\/rest\/v1\//.test(url) && !READ_RPC.test(url)) window.__crmWriteAt = Date.now();
    if (res.ok && ((m === "DELETE" && UNDO_TABLES.test(url)) || (m === "POST" && UNDO_RPC.test(url))))
      dispatchEvent(new CustomEvent("crm:undoable", { detail: { kind: m === "DELETE" ? "delete" : (url.match(UNDO_RPC) || [])[1] } }));
  } catch { /* never break a request */ }
  return res;
}
export const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: window.sessionStorage },
  global: { fetch: crmFetch },
});

// ---------- global state ----------
export const S = {
  session: null, me: null, team: [], teamById: new Map(), settings: {}, announcement: null,
  route: "dashboard", params: {},
};

// ---------- constants ----------
export const STATUSES = [
  ["new", "New", ""], ["contacted", "Contacted", "info"], ["interested", "Interested", "acc"],
  ["quote_sent", "Quote sent", "info"], ["demo", "Demo / Meeting", "info"], ["negotiation", "Negotiation", "warn"],
  ["won", "Won", "good"], ["lost", "Lost", "bad"], ["junk", "Junk", "bad"],
];
export const STATUS = Object.fromEntries(STATUSES.map(([k, l, c]) => [k, { l, c }]));
export const OPEN_STATUSES = ["new", "contacted", "interested", "quote_sent", "demo", "negotiation"];
export const CATEGORIES = ["Design software", "Security", "IT Hardware", "Networking & CCTV"];
export const RFQ_STATUSES = [["new", "New", "info"], ["in_progress", "In progress", "acc"], ["quoted", "Quoted", "info"], ["negotiating", "Negotiating", "warn"], ["won", "Won", "good"], ["lost", "Lost", "bad"]];
export const RFQ_STATUS = Object.fromEntries(RFQ_STATUSES.map(([k, l, c]) => [k, { l, c }]));
export const ROLES = [["admin", "Admin"], ["manager", "Manager"], ["sales", "Sales Executive"], ["telecaller", "Telecaller"], ["presales", "Presales / Tech"], ["backend", "Backend (operations)"], ["hr", "HR"]];
export const ROLE = Object.fromEntries(ROLES);
// top posts: they work with full Admin rights (the security rules know only the roles above); the post is the designation
export const POSTS = { director: "Director", it_head: "IT Head" };
export const ROLE_OPTS = [...ROLES, ["director", "Director (Admin access)"], ["it_head", "IT Head (Admin access)"]];
export const postOf = (u) => (u?.role === "admin" ? Object.keys(POSTS).find((k) => POSTS[k] === u.designation) || null : null);
// animated (GIF) profile photo: Admins only: the IT Head and the Director always, other Admins when switched on
export const canAnim = (u) => u?.role === "admin" && (["Director", "IT Head"].includes(u.designation) || !!u.anim_avatar);
export const roleLabel = (u) => (postOf(u) ? POSTS[postOf(u)] : ROLE[u?.role] || "");
export const SOURCES = { manual: "Manual", import: "CSV import", legacy: "Old desk", google_places: "Auto · Google", osm: "Auto · OpenStreetMap", overture: "Auto · Overture Maps", indiamart: "IndiaMART", webform: "Website", webhook: "Webhook", website: "Website",
  erp: "ERP (ant.myerp)", email: "Email", tradeindia: "TradeIndia", justdial: "JustDial", exportersindia: "ExportersIndia", sulekha: "Sulekha" };

// call outcomes → [label, tone, new lead status | null, auto follow-up in hours | null]
export const OUTCOMES = [
  ["no_answer", "Uthaya nahi", "", null, 24], ["busy", "Busy, baad mein", "", null, 3],
  ["not_interested", "Interested nahi", "bad", "lost", null], ["wrong_number", "Galat number", "bad", "junk", null],
  ["interested", "Interested hai", "good", "interested", 48], ["quote", "Quote bheja", "", "quote_sent", 72],
  ["demo", "Demo / meeting fix", "", "demo", 24], ["won", "Deal ho gayi 🎉", "good", "won", null],
];
export const OUTCOME = Object.fromEntries(OUTCOMES.map((o) => [o[0], o]));

// ---------- role helpers ----------
export const isAdmin = () => S.me?.role === "admin";
export const isMgr = () => ["admin", "manager"].includes(S.me?.role);

// ---------- formatting / escaping ----------
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const h = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
export const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
export const inrShort = (n) => {
  n = Number(n || 0);
  if (n >= 1e7) return "₹" + (n / 1e7).toFixed(n >= 1e8 ? 0 : 1) + " Cr";
  if (n >= 1e5) return "₹" + (n / 1e5).toFixed(n >= 1e6 ? 0 : 1) + " L";
  return inr(n);
};
export const num = (n) => Number(n || 0).toLocaleString("en-IN");
export const initials = (s) => String(s || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
export function ago(t) {
  if (!t) return "—";
  const s = (Date.now() - new Date(t).getTime()) / 1000, f = s < 0, a = Math.abs(s);
  if (isEn()) {
    const n = a < 3600 ? Math.round(a / 60) : a < 86400 ? Math.round(a / 3600) : Math.round(a / 86400);
    const u = a < 3600 ? "min" : a < 86400 ? (n === 1 ? "hour" : "hours") : (n === 1 ? "day" : "days");
    return a < 60 ? "just now" : f ? `in ${n} ${u}` : `${n} ${u} ago`;
  }
  const v = a < 60 ? "abhi" : a < 3600 ? Math.round(a / 60) + " min" : a < 86400 ? Math.round(a / 3600) + " ghante" : Math.round(a / 86400) + " din";
  return a < 60 ? v : f ? v + " mein" : v + " pehle";
}
// dates never break inside ("14 Nov 2026" stays on one line in narrow table cells); a plain "YYYY-MM-DD" is that local day;
// date + time shows the year when it is not this year (old ERP history read "12 Mar, 10:30 am" with no year)
export const nbsp = (s) => String(s).replace(/ /g, "\u00a0");
const asDate = (t) => new Date(typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t + "T00:00:00" : t);
export const dt = (t) => {
  if (!t) return "—"; const d = asDate(t); if (isNaN(d)) return "—";
  return nbsp(d.toLocaleString("en-IN", { day: "2-digit", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}), hour: "2-digit", minute: "2-digit" })).replace(/,\u00a0/, ", ");
};
export const dOnly = (t) => { if (!t) return "—"; const d = asDate(t); return isNaN(d) ? "—" : nbsp(d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })); };
export const telHref = (p) => { const d = String(p || "").replace(/[^\d+]/g, ""); return d ? "tel:" + d : ""; };
export const waHref = (p, text = "") => {
  let d = String(p || "").replace(/\D/g, "");
  if (d.length === 10) d = "91" + d; else if (d.length === 11 && d[0] === "0") d = "91" + d.slice(1);
  return d.length >= 11 ? `https://wa.me/${d}${text ? "?text=" + encodeURIComponent(text) : ""}` : "";
};
export const isMobile = (p) => /^[6-9]\d{9}$/.test(String(p || "").replace(/\D/g, "").slice(-10));
export const statusBadge = (s) => `<span class="badge ${STATUS[s]?.c || ""}">${h(STATUS[s]?.l || s)}</span>`;
export const rfqBadge = (s) => `<span class="badge ${RFQ_STATUS[s]?.c || ""}">${h(RFQ_STATUS[s]?.l || s)}</span>`;
export const userName = (id) => S.teamById.get(id)?.full_name || (id ? "—" : "Unassigned");
export const online = (u) => u?.last_seen && Date.now() - new Date(u.last_seen).getTime() < 3 * 60e3;
export function followBadge(t) {
  if (!t) return "";
  const at = new Date(t), now = new Date(), d = at.getTime() - now.getTime();
  if (d < 0) return `<span class="badge bad">Overdue · ${h(ago(t))}</span>`;
  // "Aaj" only for today's date (a call tomorrow at 10 used to say "Aaj · 10:00 am")
  const time = at.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }), tmr = new Date(now); tmr.setDate(now.getDate() + 1);
  if (at.toDateString() === now.toDateString()) return `<span class="badge warn">${L("Aaj", "Today")} · ${time}</span>`;
  if (at.toDateString() === tmr.toDateString()) return `<span class="badge">${L("Kal", "Tomorrow")} · ${time}</span>`;
  return `<span class="badge">${h(dt(t))}</span>`;
}
export const toLocalInput = (t) => {
  if (!t) return "";
  const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

// ---------- icons (inline SVG, stroke = currentColor) ----------
const P = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  edit: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  userPlus: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6",
  zap: "M13 2 3 14h9l-1 8 10-12h-9l1-8z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  kanban: "M3 3h6v18H3zM10 3h5v12h-5zM16 3h5v8h-5z",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z",
  check: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8",
  chart: "M3 3v18h18M7 16v-5M12 16V8M17 16v-8",
  bot: "M12 8V4H8M4 12a8 8 0 0 1 8-4 8 8 0 0 1 8 4v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9 13v2M15 13v2",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  plus: "M12 5v14M5 12h14", x: "M18 6 6 18M6 6l12 12",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  menu: "M3 12h18M3 6h18M3 18h18", logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  mail: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 6l-10 7L2 6",
  wa: "M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.5A8.4 8.4 0 1 1 21 11.5z",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  play: "M5 3l14 9-14 9z", refresh: "M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15",
  calendar: "M3 4h18v18H3zM16 2v4M8 2v4M3 10h18", copy: "M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  print: "M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z",
  next: "M5 12h14M12 5l7 7-7 7",
  history: "M3 12a9 9 0 1 0 2.64-6.36L3 8.3M3 3.5V8.3h4.8M12 7.5V12l3.2 2",
  rupee: "M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10",
  tool: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z",
  tag: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  key: "m15.5 7.5 3 3L22 7l-3-3M21 2l-9.6 9.6M2 15.5a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0", swap: "M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4", power: "M12 2v10M18.4 6.6a9 9 0 1 1-12.8 0",
  folder: "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z",
  briefcase: "M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16",
  merge: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9", trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
};
export const ic = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n] || ""}"/></svg>`;

// ---------- toast ----------
export function toast(msg, bad = false, ms = 0) {
  let w = document.querySelector(".toasts");
  if (!w) { w = document.createElement("div"); w.className = "toasts"; w.setAttribute("role", "status"); document.body.append(w); }
  const t = document.createElement("div");
  t.className = "toast" + (bad ? " bad" : ""); t.textContent = msg; w.append(t);
  setTimeout(() => t.remove(), ms || (bad ? 5200 : 3200));
}
// toast with one action button (e.g. "↩ Undo"); stays a bit longer so it can be clicked
export function toastAction(msg, label, fn, ms = 8000) {
  let w = document.querySelector(".toasts");
  if (!w) { w = document.createElement("div"); w.className = "toasts"; w.setAttribute("role", "status"); document.body.append(w); }
  const t = document.createElement("div"); t.className = "toast act";
  const s = document.createElement("span"); s.textContent = msg;
  const b = document.createElement("button"); b.type = "button"; b.textContent = label;
  b.onclick = () => { t.remove(); fn(); };
  t.append(s, b); w.append(t);
  setTimeout(() => t.remove(), ms);
}
export const fail = (e) => { console.error(e); toast(friendly(e), true); };
export function friendly(e) {
  const m = String(e?.message || e || "Error");
  if (/duplicate key.*phone/i.test(m)) return "Ye phone number pehle se kisi lead mein hai";
  if (/row-level security|permission denied/i.test(m)) return "Aapko ye karne ki permission nahi hai";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Internet / server se connect nahi ho paya";
  if (/PGRST116|0 rows|multiple \(or no\) rows/i.test(m)) return "Ye record ab aapke paas locked nahi hai (ya mila nahi) — refresh karo";
  if (/Lock badalne/i.test(m)) return m;
  if (/QLOCK: /.test(m)) return isEn() ? "This quotation has gone to the customer and can't be changed — press \"↻ Revise\" to make a new version." : m.replace(/^.*QLOCK: /, "");
  return m.length > 160 ? m.slice(0, 160) + "…" : m;
}

// ---------- modal ----------
export function modal({ title, body, foot = "", wide = false, onMount }) {
  closeModal();
  const scrim = document.createElement("div"); scrim.className = "scrim m"; scrim.dataset.modal = "1";
  const m = document.createElement("div"); m.className = "modal" + (wide ? " wide" : ""); m.dataset.modal = "1";
  m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-label", title);
  m.innerHTML = `<div class="modal-h"><h3>${h(title)}</h3><button class="btn ghost icon right" data-close aria-label="Close">${ic("x")}</button></div><div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ""}`;
  scrim.onclick = closeModal;
  m.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) closeModal(); });
  document.body.append(scrim, m);
  const f = m.querySelector("input:not([type=hidden]),select,textarea"); f?.focus();
  onMount?.(m);
  return m;
}
export const closeModal = () => document.querySelectorAll("[data-modal]").forEach((n) => n.remove());

// "Are you sure?" — opens ON TOP of whatever is open (the window behind stays as it is), always answers:
// Esc / Cancel / click outside = no, Enter / the button = yes. opt: { danger, title, icon, cancel }
export function confirmBox(text, okLabel = L("Haan, karo", "Yes, do it"), opt = {}) {
  return new Promise((res) => {
    const back = document.activeElement;
    const w = document.createElement("div"); w.className = "cfm-layer";
    w.innerHTML = `<div class="cfm-scrim"></div><div class="cfm" role="alertdialog" aria-modal="true" aria-labelledby="cfmT" aria-describedby="cfmD">
      <div class="cfm-ic ${opt.danger ? "bad" : ""}" aria-hidden="true">${opt.icon || (opt.danger ? "⚠️" : "❔")}</div>
      <div class="cfm-t" id="cfmT">${h(opt.title || L("Pakka?", "Are you sure?"))}</div><p id="cfmD">${h(text)}</p>
      <div class="cfm-f"><button type="button" class="btn" data-no>${h(opt.cancel || L("Nahi", "Cancel"))}</button><button type="button" class="btn ${opt.danger ? "cfm-bad" : "primary"}" data-yes>${h(okLabel)}</button></div></div>`;
    let over = false;
    const end = (v) => {
      if (over) return; over = true;
      removeEventListener("keydown", key, true);
      w.classList.add("out"); setTimeout(() => w.remove(), 170);
      if (back && back.isConnected) back.focus?.({ preventScroll: true });
      res(v);
    };
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); end(false); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); end(!e.target.closest?.("[data-no]")); }
      else if (e.key === "Tab") { const b = [...w.querySelectorAll("button")], i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus(); }
    };
    addEventListener("keydown", key, true);
    w.querySelector(".cfm-scrim").onclick = () => end(false);
    w.querySelector("[data-no]").onclick = () => end(false);
    w.querySelector("[data-yes]").onclick = () => end(true);
    document.body.append(w); w.querySelector("[data-yes]").focus();
  });
}

// read a form into an object (empty strings → null)
export function formData(root) {
  const o = {};
  root.querySelectorAll("[name]").forEach((el) => {
    if (el.type === "checkbox") { if (el.dataset.multi) (o[el.name] ||= []), el.checked && o[el.name].push(el.value); else o[el.name] = el.checked; }
    else o[el.name] = el.value.trim() === "" ? null : el.value.trim();
  });
  return o;
}

// busy button helper
export async function busy(btn, fn) {
  if (btn) { btn.disabled = true; btn.dataset.l = btn.innerHTML; btn.innerHTML = "…"; }
  try { return await fn(); } catch (e) { fail(e); } finally { if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.l; } }
}

// ---------- CSV ----------
export function toCSV(rows, cols) {
  const q = (v) => {
    let s = Array.isArray(v) ? v.join("; ") : String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula injection guard
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return "﻿" + [cols.map((c) => q(c[1])).join(","), ...rows.map((r) => cols.map((c) => q(typeof c[0] === "function" ? c[0](r) : r[c[0]])).join(","))].join("\n");
}
export function download(name, text, type = "text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function parseCSV(t) {
  t = t.replace(/^﻿/, "");
  const rows = [], n = t.length; let row = [], f = "", q = false;
  for (let i = 0; i < n; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

// ---------- edge function call ----------
export async function callFn(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return data;
}

// ---------- team cache ----------
export async function loadTeam() {
  const [{ data, error }, { data: teams }] = await Promise.all([
    sb.from("profiles").select("id, email, full_name, role, active, daily_target, categories, last_seen, created_at, pages, designation, team_id, phone, whatsapp, birthday, location, about, avatar_at, anim_avatar, reports_to, hod_id, joined_on, welcome_note").order("full_name"),
    sb.from("teams").select("id, name, categories, manager_id").order("name")]);
  if (error) throw error;
  S.team = data || [];
  S.teamById = new Map(S.team.map((u) => [u.id, u]));
  S.teams = teams || []; S.teamsById = new Map(S.teams.map((t) => [t.id, t]));
}
// a team Manager (role manager + a team) works only with his own people; Admins / team-less Managers with everyone
export const teamMgr = () => S.me?.role === "manager" && !!S.me?.team_id;
export const assignable = () => S.team.filter((u) => u.active && (!teamMgr() || u.team_id === S.me.team_id));

// =====================================================================
//  Cross-module hooks (main.js fills these; comms.js calls them)
// =====================================================================
export const HOOK = { openLead: null, softRefresh: () => {}, refreshBadges: () => {}, openRfq: null, go: (l) => { location.hash = l; } };

// ---------- locks ----------
export function lockOf(row) {
  const free = !row?.owner_id || (row.lock_until && new Date(row.lock_until).getTime() < Date.now());
  const mine = !free && row.owner_id === S.me?.id;
  return { free, mine, other: !free && !mine, holder: free ? null : userName(row.owner_id), until: row?.lock_until };
}
export const canWork = (row) => isMgr() || lockOf(row).mine;
export function lockBadge(row) {
  const k = lockOf(row);
  if (k.free) return `<span class="badge">🔓 Free</span>`;
  if (k.mine) return `<span class="badge acc">🔒 Aap</span>`;
  return `<span class="badge warn" title="Lock: ${h(k.holder)}">🔒 ${h(k.holder)}</span>`;
}
export async function claim(entity, id) {
  const { data, error } = await sb.rpc("claim", { p_entity: entity, p_id: id });
  if (error) throw error;
  return data || { ok: false };
}
export function claimFailMsg(r) {
  if (r.reason === "team") return L(`🏷 Ye “${r.category}” ka lead hai — aapki team ka nahi. Apni team ke leads lo.`, `🏷 This is a “${r.category}” lead — not your team's. Take your team's leads.`);
  if (r.reason === "limit") return L(`Aapke paas already ${r.limit} active locks hain — pehle kuch release karo`, `You already hold ${r.limit} active locks — release some first`);
  if (r.reason === "locked") return L(`🔒 ${r.holder_name || "Koi aur"} is pe kaam kar raha hai (till ${dt(r.until)})`, `🔒 ${r.holder_name || "Someone"} is working on this (until ${dt(r.until)})`);
  if (r.reason === "cooldown") return L(`🚫 Is lead pe aapke chances khatam ho gaye — ${dt(r.until)} ke baad hi dobara le sakte ho. Zaroori hai to Admin se bolo, wo reset kar sakta hai.`,
    `🚫 You've used up your chances on this lead — you can take it again after ${dt(r.until)}. If you need it, ask your Admin to reset it.`);
  if (r.reason === "company") return L(`🏢 Is company ka lead "${r.company}" ${r.holder_name || "kisi aur"} ke paas hai — ek customer, ek hi banda. Unse access maango.`,
    `🏢 "${r.company}" (same company) is with ${r.holder_name || "someone else"} — one customer, one person. Ask them for access.`);
  return L("Lock nahi mil paya", "Couldn't lock it");
}
// success line after a claim: linked same-company leads + near-limit warning
export function claimOkMsg(r, what = "Lead") {
  let m = L(`🔒 ${what} aapke naam lock ho gaya`, `🔒 ${what} locked to you`);
  if (r.linked) m += L(` · +${r.linked} same company lead bhi aapke`, ` · +${r.linked} same-company lead(s) too`);
  if (r.limit && r.count >= r.limit * 0.9) m += L(` · ⚠️ ${r.count}/${r.limit} locks — purane khatam / release karo`, ` · ⚠️ ${r.count}/${r.limit} locks — finish or release old ones`);
  return m;
}
const LH_TXT = {
  created: ["ne lead banaya", "created it"], claim: ["ne lock liya", "locked it"], assign: ["→ assign kiya", "→ assigned"], company: ["ko mila (same company)", "got it (same company)"],
  release: ["ne chhoda", "released it"], manager: ["ne lock hataya", "force-released it"], expire: ["Lock khatam — kaam nahi hua", "Lock ran out — no work done"],
  stale: ["ne stale lock hataya", "removed a stale lock"], handover: ["Handover", "Handover"], request: ["Request approve → ", "Request approved → "],
  speed: ["⚡ 15-min rule → ", "⚡ 15-min rule → "], undo: ["Undo", "Undo"], system: ["System → ", "System → "],
};
// lock history list (lead drawer / RFQ form)
export function lockHistoryHtml(rows) {
  if (!rows?.length) return `<div class="mu" style="padding:8px 0">${L("Abhi koi history nahi", "No history yet")}</div>`;
  const nm = (id) => (id ? userName(id) : L("Free pool", "Free pool"));
  return `<ul class="timeline">${rows.map((x) => {
    const t = LH_TXT[x.why] || [x.why, x.why], w = isEn() ? t[1] : t[0];
    let line;
    if (x.why === "expire") line = `${w} · ${h(nm(x.from_user))} → ${L("pool", "pool")}`;
    else if (["release", "manager", "stale"].includes(x.why)) line = `<b>${h(nm(x.by_user || x.from_user))}</b> ${w}${x.why !== "release" ? ` (${h(nm(x.from_user))})` : ""}`;
    else if (x.why === "assign") line = `<b>${h(nm(x.by_user))}</b> ${w} <b>${h(nm(x.to_user))}</b>`;
    else if (["handover", "undo"].includes(x.why)) line = `${w}: ${h(nm(x.from_user))} → <b>${h(nm(x.to_user))}</b>`;
    else if (["request", "speed", "system"].includes(x.why)) line = `${w}<b>${h(nm(x.to_user))}</b>${x.from_user ? ` (${L("pehle", "was")} ${h(nm(x.from_user))})` : ""}`;
    else line = `<b>${h(nm(x.to_user))}</b> ${w}`;
    return `<li><span class="ic">${x.to_user ? "🔒" : "🔓"}</span><div><div>${line}${x.reason ? ` — “${h(x.reason)}”` : ""}</div><div class="t">${h(dt(x.at))}</div></div></li>`;
  }).join("")}</ul>`;
}
export const maskPhone = (p) => { const s = String(p || ""); const d = s.replace(/\D/g, ""); return d.length < 6 ? "•••" : s.slice(0, 7) + " ••• " + d.slice(-3); };
export const maskEmail = (e) => { const [a, b] = String(e || "").split("@"); return b ? a.slice(0, 1) + "•••@" + b : "•••"; };

// ---------- template variables ----------
export function tplContext({ lead, rfq } = {}) {
  const co = S.settings.company || {};
  const products = rfq?.product || (lead?.products || []).slice(0, 3).join(", ");
  return {
    company: rfq?.company || lead?.company || "",
    contact_name: rfq?.contact || lead?.contact_name || "",
    city: rfq?.city || lead?.city || "",
    area: lead?.area || "",
    product: products || "",
    rfq_no: rfq?.rfq_no || "",
    qty_text: rfq?.qty ? ` (Qty: ${rfq.qty})` : "",
    category: lead?.category || "",
    my_name: S.me?.full_name || "",
    my_first_name: (S.me?.full_name || "").split(" ")[0],
    my_designation: S.me?.designation || ROLE[S.me?.role] || "",
    my_email: S.me?.email || "",
    my_phone: S.me?.phone || "",
    company_name: co.name || "",
    our_website: co.website || "www.genesisinfoserve.com",
    today: new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
  };
}
export const TPL_VARS = ["company", "contact_name", "city", "product", "rfq_no", "qty_text", "my_name", "my_designation", "my_email", "my_phone", "our_website", "today", "quote_link", "quote_no", "due_date", "invoice_no", "amount_due"];
export function fillTemplate(text, ctx) {
  return String(text || "").replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (_, k, fb) => {
    const v = ctx[k.toLowerCase()];
    return v != null && String(v).trim() !== "" ? String(v) : (fb ?? "");
  }).replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n");
}

// **bold** → Unicode sans-serif bold (works inside plain-text compose links)
const boldChar = (c) => {
  const x = c.codePointAt(0);
  if (x >= 65 && x <= 90) return String.fromCodePoint(0x1d5d4 + x - 65);
  if (x >= 97 && x <= 122) return String.fromCodePoint(0x1d5ee + x - 97);
  if (x >= 48 && x <= 57) return String.fromCodePoint(0x1d7ec + x - 48);
  return c;
};
export const mdToPlain = (t) => String(t || "").replace(/\*\*([^*\n]+)\*\*/g, (_, s) => [...s].map(boldChar).join(""));
export const mdStrip = (t) => String(t || "").replace(/\*\*([^*\n]+)\*\*/g, "$1");
export function mdToHtml(t) {
  return h(t).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/(https?:\/\/[^\s<]+|www\.[^\s<]+\.[a-z]{2,}[^\s<]*)/gi, (u) => `<a href="${u.startsWith("http") ? u : "https://" + u}">${u}</a>`)
    .replace(/\n/g, "<br>");
}
// WhatsApp uses *bold*
export const mdToWhatsApp = (t) => String(t || "").replace(/\*\*([^*\n]+)\*\*/g, "*$1*");

// ---------- compose links ----------
const enc = encodeURIComponent;
export function composeUrl(provider, { to = "", cc = "", bcc = "", subject = "", body = "" }) {
  const qp = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${enc(v)}`).join("&");
  if (provider === "gmail") return "https://mail.google.com/mail/?view=cm&fs=1&tf=1&" + qp({ authuser: S.me?.email, to, cc, bcc, su: subject, body });
  if (provider === "outlook") return "https://outlook.office.com/mail/deeplink/compose?" + qp({ to, cc, bcc, subject, body });
  return "mailto:" + String(to).split(/[,;]\s*/).filter(Boolean).map(enc).join(",") + "?" + qp({ cc, bcc, subject, body });
}
export const URL_LIMIT = { gmail: 7000, outlook: 7000, mailto: 1800 };
export function waUrl(phone, text, web = false) {
  let d = String(phone || "").replace(/\D/g, "");
  if (d.length === 10) d = "91" + d; else if (d.length === 11 && d[0] === "0") d = "91" + d.slice(1);
  return web ? `https://web.whatsapp.com/send?phone=${d}&text=${enc(text)}` : `https://wa.me/${d}?text=${enc(text)}`;
}
export function openTab(url) {
  const w = window.open(url, "_blank");
  if (w) { try { w.opener = null; } catch { /* ignore */ } return true; }
  return false;
}
// ---------- company email banner (Geninfo) under every mail ----------
// Admin sets it in Company settings → Email banner (settings key "email_banner"); default = the file shipped with the app.
export const bannerCfg = () => {
  const v = S.settings?.email_banner || {}, a = (v.list || []).find((b) => b.id === v.active);
  return { ...v, on: v.on !== false, url: a?.url || v.url || null, link: a?.link || v.link || S.settings?.company?.website_url || "https://www.genesisinfoserve.com", name: a?.name || "" };
};
export const bannerUrl = () => bannerCfg().url || new URL("email-banner.png", location.href.split("#")[0]).href;
export const bannerOn = () => bannerCfg().on !== false;
export const bannerHtml = (src) => `<a href="${h(bannerCfg().link || "#")}" target="_blank" rel="noopener noreferrer"><img src="${h(src || bannerUrl())}" alt="Geninfo — Genesis Infoserve" width="600" style="display:block;width:600px;max-width:100%;height:auto;border:0;border-radius:4px"></a>`;
// ---------- the whole mail as HTML: message + a styled signature + the banner on its own row ----------
// Tables + inline styles only: Outlook desktop ignores display:block on images and most CSS, so the banner sits in
// its own table row (it used to land on the same line as the phone number).
const MAIL_FONT = "'Segoe UI',Calibri,Arial,Helvetica,sans-serif";
const SIG_HEAD = /(^|\n)[ \t>*_]*((?:(?:best|warm|kind|with\s+best)\s+regards|thanks\s*(?:&|and)\s*regards|regards|thanks|thank\s+you|sincerely|yours\s+(?:sincerely|truly|faithfully))[ \t]*[,.!]?)[ \t*_]*(?=\n|$)/gi;
function splitSig(md) {
  const t = String(md || "").replace(/\s+$/, ""); let at = -1, head = "";
  for (const m of t.matchAll(SIG_HEAD)) if (t.length - m.index <= 600) { at = m.index + m[1].length; head = m[2]; break; }
  if (at < 0) return { body: t, head: "", lines: [] };
  const rest = t.slice(at).split("\n").slice(1).map((x) => x.trim()).filter(Boolean);
  return { body: t.slice(0, at).replace(/\s+$/, ""), head, lines: rest.slice(0, 12) };
}
const sigLink = (u, label) => `<a href="${h(u)}" style="color:#1d4ed8;text-decoration:none">${h(label)}</a>`;
function sigContact(line) {
  const em = line.match(/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i), d = line.replace(/[^\d+]/g, "");
  if (em) return sigLink("mailto:" + line, line);
  if (/^[+\d][\d\s().-]{8,}$/.test(line) && d.replace(/\D/g, "").length >= 10) return sigLink("tel:" + d, line);
  if (/^(https?:\/\/|www\.)\S+$/i.test(line)) return sigLink(line.startsWith("http") ? line : "https://" + line, line.replace(/^https?:\/\//, ""));
  return null;
}
// 6 looks — every one is tables + inline styles + bgcolor fallbacks (Outlook desktop ignores gradients / radius / animation;
// it then shows the flat colour, and the first frame of a GIF)
// [key, name, one line] — the keys are stored in profiles.sig_style (migration 129), the names are only labels
export const SIG_STYLES = [
  ["simple", "Classic", "Clean text with a red accent line"],
  ["cool", "Midnight", "Dark card with your initials"],
  ["crazy", "Spectrum", "Bold name between colour stripes"],
  ["mind", "Aurora", "Gradient header with contact buttons"],
  ["animated", "Motion", "Subtle animated accent"],
  ["woww", "Premium", "Gold-framed card"],
];
const sigAsset = (f) => new URL(f, location.href.split("#")[0]).href;
const T = (inner, css = "") => `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:separate;${css}">${inner}</table>`;
export function sigHtml(head, lines, style = "simple") {
  if (!head && !lines.length) return "";
  const contacts = [], text = [];
  for (const l of lines) { const c = sigContact(l); if (c) contacts.push({ l, c }); else text.push(l); }
  const [name0, ...more] = text, name = name0 || "";
  const isCo = (x) => /\b(pvt|private|ltd|limited|llp|inc|infoserve)\b/i.test(x);
  const co = more.filter(isCo), desig = more.filter((x) => !isCo(x));
  const row = (html, css) => `<tr><td style="padding:0;font-family:${MAIL_FONT};${css}">${html}</td></tr>`;
  const link = (x, color, extra = "") => x.c.replace('style="color:#1d4ed8;text-decoration:none"', `style="color:${color};text-decoration:none;${extra}"`);
  const isMail = (x) => /@/.test(x.l), ico = (x) => (isMail(x) ? "✉" : /^[+\d]/.test(x.l) ? "☎" : "🌐");
  const hd = head ? `<div style="font-family:${MAIL_FONT};font-size:10.5pt;color:#4b5563;margin:18px 0 10px">${h(head)}</div>` : `<div style="height:16px"></div>`;
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "G";
  const join = (arr, sep) => arr.join(sep);

  if (style === "cool") {
    return hd + T(`<tr><td bgcolor="#0f172a" style="background:#0f172a;border-radius:14px;padding:16px 20px">${T(`<tr>
      <td style="padding:0 16px 0 0;vertical-align:middle">${T(`<tr><td width="52" height="52" align="center" bgcolor="#22d3ee" style="width:52px;min-width:52px;height:52px;border-radius:26px;background:#22d3ee;color:#0f172a;font-family:${MAIL_FONT};font-weight:800;font-size:17px;text-align:center;vertical-align:middle">${h(ini)}</td></tr>`)}</td>
      <td style="padding:0 0 0 16px;border-left:1px solid #334155;vertical-align:middle">${T(
        row(h(name), "font-size:13.5pt;font-weight:700;color:#ffffff;line-height:1.3")
        + desig.map((x) => row(h(x), "font-size:9.5pt;color:#94a3b8;line-height:1.5")).join("")
        + co.map((x) => row(h(x), "font-size:8.5pt;font-weight:700;color:#22d3ee;letter-spacing:1.5px;padding-top:6px")).join("")
        + (contacts.length ? row(join(contacts.map((x) => link(x, "#e2e8f0")), `<span style="color:#475569">&nbsp;&nbsp;/&nbsp;&nbsp;</span>`), "font-size:9.5pt;padding-top:6px") : ""))}</td></tr>`)}</td></tr>`);
  }
  if (style === "crazy") {
    const RB = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#3b82f6", "#a855f7"];
    const stripe = (rev) => T(`<tr>${(rev ? [...RB].reverse() : RB).map((c) => `<td width="60" height="6" bgcolor="${c}" style="width:60px;height:6px;font-size:0;line-height:0;background:${c}">&nbsp;</td>`).join("")}</tr>`, "width:360px");
    return hd + T(`<tr><td>${stripe()}</td></tr><tr><td bgcolor="#fff7ed" style="background:#fff7ed;padding:12px 14px">${T(
        row(`⚡ ${h(name.toUpperCase())} ⚡`, "font-size:17pt;font-weight:900;color:#111827;letter-spacing:1px;line-height:1.2")
        + desig.map((x) => row(`<span style="background:#111827;color:#facc15;padding:2px 9px;border-radius:4px;font-weight:700">${h(x)}</span>`, "font-size:9.5pt;padding-top:7px")).join("")
        + co.map((x) => row(h(x), "font-size:10pt;font-weight:900;color:#ec4899;letter-spacing:.5px;padding-top:7px")).join("")
        + contacts.map((x, i) => row(`${isMail(x) ? "📧" : "📱"} ${link(x, i % 2 ? "#7c3aed" : "#0ea5e9", "font-weight:700")}`, "font-size:10pt;padding-top:3px")).join(""))}</td></tr><tr><td>${stripe(true)}</td></tr>`);
  }
  if (style === "mind") {
    return hd + T(`<tr><td bgcolor="#7c3aed" style="background:#7c3aed;background-image:linear-gradient(120deg,#4f46e5 0%,#7c3aed 35%,#db2777 70%,#f97316 100%);border-radius:14px 14px 0 0;padding:16px 22px">${T(
        row(h(name), "font-size:16pt;font-weight:800;color:#ffffff;line-height:1.2;letter-spacing:.3px")
        + desig.map((x) => row(h(x), "font-size:10pt;color:#fce7f3;padding-top:2px")).join("")
        + co.map((x) => row(h(x), "font-size:8.5pt;font-weight:700;color:#ffffff;letter-spacing:2px;padding-top:8px")).join(""))}</td></tr>
      ${contacts.length ? `<tr><td bgcolor="#faf5ff" style="background:#faf5ff;border:1px solid #e9d5ff;border-top:0;border-radius:0 0 14px 14px;padding:10px 16px">${T(`<tr>${contacts.map((x) =>
        `<td style="padding:0 8px 0 0">${T(`<tr><td bgcolor="#ffffff" style="background:#ffffff;border:1px solid #d8b4fe;border-radius:999px;padding:4px 12px;font-family:${MAIL_FONT};font-size:9.5pt;white-space:nowrap">${ico(x)} ${link(x, "#6d28d9", "font-weight:600")}</td></tr>`)}</td>`).join("")}</tr>`)}</td></tr>` : ""}`);
  }
  if (style === "animated") {
    return hd + T(
      row(`${h(name)}&nbsp;<img src="${h(sigAsset("sig-spark.gif"))}" width="22" height="22" alt="✨" style="width:22px;height:22px;border:0;vertical-align:-3px">`, "font-size:14pt;font-weight:800;color:#111827;line-height:1.3")
      + row(`<img src="${h(sigAsset("sig-shine.gif"))}" width="240" height="4" alt="" style="display:block;width:240px;height:4px;border:0">`, "padding:6px 0 7px")
      + desig.map((x) => row(h(x), "font-size:10pt;color:#6b7280;line-height:1.45")).join("")
      + co.map((x) => row(h(x), "font-size:9.5pt;font-weight:800;color:#d71920;letter-spacing:.6px;padding-top:4px")).join("")
      + (contacts.length ? row(join(contacts.map((x) => link(x, "#111827")), `<span style="color:#f97316">&nbsp;&nbsp;●&nbsp;&nbsp;</span>`), "font-size:10pt;padding-top:5px") : ""));
  }
  if (style === "woww") {
    return hd + T(`<tr><td bgcolor="#f59e0b" style="background:#f59e0b;background-image:linear-gradient(135deg,#fde68a,#f59e0b 40%,#d71920);border-radius:16px;padding:3px">${T(`<tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:13px;padding:14px 20px">${T(
        row(`✨ ${h(name)} ✨`, "font-size:17pt;font-weight:800;color:#111827;line-height:1.25")
        + desig.map((x) => row(h(x), "font-size:10pt;font-style:italic;color:#b45309;padding-top:2px")).join("")
        + co.map((x) => row(`<span style="background:#d71920;color:#ffffff;padding:3px 10px;border-radius:999px;font-weight:700;letter-spacing:1px">${h(x)}</span>`, "font-size:8.5pt;padding-top:9px")).join("")
        + contacts.map((x) => row(`<span style="display:inline-block;width:20px;height:20px;line-height:20px;border-radius:10px;background:#fef3c7;color:#b45309;text-align:center;font-size:10px">${ico(x)}</span>&nbsp; ${link(x, "#111827", "font-weight:600")}`, "font-size:10pt;padding-top:6px")).join(""))}</td></tr>`)}</td></tr>`);
  }
  // simple (default)
  return `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;margin-top:18px">
    ${head ? row(h(head), "font-size:10.5pt;color:#4b5563;padding-bottom:10px") : ""}
    <tr><td style="border-left:3px solid #d71920;padding:1px 0 1px 12px"><table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse">
      ${name ? row(h(name), "font-size:12.5pt;font-weight:bold;color:#111827;line-height:1.35") : ""}
      ${more.map((x) => isCo(x) ? row(h(x), "font-size:9.5pt;font-weight:bold;color:#111827;letter-spacing:.4px;padding-top:6px")
        : row(h(x), "font-size:10pt;color:#6b7280;line-height:1.4")).join("")}
      ${contacts.length ? row(contacts.map((x) => x.c).join(`<span style="color:#d1d5db">&nbsp;&nbsp;|&nbsp;&nbsp;</span>`), "font-size:10pt;padding-top:5px") : ""}
    </table></td></tr></table>`;
}
export const sigStyle = () => (SIG_STYLES.some(([k]) => k === S.me?.sig_style) ? S.me.sig_style : "simple");
export function mailHtml(md, { banner = false, src = null, style = sigStyle() } = {}) {
  const { body, head, lines } = splitSig(md);
  return `<div style="font-family:${MAIL_FONT};font-size:10.5pt;line-height:1.55;color:#1f2937">${mdToHtml(body)}${sigHtml(head, lines, style)}`
    + (banner ? `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;margin-top:16px"><tr><td style="padding:0">${bannerHtml(src)}</td></tr></table>` : "")
    + `</div>`;
}
export async function copyRich(md, { banner = false } = {}) {
  const html = mailHtml(md, { banner });
  try {
    if (window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([mdToPlain(md)], { type: "text/plain" }) })]);
      return true;
    }
  } catch { /* fall through */ }
  try { await navigator.clipboard.writeText(mdToPlain(md)); return true; } catch { return false; }
}
export function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return res();
    const s = document.createElement("script"); s.src = src; s.dataset.src = src;
    s.onload = () => res(); s.onerror = () => rej(new Error(src + " load nahi hui"));
    document.head.append(s);
  });
}
