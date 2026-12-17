// =====================================================================
//  pcrates.js · PC Builder step 2: ask vendors for rates (migration 190)
//   • pick vendors from the CRM's own vendor list → one request, a private link per vendor
//   • send it on WhatsApp / email from the vendor's own number in the CRM (one tap each)
//   • the vendor types rates on the link → they arrive in the table by themselves
//   • or paste the vendor's WhatsApp reply → the CRM reads it (line → part → rate)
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

// ---------------------------------------------------------------- 📋 paste a vendor's reply
// read a vendor's free-text price list: each line → the best-matching part + the price on it
// (a word like "cabinet" / "smps" / "nvme" decides the kind of part — in this order, so "tower cooler" is a cooler and "B760M D5" a board)
const CHIPSETS = [...new Set(P.mb.flatMap((m) => [m.id.split("-")[0], m.id.split("-")[0].replace(/[mi]$/, "")]))];
const CATKW = { cab: ["cabinet", "case"], cool: ["cooler", "fan", "aio", "liquid"], psu: ["smps", "psu", "power"], ups: ["ups", "kva", "va"], mon: ["monitor", "inch", "display"], hdd: ["hdd", "harddisk", "hard"], ssd: ["ssd", "nvme", "m2"],
  ram: ["ram", "ddr4", "ddr5", "d4", "d5"], gpu: ["rtx", "gtx", "gt", "graphics", "gpu", "vga", "rx", "radeon", "quadro"], os: ["win", "windows", "ubuntu"], sw: ["office", "m365", "antivirus"], mb: ["board", "motherboard", ...CHIPSETS],
  cpu: ["intel", "amd", "ryzen", "core", "ultra", "i3", "i5", "i7", "i9", "r5", "r7", "r9"], kbm: ["keyboard", "mouse", "combo"], acc: ["webcam", "speaker", "speakers", "headset", "camera"] };
export function parseQuote(txt, prefer = {}) {
  const split = (s) => s.toLowerCase().replace(/(\d)(gb|tb|w|mm|va|kva|hz)\b/g, "$1 $2").replace(/(\d)x(\d)/g, "$1 x $2").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const out = {};
  for (const raw of String(txt || "").split(/\n/)) {
    const nums = [...raw.matchAll(/(\d[\d,]{2,})(?:\s*\/-)?/g)].map((x) => +x[1].replace(/,/g, "")).filter((n) => n >= 300 && n < 500000);
    if (!nums.length) continue; const price = nums[nums.length - 1];
    const line = raw.replace(/[-=:]?\s*(rs\.?|₹)?\s*\d[\d,]{2,}(\s*\/-)?\s*$/i, ""), lt = split(line);
    const kind = ["cab", "cool", "psu", "ups", "mon", "gpu", "os", "sw", "kbm", "acc", "mb", "hdd", "ssd", "ram", "cpu"].find((c) => lt.some((w) => CATKW[c].includes(w))) || null;
    let best = null;
    for (const [c] of CATS) { if (kind && c !== kind) continue;
      for (const p of P[c]) { if (!p.p) continue;
        const kit = p.n.match(/\((\d+)×(\d+)\)/), pt = split(p.n.replace(/\(.*?\)/g, " ") + " " + p.id.replace(/-/g, " ") + " " + (kit && +kit[1] > 1 ? `kit ${kit[1]} x ${kit[2]}` : ""));
        let hit = 0, num = 0, miss = 0;
        for (const w of lt) { if (/^\d+$/.test(w)) { if (pt.includes(w)) { hit++; num++; } else if (+w >= 4 && w !== "5600" && w !== "3200") miss++; }
          else if (pt.some((x) => x === w || (w.length > 3 && x.startsWith(w)) || (x.length > 3 && w.startsWith(x)))) hit++; }
        // the part already in the build wins a tie
        const sc = hit + num * 0.75 - miss * 0.6 + (prefer[c] === p.id ? 0.5 : 0);
        if (hit >= (kind ? 1 : 2) && (!best || sc > best.sc)) best = { c, id: p.id, sc }; } }
    if (best && (!out[best.c] || best.sc > out[best.c].sc)) out[best.c] = { id: best.id, price, line: raw.trim(), sc: best.sc };
  }
  return out;
}
// ask: the open request (or null → made here) · build: {cat: partId} · onDone(askId)
export function pasteRates({ ask, reps, build, makeAsk }, onDone) {
  const names = [...new Set((reps || []).map((r) => r.vendor_name))];
  const m = modal({
    title: L("📋 Vendor ka WhatsApp / email paste karo", "📋 Paste a vendor's WhatsApp / email"), wide: true,
    body: `<label class="f" for="ppV">${L("Kis vendor ka hai?", "Which vendor is it from?")}</label>
      <input class="input" id="ppV" list="ppVL" autocomplete="off" value="${h(names.find((n) => !(reps || []).find((r) => r.vendor_name === n)?.replied_at) || "")}" maxlength="200" placeholder="${h(L("Vendor ka naam", "Vendor name"))}"><datalist id="ppVL"></datalist>
      <label class="f" for="ppT" style="margin-top:10px">${L("Message jaisa aaya waisa hi chipkao", "Paste the message as it came")}</label>
      <textarea class="input" id="ppT" rows="9" placeholder="i7 14700 - 33,900&#10;B760M D5 wifi - 13,450&#10;32gb ddr5 kit - 7800&#10;…"></textarea>
      <div class="pcr-parsed" id="ppOut"></div>`,
    foot: `<button class="btn" data-close>${L("Band karo", "Close")}</button><button class="btn" id="ppRead">🔎 ${L("Padho", "Read it")}</button><button class="btn primary" id="ppUse" disabled>${L("Table mein daalo", "Put in the table")}</button>`,
  });
  sb.from("vendors").select("name").order("name").limit(3000).then(({ data }) => { const dl = $("#ppVL", m); if (dl) dl.innerHTML = [...new Set([...names, ...(data || []).map((v) => v.name)])].map((n) => `<option value="${h(n)}">`).join(""); }, () => {});
  let found = {};
  const read = () => {
    found = parseQuote($("#ppT", m).value, build);
    const n = Object.keys(found).length;
    $("#ppOut", m).innerHTML = n ? Object.entries(found).map(([c, x]) => { const p = P[c].find((y) => y.id === x.id), same = build[c] === x.id;
      return `<div>${same ? "✅" : "↔️"} <b>${h(T(CATS.find((k) => k[0] === c)[1]))}</b> → ${h(p.n)} · <b>${inr(x.price)}</b>${same ? "" : ` <span class="badge warn">${L("build mein alag part hai", "the build has another part")}</span>`} <span class="mu">“${h(x.line)}”</span></div>`; }).join("")
        + `<div class="mu">${L("Jo line samajh nahi aayi wo chhod di — table mein haath se bhar sakte ho", "Lines it couldn't read are skipped — type them in the table")}</div>`
      : `<div class="mu">${L("Kuch samajh nahi aaya — har line mein part ka naam aur rate ho (jaise “i5 12400 - 11,800”)", "Couldn't read anything — each line needs a part name and a rate (like “i5 12400 - 11,800”)")}</div>`;
    $("#ppUse", m).disabled = !n;
  };
  $("#ppRead", m).addEventListener("click", read);
  $("#ppT", m).addEventListener("paste", () => setTimeout(read, 0));
  $("#ppUse", m).addEventListener("click", (e) => busy(e.target, async () => {
    const vn = $("#ppV", m).value.trim();
    if (!vn) { $("#ppV", m).focus(); return toast(L("Vendor ka naam likho", "Type the vendor's name"), true); }
    const id = ask?.id || await makeAsk();
    const rates = Object.fromEntries(Object.values(found).map((x) => [keyOf(x.id), x.price]));
    const old = (reps || []).find((r) => r.vendor_name.toLowerCase() === vn.toLowerCase());
    const now = new Date().toISOString();
    const res = old ? await sb.from("rate_replies").update({ rates: { ...(old.rates || {}), ...rates }, via: "paste", replied_at: now }).eq("id", old.id)
      : await sb.from("rate_replies").insert({ ask_id: id, vendor_name: vn, rates, via: "paste", replied_at: now, sent_at: now });
    if (res.error) throw res.error;
    closeModal(); toast(L(`📋 ${vn} ke ${Object.keys(rates).length} rate table mein aa gaye`, `📋 ${Object.keys(rates).length} rates from ${vn} are in the table`));
    onDone?.(id);
  }));
}
