// =====================================================================
//  pcrates.js · PC Builder step 2: ask vendors for rates (migration 190)
//   • pick vendors from the CRM's own vendor list → one request, a private link per vendor
//   • send it on WhatsApp / email from the vendor's own number in the CRM (one tap each)
//   • the vendor types rates on the link → they arrive in the table by themselves
//   • or the vendor answered on WhatsApp / mail / a call → paste it or type it (📥): line → part → rate,
//     lines it can't place get a "which part?" picker
//   • rates from the last 90 days are remembered ("last time ₹x from Y")
// =====================================================================
import { sb, S, h, inr, toast, fail, modal, closeModal, busy, L, ago } from "./core.js";
import { P, CATS } from "./pcparts.js";

const T = (s) => { const [hi, en] = String(s).split("|"); return L(hi, en ?? hi); };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const keyOf = (id) => "pc:" + id;
export const linkOf = (token) => location.origin + location.pathname.replace(/[^/]*$/, "") + "vrate.html#" + token;
const MAXV = 6;

// ---------------------------------------------------------------- data
export async function loadAsk(id) {
  const [{ data: ask, error }, { data: reps, error: e2 }] = await Promise.all([
    sb.from("rate_asks").select("*").eq("id", id).maybeSingle(),
    sb.from("rate_replies").select("*").eq("ask_id", id).order("id")]);
  if (error) throw error; if (e2) throw e2;
  return ask ? { ask, reps: reps || [] } : null;
}
export async function myAsks() {
  const { data } = await sb.from("rate_asks").select("id, title, created_at, qty").eq("created_by", S.me.id).order("created_at", { ascending: false }).limit(10);
  return data || [];
}
// the lowest rate per part from other requests in the last 90 days
export async function rateMemory(exceptAsk) {
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const { data } = await sb.from("rate_replies").select("ask_id, vendor_name, rates, replied_at").gte("replied_at", since).order("replied_at", { ascending: false }).limit(400);
  const mem = {};
  (data || []).filter((r) => r.ask_id !== exceptAsk).forEach((r) => Object.entries(r.rates || {}).forEach(([k, v]) => {
    if (v > 0 && (!mem[k] || v < mem[k].v)) mem[k] = { v, vn: r.vendor_name, at: r.replied_at };
  }));
  return mem;
}
// the vendor's mobile for computer parts: a hardware contact of theirs first, else the vendor's own number
const mobileIn = (s) => { const m = String(s || "").replace(/[\s()-]/g, "").match(/(?:\+?91|0)?([6-9]\d{9})/); return m ? m[1] : ""; };
const HW = /hardware|desktop|computer|component|parts|peripheral|pc|ram|processor|ssd|cpu|assembl|system/i;
async function vendorList() {
  const [{ data: vs, error }, { data: sup }, { data: pos }] = await Promise.all([
    sb.from("vendors").select("id, name, city, phone, email, active").order("name").limit(3000),
    sb.from("vendor_supply").select("vendor_id, category, products, contact, phone").limit(10000),
    sb.from("purchase_orders").select("vendor_id").limit(5000)]);
  if (error) throw error;
  const poN = {}; (pos || []).forEach((p) => { poN[p.vendor_id] = (poN[p.vendor_id] || 0) + 1; });
  const supOf = {}; (sup || []).forEach((x) => (supOf[x.vendor_id] ||= []).push(x));
  return (vs || []).filter((v) => v.active !== false).map((v) => {
    const s = supOf[v.id] || [], hw = s.filter((x) => HW.test(x.category + " " + (x.products || "")));
    return { ...v, po: poN[v.id] || 0, hw: hw.length > 0, cats: [...new Set(s.map((x) => x.category))].slice(0, 4).join(", "),
      mob: mobileIn(hw.find((x) => mobileIn(x.phone))?.phone) || mobileIn(v.phone) || mobileIn(s.find((x) => mobileIn(x.phone))?.phone) };
  }).sort((a, b) => (b.hw - a.hw) || (b.po - a.po) || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------- 📲 ask vendors
// items: [{k, desc, qty}] · done(askId) after the request is made
export async function askVendors({ title, items, qty, build }, done) {
  let all = [];
  const m = modal({
    title: L("📲 Vendors se rate maango", "📲 Ask vendors for rates"), wide: true,
    body: `<p class="mu" style="margin-top:0">${L(`${items.length} parts × ${qty} · ${MAXV} tak vendors chuno. Har vendor ko apna private link milega — wahan rate bharega, seedha yahan aayega. Kisi vendor ko doosre ka rate nahi dikhta.`,
        `${items.length} parts × ${qty} · pick up to ${MAXV} vendors. Each vendor gets a private link — they type their rates there and they land here. No vendor sees another's rates.`)}</p>
      <div class="pcr-top"><input class="input" id="prQ" placeholder="${h(L("🔎 Vendor ka naam ya shehar…", "🔎 Vendor name or city…"))}" autocomplete="off"><label class="check"><input type="checkbox" id="prHw" checked> ${L("Sirf hardware / PC parts wale", "Hardware / PC parts vendors only")}</label></div>
      <div class="mu pcr-cnt" id="prCnt"></div><div class="pcr-list" id="prList"><div class="empty">Loading…</div></div>`,
    foot: `<button class="btn" data-close>${L("Band karo", "Close")}</button><button class="btn primary" id="prGo" disabled></button>`,
  });
  const chosen = new Map();
  const draw = () => {
    const words = $("#prQ", m).value.toLowerCase().split(/\s+/).filter(Boolean), hwOnly = $("#prHw", m).checked && all.some((v) => v.hw);
    const rows = all.filter((v) => (!hwOnly || v.hw || chosen.has(v.id)) && words.every((w) => (v.name + " " + (v.city || "") + " " + v.cats).toLowerCase().includes(w)));
    $("#prCnt", m).textContent = L(`${rows.length} vendors · ${chosen.size}/${MAXV} chune`, `${rows.length} vendors · ${chosen.size}/${MAXV} picked`);
    $("#prList", m).innerHTML = rows.slice(0, 150).map((v) => { const on = chosen.has(v.id);
      return `<label class="pcr-v ${on ? "on" : ""}"><input type="checkbox" data-vid="${v.id}" ${on ? "checked" : ""} ${!on && chosen.size >= MAXV ? "disabled" : ""}>
        <span class="pcr-vn"><b>${h(v.name)}</b><small>${h([v.city, v.cats].filter(Boolean).join(" · "))}</small></span>
        <span class="pcr-vm">${v.mob ? "📱" : v.email ? "✉️" : `<span class="mu" title="${h(L("Number / email nahi — link copy karke bhejna padega", "No number / email — copy the link and send it yourself"))}">—</span>`}${v.po ? `<span class="badge">${v.po} PO</span>` : ""}</span></label>`; }).join("")
      || `<div class="empty">${L("Koi vendor nahi mila", "No vendor found")}</div>`;
    $$("[data-vid]", m).forEach((b) => b.addEventListener("change", () => { const v = all.find((x) => x.id === +b.dataset.vid); if (b.checked) chosen.set(v.id, v); else chosen.delete(v.id); draw(); }));
    const go = $("#prGo", m); go.disabled = !chosen.size; go.textContent = L(`✓ ${chosen.size} vendors ko bhejo`, `✓ Send to ${chosen.size} vendor${chosen.size === 1 ? "" : "s"}`);
  };
  $("#prQ", m).addEventListener("input", draw); $("#prHw", m).addEventListener("change", draw);
  try { all = await vendorList(); } catch (e) { fail(e); }
  if (!m.isConnected) return;
  draw();
  $("#prGo", m).addEventListener("click", (e) => busy(e.target, async () => {
    const { data: ask, error } = await sb.from("rate_asks").insert({ title, items, qty, build, source: "pcb" }).select("*").single();
    if (error) throw error;
    const vs = [...chosen.values()];
    const { data: reps, error: e2 } = await sb.from("rate_replies").insert(vs.map((v) => ({ ask_id: ask.id, vendor_id: v.id, vendor_name: v.name }))).select("*");
    if (e2) throw e2;
    done?.(ask.id);
    sendPanel(ask, reps || [], vs);
  }));
}
// one tap per vendor: WhatsApp (their number in the CRM) / email / copy the link
export async function sendPanel(ask, reps, vs) {
  if (!vs) { try { vs = await vendorList(); } catch { vs = []; } }
  const byId = new Map(vs.map((v) => [v.id, v]));
  const msg = (r) => `Namaste 🙏\n${S.settings?.company?.name || "Genesis Infoserve"} se. Inka best rate bhejo (qty ${ask.qty}, GST alag):\n\n`
    + ask.items.map((i) => `• ${i.desc}`).join("\n") + `\n\nRate yahan bharo (1 minute, login nahi chahiye):\n${linkOf(r.token)}\n\nDhanyavaad`;
  const m = modal({
    title: L("📤 Vendors ko bhejo", "📤 Send to the vendors"), wide: true,
    body: `<p class="mu" style="margin-top:0">${L("Har vendor ke aage ek button — WhatsApp unke CRM wale number pe khulega, message + unka link bhara hua. Rate aate hi table mein dikhenge (🔔 bhi aayega).",
        "One button per vendor — WhatsApp opens on their number from the CRM with the message + their link filled in. Rates show in the table as they come (🔔 too).")}</p>
      <div class="pcr-send">${reps.map((r) => { const v = byId.get(r.vendor_id) || {}, wa = v.mob ? `https://wa.me/91${v.mob}?text=${encodeURIComponent(msg(r))}` : "";
        return `<div class="pcr-s" data-rid="${r.id}"><span class="pcr-vn"><b>${h(r.vendor_name)}</b><small>${r.replied_at ? "✅ " + L("rate aa gaye", "rates in") + " · " + h(ago(r.replied_at)) : r.sent_at ? "📤 " + L("bheja", "sent") + " · " + h(ago(r.sent_at)) : L("abhi bheja nahi", "not sent yet")}</small></span>
          <span class="pcr-sb">${wa ? `<a class="btn sm primary" href="${h(wa)}" target="_blank" rel="noopener noreferrer" data-sent="${r.id}">WhatsApp</a>` : ""}${v.email ? `<a class="btn sm" href="mailto:${h(v.email)}?subject=${encodeURIComponent("Rate request — " + ask.title)}&body=${encodeURIComponent(msg(r))}" data-sent="${r.id}">Email</a>` : ""}<button type="button" class="btn sm" data-copy="${r.id}">${L("Link copy", "Copy link")}</button></span></div>`; }).join("")}</div>`,
    foot: `<button class="btn primary" data-close>${L("Ho gaya", "Done")}</button>`,
  });
  const mark = async (id) => { const r = reps.find((x) => x.id === id); if (!r || r.sent_at) return; r.sent_at = new Date().toISOString(); await sb.from("rate_replies").update({ sent_at: r.sent_at }).eq("id", id); };
  $$("[data-sent]", m).forEach((a) => a.addEventListener("click", () => { mark(+a.dataset.sent); a.textContent = "✓ " + a.textContent; }));
  $$("[data-copy]", m).forEach((b) => b.addEventListener("click", async () => {
    const r = reps.find((x) => x.id === +b.dataset.copy);
    try { await navigator.clipboard.writeText(msg(r)); toast(L("Message + link copy ho gaya — vendor ko bhejo", "Message + link copied — send it to the vendor")); mark(r.id); }
    catch { toast(linkOf(r.token)); }
  }));
}

// ---------------------------------------------------------------- 📥 a vendor's rates, in whatever form they came
// Vendors answer on WhatsApp, by mail (often a table) or on a call — every one in their own format. So:
//   • paste anything → each line is read (part + price); what's read fills the rate boxes
//   • a line it can't place is listed with a "which part?" picker — one click puts it in the right box
//   • on a call: no paste, just type in the boxes (Enter = next part)
// (a word like "cabinet" / "smps" / "nvme" decides the kind of part — in this order, so "tower cooler" is a cooler and "B760M D5" a board)
const CHIPSETS = [...new Set(P.mb.flatMap((m) => [m.id.split("-")[0], m.id.split("-")[0].replace(/[mi]$/, "")]))];
const CATKW = { cab: ["cabinet", "case", "chassis"], cool: ["cooler", "fan", "aio", "liquid"], psu: ["smps", "psu", "power"], ups: ["ups", "kva", "va"], mon: ["monitor", "inch", "display", "led"], hdd: ["hdd", "harddisk", "hard"], ssd: ["ssd", "nvme", "m2"],
  ram: ["ram", "ddr4", "ddr5", "d4", "d5", "memory"], gpu: ["rtx", "gtx", "gt", "graphics", "gpu", "vga", "rx", "radeon", "quadro"], os: ["win", "windows", "ubuntu"], sw: ["office", "m365", "antivirus"], mb: ["board", "motherboard", "mobo", ...CHIPSETS],
  cpu: ["intel", "amd", "ryzen", "core", "ultra", "i3", "i5", "i7", "i9", "r5", "r7", "r9", "processor", "proc", "cpu"], kbm: ["keyboard", "mouse", "combo"], acc: ["webcam", "speaker", "speakers", "headset", "camera"] };
const ORDER = ["cab", "cool", "psu", "ups", "mon", "gpu", "os", "sw", "kbm", "acc", "mb", "hdd", "ssd", "ram", "cpu"];
const SKIP = /\b(total|grand|sub ?total|gst amount|igst|cgst|sgst|discount|freight|courier|round ?off)\b/i;
const NA = /\b(n\/?a|not available|out of stock|no stock|nahi hai|available nahi|na)\b/i;
const MODELW = /(?:^|[\s(/-])(i[3579]|r[3579]|ryzen\s?[3579]?|core|ultra\s?[579]?|rtx|gtx|gt|rx|quadro|ddr[45]|d[45]|[abhxz]\d{0,3}|socket|lga|am[45]|gen|pcie)[\s-]*$/i;
const UNIT_AFTER = /^\s*(?:(?:gb|tb|mb|w|watt|mm|mhz|hz|va|kva|inch|in|gen|th|cores?|c|t|rpm|mbps|x)(?![a-z])|"|m\.2)/i;

// every price written on a line, best guess first ({ v, sure }) — "Rs. 11,800/-", "₹11800", "11.8k", "1,18,000", "@ 11800"
function pricesOf(raw) {
  const out = [], re = /(rs\.?|inr|₹|@|=|:|-|–)?\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k\b)?\s*(\/-|\/=|rs|₹|only)?/gi;
  let m;
  while ((m = re.exec(raw))) {
    const [all, pre, n, k, post] = m, at = m.index + all.indexOf(n), before = raw.slice(0, at), after = raw.slice(at + n.length);
    if (/[a-z]$/i.test(before) && !/(rs|inr)$/i.test(before.trim())) continue;          // 12400f, h610m, ddr5…
    if (!k && /^[a-z]/i.test(after) && !/^(\/-|rs|only)/i.test(after.trim())) continue;
    if (!k && UNIT_AFTER.test(after)) continue;                                           // 16 GB, 650 W, 24 inch
    let v = +n.replace(/,/g, ""); if (k) v = Math.round(v * 1000);
    if (!(v >= 300 && v < 1000000)) continue;
    const money = /rs|inr|₹/i.test(pre || "") || !!post || !!k || /,/.test(n);
    if (!money && MODELW.test(before)) continue;                                          // i5 12400, rtx 4060, ddr5 5600
    out.push({ v, sure: money || /[@=:]/.test(pre || ""), at: m.index, len: all.length });
  }
  return out;
}
// one line's price: a marked one, else the unit price of "qty × unit = total", else the last number
function priceOf(raw) {
  const ps = pricesOf(raw); if (!ps.length) return null;
  if (ps.length >= 2) {
    const vs = ps.map((p) => p.v), lo = Math.min(...vs), hi = Math.max(...vs);
    if (hi !== lo && hi % lo === 0 && hi / lo <= 100) return lo;                           // 2 × 11800 = 23600 → 11800
  }
  const sure = ps.filter((p) => p.sure); return (sure.length ? sure[sure.length - 1] : ps[ps.length - 1]).v;
}
const split = (s) => s.toLowerCase().replace(/(\d)(gb|tb|w|mm|va|kva|hz)\b/g, "$1 $2").replace(/(\d)x(\d)/g, "$1 x $2").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
// the best-matching part for a line of text (null when nothing fits well enough)
function matchPart(text, prefer = {}) {
  const lt = split(text); if (!lt.length) return null;
  const kind = ORDER.find((c) => lt.some((w) => CATKW[c].includes(w))) || null;
  let best = null;
  for (const [c] of CATS) { if (kind && c !== kind) continue;
    for (const p of P[c]) { if (!p.p) continue;
      const kit = p.n.match(/\((\d+)×(\d+)\)/), pt = split(p.n.replace(/\(.*?\)/g, " ") + " " + p.id.replace(/-/g, " ") + " " + (kit && +kit[1] > 1 ? `kit ${kit[1]} x ${kit[2]}` : ""));
      let hit = 0, num = 0, miss = 0;
      for (const w of lt) { if (/^\d+$/.test(w)) { if (pt.includes(w)) { hit++; num++; } else if (+w >= 4 && w !== "5600" && w !== "3200") miss++; }
        else if (pt.some((x) => x === w || (w.length > 3 && x.startsWith(w)) || (x.length > 3 && w.startsWith(x)))) hit++; }
      const sc = hit + num * 0.75 - miss * 0.6 + (prefer[c] === p.id ? 0.5 : 0);        // the part already in the build wins a tie
      // a model number on its own ("14700 - 33k", "4060 27.5k") is enough
      const model = lt.some((w) => /^\d{4,5}$/.test(w) && pt.includes(w) && w !== "5600" && w !== "3200" && w !== "6000");
      if ((hit >= (kind ? 1 : 2) || model) && (!best || sc > best.sc)) best = { c, id: p.id, sc }; } }
  // only a kind word ("SMPS - 3600") → the build's own part of that kind
  if (!best && kind && prefer[kind]) best = { c: kind, id: prefer[kind], sc: 0.5 };
  return best;
}
/** read a vendor's message → { found: {cat: {id, price, line}}, loose: [{line, price}], gst: "incl" | "excl" | null, note } */
export function readQuote(txt, prefer = {}) {
  const found = {}, loose = [], notes = [];
  const all = String(txt || "").replace(/\r/g, "");
  const gst = /(incl(?:uding|usive)?\.?|with)\s*(?:of\s*)?gst|gst\s*(?:incl|included|inclusive)/i.test(all) ? "incl"
    : /(\+|plus|extra|excl(?:uding|usive)?\.?|without)\s*gst|gst\s*(?:extra|excl|additional|alag)|\+\s*18\s*%/i.test(all) ? "excl" : null;
  let held = "";                                                     // a name line waiting for its price on the next line
  const put = (line, price) => {
    // the part's words = the line without its prices (qty / total / rate columns of a mail table too)
    let text = line; pricesOf(line).filter((p) => price && p.v % price === 0).reverse().forEach((p) => { text = text.slice(0, p.at) + " " + text.slice(p.at + p.len); });
    // a mail table's Sr. no. / Qty columns are not part of the name
    text = text.replace(/^\s*\d{1,3}[.)]?\s+(?=\S)/, "").split(/\s{2,}/).filter((col) => !/^\d{1,3}(\s*(nos?|pcs?|qty|units?))?$/i.test(col.trim())).join(" ");
    const b = matchPart(text, prefer);
    if (b && (!found[b.c] || b.sc > found[b.c].sc)) found[b.c] = { id: b.id, price, line, sc: b.sc };
    else if (!b) loose.push({ line, price });
  };
  for (let raw of all.split(/\n/)) {
    raw = raw.replace(/\t+|\s{2,}|\s*\|\s*/g, "  ").trim();
    if (!raw) { held = ""; continue; }
    if (SKIP.test(raw)) { held = ""; continue; }
    const price = priceOf(raw), letters = raw.replace(/(rs\.?|inr|only|\/-|k\b)/gi, "").replace(/[^a-z]/gi, "").length;
    if (price == null) {
      if (NA.test(raw) && letters > 3) { const b = matchPart(raw.replace(NA, " "), prefer); if (b) { found[b.c] = { id: b.id, price: null, line: raw, sc: b.sc }; held = ""; continue; } }
      if (/deliver|stock|warrant|days?\b|din\b|valid|payment|advance|dispatch/i.test(raw)) notes.push(raw);
      held = letters >= 3 ? raw : ""; continue;
    }
    // the line is only a price → it belongs to the name line above ("i7 14700 - 41,200" has its own model number)
    const rest = pricesOf(raw).filter((p) => p.v % price === 0).reduce((t, p) => t.replace(raw.substr(p.at, p.len), " "), raw);
    if (letters < 3 && held && !/\d{3,}/.test(rest)) { put(held + " " + raw, price); held = ""; continue; }    // "i5 12400" ↵ "Rs 11,800/-"
    held = "";
    put(raw, price);
  }
  return { found, loose, gst, note: notes.join(" · ").slice(0, 900) };
}

// ask: the open request (or null → made here) · build: {cat: partId} · onDone(askId, swaps {cat: partId})
export function pasteRates({ ask, reps, build, makeAsk }, onDone) {
  const names = [...new Set((reps || []).map((r) => r.vendor_name))];
  const rows = CATS.filter(([c]) => { const p = P[c].find((x) => x.id === build[c]); return p && p.p > 0; });
  const partOf = (c, id = build[c]) => P[c].find((x) => x.id === id);
  const m = modal({
    title: L("📥 Vendor ke rates daalo — WhatsApp / mail / call", "📥 Enter a vendor's rates — WhatsApp / mail / call"), wide: true,
    body: `<div class="pcr-in">
      <div class="pcr-in-l">
        <label class="f" for="ppV">${L("Kis vendor ka hai?", "Which vendor is it from?")}</label>
        <input class="input" id="ppV" list="ppVL" autocomplete="off" value="${h(names.find((n) => !(reps || []).find((r) => r.vendor_name === n)?.replied_at) || "")}" maxlength="200" placeholder="${h(L("Vendor ka naam", "Vendor name"))}"><datalist id="ppVL"></datalist>
        <label class="f" for="ppT" style="margin-top:10px">${L("Message / mail jaisa aaya waisa chipkao <span class=\"mu\">(call pe ho toh chhodo — seedha rate boxes mein likho)</span>", "Paste the message / mail as it came <span class=\"mu\">(on a call? skip this — type in the rate boxes)</span>")}</label>
        <textarea class="input" id="ppT" rows="10" placeholder="i7 14700 - 33,900&#10;B760M D5 wifi  Rs.13,450/-&#10;32gb ddr5 kit 7.8k&#10;SMPS 650W gold @ 6200&#10;(GST extra)"></textarea>
        <div id="ppLoose"></div>
      </div>
      <div class="pcr-in-r">
        <div class="pcr-gst"><label><input type="checkbox" id="ppGst"> ${L("Ye rates GST ke saath hain → 18% hata do", "These rates include GST → take 18% off")}</label><span class="mu" id="ppGstH"></span></div>
        <table class="tbl pcr-grid"><thead><tr><th>${L("Part", "Part")}</th><th class="num">${L("Rate ₹ (bina GST)", "Rate ₹ (before GST)")}</th></tr></thead><tbody>
        ${rows.map(([c, lbl]) => `<tr data-c="${c}"><td><b>${h(T(lbl))}</b><small class="pcr-pn">${h(partOf(c).n)}</small><small class="pcr-from" data-from></small></td>
          <td class="num"><input class="input pcr-rate" data-r="${c}" inputmode="decimal" autocomplete="off" placeholder="—" aria-label="${h(T(lbl))}"></td></tr>`).join("")}</tbody></table>
        <label class="f" for="ppN" style="margin-top:8px">${L("Vendor ki baat (delivery, stock, warranty…)", "Vendor's note (delivery, stock, warranty…)")}</label>
        <input class="input" id="ppN" maxlength="1000" autocomplete="off">
        <div class="mu pcr-tip">${L("Tip: “na” likho = ye part vendor ke paas nahi hai", "Tip: type “na” = the vendor doesn't have this part")}</div>
      </div></div>`,
    foot: `<button class="btn" data-close>${L("Band karo", "Close")}</button><span style="flex:1"></span><span class="mu" id="ppCnt"></span><button class="btn primary" id="ppUse" disabled>${L("Save karo", "Save")}</button>`,
  });
  sb.from("vendors").select("name").order("name").limit(3000).then(({ data }) => { const dl = $("#ppVL", m); if (dl) dl.innerHTML = [...new Set([...names, ...(data || []).map((v) => v.name)])].map((n) => `<option value="${h(n)}">`).join(""); }, () => {});
  const inp = (c) => $(`[data-r="${c}"]`, m), swaps = {};
  const valOf = (s) => { s = String(s || "").trim(); if (!s) return undefined; if (/^(na|n\/a|-|x|nahi|no)$/i.test(s)) return null;
    const k = /k$/i.test(s); const v = +s.replace(/[^\d.]/g, ""); return v > 0 ? Math.round(k ? v * 1000 : v) : undefined; };
  const count = () => { const n = rows.filter(([c]) => valOf(inp(c).value) !== undefined).length;
    $("#ppCnt", m).textContent = n ? L(`${n}/${rows.length} parts`, `${n}/${rows.length} parts`) : ""; $("#ppUse", m).disabled = !n; };
  const net = (i) => { const v = valOf(i.value); if (v && $("#ppGst", m).checked && !i.dataset.net) { i.value = String(Math.round(v / 1.18)); i.dataset.net = "1"; } };
  const fill = (c, price, line, altId) => {
    const i = inp(c); if (!i) return false;
    i.value = price === null ? "na" : String(price); i.classList.add("got"); delete i.dataset.net;
    const f = $(`tr[data-c="${c}"] [data-from]`, m);
    delete swaps[c];
    f.innerHTML = `“${h(line.slice(0, 90))}”` + (altId && altId !== build[c]
      ? `<span class="pcr-alt">↔️ ${L("Vendor ne dusra model bola", "The vendor quoted another model")}: <b>${h(partOf(c, altId).n)}</b>
          <label><input type="checkbox" data-swap="${c}" data-id="${h(altId)}"> ${L("build mein yahi model lo", "use this model in the build")}</label></span>` : "");
    return true;
  };
  // a vendor already in this request → their rates in the boxes (to add / correct them)
  const prefill = () => {
    const r = (reps || []).find((x) => x.vendor_name.toLowerCase() === $("#ppV", m).value.trim().toLowerCase()); if (!r) return;
    rows.forEach(([c]) => { const v = r.rates?.[keyOf(build[c])]; if (v !== undefined && !inp(c).value) inp(c).value = v === null ? "na" : String(v); });
    if (r.note && !$("#ppN", m).value) $("#ppN", m).value = r.note; count();
  };
  let lastGst = null;
  const read = () => {
    const txt = $("#ppT", m).value; if (!txt.trim()) return;
    const q = readQuote(txt, build);
    Object.entries(q.found).forEach(([c, x]) => { if (!fill(c, x.price, x.line, x.id)) q.loose.push({ line: x.line, price: x.price }); });
    if (q.note && !$("#ppN", m).value) $("#ppN", m).value = q.note;
    if (q.gst && q.gst !== lastGst) { lastGst = q.gst; const g = $("#ppGst", m); if ((q.gst === "incl") !== g.checked) { g.checked = q.gst === "incl"; } $("#ppGstH", m).textContent = q.gst === "incl" ? L("(message mein “GST ke saath” likha hai)", "(the message says “incl. GST”)") : L("(message mein “GST extra” likha hai)", "(the message says “GST extra”)"); }
    // lines it couldn't place → pick the part
    $("#ppLoose", m).innerHTML = q.loose.length ? `<div class="pcr-loose"><b>🤔 ${L(`${q.loose.length} line samajh nahi aayi — kis part ka rate hai?`, `${q.loose.length} line(s) not placed — which part is it?`)}</b>
      ${q.loose.map((x, i) => `<div class="pcr-lr"><span>“${h(x.line.slice(0, 80))}” → <b>${x.price === null ? "na" : inr(x.price)}</b></span>
        <select class="input" data-loose="${i}"><option value="">${L("part chuno…", "pick the part…")}</option>${rows.map(([c, lbl]) => `<option value="${c}">${h(T(lbl))} — ${h(partOf(c).n.slice(0, 40))}</option>`).join("")}<option value="-">${L("ye rate nahi hai (chhodo)", "not a rate (skip)")}</option></select></div>`).join("")}</div>` : "";
    $$("[data-loose]", m).forEach((s) => s.addEventListener("change", () => {
      const x = q.loose[+s.dataset.loose]; if (s.value && s.value !== "-") { fill(s.value, x.price, x.line); net(inp(s.value)); }
      if (s.value) s.closest(".pcr-lr").remove(); count();
    }));
    Object.keys(q.found).forEach((c) => inp(c) && net(inp(c)));
    count();
  };
  // GST box ticked / unticked → the numbers in the boxes change right away (what you see is what's saved)
  $("#ppGst", m).addEventListener("change", (e) => {
    rows.forEach(([c]) => { const i = inp(c), v = valOf(i.value); if (!v) return;
      if (e.target.checked && !i.dataset.net) { i.value = String(Math.round(v / 1.18)); i.dataset.net = "1"; }
      else if (!e.target.checked && i.dataset.net) { i.value = String(Math.round(v * 1.18)); delete i.dataset.net; } });
  });
  let rt = 0;
  $("#ppT", m).addEventListener("input", () => { clearTimeout(rt); rt = setTimeout(read, 400); });
  $("#ppV", m).addEventListener("change", prefill); prefill();
  m.addEventListener("change", (e) => { const s = e.target.closest("[data-swap]"); if (s) { if (s.checked) swaps[s.dataset.swap] = s.dataset.id; else delete swaps[s.dataset.swap]; } });
  m.addEventListener("input", (e) => { if (e.target.matches(".pcr-rate")) { e.target.classList.remove("got"); delete e.target.dataset.net; count(); } });
  // on a call: Enter = the next part
  m.addEventListener("keydown", (e) => { if (e.key !== "Enter" || !e.target.matches(".pcr-rate")) return; e.preventDefault();
    const all = $$(".pcr-rate", m), i = all.indexOf(e.target); (all[i + 1] || $("#ppUse", m)).focus(); });
  setTimeout(() => ($("#ppV", m).value ? $("#ppT", m) : $("#ppV", m)).focus(), 50);
  $("#ppUse", m).addEventListener("click", (e) => busy(e.target, async () => {
    const vn = $("#ppV", m).value.trim();
    if (!vn) { $("#ppV", m).focus(); return toast(L("Vendor ka naam likho", "Type the vendor's name"), true); }
    const rates = {};
    rows.forEach(([c]) => { const v = valOf(inp(c).value); if (v !== undefined) rates[keyOf(swaps[c] || build[c])] = v; });
    if (!Object.keys(rates).length) return toast(L("Kam se kam ek rate likho", "Type at least one rate"), true);
    const id = ask?.id || await makeAsk();
    const old = (reps || []).find((r) => r.vendor_name.toLowerCase() === vn.toLowerCase());
    const now = new Date().toISOString(), note = $("#ppN", m).value.trim().slice(0, 1000) || null, via = $("#ppT", m).value.trim() ? "paste" : "hand";
    const res = old ? await sb.from("rate_replies").update({ rates: { ...(old.rates || {}), ...rates }, via, replied_at: now, ...(note ? { note } : {}) }).eq("id", old.id)
      : await sb.from("rate_replies").insert({ ask_id: id, vendor_name: vn, rates, via, note, replied_at: now, sent_at: now });
    if (res.error) throw res.error;
    closeModal(); toast(L(`📥 ${vn} ke ${Object.keys(rates).length} rate table mein aa gaye`, `📥 ${Object.keys(rates).length} rates from ${vn} are in the table`));
    onDone?.(id, swaps);
  }));
}
