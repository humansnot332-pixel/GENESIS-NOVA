// =====================================================================
//  tally.js · Automation page → "Tally" section
//   A small "Genesis Tally Connector" (PowerShell, downloaded from here with its own key) runs every
//   15 minutes on the office PC that has TallyPrime. It asks Tally on that PC (localhost:9000, Tally's
//   XML interface) for customers, sales bills and pending bills and posts the raw answers to the
//   tally_push RPC (migration 113), which turns them into invoices, payments and lead outstanding.
//   Tally stays in the office; nothing in Tally is opened to the internet; the connector only reads.
// =====================================================================
import { sb, h, inr, num, ago, toast, busy, fail, isAdmin, isMgr, modal, closeModal, confirmBox, download } from "./core.js";
import { CONFIG } from "./config.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const LIVE_MIN = 40;                     // seen in the last 40 minutes = running (it runs every 15)
const FLOWS = [
  ["sales", "🧾", L("Sales bills → Invoices", "Sales bills → Invoices"), L("Tally ka har sales bill CRM ke Orders & payments mein — number, amount, customer. Double entry khatam.", "Every Tally sales bill lands in Orders & payments — number, amount, customer. No double entry.")],
  ["bills", "💰", L("Payment aaya → Paid", "Payment received → Paid"), L("Tally mein bill clear hote hi CRM mein paid + due date — payment reminder mail apne aap ruk jaate hain.", "When a bill is cleared in Tally it's paid in the CRM (with due date) — payment reminder mails stop by themselves.")],
  ["ledgers", "📊", L("Customer ledgers → Baaki (₹)", "Customer ledgers → Outstanding (₹)"), L("GSTIN / naam se CRM lead se match; har customer ka baaki lead pe ₹ badge.", "Matched to CRM leads by GSTIN / name; each customer's dues show on the lead as a ₹ badge.")],
];

export const tallyCardHtml = () => `<div class="card sec tly" id="tallyCard"><div class="card-h"><h3><span class="tly-logo" aria-hidden="true">T</span> ${L("Tally — accounts apne aap CRM mein", "Tally — accounts flow into the CRM")}</h3><span class="sp"></span>
  <span id="tlyState"></span></div>
  <div class="card-b"><div class="mu">${L("Tally ka haal dekh rahe hain…", "Checking Tally…")}</div></div></div>`;

const flowHtml = () => `<div class="tly-flow">
  <div class="tly-node"><span>🖥️</span><b>${L("Office ka Tally PC", "Office Tally PC")}</b><small>TallyPrime · port 9000</small></div>
  <div class="tly-arrow"><i></i><small>${L("har 15 min", "every 15 min")}</small></div>
  <div class="tly-node tly-mid"><span>🔌</span><b>Genesis Tally Connector</b><small>${L("ek chhoti file, usi PC pe", "a small file on that PC")}</small></div>
  <div class="tly-arrow"><i></i><small>HTTPS 🔒</small></div>
  <div class="tly-node"><span>☁️</span><b>Genesis Nova CRM</b><small>${L("Invoices · Payments · Leads", "Invoices · Payments · Leads")}</small></div></div>`;

const KIND = { companies: L("Companies", "Companies"), ledgers: L("Customers", "Customers"), sales: L("Bills", "Bills"), bills: L("Payments", "Payments") };
const logLine = (g) => {
  const c = g.counts || {};
  const what = g.error ? `<span style="color:var(--bad,#dc2626)">⚠️ ${h(g.error)}</span>`
    : g.kind === "ledgers" ? L(`${num(c.ledgers)} customers · ${num(c.matched)} lead se match`, `${num(c.ledgers)} customers · ${num(c.matched)} matched to leads`)
    : g.kind === "sales" ? (c.skipped ? L("band hai", "turned off") : L(`${num(c.vouchers)} bills · ${num(c.new)} naye · ${num(c.updated)} badle`, `${num(c.vouchers)} bills · ${num(c.new)} new · ${num(c.updated)} changed`))
    : g.kind === "bills" ? (c.skipped ? L("band / koi pending bill nahi", "off / no pending bills") : L(`${num(c.bills)} pending bills dekhe · ${num(c.changed)} payment badle`, `${num(c.bills)} pending bills read · ${num(c.changed)} payments changed`))
    : g.kind === "companies" ? h((c.companies || []).join(", ")) : h(JSON.stringify(c));
  return `<div class="tly-log"><span class="mu">${h(ago(g.at))}</span><b>${h(KIND[g.kind] || g.kind)}</b>${g.company ? `<span class="mu">${h(g.company)}</span>` : ""}<span>${what}</span></div>`;
};

export async function wireTally(el, { openLead } = {}) {
  const card = $("#tallyCard", el); if (!card) return;
  const body = $(".card-b", card), state = $("#tlyState", card);
  if (!isMgr()) { body.innerHTML = `<p class="mu">${L("Tally ka hisaab sirf Manager / Admin dekh sakte hain.", "Only Managers / Admins can see the Tally numbers.")}</p>`; return; }
  const [{ data: st, error }, cfgQ] = await Promise.all([sb.rpc("tally_status"), sb.from("settings").select("value").eq("key", "tally").maybeSingle()]);
  let cfgRow = cfgQ.data;
  if (!card.isConnected) return;
  if (error || !st) { body.innerHTML = `<p class="mu">${L("Tally ka data abhi load nahi hua", "Couldn't load the Tally data")}</p>`; return; }
  const flows = { sales: true, bills: true, ledgers: true, ...(cfgRow?.value?.flows || {}) };
  const mins = st.last_seen ? (Date.now() - new Date(st.last_seen)) / 60e3 : null;
  const live = mins != null && mins < LIVE_MIN;
  state.innerHTML = !st.set_up ? `<span class="badge">⚙️ ${L("Setup baaki", "Not set up")}</span>`
    : mins == null ? `<span class="badge warn">⏳ ${L("Connector ka pehla sync baaki", "Waiting for the first sync")}</span>`
    : live ? `<span class="badge good tly-live">● ${L("Live", "Live")} · ${h(ago(st.last_seen))}</span>`
    : `<span class="badge warn" title="${h(L("Tally PC band hai ya Tally khula nahi", "The Tally PC is off or Tally isn't open"))}">⏸ ${L("Ruka hua", "Paused")} · ${h(ago(st.last_seen))}</span>`;
  const un = st.unmatched || [], log = st.log || [];
  const lastErr = log.find((g) => g.error);

  body.innerHTML = `
    ${st.set_up && mins != null ? `<div class="adsk-kpis">
      <div><b>${num(st.invoices)}</b><span>${L("Tally bills CRM mein", "Tally bills in the CRM")}</span></div>
      <div class="${+st.due > 0 ? "hot" : ""}"><b>${inr(st.due)}</b><span>${L("baaki (Tally bills)", "due (Tally bills)")}</span></div>
      <div><b>${num(st.matched)}<small class="mu" style="font-size:14px"> / ${num(st.ledgers)}</small></b><span>${L("customers lead se jude", "customers tied to leads")}</span></div>
      <div><b>${(st.companies || []).length || "—"}</b><span>${h((st.companies || []).join(", ") || L("company", "company"))}</span></div>
    </div>` : flowHtml()}
    ${st.set_up && mins != null && !live ? `<div class="tly-warn">⏸ ${L(`Aakhri sync ${ago(st.last_seen)} — Tally PC on karo aur Tally mein company khol do, baaki data apne aap aa jayega.`, `Last sync ${ago(st.last_seen)} — switch on the Tally PC and open the company in Tally; the rest catches up by itself.`)}</div>` : ""}
    ${lastErr && log.indexOf(lastErr) < 4 ? `<div class="tly-warn">⚠️ ${h(lastErr.error)}</div>` : ""}

    <div class="adsk-h" style="margin-top:14px">${L("Kya kya apne aap hota hai", "What happens by itself")}</div>
    <div class="adsk-steps">${FLOWS.map(([k, i, t, d]) => `<div class="adsk-step"><span class="adsk-i">${i}</span><div><span class="tly-dir">Tally → CRM</span><b>${h(t)}</b><small>${h(d)}</small></div>
      <label class="switch-row adsk-sw" title="${h(isAdmin() ? L("On / off", "On / off") : L("Sirf Admin badal sakta hai", "Only an Admin can change this"))}"><input type="checkbox" data-tflow="${k}" ${flows[k] ? "checked" : ""} ${isAdmin() ? "" : "disabled"}><span class="sw" aria-hidden="true"></span></label></div>`).join("")}</div>

    ${un.length ? `<div class="adsk-h" style="margin-top:16px">${L(`Tally customers jo CRM lead se nahi jude (${num(st.ledgers - st.matched)})`, `Tally customers not tied to a CRM lead (${num(st.ledgers - st.matched)})`)}</div>
      <p class="mu" style="font-size:12.5px;margin:0 0 6px">${L("Inke bills CRM mein hain par kisi lead pe nahi dikhte. Jod do — agli sync se apne aap judte rahenge.", "Their bills are in the CRM but on no lead. Tie them once — later syncs keep them tied.")}</p>
      <div class="tly-un">${un.map((u, n) => `<div class="tly-unr"><span class="adsk-co"><b>${h(u.name)}</b><small>${h(u.gstin || L("GSTIN nahi", "no GSTIN"))}${(st.companies || []).length > 1 ? " · " + h(u.company) : ""}</small></span>
        <span class="num">${+u.outstanding > 0 ? `<b>${inr(u.outstanding)}</b> <span class="mu">${L("baaki", "due")}</span>` : `<span class="mu">${L("kuch baaki nahi", "nothing due")}</span>`}</span>
        ${isAdmin() ? `<button class="btn sm" data-tlink="${n}">🔗 ${L("Lead se jodo", "Tie to lead")}</button>` : ""}</div>`).join("")}</div>` : ""}

    ${log.length ? `<details class="tly-logs"><summary>${L(`Sync ka record (${log.length})`, `Sync record (${log.length})`)}</summary>${log.map(logLine).join("")}</details>` : ""}

    <div class="adsk-conn">
      <div><div class="adsk-h">${st.set_up ? L("Connector", "Connector") : L("Setup (ek baar, 10 minute)", "Setup (once, 10 minutes)")}</div>
        <ul class="adsk-ck">
          <li><span>1</span><div>${L("Tally PC pe: <b>F1 (Help) → Settings → Connectivity</b> → TallyPrime acts as: <b>Both</b>, Port: <b>9000</b>", "On the Tally PC: <b>F1 (Help) → Settings → Connectivity</b> → TallyPrime acts as: <b>Both</b>, Port: <b>9000</b>")}</div></li>
          <li><span>2</span><div>${L("Yahan se 2 files download karo, Tally PC pe ek folder mein rakho (jaise <b>C:\\GenesisTally</b>)", "Download the 2 files here and put them in one folder on the Tally PC (e.g. <b>C:\\GenesisTally</b>)")}</div></li>
          <li><span>3</span><div>${L("Tally kholo + company load karo, phir <b>Install-GenesisTally.bat</b> pe double-click", "Open Tally + load the company, then double-click <b>Install-GenesisTally.bat</b>")}</div></li>
          <li><span>4</span><div>${L("Test sync chalega (pehli baar pichhle ~13 mahine ke bills), phir har 15 min apne aap", "A test sync runs (the first time brings ~13 months of bills), then every 15 min by itself")}</div></li>
        </ul></div>
      <div class="adsk-form"><div class="adsk-h" style="margin-top:0">🔐 ${L("Safety", "Safety")}</div>
        <p class="mu" style="font-size:12.5px;margin:0">${L("Connector sirf Tally se <b>padhta</b> hai — Tally mein kuch nahi likhta. Tally internet pe nahi khulta; connector sirf CRM ko data bhejta hai, apni alag key se. Tally PC band ho toh sync ruk jata hai, on hote hi baaki aa jata hai.",
          "The connector only <b>reads</b> from Tally — it never writes into it. Tally is never opened to the internet; the connector only sends data to the CRM, with its own key. If the Tally PC is off, sync waits and catches up when it's back.")}</p>
        ${st.set_up ? `<p class="mu" style="font-size:12px;margin:8px 0 0">🔑 ${L("Key", "Key")} …${h(st.key_hint || "")} · ${L("bani", "made")} ${h(ago(st.key_at))}${st.agent ? ` · ${h(st.agent)}` : ""}</p>` : ""}
        ${isAdmin() ? `<div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn sm ${st.set_up ? "" : "primary"}" id="tlyGet">⬇️ ${st.set_up ? L("Naya connector (purana band)", "New connector (old one stops)") : L("Connector download karo", "Download the connector")}</button></div>`
          : `<p class="mu" style="font-size:12px;margin:8px 0 0">${L("Connector sirf Admin bana sakta hai.", "Only an Admin can make the connector.")}</p>`}
      </div>
    </div>`;

  const again = () => wireTally(el, { openLead });
  // flow switches (Admin) — saved in settings 'tally', read by tally_push
  $$("[data-tflow]", body).forEach((x) => x.onchange = async () => {
    const value = { ...(cfgRow?.value || {}), flows: { ...flows, [x.dataset.tflow]: x.checked } };
    const { error } = await sb.from("settings").upsert({ key: "tally", value, updated_at: new Date().toISOString() });
    if (error) { x.checked = !x.checked; return fail(error); }
    cfgRow = { value }; Object.assign(flows, value.flows);
    toast(x.checked ? L("✔ On — agli sync se", "✔ On — from the next sync") : L("Band — agli sync se ye data nahi aayega", "Off — the next sync skips this"));
  });
  $$("[data-tlink]", body).forEach((b) => b.onclick = () => linkForm(un[+b.dataset.tlink], again));
  const g = $("#tlyGet", body);
  if (g) g.onclick = async () => {
    if (st.set_up && !(await confirmBox(L("Naya connector banate hi purani file kaam karna band kar degi. Tally PC pe nayi files daal ke Install-GenesisTally.bat dobara chalana padega.", "A new connector stops the old file at once. You'll have to put the new files on the Tally PC and run Install-GenesisTally.bat again."), L("Haan, naya banao", "Yes, make a new one"), { danger: true, title: L("Naya connector?", "New connector?"), icon: "🔑" }))) return;
    busy(g, () => makeConnector(again));
  };
}

// the connector files with this CRM + a fresh key inside — the key is never shown or stored anywhere else
async function makeConnector(done) {
  const [ps, bat] = await Promise.all(["tally-connector.ps1", "tally-install.bat"].map(async (f) => {
    const r = await fetch(f, { cache: "no-store" }); if (!r.ok) throw new Error(L("Connector file nahi mili", "Couldn't get the connector file") + " (" + f + ")");
    return r.text();
  }));
  const { data: key, error } = await sb.rpc("tally_new_key"); if (error) return fail(error);
  const crlf = (s) => s.replace(/\r?\n/g, "\r\n");
  const script = "\ufeff" + crlf(ps.replace("__CRM_URL__", CONFIG.SUPABASE_URL).replace("__CRM_ANON__", CONFIG.SUPABASE_ANON_KEY).replace("__CONNECTOR_KEY__", key));
  const installer = crlf(bat);
  const m = modal({
    title: L("Connector tayyar", "Connector ready"),
    body: `<p style="margin-top:0">${L("Dono files download karo aur Tally PC pe <b>ek hi folder</b> mein rakho (jaise <b>C:\\GenesisTally</b>):", "Download both files and put them in <b>one folder</b> on the Tally PC (e.g. <b>C:\\GenesisTally</b>):")}</p>
      <div class="tly-dl"><button class="btn primary" data-dl="ps">⬇️ 1 · GenesisTallyConnector.ps1</button><button class="btn primary" data-dl="bat">⬇️ 2 · Install-GenesisTally.bat</button></div>
      <ol class="tly-ol">
        <li>${L("Tally kholo aur company load karo (F1 → Settings → Connectivity → <b>Both</b>, Port <b>9000</b>)", "Open Tally and load the company (F1 → Settings → Connectivity → <b>Both</b>, Port <b>9000</b>)")}</li>
        <li>${L("<b>Install-GenesisTally.bat</b> pe double-click. Windows “protected your PC” bole toh <b>More info → Run anyway</b>.", "Double-click <b>Install-GenesisTally.bat</b>. If Windows says “protected your PC”, click <b>More info → Run anyway</b>.")}</li>
        <li>${L("Test sync ke baad yahan “Live” dikhega. Kuch galat ho toh usi folder ki <b>connector.log</b> file kholo — wahan wajah likhi hogi.", "After the test sync this card shows “Live”. If something goes wrong, open <b>connector.log</b> in that folder — it says why.")}</li>
      </ol>
      <p class="mu" style="font-size:12.5px;margin-bottom:0">🔐 ${L(".ps1 file mein is connector ki key hai — kisi ko mat bhejna, WhatsApp / mail pe bhi nahi. File kho jaye toh yahan se naya connector bana lo (purana band ho jayega).", "The .ps1 file holds this connector's key — don't send it to anyone, not even on WhatsApp / mail. If it's lost, make a new connector here (the old one stops).")}</p>`,
    foot: `<button class="btn" data-close>${L("Ho gaya", "Done")}</button>`,
  });
  $$("[data-dl]", m).forEach((b) => b.onclick = () => {
    if (b.dataset.dl === "ps") download("GenesisTallyConnector.ps1", script, "application/octet-stream");
    else download("Install-GenesisTally.bat", installer, "application/octet-stream");
    b.classList.remove("primary"); b.textContent = "✔ " + b.textContent.replace(/^⬇️ /, "");
  });
  done();
}

// tie a Tally party to a CRM lead by hand
function linkForm(u, done) {
  const m = modal({
    title: L("Lead se jodo", "Tie to a lead"),
    body: `<p style="margin-top:0"><b>${h(u.name)}</b>${u.gstin ? ` <span class="mono mu">${h(u.gstin)}</span>` : ""}${+u.outstanding > 0 ? ` · ${inr(u.outstanding)} ${L("baaki", "due")}` : ""}</p>
      <label class="f" for="tlyLead">${L("CRM mein ye customer kaun hai?", "Which CRM lead is this customer?")}</label>
      <input class="input" id="tlyLead" list="tlyLeadL" autocomplete="off" placeholder="${h(L("Company ka naam likho…", "Type company name…"))}" value="${h(u.name.replace(/\s*(pvt\.?|private|ltd\.?|limited|llp)\b.*$/i, "").slice(0, 40))}"><datalist id="tlyLeadL"></datalist>
      <p class="mu" style="font-size:12px;margin-bottom:0">${L("Is customer ke saare Tally bills aur baaki is lead pe aa jayenge.", "All this customer's Tally bills and dues move onto this lead.")}</p>`,
    foot: `<button class="btn" data-close>${L("Cancel", "Cancel")}</button><button class="btn primary" id="tlyLinkGo">${L("Jodo", "Tie")}</button>`,
  });
  const inp = $("#tlyLead", m), dl = $("#tlyLeadL", m); let t;
  const look = () => {
    clearTimeout(t); const v = inp.value.trim(); if (v.length < 2 || /#\d+$/.test(v)) return;
    t = setTimeout(async () => {
      const { data } = await sb.from("leads").select("id, company, city").ilike("company", `%${v.replace(/[%_,()]/g, " ")}%`).limit(15);
      dl.innerHTML = (data || []).map((l) => `<option value="${h(l.company + " #" + l.id)}">${h(l.city || "")}</option>`).join("");
    }, 220);
  };
  inp.addEventListener("input", look); look();
  $("#tlyLinkGo", m).onclick = (e) => busy(e.currentTarget, async () => {
    const id = inp.value.match(/#(\d+)\s*$/)?.[1];
    if (!id) return toast(L("List mein se company chuno", "Pick a company from the list"), true);
    const { error } = await sb.rpc("tally_link", { p_company: u.company, p_name: u.name, p_lead: +id });
    if (error) return fail(error);
    closeModal(); toast(L("✔ Jud gaya", "✔ Tied")); done();
  });
}
