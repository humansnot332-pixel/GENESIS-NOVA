// =====================================================================
//  Genesis CRM — core: Supabase client, state, helpers, UI primitives
// =====================================================================
import { CONFIG } from "./config.js";
import { L, isEn } from "./i18n.js";
export { L, isEn };

if (!window.supabase) throw new Error("supabase-js failed to load");
// every successful delete / bulk change the user makes is announced, so the app can offer "↩ Undo"
const UNDO_TABLES = /\/rest\/v1\/(leads|rfqs|quotations|products|renewals|orders|invoices|payments|tickets|tasks|message_templates|email_messages|announcements|proformas|obfs|purchase_orders)\?/;
const UNDO_RPC = /\/rest\/v1\/rpc\/(merge_leads|assign_leads|undo_import)\b/;
// look-ups sent as POST: they are not "my change", so they must not hide a teammate's live update
// functions that only read (STABLE in the database): asked again after a hiccup, and never taken for "I just saved something"
const READ_RPC = /\/rest\/v1\/rpc\/(mail_status|dashboard_stats|dashboard_all|orders_page|overture_status|session_alive|calls_report|stale_locks|recent_changes|public_branding|product_costs|lock_bans|lead_quality|lead_cities|heartbeat|find_duplicates|dup_groups|lead_dupes|rfq_dupes|customer_sales|email_report|daily_report|banner_team_status|badge_counts|adsk_health|adsk_status|att_cfg|att_payroll|att_rule_hits|att_today|attendance_month|attendance_team|auto_gmail_status|calls_report_range|chat_list|chat_search|day_summary|email_report_range|erp_items_targets|hr_overview|integration_keys|is_obf_approver|lead_source_counts|leave_cfg|leave_team|locked_peek|login_counts|login_history|mail_search|my_due|pulse|quote_tabs|my_ip|my_leave|office_rules|open_lead_counts|outlook_server_status|pcb_status|quote_hits|quote_links|rate_ask_open|rfq_check|sales_report|search_leads|search_leads_unseen|tally_status)\b/;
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
const timedOut = (res) => res.clone().json().then((e) => e?.code === "57014", () => false);
async function netFetch(input, init) {
  const url = typeof input === "string" ? input : input.url, m = String(init.method || "GET").toUpperCase();
  const safe = m === "GET" || m === "HEAD" || READ_RPC.test(url);
  const api = /\/(rest|auth|functions|storage)\/v1\//.test(url) && !/\/auth\/v1\/(token|logout)/.test(url);
  for (let n = 0; ; n++) {
    try {
      const res = await fetch(input, init);
      if (api && res.status >= 502 && res.status <= 504 && safe && n < 2) { await sleep(n ? 3000 : 1200); continue; }
      // the database was busy and stopped a read at its 8 s limit: one more try (its pages are in memory by then)
      if (api && res.status === 500 && safe && n < 1 && await timedOut(res)) { await sleep(800); init?.signal?.throwIfAborted?.(); continue; }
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
  if (res.status === 401) res.clone().json().then((e) => e?.code === "PT401" && dispatchEvent(new Event("crm:out")), () => {});      // this login has ended (api_gate, migration 256)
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
export const canSig = (u) => !!u?.sig_card && u?.active !== false; // ✦ Signature card (migration 151: owner only)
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
  camera: "M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  video: "M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM16 10.5l6-3.5v10l-6-3.5",
  qr: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v.01M21 17.5V21h-3.5M14 21v-.01",
  calc: "M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM8 6h8v3H8zM8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01",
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
  image: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21", back: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11", ok: "M20 6 9 17l-5-5",
  folder: "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z",
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  receipt: "M5 2v20l2.33-1.5L9.67 22 12 20.5 14.33 22l2.34-1.5L19 22V2l-2.33 1.5L14.33 2 12 3.5 9.67 2 7.33 3.5zM9 8h6M9 12h6M9 16h4",
  clipboard: "M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h6",
  box: "M21 8 12 3 3 8v8l9 5 9-5zM3 8l9 5 9-5M12 13v8M7.5 5.5l9 5",
  cpu: "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM9.5 9.5h5v5h-5zM9 1.5V4M15 1.5V4M9 20v2.5M15 20v2.5M1.5 9H4M1.5 15H4M20 9h2.5M20 15h2.5",
  briefcase: "M20 7H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2zM16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16",
  merge: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9", trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6", pulse: "M22 12h-4l-3 9L9 3l-3 9H2", chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
};
export const ic = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n] || ""}"/></svg>`;

// ---------- toast ----------
// ---------- toasts: ONE at a time, sliding in from the top centre ----------
// The rest wait in a queue ("+2" on the card); the same text twice in a row is shown once. Hover pauses, ✕ / click closes.
const TQ = []; let TNOW = null;
const toastBox = () => {
  let w = document.querySelector(".toasts");
  if (!w) { w = document.createElement("div"); w.className = "toasts"; w.setAttribute("role", "status"); w.setAttribute("aria-live", "polite"); document.body.append(w); }
  w.dataset.pos = "top";          // owner's pick (v200): from the top centre
  return w;
};
function toastQueue(x) {
  if ((TNOW && TNOW.msg === x.msg && !TNOW.gone) || TQ.some((y) => y.msg === x.msg)) return;
  TQ.push(x); toastMore(); toastNext();
}
function toastMore() { const m = TNOW?.el?.querySelector(".t-more"); if (m) { m.textContent = TQ.length ? "+" + TQ.length : ""; m.hidden = !TQ.length; } }
function toastNext() {
  if (TNOW || !TQ.length) return;
  const x = TQ.shift(), w = toastBox(), t = document.createElement("div");
  t.className = "toast" + (x.bad ? " bad" : "") + (x.act ? " act" : "");
  const ic = document.createElement("span"); ic.className = "t-ic"; ic.textContent = x.bad ? "!" : x.act ? "↩" : "✓"; ic.setAttribute("aria-hidden", "true");
  const s = document.createElement("span"); s.className = "t-msg"; s.textContent = x.msg;
  if (/^\p{Extended_Pictographic}/u.test(x.msg.trim()) && !x.bad) t.append(s); else t.append(ic, s);   // the message has its own emoji → no second icon
  if (x.act) { const b = document.createElement("button"); b.type = "button"; b.className = "t-btn"; b.textContent = x.act.label; b.onclick = (e) => { e.stopPropagation(); close(); x.act.fn(); }; t.append(b); }
  const more = document.createElement("span"); more.className = "t-more"; more.hidden = true; t.append(more);
  const x2 = document.createElement("button"); x2.type = "button"; x2.className = "t-x"; x2.setAttribute("aria-label", "Close"); x2.textContent = "✕"; t.append(x2);
  // a waiting queue makes each one shorter, so nothing is shown minutes late
  const ms = Math.max(1600, (x.ms || (x.bad ? 5200 : 3200)) * (TQ.length >= 3 ? 0.5 : TQ.length ? 0.75 : 1));
  const bar = document.createElement("i"); bar.className = "t-bar"; bar.style.animationDuration = ms + "ms"; t.append(bar);
  w.append(t); TNOW = { msg: x.msg, el: t, gone: false }; toastMore();
  let left = ms, start = Date.now(), timer = setTimeout(close, ms);
  // pause only when the pointer really moves onto it (a toast that slides in under a still mouse keeps running)
  let held = false;
  t.onpointermove = () => { if (held) return; held = true; clearTimeout(timer); left -= Date.now() - start; t.classList.add("hold"); };
  t.onpointerleave = () => { if (!held) return; held = false; start = Date.now(); timer = setTimeout(close, Math.max(600, left)); t.classList.remove("hold"); };
  t.onclick = (e) => { if (!x.act || e.target === x2) close(); };
  function close() {
    if (TNOW?.el !== t || TNOW.gone) return; TNOW.gone = true; clearTimeout(timer);
    t.classList.add("out");
    const done = () => { t.remove(); if (TNOW?.el === t) TNOW = null; setTimeout(toastNext, 140); };
    t.addEventListener("animationend", done, { once: true }); setTimeout(done, 400);
  }
}
export function toast(msg, bad = false, ms = 0) { toastQueue({ msg: String(msg ?? ""), bad, ms }); }
// toast with one action button (e.g. "↩ Undo"); stays a bit longer so it can be clicked
export function toastAction(msg, label, fn, ms = 8000) { toastQueue({ msg: String(msg ?? ""), ms, act: { label, fn } }); }
const STALE = /Importing binding name|does not provide an export named|import not found:/i;      // two versions of the app met
export const isStale = (e) => STALE.test(String(e?.message || e || ""));
export const fail = (e) => { console.error(e); if (isStale(e) && HOOK.stale) return HOOK.stale(e); toast(friendly(e), true); };
export function friendly(e) {
  const m = String(e?.message || e || "Error");
  if (isStale(m)) return isEn() ? "A new version of the CRM is out — close the app and open it again" : "CRM ka naya version aa gaya — app band karke dobara kholo";
  if (/duplicate key.*phone/i.test(m)) return "Ye phone number pehle se kisi lead mein hai";
  if (/row-level security|permission denied/i.test(m)) return "Aapko ye karne ki permission nahi hai";
  if (/Failed to fetch|NetworkError/i.test(m)) return "Internet / server se connect nahi ho paya";
  if (/insert or update on table .*violates foreign key/i.test(m)) return isEn() ? "A record this belongs to has been deleted. Refresh the page and try again." : "Isse juda record delete ho chuka hai. Page refresh karke dobara karo.";
  if (/PGRST116|0 rows|multiple \(or no\) rows/i.test(m)) return "Ye record ab aapke paas locked nahi hai (ya mila nahi) — refresh karo";
  if (/Lock badalne/i.test(m)) return m;
  if (/TKWIN: /.test(m)) { const n = m.match(/\((\d+) din\)/)?.[1] || "4"; return isEn() ? `This day's ticket window is closed (${n} days) — write a request first; once it's approved you can raise the ticket.` : m.replace(/^.*TKWIN: /, ""); }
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
  scrim.onclick = askClose;
  m.addEventListener("click", (e) => { const c = e.target.closest("[data-close]"); if (c) (c.closest(".modal-h") ? askClose : closeModal)(); });
  // what the person typed here (search boxes don't count) → closing by mistake (Esc, a click outside, ✕) asks first
  if (foot) m.addEventListener("input", (e) => {
    const t = e.target; if (!e.isTrusted || t.type === "search" || (!/^(text|email|tel|url|number|textarea|date|datetime-local)$/.test(t.type || "") && !t.isContentEditable)) return;
    (m._typed ||= new Set()).add(t);
  }, true);
  document.body.append(scrim, m);
  const f = m.querySelector("input:not([type=hidden]),select,textarea"); f?.focus();
  onMount?.(m);
  return m;
}
// a window can set m._onclose (runs however it was closed) and m._dirty (its own "is something unsaved?")
export const closeModal = () => document.querySelectorAll("[data-modal]").forEach((n) => { n.remove(); if (n._onclose) queueMicrotask(n._onclose); });
// Esc / a click outside / ✕: something typed and not saved → ask, so half a quotation isn't lost by one wrong tap
let asking = false;
export async function askClose() {
  const m = document.querySelector(".modal[data-modal]"); if (!m) return closeModal();
  if (asking) return;
  // a field still on screen counts when it isn't empty; one that was redrawn (rows of a table) counts too
  let dirty; try { dirty = m._dirty ? m._dirty() : [...(m._typed || [])].some((t) => !t.isConnected || String(t.value ?? t.textContent).trim()); } catch { dirty = false; }
  if (!dirty) return closeModal();
  asking = true;
  try { if (await confirmBox(L("Aapne jo likha hai wo save nahi hua — band karoge toh chala jayega.", "What you typed isn't saved — closing will lose it."), L("Band karo", "Close without saving"),
    { danger: true, title: L("Bina save kiye band karein?", "Close without saving?"), cancel: L("Wapas jao", "Keep editing") }) && m.isConnected) closeModal(); } finally { asking = false; }
}

// "Are you sure?" — opens ON TOP of whatever is open (the window behind stays as it is), always answers:
// Esc / Cancel / click outside = no, Enter / the button = yes. opt: { danger, title, icon, cancel }
export function confirmBox(text, okLabel = L("Haan, karo", "Yes, do it"), opt = {}) {
  return new Promise((res) => {
    const back = document.activeElement;
    const w = document.createElement("div"); w.className = "cfm-layer";
    w.innerHTML = `<div class="cfm-scrim"></div><div class="cfm" role="alertdialog" aria-modal="true" aria-labelledby="cfmT" aria-describedby="cfmD">
      <div class="cfm-ic ${opt.danger ? "bad" : ""}" aria-hidden="true">${opt.icon || (opt.danger ? "⚠️" : "❔")}</div>
      <div class="cfm-t" id="cfmT">${h(opt.title || L("Pakka?", "Are you sure?"))}</div><p id="cfmD">${h(text)}</p>${opt.extra || ""}
      <div class="cfm-f"><button type="button" class="btn" data-no>${h(opt.cancel || L("Nahi", "Cancel"))}</button><button type="button" class="btn ${opt.danger ? "cfm-bad" : "primary"}" data-yes>${h(okLabel)}</button></div></div>`;
    let over = false;
    const end = (v) => {
      if (over) return; over = true;
      removeEventListener("keydown", key, true);
      w.classList.add("out"); setTimeout(() => w.remove(), 170);
      if (back && back.isConnected) back.focus?.({ preventScroll: true });
      res(v && opt.collect ? opt.collect(w) : v);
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
    opt.onMount?.(w);
    document.body.append(w); w.querySelector(opt.focusNo ? "[data-no]" : "[data-yes]").focus();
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
    sb.from("profiles").select("id, email, full_name, role, active, daily_target, categories, last_seen, created_at, pages, designation, team_id, phone, whatsapp, birthday, location, about, avatar_at, anim_avatar, reports_to, hod_id, joined_on, welcome_note, sig_intro, sig_sound, sig_note, sig_hl, intro_at, sig_card").order("full_name"),
    sb.from("teams").select("id, name, categories, manager_id").order("name")]);
  if (error) throw error;
  S.team = data || [];
  S.teamById = new Map(S.team.map((u) => [u.id, u]));
  S.teams = teams || []; S.teamsById = new Map(S.teams.map((t) => [t.id, t]));
}
// a team Manager (role manager + a team) works only with his own people; Admins / team-less Managers with everyone
export const teamMgr = () => S.me?.role === "manager" && !!S.me?.team_id;
// who may CHANGE a record held by `uid` — the same people as the database's write rules: its owner, his team's Manager,
// Admins and team-less Managers. Everyone else can only look at it (Privacy switch OFF, migration 230).
export const mayEdit = (uid) => isAdmin() || (isMgr() && !teamMgr()) || (!!uid && (uid === S.me?.id || (teamMgr() && S.teamById?.get(uid)?.team_id === S.me.team_id)));
export const viewNote = (uid) => `<div class="qlockbar" role="note" data-view><span class="qlk-i">👁</span><div class="qlk-t"><b>${uid ? L(`Ye ${h(userName(uid))} ka record hai — aap sirf dekh sakte ho.`, `This belongs to ${h(userName(uid))} — you can only view it.`) : L("Ye aapka record nahi hai — aap sirf dekh sakte ho.", "This is not your record — you can only view it.")}</b><span>${L("Badalna ya bhejna ho toh unse ya Manager se bolo.", "To change or send it, ask them or a Manager.")}</span></div></div>`;
export const assignable = () => S.team.filter((u) => u.active && (!teamMgr() || u.team_id === S.me.team_id));

// =====================================================================
//  Cross-module hooks (main.js fills these; comms.js calls them)
// =====================================================================
export const HOOK = { openLead: null, softRefresh: () => {}, refreshBadges: () => {}, openRfq: null, go: (l) => { location.hash = l; }, chatLive: null };

// ---------- locks ----------
export function lockOf(row) {
  const free = !row?.owner_id || (row.lock_until && new Date(row.lock_until).getTime() < Date.now());
  const mine = !free && row.owner_id === S.me?.id;
  return { free, mine, other: !free && !mine, holder: free ? null : userName(row.owner_id), until: row?.lock_until };
}
export const bossOf = (row) => isMgr() && (!row?.owner_id || mayEdit(row.owner_id));   // a team Manager is no boss over another team's lead / RFQ
export const canWork = (row) => bossOf(row) || lockOf(row).mine || !!row?._myLine;   // _myLine: I hold a product line on it (v238)
export const ownsLead = (row) => bossOf(row) || lockOf(row).mine;                     // may change the lead itself (status, details)
// v238 · product-line locks on a lead: the active ones, and mine
export const activeLines = (lines) => (lines || []).filter((x) => new Date(x.lock_until).getTime() > Date.now());
export const myLine = (lines) => activeLines(lines).find((x) => x.owner_id === S.me?.id) || null;
export function lineFailMsg(r) {
  if (r.reason === "taken") return L(`🧩 Ye line ${r.holder_name || "kisi aur"} ke paas hai`, `🧩 ${r.holder_name || "Someone else"} already holds this line`);
  if (r.reason === "have") return L(`🧩 Aapke paas is customer pe pehle se “${r.line}” line hai — ek customer pe ek line`, `🧩 You already hold the “${r.line}” line on this customer — one line per customer`);
  if (r.reason === "team") return L(`🏷 “${r.category}” aapki team ki line nahi hai`, `🏷 “${r.category}” is not your team's line`);
  if (r.reason === "free") return L("Ye lead free hai — seedha poora lock kar lo", "This lead is free — just lock it");
  if (r.reason === "mine") return L("Ye lead already aapka hai", "This lead is already yours");
  if (r.reason === "closed") return L("Ye lead Lost / Junk hai", "This lead is lost / junk");
  if (r.reason === "limit") return L(`Aapke paas already ${r.limit} active locks hain — pehle kuch release karo`, `You already hold ${r.limit} active locks — release some first`);
  return L("Line lock nahi mil paya", "Couldn't take the line");
}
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
  left: ["User hataya gaya", "User was deleted"], speed: ["⚡ 15-min rule → ", "⚡ 15-min rule → "], undo: ["Undo", "Undo"], system: ["System → ", "System → "],
};
// lock history list (lead drawer / RFQ form)
export function lockHistoryHtml(rows) {
  if (!rows?.length) return `<div class="mu" style="padding:8px 0">${L("Abhi koi history nahi", "No history yet")}</div>`;
  const nm = (id) => (id ? userName(id) : L("Free pool", "Free pool"));
  return `<ul class="timeline">${rows.map((x) => {
    const t = LH_TXT[x.why] || [x.why, x.why], w = isEn() ? t[1] : t[0];
    let line;
    if (x.why === "expire") line = `${w} · ${h(nm(x.from_user))} → ${L("pool", "pool")}`;
    else if (x.why === "left") line = `${w} → ${L("pool", "pool")}`;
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
export const TPL_VARS = ["company", "contact_name", "city", "product", "rfq_no", "qty_text", "my_name", "my_designation", "my_email", "my_phone", "our_website", "today", "quote_link", "quote_no", "due_date", "period_text", "invoice_no", "amount_due"];
const DUE = String.raw`\{\{\s*due_date\s*\}\}`, NO_DUE = new RegExp(String.raw`\s*\([^()\n]*${DUE}[^()\n]*\)|\s+on\s+\*{0,2}${DUE}\*{0,2}|\s*\*{0,2}${DUE}\*{0,2}(\s+ko\b)?`, "gi");
export function fillTemplate(text, ctx) {
  let s = String(text || "");
  if (!String(ctx.due_date ?? "").trim()) s = s.replace(NO_DUE, "");     // no date known: the words around it go too ("due on ****" once went to a customer)
  return s.replace(/\{\{\s*([a-z_]+)\s*(?:\|([^}]*))?\}\}/gi, (_, k, fb) => {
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
export const bannerBase = () => bannerCfg().url || new URL("email-banner.png", location.href.split("#")[0]).href;
export const bannerUrl = () => bannerBase();
export const bannerOn = () => bannerCfg().on !== false;
export const bannerHtml = (src) => `<a href="${h(bannerCfg().link || "#")}" target="_blank" rel="noopener noreferrer"><img src="${h(src || bannerUrl())}" alt="Geninfo — Genesis Infoserve" width="760" style="display:block;width:760px;max-width:100%;height:auto;border:0;border-radius:4px"></a>`;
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
// 6 looks, all plain and professional — tables + inline styles + bgcolor fallbacks (Outlook desktop ignores radius / animation;
// it shows the first frame of a GIF, and every GIF here starts on a clean still frame)
// [key, name, one line, motion?] — the keys are stored in profiles.sig_style (migrations 129, 138), the names are only labels
export const SIG_STYLES = [
  ["simple", "Classic", "Clean text with a red accent line"],
  ["exec", "Executive", "Initials block, labelled contacts"],
  ["ledger", "Corporate", "Spaced name, contacts in a neat list"],
  ["card", "Business card", "Framed card with a contact strip"],
  ["sweep", "Signal line", "A red line that glides under your name", true],
  ["rail", "Accent rail", "A softly glowing red side bar", true],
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
  const kind = (x) => (/@/.test(x.l) ? "E" : /^[+\d]/.test(x.l) ? "M" : "W");
  const word = { E: "Email", M: "Mobile", W: "Web" };
  const hd = head ? `<div style="font-family:${MAIL_FONT};font-size:13pt;color:#4b5563;margin:18px 0 10px">${h(head)}</div>` : `<div style="height:16px"></div>`;
  const ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "G";
  const nameRow = (css) => (name ? row(h(name), css) : "");
  const desigRows = (css) => desig.map((x) => row(h(x), css)).join("");
  const coRows = (css) => co.map((x) => row(h(x), css)).join("");
  // contacts as "M:-  +91 …" lines, the letter in brand red — a two-cell table, not an inline-block span:
  // Outlook (web + desktop) drops inline-block, which put the letter on its own line above the number
  const labelled = (pad = "padding-top:2px") => contacts.map((x) => row(T(`<tr><td width="30" style="width:30px;min-width:30px;padding:0;font-family:${MAIL_FONT};font-size:12pt;line-height:1.45;color:#d71920;font-weight:700;vertical-align:top;white-space:nowrap">${kind(x)}:-</td><td style="padding:0;font-family:${MAIL_FONT};font-size:12pt;line-height:1.45;vertical-align:top;white-space:nowrap">${link(x, "#1f2937")}</td></tr>`), pad)).join("");

  if (style === "exec") {
    return hd + T(`<tr>
      <td style="padding:2px 14px 0 0;vertical-align:top">${T(`<tr><td width="56" height="56" align="center" bgcolor="#d71920" style="width:56px;min-width:56px;height:56px;border-radius:6px;background:#d71920;color:#ffffff;font-family:${MAIL_FONT};font-weight:700;font-size:18px;letter-spacing:.5px;text-align:center;vertical-align:middle">${h(ini)}</td></tr>`)}</td>
      <td style="padding:0 0 0 14px;border-left:1px solid #e5e7eb;vertical-align:top">${T(
        nameRow("font-size:15.5pt;font-weight:700;color:#111827;line-height:1.3")
        + desigRows("font-size:12pt;color:#6b7280;line-height:1.45")
        + coRows("font-size:11pt;font-weight:700;color:#111827;letter-spacing:.4px;padding:5px 0 4px")
        + labelled())}</td></tr>`);
  }
  if (style === "ledger") {
    return hd + T(
      nameRow("font-size:14.5pt;font-weight:700;color:#111827;letter-spacing:1.6px;text-transform:uppercase;line-height:1.35")
      + desigRows("font-size:12pt;color:#6b7280;line-height:1.45")
      + coRows("font-size:11pt;font-weight:700;color:#d71920;letter-spacing:.5px;padding-top:3px")
      + (contacts.length ? `<tr><td style="padding:9px 0 0">${T(`<tr><td height="1" bgcolor="#e5e7eb" style="height:1px;line-height:1px;font-size:0;background:#e5e7eb;width:375px">&nbsp;</td></tr>`, "width:375px")}</td></tr>`
        + `<tr><td style="padding:7px 0 0">${T(contacts.map((x) => `<tr><td style="padding:1px 12px 1px 0;font-family:${MAIL_FONT};font-size:9.5pt;font-weight:700;color:#9ca3af;letter-spacing:1px;text-transform:uppercase;white-space:nowrap">${word[kind(x)]}</td><td style="padding:1px 0;font-family:${MAIL_FONT};font-size:12pt">${link(x, "#1f2937")}</td></tr>`).join(""))}</td></tr>` : ""));
  }
  if (style === "card") {
    return hd + T(`<tr><td style="border:1px solid #e5e7eb;border-top:3px solid #d71920;border-radius:6px;padding:0;min-width:375px">${T(
        `<tr><td style="padding:12px 18px 10px">${T(
          nameRow("font-size:15.5pt;font-weight:700;color:#111827;line-height:1.3")
          + desigRows("font-size:12pt;color:#6b7280;line-height:1.45")
          + coRows("font-size:11pt;font-weight:700;color:#d71920;letter-spacing:.4px;padding-top:5px"))}</td></tr>`
        + (contacts.length ? `<tr><td bgcolor="#f9fafb" style="background:#f9fafb;border-top:1px solid #eef0f2;border-radius:0 0 6px 6px;padding:7px 18px;font-family:${MAIL_FONT};font-size:11pt">${contacts.map((x) => link(x, "#374151")).join(`<span style="color:#d1d5db">&nbsp;&nbsp;|&nbsp;&nbsp;</span>`)}</td></tr>` : ""), "width:100%")}</td></tr>`);
  }
  if (style === "sweep") {
    return hd + T(
      nameRow("font-size:16pt;font-weight:700;color:#111827;line-height:1.3")
      + row(`<img src="${h(sigAsset("sig-sweep.gif"))}" width="325" height="3" alt="" style="display:block;width:325px;height:3px;border:0">`, "padding:6px 0 7px")
      + desigRows("font-size:12pt;color:#6b7280;line-height:1.45")
      + coRows("font-size:11pt;font-weight:700;color:#111827;letter-spacing:.4px;padding:4px 0 3px")
      + labelled());
  }
  if (style === "rail") {
    const n = (name ? 1 : 0) + desig.length + co.length + contacts.length, tall = Math.max(60, Math.min(250, 12 + n * 24));
    return hd + T(`<tr>
      <td width="3" bgcolor="#d71920" style="padding:0;vertical-align:top;width:3px;background:#d71920"><img src="${h(sigAsset("sig-rail.gif"))}" width="3" height="${tall}" alt="" style="display:block;width:3px;height:${tall}px;border:0"></td>
      <td style="padding:0 0 0 14px;vertical-align:top">${T(
        nameRow("font-size:15.5pt;font-weight:700;color:#111827;line-height:1.3")
        + desigRows("font-size:12pt;color:#6b7280;line-height:1.45")
        + coRows("font-size:11pt;font-weight:700;color:#d71920;letter-spacing:.4px;padding:4px 0 3px")
        + labelled())}</td></tr>`);
  }
  // simple (default)
  return `<table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;margin-top:18px">
    ${head ? row(h(head), "font-size:13pt;color:#4b5563;padding-bottom:10px") : ""}
    <tr><td style="border-left:3px solid #d71920;padding:1px 0 1px 12px"><table cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse">
      ${name ? row(h(name), "font-size:15.5pt;font-weight:bold;color:#111827;line-height:1.35") : ""}
      ${more.map((x) => isCo(x) ? row(h(x), "font-size:12pt;font-weight:bold;color:#111827;letter-spacing:.4px;padding-top:6px")
        : row(h(x), "font-size:12.5pt;color:#6b7280;line-height:1.4")).join("")}
      ${contacts.length ? row(contacts.map((x) => x.c).join(`<span style="color:#d1d5db">&nbsp;&nbsp;|&nbsp;&nbsp;</span>`), "font-size:12.5pt;padding-top:5px") : ""}
    </table></td></tr></table>`;
}
export const sigStyle = () => (SIG_STYLES.some(([k]) => k === S.me?.sig_style) ? S.me.sig_style : "simple");
export function mailHtml(md, { banner = false, src = null, style = sigStyle() } = {}) {
  const { body, head, lines } = splitSig(md);
  return `<div style="font-family:${MAIL_FONT};font-size:13pt;line-height:1.55;color:#1f2937">${mdToHtml(body)}${sigHtml(head, lines, style)}`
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
// a plain text to the clipboard; true only when it is really there. Call it straight from the tap: an iPhone refuses to copy once
// something was waited for in between (a server answer) — Watchtower #17
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the older way */ }
  const at = document.activeElement, t = document.createElement("textarea");
  t.value = text; t.readOnly = true; t.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  document.body.append(t); t.select(); t.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand("copy"); } catch { /* not allowed */ }
  t.remove(); at?.focus?.({ preventScroll: true });
  return ok;
}
export const copyNote = (ok) => (ok ? toast("Copied ✔") : toast(L("Copy nahi hua — select karke copy karo", "Couldn't copy — select it and copy"), true));
// one load per file, shared by everyone who asks meanwhile; a load that failed is tried again the next time
const SCRIPTS = new Map();
export function loadScript(src) {
  if (!SCRIPTS.has(src)) SCRIPTS.set(src, new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = src; s.dataset.src = src;
    s.onload = () => res(); s.onerror = () => { s.remove(); SCRIPTS.delete(src); rej(new Error(src + " load nahi hui")); };
    document.head.append(s);
  }));
  return SCRIPTS.get(src);
}

// =====================================================================
//  v276 · One smart search for every list
//  Every typed word must be somewhere, in any order: "smart plan" finds "Plan Smart Events",
//  "19083" finds "PR/26/19083", "dr. shah" finds "Dr Shah". Dots, "&", commas and "Pvt Ltd"
//  don't matter. A phone works with or without +91 / spaces / dashes.
// =====================================================================
const SRCH_STOP = new Set(["m", "s", "ms", "messrs", "the", "and", "of", "pvt", "private", "ltd", "limited", "llp", "inc", "co", "company", "corp", "corporation"]);
export const srchWords = (q) => {
  const all = String(q || "").toLowerCase().split(/[^\p{L}\p{N}@]+/u).filter(Boolean);
  const k = all.filter((x) => !SRCH_STOP.has(x));
  return (k.length ? k : all).slice(0, 8);
};
// a phone typed as a number ("98201 23456", "+91-98201…") → its last 10 digits, else ""
export const srchPhone = (q) => { const s = String(q || "").trim(), d = s.replace(/\D/g, ""); return /^[\d\s+()-]+$/.test(s) && d.length >= 6 ? d.slice(-10) : ""; };
// server side: each word is its own .or() over the columns → PostgREST ANDs them
const srchTerms = (text) => { const ph = srchPhone(text); return ph ? [ph] : srchWords(text); };
export const srchOr = (q, text, cols) => {
  for (const w of srchTerms(text)) q = q.or(cols.map((c) => `${c}.ilike."*${w.replace(/["\\]/g, "")}*"`).join(","));
  return q;
};
// Watchtower #14: under row-level security the database cannot use its search index on quotations, so a search read all
// 18k of them. This asks for the ids first (index, ~10x less to read); the list then narrows to them with onlyIds().
// null = too common a word, only short words, or no answer → the list searches by itself, as before.
export async function quoteHits(text, items = [], signal = null) {
  const words = srchTerms(text);
  if (![...words, ...items].some((w) => /[\p{L}\p{N}]{3}/u.test(w))) return null;
  try {
    let r = sb.rpc("quote_hits", { p_q: words.join(" "), p_items: items.join(" ") }, { get: true });
    if (signal && typeof r.abortSignal === "function") r = r.abortSignal(signal);
    const { data, error } = await r;
    return error || !Array.isArray(data) ? null : data;
  } catch { return null; }
}
export const onlyIds = (q, ids) => ids ? q.in("id", ids.length ? ids : [0]) : q;
// client side: does this row (its text parts) match what was typed?
export const srchHit = (text, ...parts) => {
  const ws = srchWords(text); if (!ws.length) return true;
  const hay = parts.flat().filter((x) => x != null && x !== "").join(" ").toLowerCase(), digits = hay.replace(/\D/g, "");
  const ph = srchPhone(text); if (ph) return digits.includes(ph);
  const flat = hay.replace(/[^\p{L}\p{N}@]+/gu, "");
  return ws.every((w) => hay.includes(w) || flat.includes(w) || (/^\d+$/.test(w) && digits.includes(w)));
};
// a search box for a list page that redraws itself: types → waits a moment → redraw(value) → the
// new box gets the focus + caret back. html: srchBox("oq", value, "Order no., company…")
export const srchBox = (id, value, ph) => `<label class="srch grow">${ic("search")}<input class="input" id="${id}" type="search" maxlength="80" autocomplete="off" spellcheck="false" enterkeyhint="search" value="${h(value || "")}" placeholder="${h(ph)}" aria-label="${h(ph)}"></label>`;
// Letters typed while the page is loading are kept: the old box (already off the page) still holds them, so its text and
// caret go into the new box the moment it is drawn. One redraw at a time → an older answer can never replace a newer one.
export function wireSrch(el, id, redraw, wait = 250) {
  const inp = el.querySelector("#" + id); if (!inp) return;
  const all = (el._srch = el._srch || {}), st = (all[id] = all[id] || { t: 0, busy: false, more: false }), old = st.box;
  st.box = inp; st.redraw = redraw;
  if (old && old !== inp && (st.busy || st.t)) {
    if (inp.value !== old.value) inp.value = old.value;
    if (!document.activeElement || document.activeElement === document.body) { inp.focus({ preventScroll: true }); try { inp.setSelectionRange(old.selectionStart, old.selectionEnd); } catch { /* ignore */ } }
  }
  const run = async () => {
    st.t = 0; if (st.busy) { st.more = true; return; }
    st.busy = true;
    try { do { st.more = false; await st.redraw(st.box.value.trim()); } while (st.more && el.isConnected); } finally { st.busy = false; }
  };
  inp.oninput = () => { clearTimeout(st.t); st.t = setTimeout(run, wait); };
  inp.onkeydown = (e) => { if (e.key === "Escape" && inp.value) { e.stopPropagation(); inp.value = ""; inp.oninput(); } };
}
// v281 · "ram" should find "DDR4 RAM", not "diagram" / "Grammarly": a word counts first when it starts a word
// (also after a digit/letter switch: "365" starts in "M365"). Only when nothing matches that way does
// "anywhere inside" count. Use for lists filtered in the browser: srchFilter(rows, typed, (r) => [r.name, …]).
const tokHay = (parts) => " " + parts.flat().filter((x) => x != null && x !== "").join(" ").toLowerCase()
  .replace(/([\p{L}])(\d)/gu, "$1 $2").replace(/(\d)([\p{L}])/gu, "$1 $2").replace(/[^\p{L}\p{N}@]+/gu, " ");
export const srchStart = (text, ...parts) => {
  const ws = srchWords(text); if (!ws.length) return true;
  const ph = srchPhone(text); if (ph) return srchHit(text, ...parts);
  const hay = tokHay(parts);
  return ws.every((w) => hay.includes(tokHay([w]).trimEnd()));
};
export const srchFilter = (rows, text, partsOf) => {
  if (!srchWords(text).length) return rows;
  const strict = rows.filter((r) => srchStart(text, ...partsOf(r)));
  return strict.length ? strict : rows.filter((r) => srchHit(text, ...partsOf(r)));
};
