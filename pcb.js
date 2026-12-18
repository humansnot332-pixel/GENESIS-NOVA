// =====================================================================
//  pcb.js · PC Builder: an assembled desktop in 1 minute
//   1. what the customer will use it for + budget → the CRM picks the parts
//   2. parts table: change any part, put in our real buying rate (cost)
//   3. compatibility check (socket, DDR, slots, PSU watts, GPU / cooler / board fit, UPS…)
//   4. margin → selling rate → "📄 Make the quotation": every part its own line in the normal quotation editor
//   5. vendor rates (pcrates.js): ask 2-6 vendors in one go → their rates side by side → the cheapest is picked
// =====================================================================
import { h, inr, toast, L, HOOK, fail, ago, sb } from "./core.js";
import { P, CATS, NOT_SYSTEM, USES } from "./pcparts.js";
import { keyOf, loadAsk, myAsks, rateMemory, askVendors, sendPanel, pasteRates } from "./pcrates.js";

const T = (s) => { const [hi, en] = String(s).split("|"); return L(hi, en ?? hi); };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = "crm_pcb";
// HSN per part (editable in the quotation)
const HSN = { cpu: "8542", mb: "8473", ram: "8473", ssd: "8523", hdd: "8471", gpu: "8473", psu: "8504", cab: "8473", cool: "8414", os: "8523", sw: "997331", mon: "8528", kbm: "8471", ups: "8504", acc: "8471" };

let ST = null;
// the open vendor request (not kept in localStorage: always read fresh) · RQ.mem = rates from other requests (90 days)
let RQ = { ask: null, reps: [], mem: {} }, poll = 0;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch { /* ignore */ } };
const part = (c) => P[c].find((x) => x.id === ST.build[c]) || P[c][0];
// our buying rate for the picked part: what was typed in, else the reference market rate
const costOf = (c, p = part(c)) => { const o = ST.cost[c]; return o && o.id === p.id ? o.v : p.p || 0; };
const sellOf = (c) => { const x = costOf(c); return x ? Math.round(x * (1 + ST.margin / 100) / 10) * 10 : 0; };
const sysCost = () => CATS.filter(([c]) => !NOT_SYSTEM.includes(c)).reduce((a, [c]) => a + costOf(c), 0);

function fresh() {
  const u = USES.find((x) => x[0] === "cad2d");
  return { use: u[0], build: { ...u[5] }, cost: {}, qty: 1, margin: 12, budget: 70000, ask: null };
}

// what each part must satisfy so the build stays sensible (same maths as the compatibility check)
const heatOf = () => { const c = part("cpu"); return c.pl2 || c.tdp * 1.35; };
const psuNeed = () => Math.ceil((heatOf() + (part("gpu").w || 0) + 75 + (part("hdd").id !== "none" ? 10 : 0)) * 1.3 / 50) * 50;
const capOf = (x) => { const m = /(\d+)\s*(TB|GB)/i.exec(x.n); return m ? +m[1] * (/tb/i.test(m[2]) ? 1000 : 1) : 0; };
const FITS = {
  psu: (x) => { const g = part("gpu"); return x.w >= psuNeed() && (g.pin !== 16 || !!x.atx3) && (g.pin !== 8 || x.w >= 500); },
  cool: (x, cab = part("cab")) => { const t = heatOf(); return x.id === "stock" ? !part("cpu").nocool && t <= 150 : !x.rad && x.w >= t * 0.8 && x.h <= cab.coolMax; },
  cab: (x) => { const c = part("cool"); return x.ff.includes(part("mb").ff) && x.gpuMax >= (part("gpu").len || 0) && (c.rad ? x.rad >= c.rad : x.coolMax >= c.h); },
};
const cheapestPart = (c, ok) => P[c].filter(ok).sort((a, b) => costOf(c, a) - costOf(c, b))[0];
// keep the obvious pairs right (board ↔ CPU socket, RAM ↔ board, cooler, power supply, cabinet) after an automatic change
function fixUp() {
  const b = ST.build, cpu = part("cpu");
  if (part("mb").sock !== cpu.sock) { const ff = part("mb").ff; b.mb = (P.mb.find((m) => m.sock === cpu.sock && m.ram === part("ram").type && m.ff === ff && m.slots === 4) || P.mb.find((m) => m.sock === cpu.sock && m.ram === part("ram").type) || P.mb.find((m) => m.sock === cpu.sock)).id; }
  const mb = part("mb");
  if (part("ram").type !== mb.ram) { const r = part("ram"); b.ram = (P.ram.filter((x) => x.type === mb.ram).sort((x, y) => Math.abs(x.gb - r.gb) - Math.abs(y.gb - r.gb) || Math.abs(x.sticks - r.sticks) - Math.abs(y.sticks - r.sticks))[0] || P.ram[0]).id; }
  // cooler: one that fits this cabinet, else the cheapest strong enough one (then the cabinet follows)
  if (!FITS.cool(part("cool"))) { const c = cheapestPart("cool", (x) => FITS.cool(x)) || cheapestPart("cool", (x) => FITS.cool(x, { coolMax: 999 })); if (c) b.cool = c.id; }
  if (!FITS.cab(part("cab"))) { const c = cheapestPart("cab", FITS.cab); if (c) b.cab = c.id; }
  if (!FITS.psu(part("psu"))) { const c = cheapestPart("psu", FITS.psu) || P.psu[P.psu.length - 1]; b.psu = c.id; }
}
// which parts make this kind of work faster, in order (the budget goes there first)
const UP = { office: ["ssd", "ram", "cpu"], cad2d: ["cpu", "ram", "ssd"], sketch: ["gpu", "cpu", "ram", "ssd"], revit: ["cpu", "gpu", "ram", "ssd"], render: ["gpu", "cpu", "ram", "ssd"], video: ["gpu", "cpu", "ram", "ssd"] };
// more than this RAM / SSD does nothing for that work → the money is left unspent instead
const CAP = { office: { ram: 16, ssd: 1000 }, cad2d: { ram: 32, ssd: 2000 }, sketch: { ram: 64, ssd: 2000 }, revit: { ram: 128, ssd: 4000 }, render: { ram: 128, ssd: 4000 }, video: { ram: 128, ssd: 4000 } };
const dual = (x) => x.gb < 16 || x.sticks >= 2;   // 16 GB+ as two sticks (dual channel)
// the use's recommended build → stepped down until it fits the budget, or up while the budget allows
function autoBuild(quiet) {
  const u = USES.find((x) => x[0] === ST.use); ST.build = { ...u[5] }; fixUp();
  const need = u[4];
  const same = { gpu: (a, b) => a.g === b.g && (!need.gpuMin || a.vram >= need.gpuMin), ram: (a, b) => a.type === b.type && a.gb >= need.ram && dual(a), cpu: (a, b) => a.sock === b.sock && !a.nocool && (a.igpu || ST.build.gpu !== "none"), ssd: (a, b) => !!a.sata === !!b.sata, hdd: () => true,
    mb: (a, b) => a.sock === b.sock && a.ram === b.ram && a.slots >= part("ram").sticks && part("cab").ff.includes(a.ff),
    psu: (a) => FITS.psu(a), cool: (a) => FITS.cool(a), cab: (a) => FITS.cab(a) };
  const down = (c) => { const cur = part(c); if (!cur.p) return false; const cands = P[c].filter((x) => (c === "hdd" || c === "cool" || x.p > 0) && costOf(c, x) < costOf(c, cur) && same[c](x, cur)).sort((a, b) => costOf(c, b) - costOf(c, a)); if (cands.length) { ST.build[c] = cands[0].id; return true; } return false; };
  let guard = 0;
  while (sysCost() > ST.budget && guard++ < 80) { if (!["hdd", "gpu", "psu", "cool", "cab", "ssd", "ram", "cpu", "mb"].some(down)) break; fixUp(); }
  // money left → better parts for this work, one step at a time, never past the budget
  const up = { gpu: (a, b) => b.id !== "none" && !b.basic && a.g === b.g, cpu: (a, b) => a.sock === b.sock && !a.nocool && (a.igpu || ST.build.gpu !== "none"),
    ram: (a, b) => a.type === b.type && a.gb > b.gb && dual(a) && a.sticks <= part("mb").slots && a.gb <= Math.min(part("mb").max, cap.ram),
    ssd: (a, b) => !!a.sata === !!b.sata && capOf(a) >= capOf(b) && capOf(a) <= cap.ssd };
  const cap = CAP[ST.use] || { ram: 128, ssd: 4000 };
  const todo = [...(UP[ST.use] || [])].filter((c) => c !== "gpu" || need.gpu);
  guard = 0;
  while (todo.length && sysCost() < ST.budget && guard++ < 80) {
    for (const c of [...todo]) {
      const cur = part(c), nx = P[c].filter((x) => costOf(c, x) > costOf(c, cur) && up[c](x, cur)).sort((a, b) => costOf(c, a) - costOf(c, b))[0];
      if (!nx) { todo.splice(todo.indexOf(c), 1); continue; }
      const keep = { ...ST.build }; ST.build[c] = nx.id; fixUp();
      if (sysCost() > ST.budget) { ST.build = keep; todo.splice(todo.indexOf(c), 1); }
    }
  }
  if (quiet) return;
  const over = sysCost() - ST.budget, nm = T(u[2]);
  toast(over > 0 ? L(`⚠️ ${nm} ka sabse sasta theek build bhi ${inr(sysCost())} ka hai — budget ${inr(over)} kam pad raha`, `⚠️ The cheapest sensible ${nm} build is ${inr(sysCost())} — ${inr(over)} over budget`)
    : L(`⚡ ${nm} ke liye build ready (${inr(sysCost())})`, `⚡ Build ready for ${nm} (${inr(sysCost())})`), over > 0);
}
// the use's recommended build cost = the budget it starts with
function recBudget() {
  const u = USES.find((x) => x[0] === ST.use), keep = ST.build; ST.build = { ...u[5] }; fixUp();
  const v = sysCost(); ST.build = keep; return v;
}

// ---------------------------------------------------------------- compatibility (the rules)
function checks() {
  const cpu = part("cpu"), mb = part("mb"), ram = part("ram"), ssd = part("ssd"), gpu = part("gpu"), psu = part("psu"), cab = part("cab"), cool = part("cool"), ups = part("ups"), U = USES.find((x) => x[0] === ST.use), u = U[4];
  const out = [], add = (lvl, a, b) => out.push([lvl, T(a), T(b)]), cpuN = cpu.n.split(" (")[0];
  mb.sock === cpu.sock ? add("ok", "CPU ↔ Motherboard socket|CPU ↔ motherboard socket", `${cpu.sock} = ${mb.sock}|${cpu.sock} = ${mb.sock}`)
    : add("bad", "CPU board pe nahi lagega|The CPU doesn't fit the board", `CPU ${cpu.sock}, board ${mb.sock} — ${cpu.sock} wala board chuno|CPU ${cpu.sock}, board ${mb.sock} — pick a ${cpu.sock} board`);
  ram.type === mb.ram ? add("ok", "RAM ↔ Motherboard|RAM ↔ motherboard", `${ram.type} = ${mb.ram}|${ram.type} = ${mb.ram}`)
    : add("bad", "RAM is board pe nahi chalegi|This RAM won't work on the board", `Board ${mb.ram} leta hai, RAM ${ram.type} hai|The board takes ${mb.ram}, the RAM is ${ram.type}`);
  ram.sticks > mb.slots ? add("bad", "RAM slots kam hain|Not enough RAM slots", `${ram.sticks} sticks, board mein ${mb.slots} slots|${ram.sticks} sticks, the board has ${mb.slots} slots`)
    : ram.sticks === mb.slots ? add("warn", "Upgrade ki jagah nahi|No room to upgrade", `Saare ${mb.slots} slots bhar gaye — baad mein RAM badhani ho toh 4-slot board lo|All ${mb.slots} slots used — for a later upgrade pick a 4-slot board`) : null;
  if (ram.gb > mb.max) add("bad", "Board itni RAM nahi leta|The board can't take this much RAM", `Board max ${mb.max} GB, RAM ${ram.gb} GB|Board max ${mb.max} GB, RAM ${ram.gb} GB`);
  if (ram.sticks === 1 && ram.gb >= 16 && (u.gpu || u.ram >= 16)) add("warn", "RAM ek hi stick hai|Single RAM stick", "2 sticks (dual channel) se CAD / render tez chalta hai|Two sticks (dual channel) make CAD / rendering faster");
  if (!ssd.sata && mb.m2 < 1) add("bad", "NVMe slot nahi hai|No NVMe slot", "Board mein M.2 slot nahi|The board has no M.2 slot");
  if (gpu.id === "none" && !cpu.igpu) add("bad", "Display hi nahi aayega|No display output", `${cpuN} mein graphics nahi hai — graphics card lagao ya non-F CPU lo|${cpuN} has no graphics — add a card or pick a non-F CPU`);
  if (u.gpu && (gpu.id === "none" || gpu.basic)) add("warn", "Is kaam ke liye graphics card chahiye|This work needs a graphics card", T(U[2]) + T(" ke liye kam se kam RTX 3050 rakho| needs at least an RTX 3050"));
  if (u.gpuMin && gpu.id !== "none" && gpu.vram < u.gpuMin) add("warn", "GPU memory kam hai|Low GPU memory", `${T(U[2])}: ${u.gpuMin} GB+ VRAM behtar, abhi ${gpu.vram} GB|${T(U[2])}: ${u.gpuMin} GB+ VRAM is better, now ${gpu.vram} GB`);
  if (gpu.pro) add("ok", "Certified CAD card|Certified CAD card", "Autodesk / Revit ke certified drivers — viewport stable|Certified drivers for Autodesk / Revit — a stable viewport");
  ram.gb < u.ram ? add("warn", "RAM kam hai is kaam ke liye|Too little RAM for this work", `${T(U[2])}: ${u.ram} GB chahiye, abhi ${ram.gb} GB|${T(U[2])}: needs ${u.ram} GB, now ${ram.gb} GB`)
    : add("ok", "RAM is kaam ke liye theek|RAM is right for this work", `${ram.gb} GB ≥ ${u.ram} GB|${ram.gb} GB ≥ ${u.ram} GB`);
  const heat = cpu.pl2 || cpu.tdp * 1.35, draw = heat + (gpu.w || 0) + 75 + (part("hdd").id !== "none" ? 10 : 0), need = Math.ceil(draw * 1.3 / 50) * 50;
  psu.w >= need ? add("ok", "Power supply kaafi hai|The power supply is enough", `Load ~${Math.round(draw)} W, PSU ${psu.w} W (chahiye ≥ ${need} W)|Load ~${Math.round(draw)} W, PSU ${psu.w} W (needs ≥ ${need} W)`)
    : add("bad", "Power supply chhota hai|The power supply is too small", `Load ~${Math.round(draw)} W → kam se kam ${need} W chahiye, abhi ${psu.w} W|Load ~${Math.round(draw)} W → needs at least ${need} W, now ${psu.w} W`);
  if (gpu.pin === 8 && psu.w < 500) add("warn", "GPU ka 8-pin cable|GPU 8-pin cable", "Is SMPS mein GPU ka 8-pin cable nahi hota|This PSU usually has no 8-pin GPU cable");
  if (gpu.pin === 16 && !psu.atx3) add("warn", "GPU ka 16-pin cable|GPU 16-pin cable", "Ye card 16-pin leta hai — ATX 3.1 SMPS lo, adapter se bachao|This card takes a 16-pin cable — use an ATX 3.1 PSU, avoid adapters");
  if (gpu.len) gpu.len <= cab.gpuMax ? add("ok", "Graphics card cabinet mein fit|The card fits the cabinet", `${gpu.len} mm ≤ ${cab.gpuMax} mm|${gpu.len} mm ≤ ${cab.gpuMax} mm`)
    : add("bad", "Graphics card cabinet mein nahi aayega|The card won't fit the cabinet", `Card ${gpu.len} mm, cabinet max ${cab.gpuMax} mm — bada cabinet lo|Card ${gpu.len} mm, cabinet max ${cab.gpuMax} mm — pick a bigger cabinet`);
  if (cool.id === "stock" && cpu.nocool) add("bad", "CPU ke box mein cooler nahi aata|No cooler in the CPU box", `${cpuN} — alag cooler lagao|${cpuN} — add a cooler`);
  if (cool.rad) cool.rad <= cab.rad ? add("ok", "Radiator cabinet mein fit|The radiator fits", `${cool.rad} mm ≤ ${cab.rad} mm|${cool.rad} mm ≤ ${cab.rad} mm`) : add("bad", "Radiator cabinet mein nahi aayega|The radiator won't fit", `${cool.rad} mm, cabinet max ${cab.rad} mm|${cool.rad} mm, cabinet max ${cab.rad} mm`);
  else if (cool.h) cool.h <= cab.coolMax ? add("ok", "Cooler ki height|Cooler height", `${cool.h} mm ≤ ${cab.coolMax} mm|${cool.h} mm ≤ ${cab.coolMax} mm`) : add("bad", "Cooler cabinet mein nahi aayega|The cooler won't fit", `${cool.h} mm, cabinet max ${cab.coolMax} mm|${cool.h} mm, cabinet max ${cab.coolMax} mm`);
  if (cool.id === "stock" && !cpu.nocool && heat > 150) add("warn", "Stock cooler garam hoga|The stock cooler will run hot", `${cpuN} full load pe ${heat} W — tower cooler lagao|${cpuN} draws ${heat} W at full load — add a tower cooler`);
  if (cool.w && cool.w < heat * 0.8) add("warn", "Cooler chhota hai|The cooler is small", `${cpuN} ~${heat} W, cooler ≤ ${cool.w} W|${cpuN} ~${heat} W, cooler ≤ ${cool.w} W`);
  if (!cab.ff.includes(mb.ff)) add("bad", "Board cabinet mein nahi aayega|The board won't fit the cabinet", `${mb.ff} board, cabinet ${cab.ff.join("/")}|${mb.ff} board, cabinet ${cab.ff.join("/")}`);
  if (ups.va) { const sysW = draw * 0.7 + (part("mon").id !== "none" ? 30 : 0), upsW = ups.va * 0.6;
    upsW >= sysW ? add("ok", "UPS kaafi hai|The UPS is enough", `~${Math.round(sysW)} W, UPS ~${Math.round(upsW)} W|~${Math.round(sysW)} W, UPS ~${Math.round(upsW)} W`)
      : add("warn", "UPS chhota hai|The UPS is small", `System ~${Math.round(sysW)} W, UPS ~${Math.round(upsW)} W — bada UPS lo|System ~${Math.round(sysW)} W, UPS ~${Math.round(upsW)} W — pick a bigger UPS`); }
  if (part("os").id === "none") add("warn", "Windows nahi hai|No Windows", "Customer ke paas license hai na? Quote mein likh do|Does the customer have a license? Note it in the quote");
  return out;
}

// ---------------------------------------------------------------- vendor rates
// a vendor's rate for the part now picked: number · null (they said not available) · undefined (not quoted)
const repRate = (r, c) => r.rates?.[keyOf(part(c).id)];
function cheapest(c) { let b = null; RQ.reps.forEach((r) => { const v = repRate(r, c); if (v > 0 && (!b || v < b.v)) b = { v, vn: r.vendor_name }; }); return b; }
// every part whose rate wasn't typed or picked by hand takes the cheapest vendor rate
function autoPick() {
  CATS.forEach(([c]) => {
    const p = part(c), o = ST.cost[c]; if (p.id === "none" || (o && o.id === p.id && (!o.vn || o.pick))) return;
    const b = cheapest(c); if (b) ST.cost[c] = { id: p.id, v: b.v, vn: b.vn };
  });
}
const enOf = (l) => String(l).split("|").pop();
// free parts (stock cooler, Linux) are not asked
const askItems = () => CATS.filter(([c]) => part(c).p > 0).map(([c, l]) => ({ k: keyOf(part(c).id), desc: `${enOf(l)}: ${part(c).n}`, qty: ST.qty }));
const askTitle = () => `${enOf(USES.find((x) => x[0] === ST.use)[2])} × ${ST.qty}`.slice(0, 200);
const askBuild = () => ({ use: ST.use, build: { ...ST.build }, qty: ST.qty, margin: ST.margin });
async function makeAsk() {
  const { data, error } = await sb.from("rate_asks").insert({ title: askTitle(), items: askItems(), qty: ST.qty, build: askBuild(), source: "pcb" }).select("id").single();
  if (error) throw error; ST.ask = data.id; save(); return data.id;
}
const expired = () => RQ.ask && new Date(RQ.ask.expires_at) < new Date();
// read the request again (every 30 s while a vendor still has to answer); restore = load its build into the page
async function refresh(el, id, restore = false, quiet = false) {
  clearTimeout(poll);
  if (!id) { RQ.ask = null; RQ.reps = []; }
  else {
    let r; try { r = await loadAsk(id); } catch (e) { return fail(e); }
    if (!r) { RQ.ask = null; RQ.reps = []; ST.ask = null; save(); }
    else {
      const was = RQ.ask?.id === id ? new Map(RQ.reps.map((x) => [x.id, x.replied_at])) : null;
      RQ.ask = r.ask; RQ.reps = r.reps; ST.ask = id;
      if (was && !quiet) r.reps.forEach((x) => { if (x.replied_at && x.replied_at !== was.get(x.id)) toast(L(`📥 ${x.vendor_name} ne rate bheje — table mein dekho`, `📥 ${x.vendor_name} sent rates — see the table`)); });
      if (restore && r.ask.build?.build) {
        const b = r.ask.build; if (USES.some((x) => x[0] === b.use)) ST.use = b.use;
        CATS.forEach(([c]) => { if (P[c].some((x) => x.id === b.build[c])) ST.build[c] = b.build[c]; });
        if (b.qty) ST.qty = b.qty; if (b.margin != null) ST.margin = b.margin;
      }
      if (RQ.memOf !== id) { RQ.mem = await rateMemory(id).catch(() => ({})); RQ.memOf = id; }
      autoPick(); save();
    }
  }
  if (!el.isConnected) return;
  if (restore) paint(el); else { drawRates(el); drawAll(el); }
  if (RQ.ask && !expired() && RQ.reps.some((x) => !x.replied_at))
    poll = setTimeout(function tick() { if (!el.isConnected) return; if (document.hidden) { poll = setTimeout(tick, 30000); return; } refresh(el, ST.ask); }, 30000);
}
function drawRates(el) {
  const box = $("#pcbRates", el); if (!box) return;
  const a = RQ.ask, got = RQ.reps.filter((r) => r.replied_at).length;
  box.innerHTML = `<div class="card-h"><h3>🏪 ${L("Vendor rates", "Vendor rates")}</h3>
      <span class="pcr-btns"><select class="input" id="pcbOld" aria-label="${h(L("Purani request", "Older request"))}"><option value="">${L("📂 Purani request…", "📂 Older request…")}</option></select>
      ${a ? `<button class="btn sm" id="pcbRe" title="${h(L("Abhi dobara dekho", "Check now"))}" aria-label="${h(L("Dobara dekho", "Check again"))}">🔄</button><button class="btn sm" id="pcbSend">📤 ${L("Link bhejo", "Send links")}</button>` : ""}
      <button class="btn sm" id="pcbPaste" title="${h(L("Vendor ne WhatsApp / mail pe bheja ya call pe bataya — paste karo ya likho", "The vendor answered on WhatsApp / mail / a call — paste or type it"))}">📥 ${L("Rate daalo", "Enter rates")}</button>
      <button class="btn sm primary" id="pcbAsk">📲 ${a ? L("Nayi request", "New request") : L("Vendors se rate maango", "Ask vendors for rates")}</button></span></div>
    <div class="card-b">${!a ? `<div class="mu">${L("Ek click mein 2-6 vendors ko is build ka rate maango — har vendor ko apna link jaata hai, wo rate bharega aur yahan table mein apne aap aa jaayega. Sabse sasta rate khud chun liya jaata hai. Vendor ne WhatsApp / mail pe bheja ya call pe bataya? 📥 “Rate daalo” — paste karo ya seedha likho.",
        "Ask 2-6 vendors for this build's rates in one click — each vendor gets their own link, types the rates, and they show up in the table by themselves. The cheapest is picked for you. Vendor answered on WhatsApp / mail / a call? 📥 “Enter rates” — paste or type it.")}</div>`
      : `<div class="pcr-head"><b>#${a.id} · ${h(a.title)}</b> <span class="mu">${h(ago(a.created_at))} · ${L(`${got}/${RQ.reps.length} ne rate bheje`, `${got}/${RQ.reps.length} replied`)}</span>${expired() ? ` <span class="badge warn">${L("link expire ho gaya", "links expired")}</span>` : ""}
          <button class="btn ghost sm" id="pcbClose" title="${h(L("Is request ko band karke bina vendor rates ke chalo", "Leave this request"))}">✕</button></div>
        <div class="pcr-chips">${RQ.reps.map((r) => `<span class="pcr-chip ${r.replied_at ? "ok" : ""}">${r.replied_at ? "✅" : "⏳"} ${h(r.vendor_name)} <small>${r.replied_at ? h(ago(r.replied_at)) + (r.via === "paste" ? " · 📋" : "") : r.sent_at ? L("bheja", "sent") : L("abhi bheja nahi", "not sent")}</small>${r.note ? ` <span title="${h(r.note)}">💬</span>` : ""}</span>`).join("") || `<span class="mu">${L("Koi vendor nahi", "No vendors")}</span>`}</div>`}</div>`;
  $("#pcbAsk", box).addEventListener("click", () => askVendors({ title: askTitle(), items: askItems(), qty: ST.qty, build: askBuild() }, (id) => { ST.ask = id; save(); refresh(el, id); }));
  $("#pcbPaste", box).addEventListener("click", () => pasteRates({ ask: RQ.ask, reps: RQ.reps, build: ST.build, makeAsk }, (id, swaps) => {
    // "use this model in the build" (the vendor quoted another model) → the build takes it
    if (swaps && Object.keys(swaps).length) { Object.assign(ST.build, swaps); save(); drawAll(el); }
    refresh(el, id);
  }));
  $("#pcbSend", box)?.addEventListener("click", () => sendPanel(RQ.ask, RQ.reps));
  $("#pcbRe", box)?.addEventListener("click", () => refresh(el, ST.ask));
  $("#pcbClose", box)?.addEventListener("click", () => { ST.ask = null; CATS.forEach(([c]) => { if (ST.cost[c]?.vn) delete ST.cost[c]; }); save(); refresh(el, null); });
  const old = $("#pcbOld", box);
  myAsks().then((xs) => { if (old.isConnected) old.insertAdjacentHTML("beforeend", xs.map((x) => `<option value="${x.id}" ${x.id === a?.id ? "disabled" : ""}>#${x.id} · ${h(x.title)} · ${h(ago(x.created_at))}</option>`).join("")); }, () => {});
  old.addEventListener("change", () => { const id = +old.value; if (id) { RQ.mem = {}; RQ.memOf = null; refresh(el, id, true); } });
}

// ---------------------------------------------------------------- the page
// #/pcbuild/ID opens vendor request ID with its build (the 🔔 "vendor sent rates" link)
export function viewPCB(el, _f, params) {
  ST ||= { ...fresh(), ...(load() || {}) };
  if (!USES.some((x) => x[0] === ST.use)) ST = fresh();
  CATS.forEach(([c]) => { if (!P[c].some((x) => x.id === ST.build[c])) ST.build[c] = P[c][0].id; });
  const id = +(params?.id || 0) || null;
  // a live refresh (the 🔔 "vendor sent rates" while this page is open): only the rates, the bell already told
  if (_f && $(".pcb", el)) return refresh(el, ST.ask, false, true);
  paint(el);
  refresh(el, id || ST.ask, !!id && id !== RQ.ask?.id);
}
function paint(el) {
  el.innerHTML = `<div class="pcb">
    <div class="card sec"><div class="card-h"><h3>🖥 ${L("1 · Customer ko kis kaam ke liye chahiye?", "1 · What will the customer use it for?")}</h3></div>
      <div class="card-b"><div class="pcb-uses" id="pcbUses"></div>
        <div class="pcb-row">
          <div class="pcb-f"><span>${L("Budget (ek system, bina monitor / UPS / software)", "Budget (one system, without monitor / UPS / software)")}</span>
            <span class="pcb-rng"><input type="range" id="pcbBud" min="25000" max="500000" step="5000" value="${ST.budget}" aria-label="Budget"><b id="pcbBudV"></b></span>
            <span class="pcb-tiers" role="group" aria-label="Performance"><button type="button" class="chip" data-tier="0.75">Basic</button><button type="button" class="chip" data-tier="1">Recommended</button><button type="button" class="chip" data-tier="1.6">High-end</button></span>
            <small class="pcb-fit" id="pcbFit"></small></div>
          <label class="pcb-f"><span>${L("Kitne system", "How many systems")}</span><input class="input" type="number" id="pcbQty" min="1" max="500" value="${ST.qty}" style="width:90px"></label>
          <span style="flex:1"></span>
          <button class="btn" id="pcbReset">${L("Naya build", "New build")}</button>
          <button class="btn primary" id="pcbAuto">⚡ ${L("Auto build banao", "Make the build")}</button></div></div></div>
    <div class="card sec pcr-card" id="pcbRates"></div>
    <div class="pcb-main">
      <div class="card"><div class="card-h"><h3>🧩 ${L("2 · Parts + humara kharid rate", "2 · Parts + our buying rate")}</h3></div>
        <div class="tbl-wrap"><table class="tbl pcb-tbl" id="pcbParts"></table></div>
        <div class="card-b mu pcb-note">${L("Kharid rate abhi market ka andaaza hai — vendor ka asli rate daalo (box mein likho). Bechne ka rate = kharid + margin. Customer ko sirf bechne ka rate jaata hai.",
          "The buying rate is a market estimate for now — type the vendor's real rate in the box. Selling rate = buying + margin. The customer only sees the selling rate.")}</div></div>
      <aside class="pcb-side">
        <div class="card sec"><div class="card-h"><h3>✅ ${L("3 · Compatibility check", "3 · Compatibility check")}</h3></div><div class="card-b"><div class="pcb-score" id="pcbScore"></div><div class="pcb-chk" id="pcbChecks"></div></div></div>
        <div class="card"><div class="card-h"><h3>💰 ${L("4 · Margin + quotation", "4 · Margin + quotation")}</h3></div><div class="card-b">
          <label class="pcb-f"><span>Margin</span><span class="pcb-rng"><input type="range" id="pcbMg" min="0" max="35" step="1" value="${ST.margin}" aria-label="Margin"><b id="pcbMgV"></b></span></label>
          <div class="pcb-money" id="pcbMoney"></div>
          <button class="btn primary pcb-go" id="pcbQuote">📄 ${L("Quotation banao", "Make the quotation")}</button></div></div>
      </aside></div></div>`;
  drawUses(el); drawRates(el); drawAll(el);
  // the budget moves → the parts follow (better parts for this work when it goes up, cheaper when it goes down)
  let bt = 0;
  const rebuild = () => { autoBuild(true); autoPick(); save(); drawAll(el); };
  $("#pcbBud", el).addEventListener("input", (e) => {
    ST.budget = +e.target.value; $("#pcbBudV", el).textContent = inr(ST.budget); save();
    clearTimeout(bt); if (ST.ask) return drawFit(el); bt = setTimeout(rebuild, 250);
  });
  $$("[data-tier]", el).forEach((b) => b.addEventListener("click", () => {
    // Basic never goes below the cheapest sensible build for this work
    const keep = [ST.budget, ST.build]; ST.budget = 0; autoBuild(true); const floor = sysCost(); [ST.budget, ST.build] = keep;
    ST.budget = Math.min(500000, Math.max(25000, floor, Math.round(recBudget() * +b.dataset.tier / 5000) * 5000));
    $("#pcbBud", el).value = ST.budget; $("#pcbBudV", el).textContent = inr(ST.budget); rebuild();
  }));
  $("#pcbBudV", el).textContent = inr(ST.budget);
  $("#pcbQty", el).addEventListener("input", (e) => { ST.qty = Math.max(1, Math.min(500, Math.round(+e.target.value) || 1)); save(); drawMoney(el); });
  $("#pcbMg", el).addEventListener("input", (e) => { ST.margin = +e.target.value; save(); drawParts(el); drawMoney(el); });
  $("#pcbAuto", el).addEventListener("click", () => { autoBuild(); autoPick(); save(); drawAll(el); });
  $("#pcbReset", el).addEventListener("click", () => { ST = fresh(); RQ = { ask: null, reps: [], mem: {} }; save(); clearTimeout(poll); paint(el); });
  $("#pcbQuote", el).addEventListener("click", () => makeQuote());
}
function drawUses(el) {
  const box = $("#pcbUses", el);
  box.innerHTML = USES.map(([k, i, a, b]) => `<button type="button" class="pcb-use ${ST.use === k ? "on" : ""}" data-use="${k}" aria-pressed="${ST.use === k}"><i>${i}</i><b>${h(T(a))}</b><span>${h(T(b))}</span></button>`).join("");
  $$("[data-use]", box).forEach((b) => b.addEventListener("click", () => {
    ST.use = b.dataset.use; ST.budget = recBudget();      // each kind of work starts at its recommended build's cost
    const r = $("#pcbBud", el); if (r) { r.value = ST.budget; $("#pcbBudV", el).textContent = inr(ST.budget); }
    autoBuild(); autoPick(); save(); drawUses(el); drawAll(el);
  }));
}
function drawAll(el) { drawParts(el); drawChecks(el); drawMoney(el); drawFit(el); }
// one line under the budget: what the build costs against it
function drawFit(el) {
  const f = $("#pcbFit", el); if (!f) return;
  const c = sysCost(), d = c - ST.budget;
  f.className = "pcb-fit " + (d > 0 ? "bad" : "ok");
  f.textContent = ST.ask && Math.abs(d) > 2500 ? L(`Vendor se rate maange hue hain, isliye parts nahi badle — badalne ke liye ⚡ dabao (build ${inr(c)})`, `Rates are asked from vendors, so the parts stay — press ⚡ to change them (build ${inr(c)})`)
    : d > 0 ? L(`Build ${inr(c)} — budget se ${inr(d)} upar`, `Build ${inr(c)} — ${inr(d)} over budget`)
    : L(`Build ${inr(c)} — budget mein ✓${-d >= 5000 ? ` (${inr(-d)} bacha)` : ""}`, `Build ${inr(c)} — within budget ✓${-d >= 5000 ? ` (${inr(-d)} left)` : ""}`);
}
function drawParts(el) {
  const t = $("#pcbParts", el); if (!t) return;
  const reps = RQ.reps.slice(0, 6), asked = new Set((RQ.ask?.items || []).map((x) => x.k));
  // vendor columns need the full width: the check + money cards go below the table
  t.closest(".pcb-main")?.classList.toggle("pcr-wide", reps.length > 1);
  t.innerHTML = `<thead><tr><th>${L("Part", "Part")}</th><th>${L("Model", "Model")}</th>${reps.map((r) => `<th class="num pcr-th" title="${h(r.vendor_name)}">${h(r.vendor_name.length > 14 ? r.vendor_name.slice(0, 13) + "…" : r.vendor_name)}</th>`).join("")}<th class="num">${L("Kharid rate", "Buying rate")}</th><th class="num">${L("Bechne ka rate", "Selling rate")}</th></tr></thead><tbody>` +
    CATS.map(([c, l]) => {
      const p = part(c), cost = costOf(c), o = ST.cost[c], own = o?.id === p.id, best = cheapest(c), mem = p.id !== "none" && RQ.mem[keyOf(p.id)];
      const vcells = reps.map((r, i) => { const v = repRate(r, c); if (p.id === "none" || (v === undefined && !asked.has(keyOf(p.id)))) return `<td></td>`;
        return `<td class="num">${v > 0 ? `<button type="button" class="pcr-cell ${best && v === best.v ? "best" : ""} ${own && o.vn === r.vendor_name ? "on" : ""}" data-pick="${c}:${i}" title="${h(L(`${r.vendor_name} ka rate lo`, `Use ${r.vendor_name}'s rate`))}">${inr(v)}</button>`
          : v === null ? `<span class="mu" title="${h(L("Vendor ke paas nahi hai", "The vendor doesn't have it"))}">NA</span>` : r.replied_at ? `<span class="mu" title="${h(L("Is part ka rate nahi diya", "No rate for this part"))}">—</span>` : `<span class="mu" title="${h(L("Rate ka intezaar", "Waiting for rates"))}">⏳</span>`}</td>`; }).join("");
      const up = mem && cost > mem.v * 1.03 ? Math.round((cost / mem.v - 1) * 100) : 0;
      let og = "", opts = "";
      P[c].forEach((x) => { if (x.g !== og) { opts += (og ? "</optgroup>" : "") + (x.g ? `<optgroup label="${h(x.g)}">` : ""); og = x.g; } opts += `<option value="${h(x.id)}" ${x.id === p.id ? "selected" : ""}>${h(x.n)}${x.p ? " · " + inr(costOf(c, x)) : ""}</option>`; });
      if (og) opts += "</optgroup>";
      return `<tr class="${p.id === "none" ? "pcb-off" : ""}"><td class="pcb-cat">${h(T(l))}${NOT_SYSTEM.includes(c) ? `<small>${L("alag", "add-on")}</small>` : ""}</td>
        <td><select class="input pcb-sel" data-part="${c}" aria-label="${h(T(l))}">${opts}</select></td>${vcells}
        <td class="num">${p.id === "none" ? "—" : `<input class="input pcb-cost ${own ? "own" : ""}" type="number" min="0" step="50" inputmode="numeric" data-cost="${c}" value="${cost || ""}" aria-label="${h(T(l))} — ${h(L("kharid rate", "buying rate"))}" title="${h(own ? (o.vn ? L(`${o.vn} ka rate`, `${o.vn}'s rate`) : L("Aapka daala rate", "Your rate")) : L("Market ka andaaza — vendor ka rate daalo", "Market estimate — type the vendor's rate"))}">`
          + (own && o.vn ? `<small class="pcr-src">${h(o.vn)}</small>` : "")
          + (mem ? `<small class="pcr-mem ${up ? "up" : ""}" title="${h(L(`Pichhle 90 din ka sabse kam rate: ${mem.vn}, ${ago(mem.at)}`, `Lowest in the last 90 days: ${mem.vn}, ${ago(mem.at)}`))}">${up ? `▲ ${up}% · ` : ""}${L("pehle", "before")} ${inr(mem.v)}</small>` : "")}</td>
        <td class="num"><b>${cost ? inr(sellOf(c)) : "—"}</b></td></tr>`;
    }).join("") + "</tbody>";
  $$("[data-part]", t).forEach((s) => s.addEventListener("change", () => { ST.build[s.dataset.part] = s.value; autoPick(); save(); drawAll(el); }));
  $$("[data-pick]", t).forEach((b) => b.addEventListener("click", () => {
    const [c, i] = b.dataset.pick.split(":"), r = reps[+i], p = part(c);
    ST.cost[c] = { id: p.id, v: repRate(r, c), vn: r.vendor_name, pick: true }; save(); drawAll(el);
  }));
  $$("[data-cost]", t).forEach((i) => i.addEventListener("change", () => {
    const c = i.dataset.cost, v = Math.max(0, Math.round(+i.value) || 0), p = part(c);
    if (!v || v === p.p) delete ST.cost[c]; else ST.cost[c] = { id: p.id, v };
    save(); drawAll(el);
  }));
}
function drawChecks(el) {
  const c = checks(), bad = c.filter((x) => x[0] === "bad").length, warn = c.filter((x) => x[0] === "warn").length;
  const sc = Math.max(0, 100 - bad * 30 - warn * 8), col = bad ? "var(--bad)" : warn ? "var(--warn)" : "var(--good)";
  $("#pcbScore", el).innerHTML = `<div class="pcb-ring" style="--pc:${sc}%;--pcol:${col}"><span>${sc}</span></div>
    <div><b>${bad ? L(`❌ ${bad} problem — aise nahi chalega`, `❌ ${bad} problem(s) — won't work as is`) : warn ? L(`⚠️ Chalega, ${warn} baat dhyan do`, `⚠️ Works, ${warn} thing(s) to note`) : L("✅ Sab theek — build ready", "✅ All good — the build is ready")}</b>
      <div class="mu">${L(`${c.length} cheezein check ki`, `${c.length} things checked`)}</div></div>`;
  $("#pcbChecks", el).innerHTML = c.sort((a, b) => ["bad", "warn", "ok"].indexOf(a[0]) - ["bad", "warn", "ok"].indexOf(b[0]))
    .map(([l, a, b]) => `<div class="pcb-ck ${l}"><span aria-hidden="true">${l === "ok" ? "✅" : l === "warn" ? "⚠️" : "❌"}</span><div><b>${h(a)}</b><small>${h(b)}</small></div></div>`).join("");
  const q = $("#pcbQuote", el); q.disabled = !!bad; q.title = bad ? L("Pehle ❌ wali problem theek karo", "Fix the ❌ problems first") : "";
}
function totals() {
  const lines = CATS.filter(([c]) => part(c).id !== "none");
  const cost = lines.reduce((a, [c]) => a + costOf(c), 0), sell = lines.reduce((a, [c]) => a + sellOf(c), 0);
  return { cost, sell, profit: sell - cost, gst: Math.round(sell * ST.qty * 0.18), total: Math.round(sell * ST.qty * 1.18) };
}
function drawMoney(el) {
  const t = totals();
  $("#pcbMgV", el).textContent = ST.margin + "%";
  $("#pcbMoney", el).innerHTML = `<div><span>${L("Ek system ki kharid", "Buying cost per system")}</span><b>${inr(t.cost)}</b></div>
    <div><span>${L("Ek system ka bechne ka rate", "Selling price per system")}</span><b>${inr(t.sell)}</b></div>
    <div><span>${L("Ek system pe kamai", "Profit per system")}</span><b class="pcb-pro">${inr(t.profit)}</b></div>
    <div><span>× ${ST.qty} ${L("system", ST.qty > 1 ? "systems" : "system")} + GST 18%</span><span>${inr(t.gst)} GST</span></div>
    <div class="pcb-tot"><span>${L("Customer ka total", "Customer total")}</span><b>${inr(t.total)}</b></div>
    <div class="mu">${L(`Kul kamai (${ST.qty} system): ${inr(t.profit * ST.qty)}`, `Total profit (${ST.qty} system${ST.qty > 1 ? "s" : ""}): ${inr(t.profit * ST.qty)}`)}</div>`;
}
// every part its own line, at the selling rate; the cost + margin go in the internal note (the customer never sees it)
function makeQuote() {
  if (checks().some((x) => x[0] === "bad")) return toast(L("Pehle ❌ wali problem theek karo", "Fix the ❌ problems first"), true);
  const u = USES.find((x) => x[0] === ST.use), t = totals();
  const items = CATS.filter(([c]) => part(c).id !== "none").map(([c, l]) => ({
    desc: part(c).n, details: T(l), hsn: HSN[c] || "", unit: "Nos", qty: ST.qty, price: sellOf(c), tax: 18,
  }));
  const note = L(`PC Builder · ${T(u[2])} · kharid ${inr(t.cost)} / system · margin ${ST.margin}% · kamai ${inr(t.profit)} / system`,
    `PC Builder · ${T(u[2])} · cost ${inr(t.cost)} / system · margin ${ST.margin}% · profit ${inr(t.profit)} / system`);
  const vs = CATS.filter(([c]) => part(c).id !== "none" && ST.cost[c]?.id === part(c).id && ST.cost[c].vn).map(([c, l]) => `${enOf(l)}: ${ST.cost[c].vn} ${inr(ST.cost[c].v)}`);
  const full = (note + (RQ.ask ? ` · ${L("rate request", "rate request")} #${RQ.ask.id}` : "") + (vs.length ? `\n${L("Vendor", "Vendors")}: ${vs.join(" · ")}` : "")).slice(0, 3000);
  // our buying rate + vendor per part → saved with the quotation (privately) → the OBF fills them in
  const _costs = CATS.filter(([c]) => part(c).id !== "none" && costOf(c) > 0).map(([c]) => {
    const o = ST.cost[c], own = o?.id === part(c).id;
    return { desc: part(c).n, cost: costOf(c), vendor: own && o.vn ? o.vn : "" };
  });
  HOOK.newQuote({ to_party: {}, items, note_internal: full, _costs });
  toast(L("📄 Quotation khuli — customer chuno aur Save karo", "📄 The quotation is open — pick the customer and press Save"));
}

