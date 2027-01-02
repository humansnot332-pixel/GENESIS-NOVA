// =====================================================================
//  Genesis CRM — communications: email / WhatsApp composer, templates,
//  replies inbox (Gmail via Apps Script, Outlook via Microsoft Graph),
//  notifications and lock access-requests.
// =====================================================================
import {
  sb, S, h, ic, dt, ago, num, inr, dOnly, toast, fail, modal, closeModal, confirmBox, busy, isMgr, isAdmin, userName, ROLE,
  STATUS, OPEN_STATUSES, HOOK, lockOf, canWork, claim, claimFailMsg, claimOkMsg, tplContext, TPL_VARS, fillTemplate, CATEGORIES, lineFailMsg,
  mdToPlain, mdToHtml, mdToWhatsApp, composeUrl, URL_LIMIT, waUrl, openTab, copyRich, mailHtml, loadScript, isMobile, callFn, bannerHtml, bannerUrl, bannerOn, toastAction,
} from "./core.js";
import { L, isEn, getLang } from "./i18n.js";
import { CONFIG } from "./config.js";
import { filesHtml, wireFiles, loadFiles } from "./files.js";
import { blobB64, saveBlob, pdfWarm, showPdf } from "./qpdf.js";
import { loadCatalog, productMessage, templateFit, productPicker, detectItems, replyDrafts } from "./lprod.js";
import { avatar } from "./avatars.js";
import { loopBox } from "./mloop.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const EMAIL_RE = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/;
const splitEmails = (s) => String(s || "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

// ---- To / CC: type a letter or two → people to pick (team, customers, people already mailed); many people as chips
// Every list is loaded once (5 min) and searched in the browser, so suggestions appear while typing.
let ccPeopleP = null, ccPeopleAt = 0, custP = null, custAt = 0, custKey = "";
function ccPeople() {      // people this user has mailed / heard from (once per 5 minutes)
  if (ccPeopleP && Date.now() - ccPeopleAt < 300e3) return ccPeopleP;
  ccPeopleAt = Date.now();
  ccPeopleP = Promise.resolve(sb.from("email_messages").select("counterpart, counterpart_name, cc").order("created_at", { ascending: false }).limit(400))
    .then(({ data }) => {
      const out = new Map();
      (data || []).forEach((r) => {
        splitEmails(r.counterpart).forEach((e) => { e = e.toLowerCase(); if (EMAIL_RE.test(e) && !out.has(e)) out.set(e, { email: e, name: r.counterpart_name || "", src: "mail" }); });
        splitEmails(r.cc).forEach((e) => { e = e.toLowerCase(); if (EMAIL_RE.test(e) && !out.has(e)) out.set(e, { email: e, name: "", src: "mail" }); });
      });
      return [...out.values()];
    }, () => []);
  return ccPeopleP;
}
// customers with an email this user may mail — the same rule as the lead page (full contact only for the lock holder /
// a manager): a manager gets every customer, everyone else the leads locked to them. ~10k rows → 1,000-row pages, 4 at a time.
function custPeople() {
  const key = `${S.me?.id}:${isMgr() ? 1 : 0}`;
  if (custP && custKey === key && Date.now() - custAt < 300e3) return custP;
  custAt = Date.now(); custKey = key;
  const q = () => { let x = sb.from("leads").select("id, company, contact_name, email").not("email", "is", null).neq("email", "");
    if (!isMgr()) x = x.eq("owner_id", S.me.id).or(`lock_until.is.null,lock_until.gt.${new Date().toISOString()}`);
    return x; };
  custP = (async () => {
    const { count } = await q().select("id", { count: "exact", head: true });
    const PAGE = 1000, pages = Math.min(Math.ceil((count || 0) / PAGE), 30), got = [];
    let next = 0;
    const one = async () => { while (next < pages) { const i = next++; const { data } = await q().order("id").range(i * PAGE, i * PAGE + PAGE - 1); got.push(...(data || [])); } };
    await Promise.all([one(), one(), one(), one()]);
    const out = new Map();
    got.forEach((l) => splitEmails(l.email).forEach((e) => { e = e.toLowerCase(); if (EMAIL_RE.test(e) && !out.has(e)) out.set(e, { email: e, name: l.contact_name || "", co: l.company || "", src: "cust" }); }));
    return [...out.values()];
  })().catch(() => { custAt = 0; return []; });
  return custP;
}
// one chip box: ids = { box, inp, list, hid } · other = the hidden input of the other box (a person isn't offered twice)
function emailPicker(m, ids, { lead, rfq, other, init = "" } = {}) {
  const box = $("#" + ids.box, m), inp = $("#" + ids.inp, m), list = $("#" + ids.list, m), hid = $("#" + ids.hid, m); if (!box) return;
  const chosen = [];
  let pool = [], hits = [], sel = 0;
  const PH = ids.ph || L("Naam, company ya email likho…", "Type a name, company or email…");
  const base = () => {
    const p = new Map(), add = (x) => { const e = String(x.email || "").trim().toLowerCase(); if (EMAIL_RE.test(e) && !p.has(e)) p.set(e, { ...x, email: e }); };
    (S.team || []).filter((u) => u.active && u.email).forEach((u) => add({ email: u.email, name: u.full_name, src: "team", u }));
    [lead, rfq].forEach((x) => x?.email && splitEmails(x.email).forEach((e) => add({ email: e, name: x.contact_name || "", co: x.company || "", src: "lead" })));
    return p;
  };
  const merge = (more) => { const p = base(); [...pool, ...more].forEach((x) => { if (!p.has(x.email)) p.set(x.email, x); }); pool = [...p.values()]; if (!list.hidden) find(); else if (chosen.length) draw(); };
  pool = [...base().values()];
  ccPeople().then(merge); custPeople().then(merge);
  const sync = () => { hid.value = chosen.join(", "); };
  const label = (x, e) => x?.name ? x.name.split(" ")[0] + (x.co && !x.u ? " · " + x.co : "") : x?.co ? x.co : e;   // "Rohan · Helix Architect" (two Rohans stay apart)
  const draw = () => {
    $$(".ccchip", box).forEach((c) => c.remove());
    chosen.forEach((e) => {
      const who = pool.find((x) => x.email === e), c = document.createElement("span");
      c.className = "ccchip"; c.title = e; c.dataset.e = e;
      c.innerHTML = `${who?.u ? avatar(who.u, 18) : ""}<span>${h(label(who, e))}</span><button type="button" aria-label="${h(L("Hatao", "Remove"))} ${h(e)}">×</button>`;
      box.insertBefore(c, inp);
    });
    inp.placeholder = chosen.length ? "" : PH;
  };
  const remove = (e) => { const i = chosen.indexOf(e); if (i < 0) return; chosen.splice(i, 1); box.querySelector(`.ccchip[data-e="${CSS.escape(e)}"]`)?.remove(); inp.placeholder = chosen.length ? "" : PH; sync(); };
  // one listener for every chip's ×: pointerdown (not click) so it goes at once, and the input keeps the focus
  box.addEventListener("pointerdown", (ev) => { const b = ev.target.closest(".ccchip button"); if (!b) return; ev.preventDefault(); ev.stopPropagation(); remove(b.parentElement.dataset.e); inp.focus(); });
  box.addEventListener("click", (ev) => { if (ev.target === box) inp.focus(); });
  const addEmail = (e) => {
    e = String(e || "").trim().replace(/[<>]/g, "").toLowerCase();
    if (!EMAIL_RE.test(e)) return false;
    if (!chosen.includes(e)) chosen.push(e);
    draw(); sync(); return true;
  };
  const close = () => { list.hidden = true; hits = []; };
  const find = () => {
    const q = inp.value.trim().toLowerCase();
    if (!q) return close();
    const taken = new Set([...chosen, ...splitEmails(other ? $("#" + other, m)?.value : "").map((x) => x.toLowerCase())]);
    // every word typed must match the name, company or email (any order: "helix rohan")
    const qw = q.split(/\s+/).filter(Boolean);
    const one = (w, n, c, e) => n.startsWith(w) || e.startsWith(w) || c.startsWith(w) ? 0 : (" " + n).includes(" " + w) || (" " + c).includes(" " + w) ? 1 : n.includes(w) || e.includes(w) || c.includes(w) ? 2 : 9;
    const rank = (x) => { const n = (x.name || "").toLowerCase(), c = (x.co || "").toLowerCase(), e = x.email;
      let s = 0; for (const w of qw) { const r = one(w, n, c, e); if (r === 9) return 9; s = Math.max(s, r); }
      return s + (x.src === "team" ? 0 : x.src === "lead" ? 0.1 : x.src === "mail" ? 0.3 : 0.5); };
    const scored = [];
    for (const x of pool) { if (taken.has(x.email)) continue; const r = rank(x); if (r < 9) scored.push([r, x]); }
    hits = scored.sort((a, b) => a[0] - b[0]).slice(0, 8).map(([, x]) => x);
    const raw = EMAIL_RE.test(q) && !hits.some((x) => x.email === q);
    sel = 0;
    const tag = (x) => x.src === "team" ? "Team" : x.src === "lead" ? L("Ye customer", "This customer") : x.src === "cust" ? L("Customer", "Customer") : L("Mail kiya", "Mailed");
    list.innerHTML = hits.map((x, i) => `<div class="ccopt ${i === sel ? "on" : ""}" role="option" data-i="${i}">${x.u ? avatar(x.u, 28) : `<span class="ccav">${h((x.name || x.co || x.email)[0].toUpperCase())}</span>`}
        <span class="ccm"><b>${h(x.name || x.co || x.email.split("@")[0])}</b><small>${h(x.email)}${x.co && x.name ? " · " + h(x.co) : ""}</small></span><span class="badge">${tag(x)}</span></div>`).join("")
      + (raw ? `<div class="ccopt ${hits.length ? "" : "on"}" role="option" data-raw="1"><span class="ccav">＋</span><span class="ccm"><b>${h(q)}</b><small>${L("Ye email add karo", "Add this email")}</small></span></div>` : "")
      || `<div class="ccnone mu">${L("Koi nahi mila — poora email likho", "Nobody found — type the full email")}</div>`;
    list.hidden = false;
    $$("[data-i]", list).forEach((o) => o.onmousedown = (ev) => { ev.preventDefault(); pick(+o.dataset.i); });
    $("[data-raw]", list)?.addEventListener("mousedown", (ev) => { ev.preventDefault(); addEmail(q); inp.value = ""; close(); });
  };
  const pick = (i) => { const x = hits[i]; if (!x) return; addEmail(x.email); inp.value = ""; close(); inp.focus(); };
  const mark = () => $$(".ccopt", list).forEach((o, i) => o.classList.toggle("on", i === sel));
  inp.addEventListener("input", () => {
    if (/[,;]/.test(inp.value)) { const parts = inp.value.split(/[,;]+/); inp.value = parts.pop(); parts.forEach(addEmail); }
    find();
  });
  inp.addEventListener("keydown", (e) => {
    const n = $$(".ccopt", list).length;
    if (e.key === "ArrowDown" && !list.hidden && n) { e.preventDefault(); sel = (sel + 1) % n; mark(); }
    else if (e.key === "ArrowUp" && !list.hidden && n) { e.preventDefault(); sel = (sel - 1 + n) % n; mark(); }
    else if (e.key === "Enter" || (e.key === "Tab" && inp.value.trim())) {
      if (!inp.value.trim()) return;
      e.preventDefault();
      if (!list.hidden && hits[sel]) pick(sel);
      else if (addEmail(inp.value)) { inp.value = ""; close(); }
      else toast(L("Poora email likho, jaise naam@company.com", "Type the full email, e.g. name@company.com"), true);
    }
    else if (e.key === "Escape" && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Backspace" && !inp.value && chosen.length) remove(chosen[chosen.length - 1]);
  });
  inp.addEventListener("paste", (e) => {
    const t = e.clipboardData?.getData("text") || ""; if (!/[,;\s]/.test(t.trim())) return;
    e.preventDefault(); const bad = splitEmails(t).filter((x) => !addEmail(x)); inp.value = bad.join(" ");
  });
  inp.addEventListener("blur", () => setTimeout(() => { if (addEmail(inp.value)) inp.value = ""; close(); }, 120));
  splitEmails(init).forEach(addEmail);
  const flush = () => { if (addEmail(inp.value)) inp.value = ""; close(); };   // send pressed with a typed, not yet added email
  flush.get = () => [...chosen];
  flush.set = (l) => { chosen.splice(0); l.forEach((e) => { e = String(e || "").trim().toLowerCase(); if (EMAIL_RE.test(e) && !chosen.includes(e)) chosen.push(e); }); draw(); sync(); };
  return flush;
}
const PROVIDERS = [["gmail", "Gmail"], ["outlook", "Outlook"], ["mailto", "Mail app"]];
const INTENT = {
  approved: ["✅ Order / Approved", "good"],
  interested: ["🔥 Interested", "good"], quote_request: ["💰 Quote maanga", "acc"], not_interested: ["🚫 Not interested", "bad"],
  auto_reply: ["🤖 Auto-reply", ""], bounce: ["❌ Mail nahi pahuncha", "bad"], other: ["💬 Reply", "info"],
};
const NOT_AUTO = "intent.is.null,intent.neq.auto_reply";                        // the Inbox list and the number on "Inbox" use the same rule
// a bounce: "Not delivered to: a@x.com, b@y.com" (written by the sync) → the addresses
const notReached = (snip) => /^Not delivered to: /.test(snip || "") ? splitEmails(snip.slice(18)).map((e) => e.toLowerCase()) : [];
const intentBadge = (i) => { const x = INTENT[i || "other"] || INTENT.other; return `<span class="badge ${x[1]}">${x[0]}</span>`; };

// ---------------------------------------------------------------------
//  Lock gate used before any outreach
// ---------------------------------------------------------------------
export async function ensureWork(entity, row) {
  if (!row) return true;
  if (canWork(row)) return true;
  const k = lockOf(row);
  if (k.other && entity === "lead") {          // v238: my product line on this customer is enough to call / mail / quote
    const { data: ln } = await sb.from("lead_lines").select("id").eq("lead_id", row.id).eq("owner_id", S.me.id).gt("lock_until", new Date().toISOString()).limit(1);
    if (ln?.length) { row._myLine = true; return true; }
    toast(L(`🔒 ${k.holder} is pe kaam kar raha hai — lead kholke "🧩 Apna product pitch karo" ya "Request access" karo`, `🔒 ${k.holder} is working on this — open the lead and use "🧩 Pitch my product" or "Request access"`), true); return false;
  }
  if (k.other) { toast(L(`🔒 ${k.holder} is pe kaam kar raha hai — pehle "Request access" karo`, `🔒 ${k.holder} is working on this — send a "Request access" first`), true); return false; }
  const r = await claim(entity, row.id);
  if (!r.ok) { toast(claimFailMsg(r), true); return false; }
  row.owner_id = S.me.id; row.lock_until = r.until;
  toast(claimOkMsg(r, entity === "rfq" ? "RFQ" : "Lead"));
  HOOK.softRefresh();
  return true;
}

// ---------------------------------------------------------------------
//  Mail open tracking: an invisible 1×1 image + tracked links in every mail
//  made from the CRM (→ edge function mail-open → popup for the sender)
// ---------------------------------------------------------------------
const TRACK_URL = () => String(CONFIG.SUPABASE_URL || "").replace(/\/$/, "") + "/functions/v1/mail-open";
const trackOn = () => (S.settings?.mail_track || {}).on !== false;
const receiptOn = () => (S.settings?.mail_track || {}).receipt !== false;
// v273: no read receipt when a colleague gets the mail (To / Cc / Bcc) — their Outlook would mail a "Read: …" note
// back to the sender every time they open it. The open-tracking image still works for customers.
const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|rediffmail|icloud|me|aol|proton|protonmail|zoho)\./i;
function toColleague(...lists) {
  const team = new Set((S.team || []).map((u) => String(u.email || "").trim().toLowerCase()).filter(Boolean));
  if (S.me?.email) team.add(String(S.me.email).trim().toLowerCase());
  const doms = new Set([...team].map((e) => e.split("@")[1]).filter((d) => d && !FREE_MAIL.test(d)));
  return lists.flatMap((l) => String(l || "").toLowerCase().split(/[,;\s]+/)).filter((a) => a.includes("@"))
    .some((a) => team.has(a) || doms.has(a.split("@")[1]));
}
const wantReceipt = (tr, parts) => !!tr.token && receiptOn() && !toColleague(parts.to, parts.cc, parts.bcc);
function trackToken() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function trackMail(html) {
  if (!trackOn()) return { html, token: null, links: null };
  const token = trackToken(), links = [], base = TRACK_URL();
  html = html.replace(/(<a\b[^>]*?\bhref=")(https?:\/\/[^"]+)(")/gi, (all, a, url, b) => {
    if (links.length >= 20) return all;
    links.push(url.replace(/&amp;/g, "&"));
    return `${a}${base}?t=${token}&amp;l=${links.length}${b}`;
  });
  html += `<img src="${base}?t=${token}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0">`;
  return { html, token, links: links.length ? links : null };
}
const NO_TRACK = (html) => ({ html, token: null, links: null });

// ---------------------------------------------------------------------
//  Attachments (the quotation PDF): made while the composer is open
// ---------------------------------------------------------------------
const GMAIL_FILES_V = 5;                      // Gmail script version that attaches files to its drafts
const GMAIL_FAST_V = 7;                       // Gmail script version: banner kept (v6) + the CRM server runs in Mumbai next to the database (v7)
// Apps Script sleeps after a few idle minutes and the first call then takes several seconds →
// wake the person's web app as soon as an email window opens, so "Gmail mein kholo" answers fast
let gasWarmAt = 0, gasWarmP = null;
// the web app answered but did not take the mail → its deployment runs an old code (old token). Remembered on
// this device until the web app is saved again in Gmail setup; meanwhile the CRM does not call it.
const GAS_STALE = "gn_gas_stale";
const gasStale = () => { try { return !!S.me?.mail_webapp && localStorage.getItem(GAS_STALE) === S.me.mail_webapp; } catch { return false; } };
function markGasStale() {
  try { localStorage.setItem(GAS_STALE, S.me.mail_webapp); } catch { /* ignore */ }
  toastAction(L("⚠️ Gmail web app purane code pe chal raha hai — isliye draft / PDF late ya bina PDF. Apps Script mein: Deploy → Manage deployments → ✏️ → Version: New version → Deploy, aur ek baar setup Run karo.",
    "⚠️ Your Gmail web app runs an old code — so drafts / the PDF come late or not at all. In Apps Script: Deploy → Manage deployments → ✏️ → Version: New version → Deploy, then Run setup once."),
  L("Gmail setup", "Gmail setup"), () => gmailSetup(), 30000);
}
function warmGmail() {
  if (!S.me?.mail_webapp || gasStale() || (S.me.mail_provider || "gmail") === "outlook" || Date.now() - gasWarmAt < 90000) return;
  gasWarmAt = Date.now();
  gasWarmP = fetch(S.me.mail_webapp, { redirect: "follow" }).then((r) => r.json()).catch(() => null);
}
// the quotation PDF goes up for the Gmail script (kept a day) — started while the mail is still open
async function uploadOutPdf(a) {
  const path = `out/${S.me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`;
  const up = await sb.storage.from("crm-files").upload(path, a.blob, { contentType: "application/pdf", upsert: false });
  if (up.error) throw up.error;
  const sg = await sb.storage.from("crm-files").createSignedUrl(path, 2 * 86400);
  if (sg.error || !sg.data?.signedUrl) throw sg.error || new Error("no link");
  return { name: a.name, url: sg.data.signedUrl, mime: "application/pdf" };
}
const OUTLOOK_MAX = 2.8e6;                    // Graph takes up to ~3 MB for one attachment (and for all of them in one draft call)
const OUTLOOK_ALL = 12e6;                     // …several PDFs are added to the draft one by one (the server does that)
const kb = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
// no automatic attaching possible (plain compose link / mail app) → the file is saved on this device to attach by hand
function attachByHand(att) {
  if (!att) return;
  att.then((l) => { l.forEach((a) => saveBlob(a.blob, a.name)); if (!l.length) return; const n = l.length > 1 ? `${l.length} PDF` : l[0].name;
    toast(L(`📎 ${n} download ho gaya — mail mein attach karke Send karo`, `📎 ${l.length > 1 ? n + "s" : n} downloaded — attach ${l.length > 1 ? "them" : "it"} to the mail and press Send`), false, 9000); },
    () => toast(L("PDF nahi ban paya — Print se PDF save karke attach karo", "Couldn't make the PDF — save it from Print and attach it"), true));
}

// ---------------------------------------------------------------------
//  Gmail draft with the team banner (made by the person's Gmail script)
// ---------------------------------------------------------------------
function openGmailDraft({ parts, text, toList, cc, bulk, bulkList, lead, opts, tplId, fu, m, att = null, pre = null, scriptV = 0 }) {
  // open the tab now (inside the click) — a tab opened later would be blocked
  const w = window.open("", "_blank");
  try { w.document.title = "Gmail draft…"; w.document.body.innerHTML = `<div style="font:16px/1.5 system-ui,sans-serif;max-width:460px;margin:22vh auto;text-align:center;color:#334">⏳ <b>${L("Gmail draft ban raha hai…", "Making your Gmail draft…")}</b><br><span style="color:#667">${S.me.mail_webapp ? L("Template + Geninfo banner ke saath. Bas 2-3 second…", "With the template + Geninfo banner. Just 2-3 seconds…") : L("Template + Geninfo banner ke saath. ~30 second, ye tab apne aap khul jayega.", "With the template + Geninfo banner. ~30 seconds, this tab opens it automatically.")}</span></div>`; } catch { /* ignore */ }
  const plainUrl = composeUrl("gmail", parts);
  const go = (url) => { if (w && !w.closed) w.location.href = url; else if (!openTab(url)) toastAction(L("Gmail draft ready", "Gmail draft ready"), L("Kholo", "Open"), () => openTab(url), 20000); };
  const html0 = mailHtml(text, { banner: bannerOn() });
  const tr = bulk ? NO_TRACK(html0) : trackMail(html0), html = tr.html;   // one draft to many (BCC) can't tell who opened
  // the PDF: kept in storage for a day, the Gmail script fetches it and attaches it to the draft
  let hadFile = false;
  const filesFor = async () => {
    if (!att) return null;
    let l;
    try { l = await att; } catch { toast(L("PDF nahi ban paya — draft bina PDF ke ban raha hai", "Couldn't make the PDF — the draft is made without it"), true); return null; }
    if (scriptV < GMAIL_FILES_V) {
      l.forEach((a) => saveBlob(a.blob, a.name));
      toast(L(`📎 PDF download ho gaya — draft mein attach kar do. Agli baar apne aap lagega: Inbox → Gmail code update karo`, `📎 PDF downloaded — attach it to the draft. To attach it automatically next time: Inbox → update the Gmail code`), true, 12000);
      return null;
    }
    let f = null;
    if (pre) f = await pre.catch(() => null);                 // usually already uploaded while the mail was open
    if (!f) f = await Promise.all(l.map(uploadOutPdf)).catch(() => null);
    if (!f) { l.forEach((a) => saveBlob(a.blob, a.name)); toast(L("PDF upload nahi hua — download ho gaya, draft mein attach kar do", "Couldn't upload the PDF — it was downloaded, attach it to the draft"), true, 10000); return null; }
    hadFile = true;
    return f;
  };
  filesFor().then((files) => sb.from("email_outbox").insert({ kind: "draft", to_addr: parts.to, cc: parts.cc || null, bcc: parts.bcc || null, subject: parts.subject, html, body: parts.body,
    lead_id: !bulk && lead && canWork(lead) ? lead.id : null, ...(files ? { files } : {}) }).select("id").single()).then(async ({ data: row, error }) => {
    if (error) { go(plainUrl); if (hadFile) attachByHand(att); return fail(error); }
    logEmail({ provider: "gmail", subject: parts.subject, text, toList, cc, opts, tplId, bulkList, fu, track: tr }).catch(fail);
    const draftUrl = (d) => `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(d.account || S.me.email)}#drafts?compose=${encodeURIComponent(d.gmail_id || d.msg_id)}`;
    if (S.me.mail_webapp && !gasStale()) {
      const find = (j) => (j?.done || []).find((x) => x.id === row.id && x.ok && x.msg_id);
      const warm = gasWarmP;      // a wake-up call still running may be the one that makes this draft
      gasWarmAt = Date.now();
      try {
        const r = await fetch(S.me.mail_webapp, { redirect: "follow" }); const j = await r.json();
        const mine = find(j) || find(await warm);
        if (mine) return go(draftUrl(mine));
        // answered, yet the mail is still waiting → that web app is an old deployment
        const { data: d } = await sb.from("email_outbox").select("status").eq("id", row.id).single();
        if (j?.ok === false || d?.status === "queued") markGasStale();
      } catch { /* the timer will still pick it up */ }
    }
    const withFile = hadFile;
    toast(withFile ? L("⏳ PDF ke saath Gmail draft ban raha hai — naye tab mein apne aap khulega (kabhi 5 min tak)", "⏳ Making the Gmail draft with the PDF — it opens in the new tab by itself (sometimes up to 5 min)")
                   : L("⏳ Gmail draft ban raha hai — naye tab mein apne aap khulega (~30 sec)", "⏳ Making the Gmail draft — it opens in the new tab automatically (~30 sec)"));
    const t0 = Date.now();
    while (Date.now() - t0 < (withFile ? 330000 : 110000)) {
      await new Promise((r) => setTimeout(r, Date.now() - t0 < 20000 ? 1000 : 2500));
      const { data: d } = await sb.from("email_outbox").select("status, gmail_id, account, error").eq("id", row.id).single();
      if (d?.status === "drafted" && d.gmail_id) return go(draftUrl(d));
      if (d?.status === "failed") { toast(L("Gmail draft nahi bana: ", "Couldn't make the Gmail draft: ") + (d.error || ""), true); if (withFile) attachByHand(att); return go(plainUrl); }
    }
    await sb.from("email_outbox").update({ status: "cancelled" }).eq("id", row.id).eq("status", "queued");
    toast(L("Gmail script jawab nahi de raha — bina banner ke Gmail khol diya", "The Gmail script didn't answer — opened Gmail without the banner"), true);
    if (withFile) attachByHand(att);
    go(plainUrl);
  }).catch((e) => { go(plainUrl); attachByHand(att); fail(e); });
  closeModal();
}

// ---------------------------------------------------------------------
//  Outlook draft (Microsoft Graph): template + banner (inside the mail, so
//  Outlook shows it without "download pictures") + open tracking + read receipt
// ---------------------------------------------------------------------
async function bannerB64() {
  try {
    let r = await fetch(bannerUrl(), { cache: "force-cache" }).catch(() => null); if (!r?.ok) r = await fetch(bannerUrl()); if (!r.ok) return null;
    const b = await r.blob(); if (!b.size || b.size > 1.5e6) return null;
    const data = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1] || ""); f.onerror = no; f.readAsDataURL(b); });
    return data ? { type: (b.type || "image/png").split(";")[0], data } : null;
  } catch { return null; }
}
const graphAddrs = (s) => String(s || "").split(/[,;\s]+/).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).map((address) => ({ emailAddress: { address } }));
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));
// Graph's own link to a draft opens it for READING (one more click on ✏️ before it can be sent). This one opens the same draft in the
// compose window: To, CC, text, PDF ready and the Send button there. The id comes from Graph's link (its API id is written differently).
export function olCompose(link) {
  try {
    const u = new URL(link), id = u.searchParams.get("ItemID") || (u.search.match(/[?&]itemid=([^&]+)/i) || [])[1];
    if (!id || !/^outlook\.(office|office365|live)\.com$/.test(u.hostname)) return link;
    const e = encodeURIComponent(u.searchParams.get("ItemID") ? id.replace(/ /g, "+") : decodeURIComponent(id));
    return `${u.origin}/mail/deeplink/compose/${e}?ItemID=${e}&exvsurl=1`;
  } catch { return link; }
}
const olErr = (code, msg) => Object.assign(new Error(msg || code), { code });
// v349 · how can the draft be made right now?  "srv" = by the server (company app, nobody logs in) · "me" = this browser's Microsoft login
//        works · "login" = one click of Microsoft login is needed first. Asked as soon as a mail is opened, so Send never finds out too late.
let olSt = "", olAt = 0, olP = null;
function olWarm(force = false) {
  if (!outlookReady()) return Promise.resolve("");
  if (!force && olP && Date.now() - olAt < 4 * 60e3) return olP;
  olAt = Date.now(); olSt = "";
  const run = (async () => {
    msal().catch(() => {});                                   // loaded now → the login window opens inside the click
    if ((await outlookServerOk(force))?.drafts) return "srv";
    try { await graphToken(false, MAIL_RW); return "me"; } catch { return "login"; }
  })();
  olP = run; run.then((v) => { if (olP === run) olSt = v; }, () => {});
  return run;
}
const olIs = (v) => { olSt = v; olAt = Date.now(); olP = Promise.resolve(v); };
// one real Outlook draft: To, CC, BCC, text + signature, banner, PDF — all of it or an error, never half. Short network / Microsoft hiccups are tried again.
async function olMake(b, token = null) {
  if (!token && (await olWarm()) === "srv") {
    for (let i = 0; i < 3; i++) {
      const d = await outlookServerDraft(b);
      if (d.ok && d.webLink) return d;
      if (["input", "nothread", "size"].includes(d.code)) throw olErr(d.code, d.error);
      if (b.reply && d.code !== "fail") throw olErr("fail", d.error);      // an answer in the customer's conversation is made by the server only
      if (d.code !== "fail") break;                           // no permission / no such mailbox → this browser's login
      if (b.reply && i === 2) throw olErr("fail", d.error);
      await nap(700 * 2 ** i);
    }
  }
  if (b.reply) throw olErr("fail");
  if (!token) { try { token = await graphToken(false, MAIL_RW); } catch { throw olErr("login"); } }
  const H = () => ({ Authorization: "Bearer " + token, "Content-Type": "application/json" }), att = (f) => ({ "@odata.type": "#microsoft.graph.fileAttachment", ...f });
  const many = b.files.reduce((n, f) => n + f.contentBytes.length, 0) > 3_750_000;       // more than one call takes: added one by one below
  const msg = { subject: b.subject, body: { contentType: "HTML", content: b.html }, toRecipients: graphAddrs(b.to), ccRecipients: graphAddrs(b.cc), bccRecipients: graphAddrs(b.bcc), isReadReceiptRequested: b.receipt,
    ...(b.files.length && !many ? { attachments: b.files.map(att) } : {}) };
  let last = "";
  for (let i = 0; i < 4; i++) {
    let res = null;
    try { res = await fetch("https://graph.microsoft.com/v1.0/me/messages", { method: "POST", headers: H(), body: JSON.stringify(msg) }); }
    catch (e) { last = navigator.onLine === false ? L("internet nahi hai", "no internet") : String(e?.message || e); }
    if (res?.ok) {
      const d = await res.json(), at = `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(d.id)}`;
      for (const f of many ? b.files : []) {
        const x = await fetch(at + "/attachments", { method: "POST", headers: H(), body: JSON.stringify(att(f)) }).catch(() => null);
        if (!x?.ok) { await fetch(at, { method: "DELETE", headers: H() }).catch(() => {}); throw olErr("fail", f.name); }      // never half a mail
      }
      if (d.webLink) return { ...d, mid: d.internetMessageId }; last = "webLink"; }
    else if (res?.status === 401) { try { token = await graphToken(false, MAIL_RW, { force: true }); } catch { throw olErr("login"); } if (i > 1) throw olErr("login"); continue; }
    else if (res?.status === 403) throw olErr("login");
    else if (res) {
      const j = await res.json().catch(() => ({})); last = `Outlook ${res.status} ${String(j?.error?.message || "").slice(0, 120)}`;
      if (res.status !== 429 && res.status < 500) break;
    }
    await nap(Math.min(6000, (+res?.headers.get("retry-after") || 0) * 1000 || 700 * 2 ** i));
  }
  throw olErr("fail", last);
}
/** "Outlook mein kholo". The mail window stays open until the whole draft exists; if anything is missing, it says so and nothing is lost. */
async function openOutlookDraft({ m, btn, parts, text, toList, cc, bulk, bulkList, opts, tplId, fu, attNow, attRe, loop = null, loopNew = null }) {
  if (m.dataset.olbusy) return; m.dataset.olbusy = "1";
  const old = btn.innerHTML, say = (t) => { btn.innerHTML = "⏳ " + h(t); };
  btn.disabled = true; const box = $("#cFallback", m); box.innerHTML = "";
  // the login window and the draft's tab can't both open from one click: login first when it is needed
  const login = olSt === "login";
  const w = login ? null : window.open("", "_blank");
  try { if (w) { w.document.title = "Outlook…"; w.document.body.innerHTML = `<div style="font:16px/1.5 system-ui,sans-serif;max-width:460px;margin:22vh auto;text-align:center;color:#334">⏳ <b>${L("Outlook khul raha hai…", "Opening Outlook…")}</b><br><span style="color:#667">${L("Mail CC, PDF, banner aur signature ke saath taiyaar ho rahi hai. 2-3 second, phir seedha Send dabao.", "Your mail is being prepared with CC, PDF, banner and signature. 2-3 seconds, then just press Send.")}</span></div>`; } } catch { /* ignore */ }
  try {
    let token = null;
    if (login) {
      say(L("Microsoft login…", "Microsoft login…"));
      try { token = await graphToken(true, MAIL_RW, { popup: true }); } catch (e) { throw olErr(/popup_window_error|empty_window/.test(e?.errorCode || "") ? "popup" : "nologin", e?.errorMessage || e?.message); }
    }
    say(L("Outlook khul raha hai…", "Opening Outlook…"));
    let all = [];
    if (attNow()) { try { all = await attNow(); } catch { try { all = await attRe(); } catch { throw olErr("pdf"); } } }
    let img = bannerOn() ? await bannerB64() : null, sum = 0;
    const fits = all.filter((a) => a.bytes <= OUTLOOK_MAX && (sum += a.bytes) <= OUTLOOK_ALL), big = all.filter((a) => !fits.includes(a));
    if (img && img.data.length * 0.75 > (fits.length > 1 ? OUTLOOK_MAX : OUTLOOK_MAX - (fits[0]?.bytes || 0))) img = null;     // too heavy together: the banner comes from its web address instead
    const cid = loop ? "gnbanner" + Math.random().toString(36).slice(2, 8) : "gnbanner";          // the mails below ours carry a banner of their own
    const html0 = mailHtml(text, { banner: bannerOn(), src: img ? "cid:" + cid : null }), tr = bulk ? NO_TRACK(html0) : trackMail(html0);
    const files = img ? [{ name: "geninfo-banner." + (img.type.split("/")[1] || "png"), contentType: img.type, contentBytes: img.data, isInline: true, contentId: cid }] : [];
    for (const a of fits) files.push({ name: a.name, contentType: "application/pdf", contentBytes: await blobB64(a.blob) });
    const d = await olMake({ subject: parts.subject, html: tr.html, to: parts.to, cc: parts.cc, bcc: parts.bcc, receipt: wantReceipt(tr, parts), files, ...(loop ? { reply: loop.id } : {}) }, token);
    logEmail({ provider: "outlook", subject: (loop && d.subject) || parts.subject, text, toList, cc, opts, tplId, bulkList, fu, track: tr, thread: bulk ? null : d.conversationId || opts.reply?.thread_id || null, link: d.webLink, draft: { id: d.id, mid: d.mid }, loop }).catch(fail);
    const url = olCompose(d.webLink);
    if (big.length) attachByHand(Promise.resolve(big));
    if (w && !w.closed) { w.location.href = url; if (m.isConnected) closeModal(); return; }
    if (openTab(url)) { if (m.isConnected) closeModal(); return; }
    // the browser wants a fresh click to open a tab
    if (!m.isConnected) return toastAction(L("✔ Mail Outlook mein ready hai", "✔ Your mail is ready in Outlook"), L("Kholo", "Open"), () => openTab(url), 30000);
    box.innerHTML = `<div class="banner ol-ok"><div>✅ <b>${L("Mail ready hai", "The mail is ready")}</b> — ${L("CC, PDF, banner, signature sab ke saath", "with CC, PDF, banner and signature")}</div><a class="btn primary" id="olOpen" href="${h(url)}" target="_blank" rel="noopener noreferrer">📨 ${L("Outlook mein kholo", "Open in Outlook")}</a></div>`;
    $("#olOpen", m).addEventListener("click", () => setTimeout(() => m.isConnected && closeModal(), 300)); $("#olOpen", m).focus();
    $$("[data-send]", m).forEach((x) => { x.hidden = true; });
  } catch (e) {
    try { w?.close(); } catch { /* ignore */ }
    if (e?.code === "login" || e?.code === "nologin") { olIs("login"); outlookTip(m); }
    if (!m.isConnected) return toast(L("Outlook draft nahi bana — mail dobara kholke bhejo", "Couldn't make the Outlook draft — open the mail again and send it"), true);
    console.warn("outlook draft", e?.code, e?.message);
    const T = {
      login: [L("Microsoft ka login khatam ho gaya hai (24 ghante mein hota hai). Aapka mail yahin safe hai — ek click login karo, draft apne aap ban jayega.", "Your Microsoft login has ended (it lasts 24 hours). Your mail is safe here — log in with one click and the draft is made by itself."), "🔑 " + L("Login karke draft banao", "Log in and make the draft")],
      nologin: [L("Microsoft login poora nahi hua. Mail yahin safe hai — dobara dabao aur khulne wali window mein apna office account chuno.", "The Microsoft login wasn't finished. Your mail is safe here — press again and pick your office account in the window."), "🔑 " + L("Login karke draft banao", "Log in and make the draft")],
      popup: [L("Browser ne login window block kar di. Address bar ke end mein popup icon pe “Always allow” karo, phir dobara dabao.", "The browser blocked the login window. Click the pop-up icon at the end of the address bar, choose “Always allow”, then press again."), "🔑 " + L("Dobara try", "Try again")],
      nothread: [L("Customer ki wo mail tumhare Outlook mein nahi mili (delete ho gayi?). Loop mein reply nahi ban sakta — yahi mail nayi mail ki tarah bhej sakte ho.", "That mail isn't in your Outlook (deleted?), so it can't be answered there — you can send this as a new mail."), "✉️ " + L("Nayi mail bana ke bhejo", "Send as a new mail")],
      size: [L("PDF bahut bade hain — Outlook ne mana kar diya. Ek-do PDF ✕ karke dobara try karo.", "The PDFs are too big for Outlook. Take one or two off (✕) and try again."), "↻ " + L("Dobara try", "Try again")],
      pdf: [L("PDF nahi ban paya, isliye draft roka hai — bina PDF ke mail na chala jaye. Dobara try karo.", "The PDF couldn't be made, so the draft was held back — no mail goes out without its PDF. Please try again."), "↻ " + L("Dobara try", "Try again")],
    }[e?.code] || [L("Outlook se jawab nahi aaya, draft nahi bana. Mail yahin safe hai — dobara try karo.", "Outlook didn't answer, so no draft was made. Your mail is safe here — please try again.") + (e?.message ? ` (${e.message.slice(0, 140)})` : ""), "↻ " + L("Dobara try", "Try again")];
    box.innerHTML = `<div class="banner ol-err"><div>⚠️ ${h(T[0])}</div><div class="ol-b"><button type="button" class="btn primary" id="olRe">${h(T[1])}</button><button type="button" class="btn sm ghost" id="olPlain" title="${h(L("CC / PDF / banner khud lagana padega", "You add the CC / PDF / banner yourself"))}">${L("Bina PDF / banner ke kholo", "Open without PDF / banner")}</button></div></div>`;
    $("#olRe", m).onclick = () => { if (e?.code === "nothread") loopNew?.(); btn.click(); };
    if (loop) $("#olPlain", m).hidden = true;       // an answer in the conversation can only be made by the CRM's server
    $("#olPlain", m).onclick = () => {
      if (!openTab(composeUrl("outlook", parts))) return toast(L("Browser ne naya tab block kiya.", "Your browser blocked the new tab."), true);
      logEmail({ provider: "outlook", subject: parts.subject, text, toList, cc, opts, tplId, bulkList, fu }).catch(fail); attachByHand(attNow()); closeModal();
    };
    box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  } finally { delete m.dataset.olbusy; btn.disabled = false; btn.innerHTML = old; }
}
// the server-side draft (edge function outlook-draft)
async function outlookServerDraft(body) {
  try {
    const { data, error } = await sb.functions.invoke("outlook-draft", { body: { action: "draft", ...body } });
    let d = data;
    if (error) { try { d = await error.context.json(); } catch { d = null; } }
    if (d?.code === "perm" || d?.code === "setup") { olSrvOk = null; olAt = 0; }
    return d || { ok: false, code: "fail" };
  } catch (e) { return { ok: false, code: "fail", error: String(e?.message || e) }; }
}
// can the server make drafts (Mail.ReadWrite application permission)? yes = kept for this visit, no = asked again after 10 minutes
let olSrvOk = null, olSrvAt = 0;
export function outlookServerOk(force = false) {
  if (!force && olSrvOk && Date.now() - olSrvAt < 10 * 60e3) return olSrvOk;
  olSrvAt = Date.now();
  const ask = () => sb.functions.invoke("outlook-draft", { body: { action: "check" } });
  const p = olSrvOk = ask().then((r) => (r.error || r.data?.code === "fail" ? nap(600).then(ask) : r)).then(({ data }) => { if (data?.drafts) olSrvAt = Date.now() + 12 * 3600e3; return data || {}; }, () => { if (olSrvOk === p) olSrvOk = null; return {}; });
  return p;
}
function outlookTip(m) {
  const box = $("#cSendInfo", m); if (!box || !m.isConnected) return;
  const t = box.querySelector("span"); box.querySelector("button")?.remove(); box.classList.remove("ok");
  if (!outlookReady()) { t.innerHTML = L("Outlook mein banner + open tracking ke liye Admin ek baar <b>Outlook setup</b> kare (Company settings).", "For the banner and open tracking in Outlook, an Admin does the <b>Outlook setup</b> once (Company settings)."); return; }
  if (!olSt) { t.textContent = L("Outlook check ho raha hai…", "Checking Outlook…"); olWarm().then((v) => { if (v && m.isConnected && olSt) outlookTip(m); }, () => {}); return; }
  if (olSt !== "login") { box.classList.add("ok"); t.textContent = L("✔ Outlook ready — seedha Send wala page khulega, CC, PDF, banner aur signature ke saath.", "✔ Outlook is ready — the Send page opens directly, with CC, PDF, banner and signature."); return; }
  t.innerHTML = L("Microsoft login chahiye — <b>ek click</b>, phir seedha Send wala page khulega.", "Microsoft login needed — <b>one click</b>, then the Send page opens directly.");
  const b = document.createElement("button"); b.type = "button"; b.className = "btn sm primary"; b.textContent = "🔑 " + L("Login", "Log in");
  b.onclick = () => busy(b, async () => { await graphToken(true, MAIL_RW, { popup: true }); $("#cFallback", m).innerHTML = ""; outlookTip(m); }); box.append(b);
}

// ---------------------------------------------------------------------
//  Templates cache
// ---------------------------------------------------------------------
let TPL = [], tplAt = 0;
export async function loadTemplates(force = false) {
  if (!force && Date.now() - tplAt < 60e3 && TPL.length) return TPL;
  const { data, error } = await sb.from("message_templates").select("*").order("is_shared", { ascending: false }).order("sort").order("name");
  if (error) throw error;
  TPL = data || []; tplAt = Date.now();
  return TPL;
}
function pickStage({ channel, lead, rfq, reply }) {
  if (reply) return "reply";
  if (rfq) return "rfq";
  const st = lead?.status;
  if (st === "interested") return "interested";
  if (st === "quote_sent" || st === "negotiation") return "quote";
  if (st === "demo") return channel === "whatsapp" ? "demo" : "interested";
  if (lead?.email_count > 0 && !lead?.reply_count) return "followup";
  return "new";
}
function tplOptions(list, sel, autoLabel = "") {
  const cur = getLang(), other = cur === "en" ? "hinglish" : "en", nm = { en: "English", hinglish: "Hinglish" };
  const o = (arr) => arr.map((t) => `<option value="${t.id}" ${t.id === sel ? "selected" : ""}>${h(t.name)}</option>`).join("");
  const grp = (label, arr) => (arr.length ? `<optgroup label="${label}">${o(arr)}</optgroup>` : "");
  const lg = (t) => t.lang || "en";
  return (autoLabel ? `<option value="auto" ${sel === "auto" ? "selected" : ""}>✨ ${h(autoLabel)}</option>` : "")
    + `<option value="">— Blank —</option>`
    + grp(`Company templates · ${nm[cur]}`, list.filter((t) => t.is_shared && lg(t) === cur))
    + grp(`Mere templates · ${nm[cur]}`, list.filter((t) => !t.is_shared && lg(t) === cur))
    + grp(`Company templates · ${nm[other]}`, list.filter((t) => t.is_shared && lg(t) === other))
    + grp(`Mere templates · ${nm[other]}`, list.filter((t) => !t.is_shared && lg(t) === other));
}
// the email signature: the person's own (Profile → Email signature), else the standard one. It is NOT in the
// message box (so it can't be deleted by mistake) — it is added under the message when the mail is made.
export const defaultSignature = (me = S.me) => `Best Regards,\n\n${me.full_name || ""}\n${me.designation || ROLE[me.role] || ""}\nGENESIS INFOSERVE PVT. LTD.\n${me.email || ""}${me.phone ? "\n" + me.phone : ""}`;
export const mySignature = () => String(S.me.signature || "").trim() || defaultSignature();
// templates / older drafts still carry a "Best Regards, …" block at the end → cut it, the real signature is added on send
const SIG_START = /\n[ \t>*_]*(?:(?:best|warm|kind|with\s+best)\s+regards|thanks\s*(?:&|and)\s*regards|regards|dhanyavaad|dhanyawaad|dhanyavad|sincerely|yours\s+(?:sincerely|truly|faithfully))[ \t]*[,.!]?[ \t*_]*(?=\n|$)/gi;
export function stripSignature(text) {
  const t = String(text || ""); let cut = -1;
  for (const mm of t.matchAll(SIG_START)) if (t.length - mm.index <= 600) { cut = mm.index; break; }
  return cut < 0 ? t : t.slice(0, cut).replace(/\s+$/, "");
}
const withSignature = (text) => `${String(text || "").replace(/\s+$/, "")}\n\n${mySignature()}`;

// ---------------------------------------------------------------------
//  COMPOSER (email + WhatsApp)
//  opts: { channel, lead?, rfq?, bulk?: lead[], reply?: email row, onSent? }
// ---------------------------------------------------------------------
export async function openComposer(opts) {
  const { channel, lead, rfq, bulk, reply } = opts;
  const qIds = (opts.quotes || (opts.quote ? [opts.quote] : [])).map((q) => q.id).filter(Boolean);
  // the admin may have switched the team banner since this tab loaded → always use the current one
  const freshBanner = channel === "email" ? sb.from("settings").select("value").eq("key", "email_banner").maybeSingle().then(({ data }) => { if (data?.value) S.settings.email_banner = data.value; }, () => {}) : null;
  const [allT] = await Promise.all([loadTemplates(), freshBanner]);
  const all = allT.filter((t) => t.channel === channel && (t.use_for === "any" || t.use_for === (rfq ? "rfq" : "lead")));
  // current-language templates first (auto-picked), the other language still selectable
  const list = [...all.filter((t) => (t.lang || "en") === getLang()), ...all.filter((t) => (t.lang || "en") !== getLang())];
  const stage = opts.stage || pickStage({ channel, lead, rfq, reply });
  const mine = (t) => (t.lang || "en") === getLang();
  const stageT = reply ? null : (list.find((t) => mine(t) && t.is_shared && t.stage === stage) || list.find((t) => mine(t) && t.stage === stage)
    || list.find((t) => t.is_shared && t.stage === stage) || list[0]);
  // the lead's products write the message: a template tagged with those products, else one built from them
  // (only for the selling stages — quotation / RFQ / reply mails keep their own templates)
  const prodOn = !!(lead && !bulk && !reply && !rfq && !opts.attach && !opts.stage);
  let prods = prodOn ? [...(lead.products || [])] : [];
  if (prodOn) await loadCatalog().catch(() => {});
  const sellStage = ["new", "followup", "interested", "demo"].includes(stage);
  const genT = () => ({ id: "auto", ...productMessage({ channel, hinglish: getLang() !== "en", stage, products: prods }) });
  const prodT = () => {
    if (!prods.length) return null;
    const sc = (t) => templateFit(t, prods) * 10 + (t.stage === stage ? 5 : 0) + (t.is_shared ? 1 : 0);
    return list.filter((t) => mine(t) && templateFit(t, prods) > 0 && (!t.stage || t.stage === stage || sellStage)).sort((a, b) => sc(b) - sc(a))[0] || null;
  };
  const pickAuto = () => reply ? null : (prodT() || (prods.length && sellStage ? genT() : stageT));
  const autoLabel = () => prods.length ? `${prods.slice(0, 3).join(", ")}${prods.length > 3 ? ` +${prods.length - 3}` : ""} — ${L("products se bana (auto)", "written from the products (auto)")}` : "";
  const auto = pickAuto();
  const ctx = { ...tplContext({ lead: bulk ? null : lead, rfq }), ...(opts.vars || {}) };
  if (bulk) { ctx.company = L("aapki company", "your organization"); ctx.contact_name = ""; }
  // renewal templates: the date the running term ends + the new period (from the renewal / the quotation; changed in the row under the template)
  const ren = { due: "", from: "", to: "", ...(opts.renewal || {}) };
  const usesDue = (t) => !!t && !bulk && !ctx.invoice_no && /\{\{\s*due_date\b/.test(t.body || "");
  const renVars = (t) => {
    if (!usesDue(t)) return;
    ctx.due_date = ren.due ? dOnly(ren.due) : "";
    ctx.period_text = ren.from && ren.to ? ((t.lang || "en") === "en" ? ` (new period: **${dOnly(ren.from)} to ${dOnly(ren.to)}**)` : ` (naya period: **${dOnly(ren.from)} se ${dOnly(ren.to)}**)`) : "";
  };
  const isEmail = channel === "email";
  const lastMail = lead?.last_emailed_at || rfq?.last_emailed_at;
  const warn = [];
  if (isEmail && lastMail && Date.now() - new Date(lastMail) < 3 * 864e5) warn.push(L(`Is ${rfq ? "RFQ" : "lead"} ko ${ago(lastMail)} email gaya tha — dobara bhejna hai?`, `This ${rfq ? "RFQ" : "lead"} was emailed ${ago(lastMail)} — send again?`));
  let to = "", phones = [];
  if (opts.warn) warn.push(opts.warn);
  if (isEmail) {
    to = reply ? reply.counterpart : bulk ? "" : (opts.to || rfq?.email || lead?.email || "");
    if (!bulk && !to) warn.push("Email address nahi hai — upar daal do (lead mein bhi save ho jayega).");
  } else {
    phones = [lead?.phone || rfq?.phone, ...(lead?.alt_phones || [])].filter(Boolean);
    if (!phones.length) warn.push("Phone number nahi hai.");
    else if (!phones.some(isMobile)) warn.push("Ye number landline lagta hai — WhatsApp shayad na chale.");
  }
  const pref = S.me.mail_provider || "gmail";
  const bulkList = bulk ? bulk.filter((l) => EMAIL_RE.test(l.email || "")) : [];

  const title = isEmail ? (bulk ? `✉️ Bulk email — ${bulkList.length} companies` : `✉️ Email — ${rfq?.company || lead?.company || reply?.counterpart || ""}`)
    : `💬 WhatsApp — ${rfq?.company || lead?.company || ""}`;
  const m = modal({
    title, wide: true,
    body: `
    ${warn.length ? `<div class="banner" style="margin:12px 0 0;background:var(--warn-soft);border-color:transparent">⚠️ <div>${warn.map(h).join("<br>")}</div></div>` : ""}
    ${isEmail ? `
      <div class="loopbox" id="cLoop" hidden></div>
      ${bulk ? `<label class="f">BCC (${bulkList.length}) — har company ko alag dikhega, ek doosre ka email nahi dikhega</label>
        <div class="script mono" style="max-height:72px;overflow:auto;font-size:12px">${h(bulkList.map((l) => l.email).join(", ")) || "Koi valid email nahi"}</div>
        ${bulk.length > bulkList.length ? `<div class="mu" style="font-size:12px">${bulk.length - bulkList.length} leads skip (email nahi hai)</div>` : ""}`
      : `<div class="grid2"><div><label class="f" for="cToIn">To</label><div class="ccbox" id="cToBox"><input class="ccin" id="cToIn" autocomplete="off" aria-autocomplete="list" aria-controls="cToList"></div>
           <div class="cclist" id="cToList" role="listbox" hidden></div><input type="hidden" id="cTo"></div>
         <div><label class="f" for="cCcIn">CC (optional)</label><div class="ccbox" id="cCcBox"><input class="ccin" id="cCcIn" autocomplete="off" aria-autocomplete="list" aria-controls="cCcList"></div>
           <div class="cclist" id="cCcList" role="listbox" hidden></div><input type="hidden" id="cCc"></div></div>`}` : `
      <label class="f" for="cPh">WhatsApp number</label><select class="input" id="cPh">${phones.map((p) => `<option value="${h(p)}">${h(p)}${isMobile(p) ? " · mobile" : " · landline?"}</option>`).join("") || "<option value=''>—</option>"}</select>`}
    ${prodOn ? `<div class="cprod" id="cProd"></div><div id="cProdPick" hidden style="margin-top:8px"></div>` : ""}
    <div class="grid2"><div><label class="f" for="cTpl">Template</label><select class="input" id="cTpl">${tplOptions(list, auto?.id, autoLabel())}</select></div>
      ${isEmail ? `<div><label class="f" for="cSub">Subject</label><input class="input" id="cSub" maxlength="300"></div>` : `<div></div>`}</div>
    <div class="cprod" id="cRen" hidden></div>
    <div class="row" style="margin:12px 0 4px"><label class="f" style="margin:0" for="cBody">Message</label><span class="sp" style="flex:1"></span>
      <button type="button" class="btn sm" id="cBold" title="Selected text bold"><b>B</b></button>
      <button type="button" class="btn sm" id="cPrev">👁 Preview</button>
      <button type="button" class="btn sm" id="cSave">💾 Template save</button></div>
    <textarea class="input" id="cBody" style="min-height:300px;font-size:13.5px;line-height:1.55"></textarea>
    <div id="cPreview" class="script" style="display:none;max-height:340px;overflow:auto;background:var(--surface);border:1px solid var(--line)"></div>
    <div class="mu" style="font-size:12px;margin-top:4px">**text** = bold. Aap kuch bhi edit kar sakte ho — bhejne se pehle sab yahin badlo.</div>
    ${isEmail ? `<div class="sigbox" id="cSig"><div class="sigbox-h"><span>✍️ ${L("Signature — har mail mein apne aap", "Signature — added to every mail")}</span><button type="button" class="btn sm ghost" id="cSigEd">✏️ ${L("Badlo", "Edit")}</button></div>
      <div class="sigbox-t" id="cSigT">${h(mySignature())}</div>
      <div id="cSigF" hidden><textarea class="input" id="cSigIn" rows="7" maxlength="600"></textarea>
        <div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn sm primary" id="cSigSave">💾 ${L("Profile mein save", "Save to profile")}</button><button type="button" class="btn sm ghost" id="cSigDef">↺ ${L("Default", "Default")}</button><button type="button" class="btn sm ghost" id="cSigX">${L("Cancel", "Cancel")}</button></div></div></div>` : ""}
    ${opts.attach && (isEmail || opts.attach.wa) ? `<div id="cAtts" aria-live="polite"></div>` : ""}
    ${isEmail && bannerOn() ? `<div class="sigtip" id="cSendInfo"><img src="${h(bannerUrl())}" alt=""><span>…</span></div>` : ""}
    ${qIds.length ? `<p class="mu" style="margin:10px 0 0;font-size:12.5px">⏰ ${L("Follow-up 2 din baad apne aap lag jayega — customer ka reply aaya toh hat jayega", "The follow-up is set by itself, 2 days from now — a reply from the customer removes it")}</p>` : ""}
    ${lead && !bulk && !qIds.length ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="cFu" ${lead.next_follow_up ? "" : "checked"}> 3 din baad follow-up reminder set karo</label>` : ""}
    <div id="cFallback"></div>`,
    foot: isEmail
      ? `<button class="btn" id="cCopy" title="Formatting ke saath copy">${ic("copy")} Copy</button><span style="flex:1"></span>
         ${PROVIDERS.map(([k, l]) => `<button class="btn ${k === pref ? "primary" : ""}" data-send="${k}">${ic("mail")} ${l} mein kholo</button>`).join("")}`
      : `<button class="btn" id="cCopy">${ic("copy")} Copy</button><span style="flex:1"></span>
         <button class="btn" data-wa="web">WhatsApp Web</button><button class="btn primary" data-wa="app">${ic("wa")} WhatsApp kholo</button>`,
  });
  const flush = isEmail && !bulk ? [
    emailPicker(m, { box: "cToBox", inp: "cToIn", list: "cToList", hid: "cTo" }, { lead, rfq, other: "cCc", init: to }),
    emailPicker(m, { box: "cCcBox", inp: "cCcIn", list: "cCcList", hid: "cCc" }, { lead, rfq, other: "cTo" })] : [];
  const body = $("#cBody", m), sub = $("#cSub", m);
  const full = () => (isEmail ? withSignature(body.value) : body.value);
  if (isEmail) {
    const f = $("#cSigF", m), inp = $("#cSigIn", m);
    $("#cSigEd", m).onclick = () => { inp.value = mySignature(); f.hidden = false; $("#cSigT", m).hidden = true; inp.focus(); };
    $("#cSigX", m).onclick = () => { f.hidden = true; $("#cSigT", m).hidden = false; };
    $("#cSigDef", m).onclick = () => { inp.value = defaultSignature(); };
    $("#cSigSave", m).onclick = (e) => busy(e.target, async () => {
      const v = inp.value.trim().slice(0, 600), keep = v === defaultSignature().trim() ? null : v || null;
      const { error } = await sb.from("profiles").update({ signature: keep }).eq("id", S.me.id);
      if (error) return fail(error);
      S.me.signature = keep; $("#cSigT", m).textContent = mySignature(); f.hidden = true; $("#cSigT", m).hidden = false;
      toast(L("✍️ Signature save — ab har mail mein yahi", "✍️ Signature saved — every mail uses it now"));
    });
  }
  const apply = (t) => {
    renVars(t);
    if (t) { body.value = isEmail ? stripSignature(fillTemplate(t.body, ctx)) : fillTemplate(t.body, ctx); if (sub) sub.value = fillTemplate(t.subject || "", ctx); }
    else {
      body.value = isEmail
        ? (isEn() ? `Dear ${ctx.contact_name || "Sir/Madam"},\n\n${reply ? "Thank you for your reply.\n\n" : ""}`
                  : `Namaste ${ctx.contact_name || "Sir/Madam"},\n\n${reply ? "Aapke reply ke liye dhanyavaad.\n\n" : ""}`)
        : `${L("Namaste", "Hello")} ${ctx.contact_name || "Sir/Madam"} 🙏\n\n– ${S.me.full_name}, Genesis Infoserve`;
      if (sub) sub.value = reply ? (/^re:/i.test(reply.subject || "") ? reply.subject : "Re: " + (reply.subject || "")) : "";
    }
    body.dataset.dirty = "";
  };
  // the customer's online page (see it, accept it in one click) is always in the mail
  const addLink = (t) => {
    const en = isEn() || /^(dear|hello|hi)\b/i.test(body.value.trim());
    const ins = (line) => { const i = body.value.indexOf("\n\n"); body.value = i < 0 ? body.value + "\n\n" + line : body.value.slice(0, i + 2) + line + "\n\n" + body.value.slice(i + 2); };
    // a PDF with its own line (e.g. the invoice on a payment reminder) — mail and WhatsApp
    if (opts.attach && typeof opts.attach.line === "object" && (isEmail || opts.attach.wa)) { if (!body.value.includes("📎")) ins(en ? opts.attach.line.en : opts.attach.line.hi); return; }
    if (!isEmail) return;
    if (opts.attach) {     // the PDF is attached: nothing goes between the greeting and the template's first line; only a text that never says it gets one short line at its end
      if (opts.attach.line !== false && !/attach|enclosed|\bPFA\b/i.test(body.value)) body.value = body.value.trimEnd() + "\n\n" + (qIds.length > 1 ? (en ? "Please find our quotations attached." : "Quotations ke PDF attach hain.") : en ? "Please find our quotation attached." : "Quotation PDF attach hai.");
      addMany(en, t);
      return;
    }
    const url = ctx.quote_link; if (!url) return;
    if (body.value.includes(url)) {      // the template has the link: make sure it also says what the customer can do there
      if (!/accept/i.test(body.value)) body.value = body.value.replace(url, url + (en ? " (see it online and accept in one click)" : " (online dekhein aur ek click mein accept karein)"));
      return;
    }
    const line = en ? `✅ View the quotation online and accept it in one click:\n${url}`
                    : `✅ Quotation online dekhein aur ek click mein accept karein:\n${url}`;
    ins(line);
  };
  // several quotations in one mail: "quotation" → "quotations" in the template's own words, and the list (number, product, total) below that line
  const addMany = (en, t) => {
    if (qIds.length < 2 || !opts.many) return;
    if (sub) sub.value = !t || t.stage === "quote" ? opts.many.subject : sub.value.replace(/\bquotation\b/gi, (w) => w + "s");
    const ps = body.value.split("\n\n"), at = ps.findIndex((x, i) => i && /\bquotations?\b/i.test(x)), list = opts.many.list(en);
    if (at < 0) { ps.splice(Math.min(2, ps.length), 0, list); body.value = ps.join("\n\n"); return; }
    ps[at] = ps[at].replace(/\bquotation\b/gi, (w) => w + "s").replace(/\bki quotations attach hai\b/g, "ki quotations attach hain");
    // the list goes right after the sentence that says the quotations are attached; what follows it in the template ("Prices are valid …") stays below
    const cut = /\b(attached|enclosed|hain?)[.।]\s+(?=\S)/i.exec(ps[at]), end = cut ? cut.index + cut[1].length + 1 : ps[at].length, a = ps[at].slice(0, end), b = ps[at].slice(end).trim();
    ps.splice(at, 1, a, list, ...(b ? [b] : []));
    body.value = ps.join("\n\n");
  };
  const apply0 = apply;
  let loop = null;       // "reply in the customer's mail" (mloop.js)
  const applyL = (t) => { apply0(t); addLink(t); loop?.subject(); };
  applyL(auto);
  if (opts.draft?.body) { body.value = isEmail ? stripSignature(fillTemplate(opts.draft.body, ctx)) : fillTemplate(opts.draft.body, ctx); if (sub && opts.draft.subject) sub.value = fillTemplate(opts.draft.subject, ctx); body.dataset.dirty = ""; }
  // the PDFs are made now (a few seconds), one after the other, so they are ready when Send is pressed
  const atts = opts.attach && (isEmail || opts.attach.wa) ? (opts.attach.list || [opts.attach]).map((x) => ({ ...x, on: true, val: null, err: null, p: null })) : [];
  const drawAtt = () => {
    const wrap = $("#cAtts", m); if (!wrap || !m.isConnected) return;
    const one = atts.length === 1, id = (v) => (one ? ` id="${v}"` : ""), who = (x) => (one ? "" : `<b class="att-name">${h(x.val?.name || x.name || "")}</b> `);
    wrap.innerHTML = atts.map((x, i) => `<div class="attrow"${id("cAtt")} data-att="${i}">${
      !x.on ? `📎 ${who(x)}<span class="mu">${L("PDF nahi jayega", "No PDF attached")}</span> <button type="button" class="btn sm" data-a="on"${id("cAttOn")}>${L("PDF wapas lagao", "Attach the PDF again")}</button>`
      : x.err ? `⚠️ ${who(x)}<span>${L("PDF nahi ban paya", "Couldn't make the PDF")}</span> <button type="button" class="btn sm" data-a="re"${id("cAttRe")}>${L("Dobara try", "Try again")}</button>`
      : !x.val ? `📎 ${who(x)}<span class="mu">${L("PDF ban raha hai…", "Making the PDF…")}</span>`
      : `📎 <b class="att-name">${h(x.val.name)}</b> <span class="mu">· ${x.val.pages} ${x.val.pages > 1 ? "pages" : "page"} · ${kb(x.val.bytes)}</span>
        <button type="button" class="btn sm" data-a="view"${id("cAttView")}>👁 ${L("Dekho", "View")}</button><button type="button" class="btn sm ghost" data-a="off"${id("cAttOff")} title="${h(L("Is mail mein PDF mat bhejo", "Don't attach the PDF to this mail"))}" aria-label="${h(L("PDF hatao", "Remove PDF"))}">✕</button>`}</div>`).join("");
    $$("[data-a]", wrap).forEach((b) => b.onclick = () => {
      const x = atts[+b.closest("[data-att]").dataset.att];
      if (b.dataset.a === "view") return showPdf(x.val.blob, x.val.name);
      if (b.dataset.a === "re") return makeAtt();
      x.on = b.dataset.a === "on"; preUp = null; drawAtt();
    });
  };
  let preUp = null;
  function makeAtt() {        // all of them the first time, later only what failed
    preUp = null;
    let prev = Promise.resolve();
    for (const x of atts) {
      if (!x.val && (!x.p || x.err)) {
        x.err = null;
        x.p = prev.catch(() => {}).then(() => x.make());
        x.p.then((v) => { x.val = v; drawAtt(); }, (e) => { console.error(e); x.err = e; drawAtt(); });
      }
      prev = x.p;
    }
    drawAtt();
  }
  if (atts.length) makeAtt();
  const attNow = () => { const on = atts.filter((x) => x.on); return on.length ? Promise.all(on.map((x) => x.p)) : null; };
  if (isEmail && !bulk && pref === "outlook" && outlookReady() && (reply ? reply.provider === "outlook" && reply.direction === "in" : lead?.id || rfq?.id || qIds.length))
    loop = loopBox(m, { box: $("#cLoop", m), lead, rfq, reply, want: opts.loop || null, quotes: qIds, sub, to: flush[0], cc: flush[1] });
  body.addEventListener("input", () => { body.dataset.dirty = "1"; });
  let curT = auto;
  $("#cTpl", m).onchange = async (e) => {
    if (body.dataset.dirty && !(await confirmBox("Template badalne se aapke changes chale jayenge. Continue?", "Haan, badlo"))) { $("#cTpl", m).value = curT?.id ?? ""; return; }
    curT = e.target.value === "auto" ? genT() : list.find((t) => t.id === +e.target.value);
    applyL(curT); drawRen();
  };
  // ---- renewal templates: the dates, filled by themselves and changed right here ----
  let renList = null;
  const setRen = (v) => {
    const line = (curT.body || "").split("\n").find((x) => /\{\{\s*due_date\b/.test(x)) || "", was = fillTemplate(line, ctx).trim();
    Object.assign(ren, v); renVars(curT);
    const now = fillTemplate(line, ctx).trim();
    if (!body.dataset.dirty) applyL(curT);
    else if (was && body.value.includes(was)) body.value = body.value.replace(was, () => now);
    else if (was !== now) toast(L("Date wali line tumne badli hai — message mein date khud likh do", "You changed the line with the date — type the date in the message yourself"), true);
  };
  function drawRen() {
    const box = $("#cRen", m); if (!box) return;
    box.hidden = !usesDue(curT); if (box.hidden) return;
    const f = (k, l) => `<label class="ren-d">${l} <input class="input" type="date" data-ren="${k}" value="${h(ren[k] || "")}"></label>`;
    box.innerHTML = `🔁 ${f("due", `<b>${L("Renewal date", "Renewal date")}</b>`)} ${f("from", L("Naya period", "New period"))} ${f("to", L("se", "to"))}
      ${renList?.length ? `<select class="input" id="cRenPick" aria-label="${h(L("Is customer ke renewals", "This customer's renewals"))}"><option value="">${L("Renewal chuno", "Pick a renewal")}…</option>${renList.map((r) => `<option value="${r.id}">${h(String(r.product).slice(0, 60))} · ${h(dOnly(r.end_date))}</option>`).join("")}</select>` : ""}
      ${ren.due ? "" : `<span class="mu">⚠️ ${L("Date daalo — bina date ke message mein date nahi aayegi", "Enter the date — without it the message has no date")}</span>`}`;
    $$("[data-ren]", box).forEach((i) => i.onchange = () => { setRen({ [i.dataset.ren]: i.value }); drawRen(); });
    $("#cRenPick", box)?.addEventListener("change", (e) => { const r = renList.find((x) => x.id === +e.target.value); if (r) pickRen(r); });
    // no date came along: this customer's renewals to pick from — the only one due about now is taken by itself
    if (ren.due || renList || !lead?.id) return;
    renList = [];
    sb.from("renewals").select("id, product, end_date").eq("lead_id", lead.id).eq("status", "active").order("end_date").limit(60).then(({ data }) => {
      renList = data || []; if (!m.isConnected || !usesDue(curT) || ren.due) return;
      const soon = renList.filter((r) => Math.abs(new Date(r.end_date) - Date.now()) < 60 * 864e5);
      if (soon.length === 1) pickRen(soon[0]); else drawRen();
    });
  }
  const pickRen = (r) => { if (!opts.quote) ctx.product = r.product; setRen({ due: r.end_date }); drawRen(); };
  drawRen();
  // ---- the lead's products: shown above the template, changed right here (saved to the lead too) ----
  if (prodOn) {
    let saveTimer = 0, picker = null;
    const drawProd = (note = "") => {
      const box = $("#cProd", m); if (!box) return;
      box.innerHTML = `🏷️ <b>${L("Products", "Products")}:</b> ${prods.map((p) => `<span class="badge acc">${h(p)}</span>`).join("") || `<span class="mu">${L("koi nahi — product chuno, message unhi ke hisaab se banega", "none — pick the products and the message is written for them")}</span>`}
        <button type="button" class="btn sm" id="cProdEd" aria-expanded="${!$("#cProdPick", m).hidden}">${$("#cProdPick", m).hidden ? (prods.length ? "✏️ " + L("Badlo", "Change") : "＋ " + L("Product jodo", "Add products")) : "✔ " + L("Ho gaya", "Done")}</button>
        ${note ? `<span class="mu" style="font-size:12px">${note}</span>` : ""}`;
      $("#cProdEd", m).onclick = () => { const pk = $("#cProdPick", m); pk.hidden = !pk.hidden; if (!pk.hidden && !picker) picker = productPicker(pk, prods, onProds); drawProd(); if (!pk.hidden) setTimeout(() => $(".ppick-q", pk)?.focus(), 30); };
    };
    const regen = () => { curT = pickAuto(); $("#cTpl", m).innerHTML = tplOptions(list, curT?.id, autoLabel()); applyL(curT); drawRen(); };
    const onProds = (sel) => {
      prods = [...sel];
      const keep = $("#cTpl", m).value;
      $("#cTpl", m).innerHTML = tplOptions(list, keep === "auto" && !prods.length ? "" : keep, autoLabel());
      let note = "";
      if (!body.dataset.dirty) regen();
      else note = `<button type="button" class="btn sm ghost" id="cProdRe">↻ ${L("Naye products se message dobara banao", "Rewrite the message for these products")}</button>`;
      if (canWork(lead)) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => sb.from("leads").update({ products: prods }).eq("id", lead.id).then(({ error }) => {
          if (error) return fail(error);
          lead.products = [...prods]; HOOK.softRefresh();
          const n = $("#cProdSaved", m); if (n) n.textContent = "✔ " + L("lead mein saved", "saved to the lead");
        }), 700);
        note += `<span class="mu" id="cProdSaved" style="font-size:12px"></span>`;
      }
      drawProd(note);
      $("#cProdRe", m)?.addEventListener("click", async () => {
        if (!(await confirmBox(L("Aapke changes chale jayenge — naya message banayein?", "Your edits will be lost — write a new message?"), L("Haan, banao", "Yes, rewrite")))) return;
        regen();
      });
    };
    drawProd();
  }
  $("#cBold", m).onclick = () => {
    const a = body.selectionStart, b = body.selectionEnd; if (a === b) return toast("Pehle text select karo");
    body.setRangeText("**" + body.value.slice(a, b).replace(/\*\*/g, "") + "**", a, b, "select"); body.dataset.dirty = "1"; body.focus();
  };
  $("#cPrev", m).onclick = () => {
    const p = $("#cPreview", m), on = p.style.display === "none";
    p.innerHTML = isEmail ? mailHtml(full(), { banner: bannerOn() }) : h(mdToWhatsApp(body.value)).replace(/\*([^*\n]+)\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
    p.style.display = on ? "block" : "none"; body.style.display = on ? "none" : "block"; if ($("#cSig", m)) $("#cSig", m).hidden = on;
    $("#cPrev", m).textContent = on ? "✏️ Edit" : "👁 Preview";
  };
  // a message not edited by hand is saved with its {{variables}} (works for every lead); tagged with the lead's products
  $("#cSave", m).onclick = () => saveAsTemplate(channel, body.dataset.dirty || !curT ? sub?.value || "" : curT.subject || "", body.dataset.dirty || !curT ? body.value : curT.body,
    { products: prods, stage: prods.length ? stage : null });
  // can this person's Gmail script make the draft (template + banner)?
  let draftOk = false, scriptV = 0;
  if (isEmail) { if (pref === "outlook") { olWarm(); if (bannerOn()) bannerB64(); } else warmGmail(); }
  const preUpload = () => {
    if (preUp || !attNow() || !draftOk || scriptV < GMAIL_FILES_V || (S.me.mail_provider || "gmail") === "outlook") return;
    const p0 = attNow(); preUp = p0.then((l) => Promise.all(l.map(uploadOutPdf))); preUp.catch(() => {});
  };
  if (isEmail) sb.rpc("mail_status").then(({ data: ms }) => {
    draftOk = !!ms?.draft_ok; scriptV = +ms?.script_v || 0;
    if ((S.me.mail_provider || "gmail") === "outlook") return outlookTip(m);
    preUpload();
    const box = $("#cSendInfo", m); if (!box || !m.isConnected) return;
    const t = box.querySelector("span");
    if (draftOk && opts.attach && scriptV < GMAIL_FILES_V) {
      t.innerHTML = L("📎 PDF Gmail draft mein <b>apne aap</b> lage — iske liye Gmail code ek baar update karo (abhi PDF download hoga, haath se attach karna padega).", "📎 For the PDF to attach <b>by itself</b> in the Gmail draft, update the Gmail code once (for now the PDF downloads, attach it by hand).");
      const b = document.createElement("button"); b.type = "button"; b.className = "btn sm primary"; b.textContent = L("Update", "Update"); b.onclick = () => gmailSetup(); box.append(b); return;
    }
    if (draftOk && gasStale()) {
      t.innerHTML = L("⚠️ Gmail <b>web app purane code</b> pe hai — draft late banega. Apps Script: Deploy → Manage deployments → New version.", "⚠️ Your Gmail <b>web app runs an old code</b> — drafts will be late. Apps Script: Deploy → Manage deployments → New version.");
      const b = document.createElement("button"); b.type = "button"; b.className = "btn sm primary"; b.textContent = L("Fix", "Fix"); b.onclick = () => gmailSetup(); box.append(b); return;
    }
    if (draftOk && S.me.mail_webapp && scriptV < GMAIL_FAST_V) {
      box.classList.add("ok"); t.innerHTML = L("⚡ Draft turant khulega. Aur <b>tez</b> chahiye? Gmail code ek baar update karo.", "⚡ The draft opens instantly. Want it even <b>faster</b>? Update the Gmail code once.");
      const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.textContent = L("Update", "Update"); b.onclick = () => gmailSetup(); box.append(b); return;
    }
    if (draftOk && S.me.mail_webapp) { box.classList.add("ok"); t.textContent = opts.attach ? L("⚡ Gmail mein kholo — draft template + banner + PDF ke saath khulega, wahan Send dabao.", "⚡ Open in Gmail — the draft opens with the template, the banner and the PDF; press Send there.") : L("⚡ Gmail mein kholo — draft template + Geninfo banner ke saath turant khulega.", "⚡ Open in Gmail — the draft opens instantly with the template + the Geninfo banner."); return; }
    if (draftOk) {
      box.classList.add("ok"); t.innerHTML = L("✔ Draft banner ke saath ~30 sec mein khulega. <b>Turant</b> chahiye? Ek baar web app set karo.", "✔ The draft opens with the banner in ~30 sec. Want it <b>instant</b>? Set up the web app once.");
      const b = document.createElement("button"); b.type = "button"; b.className = "btn sm"; b.textContent = L("⚡ Turant karo", "⚡ Make it instant"); b.onclick = () => gmailSetup(); box.append(b); return;
    }
    t.innerHTML = ms?.connected ? L("Banner ke saath Gmail draft ke liye <b>Gmail code ek baar update karo</b>.", "For Gmail drafts with the banner, <b>update your Gmail code once</b>.")
                                : L("Banner ke saath Gmail draft ke liye <b>Gmail ek baar connect karo</b> (2 min).", "For Gmail drafts with the banner, <b>connect Gmail once</b> (2 min).");
    const b = document.createElement("button"); b.type = "button"; b.className = "btn sm primary"; b.textContent = ms?.connected ? L("Update", "Update") : L("Connect", "Connect");
    b.onclick = () => gmailSetup(); box.append(b);
  });

  $("#cCopy", m).onclick = async () => { const ok = isEmail ? await copyRich(full(), { banner: bannerOn() }) : await navigator.clipboard.writeText(mdToWhatsApp(body.value)).then(() => true, () => false); toast(ok ? "Copied ✔ — kahin bhi paste karo" : "Copy nahi hua", !ok); };

  const tplId = () => +$("#cTpl", m).value || null;
  const showFallback = (url, label) => {
    $("#cFallback", m).innerHTML = `<div class="banner" style="margin:12px 0 0">${L("Browser ne naya tab block kiya.", "Your browser blocked the new tab.")} <a class="btn sm primary" href="${h(url)}" target="_blank" rel="noopener noreferrer">${L(`${h(label)} kholo`, `Open ${h(label)}`)}</a></div>`;
  };

  // ---- EMAIL ----
  $$("[data-send]", m).forEach((btn) => btn.addEventListener("click", () => {
    const provider = btn.dataset.send;
    flush.forEach((f) => f?.());
    const subject = (sub?.value || "").replace(/\s+/g, " ").trim(), text = fillTemplate(full(), ctx);   // two spaces in a row: the answer would start its own conversation
    let toList = bulk ? [] : splitEmails($("#cTo", m).value), cc = bulk ? [] : splitEmails($("#cCc", m).value);
    const bad = [...toList, ...cc].filter((e) => !EMAIL_RE.test(e));
    if (bad.length) return toast("Email galat hai: " + bad.join(", "), true);
    if (!bulk && !toList.length) return toast("To mein email daalo", true);
    if (bulk && !bulkList.length) return toast("Kisi selected lead ka email nahi hai", true);
    if (!subject) return toast("Subject daalo", true);
    if (loop) {
      const w = provider === "outlook" ? loop.wait() : loop.use() ? L("Isi mail ka loop sirf Outlook se chalta hai — “Outlook mein kholo” dabao, ya upar “Nayi mail” chuno", "Only Outlook can answer in that mail — press “Outlook”, or choose “New mail” above") : "";
      if (w) return toast(w, true);
    }
    const bcc = bulk ? bulkList.map((l) => l.email).join(",") : "";
    const parts = { to: bulk ? S.me.email : toList.join(","), cc: cc.join(","), bcc, subject, body: mdToPlain(text) };
    // Gmail + banner + script ready → the script makes a real Gmail draft (template + banner) and we open it
    if (provider === "gmail" && draftOk && (bannerOn() || attNow())) { if (attNow()) preUpload(); return openGmailDraft({ parts, text, toList, cc, bulk, bulkList, lead, opts, tplId: tplId(), fu: $("#cFu", m)?.checked, m, att: attNow(), pre: attNow() ? preUp : null, scriptV }); }
    // Outlook connected → a real Outlook draft (template + banner + open tracking + read receipt)
    if (provider === "outlook" && outlookReady()) {
      if (S.me.mail_provider !== "outlook") { S.me.mail_provider = "outlook"; sb.from("profiles").update({ mail_provider: "outlook" }).eq("id", S.me.id).then(() => {}, () => {}); }
      return openOutlookDraft({ m, btn, parts, text, toList, cc, bulk, bulkList, opts, tplId: tplId(), fu: $("#cFu", m)?.checked, attNow, attRe: () => { makeAtt(); return attNow(); },
        loop: loop?.use() || null, loopNew: () => loop?.newMail() });
    }
    let url = composeUrl(provider, parts), copied = false;
    if (url.length > URL_LIMIT[provider]) { url = composeUrl(provider, { ...parts, body: "" }); copyRich(text); copied = true; }
    if (!openTab(url)) showFallback(url, PROVIDERS.find((p) => p[0] === provider)[1]);
    if (provider !== S.me.mail_provider) { S.me.mail_provider = provider; sb.from("profiles").update({ mail_provider: provider }).eq("id", S.me.id).then(() => {}, () => {}); }
    logEmail({ provider, subject, text, toList, cc, opts, tplId: tplId(), bulkList, fu: $("#cFu", m)?.checked }).catch(fail);
    if (attNow()) { attachByHand(attNow()); if (!$("#cFallback", m).innerHTML) closeModal(); return; }
    toast(copied ? L("Message lamba tha — body clipboard mein copy hai, compose mein Ctrl+V / Cmd+V karo", "Long message — the body is on your clipboard, paste it in the compose window") : `✉️ ${PROVIDERS.find((p) => p[0] === provider)[1]} mein draft ready — wahan Send dabao`);
    if (!$("#cFallback", m).innerHTML) closeModal();
  }));

  // ---- WHATSAPP ----
  $$("[data-wa]", m).forEach((btn) => btn.addEventListener("click", () => {
    const ph = $("#cPh", m)?.value;
    if (!ph) return toast("Number nahi hai", true);
    const text = mdToWhatsApp(fillTemplate(body.value, ctx));
    const wa1 = opts.attach?.wa ? atts.find((x) => x.on) : null, pdfOn = !!wa1, attVal = wa1?.val || null;
    if (pdfOn && !attVal) return toast(L("PDF abhi ban raha hai — 2 second ruko, phir dabao", "The PDF is still being made — wait 2 seconds and press again"), true);
    const fu = !!$("#cFu", m)?.checked;
    const logWa = () => { if (lead && canWork(lead)) {
      sb.from("activities").insert({ lead_id: lead.id, kind: "whatsapp", body: "💬 WhatsApp: " + (pdfOn ? "📎 " + attVal.name + " · " : "") + text.slice(0, 280) }).then(({ error }) => { if (error) fail(error); else HOOK.softRefresh(); });
      // same rule as a sent mail: 3 days on, unless the lead already has a follow-up still to come
      if (fu) { const now = new Date().toISOString();
        sb.from("leads").update({ next_follow_up: new Date(Date.now() + 3 * 864e5).toISOString() }).eq("id", lead.id).or(`next_follow_up.is.null,next_follow_up.lt.${now}`)
          .then(({ error }) => { if (error) fail(error); else HOOK.softRefresh(); }); }
    } };
    // phone: the share sheet sends the PDF itself (choose WhatsApp → the customer); computer: WhatsApp opens + the PDF is downloaded to attach
    if (pdfOn && btn.dataset.wa === "app" && matchMedia("(pointer: coarse)").matches && navigator.canShare) {
      const file = new File([attVal.blob], attVal.name, { type: "application/pdf" });
      if (navigator.canShare({ files: [file] })) {
        navigator.clipboard?.writeText(text).catch(() => {});
        navigator.share({ files: [file], text }).catch(() => {});
        logWa(); toast(L("📎 WhatsApp chuno → customer chuno → Send (message bhi copy hai)", "📎 Pick WhatsApp → the customer → Send (the message is copied too)"), false, 9000);
        closeModal(); opts.onSent?.(); return;
      }
    }
    const url = waUrl(ph, text, btn.dataset.wa === "web");
    if (!openTab(url)) showFallback(url, "WhatsApp");
    logWa();
    if (pdfOn) { saveBlob(attVal.blob, attVal.name); toast(L(`📎 ${attVal.name} download ho gaya — WhatsApp chat mein attach (📎 ya drag) karke Send karo`, `📎 ${attVal.name} downloaded — attach it in the WhatsApp chat (📎 or drag) and press Send`), false, 10000); }
    else toast("💬 WhatsApp khul raha hai — wahan Send dabao");
    if (!$("#cFallback", m).innerHTML) closeModal();
    opts.onSent?.();
  }));
}

// ---------------------------------------------------------------------
//  "Sent" means sent (migration 122): the CRM only opens Gmail / Outlook — it can't see the Send button.
//  A mail it writes down is a draft until: the customer opens it / replies (automatic), or the person
//  says "yes, sent" — asked once when they come back to the CRM tab.
// ---------------------------------------------------------------------
let askSent = null;
function askSentLater(ids, subject, many, link = null) {
  if (!ids.length) return;
  askSent = { ids, subject, many, link, at: Date.now() };
  if (askSentLater.on) return; askSentLater.on = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !askSent || Date.now() - askSent.at < 4000) return;
    const a = askSent; askSent = null;
    if (Date.now() - a.at > 6 * 3600e3) return;                  // much later → it stays in "Confirm karo"
    setTimeout(() => confirmSent(a), 400);
  });
}
async function confirmSent(a) {
  const yes = await confirmBox(a.many ? L(`${a.many} logon ko mail bhej diya?`, `Did the mail to ${a.many} people go out?`) : L(`“${a.subject || "(no subject)"}” — Send dabaya?`, `“${a.subject || "(no subject)"}” — did you press Send?`),
    L("✓ Haan, bhej diya", "✓ Yes, sent it"), { title: L("Mail bhej diya?", "Mail sent?"), icon: "✉️", cancel: L("Nahi / abhi nahi", "No / not yet"), focusNo: true });
  if (!yes) {
    // remembered: opening your own draft again no longer counts as "the customer opened it" (migration 140)
    sb.rpc("mail_not_sent", { p_ids: a.ids }).then(({ error }) => error && console.warn(error));
    if (a.link) return toastAction(L("📝 Draft mein rakha. Outlook mein mail nahi khuli?", "📝 Kept as a draft. Did the mail not open in Outlook?"), L("Mail kholo", "Open the mail"), () => openTab(a.link), 20000);
    return toast(L("📝 Draft mein rakha — Inbox → Sent → “Confirm karo” se baad mein bata sakte ho", "📝 Kept as a draft — confirm it later in Inbox → Sent → “To confirm”"));
  }
  await markSent(a.ids);
}
async function markSent(ids) {
  const { error } = await sb.rpc("mail_draft", { p_ids: ids, p_do: "sent" });     // mine, or a teammate's for a manager / admin (migration 237)
  if (error) return fail(error);
  toast(L("✉️ Sent mein daal diya", "✉️ Marked as sent")); HOOK.softRefresh(); HOOK.refreshBadges();
}

// "Not sent": the draft leaves the list but is not deleted — if it goes out after all, it comes back under "Sent" by itself (migration 237)
async function dropDrafts(ids, after) {
  const { error } = await sb.rpc("mail_draft", { p_ids: ids, p_do: "drop" }); if (error) throw error;
  toastAction(L("✕ List se hata diya. Baad mein bhej di toh apne aap “Bheje gaye” mein aa jayegi.", "✕ Taken off the list. If it is sent later, it shows under “Sent” by itself."), L("Wapas lao", "Bring back"), async () => {
    const { error: e } = await sb.rpc("mail_draft", { p_ids: ids, p_do: "back" }); if (e) return fail(e);
    after(); HOOK.refreshBadges();
  });
  after(); HOOK.refreshBadges();
}

async function logEmail({ provider, subject, text, toList, cc, opts, tplId, bulkList, fu, track, thread = null, link = null, draft = null, loop = null }) {
  const { lead, rfq, bulk, reply } = opts;
  const qIds = (opts.quotes || (opts.quote ? [opts.quote] : [])).map((q) => q.id).filter(Boolean);
  let rows;
  if (bulk) rows = bulkList.map((l) => ({ direction: "out", lead_id: l.id, counterpart: l.email, subject, body: text, provider, template_id: tplId, bulk: true }));
  else rows = [{
    direction: "out", lead_id: lead?.id || reply?.lead_id || null, rfq_id: rfq?.id || reply?.rfq_id || null,
    counterpart: toList.join(", "), cc: cc.join(", ") || null, subject, body: text, provider, template_id: tplId,
    ...(track?.token ? { track_token: track.token, track_links: track.links } : {}),
    ...(thread ? { thread_id: String(thread).slice(0, 300) } : {}),   // Outlook conversation: a reply in it counts, whoever sends it
    ...(draft?.id ? { draft_id: String(draft.id).slice(0, 400), ...(draft.mid ? { draft_mid: String(draft.mid).slice(0, 500) } : {}) } : {}),   // which draft went out (migration 255)
    ...(qIds.length > 1 ? { quote_ids: qIds.slice(0, 20) } : {}),
    ...(qIds.length ? { quote_id: qIds[0] } : {}),   // Quotations → Send: the reply view shows this quotation (migration 160)
    ...(fu && lead ? { fu_days: 3 } : {}),     // the lead's follow-up date is set when the mail is really sent (migration 140)
  }];
  // keep lead/RFQ links only where this user may work on them (RLS would reject otherwise)
  for (const r of rows) {
    if (r.lead_id && !(isMgr() || (bulk ? bulk.find((l) => l.id === r.lead_id) && canWork(bulk.find((l) => l.id === r.lead_id)) : lead ? canWork(lead) : false))) r.lead_id = null;
    if (r.rfq_id && !(isMgr() || (rfq && canWork(rfq)))) r.rfq_id = null;
  }
  const ids = [];
  for (let i = 0; i < rows.length; i += 100) {
    const { data: got, error } = await sb.from("email_messages").insert(rows.slice(i, i + 100)).select("id");
    if (error) throw error;
    (got || []).forEach((x) => ids.push(x.id));
  }
  askSentLater(ids, subject, bulk ? rows.length : 0, link);
  if (lead && !bulk && canWork(lead)) {
    const upd = {};
    if (!lead.email && toList[0]) upd.email = toList[0];
    if (Object.keys(upd).length) await sb.from("leads").update(upd).eq("id", lead.id);
  }
  if (rfq && !rfq.email && toList[0] && canWork(rfq)) await sb.from("rfqs").update({ email: toList[0] }).eq("id", rfq.id);
  const seen = loop?.id || (reply && !reply.is_read ? reply.id : null);          // answered = read
  if (seen) await sb.from("email_messages").update({ is_read: true }).eq("id", seen).eq("is_read", false);
  HOOK.softRefresh(); HOOK.refreshBadges();
  opts.onSent?.();
}

function saveAsTemplate(channel, subject, body, { products = [], stage = null } = {}) {
  const m = modal({
    title: "Template save karo",
    body: `<label class="f">Naam</label><input class="input" id="tN" maxlength="80" placeholder="e.g. Workstation offer" value="${h(products.length ? products.slice(0, 3).join(" + ") + (channel === "email" ? " — intro mail" : " — WhatsApp") : "")}">
      ${products.length ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="tP" checked> ${L("In products ke leads pe apne aap aaye", "Pick it automatically for leads with these products")}: <b>${h(products.join(", "))}</b></label>` : ""}
      ${isMgr() ? `<label class="check" style="margin-top:10px"><input type="checkbox" id="tS"> Poori team ke liye (company template)</label>` : ""}
      <p class="mu" style="font-size:12.5px">Tip: company naam ki jagah <span class="mono">{{company}}</span>, contact ke liye <span class="mono">{{contact_name|Sir/Madam}}</span> likho — har lead ke liye apne aap bhar jayega.</p>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="tGo">Save</button>`,
  });
  $("#tGo", m).onclick = (e) => busy(e.target, async () => {
    const name = $("#tN", m).value.trim(); if (!name) return toast("Naam daalo", true);
    const tag = !!$("#tP", m)?.checked;
    const { error } = await sb.from("message_templates").insert({ channel, name, subject: subject || null, body, is_shared: !!$("#tS", m)?.checked, owner_id: S.me.id, lang: getLang(),
      ...(tag ? { products: products.slice(0, 30), stage } : {}) });
    if (error) throw error; tplAt = 0; closeModal(); toast("Template saved ✔");
  });
}

// ---------------------------------------------------------------------
//  TEMPLATES PAGE
// ---------------------------------------------------------------------
export async function viewTemplates(el) {
  const ch = el.dataset.ch || "email", lf = el.dataset.lf || getLang();
  const list = (await loadTemplates(true)).filter((t) => t.channel === ch && (lf === "all" || (t.lang || "en") === lf));
  const sample = tplContext({ lead: { company: "Sample Technologies Pvt Ltd", contact_name: "Mr. Sharma", city: "Mumbai", products: ["HP Workstations"] }, rfq: null });
  sample.due_date = dOnly(new Date(Date.now() + 30 * 864e5).toLocaleDateString("en-CA"));
  el.innerHTML = `
    <div class="toolbar"><div class="chips boxes"><button class="chip ${ch === "email" ? "on" : ""}" data-ch="email">✉️ Email</button><button class="chip ${ch === "whatsapp" ? "on" : ""}" data-ch="whatsapp">💬 WhatsApp</button></div>
      <div class="chips boxes one">${[["hinglish", "Hinglish"], ["en", "English"], ["all", L("Dono languages", "Both languages")]].map(([k, l]) => `<button class="chip ${lf === k ? "on" : ""}" data-lf="${k}">${l}</button>`).join("")}</div>
      <span class="sp" style="flex:1"></span><button class="btn primary" id="tNew">${ic("plus")} Naya template</button></div>
    <div class="queue">${list.map((t) => `
      <div class="card" style="padding:14px 16px;min-width:0"><div class="row tpl-row" style="flex-wrap:nowrap">
        <div style="min-width:0;flex:1"><b>${h(t.name)}</b> ${t.is_shared ? '<span class="badge acc">Company</span>' : '<span class="badge">Mera</span>'} ${t.stage ? `<span class="badge">${h(t.stage)}</span>` : ""} <span class="badge">${(t.lang || "en") === "en" ? "EN" : "Hinglish"}</span>
          ${(t.products || []).length ? `<div style="margin-top:4px">🏷️ ${t.products.map((p) => `<span class="badge info" style="margin:0 4px 2px 0">${h(p)}</span>`).join("")}</div>` : ""}
          ${t.subject ? `<div class="mu" style="font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Subject: ${h(fillTemplate(t.subject, sample))}</div>` : ""}</div>
        <button class="btn sm" data-tv="${t.id}">👁</button>
        ${(!t.is_shared && t.owner_id === S.me.id) || isMgr() ? `<button class="btn sm" data-te="${t.id}">Edit</button>` : ""}
        <button class="btn sm" data-td="${t.id}">Copy</button>
        ${(!t.is_shared && t.owner_id === S.me.id) || isMgr() ? `<button class="btn sm danger" data-tx="${t.id}" aria-label="Delete">${ic("trash")}</button>` : ""}
      </div></div>`).join("") || '<div class="card empty">Abhi koi template nahi</div>'}</div>`;
  $$("[data-ch]", el).forEach((b) => b.onclick = () => { el.dataset.ch = b.dataset.ch; viewTemplates(el); });
  $$("[data-lf]", el).forEach((b) => b.onclick = () => { el.dataset.lf = b.dataset.lf; viewTemplates(el); });
  const get = (id) => list.find((t) => t.id === +id);
  $("#tNew", el).onclick = () => templateEditor({ channel: ch, body: "", subject: "", lang: lf === "all" ? getLang() : lf }, () => viewTemplates(el));
  $$("[data-te]", el).forEach((b) => b.onclick = () => templateEditor(get(b.dataset.te), () => viewTemplates(el)));
  $$("[data-td]", el).forEach((b) => b.onclick = () => { const t = get(b.dataset.td); templateEditor({ ...t, id: null, name: t.name + " (copy)", is_shared: false, owner_id: S.me.id }, () => viewTemplates(el)); });
  $$("[data-tv]", el).forEach((b) => b.onclick = () => { const t = get(b.dataset.tv); modal({ title: t.name, wide: true, body: `${t.subject ? `<p><b>Subject:</b> ${h(fillTemplate(t.subject, sample))}</p>` : ""}<div class="script" style="background:var(--surface);border:1px solid var(--line)">${mdToHtml(fillTemplate(t.body, sample))}</div><p class="mu" style="font-size:12px">Preview sample data ke saath.</p>` }); });
  $$("[data-tx]", el).forEach((b) => b.onclick = async () => {
    if (!(await confirmBox(L(`"${get(b.dataset.tx).name}" delete karna hai?`, `Delete "${get(b.dataset.tx).name}"?`), "Delete"))) return;
    const { error } = await sb.from("message_templates").delete().eq("id", +b.dataset.tx); if (error) return fail(error);
    tplAt = 0; toast("Deleted"); viewTemplates(el);
  });
}
function templateEditor(t, done) {
  const isEmail = t.channel === "email";
  const m = modal({
    title: t.id ? "Template edit" : "Naya template", wide: true,
    body: `<div class="grid3">
      <div><label class="f">Naam *</label><input class="input" id="eN" maxlength="80" value="${h(t.name || "")}"></div>
      <div><label class="f">Kahan use ho</label><select class="input" id="eU">${[["any", "Leads + RFQs"], ["lead", "Sirf leads"], ["rfq", "Sirf RFQs"]].map(([k, l]) => `<option value="${k}" ${k === (t.use_for || "any") ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label class="f">Language</label><select class="input" id="eL">${[["hinglish", "Hinglish"], ["en", "English"]].map(([k, l]) => `<option value="${k}" ${k === (t.lang || getLang()) ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div><label class="f">Auto-select stage</label><select class="input" id="eS"><option value="">—</option>${[["new", "Naya lead"], ["followup", "Follow-up (reply nahi aaya)"], ["interested", "Interested"], ["quote", "Quote bheja"], ["demo", "Demo / meeting"], ["rfq", "RFQ"]].map(([k, l]) => `<option value="${k}" ${k === t.stage ? "selected" : ""}>${l}</option>`).join("")}</select></div></div>
      ${isEmail ? `<label class="f">Subject</label><input class="input" id="eSub" maxlength="300" value="${h(t.subject || "")}">` : ""}
      <div class="row" style="margin:12px 0 4px"><label class="f" style="margin:0">Message</label><span style="flex:1"></span>
        <select class="input" id="eVar" style="width:auto;height:28px"><option value="">+ Variable daalo</option>${TPL_VARS.map((v) => `<option>${v}</option>`).join("")}</select>
        <button type="button" class="btn sm" id="eB"><b>B</b></button></div>
      <textarea class="input" id="eBody" style="min-height:300px;font-size:13.5px">${h(t.body || "")}</textarea>
      <p class="mu" style="font-size:12px"><span class="mono">**bold**</span> · <span class="mono">{{contact_name|Sir/Madam}}</span> = contact naam, nahi ho toh "Sir/Madam"</p>
      <label class="f">🏷️ ${L("Kin products ke liye — in products wale lead pe ye template apne aap chunega (khaali = sab ke liye)", "For which products — picked automatically for leads with these products (empty = for everyone)")}</label><div id="eP"></div>
      ${isMgr() ? `<label class="check"><input type="checkbox" id="eSh" ${t.is_shared ? "checked" : ""}> Company template (poori team dekh payegi)</label>` : ""}`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="eGo">Save</button>`,
  });
  const ta = $("#eBody", m);
  const tagP = productPicker($("#eP", m), t.products || [], () => {}, { cats: true });
  $("#eVar", m).onchange = (e) => { if (!e.target.value) return; ta.setRangeText(`{{${e.target.value}}}`, ta.selectionStart, ta.selectionEnd, "end"); e.target.value = ""; ta.focus(); };
  $("#eB", m).onclick = () => { const a = ta.selectionStart, b = ta.selectionEnd; if (a === b) return; ta.setRangeText("**" + ta.value.slice(a, b) + "**", a, b, "select"); };
  $("#eGo", m).onclick = (e) => busy(e.target, async () => {
    const row = { channel: t.channel, lang: $("#eL", m).value, name: $("#eN", m).value.trim(), use_for: $("#eU", m).value, stage: $("#eS", m).value || null,
      subject: isEmail ? $("#eSub", m).value.trim() || null : null, body: ta.value.trim(), is_shared: isMgr() ? $("#eSh", m).checked : false,
      products: (await tagP).get().slice(0, 30) };
    if (!row.name || !row.body) return toast("Naam aur message zaroori hain", true);
    const res = t.id ? await sb.from("message_templates").update(row).eq("id", t.id) : await sb.from("message_templates").insert({ ...row, owner_id: S.me.id });
    if (res.error) throw res.error;
    tplAt = 0; closeModal(); toast("Template saved ✔"); done?.();
  });
}

// ---------------------------------------------------------------------
//  INBOX (replies) + SENT + FOLLOW-UP DUE
// ---------------------------------------------------------------------
const IB = { tab: "replies", f: "open", sf: "all", team: false, q: "" };   // sf = Sent filter: all | opened | unopened | replied
// a mail the CRM only opened in Gmail / Outlook: never shown as if it had gone out
export const draftTag = (r) => r.sent_state === "draft" ? ` <span class="badge" title="${h(L("CRM ne ye mail kholi thi. Send hua ya nahi, abhi pata nahi.", "The CRM opened this mail. Whether it was sent is not known yet."))}">📝 ${L("Draft, abhi bheji nahi", "Draft, not sent yet")}</span>` : "";
// 👁 opened 2× · 3 h ago (✔ = Outlook read receipt, 🔗 = clicked a link)
export function openChip(r) {
  if (!r.track_token && !r.opened_at) return "";
  if (!r.opened_at) return r.replied ? "" : `<span class="badge" title="${h(L("Customer ka kholna abhi nahi dikha. Unke mail mein images band hon toh khola hua bhi nahi dikhta. Aapka ya office ka kholna nahi gina jata.", "The customer's opening has not been seen. If images are blocked in their mail, an opened mail does not show either. Your own or your office's opening is not counted."))}">📭 ${L("Kholna nahi dikha", "No open seen")}</span> `;
  const via = r.open_via === "receipt" ? "Outlook read receipt" : r.open_via === "image" ? "" : r.open_via || "";
  const tip = `${L("Customer ne khola", "Opened by the customer")} · ${L("pehli baar", "first")}: ${dt(r.opened_at)}${via ? " · " + via : ""}${r.click_count ? ` · ${r.click_count} link click` : ""}`;
  return `<span class="badge info" title="${h(tip)}">👁 ${L("Khola", "Opened")} ${r.open_count || 1}× · ${h(ago(r.last_open_at))}${r.receipt_at ? " ✔" : ""}${r.click_count ? " 🔗" : ""}</span> `;
}
export async function viewInbox(el, params = {}) {
  const team = IB.team && isMgr();
  IB.open = params.id || null;
  if (IB.tab === "opened") { IB.tab = "sent"; IB.sf = "opened"; }   // old "Opened" tab → Sent + filter
  const opView = IB.tab === "sent" && IB.sf === "opened";   // newest open first
  const msP = Promise.resolve(sb.rpc("mail_status"));          // runs while the list loads
  let dq = sb.from("email_messages").select("id", { count: "exact", head: true }).eq("direction", "out").eq("sent_state", "draft").is("dropped_at", null);
  if (!team) dq = dq.eq("user_id", S.me.id);
  const dnP = Promise.resolve(dq).then((r) => r.count || 0, () => 0);
  // One query per tab. `ids` = fetch just these mails (the extra ones the server search found), else the latest 300 / 400.
  const tabQuery = (ids) => {
    let q;
    if (IB.tab === "replies") {
      q = sb.from("email_messages").select("id, user_id, lead_id, rfq_id, reply_to, counterpart, counterpart_name, subject, snippet, intent, is_read, archived, created_at, thread_url, provider, files, leads(company, status, owner_id)")
        .eq("direction", "in").order("created_at", { ascending: false });
      if (IB.f === "archived") q = q.eq("archived", true); else q = q.eq("archived", false);
      if (IB.f === "unread") q = q.eq("is_read", false).or(NOT_AUTO);
      if (IB.f === "action") q = q.in("intent", ["approved", "interested", "quote_request"]);
      if (IB.f === "no") q = q.eq("intent", "not_interested");
      if (IB.f === "auto") q = q.in("intent", ["auto_reply", "bounce"]);
      if (IB.f === "open") q = q.or(NOT_AUTO);      // a mail that did not arrive must be seen; only out-of-office mails are kept aside
      q = ids ? q.in("id", ids) : q.limit(300);
    } else {
      q = sb.from("email_messages").select("id, user_id, lead_id, rfq_id, counterpart, cc, subject, created_at, sent_at, bulk, direction, sent_state, sent_how, track_token, open_count, click_count, opened_at, last_open_at, open_via, receipt_at, leads(company, status, owner_id, reply_count, last_reply_at), rfqs(rfq_no, company)")
        .eq("direction", "out").is("dropped_at", null);
      q = opView ? q.not("opened_at", "is", null).order("last_open_at", { ascending: false })
        : IB.tab === "confirm" ? q.order("created_at", { ascending: false }) : q.order("sent_at", { ascending: false, nullsFirst: false });
      if (IB.tab === "sent" && IB.sf === "unopened") q = q.not("track_token", "is", null).is("opened_at", null);
      q = ids ? q.in("id", ids) : q.limit(opView ? 200 : 400);
    }
    if (!team) q = q.eq("user_id", S.me.id);
    return q;
  };
  // answers by the mail they answer (reply_to, migration 234): only that mail is "Replied", not every mail to the same company
  const ans = new Map(), lost = new Map(), lastFrom = new Map();
  const seenLead = new Set();
  const prepSent = (data) => {
    let out = (data || []).filter((r) => IB.tab === "confirm" ? r.sent_state === "draft" : r.sent_state !== "draft").map((r) => {
      const to = splitEmails(r.counterpart), bad = (e) => lost.get(r.id)?.has(e.toLowerCase()), failed = [...to, ...splitEmails(r.cc)].filter(bad);
      const last = [r.lead_id && lastFrom.get("L" + r.lead_id), ...to.map((e) => lastFrom.get(e.toLowerCase()))].filter((x) => x && x > (r.sent_at || r.created_at)).sort().pop();
      return { ...r, replied: ans.get(r.id), failed, dead: to.length > 0 && to.every(bad), other: !ans.has(r.id) && last, age: (Date.now() - new Date(r.sent_at || r.created_at)) / 864e5 };
    });
    if (IB.tab === "sent" && IB.sf === "replied") out = out.filter((r) => r.replied);
    if (IB.tab === "sent" && IB.sf === "unopened") out = out.filter((r) => !r.replied);   // an answer means it was read
    // Follow-up: per lead only the newest mail counts (one sent yesterday = nothing to chase yet)
    if (IB.tab === "due") out = out.filter((r) => r.lead_id && !seenLead.has(r.lead_id) && seenLead.add(r.lead_id) && !r.replied && !r.other && !r.dead && r.age >= 3 && !["won", "lost", "junk"].includes(r.leads?.status));
    return out;
  };
  let rows = [], sentRows = [];
  if (IB.tab === "replies") {
    const { data, error } = await tabQuery(); if (error) throw error; rows = data || [];
  } else {
    const [{ data, error }, { data: ins }] = await Promise.all([tabQuery(),
      sb.from("email_messages").select("id, reply_to, lead_id, counterpart, intent, snippet, created_at").eq("direction", "in").not("reply_to", "is", null).gte("created_at", new Date(Date.now() - 365 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(1000)]);
    if (error) throw error;
    (ins || []).forEach((r) => {
      if (r.intent === "auto_reply") return;
      if (r.intent === "bounce") { if (!lost.has(r.reply_to)) lost.set(r.reply_to, new Set()); notReached(r.snippet).forEach((e) => lost.get(r.reply_to).add(e)); return; }
      ans.set(r.reply_to, { id: r.id, at: r.created_at });                // newest first → the first answer stays
      for (const k of [r.lead_id && "L" + r.lead_id, r.counterpart]) if (k && !lastFrom.has(k)) lastFrom.set(k, r.created_at);
    });
    sentRows = prepSent(data);
  }
  const [{ data: ms }, draftN] = await Promise.all([msP, dnP]);
  if (IB.tab === "confirm" && !draftN) IB.tab = "sent";
  const msOk = ms?.connected, olReady = outlookReady();
  const stale = msOk && ms.last_sync && Date.now() - new Date(ms.last_sync) > 15 * 60e3;
  // ---- search (v206): filters the loaded mails at once (no reload, the open mail stays open); the server then
  // looks through older mails + inside the mail text (mail_search, migration 152) and adds what it finds.
  const fold = (x) => String(x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const words = () => [...new Set(fold(IB.q).split(/\s+/).filter(Boolean))].slice(0, 8);
  const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hl = (t, w) => { t = String(t ?? ""); if (!w.length) return h(t);
    return t.split(new RegExp("(" + w.map(reEsc).join("|") + ")", "gi")).map((p, i) => i % 2 ? `<mark>${h(p)}</mark>` : h(p)).join(""); };
  const hay = (r) => fold([r.leads?.company, r.counterpart_name, r.counterpart, r.subject, r.snippet, r.rfqs?.company, r.rfqs?.rfq_no, team ? userName(r.user_id) : "", String(r.intent || "").replace(/_/g, " ")].join(" "));
  let seq = 0, deepIds = new Set(), deepQ = "", deepState = "", deepMax = false;
  const shown = (list) => { const w = words(); if (!w.length) return list;
    const dq = deepQ === w.join(" ");
    return list.filter((r) => { const s = hay(r), loc = w.every((x) => s.includes(x)); r._deep = !loc && dq && deepIds.has(r.id); return loc || r._deep; }); };
  const deepTag = `<span class="badge" title="${h(L("Ye shabd mail ke text mein mila", "This word was found in the mail text"))}">🔎 ${L("mail ke andar", "in the mail")}</span>`;
  const noHit = () => `<b>${h(L(`“${IB.q.trim()}” se kuch nahi mila`, `Nothing found for “${IB.q.trim()}”`))}</b>${deepState === "busy" || deepState === "wait" ? L("Purani mails mein bhi dhoond raha hoon…", "Also looking through older mails…") : L("Spelling check karo ya kam shabd likho. Upar doosra tab bhi dekh lo.", "Check the spelling or try fewer words. Also try another tab above.")}`;
  const TABS = [["replies", "📩", "Replies"], ["sent", "📤", L("Sent", "Sent")], ...(draftN || IB.tab === "confirm" ? [["confirm", "📝", L("Confirm karo", "To confirm"), draftN]] : []),
    ["due", "⏰", "Follow-up"]];
  const refocus = document.activeElement?.id === "ibQ" && el.contains(document.activeElement);
  el.innerHTML = `
  <div class="ib-head">
    <div class="qtabs ib-tabs" role="tablist">${TABS.map(([k, i, l, n]) => `<button class="qtab ${IB.tab === k ? "on" : ""}" data-ibt="${k}" role="tab" aria-selected="${IB.tab === k}"><span class="ib-ic" aria-hidden="true">${i}</span>${l}${n ? `<span class="qtab-n on">${n}</span>` : ""}</button>`).join("")}</div>
    <div class="ib-sync">${(() => {
      const olFree = /@(gmail|googlemail|yahoo|ymail|rediffmail|hotmail|live|outlook|icloud|aol|proton(mail)?)\./i.test(S.me.email || "");   // no Microsoft 365 mailbox behind it
      const srv = outlookServer(), linked = !!S.me.outlook_on;   // server mode: read only if this user logged in to Outlook from the CRM
      const olOn = olReady && (srv ? !olFree && linked : outlookConnected());
      const gm = `<div class="ib-acc ${msOk ? "on" : ""}" title="${h(stale ? L("Apps Script mein purana code ho sakta hai — Gmail setup kholke naya code paste karo", "Apps Script may have an old code — open Gmail setup and paste a new code") : "")}">
        <span class="ib-dot ${msOk ? (stale ? "warn" : "ok") : ""}" aria-hidden="true"></span><b>Gmail</b>
        <span class="mu">${msOk ? (stale ? L("sync ruka hua", "sync stopped") : ms.last_sync ? h(ago(ms.last_sync)) : L("pehli sync baaki", "waiting for first sync")) : L("connect nahi", "not connected")}</span>
        <button class="btn sm ghost icon" id="ibGmail" title="${h(msOk ? "Gmail setup" : "Gmail connect")}" aria-label="${h(msOk ? "Gmail setup" : "Gmail connect")}">⚙️</button></div>`;
      const ol = `<div class="ib-acc ${olOn ? "on" : ""}">
        <span class="ib-dot ${olOn ? "ok" : ""}" aria-hidden="true"></span><b>Outlook</b>
        <span class="mu" ${olFree && outlookServer() ? `title="${h(L("Aapka CRM email Gmail / free email hai — server sirf office (Microsoft 365) mailbox padh sakta hai", "Your CRM email is a Gmail / free address — the server can only read office (Microsoft 365) mailboxes"))}"` : ""}>${olOn ? (srv ? L("connected · har minute", "connected · every minute") : L("connected", "connected")) : olFree && srv ? L("office email chahiye", "needs an office email") : L("login nahi", "not logged in")}</span>
        ${olReady && srv && linked && !olFree ? `<button class="btn sm ghost icon" id="ibOlOff" title="${h(L("Outlook logout — server aapka mailbox padhna band kar dega", "Outlook logout — the server stops reading your mailbox"))}" aria-label="Outlook logout">⏏</button>` : ""}
        ${olReady && olFree && srv ? "" : olReady && srv && linked && !olFree ? `<button class="btn sm ghost icon" id="ibOlNow" title="${h(L("Abhi sync karo", "Sync now"))}" aria-label="${h(L("Abhi sync karo", "Sync now"))}">🔄</button>` + (outlookConnected() ? "" : `<button class="btn sm ghost" id="ibOutlook" title="${h(L("Replies server se apne aap aate hain. Ye sirf mail mein banner + open tracking ke liye ek baar Microsoft login hai", "Replies come in by themselves from the server. This one-time Microsoft sign-in is only for the banner + open tracking in your mails"))}">🔗 ${L("Tracking on karo", "Turn on tracking")}</button>`) : olReady ? `<button class="btn sm ghost" id="ibOutlook" title="${h(outlookConnected() ? L("Abhi sync karo", "Sync now") : L("Outlook connect karo", "Connect Outlook"))}">${outlookConnected() ? "🔄 Sync" : "🔗 " + L("Connect", "Connect")}</button>` : `<button class="btn sm ghost" id="ibOutHelp">${L("Setup?", "Setup?")}</button>`}</div>`;
      return (S.me.mail_provider || "gmail") === "outlook" ? ol + gm : gm + ol;
    })()}
    </div>
  </div>
  ${msOk && (ms.script_v || 1) < 5 ? `<div class="banner" style="margin:0 0 14px">📎 <div><b>${L("Naya: quotation PDF Gmail draft mein apne aap + mail ki photos / files CRM mein", "New: the quotation PDF attaches itself to Gmail drafts + mail pictures / files come into the CRM")}</b> — <span>${L("Quotation Email karte hi PDF draft mein lagi milegi. Customer ki photo / screenshot / PDF yahan dikhegi aur ticket ke saath engineer tak jaayegi. Gmail code ek baar update karo: <b>Naya code banao</b> → Apps Script mein paste → Save → <b>setup</b> Run.", "When you email a quotation, its PDF is already in the draft. Customers' photos / screenshots / PDFs show here and go with the ticket to the engineer. Update your Gmail code once: <b>Make a new code</b> → paste in Apps Script → Save → Run <b>setup</b>.")}</span></div><button class="btn sm primary right" id="ibUpd">${L("Update", "Update")}</button></div>` : ""}
  <div class="toolbar ib-bar">
    <div class="ib-search grow"><span class="ib-sic">${ic("search")}</span><input class="input" id="ibQ" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" aria-label="${h(L("Mail dhoondo", "Search mails"))}" placeholder="${h(L("Company, naam, email, subject, mail ka text…", "Company, name, email, subject, mail text…"))}" value="${h(IB.q)}"><button type="button" class="ib-x" id="ibX" ${IB.q ? "" : "hidden"} title="${h(L("Saaf karo (Esc)", "Clear (Esc)"))}" aria-label="${h(L("Search saaf karo", "Clear search"))}">✕</button><kbd class="ib-kbd" ${IB.q ? "hidden" : ""} title="${h(L("Kahin se bhi / dabao", "Press / from anywhere"))}">/</kbd></div>
    ${IB.tab === "sent" ? `<select class="input" id="ibSF" style="width:auto" aria-label="${h(L("Sent mails filter", "Filter sent mails"))}">${[["all", L("Saari bheji mails", "All sent mails")], ["opened", "👁 " + L("Khole gaye (abhi wale upar)", "Opened (latest first)")], ["unopened", "📭 " + L("Kholna nahi dikha", "No open seen")], ["replied", "✅ " + L("Reply aaya", "Replied")]].map(([k, l]) => `<option value="${k}" ${IB.sf === k ? "selected" : ""}>${h(l)}</option>`).join("")}</select>` : ""}
    ${IB.tab === "replies" ? `<select class="input" id="ibF" style="width:auto">${[["open", "Saare replies"], ["unread", "Unread"], ["action", L("Order / Interested / Quote", "Order / Interested / Quote")], ["no", "Not interested"], ["auto", L("Auto-reply / Nahi pahuncha", "Auto-reply / Not delivered")], ["archived", "Archived"]].map(([k, l]) => `<option value="${k}" ${IB.f === k ? "selected" : ""}>${l}</option>`).join("")}</select>` : ""}
    ${isMgr() ? `<div class="seg-sm" role="group" aria-label="Whose mails"><button class="${team ? "" : "on"}" data-ibm="0">${L("Mere", "Mine")}</button><button class="${team ? "on" : ""}" data-ibm="1">Team</button></div>` : ""}
  </div>
  <div class="ib-hit" id="ibHit" role="status" aria-live="polite" ${IB.q.trim() ? "" : "hidden"}></div>
  ${IB.tab === "replies" ? `<div class="inbox"><div class="card ib-list" id="ibList">${listHtml()}</div>
    <div class="card ib-read" id="ibRead"><div class="empty">← Koi reply select karo</div></div></div>`
  : `${IB.tab === "confirm" && sentRows.some((r) => r.user_id === S.me.id) ? `<div class="banner" style="margin:0 0 12px;align-items:center">📝 <div style="flex:1">${h(L("Ye mails CRM ne Gmail / Outlook mein kholi thi — Send hua ya nahi, CRM ko pata nahi. Customer ne khola ya reply aaya toh apne aap “Bheje gaye” mein chali jayengi.", "The CRM opened these in Gmail / Outlook — it can't tell whether Send was pressed. If the customer opens one or replies, it moves to “Sent” by itself."))}</div>
      <button class="btn sm" id="ibAllSent">✓ ${L("Meri sab bheji thi", "All mine were sent")}</button><button class="btn sm ghost" id="ibAllDel">✕ ${L("Meri sab hatao", "Remove all mine")}</button></div>` : ""}
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Company</th><th>To</th><th>Subject</th><th>${IB.tab === "confirm" ? L("CRM ne kholi", "Opened by the CRM") : "Bheja"}</th><th>Status</th>${team ? "<th>By</th>" : ""}<th></th></tr></thead><tbody id="ibRows">${tableHtml()}</tbody></table></div></div>`}`;
  function sentRowHtml(r, w) {
    return `<tr data-lid="${r.lead_id || ""}" data-rid="${r.rfq_id || ""}"><td class="co">${hl(r.leads?.company || r.rfqs?.company || "—", w)}${r.rfqs?.rfq_no ? ` <span class="badge info">${hl(r.rfqs.rfq_no, w)}</span>` : ""}${r.bulk ? ' <span class="badge">bulk</span>' : ""}${r._deep ? deepTag : ""}</td><td class="sub">${hl(r.counterpart, w)}</td><td>${hl(r.subject || "", w)}</td><td class="sub" title="${h(dt(r.sent_at || r.created_at))}">${h(ago(r.sent_at || r.created_at))}</td>
      <td>${r.sent_state === "draft" ? `<span class="badge" title="${h(L("CRM ne mail kholi thi — Send hua ya nahi, aap batao", "The CRM opened the mail — tell us whether it was sent"))}">📝 ${L("Draft — bheja?", "Draft — sent?")}</span>`
        : `${r.dead ? "" : openChip(r)}${r.failed.length ? `<span class="badge bad" title="${h(L("Ye address galat ya band hai: ", "This address is wrong or closed: ") + r.failed.join(", "))}">❌ ${L("Nahi pahuncha", "Not delivered")}: ${h(r.failed.join(", "))}</span> ` : ""}${r.replied ? `<button type="button" class="badge good" data-ans="${r.replied.id}" title="${h(L("Reply kholo", "Open the reply"))}">✅ ${L("Reply aaya", "Replied")}</button>` : r.dead ? "" : r.other ? `<span class="badge" title="${h(L("Customer ne is mail par nahi, aapki doosri mail par jawab diya", "The customer answered another mail of yours, not this one"))}">💬 ${L("Doosri mail par jawab", "Answered another mail")}</span>` : r.age >= 3 ? `<span class="badge warn">⏳ ${Math.floor(r.age)} din, no reply</span>` : '<span class="badge">Waiting</span>'}`}</td>
      ${team ? `<td class="sub">${h(userName(r.user_id))}</td>` : ""}
      <td>${r.sent_state === "draft" ? (r.user_id === S.me.id || isAdmin() ? `<span class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn sm primary" data-snt="${r.id}">✓ ${L("Bhej diya", "Sent")}</button><button class="btn sm ghost" data-sdel="${r.id}" title="${h(L("Nahi bheja — list se hatao. Baad mein bhej di toh apne aap “Bheje gaye” mein aa jayegi.", "Not sent — take it off the list. If it is sent later, it shows under “Sent” by itself."))}">✕ ${L("Nahi bheja", "Not sent")}</button></span>` : "")
        : `<span class="row" style="gap:6px;flex-wrap:nowrap;justify-content:flex-end">${r.lead_id && !r.replied && !r.dead ? `<button class="btn sm" data-fu="${r.lead_id}">Follow-up bhejo</button>` : ""}${isAdmin() ? `<button class="btn sm ghost icon danger" data-mdel="${r.id}" title="${h(L("CRM se hatao (Gmail / Outlook mein rahega)", "Remove from the CRM (stays in Gmail / Outlook)"))}" aria-label="Delete">${ic("trash")}</button>` : ""}</span>`}</td></tr>`;
  }
  function tableHtml() {
    const w = words(), list = shown(sentRows);
    return list.map((r) => sentRowHtml(r, w)).join("") || `<tr><td colspan="7" class="empty">${w.length ? noHit() : IB.tab === "due" ? "Koi pending follow-up nahi 🎉" : IB.tab === "sent" && IB.sf === "opened" ? L("Abhi kisi customer ne CRM mail nahi khola (ya tracking wale mail abhi gaye nahi)", "No customer has opened a CRM mail yet (or no tracked mail has gone out yet)")
      : IB.tab === "sent" && IB.sf === "unopened" ? L("Saari tracked mails khul chuki hain 🎉", "Every tracked mail has been opened 🎉")
      : IB.tab === "sent" && IB.sf === "replied" ? L("Abhi kisi bheji mail ka reply nahi aaya", "No replies to sent mails yet")
      : "Abhi tak CRM se koi email nahi gaya"}</td></tr>`;
  }
  function listHtml() {
    const w = words(), list = shown(rows);
    return list.map((r) => `
      <div class="ib-item ${r.is_read ? "" : "unread"} ${String(r.id) === String(IB.open) ? "on" : ""}" data-ib="${r.id}">
        <div class="row" style="flex-wrap:nowrap;gap:6px">${r.is_read ? "" : '<span class="dot on" style="background:var(--accent);box-shadow:none"></span>'}<b class="ib-co">${hl(r.leads?.company || r.counterpart_name || r.counterpart, w)}</b><span class="mu" style="font-size:12px;margin-left:auto;white-space:nowrap">${h(ago(r.created_at))}</span></div>
        ${w.length && (r.leads?.company || r.counterpart_name) ? `<div class="ib-from">${hl(r.counterpart, w)}</div>` : ""}
        <div class="ib-sub">${r.files > 0 ? `<span title="${h(L(r.files + " photo / file", r.files + " picture(s) / file(s)"))}">📎 </span>` : ""}${hl(r.subject || "(no subject)", w)}</div>
        <div class="ib-snip">${notReached(r.snippet).length ? `${L("Is address par mail nahi pahuncha", "Did not reach")}: <b>${hl(notReached(r.snippet).join(", "), w)}</b>` : hl(onlyReply(r.snippet || ""), w)}</div>
        <div class="row" style="gap:6px;margin-top:4px">${intentBadge(r.intent)}${r._deep ? deepTag : ""}${team ? `<span class="mu" style="font-size:12px">${hl(userName(r.user_id), w)}</span>` : ""}</div>
      </div>`).join("") || (w.length ? `<div class="empty">${noHit()}</div>` : `<div class="empty"><b>Abhi koi reply nahi</b>${msOk || outlookConnected() || outlookServer() ? "CRM se bheji mail ka jab reply aayega, yahan dikhega." : "Pehle upar se Gmail / Outlook connect karo."}</div>`);
  }

  $$("[data-ibt]", el).forEach((b) => b.onclick = () => { IB.tab = b.dataset.ibt; viewInbox(el); });
  $$("[data-ibm]", el).forEach((b) => b.onclick = () => { IB.team = b.dataset.ibm === "1"; viewInbox(el); });
  const myDrafts = () => sentRows.filter((r) => r.sent_state === "draft" && r.user_id === S.me.id).map((r) => r.id);
  $("#ibAllSent", el)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const ids = myDrafts(); if (!ids.length) return;
    if (!(await confirmBox(L(`${ids.length} mail “Bheje gaye” mein daalni hain?`, `Mark ${ids.length} mail(s) as sent?`), L("Haan", "Yes")))) return;
    await markSent(ids); viewInbox(el); }));
  $("#ibAllDel", el)?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const ids = myDrafts(); if (!ids.length) return;
    if (!(await confirmBox(L(`${ids.length} draft list se hatane hain? (Ye bheji nahi gayi thi)`, `Remove ${ids.length} draft(s) from the list? (They were not sent)`), L("Haan, hatao", "Yes, remove"), { danger: true }))) return;
    await dropDrafts(ids, () => el.isConnected && S.route === "inbox" && viewInbox(el)); }));
  $("#ibF", el)?.addEventListener("change", (e) => { IB.f = e.target.value; viewInbox(el); });
  $("#ibSF", el)?.addEventListener("change", (e) => { IB.sf = e.target.value; viewInbox(el); });
  // search box: instant local filter, then the server for older mails / mail text
  const qi = $("#ibQ", el);
  const base = () => IB.tab === "replies" ? rows : sentRows;
  const hitBar = () => {
    const bar = $("#ibHit", el); if (!bar) return;
    const w = words(); bar.hidden = !w.length; if (!w.length) return;
    const n = shown(base()).length, busyNow = deepState === "busy" || deepState === "wait";
    bar.innerHTML = `<span><b>${n}${deepMax && !busyNow ? "+" : ""}</b> ${n === 1 ? L("mail mili", "mail found") : L("mails mili", "mails found")}</span>
      <span class="mu">${busyNow ? `<span class="ib-spin" aria-hidden="true"></span> ${L("purani mails + mail ka text bhi dekh raha hoon…", "also checking older mails + the mail text…")}`
        : deepState === "done" ? "✓ " + L("saari mails dekh li (mail ka text bhi)", "searched all mails (mail text too)") : deepState === "fail" ? "⚠ " + L("sirf upar wali mails mein dhoonda", "searched only the mails loaded here") : ""}</span>
      <button type="button" class="btn sm ghost" id="ibHitX">✕ ${L("Saaf karo", "Clear")}</button>`;
    $("#ibHitX", bar).onclick = () => clearQ();
  };
  const paint = () => {
    const box = IB.tab === "replies" ? $("#ibList", el) : $("#ibRows", el); if (!box) return;
    box.innerHTML = IB.tab === "replies" ? listHtml() : tableHtml();
    bindRows(); hitBar();
  };
  const newest = (k) => (a, b) => String(b[k] || "").localeCompare(String(a[k] || ""));
  const deep = async () => {
    const q = IB.q.trim(), w = words(), my = ++seq;
    if (w.join("").length < 2) { deepState = ""; return hitBar(); }
    deepState = "busy"; hitBar();
    try {
      const { data: ids, error } = await sb.rpc("mail_search", { p_q: q, p_out: IB.tab !== "replies", p_team: team, p_limit: 300 });
      if (error) throw error;
      if (my !== seq || !el.isConnected) return;
      const got = (ids || []).map((x) => +(x && typeof x === "object" ? Object.values(x)[0] : x));
      const have = new Set(base().map((r) => r.id)), miss = got.filter((id) => !have.has(id)).slice(0, 200);
      if (miss.length) {
        const { data, error: e2 } = await tabQuery(miss); if (e2) throw e2;
        if (my !== seq || !el.isConnected) return;
        if (IB.tab === "replies") rows = rows.concat(data || []).sort(newest("created_at"));
        else sentRows = sentRows.concat(prepSent(data)).sort(newest(opView ? "last_open_at" : IB.tab === "confirm" ? "created_at" : "sent_at"));
      }
      deepIds = new Set(got); deepQ = w.join(" "); deepMax = got.length >= 300; deepState = "done"; paint();
    } catch (e) { if (my === seq && el.isConnected) { deepState = "fail"; hitBar(); } }
  };
  let tLocal, tDeep;
  const clearQ = () => { clearTimeout(tLocal); clearTimeout(tDeep); seq++; IB.q = ""; qi.value = ""; deepState = ""; deepMax = false; $("#ibX", el).hidden = true; $(".ib-kbd", el).hidden = false; paint(); qi.focus(); };
  qi.oninput = () => {
    IB.q = qi.value; $("#ibX", el).hidden = !IB.q; $(".ib-kbd", el).hidden = !!IB.q;
    clearTimeout(tLocal); clearTimeout(tDeep); seq++;
    deepState = IB.q.trim() ? "wait" : ""; deepMax = false;
    tLocal = setTimeout(paint, 60); tDeep = setTimeout(deep, 450);
  };
  qi.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (qi.value) clearQ(); else qi.blur(); }
    else if (e.key === "Enter") { e.preventDefault(); clearTimeout(tLocal); paint(); qi.blur(); $("[data-ib]", el)?.click(); }
  };
  $("#ibX", el).onclick = clearQ;
  if (!IB.keys) {   // "/" from anywhere on the Inbox page → search box (once per app session)
    IB.keys = true;
    document.addEventListener("keydown", (e) => {
      const i = document.getElementById("ibQ"); if (!i || e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = document.activeElement;
      if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable) || document.querySelector("[data-modal]")) return;
      e.preventDefault(); i.focus(); i.select();
    });
  }
  if (refocus) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
  if (IB.q.trim()) { hitBar(); deep(); }
  $("#ibGmail", el).onclick = () => gmailSetup(() => viewInbox(el));
  $("#ibUpd", el)?.addEventListener("click", () => gmailSetup(() => viewInbox(el)));
  $("#ibOutlook", el)?.addEventListener("click", (e) => busy(e.target, async () => { await outlookConnect(); viewInbox(el); }));
  $("#ibOlNow", el)?.addEventListener("click", (e) => busy(e.target, async () => {
    const n = await outlookNow(true);
    toast(n ? L(`📩 ${n} naye Outlook replies`, `📩 ${n} new Outlook replies`) : L("✔ Outlook check ho gaya — naya reply nahi", "✔ Outlook checked — no new replies"));
    viewInbox(el);
  }));
  if ($("#ibOlNow", el)) outlookNow(false).then((n) => { if (n && el.isConnected) { HOOK.refreshBadges(); viewInbox(el); } });   // opening the Inbox = a fresh look
  $("#ibOutHelp", el)?.addEventListener("click", outlookHelp);
  $("#ibOlOff", el)?.addEventListener("click", async () => {
    if (!(await confirmBox(L("Outlook se logout karna hai? Server aapka mailbox padhna band kar dega (replies / RFQ nahi aayenge). Dobara Connect karke on kar sakte ho.", "Log out of Outlook? The server stops reading your mailbox (no replies / RFQs). You can Connect again any time."), L("Haan, logout", "Yes, log out")))) return;
    await outlookUnlink(); viewInbox(el);
  });
  function bindRows() {
    $$("[data-mdel]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); busy(b, async () => {
      const r = sentRows.find((x) => x.id === +b.dataset.mdel);
      const who = r ? (r.leads?.company || r.rfqs?.company || r.counterpart) : "";
      if (!(await confirmBox(L(`“${r?.subject || "(no subject)"}” — ${who} wali ye mail CRM se hatani hai? Gmail / Outlook mein bheji hui mail waise hi rahegi. Galti ho toh ↩ Undo se wapas aa jayegi.`,
        `Remove “${r?.subject || "(no subject)"}” to ${who} from the CRM? The mail itself stays in Gmail / Outlook. If it's a mistake, ↩ Undo brings it back.`), L("Haan, hatao", "Yes, remove"), { danger: true, title: L("Sent mail hatani hai?", "Remove this sent mail?") }))) return;
      const { error } = await sb.from("email_messages").delete().eq("id", +b.dataset.mdel); if (error) throw error;
      toast(L("🗑 Mail CRM se hata di", "🗑 Mail removed from the CRM")); viewInbox(el); }); });
    $$("[data-snt]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); busy(b, async () => { await markSent([+b.dataset.snt]); viewInbox(el); }); });
    $$("[data-sdel]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); busy(b, async () => {
      await dropDrafts([+b.dataset.sdel], () => el.isConnected && S.route === "inbox" && viewInbox(el)); }); });
    $$("[data-ib]", el).forEach((d) => d.onclick = () => { $$(".ib-item", el).forEach((x) => x.classList.remove("on")); d.classList.add("on"); d.classList.remove("unread"); IB.open = d.dataset.ib; history.replaceState(history.state, "", "#/inbox/" + d.dataset.ib); readMail(+d.dataset.ib, $("#ibRead", el), () => viewInbox(el, { id: d.dataset.ib })); });
    $$("[data-ans]", el).forEach((b) => b.onclick = (e) => { e.stopPropagation(); IB.tab = "replies"; IB.f = "open"; IB.q = ""; viewInbox(el, { id: b.dataset.ans }); });
    $$("[data-fu]", el).forEach((b) => b.onclick = async (e) => { e.stopPropagation(); await followupFor(+b.dataset.fu); });
    $$("tr[data-lid]", el).forEach((tr) => tr.onclick = () => (tr.dataset.lid ? HOOK.openLead(+tr.dataset.lid) : tr.dataset.rid && HOOK.go("#/rfqs/" + tr.dataset.rid)));
  }
  bindRows();
  if (params.id && IB.tab === "replies" && rows.some((r) => String(r.id) === String(params.id))) readMail(+params.id, $("#ibRead", el), () => viewInbox(el, params));
}

async function followupFor(leadId) {
  const { data: lead, error } = await sb.from("leads").select("*").eq("id", leadId).single();
  if (error) return fail(error);
  if (!(await ensureWork("lead", lead))) return;
  openComposer({ channel: "email", lead: { ...lead, reply_count: 0, email_count: Math.max(1, lead.email_count) } });
}

// show only the new reply: cut the quoted earlier mail ("On … wrote:", "-----Original Message-----", Outlook "From:/Sent:", "> …" lines)
export function onlyReply(t) {
  t = String(t || "").replace(/\r\n/g, "\n");
  const cut = [/(^|\n)[ \t]*On [\s\S]{5,300}?wrote:[ \t]*(\n|$)/i, /(^|\n)[ \t]*-{2,}\s*Original Message\s*-{2,}/i, /(^|\n)_{5,}[ \t]*\n\s*From:/i,
    /(^|\n)From: .+\n(Sent|Date): .+/i, /(^|\n)>/,
    /\s+On (Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*, \d/i, /\s+On \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}/i];   // same, squeezed onto one line
  let end = t.length;
  for (const re of cut) { const m = t.match(re); if (m && m.index > 0 && m.index < end) end = m.index; }
  const out = t.slice(0, end).replace(/\n{3,}/g, "\n\n").trim();
  return out || t.trim();
}
// the quotation this reply is about (number in the subject / text, else the latest one sent before the reply)
async function replyQuote(box, r, lead, sent = null) {
  if (!box) return;
  const QCOLS = "id, quote_no, quote_date, created_at, sent_at, import_batch, status, grand_total, items, view_count, customer_response";
  let q = null, ranked = [], also = [];
  // our last mail in this conversation had no quotation of its own (an answer in the loop) → the quotation that was mailed in it earlier
  if (sent && !sent.quote_id && !sent.quote_ids && !sent.quote_gone && r.thread_id) {
    const { data } = await sb.from("email_messages").select("quote_id, quote_ids, quote_gone").eq("direction", "out").eq("sent_state", "sent").eq("thread_id", r.thread_id).not("quote_id", "is", null)
      .lt("created_at", r.created_at).order("created_at", { ascending: false }).limit(1);
    if (data?.[0]) sent = { ...sent, ...data[0] };
  }
  // the mail we sent carried this quotation (Quotations → Send) → no guessing
  if (sent?.quote_ids) {       // several in one mail → the one the customer talks about first, the others below it
    const { data } = await sb.from("quotations").select(QCOLS).in("id", sent.quote_ids);
    const at = new Map(sent.quote_ids.map((id, i) => [id, i])), qs = (data || []).sort((a, b) => at.get(a.id) - at.get(b.id));
    if (qs.length > 1) {
      const { scoreQuotes } = await import("./proforma.js"), said = onlyReply(r.body || r.snippet || "").slice(0, 400), sc = scoreQuotes(qs, { ...r, subject: said }, said);
      q = sc[0].num || sc[0].s - sc[1].s > 2 ? sc[0].q : qs[0];          // nothing in their words points to one of them → the first
    } else q = qs[0] || null;
    also = qs.filter((x) => x !== q);
  }
  if (!q && sent?.quote_id) q = (await sb.from("quotations").select(QCOLS).eq("id", sent.quote_id).maybeSingle()).data;
  const known = !!q;
  // v299 · our mail carried a quotation that was deleted afterwards (migration 197) → say so; never guess another one
  if (!q && sent?.quote_gone?.no) {
    const g = sent.quote_gone;
    box.innerHTML = `<div class="ibq ibq-gone"><div class="ibq-ic" aria-hidden="true">📄</div><div class="ibq-m">
      <div class="ibq-t">${L("Aapki mail ke saath ye quotation gayi thi", "Your mail carried this quotation")} <b class="mono">${h(g.no)}</b>
        <span class="badge bad">🗑 ${L("Delete ho chuki hai", "Deleted since")}</span></div>
      <div class="ibq-s">${g.date ? h(dOnly(g.date)) + " · " : ""}<b>${h(inr(+g.total || 0))}</b>${g.at ? ` · ${L("delete hui", "deleted")} ${h(dOnly(g.at))}` : ""}</div>
      <div class="ibq-s">${L("Ye quotation ab CRM mein nahi hai — customer order de toh nayi quotation banao (ya Copy karke).", "This quotation is no longer in the CRM — if the customer orders, make a new one (or copy one).")}</div>
      <a href="#" class="ibq-more" data-ibq-all>${L("Is customer ki quotations dekho →", "See this customer's quotations →")}</a></div></div>`;
    $("[data-ibq-all]", box)?.addEventListener("click", (e) => { e.preventDefault(); HOOK.quotesFor(lead.id, lead.company); });
    return null;
  }
  if (!q) {
    // only quotations that actually went to the customer (a link / mail / PDF was made → sent_at), made before the reply
    const { data: qs } = await sb.from("quotations").select(QCOLS)
      .eq("lead_id", lead.id).or("status.neq.draft,sent_at.not.is.null").lte("created_at", new Date(Date.parse(r.created_at) + 864e5).toISOString())
      .order("created_at", { ascending: false }).limit(15);
    if (!qs?.length || !box.isConnected) return;
    const { scoreQuotes } = await import("./proforma.js");
    const sentText = sent ? onlyReply(sent.body || "") : "";
    const sc = scoreQuotes(qs, sent ? { ...r, subject: `${r.subject || ""} ${sent.subject || ""}` } : r, onlyReply(r.body || r.snippet || "") + "\n" + sentText), best = sc[0];
    // our mail in this conversation talked about a quotation → the best match is shown even when the guess is weaker
    const quoteMail = !!sent && /quot|proforma|offer|pricing|price/i.test(`${sent.subject || ""} ${sentText}`);
    // not sure which one it is → show nothing rather than a wrong quotation
    if (!best || !(best.num || best.s >= 15 || (quoteMail && best.s > 0)) || !box.isConnected) return;
    ranked = sc.map((x) => x.q); q = best.q;
  }
  if (!q || !box.isConnected) return null;
  const items = (q.items || []).filter((it) => !it.opt);
  const st = { sent: ["info", L("Bheji", "Sent")], won: ["good", "🏆 Won"], lost: ["bad", "Lost"] }[q.status] || ["", q.status];
  box.innerHTML = `<div class="ibq">
    <div class="ibq-ic" aria-hidden="true">📄</div>
    <div class="ibq-m">
      <div class="ibq-t">${known ? L("Aapki mail ke saath ye quotation gayi thi", "Your mail carried this quotation") : L("Ye reply is quotation ka hai", "This reply is about")} <b class="mono">${h(q.quote_no)}</b>
        <span class="badge ${st[0]}">${h(st[1])}</span>${q.view_count ? ` <span class="badge info" title="${h(L("Customer ne online dekhi", "Viewed online by the customer"))}">👁 ${num(q.view_count)}</span>` : ""}${q.customer_response === "accepted" ? ` <span class="badge good">✅ ${L("Accept ki", "Accepted")}</span>` : ""}</div>
      <div class="ibq-s">${h(dOnly(q.quote_date || q.created_at))} · ${num(items.length)} ${L("item", items.length === 1 ? "item" : "items")} · <b>${h(inr(+q.grand_total || 0))}</b></div>
      ${items.length ? `<ol class="ibq-items">${items.slice(0, 4).map((it) => `<li>${h(String(it.desc || "").slice(0, 90))}${+it.qty > 1 ? ` <b>× ${num(+it.qty)}</b>` : ""}</li>`).join("")}${items.length > 4 ? `<li class="mu">+ ${num(items.length - 4)} ${L("aur", "more")}</li>` : ""}</ol>` : ""}
      ${also.length ? `<div class="ibq-also">${L("Isi mail mein ye bhi gayi thi", "Also in that mail")}: ${also.map((x) => `<button type="button" class="btn sm" data-act="quote" data-id="${x.id}"><b class="mono">${h(x.quote_no)}</b> ${h(inr(+x.grand_total || 0))}</button>`).join(" ")}</div>` : ""}
      ${ranked.length > 1 ? `<a href="#" class="ibq-more" data-ibq-all>${L(`Is customer ki ${ranked.length} quotations dekho →`, `See this customer's ${ranked.length} quotations →`)}</a>` : ""}
    </div>
    <div class="ibq-b"><button class="btn sm" data-ibq-pf hidden title="${h(L("Is quotation ka proforma invoice", "This quotation's proforma invoice"))}">🧾 Proforma</button><button class="btn sm" data-ibq-pdf title="${h(L("Quotation ka PDF", "The quotation PDF"))}">👁 ${L("Quotation PDF", "Quotation PDF")}</button><button class="btn sm primary" data-act="quote" data-id="${q.id}">${L("Quotation kholo", "Open quotation")}</button></div></div>`;
  $("[data-ibq-pdf]", box).onclick = (e) => busy(e.currentTarget, () => HOOK.quotePdfView(q.id));
  // a proforma was made from this quotation → its own button (it carries the quotation's number, the quotation PDF says QUOTATION)
  const pfB = $("[data-ibq-pf]", box), qid = q.id;
  pfB.onclick = (e) => busy(e.currentTarget, () => HOOK.proformaView(qid));
  sb.from("proformas").select("id", { count: "exact", head: true }).eq("quotation_id", qid).then(({ count }) => { if (count > 0 && pfB.isConnected) pfB.hidden = false; }, () => {});
  // a PDF button is on screen → get the PDF code and the quotation module ready while the user reads the mail
  (window.requestIdleCallback || ((f) => setTimeout(f, 800)))(() => { pdfWarm(); import("./pg-quotes.js").catch(() => {}); });
  $("[data-ibq-all]", box)?.addEventListener("click", (e) => { e.preventDefault(); HOOK.quotesFor(lead.id, lead.company); });
  return q;
}
// the CRM mail this reply answers: the last one we sent in the same Outlook / Gmail conversation, else the same lead + subject
const OUT_COLS = "id, user_id, subject, body, created_at, sent_at, counterpart, cc, quote_id, quote_ids, quote_gone, files, files_at, provider, sent_state";
const baseSubj = (v) => String(v || "").replace(/^\s*((re|fw|fwd|aw|sv|antw|wg|tr)\s*(\[\d+\])?\s*:\s*)+/i, "").replace(/\s+/g, " ").trim().toLowerCase();
async function sentFor(r) {
  if (r.reply_to) {                                       // the server knows it exactly (migration 234)
    const { data } = await sb.from("email_messages").select(OUT_COLS).eq("id", r.reply_to).maybeSingle();
    if (data) return data;
  }
  if (r.thread_id) {
    const { data } = await sb.from("email_messages").select(OUT_COLS).eq("direction", "out").is("dropped_at", null).eq("thread_id", r.thread_id)
      .lt("created_at", r.created_at).order("created_at", { ascending: false }).limit(1);
    if (data?.[0]) return data[0];
  }
  const b = baseSubj(r.subject);
  if (!b || (!r.lead_id && !r.rfq_id)) return null;
  let q = sb.from("email_messages").select(OUT_COLS).eq("direction", "out").is("dropped_at", null).lt("created_at", r.created_at).order("created_at", { ascending: false }).limit(20);
  q = r.lead_id ? q.eq("lead_id", r.lead_id) : q.eq("rfq_id", r.rfq_id);
  const { data } = await q;
  return (data || []).find((x) => baseSubj(x.subject) === b) || null;
}
async function drawSent(box, s) {
  if (!box || !s || !box.isConnected) return;
  const files = s.files > 0 ? (await loadFiles("email_id", s.id)).filter((f) => !/^(geninfo-banner|gnbanner)/i.test(f.name || "")) : [];
  if (!box.isConnected) return;
  const text = onlyReply(s.body || "");
  const waiting = !files.length && s.provider === "outlook" && s.sent_state === "sent" && !s.files_at;
  box.innerHTML = `<div class="ibs">
    <div class="ibs-h"><span class="ibs-ic" aria-hidden="true">↩</span><b>${L("Aapne bheja tha", "You sent")}</b>
      <span class="mu">· ${h(dt(s.sent_at || s.created_at))}${s.counterpart ? " · " + L("ko", "to") + " " + h(s.counterpart) : ""}${s.user_id !== S.me.id ? " · " + h(userName(s.user_id)) : ""}</span>
      ${s.sent_state === "draft" ? `<span class="badge warn">${L("Draft", "Draft")}</span>` : ""}${files.length ? `<span class="badge">📎 ${num(files.length)}</span>` : ""}</div>
    <div class="ibs-sub">${h(s.subject || "(no subject)")}</div>
    ${text ? `<div class="ibs-body">${h(text).replace(/\n/g, "<br>")}</div><button type="button" class="btn sm ghost ibs-more" data-ibs-more hidden>${L("Poori mail ▾", "Full mail ▾")}</button>` : ""}
    <div class="ibs-files"></div>
    ${waiting ? `<div class="mu ibs-wait">📎 ${L("Outlook se bheji hui files 1–2 minute mein yahan aa jayengi", "Files you sent from Outlook show up here in 1–2 minutes")}</div>` : ""}
  </div>`;
  const body = $(".ibs-body", box), more = $("[data-ibs-more]", box);
  if (body && more && body.scrollHeight > body.clientHeight + 4) {
    more.hidden = false;
    more.onclick = () => { const open = body.classList.toggle("open"); more.textContent = open ? L("Kam dikhao ▴", "Show less ▴") : L("Poori mail ▾", "Full mail ▾"); };
  }
  if (files.length) { const fb = $(".ibs-files", box); fb.innerHTML = filesHtml(files, `📎 ${files.length} ${L("file bheji thi", files.length > 1 ? "files sent" : "file sent")}`); wireFiles(fb, files); }
}
async function readMail(id, pane, refresh) {
  pane.innerHTML = `<div class="empty">Loading…</div>`;
  const { data: r, error } = await sb.from("email_messages").select("*, leads(id, company, status, owner_id, lock_until, contact_name, email, phone, products, next_follow_up, email_count, reply_count, last_emailed_at, alt_phones, category, city, area), rfqs(id, rfq_no, company, product, qty, contact, email, phone, city, owner_id, lock_until, last_emailed_at)").eq("id", id).single();
  if (error) { pane.innerHTML = `<div class="empty">Message nahi mila</div>`; return; }
  if (!r.is_read && r.user_id === S.me.id) { sb.from("email_messages").update({ is_read: true }).eq("id", id).then(() => HOOK.refreshBadges()); }
  const lead = r.leads, mine = r.user_id === S.me.id;
  pane.innerHTML = `
    <div class="ib-rhead"><div class="ib-rtop"><h3>${h(r.subject || "(no subject)")}</h3>
      ${r.thread_url ? `<a class="btn sm" href="${h(r.thread_url)}" target="_blank" rel="noopener noreferrer">${r.provider === "outlook" ? "Outlook" : "Gmail"} mein kholo ↗</a>` : ""}</div>
      <div class="mu" style="font-size:13px"><b style="color:var(--tx)">${h(r.counterpart_name || "")}</b> &lt;${h(r.counterpart)}&gt; · ${h(dt(r.created_at))}${!mine ? " · " + L(h(userName(r.user_id)) + " ko", "to " + h(userName(r.user_id))) : ""}</div>
      <div class="row" style="margin-top:6px;gap:6px">${intentBadge(r.intent)}${lead ? `<a href="#" data-ol="${lead.id}" class="badge info">📋 ${h(lead.company)} · ${h(STATUS[lead.status]?.l || lead.status)}</a>` : ""}${r.rfqs ? `<span class="badge">${h(r.rfqs.rfq_no)}</span>` : ""}</div></div>
    <div class="ib-body">${h(onlyReply(r.body || r.snippet || "")).replace(/\n/g, "<br>")}</div>
    ${lead && r.direction !== "out" ? `<div id="ibQuote"></div>` : ""}
    <div id="ibFiles"></div>
    ${r.direction !== "out" ? `<div id="ibSent"></div>` : ""}
    ${mine && lead ? `<div class="dealcard" id="ibDeal" hidden aria-live="polite"></div>` : ""}
    ${mine ? `<div class="smartrep" id="ibSmart" aria-live="polite"></div>` : ""}
    ${mine ? `<div class="ib-actions2">
      <div class="ib-row">
        ${r.intent === "bounce" ? "" : `<button class="btn primary" data-a="reply">${ic("mail")} Reply</button>`}
        ${lead ? `<button class="btn" data-a="wa">${ic("wa")} WhatsApp</button>` : ""}
        ${lead ? `<button class="btn" data-a="rfq">${ic("inbox")} ${L("RFQ banao", "Create RFQ")}</button>` : ""}
        ${lead ? `<button class="btn" data-a="pf" title="${h(L("Is lead ki quotation se Proforma — items tick karo, PDF ke saath reply", "Proforma from this lead's quotation — tick the items, reply with the PDF"))}">🧾 Proforma</button>` : ""}
        <button class="btn" data-a="ticket" title="${h(L("Support ticket — mail ki photos / files ke saath engineer ko", "Support ticket — goes to the engineer with the mail's pictures / files"))}">🛠 ${L("Ticket banao", "Make ticket")}</button>
        ${lead ? `<span class="ib-div" aria-hidden="true"></span><button class="btn sm" data-a="int">🔥 ${L("Interested", "Interested")}</button><button class="btn sm" data-a="fu">⏰ ${L("Kal follow-up", "Follow-up tomorrow")}</button><button class="btn sm danger" data-a="no">🚫 ${L("Not interested", "Not interested")}</button>` : ""}
      </div>
      <div class="ib-row meta">
        <label for="ibTag">${L("Tag", "Tag")}</label>
        <select class="input" id="ibTag" data-a="intent" aria-label="Tag">${Object.entries(INTENT).map(([k, [l]]) => `<option value="${k}" ${k === (r.intent || "other") ? "selected" : ""}>${l}</option>`).join("")}</select>
        <span class="sp"></span>
        <button class="btn sm ghost" data-a="unread">${L("Unread karo", "Mark unread")}</button><button class="btn sm ghost" data-a="arch">${r.archived ? "Unarchive" : "Archive"}</button>
        <button class="btn sm ghost danger" data-a="del" title="${h(L("CRM se hatao (Gmail mein rahega)", "Remove from the CRM (stays in Gmail)"))}">${ic("trash")} ${L("Delete", "Delete")}</button>
      </div>
    </div>` : ""}`;
  pane.querySelector("[data-ol]")?.addEventListener("click", (e) => { e.preventDefault(); HOOK.openLead(lead.id); });
  // the mail we sent in this conversation (its text, files and quotation) — v223
  const sentP = r.direction !== "out" ? sentFor(r).catch(() => null) : Promise.resolve(null);
  sentP.then((s) => drawSent($("#ibSent", pane), s)).catch(() => {});
  // the quotation shown in the card → the Proforma card uses the same one (v233)
  const quoteP = lead && r.direction !== "out" ? sentP.then((s) => replyQuote($("#ibQuote", pane), r, lead, s)).catch(() => null) : Promise.resolve(null);
  // our own banner rides along in the quoted signature of every reply — it is not the customer's attachment
  const files = (await loadFiles("email_id", id)).filter((f) => !/^(geninfo-banner|gnbanner)/i.test(f.name || ""));
  const fb = $("#ibFiles", pane);
  if (fb && files.length) { fb.innerHTML = filesHtml(files, `📎 ${files.length} ${L("photo / file", files.length > 1 ? "attachments" : "attachment")}`); wireFiles(fb, files); }
  // ⚡ ready replies: what the mail asks (price / interest / no / out-of-office / bounce) + the products and quantities in it
  const dealP = mine && lead ? Promise.all([import("./proforma.js"), quoteP]).then(([x, cq]) => x.drawDeal($("#ibDeal", pane), { r, lead, text: onlyReply(r.body || r.snippet || ""), quoteId: cq?.id ?? null, openComposer, ensureWork, refresh })).catch((e) => { console.error(e); return false; }) : Promise.resolve(false);
  if (mine) drawSmart().catch(() => {});
  async function drawSmart() {
    const box = $("#ibSmart", pane); if (!box) return;
    const deal = await dealP;
    await loadCatalog().catch(() => {});
    const text = onlyReply(r.body || r.snippet || ""), own = !!r.reply_to;     // the subject of an answer is OUR subject: "Quotation for …" there is no request of the customer
    const items = r.intent === "bounce" ? [] : detectItems(own && r.intent !== "quote_request" ? text : `${r.subject || ""}\n${text}`);
    const sm = replyDrafts({ intent: r.intent, text: own ? text : `${r.subject || ""} ${text}`, lead, items, lost: notReached(r.snippet) });
    if (deal) { sm.drafts = sm.drafts.filter((d) => d.key !== "quote" && d.key !== "details"); sm.actions = sm.actions.filter((k) => k !== "quote"); }
    if (!box.isConnected || (!sm.drafts.length && !sm.actions.length && !sm.note)) { box.remove(); return; }
    const A = {
      quote: `📄 ${L("Quotation banao", "Make quotation")}${items.length ? ": " + h(items.map((x) => `${x.qty} × ${x.name}`).join(", ")) : ""}`,
      lost: `🚫 ${L("Lead Lost karo", "Mark lead lost")}`, fu90: `⏰ ${L("3 mahine baad yaad dilao", "Remind in 3 months")}`,
      fu3: `⏰ ${L("3 din baad follow-up", "Follow up in 3 days")}`, fixmail: `✏️ ${L("Lead ka email theek karo", "Fix the lead's email")}`,
    };
    box.innerHTML = `<div class="smartrep-h">⚡ <b>${L("Jawab tayyar", "Ready replies")}</b> <span class="mu">— ${L("ek click, phir bhejne se pehle badal bhi sakte ho", "one click, edit before sending")}</span></div>
      ${sm.note ? `<div class="mu" style="font-size:12.5px;margin-top:6px">${h(sm.note)}</div>` : ""}
      ${items.length ? `<div class="smartrep-items">🏷️ ${L("Mail mein", "In the mail")}: ${items.map((x) => `<span class="badge acc">${x.qtyKnown ? x.qty + " × " : ""}${h(x.name)}</span>`).join(" ")}</div>` : ""}
      <div class="smartrep-b">${sm.drafts.map((d, i) => `<button type="button" class="btn sm ${i ? "" : "primary"}" data-sd="${i}" title="${h(d.body.split("\n").slice(2, 4).join(" ").replace(/\*\*/g, "").slice(0, 160))}">✉️ ${h(d.label)}</button>`).join("")}
        ${sm.actions.map((k) => `<button type="button" class="btn sm" data-sa="${k}">${A[k]}</button>`).join("")}</div>`;
    $$("[data-sd]", box).forEach((b) => b.onclick = async () => {
      const d = sm.drafts[+b.dataset.sd];
      if (lead && !canWork(lead) && !lockOf(lead).free) return openComposer({ channel: "email", reply: r, draft: d, onSent: refresh });
      if (lead && lockOf(lead).free) await ensureWork("lead", lead);
      openComposer({ channel: "email", reply: r, lead: lead || undefined, rfq: r.rfqs || undefined, draft: d, onSent: refresh });
    });
    $$("[data-sa]", box).forEach((b) => b.onclick = () => smartAct(b.dataset.sa, items).catch(fail));
  }
  async function smartAct(k, items) {
    if (!lead || !(await ensureWork("lead", lead))) return;
    if (k === "lost") return act("no");
    if (k === "fu3" || k === "fu90") {
      const days = k === "fu3" ? 3 : 90;
      const { error: e1 } = await sb.from("leads").update({ next_follow_up: new Date(Date.now() + days * 864e5).toISOString() }).eq("id", lead.id);
      if (e1) return fail(e1); return toast(L(`⏰ ${days} din baad ka follow-up set`, `⏰ Follow-up set in ${days} days`));
    }
    if (k === "fixmail") return HOOK.openLead(lead.id);
    if (k === "quote") {
      const { data: full } = await sb.from("leads").select("company, contact_name, email, address, area, city, state, gstin").eq("id", lead.id).single();
      const l = full || lead;
      return HOOK.newQuote?.({ lead_id: lead.id, to_party: { name: l.company, contact: l.contact_name, email: l.email || r.counterpart, address: l.address || [l.area, l.city].filter(Boolean).join(", "), state: l.state || "Maharashtra", gstin: l.gstin || "" },
        items: items.length ? items.map((x) => ({ desc: x.desc, hsn: x.hsn, qty: x.qty, price: x.price, tax: x.tax })) : [] });
    }
  }
  const act = async (a) => {
    if (a === "reply") {
      if (lead && !canWork(lead) && !lockOf(lead).free) return openComposer({ channel: "email", reply: r, onSent: refresh });
      if (lead && lockOf(lead).free) await ensureWork("lead", lead);
      return openComposer({ channel: "email", reply: r, lead: lead || undefined, rfq: r.rfqs || undefined, onSent: refresh });
    }
    if (a === "ticket") return HOOK.openTicket?.({ title: (r.subject || "").replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, "").slice(0, 200), lead_id: lead?.id || r.lead_id || null,
      description: onlyReply(r.body || "").slice(0, 4800), email_id: r.id, _files: files.length, _from: r.counterpart_name || r.counterpart });
    if (a === "unread") { await sb.from("email_messages").update({ is_read: false }).eq("id", id); HOOK.refreshBadges(); return refresh(); }
    if (a === "arch") { await sb.from("email_messages").update({ archived: !r.archived }).eq("id", id); toast(r.archived ? "Inbox mein wapas" : "Archived"); return refresh(); }
    if (a === "del") {
      if (!(await confirmBox(L("Ye mail CRM se delete karna hai? (Gmail / Outlook mein ye mail waise hi rahega, aur dobara sync nahi hoga.)", "Delete this mail from the CRM? (It stays in Gmail / Outlook and won't sync back.)"), "Delete"))) return;
      const { data: gone, error: de } = await sb.from("email_messages").delete().eq("id", id).select("id");
      if (de) return fail(de);
      if (!gone?.length) return toast(L("Delete nahi hua — sirf apni mail delete kar sakte ho", "Not deleted — you can only delete your own mail"), true);
      history.replaceState(history.state, "", "#/inbox"); HOOK.refreshBadges(); return refresh();
    }
    if (!lead || !(await ensureWork("lead", lead))) return;
    if (a === "wa") return openComposer({ channel: "whatsapp", lead });
    if (a === "int" || a === "no") {
      if (a === "no" && !(await confirmBox(L(`"${lead.company}" ko Not interested (Lost) mark karna hai?`, `Mark "${lead.company}" as not interested (lost)?`), L("Haan, Lost", "Yes, lost"), { danger: true }))) return;
      const st = a === "int" ? "interested" : "lost";
      const { error: e1 } = await sb.from("leads").update({ status: st, ...(a === "int" ? { next_follow_up: new Date(Date.now() + 864e5).toISOString() } : {}) }).eq("id", lead.id);
      if (e1) return fail(e1);
      await sb.from("activities").insert({ lead_id: lead.id, kind: "status", body: `Status → ${STATUS[st].l} (email reply se)` });
      await sb.from("email_messages").update({ intent: a === "int" ? "interested" : "not_interested" }).eq("id", id);
      toast(`${lead.company} → ${STATUS[st].l}`); HOOK.softRefresh(); return refresh();
    }
    if (a === "fu") {
      const { error: e1 } = await sb.from("leads").update({ next_follow_up: new Date(Date.now() + 864e5).toISOString() }).eq("id", lead.id);
      if (e1) return fail(e1); toast("⏰ Kal ka follow-up set"); return;
    }
    if (a === "pf") {        // 🧾 the proforma card, even when the mail is not an approval: every line ticked
      if (lead && !canWork(lead) && !lockOf(lead).free) return toast(L("Ye lead kisi aur ke paas lock hai", "This lead is locked to someone else"), true);
      const box = $("#ibDeal", pane); if (!box) return;
      const { drawDeal } = await import("./proforma.js");
      const cq = await quoteP;
      const shown = await drawDeal(box, { r, lead, text: onlyReply(r.body || r.snippet || ""), force: true, quoteId: cq?.id ?? null, openComposer, ensureWork, refresh });
      if (shown === "none") return toast(L("Is lead ki koi quotation nahi — pehle quotation banao, phir Proforma", "This lead has no quotation — make one first, then the Proforma"), true);
      return box.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (a === "rfq") return HOOK.openRfq?.({ lead_id: lead.id, company: lead.company, contact: r.counterpart_name || lead.contact_name, email: r.counterpart, phone: lead.phone, city: lead.city, details: (r.body || "").slice(0, 3000), product: "" });
  };
  $$("[data-a]", pane).forEach((b) => b.tagName === "SELECT"
    ? b.addEventListener("change", async () => { await sb.from("email_messages").update({ intent: b.value }).eq("id", id); toast("Tag updated"); })
    : b.addEventListener("click", () => act(b.dataset.a).catch(fail)));
}

// ---------------------------------------------------------------------
//  Gmail connect (personal Google Apps Script — no Google app approval needed)
// ---------------------------------------------------------------------
const GAS_MANIFEST = JSON.stringify({
  timeZone: "Asia/Kolkata", runtimeVersion: "V8", exceptionLogging: "STACKDRIVER",
  dependencies: { enabledAdvancedServices: [{ userSymbol: "Gmail", serviceId: "gmail", version: "v1" }] },
  oauthScopes: ["https://mail.google.com/", "https://www.googleapis.com/auth/gmail.settings.basic", "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.scriptapp", "https://www.googleapis.com/auth/userinfo.email"],
}, null, 2);
function appsScript(token) {
  const url = CONFIG.SUPABASE_URL + "/functions/v1/mail-sync";
  return `// Genesis Nova — Gmail for ${S.me.email}
// 1) CRM mein "Gmail mein kholo" dabate hi aapke Gmail mein draft banata hai — template + team ka banner
// 2) Sirf un addresses ke replies CRM ko bhejta hai jinko aapne CRM se email kiya hai.
// 3) Nayi enquiry mails (IndiaMART / TradeIndia / JustDial alerts, "requirement / quotation" wale mails)
//    CRM ko bhejta hai → CRM mein apne aap RFQ. Dekhi hui mails pe Gmail label "CRM-RFQ" lagta hai.
// 4) In replies ki photos / screenshots / files bhi CRM ko bhejta hai (Inbox + support ticket).
const CRM_URL = "${url}";
const TOKEN = "${token}";   // personal — kisi ke saath share mat karo

function setup() {                       // ▶ ek baar ye function Run karo
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("syncReplies").timeBased().everyMinutes(1).create();
  syncReplies();
}

function removeSetup() {                 // ▶ sync band karna ho to ye Run karo
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  PropertiesService.getUserProperties().deleteAllProperties();
}

function call_(action, payload, qs) {
  var res = UrlFetchApp.fetch(CRM_URL + "?v=7&forceFunctionRegion=ap-south-1&action=" + action + (qs || ""), {
    method: "post", contentType: "application/json", headers: { "x-mail-token": TOKEN },
    payload: JSON.stringify(payload || {}), muteHttpExceptions: true
  });
  return answer_(res);
}

var WEB_ = false;                         // true jab CRM ne web app (doGet) bulaya ho

function answer_(res) {
  var code = res.getResponseCode();
  if (code === 401 || code === 403) {      // token band ho gaya (Disconnect / naya code) → ye script khud ruk jaata hai
    if (!WEB_) removeSetup();              // web app ka purana deployment kabhi timer band nahi karta
    throw new Error("CRM ne is code ko band kar diya hai. Naya code CRM se copy karke yahan paste karo, phir setup Run karo.");
  }
  if (code !== 200) throw new Error("CRM " + code + ": " + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText());
}

// replies ki photos + files → CRM (har file 20 MB tak; usse badi ka sirf naam, kholne ke liye Gmail)
function sendFiles_(ids) {
  var props = PropertiesService.getUserProperties();
  var q = JSON.parse(props.getProperty("fileq") || "[]");
  (ids || []).forEach(function (id) { if (!q.some(function (x) { return x.id === id; })) q.push({ id: id, n: 0 }); });
  if (!q.length) return;
  if (Date.now() - Number(props.getProperty("file_busy") || 0) < 5 * 60e3) { props.setProperty("fileq", JSON.stringify(q.slice(0, 300))); return; }
  props.setProperty("file_busy", String(Date.now()));
  var t0 = Date.now(), left = [];
  try {
    q.forEach(function (it) {
      if (Date.now() - t0 > 150e3) { left.push(it); return; }       // baaki agli baar
      try {
        var m = GmailApp.getMessageById(it.id);
        var all = m.getAttachments({ includeInlineImages: true, includeAttachments: false }).map(function (a) { return [a, 1]; })
          .concat(m.getAttachments({ includeInlineImages: false, includeAttachments: true }).map(function (a) { return [a, 0]; }));
        all.forEach(function (p) {
          var a = p[0], size = a.getSize();
          if (p[1] && size < 10240) return;                       // signature ke logo / icons
          var qs = "&id=" + encodeURIComponent(it.id) + "&name=" + encodeURIComponent(a.getName() || "file")
                 + "&mime=" + encodeURIComponent(a.getContentType() || "") + "&size=" + size + "&inline=" + p[1];
          if (size > 20 * 1048576) { call_("file", {}, qs + "&big=1"); return; }
          answer_(UrlFetchApp.fetch(CRM_URL + "?v=7&forceFunctionRegion=ap-south-1&action=file" + qs, { method: "post", contentType: "application/octet-stream",
            headers: { "x-mail-token": TOKEN }, payload: a.getBytes(), muteHttpExceptions: true }));
        });
        call_("file", {}, "&id=" + encodeURIComponent(it.id) + "&done=1");
      } catch (e) {
        console.log("files " + it.id + ": " + e);
        if (String(e).indexOf("CRM 404") < 0 && ++it.n < 3) left.push(it);
      }
    });
  } finally {
    props.setProperty("fileq", JSON.stringify(left.slice(0, 300)));
    props.deleteProperty("file_busy");
  }
}

function doGet(e) {                     // CRM "Gmail mein kholo" dabate hi isse bulata hai → draft turant
  WEB_ = true;
  var out = { ok: true, v: 7 };
  try { out.done = sendQueued_() || []; } catch (err) { out.ok = false; out.error = String(err && err.message || err); }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function banner_(url) {                 // banner ki photo 6 ghante yaad rakhta hai — har draft pe download nahi
  var c = CacheService.getUserCache();
  var k = "bn" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, url));
  var hit = c.get(k);
  if (hit) { var i = hit.indexOf("|"); return Utilities.newBlob(Utilities.base64Decode(hit.slice(i + 1)), hit.slice(0, i), "geninfo-banner"); }
  var b = UrlFetchApp.fetch(url).getBlob().setName("geninfo-banner");
  var s = (b.getContentType() || "image/png") + "|" + Utilities.base64Encode(b.getBytes());
  if (s.length < 95000) c.put(k, s, 21600);
  return b;
}

function sendQueued_() {                // CRM se aaye mails: draft banao (ya seedha bhejo)
  var lock = LockService.getUserLock();
  if (!lock.tryLock(20000)) return [];
  try { return sendQueuedNow_(); } finally { lock.releaseLock(); }
}

function sendQueuedNow_() {
  var o = call_("outbox");
  if (!o.items || !o.items.length) return [];
  var img = null;
  if (o.banner) { try { img = banner_(o.banner); } catch (e) { img = null; } }
  var me = Session.getEffectiveUser().getEmail();
  var res = [];
  o.items.forEach(function (m) {
    try {
      var opt = { htmlBody: m.html, name: o.name };
      if (img && o.banner) { opt.htmlBody = m.html.split(o.banner).join("cid:gnbanner"); opt.inlineImages = { gnbanner: img }; }
      if (m.cc) opt.cc = m.cc;
      if (m.bcc) opt.bcc = m.bcc;
      var att = [];                       // CRM ki files (jaise quotation PDF) — draft mein attach
      (m.files || []).forEach(function (f) {
        try { att.push(UrlFetchApp.fetch(f.url).getBlob().setName(f.name).setContentType(f.mime || "application/pdf")); } catch (e) { }
      });
      if (att.length) opt.attachments = att;
      if (m.kind === "draft") {
        var d = GmailApp.createDraft(m.to, m.subject, m.body || " ", opt);
        res.push({ id: m.id, ok: true, draft: true, msg_id: d.getMessage().getId(), account: me });
      } else {
        GmailApp.sendEmail(m.to, m.subject, m.body || " ", opt);
        res.push({ id: m.id, ok: true });
      }
    } catch (e) { res.push({ id: m.id, ok: false, error: String(e && e.message || e) }); }
  });
  call_("sent", { results: res });
  return res;
}

// Gmail search for mails that may be a buyer's enquiry (the CRM decides; anything else is ignored there)
var ENQ_Q = "in:inbox newer_than:2d -in:sent -label:crm-rfq (from:(indiamart.com OR tradeindia.com OR justdial.com OR exportersindia.com OR sulekha.com)" +
  " OR subject:(enquiry OR inquiry OR requirement OR required OR quotation OR quote OR rfq OR \\"best price\\" OR \\"price list\\" OR need OR purchase))";

function scanEnquiries_() {             // nayi enquiry mails → CRM mein RFQ (har ~5 minute)
  var props = PropertiesService.getUserProperties();
  if (Date.now() - Number(props.getProperty("enq_at") || 0) < 4 * 60e3) return;
  props.setProperty("enq_at", String(Date.now()));
  var threads = GmailApp.search(ENQ_Q, 0, 20);
  if (!threads.length) return;
  var items = threads.map(function (th) {
    var m = th.getMessages()[0];
    return { id: m.getId(), from: m.getFrom(), reply_to: m.getReplyTo(), subject: m.getSubject(), date: m.getDate().toISOString(),
             body: m.getPlainBody().slice(0, 8000), list: !!m.getHeader("List-Unsubscribe"), link: th.getPermalink() };
  });
  var r = call_("enquiry", { provider: "gmail", items: items });
  if (r && r.ok) (GmailApp.getUserLabelByName("CRM-RFQ") || GmailApp.createLabel("CRM-RFQ")).addToThreads(threads);
}

function syncReplies() {
  sendQueued_();
  try { scanEnquiries_(); } catch (e) { console.log("enquiries: " + e); }
  var w = call_("watchlist");
  var who = (w.emails || []).concat(w.domains || []);
  if (!who.length) return;
  var props = PropertiesService.getUserProperties();
  var since = Number(props.getProperty("since") || (Date.now() - 3 * 864e5));
  if (!props.getProperty("files_v4")) since = Math.min(since, Date.now() - 30 * 864e5);   // pehli baar: pichhle 30 din ki photos / files bhi
  var after = Math.floor((since - 2 * 3600e3) / 1000);
  var me = Session.getEffectiveUser().getEmail().toLowerCase();
  var out = [];
  for (var i = 0; i < who.length; i += 25) {
    var q = "from:(" + who.slice(i, i + 25).join(" OR ") + ") after:" + after + " -in:sent -in:chats";
    GmailApp.search(q, 0, 100).forEach(function (th) {
      th.getMessages().forEach(function (m) {
        if (m.getDate().getTime() < since - 2 * 3600e3) return;
        if (m.getFrom().toLowerCase().indexOf(me) >= 0) return;
        out.push({ id: m.getId(), thread_id: th.getId(), from: m.getFrom(), to: m.getTo(), subject: m.getSubject(),
                   date: m.getDate().toISOString(), body: m.getPlainBody().slice(0, 15000),
                   files: m.getAttachments({ includeInlineImages: true }).length });
      });
    });
  }
  var want = [];
  for (var j = 0; j < out.length; j += 100) {
    var r = call_("push", { provider: "gmail", messages: out.slice(j, j + 100) });
    want = want.concat((r && r.want) || []);
  }
  props.setProperty("since", String(Date.now()));
  props.setProperty("files_v4", "1");
  sendFiles_(want);
}
`;
}
export async function gmailSetup(done) {
  const { data: ms } = await sb.rpc("mail_status");
  const m = modal({
    title: L("🔗 Gmail connect karo — mail bhejo + replies", "🔗 Connect Gmail — send mail + get replies"), wide: true,
    body: `<p>Ye aapke <b>apne Gmail</b> mein ek chhota script lagata hai jo har 5 minute mein check karta hai ki jin companies ko aapne CRM se mail kiya, unka reply aaya ya nahi — aur sirf wahi replies yahan dikhata hai. Koi aur email CRM mein nahi aata.</p>
      <ol style="padding-left:18px;line-height:1.7">
        <li>Neeche <b>Code banao</b> dabao aur code copy karo.</li>
        <li><a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">script.google.com → New project</a> kholo (usi Gmail account se jisse mail bhejte ho).</li>
        <li>Editor mein <b>Ctrl + A</b> dabao → <b>Delete</b> (pehle se likha <code>function myFunction() { }</code> poora hatana zaroori hai, warna <i>"Unexpected token"</i> error aata hai) → phir ye code paste karo → 💾 Save.</li>
        <li>${L('Left side ⚙️ <b>Project Settings</b> → <b>"Show appsscript.json manifest file"</b> tick karo → wapas <b>Editor</b> (&lt;&gt;) → <b>appsscript.json</b> kholo → <b>Ctrl + A</b> → neeche diya <b>appsscript.json</b> paste karo → 💾 Save. (Isse script aapke Gmail signature mein team ka banner laga sakta hai.)',
          'Left side ⚙️ <b>Project Settings</b> → tick <b>"Show appsscript.json manifest file"</b> → back to the <b>Editor</b> (&lt;&gt;) → open <b>appsscript.json</b> → <b>Ctrl + A</b> → paste the <b>appsscript.json</b> below → 💾 Save. (This lets the script put the team banner in your Gmail signature.)')}</li>
        <li>${L('<b>Turant draft ke liye (ek baar):</b> upar <b>Deploy → New deployment</b> → ⚙️ <b>Web app</b> chuno → <i>Execute as:</i> <b>Me</b>, <i>Who has access:</i> <b>Anyone</b> → <b>Deploy</b> → <b>Web app URL</b> copy karke neeche wale box mein paste karo → Save. <b>Code update kiya?</b> Deploy → <b>Manage deployments</b> → ✏️ → Version: <b>New version</b> → Deploy (warna turant wala draft purane code se banega).',
          '<b>For instant drafts (once):</b> top <b>Deploy → New deployment</b> → ⚙️ choose <b>Web app</b> → <i>Execute as:</i> <b>Me</b>, <i>Who has access:</i> <b>Anyone</b> → <b>Deploy</b> → copy the <b>Web app URL</b> and paste it in the box below → Save. <b>Updated the code?</b> Deploy → <b>Manage deployments</b> → ✏️ → Version: <b>New version</b> → Deploy (otherwise the instant draft runs the old code).')}</li>
        <li>Upar function list mein <b>setup</b> select karke <b>▶ Run</b> dabao → <b>Review permissions</b> → apna account → <i>Advanced → Go to project</i> → <b>Allow</b>.</li>
        <li>${L("Bas! Ab CRM mein <b>Gmail mein kholo</b> dabao — aapke Gmail mein draft khulega: template + neeche team ka banner. Admin banner badle to agle mail se naya. Replies har minute Inbox mein aate hain.", "Done! Now press <b>Open in Gmail</b> in the CRM — a draft opens in your Gmail: the template + the team banner underneath. When the Admin changes the banner, the next mail uses it. Replies reach the Inbox every minute.")}</li>
        <li class="mu">${L("Band karna ho: yahan <b>Disconnect</b> dabao (ya Apps Script mein <b>removeSetup</b> Run karo).", "To stop: press <b>Disconnect</b> here (or Run <b>removeSetup</b> in Apps Script).")}</li>
      </ol>
      <div class="row" style="gap:8px;margin:6px 0 10px;flex-wrap:nowrap"><input class="input" id="gsWeb" placeholder="https://script.google.com/macros/s/…/exec" value="${h(S.me.mail_webapp || "")}" style="flex:1"><button type="button" class="btn sm primary" id="gsWebSave">${L("Save", "Save")}</button></div>
      <div id="gsCode"></div>
      <p class="mu" style="font-size:12.5px">🔒 Code mein aapka personal token hai. Naya code banane se purana token band ho jata hai.</p>
      ${ms?.connected ? `<div class="banner" style="margin-top:10px">✅ <div><b>${L("Gmail abhi connected hai", "Gmail is connected")}</b> · ${L("last sync", "last sync")}: ${h(ms.last_sync ? ago(ms.last_sync) : L("abhi tak nahi", "not yet"))}<br>
        <small>${L("Naya code tabhi banao jab Apps Script mein code badalna ho — warna chal raha sync band ho jayega.", "Only make a new code if you'll replace it in Apps Script — otherwise the running sync stops.")}</small></div></div>` : ""}`,
    foot: `${ms?.connected ? `<button class="btn danger" id="gsOff">${ic("trash")} ${L("Disconnect", "Disconnect")}</button>` : ""}<span style="flex:1"></span><button class="btn" data-close>Close</button><button class="btn primary" id="gsGo">${ms?.connected ? L("Naya code banao", "Make a new code") : L("Code banao", "Make code")}</button>`,
  });
  $("#gsWebSave", m).onclick = (e) => busy(e.target, async () => {
    const v = $("#gsWeb", m).value.trim();
    if (v && !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,}\/exec$/.test(v)) return toast(L("Ye Web app URL sahi nahi lagta — script.google.com/macros/s/…/exec wala poora link daalo", "That doesn't look like a Web app URL — paste the full script.google.com/macros/s/…/exec link"), true);
    const { error } = await sb.from("profiles").update({ mail_webapp: v || null }).eq("id", S.me.id); if (error) throw error;
    S.me.mail_webapp = v || null;
    if (!v) return toast(L("Web app hata diya", "Web app removed"));
    // try it once so a wrong deployment shows up now, not on the next mail
    try { localStorage.removeItem(GAS_STALE); } catch { /* ignore */ }
    try { const r = await fetch(v, { redirect: "follow" }); const j = await r.json();
      if (j.ok && !j.v) toast(L("Web app purane code pe hai — Deploy → Manage deployments → ✏️ → Version: New version → Deploy, phir yahan Save dobara", "The web app runs an old code — Deploy → Manage deployments → ✏️ → Version: New version → Deploy, then Save here again"), true, 15000);
      else toast(j.ok ? L("⚡ Web app chal raha hai — ab Gmail draft turant khulega", "⚡ Web app works — Gmail drafts now open instantly") : L("Web app ne error diya: ", "The web app returned an error: ") + (j.error || ""), !j.ok); }
    catch { toast(L("Web app se jawab nahi aaya — 'Who has access: Anyone' chuna tha? Deploy dobara karke naya URL daalo.", "No answer from the web app — did you pick 'Who has access: Anyone'? Deploy again and paste the new URL."), true); }
  });
  $("#gsOff", m)?.addEventListener("click", async () => {
    if (!(await confirmBox(L("Gmail reply sync band karna hai? Apps Script apne aap ruk jayega (agli baar chalte hi). Purane replies CRM mein rahenge.", "Turn off Gmail reply sync? The Apps Script stops itself on its next run. Replies already in the CRM stay."), "Disconnect"))) return;
    const { error } = await sb.rpc("disconnect_mail"); if (error) return fail(error);
    closeModal(); toast(L("🔌 Gmail disconnect ho gaya", "🔌 Gmail disconnected")); done?.();
  });
  $("#gsGo", m).onclick = async (e) => {
    if (ms?.connected && !e.target.dataset.made && !(await confirmBox(L("Naya code banate hi Apps Script mein chal raha purana code band ho jayega. Naya code wahan paste karke setup dobara Run karna padega. Aage badhein?", "A new code stops the old one running in Apps Script. You'll need to paste the new code there and Run setup again. Continue?"), L("Haan, naya code", "Yes, new code")))) return;
    busy(e.target, async () => {
    const { data: token, error } = await sb.rpc("rotate_mail_token"); if (error) throw error;
    e.target.dataset.made = "1";
    const code = appsScript(token);
    setTimeout(() => { const box = $("#gsCode", m); if (!box || box.querySelector("#gsMan")) return;
      box.insertAdjacentHTML("beforeend", `<div class="row" style="margin:12px 0 6px"><b>appsscript.json</b><span style="flex:1"></span><button class="btn sm primary" id="gsMan">${ic("copy")} Copy appsscript.json</button></div><pre class="log" style="max-height:160px;overflow:auto">${h(GAS_MANIFEST)}</pre>`);
      $("#gsMan", m).onclick = async () => { try { await navigator.clipboard.writeText(GAS_MANIFEST); toast("appsscript.json copied ✔"); } catch { toast("Copy nahi hua — select karke copy karo", true); } };
    }, 0);
    $("#gsCode", m).innerHTML = `<div class="row" style="margin-bottom:6px"><b>Apps Script code</b><span style="flex:1"></span><button class="btn sm primary" id="gsCopy">${ic("copy")} Copy code</button></div><pre class="log" style="max-height:260px">${h(code)}</pre>`;
    $("#gsCopy", m).onclick = async () => { try { await navigator.clipboard.writeText(code); toast("Code copied ✔"); } catch { toast("Copy nahi hua — select karke copy karo", true); } };
    e.target.textContent = "Naya code banao";
    done?.();
    });
  };
}

// ---------------------------------------------------------------------
//  Outlook / Microsoft 365 (Microsoft Graph, read-only Mail.Read)
// ---------------------------------------------------------------------
let pcaId = "", outlookTimer = null;
// Client ID comes from Admin → Company settings → Outlook (or config.js as a fallback)
const msConf = () => { const o = S.settings?.outlook || {}; return { id: (o.client_id || CONFIG.MS_CLIENT_ID || "").trim(), tenant: (o.tenant_id || CONFIG.MS_TENANT_ID || "").trim() || "organizations" }; };
export const outlookReady = () => /^[0-9a-f-]{36}$/i.test(msConf().id);
// which Microsoft account belongs to which CRM user (shared laptops never mix two people's mail)
const OLK = () => "crm_ol_" + (S.me?.id || "");
const olAccount = () => { try { return localStorage.getItem(OLK()) || ""; } catch { return ""; } };
const outlookConnected = () => !!olAccount();
let pcaP = null;
function msal() {
  const c = msConf(), id = c.id + c.tenant;
  if (pcaP && pcaId === id) return pcaP;
  pcaId = id;
  const p = pcaP = (async () => {
    await loadScript("msal-browser.min.js");
    const base = location.origin + location.pathname.replace(/[^/]*$/, "");
    const x = new window.msal.PublicClientApplication({
      auth: { clientId: c.id, authority: "https://login.microsoftonline.com/" + c.tenant, redirectUri: base + "auth-redirect.html" },
      cache: { cacheLocation: "localStorage" },      // stays connected after the browser is closed
    });
    await x.initialize(); return x;
  })();
  p.catch(() => { if (pcaP === p) pcaP = null; });   // no network just then → tried again the next time
  return p;
}
const MAIL_READ = ["Mail.Read"], MAIL_RW = ["Mail.ReadWrite"];
const inTime = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("Outlook login chahiye")), ms))]);
const saveAcc = (a) => { try { localStorage.setItem(OLK(), a.homeAccountId); } catch { /* ignore */ } };
const officeMail = () => /@/.test(S.me?.email || "") && !/@(gmail|googlemail|yahoo|ymail|rediffmail|hotmail|live|outlook|icloud|aol|proton(mail)?)\./i.test(S.me.email);
/** a Microsoft token. popup = we already know a login is needed: its window opens at once (waiting first = the browser blocks it) */
async function graphToken(interactive, scopes = MAIL_READ, { popup = false, force = false } = {}) {
  const p = await msal(), mine = olAccount(), acc = (mine && p.getAllAccounts().find((a) => a.homeAccountId === mine)) || null;
  if (!popup) {
    try {
      if (acc) return (await inTime(p.acquireTokenSilent({ scopes, account: acc, forceRefresh: force, ...(interactive ? { cacheLookupPolicy: 2 } : {}) }), 9000)).accessToken;   // 2 = kept / renewed token only, no hidden page
      if (!interactive && officeMail()) {                     // signed in to Microsoft in this browser anyway? then no click at all (Edge)
        const r = await inTime(p.ssoSilent({ scopes: ["Mail.Read", "Mail.ReadWrite"], loginHint: S.me.email }), 6000);
        if (r?.account?.username?.toLowerCase() === S.me.email.toLowerCase()) { saveAcc(r.account); return r.accessToken; }
      }
    } catch (e) { if (!interactive && acc) throw e; }
    if (!interactive) throw new Error("Outlook login chahiye");
  }
  // one sign-in asks for both: read customer replies + make drafts. Our own address is filled in, so mostly it is a single click
  const req = { scopes: ["Mail.Read", "Mail.ReadWrite"], ...(acc ? { account: acc } : officeMail() ? { loginHint: S.me.email } : { prompt: "select_account" }) };
  const go = () => (acc ? p.acquireTokenPopup(req) : p.loginPopup(req));
  let r;
  try { r = await go(); }
  catch (e) {
    if (e?.errorCode !== "interaction_in_progress") throw e;  // an earlier login window was closed half-way → forget it, start again
    try { Object.keys(sessionStorage).filter((k) => /interaction\.status/.test(k)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* ignore */ }
    r = await go();
  }
  saveAcc(r.account); olIs(olSt === "srv" ? "srv" : "me");
  if (!S.me.outlook_on) sb.rpc("outlook_link", { p_on: true }).then(({ error }) => { if (!error) S.me.outlook_on = true; }, () => {});
  return r.accessToken;
}
export async function outlookSync(interactive = false) {
  if (!outlookReady()) return 0;
  let token;
  try { token = await graphToken(interactive); }
  catch (e) {
    // forget the link only when Microsoft really wants a new login — a network blip or a sleeping laptop keeps it
    if (!interactive && (e?.name === "InteractionRequiredAuthError" || e?.message === "Outlook login chahiye")) { try { localStorage.removeItem(OLK()); } catch { /* ignore */ } outlookBanner(); }
    throw e;
  }
  document.getElementById("olBanner")?.replaceChildren();
  const { data: w, error } = await sb.functions.invoke("mail-sync?action=watchlist", { body: {} });
  if (error) throw error;
  const who = new Set(w.emails || []), doms = new Set(w.domains || []);
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  // message class tells a read receipt (REPORT.IPM.Note.IPNRN) from a real reply
  // …and In-Reply-To / References name the mail it answers
  const CLS = "&$expand=singleValueExtendedProperties($filter=id eq 'String 0x001A' or id eq 'String 0x1042' or id eq 'String 0x1039')";
  const prop = (msg, tag) => (msg.singleValueExtendedProperties || []).find((p) => parseInt(String(p.id).split(" ").pop(), 16) === tag)?.value || "";
  let url = `https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages?$filter=receivedDateTime ge ${since}&$orderby=receivedDateTime desc&$top=50&$select=id,conversationId,subject,from,receivedDateTime,body,webLink` + CLS;
  const out = [], receipts = [], enq = [];
  const ENQ = /\b(enquiry|inquiry|requirement|required|quotation|quote|rfq|best price|price list|need|purchase)\b/i, PORTAL = /(^|\.)(indiamart|tradeindia|justdial|exportersindia|sulekha)\.com$/i;
  for (let page = 0; url && page < 8; page++) {
    let r = await fetch(url, { headers: { Authorization: "Bearer " + token, Prefer: 'outlook.body-content-type="text"' } });
    if (!r.ok && page === 0 && url.endsWith(CLS)) { url = url.slice(0, -CLS.length); r = await fetch(url, { headers: { Authorization: "Bearer " + token, Prefer: 'outlook.body-content-type="text"' } }); }
    if (!r.ok) throw new Error("Outlook " + r.status);
    const j = await r.json();
    for (const msg of j.value || []) {
      const a = (msg.from?.emailAddress?.address || "").toLowerCase();
      if (!a) continue;
      const cls = prop(msg, 0x001A), bounce = /\.NDR$/i.test(cls) || /^(postmaster|mailer-daemon|microsoftexchange[0-9a-f]{16,})@/.test(a);
      if (!bounce && !(who.has(a) || doms.has(a.split("@")[1]))) {
        // not someone we mailed: maybe a new buyer's enquiry (the server decides, and keeps nothing else)
        if (PORTAL.test(a.split("@")[1]) || ENQ.test(msg.subject || "")) enq.push({ id: msg.id, from: `${msg.from.emailAddress.name || ""} <${a}>`, subject: msg.subject || "", date: msg.receivedDateTime, body: (msg.body?.content || "").slice(0, 8000), link: msg.webLink });
        continue;
      }
      if (/IPNNRN$/i.test(cls)) continue;   // "deleted without reading" notice
      if (/IPNRN$/i.test(cls) || (!cls && /^read\s*:/i.test(msg.subject || "") && /\bread\b/i.test(msg.body?.content || ""))) {
        receipts.push({ id: msg.id, from: a, subject: msg.subject || "", at: msg.receivedDateTime }); continue;
      }
      out.push({ id: msg.id, thread_id: msg.conversationId, thread_url: msg.webLink, from: `${msg.from.emailAddress.name || ""} <${a}>`, subject: msg.subject, date: msg.receivedDateTime, body: (msg.body?.content || "").slice(0, 15000), reply_to_id: prop(msg, 0x1042), refs: prop(msg, 0x1039).slice(0, 4000) });
    }
    url = j["@odata.nextLink"];
  }
  let n = 0;
  for (let i = 0; i < out.length; i += 100) {
    const { data, error: e2 } = await sb.functions.invoke("mail-sync?action=push", { body: { provider: "outlook", messages: out.slice(i, i + 100) } });
    if (e2) throw e2; n += data?.inserted || 0;
  }
  // enquiry mails → RFQs (each mail once)
  if (enq.length) {
    const EK = "crm_enq_" + S.me.id; let seen = [];
    try { seen = JSON.parse(localStorage.getItem(EK) || "[]"); } catch { /* ignore */ }
    const fresh = enq.filter((x) => !seen.includes(x.id)).slice(0, 30);
    if (fresh.length) {
      const { data: er, error: e4 } = await sb.functions.invoke("mail-sync?action=enquiry", { body: { provider: "outlook", items: fresh } });
      if (!e4 && er?.ok) { seen.push(...fresh.map((x) => x.id)); try { localStorage.setItem(EK, JSON.stringify(seen.slice(-500))); } catch { /* ignore */ } }
    }
  }
  // read receipts → the mail shows as opened (each receipt once)
  if (receipts.length) {
    const RK = "crm_rcpt_" + S.me.id; let done = [];
    try { done = JSON.parse(localStorage.getItem(RK) || "[]"); } catch { /* ignore */ }
    for (const rc of receipts) {
      if (done.includes(rc.id)) continue;
      const { error: e3 } = await sb.rpc("mail_receipt", { p_from: rc.from, p_subject: rc.subject, p_at: rc.at });
      if (!e3) done.push(rc.id);
    }
    try { localStorage.setItem(RK, JSON.stringify(done.slice(-300))); } catch { /* ignore */ }
  }
  return n;
}
// one click from anywhere: connect + first sync
export async function outlookConnect() {
  const n = await outlookSync(true);
  // a real Microsoft login happened → the server may read this mailbox from now on
  if (!S.me.outlook_on) { const { error } = await sb.rpc("outlook_link", { p_on: true }); if (!error) S.me.outlook_on = true; }
  toast(L(`✅ Outlook connected · ${n} naye replies`, `✅ Outlook connected · ${n} new replies`));
  startOutlookAutoSync(); HOOK.refreshBadges();
  return n;
}
// "Sync now" for my own mailbox through the server (edge function action "me"; the server allows it every 20 s)
let olNowAt = 0;
async function outlookNow(force) {
  if (!force && Date.now() - olNowAt < 60e3) return 0;
  olNowAt = Date.now();
  const { data, error } = await sb.functions.invoke("outlook-sync", { body: { action: "me" } });
  if (error) { if (force) throw error; return 0; }
  if (data?.ok === false && force) throw new Error(data.error || "Outlook sync fail");
  return Number(data?.replies) || 0;
}
const outlookServer = () => S.settings?.outlook?.server === true;   // the server reads Outlook every minute (migrations 124, 138)
export function startOutlookAutoSync() {
  clearInterval(outlookTimer);
  if (!outlookReady()) return;
  if (outlookServer()) return S.me?.outlook_on ? undefined : outlookBanner();
  if (!outlookConnected()) return outlookBanner();
  const run = () => { if (!document.hidden) outlookSync(false).then((n) => { if (n) { toast(L(`📩 ${n} naye Outlook replies`, `📩 ${n} new Outlook replies`)); HOOK.refreshBadges(); } }).catch(() => {}); };
  run();
  outlookTimer = setInterval(run, 5 * 60e3);
}
// top-of-page reminder for Outlook users who haven't connected on this device yet
function outlookBanner() {
  const el = document.getElementById("olBanner");
  if (!el || !outlookReady() || (outlookServer() ? S.me?.outlook_on || /@(gmail|googlemail|yahoo|ymail|rediffmail|hotmail|live|outlook|icloud|aol|proton(mail)?)\./i.test(S.me?.email || "") : outlookConnected())
    || (S.me?.mail_provider || "gmail") !== "outlook") return;
  try { if (sessionStorage.getItem("crm_ol_skip")) return; } catch { /* ignore */ }
  el.innerHTML = `<div class="banner">📩 <div><b>${h(L("Outlook connect karo", "Connect Outlook"))}</b> — <span>${h(L("customers ke replies apne aap CRM Inbox mein aayenge (1 click, office account se login).", "customer replies will arrive in the CRM Inbox automatically (1 click, sign in with your office account)."))}</span></div>
    <button class="btn sm primary right" id="olGo">🔗 ${h(L("Connect", "Connect"))}</button><button class="btn ghost sm" id="olSkip">${h(L("Baad mein", "Later"))}</button></div>`;
  el.querySelector("#olGo").onclick = (e) => busy(e.target, outlookConnect);
  el.querySelector("#olSkip").onclick = () => { try { sessionStorage.setItem("crm_ol_skip", "1"); } catch { /* ignore */ } el.replaceChildren(); };
}
// Outlook logout (this user): the server stops reading the mailbox + this device forgets the Microsoft sign-in
export async function outlookUnlink() {
  const { error } = await sb.rpc("outlook_link", { p_on: false }); if (error) throw error;
  S.me.outlook_on = false; outlookForget();
  toast(L("⏏ Outlook logout ho gaya — mailbox ab nahi padha jayega", "⏏ Logged out of Outlook — your mailbox is no longer read"));
}
// idle logout: stop syncing but keep the Microsoft sign-in (it is tied to this CRM user only)
export function outlookPause() { clearInterval(outlookTimer); }
// logout: forget Microsoft sign-in on this device
export function outlookForget() {
  clearInterval(outlookTimer); pcaP = null; pcaId = ""; olSt = ""; olP = null;
  try { Object.keys(localStorage).filter((k) => k.startsWith("msal.") || k.startsWith("crm_ol_") || /login\.windows\.net|microsoftonline/.test(k)).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
}
function outlookHelp() {
  modal({ title: "Outlook / Microsoft 365 replies", body: `<p>${h(L("Outlook replies ke liye Admin ko ek baar setup karna hai (10 minute): Admin → Company settings → “Outlook setup” mein step-by-step guide hai. Uske baad yahan “Outlook connect” button aa jayega.", "To receive Outlook replies an Admin sets it up once (10 minutes): Admin → Company settings → “Outlook setup” has a step-by-step guide. After that an “Outlook connect” button appears here."))}</p>` });
}

// ---------------------------------------------------------------------
//  NOTIFICATIONS (bell) + ACCESS REQUESTS
// ---------------------------------------------------------------------
export async function unreadCounts() {
  const [n, r] = await Promise.all([
    sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", S.me.id).eq("is_read", false),
    sb.from("email_messages").select("id", { count: "exact", head: true }).eq("user_id", S.me.id).eq("direction", "in").eq("is_read", false).eq("archived", false).or(NOT_AUTO),
  ]);
  return { notif: n.count || 0, replies: r.count || 0 };
}
// ---- notifications: grouped by day, like a phone (Aaj / Kal / Monday / 12 Nov) ----
const N_ICON = { assign: "👤", digest: "📊", lock: "🔒", lock_request: "🙋", payment: "💰", quote_reply: "💬", quote_view: "👀", obf: "📋", quote_expiry: "⏳", vpo: "📦",
  renewal: "🔁", reply: "✉️", bounce: "⚠️", mail_open: "👁", enquiry_mail: "📧", rfq: "📥", ticket: "🎫", mail_stale: "📭", access: "🔑", lock_warn: "⏳", rfq_stuck: "🚨" };
function nDay(t) {
  const d = new Date(t), today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 864e5);
  if (diff <= 0) return L("Aaj", "Today");
  if (diff === 1) return L("Kal", "Yesterday");
  if (diff < 7) return isEn() ? day.toLocaleDateString("en-IN", { weekday: "long" }) : ["Ravivaar", "Somvaar", "Mangalvaar", "Budhvaar", "Guruvaar", "Shukravaar", "Shanivaar"][day.getDay()];
  return day.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(day.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}
const nTime = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
export async function toggleNotifications(anchor, filter) {
  const old = $("#notifPanel"); if (old && !filter) { old.remove(); return; }
  filter = filter || "all";
  const { data } = await sb.from("notifications").select("*").eq("user_id", S.me.id).order("created_at", { ascending: false }).limit(80);
  const reqIds = (data || []).filter((n) => n.kind === "lock_request" && n.ref_id).map((n) => n.ref_id);
  const { data: reqs } = reqIds.length ? await sb.from("lock_requests").select("id, status").in("id", reqIds) : { data: [] };
  const pending = new Set((reqs || []).filter((r) => r.status === "pending").map((r) => r.id));
  const all = data || [], unread = all.filter((n) => !n.is_read).length;
  const list = filter === "unread" ? all.filter((n) => !n.is_read) : all;
  const groups = [];
  for (const n of list) { const k = nDay(n.created_at); let g = groups[groups.length - 1]; if (!g || g.k !== k) groups.push(g = { k, items: [] }); g.items.push(n); }
  const item = (n) => `<div class="notif ${n.is_read ? "" : "unread"}" data-n="${n.id}" data-link="${h(n.link || "")}">
      <span class="n-ic">${N_ICON[n.kind] || "🔔"}</span>
      <div class="n-body"><div class="n-top"><b>${h(String(n.title || "").replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, ""))}</b><span class="n-time">${h(nTime(n.created_at))}</span></div>
        ${n.body ? `<div class="n-txt">${h(n.body)}</div>` : ""}
        ${n.kind === "lock_request" && pending.has(n.ref_id) ? `<div class="row" style="margin-top:6px"><button class="btn sm primary" data-rq="${n.ref_id}" data-ok="1">✅ De do</button><button class="btn sm" data-rq="${n.ref_id}" data-ok="0">Mana karo</button></div>` : ""}
      </div>${n.is_read ? "" : '<span class="n-dot" aria-label="unread"></span>'}</div>`;
  const p = old || document.createElement("div"); p.id = "notifPanel"; p.className = "notif-panel card"; p.setAttribute("role", "dialog");
  p.innerHTML = `<div class="card-h"><h3>Notifications</h3>${unread ? `<span class="n-count">${unread}</span>` : ""}<span class="sp"></span>${unread ? `<button class="btn sm ghost" id="nAll">✓ ${L("Sab read", "Mark all read")}</button>` : ""}</div>
    <div class="n-tabs boxes"><button class="chip ${filter === "all" ? "on" : ""}" data-nf="all">${L("Sab", "All")}</button><button class="chip ${filter === "unread" ? "on" : ""}" data-nf="unread">${L("Unread", "Unread")}${unread ? ` (${unread})` : ""}</button></div>
    <div class="notif-list">${groups.map((g) => `<div class="n-group"><div class="n-day"><span>${h(g.k)}</span><span class="n-dc">${g.items.length}</span></div>${g.items.map(item).join("")}</div>`).join("")
      || `<div class="empty">${filter === "unread" ? L("🎉 Sab padh liya — koi unread nahi", "🎉 All caught up") : L("Koi notification nahi", "No notifications")}</div>`}</div>`;
  if (!old) {
    document.body.append(p);
    const r = anchor.getBoundingClientRect();
    p.style.top = r.bottom + 8 + "px";
    if (innerWidth < 560) { p.style.left = "8px"; p.style.right = "8px"; p.style.width = "auto"; }   // phone: full width, never off-screen
    else p.style.right = Math.max(8, innerWidth - r.right) + "px";
    const close = (e) => { if (!p.contains(e.target) && !anchor.contains(e.target)) { p.remove(); document.removeEventListener("click", close, true); } };
    setTimeout(() => document.addEventListener("click", close, true), 0);
  }
  $$("[data-nf]", p).forEach((b) => b.onclick = (e) => { e.stopPropagation(); toggleNotifications(anchor, b.dataset.nf); });
  const nAll = $("#nAll", p);
  if (nAll) nAll.onclick = async (e) => { e.stopPropagation(); await sb.from("notifications").update({ is_read: true }).eq("user_id", S.me.id).eq("is_read", false); HOOK.refreshBadges(); toggleNotifications(anchor, filter); };
  $$("[data-rq]", p).forEach((b) => b.onclick = (e) => { e.stopPropagation(); decide(+b.dataset.rq, b.dataset.ok === "1").then(() => { p.remove(); }); });
  $$("[data-n]", p).forEach((d) => d.onclick = async () => {
    sb.from("notifications").update({ is_read: true }).eq("id", +d.dataset.n).then(() => HOOK.refreshBadges());
    p.remove(); if (d.dataset.link) HOOK.go(d.dataset.link);
  });
}
export async function decide(reqId, approve) {
  if (!(await confirmBox(approve ? L("Lock transfer approve karna hai? Lead / RFQ maangne wale ke paas chala jayega.", "Approve the lock transfer? The lead / RFQ goes to the person who asked.")
                                 : L("Request decline karni hai?", "Decline this request?"), approve ? L("Haan, approve", "Yes, approve") : L("Haan, decline", "Yes, decline"), { danger: !approve }))) return;
  const { data, error } = await sb.rpc("decide_request", { p_req: reqId, p_approve: approve });
  if (error) return fail(error);
  toast(data?.ok ? (approve ? "✅ Lock transfer ho gaya" : "Request decline ki") : "Request ab pending nahi hai", !data?.ok);
  HOOK.softRefresh(); HOOK.refreshBadges();
}
// ---------------------------------------------------------------------
//  Release with a reason (shown to the next person in lock history)
// ---------------------------------------------------------------------
const REL_REASONS = [["Number band / galat", "Number off / wrong"], ["Interested nahi", "Not interested"], ["Baad mein call karo", "Call back later"],
  ["Kahin aur se le liya", "Bought elsewhere"], ["Mera area / product nahi", "Not my area / product"]];
const coolDays = () => S.settings?.locks?.cooldown_days ?? 7;
const freeChances = () => S.settings?.locks?.free_chances ?? 2;
const DROPS = ["release", "expire", "stale", "claim"];
// how many chances this person has already used on one lead / RFQ (from its lock history)
export function dropsUsed(hist, uid = S.me?.id) {
  const since = Date.now() - coolDays() * 864e5;
  return (hist || []).filter((x) => x.from_user === uid && x.to_user !== uid && DROPS.includes(x.why) && !x.pardoned && new Date(x.at).getTime() > since).length;
}
const chanceNote = (used) => {
  if (coolDays() <= 0) return "";
  const left = freeChances() - used;            // chances left BEFORE this release
  if (left > 1) return L(` Aap ise wapas le sakte ho — is lead pe abhi <b>${left} chance</b> baaki hain.`, ` You can take it back — <b>${left} chances</b> left on this lead.`);
  if (left === 1) return L(` Aap ise wapas le sakte ho — ye <b>aakhri chance</b> hai.`, ` You can take it back — this is your <b>last chance</b>.`);
  return L(` <b style="color:var(--bad)">⚠️ Chances khatam: ab chhoda to ${coolDays()} din tak aap ise dobara lock nahi kar paoge</b> (Admin reset kar sakta hai).`,
           ` <b style="color:var(--bad)">⚠️ No chances left: release now and you can't re-lock it for ${coolDays()} days</b> (an Admin can reset this).`);
};
// toast after a release: chances left / ban
export function releasedMsg(d) {
  if (!d?.ok) return L("Release nahi hua", "Couldn't release");
  if (d.banned_until) return L(`🔓 Release ho gaya · chances khatam — ${dt(d.banned_until)} tak aap ise dobara lock nahi kar sakte (Admin reset kar sakta hai)`, `🔓 Released · no chances left — you can't re-lock it until ${dt(d.banned_until)} (an Admin can reset this)`);
  if (d.drops != null && d.chances != null && (d.days ?? 7) > 0) { const left = d.chances - d.drops;
    return left > 0 ? L(`🔓 Release ho gaya · galti hui? wapas le sakte ho (${left} chance baaki)`, `🔓 Released · mistake? you can take it back (${left} chance${left > 1 ? "s" : ""} left)`)
                    : L("🔓 Release ho gaya · wapas le sakte ho, par agli baar chhoda to ban lagega", "🔓 Released · you can take it back, but the next release starts a ban"); }
  return L("🔓 Release ho gaya — ab pool mein hai", "🔓 Released — it's in the pool now");
}
export function askRelease({ force = false, holder = "", used = 0 } = {}) {
  return new Promise((res) => {
    let done = false; const fin = (v) => { if (!done) { done = true; res(v); } };
    const m = modal({
      title: force ? L(`${holder} ka lock hatao`, `Remove ${holder}'s lock`) : L("🔓 Release — kyun chhod rahe ho?", "🔓 Release — why are you dropping it?"),
      body: `<p class="mu" style="margin-top:0">${force ? L("Unhe notification jayega. Wajah likho (optional):", "They'll be notified. Reason (optional):")
        : L("Agle bande ko dikhega kyun chhoda. Ek wajah chuno ya likho.", "The next person will see why. Pick or type a reason.") + chanceNote(used)}</p>
        <div class="row" style="gap:6px;margin:8px 0 10px">${REL_REASONS.map((r) => `<button type="button" class="chip" data-rr="${h(r[0])}">${h(isEn() ? r[1] : r[0])}</button>`).join("")}</div>
        <input class="input" id="rrT" maxlength="300" placeholder="${h(L("Ya apni wajah likho…", "Or type your own reason…"))}">`,
      foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="rrGo">🔓 Release</button>`,
    });
    const inp = $("#rrT", m);
    $$("[data-rr]", m).forEach((c) => c.onclick = () => { $$("[data-rr]", m).forEach((x) => x.classList.toggle("on", x === c)); inp.value = c.dataset.rr; closeModal(); fin(c.dataset.rr); });   // one tap = done
    $("#rrGo", m).onclick = () => {
      const v = inp.value.trim();
      if (!force && !v) { inp.focus(); return toast(L("Ek wajah chuno — agle bande ke kaam aayegi", "Pick a reason — it helps the next person"), true); }
      closeModal(); fin(v || null);
    };
    m._onclose = () => fin(false);          // Cancel, ✕, Esc or a click outside = no
  });
}

// ---------------------------------------------------------------------
//  Handover: all of one person's leads / RFQs / tasks → someone else (or pool)
// ---------------------------------------------------------------------
export async function openHandover(fromId, onDone) {
  const people = S.team.filter((u) => u.role !== "admin" || u.id === fromId);
  const m = modal({
    title: L("🔁 Kaam handover karo", "🔁 Hand over work"),
    body: `<p class="mu" style="margin-top:0">${L("Koi chhuti pe hai ya company chhod raha hai? Uske saare open leads, RFQs, tasks (aur tickets / renewals) ek click mein kisi aur ko do — ya pool mein daalo.",
      "Someone on leave or leaving? Move all their open leads, RFQs, tasks (and tickets / renewals) to someone else in one click — or back to the pool.")}</p>
      <div class="grid2"><div><label class="f">${L("Kiska kaam", "From")}</label><select class="input" id="hoF">${people.map((u) => `<option value="${u.id}" ${u.id === fromId ? "selected" : ""}>${h(u.full_name)}${u.active ? "" : " (disabled)"}</option>`).join("")}</select></div>
      <div><label class="f">${L("Kisko dena hai", "To")}</label><select class="input" id="hoT"><option value="">🔓 ${L("Free pool (sab ke liye)", "Free pool (anyone)")}</option>${S.team.filter((u) => u.active).map((u) => `<option value="${u.id}">${h(u.full_name)}</option>`).join("")}</select></div></div>
      <label class="row check" style="margin-top:10px"><input type="checkbox" id="hoW" checked> ${L("Won customers bhi do (sirf jab kisi bande ko de rahe ho)", "Include won customers (only when giving to a person)")}</label>
      <div class="card" id="hoP" style="padding:10px 14px;margin-top:12px">…</div>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="hoGo">🔁 Handover</button>`,
  });
  const F = $("#hoF", m), T = $("#hoT", m), W = $("#hoW", m), P = $("#hoP", m);
  const preview = async () => {
    const f = F.value, won = W.checked && T.value;
    const cnt = (q) => q.then((r) => r.count ?? 0);
    const [l, lw, r, t] = await Promise.all([
      cnt(sb.from("leads").select("id", { count: "exact", head: true }).eq("owner_id", f).in("status", OPEN_STATUSES)),
      won ? cnt(sb.from("leads").select("id", { count: "exact", head: true }).eq("owner_id", f).eq("status", "won")) : 0,
      cnt(sb.from("rfqs").select("id", { count: "exact", head: true }).eq("owner_id", f).in("status", won ? ["new", "in_progress", "quoted", "negotiating", "won"] : ["new", "in_progress", "quoted", "negotiating"])),
      cnt(sb.from("tasks").select("id", { count: "exact", head: true }).eq("assignee_id", f).eq("done", false))]);
    P.innerHTML = `<b>${L("Jayega", "Will move")}:</b> ${l} ${L("open leads", "open leads")}${won ? ` + ${lw} won` : ""} · ${r} RFQs · ${t} tasks${T.value ? ` · ${L("open tickets + active renewals bhi", "plus open tickets + active renewals")}` : ""}
      ${F.value === T.value ? `<div style="color:var(--bad)">${L("Same banda chuna hai", "Same person picked twice")}</div>` : ""}`;
  };
  [F, T, W].forEach((x) => x.onchange = preview); preview();
  $("#hoGo", m).onclick = (e) => busy(e.target, async () => {
    if (F.value === T.value) return toast(L("Alag-alag log chuno", "Pick two different people"), true);
    const { data, error } = await sb.rpc("handover_locks", { p_from: F.value, p_to: T.value || null, p_won: W.checked });
    if (error) throw error;
    closeModal();
    toast(`🔁 ${L("Handover ho gaya", "Handed over")}: ${data.leads} leads · ${data.rfqs} RFQs · ${data.tasks} tasks${data.tickets + data.renewals ? ` · ${data.tickets} tickets · ${data.renewals} renewals` : ""} — ${L("galti hui to Undo (🕘) se wapas", "use Undo (🕘) if it was a mistake")}`);
    onDone?.();
  });
}

// ---------------------------------------------------------------------
//  Locks & requests page
// ---------------------------------------------------------------------
const goLead = (id) => { location.hash = "#/leads/" + id; };
export async function viewRequests(el) {
  const now = Date.now(), soon = new Date(now + 864e5).toISOString();
  const lk = S.settings?.locks || {}, max = lk.max_active_per_user ?? 150;
  // manager cards: ask now, in the same round as the page (they fill in when the page is drawn)
  const staleP = isMgr() ? Promise.resolve(sb.rpc("stale_locks", { p_days: lk.stale_days ?? 2 })) : null, bansP = isMgr() ? Promise.resolve(sb.rpc("lock_bans")) : null;
  const [{ data, error }, { data: mine }, { data: droppedRaw }] = await Promise.all([
    sb.from("lock_requests").select("*").order("created_at", { ascending: false }).limit(200),
    sb.from("leads").select("id, company, city, lock_until, next_follow_up, status, last_contacted").eq("owner_id", S.me.id).gt("lock_until", new Date(now).toISOString()).in("status", OPEN_STATUSES).order("lock_until").limit(1000),
    sb.from("lock_history").select("entity, entity_id, why, reason, at, to_user").eq("from_user", S.me.id).eq("pardoned", false).in("why", DROPS).gt("at", new Date(now - coolDays() * 864e5).toISOString()).order("at", { ascending: false }).limit(200),
  ]);
  if (error) throw error;
  // one row per lead I dropped: chances used, banned or not
  const dmap = new Map();
  (droppedRaw || []).filter((d) => d.to_user !== S.me.id).forEach((d) => { const k = d.entity + ":" + d.entity_id, g = dmap.get(k); if (g) g.n++; else dmap.set(k, { ...d, n: 1 }); });
  const dropped = [...dmap.values()].map((d) => ({ ...d, banned: coolDays() > 0 && d.n > freeChances() })).sort((a, b) => b.banned - a.banned).slice(0, 40);
  const leadIds = data.filter((r) => r.entity === "lead").map((r) => r.entity_id).concat(dropped.filter((d) => d.entity === "lead").map((d) => d.entity_id));
  const rfqIds = data.filter((r) => r.entity === "rfq").map((r) => r.entity_id);
  const [{ data: ls }, { data: rs }] = await Promise.all([
    leadIds.length ? sb.from("leads").select("id, company").in("id", [...new Set(leadIds)]) : { data: [] },
    rfqIds.length ? sb.from("rfqs").select("id, company, rfq_no").in("id", rfqIds) : { data: [] }]);
  const lname = (id) => (ls || []).find((x) => x.id === id)?.company;
  const nm = (r) => r.entity === "lead" ? lname(r.entity_id) : ((x) => x && `${x.rfq_no} · ${x.company}`)((rs || []).find((x) => x.id === r.entity_id));
  const sec = (title, list, mineAsHolder) => `<div class="sec-t" style="margin-top:18px">${title} (${list.length})</div><div class="card">${list.map((r) => `
    <div class="row" style="padding:11px 16px;border-bottom:1px solid var(--line);flex-wrap:nowrap">
      <div style="flex:1;min-width:0"><b>${h(nm(r) || r.entity + " #" + r.entity_id)}</b> <span class="badge">${r.entity === "lead" ? "Lead" : "RFQ"}</span>
        <div class="mu" style="font-size:12.5px">${mineAsHolder ? L(h(userName(r.requester)) + " maang raha/rahi hai", h(userName(r.requester)) + " is asking for it") : "Holder: " + h(userName(r.holder))}${r.note ? ` — “${h(r.note)}”` : ""} · ${h(ago(r.created_at))}</div></div>
      ${r.status === "pending" && (mineAsHolder || isMgr()) && r.requester !== S.me.id ? `<button class="btn sm primary" data-ok="1" data-rq="${r.id}">✅ De do</button><button class="btn sm" data-ok="0" data-rq="${r.id}">Mana</button>` : `<span class="badge ${r.status === "approved" ? "good" : r.status === "pending" ? "warn" : ""}">${h(r.status)}</span>`}
    </div>`).join("") || '<div class="empty" style="padding:16px">—</div>'}</div>`;

  // ---- my locks ----
  const my = mine || [], exp = my.filter((l) => l.lock_until < soon), pct = Math.min(100, Math.round((my.length / max) * 100));
  const myCard = `<div class="card" style="padding:16px">
    <div class="row"><div style="flex:1;min-width:200px"><div class="mu" style="font-size:12.5px">${L("Mere active locks", "My active locks")}</div>
      <div style="font-size:26px;font-weight:700">${my.length} <span class="mu" style="font-size:15px;font-weight:500">/ ${max}</span></div></div>
      ${exp.length ? `<span class="badge warn" style="font-size:13px">⏳ ${exp.length} ${L("kal tak khatam", "expire within 24h")}</span>` : `<span class="badge good">✔ ${L("Koi lock khatam nahi ho raha", "Nothing expiring")}</span>`}</div>
    <div class="lkbar ${pct >= 90 ? "hot" : ""}"><i style="width:${pct}%"></i></div>
    <div class="mu" style="font-size:12.5px">${pct >= 90 ? L("⚠️ Limit ke paas — naye leads lene se pehle purane khatam karo ya release karo.", "⚠️ Near the limit — finish or release old leads before taking new ones.")
      : L(`Lead pe call / email / note karte hi lock ${lk.lead_days ?? 3} din badh jata hai. Kaam nahi kiya to lead pool mein chala jata hai.`, `Any call / email / note on a lead extends its lock by ${lk.lead_days ?? 3} days. No work → it goes back to the pool.`)}</div>
  </div>
  ${exp.length ? `<div class="sec-t" style="margin-top:18px">⏳ ${L("24 ghante mein khatam — aaj call karo", "Expiring in 24h — call today")} (${exp.length})</div><div class="card">${exp.slice(0, 60).map((l) => `
    <div class="row" style="padding:10px 16px;border-bottom:1px solid var(--line);flex-wrap:nowrap;cursor:pointer" data-go-lead="${l.id}">
      <div style="flex:1;min-width:0"><b>${h(l.company)}</b><div class="mu" style="font-size:12.5px">${h(l.city || "")} · ${L("lock khatam", "lock ends")} ${h(dt(l.lock_until))} · ${L("last call", "last call")} ${h(ago(l.last_contacted))}</div></div>
      <button class="btn sm primary">📞 ${L("Kholo", "Open")}</button></div>`).join("")}</div>` : ""}
  ${dropped.length ? `<details class="card sec" style="margin-top:18px" ${dropped.some((d) => d.banned) ? "open" : ""}><summary>🎟️ ${L("Chhode hue leads — chances", "Leads I dropped — chances")} (${dropped.length})${dropped.some((d) => d.banned) ? ` · <span style="color:var(--bad)">${dropped.filter((d) => d.banned).length} ${L("ban", "banned")}</span>` : ""}</summary><div class="card-b" style="padding:4px 16px">
    <div class="mu" style="font-size:12.5px;padding:8px 0">${L(`Har lead pe ${freeChances()} chance: itni baar chhod ke wapas le sakte ho. Uske baad chhoda to ${coolDays()} din ka ban. Galti se hua? Admin se bolo — wo reset kar sakta hai.`, `${freeChances()} chances per lead: you can drop and re-take it that many times. One more drop starts a ${coolDays()}-day ban. A mistake? Ask your Admin to reset it.`)}</div>${dropped.map((d) => `
    <div class="row" style="padding:7px 0;border-top:1px solid var(--line)"><span style="flex:1">${d.entity === "lead" ? `<a href="#/leads/${d.entity_id}">${h(lname(d.entity_id) || "#" + d.entity_id)}</a>` : "RFQ #" + d.entity_id}</span>
      ${d.banned ? `<span class="badge bad">🚫 ${L("Ban", "Banned")} · ${h(dt(new Date(new Date(d.at).getTime() + coolDays() * 864e5)))} ${L("tak", "")}</span>` : `<span class="badge ${d.n >= freeChances() ? "warn" : ""}">🎟️ ${Math.min(d.n, freeChances())}/${freeChances()} ${L("chance use hue", "chances used")}</span>`}
      <span class="mu" style="font-size:12px">${h(d.why === "expire" ? L("lock khatam", "expired") : d.why === "stale" ? L("manager ne hataya", "removed by manager") : L("aapne chhoda", "you released"))}${d.reason ? ` — “${h(d.reason)}”` : ""}</span></div>`).join("")}</div></details>` : ""}`;

  el.innerHTML = myCard
    + sec("🙋 Mujhse maange gaye", data.filter((r) => r.holder === S.me.id && r.status === "pending"), true)
    + sec("📤 Maine maange", data.filter((r) => r.requester === S.me.id), false)
    + (isMgr() ? sec("👥 Team ke pending requests", data.filter((r) => r.status === "pending" && r.holder !== S.me.id && r.requester !== S.me.id), true)
      + `<div class="sec-t" style="margin-top:24px">🎟️ ${L("Team ke bans & chances", "Team bans & chances")}</div><div id="banBox" class="card"><div class="empty" style="padding:16px">…</div></div>
         <div class="sec-t" style="margin-top:24px">🧹 ${L("Stale locks — lock liya par kaam nahi", "Stale locks — locked but no work")}</div><div id="staleBox" class="card"><div class="empty" style="padding:16px">…</div></div>
         <div class="row" style="margin-top:18px;gap:8px"><button class="btn" id="hoBtn">🔁 ${L("Handover (chhuti / resign)", "Handover (leave / exit)")}</button>${isAdmin() ? `<button class="btn" id="lkSet">⚙️ ${L("Lock rules", "Lock rules")}</button>` : ""}</div>` : "");
  $$("[data-rq]", el).forEach((b) => b.onclick = () => decide(+b.dataset.rq, b.dataset.ok === "1").then(() => viewRequests(el)));
  $$("[data-go-lead]", el).forEach((b) => b.onclick = () => goLead(b.dataset.goLead));
  if (!isMgr()) return;
  $("#hoBtn", el).onclick = () => openHandover(null, () => viewRequests(el));
  $("#lkSet", el)?.addEventListener("click", () => lockRules(() => viewRequests(el)));
  staleReport($("#staleBox", el), lk.stale_days ?? 2, staleP);
  banReport($("#banBox", el), bansP);
}

// managers: who used chances / is banned on which lead — reset it or hand the lead back
async function banReport(box, pre) {
  const { data, error } = await (pre || sb.rpc("lock_bans"));
  if (error) { box.innerHTML = `<div class="empty" style="padding:16px">${h(error.message)}</div>`; return; }
  const by = new Map(); (data || []).forEach((r) => { if (!by.has(r.user_id)) by.set(r.user_id, []); by.get(r.user_id).push(r); });
  box.innerHTML = `<div class="mu" style="font-size:12.5px;padding:10px 16px;border-bottom:1px solid var(--line)">${L(`Har bande ko har lead pe ${freeChances()} chance milte hain. Chances khatam hone ke baad chhoda to ${coolDays()} din ka ban. Yahan se aap chance / ban hata sakte ho, ya lead seedha wapas de sakte ho.`,
    `Everyone gets ${freeChances()} chances per lead. Dropping it again after that starts a ${coolDays()}-day ban. Reset a chance / ban here, or hand the lead straight back.`)}</div>
    ${[...by].map(([u, rows]) => { const nb = rows.filter((r) => r.banned_until).length; return `<div class="stg"><div class="row" style="padding:10px 16px;border-bottom:1px solid var(--line);flex-wrap:nowrap">
        <b style="flex:1">${h(userName(u))}</b>${nb ? `<span class="badge bad">🚫 ${nb} ${L("ban", "banned")}</span>` : ""}<span class="badge">${rows.length} ${L("lead", rows.length > 1 ? "leads" : "lead")}</span>
        <button type="button" class="btn sm" data-pall="${u}">♻️ ${L("Sab reset", "Reset all")}</button><button type="button" class="btn sm ghost" data-stt>${nb ? L("Chhupao", "Hide") + " ▴" : L("Dikhao", "Show") + " ▾"}</button></div><div class="stl" ${nb ? "" : "hidden"}>
      ${rows.map((r) => `<div class="row" style="padding:8px 16px 8px 32px;border-bottom:1px solid var(--line)">
        <span style="flex:1;min-width:180px"><a href="${r.entity === "lead" ? "#/leads/" + r.entity_id : "#/rfqs"}">${h(r.company || "#" + r.entity_id)}</a> <span class="badge">${r.entity === "lead" ? "Lead" : "RFQ"}</span>
          <div class="mu" style="font-size:12px">${h(r.last_why === "expire" ? L("lock khatam hua", "lock expired") : r.last_why === "stale" ? L("stale — manager ne hataya", "stale — removed by manager") : L("khud chhoda", "released"))}${r.last_reason ? ` — “${h(r.last_reason)}”` : ""} · ${h(ago(r.last_at))}${r.holder ? ` · ${L("abhi", "now with")} ${h(userName(r.holder))}${L(" ke paas", "")}` : ` · ${L("abhi pool mein", "now in the pool")}`}</div></span>
        ${r.banned_until ? `<span class="badge bad">🚫 ${L("Ban", "Banned")} · ${h(dt(r.banned_until))} ${L("tak", "")}</span>` : `<span class="badge ${r.drops >= r.chances ? "warn" : ""}">🎟️ ${Math.min(r.drops, r.chances)}/${r.chances}</span>`}
        <button type="button" class="btn sm" data-pone="${u}|${r.entity}|${r.entity_id}|0">♻️ ${L("Reset", "Reset")}</button>
        ${r.holder && r.holder !== u ? "" : r.holder === u ? "" : `<button type="button" class="btn sm primary" data-pone="${u}|${r.entity}|${r.entity_id}|1">↩️ ${L("Lead wapas do", "Give lead back")}</button>`}</div>`).join("")}</div></div>`; }).join("")
    || `<div class="empty" style="padding:16px">✔ ${L("Kisi ne koi chance use nahi kiya", "Nobody has used a chance")}</div>`}`;
  $$("[data-stt]", box).forEach((b) => b.onclick = () => { const l = b.closest(".stg").querySelector(".stl"); l.hidden = !l.hidden; b.textContent = l.hidden ? L("Dikhao", "Show") + " ▾" : L("Chhupao", "Hide") + " ▴"; });
  const run = (btn, args, msg) => busy(btn, async () => {
    if (!(await confirmBox(args.p_give ? L(`${userName(args.p_user)} ko ye lead wapas dena hai?`, `Give this lead back to ${userName(args.p_user)}?`) : L(`${userName(args.p_user)} ka chance / ban reset karna hai?`, `Reset ${userName(args.p_user)}'s chance / ban?`), L("Haan", "Yes")))) return;
    const { data: d, error: e } = await sb.rpc("pardon_lock", args); if (e) throw e;
    toast(args.p_give ? (d.given ? L("↩️ Lead wapas de diya ✔", "↩️ Lead handed back ✔") : L(`Reset ho gaya, par lead abhi ${userName(d.holder)} ke paas hai`, `Reset done, but the lead is with ${userName(d.holder)} right now`)) : msg); banReport(box); HOOK.softRefresh?.(); });
  $$("[data-pone]", box).forEach((b) => b.onclick = () => { const [u, en, id, give] = b.dataset.pone.split("|"); run(b, { p_user: u, p_entity: en, p_id: +id, p_give: give === "1" }, L("♻️ Chance / ban hata diya ✔", "♻️ Chance / ban cleared ✔")); });
  $$("[data-pall]", box).forEach((b) => b.onclick = async () => { const u = b.dataset.pall;
    if (!(await confirmBox(L(`${userName(u)} ke saare used chances aur ban hata dein?`, `Clear all used chances and bans for ${userName(u)}?`), L("Haan, reset", "Yes, reset")))) return;
    run(b, { p_user: u, p_entity: null, p_id: null, p_give: false }, L("♻️ Sab reset ✔", "♻️ All reset ✔")); });
}

async function staleReport(box, days, pre) {
  const { data, error } = await (pre || sb.rpc("stale_locks", { p_days: days }));
  if (error) { box.innerHTML = `<div class="empty" style="padding:16px">${h(error.message)}</div>`; return; }
  const by = new Map(); (data || []).forEach((r) => { if (!by.has(r.owner_id)) by.set(r.owner_id, []); by.get(r.owner_id).push(r); });
  box.innerHTML = `<div class="row" style="padding:10px 16px;border-bottom:1px solid var(--line)"><span class="mu" style="font-size:12.5px;flex:1">${L("Jinpe itne din se koi call / email / note nahi hua (aage ka follow-up set ho to nahi dikhte):", "No call / email / note for this many days (leads with a future follow-up are skipped):")}</span>
      <select class="input" id="stD" style="width:auto;height:30px">${[1, 2, 3, 5, 7].map((d) => `<option value="${d}" ${d === days ? "selected" : ""}>${d} ${L("din", d > 1 ? "days" : "day")}</option>`).join("")}</select>
      <button class="btn sm danger" id="stGo" disabled>🧹 ${L("Selected release", "Release selected")} (<span id="stN">0</span>)</button></div>
    ${[...by].map(([u, rows]) => `<div class="stg"><div class="row" style="padding:10px 16px;border-bottom:1px solid var(--line);flex-wrap:nowrap"><input type="checkbox" data-stall="${u}" aria-label="${h(L("Sab chuno", "Select all"))}">
        <b style="flex:1">${h(userName(u))}</b><span class="badge warn">${rows.length}</span><button type="button" class="btn sm ghost" data-stt>${L("Dikhao", "Show")} ▾</button></div><div class="stl" hidden>
      ${rows.map((r) => `<label class="row check" style="padding:7px 16px 7px 40px;border-bottom:1px solid var(--line);flex-wrap:nowrap"><input type="checkbox" data-st="${r.entity}:${r.id}" data-u="${u}">
        <span style="flex:1;min-width:0"><a href="${r.entity === "lead" ? "#/leads/" + r.id : "#/rfqs"}">${h(r.company)}</a> <span class="badge">${r.entity === "lead" ? "Lead" : "RFQ"}</span></span>
        <span class="mu" style="font-size:12px;white-space:nowrap">${L("last kaam", "last work")} ${h(ago(r.last_touch))}</span></label>`).join("")}</div></div>`).join("")
    || `<div class="empty" style="padding:16px">✔ ${L("Sab log apne locks pe kaam kar rahe hain", "Everyone is working their locks")}</div>`}`;
  const sel = () => $$("[data-st]:checked", box);
  const upd = () => { const n = sel().length; $("#stN", box).textContent = n; $("#stGo", box).disabled = !n; };
  $$("[data-st]", box).forEach((c) => c.onchange = upd);
  $$("[data-stall]", box).forEach((c) => c.onchange = () => { $$(`[data-u="${c.dataset.stall}"]`, box).forEach((x) => x.checked = c.checked); upd(); });
  $("#stD", box).onchange = (e) => staleReport(box, +e.target.value);
  $$("[data-stt]", box).forEach((b) => b.onclick = () => { const l = b.closest(".stg").querySelector(".stl"); l.hidden = !l.hidden; b.textContent = l.hidden ? L("Dikhao", "Show") + " ▾" : L("Chhupao", "Hide") + " ▴"; });
  $("#stGo", box).onclick = (e) => busy(e.target, async () => {
    const ids = { lead: [], rfq: [] }; sel().forEach((c) => { const [k, id] = c.dataset.st.split(":"); ids[k].push(+id); });
    if (!(await confirmBox(L(`${ids.lead.length + ids.rfq.length} locks hata ke pool mein daalne hain? Holders ko notification jayega aur wo ${coolDays()} din tak inhe dobara nahi le paayenge.`,
      `Release ${ids.lead.length + ids.rfq.length} locks to the pool? Holders get notified and can't re-lock them for ${coolDays()} days.`), L("Release", "Release")))) return;
    let n = 0;
    for (const k of ["lead", "rfq"]) if (ids[k].length) { const { data: c, error: er } = await sb.rpc("release_bulk", { p_entity: k, p_ids: ids[k], p_reason: L("Kaam nahi hua (stale)", "No work done (stale)") }); if (er) throw er; n += c || 0; }
    toast(`🧹 ${n} ${L("locks pool mein", "locks released to pool")}`); staleReport(box, +$("#stD", box).value);
  });
}

function lockRules(done) {
  const lk = S.settings?.locks || {}, sp = S.settings?.rfq_speed || {};
  const m = modal({
    title: L("⚙️ Lock rules", "⚙️ Lock rules"),
    body: `<div class="grid2">
      <div><label class="f">${L("Lead lock (din)", "Lead lock (days)")}</label><input class="input" type="number" min="1" max="30" id="lr1" value="${lk.lead_days ?? 3}"></div>
      <div><label class="f">${L("RFQ lock (din)", "RFQ lock (days)")}</label><input class="input" type="number" min="1" max="30" id="lr2" value="${lk.rfq_days ?? 2}"></div>
      <div><label class="f">${L("Ek bande ke max locks", "Max locks per person")}</label><input class="input" type="number" min="10" max="2000" id="lr3" value="${lk.max_active_per_user ?? 150}"></div>
      <div><label class="f">${L("Chhoda hua lead dobara lene ka gap (din, 0 = off)", "Re-lock cooldown (days, 0 = off)")}</label><input class="input" type="number" min="0" max="60" id="lr4" value="${lk.cooldown_days ?? 7}"></div>
      <div><label class="f">${L("Stale report: kitne din bina kaam", "Stale report: days without work")}</label><input class="input" type="number" min="1" max="30" id="lr5" value="${lk.stale_days ?? 2}"></div>
      <div><label class="f">${L("Ban se pehle kitne chance (har lead pe)", "Free chances before a ban (per lead)")}</label><input class="input" type="number" min="0" max="10" id="lr6" value="${lk.free_chances ?? 2}"></div>
    </div>
    <div class="sec-t" style="margin-top:16px">⚡ ${L("RFQ speed rule", "RFQ speed rule")}</div>
    <label class="row check"><input type="checkbox" id="rs1" ${sp.enabled !== false ? "checked" : ""}> ${L("Website / email / IndiaMART RFQ pe tay minute mein call / email nahi hua to apne aap agle free bande ko (Mon–Sat, 9:30–7 baje)", "If nobody calls / emails a web / email / IndiaMART RFQ in time, move it to the next free person (Mon–Sat, 9:30–19:00)")}</label>
    <div class="grid2"><div><label class="f">${L("Minute", "Minutes")}</label><input class="input" type="number" min="5" max="240" id="rs2" value="${sp.minutes ?? 15}"></div>
      <div><label class="f">${L("Max kitni baar aage bheje", "Max hops")}</label><input class="input" type="number" min="1" max="10" id="rs3" value="${sp.max_hops ?? 3}"></div></div>
    <p class="mu" style="font-size:12.5px">${L("Pehle us customer ke lead owner ko milta hai, warna jo online hai aur jiske paas kam naye RFQ hain. RFQ page ka access jinke paas hai wahi isme aate hain. Koi na mile to Admin / Manager ko alert.", "It goes first to that customer's lead owner, else to whoever is online with the fewest new RFQs — only people with RFQ page access. If nobody fits, Admin / Manager get an alert.")}</p>`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="lrS">Save</button>`,
  });
  $("#lrS", m).onclick = (e) => busy(e.target, async () => {
    const n = (id) => Math.max(0, parseInt($(id, m).value, 10) || 0), at = new Date().toISOString();
    const locks = { ...lk, lead_days: Math.max(1, n("#lr1")), rfq_days: Math.max(1, n("#lr2")), max_active_per_user: Math.max(10, n("#lr3")), cooldown_days: n("#lr4"), stale_days: Math.max(1, n("#lr5")), free_chances: n("#lr6") };
    const speed = { ...sp, enabled: $("#rs1", m).checked, minutes: Math.max(5, n("#rs2")), max_hops: Math.max(1, n("#rs3")) };
    if (speed.enabled && !sp.enabled) speed.since = at;      // don't reroute old RFQs when switched on later
    const { error } = await sb.from("settings").upsert([{ key: "locks", value: locks, updated_by: S.me.id, updated_at: at }, { key: "rfq_speed", value: speed, updated_by: S.me.id, updated_at: at }]);
    if (error) throw error;
    S.settings.locks = locks; S.settings.rfq_speed = speed;
    closeModal(); toast(L("Lock rules saved ✔", "Lock rules saved ✔")); done?.();
  });
}
// v238 · "🧩 Apna product pitch karo": take one product line on a customer someone else holds.
// taken = lines already held (by the lead holder or others) → not offered. Resolves true when the line is mine.
export function pitchLine(lead, taken = []) {
  const busyL = new Set(taken.filter(Boolean).map((x) => x.toLowerCase()));
  const opts = CATEGORIES.filter((c) => !busyL.has(c.toLowerCase()));
  return new Promise((res) => {
    let done = false;
    const m = modal({
      title: L("🧩 Apna product pitch karo", "🧩 Pitch my product"),
      body: `<p>${L(`<b>${h(lead.company)}</b> ${h(userName(lead.owner_id))} ke paas hai. Aap apni product line le sakte ho — unka lock waisa hi rahega, unhe message chala jayega.`,
        `<b>${h(lead.company)}</b> is with ${h(userName(lead.owner_id))}. You can take your own product line — their lock stays as it is and they get a message.`)}</p>
        <label class="f">${L("Aap kya bechoge?", "What will you sell?")}</label>
        ${opts.length ? `<div class="chips" id="plC">${opts.map((c, i) => `<button type="button" class="chip${i ? "" : " on"}" data-pl="${h(c)}">${h(c)}</button>`).join("")}</div>` : `<p class="mu">${L("Saari lines kisi na kisi ke paas hain", "Every line is already taken")}</p>`}
        <p class="mu" style="font-size:12.5px;margin-top:10px">${L("Line lock milte hi number dikhega — call, email, note, task aur apni quotation bhej sakte ho. Lead ka status / details holder hi badlega. Lock har call / email pe badhta hai.",
          "Once you hold the line the number shows — you can call, email, add notes and tasks and send your own quotations. Only the holder changes the lead's status / details. The lock renews with every call / email.")}</p>`,
      foot: `<button class="btn" data-close>Cancel</button>${opts.length ? `<button class="btn primary" id="plGo">🧩 ${L("Line lock karo", "Take the line")}</button>` : ""}`,
    });
    m._onclose = () => { if (!done) { done = true; res(false); } };          // Cancel, ✕, Esc or a click outside = no
    $$("[data-pl]", m).forEach((b) => b.onclick = () => { $$("[data-pl]", m).forEach((x) => x.classList.toggle("on", x === b)); });
    $("#plGo", m)?.addEventListener("click", (e) => busy(e.target, async () => {
      const line = $("[data-pl].on", m)?.dataset.pl;
      if (!line) return;
      const { data: r, error } = await sb.rpc("claim_line", { p_lead: lead.id, p_line: line });
      if (error) throw error;
      if (!r?.ok) return toast(lineFailMsg(r || {}), true);
      done = true; res(true); closeModal();
      toast(L(`🧩 ${line} line aapki — ab call / email / quote kar sakte ho`, `🧩 The ${line} line is yours — you can call / email / quote now`));
      HOOK.softRefresh();
    }));
  });
}
export function requestAccess(entity, row) {
  const k = lockOf(row);
  const m = modal({
    title: L(`🙋 ${k.holder} se access maango`, `🙋 Request access from ${k.holder}`),
    body: `<p>${L(`<b>${h(row.company)}</b> abhi <b>${h(k.holder)}</b> ke paas locked hai (till ${h(dt(k.until))}). Request bhejne pe unhe notification jayega; wo approve karenge toh lock aapke naam ho jayega.`,
      `<b>${h(row.company)}</b> is currently locked by <b>${h(k.holder)}</b> (until ${h(dt(k.until))}). They'll get a notification; if they approve, the lock moves to you.`)}</p>
      <label class="f">Reason (optional)</label><input class="input" id="raN" maxlength="300" placeholder="e.g. Ye mera purana client hai / unhone mujhe call kiya">
      ${entity === "lead" ? `<div class="raline">🧩 ${L("Sirf apna product bechna hai (jaise SketchUp)? Poora lead maangne ki zarurat nahi —", "Only want to sell your own product (e.g. SketchUp)? No need to ask for the whole lead —")} <button class="btn sm" id="raLine">${L("Apna product pitch karo", "Pitch my product")}</button></div>` : ""}`,
    foot: `<button class="btn" data-close>Cancel</button><button class="btn primary" id="raGo">Request bhejo</button>`,
  });
  $("#raLine", m)?.addEventListener("click", async () => {
    closeModal();
    if (await pitchLine(row, [])) HOOK.openLead?.(row.id);
  });
  $("#raGo", m).onclick = (e) => busy(e.target, async () => {
    const { data, error } = await sb.rpc("request_access", { p_entity: entity, p_id: row.id, p_note: $("#raN", m).value.trim() || null });
    if (error) throw error;
    closeModal();
    toast(data?.reason === "free" ? "Lead ab free hai — seedha lock kar lo" : data?.duplicate ? "Request pehle se bheji hui hai" : `Request ${k.holder} ko bhej di ✔`);
  });
}
