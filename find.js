// Feature search for the Ctrl+K palette: find any page, card, setting or action by name,
// in English or Hinglish, with small typos forgiven. Pure data + matching; main.js runs the result.
//
// Each feature: [route, hinglish label, english label, keywords, opts]
//   route  — a page ("company") or "@me" (profile window) / "@app" (works anywhere)
//   opts.find  — text of the heading / button to scroll to and flash after the page opens
//   opts.click — selector to click after the page opens (opens that form / window)
//   opts.fn    — name of a handler main.js passes in (gmail, theme, profile)
//   opts.pre   — tab to click first (e.g. the Team tab on Attendance), when it is there
//   opts.admin — Admin only (inside a page a Manager can also open); opts.mgr — Admin / Manager only
export const FEATURES = [
  // workspace
  ["dashboard", "Aaj ka leaderboard", "Today's leaderboard", "leaderboard rank top winner best performer score", { find: "leaderboard" }],
  ["dashboard", "Aane wale follow-ups", "Upcoming follow-ups", "followup due upcoming dashboard", { find: "follow-ups" }],
  ["today", "Aaj ki calling list", "Today's calling queue", "call calling queue dial list script next call", {}],
  ["leads", "Naya lead banao", "Add a new lead", "new lead add create customer company contact naya", { click: '[data-act="newLead"]' }],
  ["leads", "Leads import (Excel / CSV)", "Import leads (Excel / CSV)", "import upload excel csv bulk leads sheet", { click: '[data-act="importLeads"]' }],
  ["leads", "Leads Excel mein nikalo", "Export leads to Excel", "export download excel csv leads backup", { click: '[data-act="exportLeads"]', mgr: true }],
  ["pipeline", "Pipeline board (stage-wise)", "Pipeline board by stage", "kanban board stage deal funnel drag", {}],
  ["rfqs", "Naya RFQ", "New RFQ", "rfq enquiry requirement new add naya", { click: '[data-act="newRfq"]' }],
  ["rfqs", "Enquiry link (website / WhatsApp)", "Enquiry link for website / WhatsApp", "enquiry form link website whatsapp share public rfq", { click: '[data-act="rfqHook"]' }],
  ["inbox", "Gmail setup (reply sync)", "Gmail setup (reply sync)", "gmail apps script sync replies mail connect google", { fn: "gmail" }],
  ["tasks", "Naya task / follow-up", "New task / follow-up", "task followup reminder todo add naya", { click: '[data-act="newTask"]' }],
  ["quotes", "Nayi quotation", "New quotation", "quote quotation proposal offer price gst pdf new create banao", { click: '[data-act="newQuote"]' }],
  ["obf", "OBF — Director approval", "OBF — Director approval", "obf order booking form approve director geninfo print", {}],
  ["orders", "Invoices, payments, outstanding", "Invoices, payments, outstanding", "invoice payment outstanding collection receivable bill due paisa", {}],
  ["purchase", "Vendor PO banao", "Vendor purchase orders", "vendor po purchase order supplier goods received grn", {}],
  ["renewals", "Renewals Excel se update", "Update renewals from Excel", "renewal excel import vendor portal amc sheet expiry update upload", { click: "#rUp" }],
  ["renewals", "Naya renewal", "New renewal", "renewal amc subscription add new expiry naya", { click: "#radd" }],
  ["support", "Naya support ticket", "New support ticket", "ticket complaint issue support service engineer new naya", { click: "#tadd" }],
  ["products", "Products aur vendor prices", "Products and vendor prices", "product price vendor margin catalog list rate", {}],
  ["templates", "Email / WhatsApp templates", "Email / WhatsApp templates", "template email whatsapp message format draft", {}],
  ["requests", "Mere locks", "My locks", "lock locked ownership expire chance request mere", { find: "locks" }],
  ["requests", "Handover (chhuti / resign)", "Handover (leave / exit)", "handover transfer leads resign leave chhutti", { click: "#hoBtn" }],
  ["requests", "Lock rules", "Lock rules", "lock rules days limit setting", { click: "#lkSet", admin: true }],
  // insights
  ["reports", "Calls per day", "Calls per day", "calls report daily chart graph", { find: "Calls per day" }],
  ["reports", "Team performance", "Team performance", "performance team report compare user", { find: "performance" }],
  ["reports", "Funnel", "Sales funnel", "funnel conversion stage report", { find: "Funnel" }],
  ["reports", "Lead sources", "Lead sources", "source indiamart website report where leads come", { find: "Lead sources" }],
  ["reports", "Email performance", "Email performance", "email open rate mail performance report", { find: "Email performance" }],
  ["sales", "Mahine-wise sales", "Sales by month", "sales month monthly revenue chart", { find: ["Mahine-wise", "Sales by month"] }],
  ["sales", "Customer-wise sales", "Sales by customer", "sales customer wise revenue account", { find: ["Customer-wise sales", "Sales by customer"] }],
  ["sales", "Saal-wise sales (FY)", "Sales by financial year", "fy year financial annual sales", { find: ["Saal-wise", "financial year"] }],
  ["sales", "Customer kya kharidte hain", "What customers buy", "product mix buy purchase history", { find: ["Kya kharidte", "What they buy"] }],
  ["daily", "Din ka summary (5:50 PM)", "Day summary (5:50 PM)", "day summary eod end of day daily report 550", {}],
  ["daily", "Visits / check-in", "Visits / check-in", "visit check-in field location gps meeting", { find: "Visits" }],
  ["attendance", "Aaj ki attendance / check-in", "Today's attendance / check-in", "attendance check-in office present in time punch", {}],
  ["attendance", "Leave balance", "Leave balance", "leave balance casual comp-off chhutti", { find: "balance", pre: '[data-at-tab="me"]' }],
  ["attendance", "Leave ki request", "Ask for leave", "leave request apply chhutti holiday off", { find: ["Meri leaves", "My leaves"], pre: '[data-at-tab="me"]' }],
  ["attendance", "Attendance tickets", "Attendance tickets", "attendance ticket late correction missed punch", { find: "Attendance tickets", pre: '[data-at-tab="me"]' }],
  ["attendance", "Approve / reject kiye hue", "Approved & rejected (leave / tickets)", "approved rejected history decided leave ticket kisne approve kiya", { find: ["Approve / reject kiye hue", "Approved & rejected"], pre: '[data-at-tab="team"]', mgr: true }],
  ["attendance", "Holidays", "Holidays", "holiday list chhutti festival", { find: "Holidays", pre: '[data-at-tab="team"]', admin: true }],
  ["attendance", "Office ke rules (timing, late mark)", "Office rules (timing, late mark)", "office rules timing late mark location", { find: ["Office ke rules", "Office rules"], pre: '[data-at-tab="team"]', admin: true }],
  ["attendance", "Salary sheet", "Salary sheet", "salary payroll sheet month export", { find: "Salary sheet", pre: '[data-at-tab="team"]', mgr: true }],
  // admin
  ["team", "Naya user banao", "Add a user", "user add new employee login account staff", { click: '[data-act="addUser"]' }],
  ["team", "Teams aur managers", "Teams and managers", "team manager group", { find: "Teams" }],
  ["team", "Pool leads baanto", "Auto-distribute pool leads", "pool distribute share assign leads auto", { find: ["Pool auto-distribute", "Auto-distribute pool"] }],
  ["team", "User ka password / disable", "Reset a user's password / disable", "password reset change disable block user", {}],
  ["automation", "Privacy — kaun kya dekhe", "Privacy — who sees what", "privacy visibility access who sees", { find: "Privacy" }],
  ["automation", "Auto follow-up & reminders", "Auto follow-ups & reminders", "auto followup reminder payment renewal automatic", { find: "Auto follow" }],
  ["automation", "IndiaMART / website se RFQ apne aap", "RFQs automatically (IndiaMART, website, email)", "indiamart key website form rfq automatic email google places", { find: "RFQ" }],
  ["automation", "Lead quality check", "Lead quality check", "lead quality gate junk check", { find: "Lead quality" }],
  ["automation", "Autodesk subscriptions", "Autodesk subscriptions & renewals", "autodesk partner portal api subscription", { find: "Autodesk" }],
  ["automation", "Tally connector", "Tally connector", "tally accounts sync invoice connector", { find: "Tally" }],
  ["automation", "Overture Maps — naye leads", "Overture Maps — new leads", "overture maps free leads places", { find: "Overture" }],
  ["automation", "Abhi chalao / run history", "Run now / run history", "run now ingest history log", { find: ["Abhi chalao", "Run history"] }],
  ["company", "Company details (GST, address)", "Company details (GST, address)", "company gst gstin address bank details invoice letterhead", { find: "Company details" }],
  ["company", "Outlook / Microsoft 365 setup", "Outlook / Microsoft 365 setup", "outlook microsoft 365 office graph client id tenant secret azure entra", { find: "Outlook / Microsoft 365" }],
  ["company", "Email banners", "Email banners", "email banner signature image mail footer", { find: "Email banners" }],
  ["company", "Mail open tracking", "Mail open tracking", "mail open tracking read receipt pixel", { find: "Mail open tracking" }],
  ["company", "Login screen (branding)", "Login screen (branding)", "login screen branding logo background", { find: "Login screen" }],
  ["company", "Purana ERP data", "Old ERP data", "erp old data visibility", { find: ["Purana ERP", "Old ERP"] }],
  ["company", "Backup", "Backup", "backup download restore excel json nightly", { find: "Backup", admin: true }],
  ["company", "App health", "App health", "health errors status check", { find: "App health", admin: true }],
  ["import", "Data import (Excel / CSV)", "Data import (Excel / CSV)", "import excel csv quotations rfq calling desk backup erp upload", {}],
  ["duplicates", "Duplicate leads saaf karo", "Clean duplicate leads", "duplicate merge same gstin email phone clean", {}],
  ["audit", "Audit log / Undo", "Audit log / Undo", "audit log history undo who changed", {}],
  // my profile (any page) and app settings
  ["@me", "Mera profile", "My profile", "profile photo name designation birthday about", { fn: "profile" }],
  ["@me", "Email signature (naam, phone)", "Email signature (name, phone)", "signature email name phone whatsapp", { fn: "profile", focus: "#pn" }],
  ["@me", "Email kis app mein khule (Outlook / Gmail)", "Open emails in (Outlook / Gmail)", "mail app outlook gmail open emails default client", { fn: "profile", focus: "#pmp" }],
  ["@me", "Language / Bhasha", "Language (English / Hinglish)", "language bhasha english hinglish hindi", { fn: "profile", focus: "#plang" }],
  ["@me", "Phone notifications", "Phone notifications", "push notification phone mobile alert", { fn: "profile", focus: "#pPush" }],
  ["@me", "App guide dobara dekho", "Replay the app guide", "guide tour help tutorial walkthrough", { fn: "profile", focus: "#pTour" }],
  ["@me", "Mere logins", "My logins", "login device history sessions", { fn: "profile", focus: "#pLogins" }],
  ["@app", "Dark / light mode", "Dark / light mode", "theme dark light night mode colour color", { fn: "theme" }],
];

// page keywords so a page itself is found by its job, not just its title
export const PAGE_WORDS = {
  dashboard: "home overview kpi", today: "calling call queue aaj", leads: "lead customer company contact", pipeline: "kanban stage deal",
  rfqs: "enquiry requirement rfq", inbox: "mail email reply gmail outlook", tasks: "followup task reminder", quotes: "quotation quote proposal",
  obf: "order booking form approval", orders: "invoice payment outstanding", purchase: "vendor po purchase order", renewals: "renewal amc subscription expiry",
  support: "ticket complaint service", products: "product price catalog", templates: "template email whatsapp", requests: "lock request handover",
  reports: "report chart performance", sales: "sales revenue customer", daily: "daily report summary visit", attendance: "attendance leave holiday salary",
  team: "users employees staff", automation: "auto indiamart tally autodesk", company: "settings company gst outlook backup", import: "import excel csv upload",
  duplicates: "duplicate merge", audit: "audit log undo",
};

const norm = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// one edit (insert / delete / swap / replace) apart — for small typos like "attendence", "outlok"
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a[i + 1] === b[j + 1] && a[i] === b[j + 1] && a[i + 1] === b[j]) { i += 2; j += 2; continue; } // swapped letters
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

// score one entry: every typed word must match a word of its label or keywords
function score(words, label, extra) {
  const lw = norm(label).split(" "), kw = norm(extra).split(" ");
  let total = 0;
  for (const w of words) {
    let best = 0;
    for (const [list, wt] of [[lw, 3], [kw, 1]]) {
      for (const x of list) {
        if (!x) continue;
        if (x === w) best = Math.max(best, 4 * wt);
        else if (x.startsWith(w)) best = Math.max(best, 3 * wt);
        else if (w.length >= 3 && x.includes(w)) best = Math.max(best, 2 * wt);
        else if (w.length >= 5 && (near(w, x) || (w.length >= 6 && near(w, x.slice(0, w.length))))) best = Math.max(best, 1.5 * wt);
      }
    }
    if (!best) return 0;
    total += best;
  }
  if (norm(label).startsWith(words.join(" "))) total += 6;
  return total;
}

// rank features + pages for a query. `ok(entry)` says if this person may open it.
export function findFeatures(q, { pages, ok, lang = "en" }) {
  const words = norm(q).split(" ").filter(Boolean);
  if (!words.length) return [];
  const label = (hi, en) => (lang === "en" ? en : hi);
  const out = [];
  for (const p of pages) {
    const s = score(words, p.title, `${PAGE_WORDS[p.route] || ""} ${p.route}`);
    if (s) out.push({ kind: "page", route: p.route, l: p.title, s: s + 2 });
  }
  for (const f of FEATURES) {
    const [route, hi, en, kw, opts] = f;
    if (!ok(route, opts)) continue;
    const s = score(words, `${hi} ${en}`, kw);
    if (s) out.push({ kind: "feature", route, l: label(hi, en), opts, s });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, 8);
}
