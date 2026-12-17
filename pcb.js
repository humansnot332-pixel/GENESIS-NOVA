// =====================================================================
//  pcb.js · PC Builder: an assembled desktop in 1 minute
//   1. what the customer will use it for + budget → the CRM picks the parts
//   2. parts table: change any part, put in our real buying rate (cost)
//   3. compatibility check (socket, DDR, slots, PSU watts, GPU / cooler / board fit, UPS…)
//   4. margin → selling rate → "📄 Make the quotation": every part its own line in the normal quotation editor
//   Step 2 (later): vendor rates side by side + paste a vendor's WhatsApp reply.
// =====================================================================
import { h, inr, toast, L, HOOK } from "./core.js";
import { P, CATS, NOT_SYSTEM, USES } from "./pcparts.js";

const T = (s) => { const [hi, en] = String(s).split("|"); return L(hi, en ?? hi); };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const KEY = "crm_pcb";
// HSN per part (editable in the quotation)
const HSN = { cpu: "8542", mb: "8473", ram: "8473", ssd: "8523", hdd: "8471", gpu: "8473", psu: "8504", cab: "8473", cool: "8414", os: "8523", sw: "997331", mon: "8528", kbm: "8471", ups: "8504", acc: "8471" };

let ST = null;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch { /* ignore */ } };
const part = (c) => P[c].find((x) => x.id === ST.build[c]) || P[c][0];
// our buying rate for the picked part: what was typed in, else the reference market rate
const costOf = (c, p = part(c)) => { const o = ST.cost[c]; return o && o.id === p.id ? o.v : p.p || 0; };
const sellOf = (c) => { const x = costOf(c); return x ? Math.round(x * (1 + ST.margin / 100) / 10) * 10 : 0; };
const sysCost = () => CATS.filter(([c]) => !NOT_SYSTEM.includes(c)).reduce((a, [c]) => a + costOf(c), 0);

function fresh() {
  const u = USES.find((x) => x[0] === "cad2d");
  return { use: u[0], build: { ...u[5] }, cost: {}, qty: 1, margin: 12, budget: 70000 };
}

// keep the obvious pairs right (board ↔ CPU socket, RAM ↔ board, board ↔ cabinet) after an automatic change
function fixUp() {
  const b = ST.build, cpu = part("cpu");
  if (part("mb").sock !== cpu.sock) { const ff = part("mb").ff; b.mb = (P.mb.find((m) => m.sock === cpu.sock && m.ram === part("ram").type && m.ff === ff && m.slots === 4) || P.mb.find((m) => m.sock === cpu.sock && m.ram === part("ram").type) || P.mb.find((m) => m.sock === cpu.sock)).id; }
  const mb = part("mb");
  if (part("ram").type !== mb.ram) { const r = part("ram"); b.ram = (P.ram.filter((x) => x.type === mb.ram).sort((x, y) => Math.abs(x.gb - r.gb) - Math.abs(y.gb - r.gb) || Math.abs(x.sticks - r.sticks) - Math.abs(y.sticks - r.sticks))[0] || P.ram[0]).id; }
  if (!part("cab").ff.includes(part("mb").ff)) b.cab = (P.cab.find((x) => x.ff.includes(part("mb").ff) && x.gpuMax >= (part("gpu").len || 0)) || part("cab")).id;
}
// the use's build, stepped down (same kind of part) until it fits the budget
function autoBuild() {
  const u = USES.find((x) => x[0] === ST.use); ST.build = { ...u[5] };
  const same = { gpu: (a, b) => a.g === b.g, ram: (a, b) => a.type === b.type && a.gb >= u[4].ram, cpu: (a, b) => a.sock === b.sock && (a.igpu || ST.build.gpu !== "none"), ssd: (a, b) => !!a.sata === !!b.sata, hdd: () => true,
    mb: (a, b) => a.sock === b.sock && a.ram === b.ram && a.slots >= part("ram").sticks && part("cab").ff.includes(a.ff) };
  const down = (c) => { const cur = part(c); if (!cur.p) return false; const cands = P[c].filter((x) => (c === "hdd" || x.p > 0) && costOf(c, x) < costOf(c, cur) && same[c](x, cur)).sort((a, b) => costOf(c, b) - costOf(c, a)); if (cands.length) { ST.build[c] = cands[0].id; return true; } return false; };
  let guard = 0;
  while (sysCost() > ST.budget && guard++ < 60) { if (!down("hdd") && !down("gpu") && !down("ssd") && !down("ram") && !down("cpu") && !down("mb")) break; fixUp(); }
  fixUp();
  const over = sysCost() - ST.budget, nm = T(u[2]);
  toast(over > 0 ? L(`⚠️ ${nm} ka sabse sasta theek build bhi ${inr(sysCost())} ka hai — budget ${inr(over)} kam pad raha`, `⚠️ The cheapest sensible ${nm} build is ${inr(sysCost())} — ${inr(over)} over budget`)
    : L(`⚡ ${nm} ke liye build ready (${inr(sysCost())})`, `⚡ Build ready for ${nm} (${inr(sysCost())})`), over > 0);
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

// ---------------------------------------------------------------- the page
export function viewPCB(el) {
  ST ||= { ...fresh(), ...(load() || {}) };
  if (!USES.some((x) => x[0] === ST.use)) ST = fresh();
  CATS.forEach(([c]) => { if (!P[c].some((x) => x.id === ST.build[c])) ST.build[c] = P[c][0].id; });
  el.innerHTML = `<div class="pcb">
    <div class="card sec"><div class="card-h"><h3>🖥 ${L("1 · Customer ko kis kaam ke liye chahiye?", "1 · What will the customer use it for?")}</h3></div>
      <div class="card-b"><div class="pcb-uses" id="pcbUses"></div>
        <div class="pcb-row">
          <label class="pcb-f"><span>${L("Budget (ek system, bina monitor / UPS / software)", "Budget (one system, without monitor / UPS / software)")}</span>
            <span class="pcb-rng"><input type="range" id="pcbBud" min="25000" max="500000" step="5000" value="${ST.budget}" aria-label="Budget"><b id="pcbBudV"></b></span></label>
          <label class="pcb-f"><span>${L("Kitne system", "How many systems")}</span><input class="input" type="number" id="pcbQty" min="1" max="500" value="${ST.qty}" style="width:90px"></label>
          <span style="flex:1"></span>
          <button class="btn" id="pcbReset">${L("Naya build", "New build")}</button>
          <button class="btn primary" id="pcbAuto">⚡ ${L("Auto build banao", "Make the build")}</button></div></div></div>
    <div class="pcb-grid">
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
  drawUses(el); drawAll(el);
  $("#pcbBud", el).addEventListener("input", (e) => { ST.budget = +e.target.value; $("#pcbBudV", el).textContent = inr(ST.budget); save(); });
  $("#pcbBudV", el).textContent = inr(ST.budget);
  $("#pcbQty", el).addEventListener("input", (e) => { ST.qty = Math.max(1, Math.min(500, Math.round(+e.target.value) || 1)); save(); drawMoney(el); });
  $("#pcbMg", el).addEventListener("input", (e) => { ST.margin = +e.target.value; save(); drawParts(el); drawMoney(el); });
  $("#pcbAuto", el).addEventListener("click", () => { autoBuild(); save(); drawAll(el); });
  $("#pcbReset", el).addEventListener("click", () => { ST = fresh(); save(); viewPCB(el); });
  $("#pcbQuote", el).addEventListener("click", () => makeQuote());
}
function drawUses(el) {
  const box = $("#pcbUses", el);
  box.innerHTML = USES.map(([k, i, a, b]) => `<button type="button" class="pcb-use ${ST.use === k ? "on" : ""}" data-use="${k}" aria-pressed="${ST.use === k}"><i>${i}</i><b>${h(T(a))}</b><span>${h(T(b))}</span></button>`).join("");
  $$("[data-use]", box).forEach((b) => b.addEventListener("click", () => { ST.use = b.dataset.use; autoBuild(); save(); drawUses(el); drawAll(el); }));
}
function drawAll(el) { drawParts(el); drawChecks(el); drawMoney(el); }
function drawParts(el) {
  const t = $("#pcbParts", el); if (!t) return;
  t.innerHTML = `<thead><tr><th>${L("Part", "Part")}</th><th>${L("Model", "Model")}</th><th class="num">${L("Kharid rate", "Buying rate")}</th><th class="num">${L("Bechne ka rate", "Selling rate")}</th></tr></thead><tbody>` +
    CATS.map(([c, l]) => {
      const p = part(c), cost = costOf(c), own = ST.cost[c]?.id === p.id;
      let og = "", opts = "";
      P[c].forEach((x) => { if (x.g !== og) { opts += (og ? "</optgroup>" : "") + (x.g ? `<optgroup label="${h(x.g)}">` : ""); og = x.g; } opts += `<option value="${h(x.id)}" ${x.id === p.id ? "selected" : ""}>${h(x.n)}${x.p ? " · " + inr(costOf(c, x)) : ""}</option>`; });
      if (og) opts += "</optgroup>";
      return `<tr class="${p.id === "none" ? "pcb-off" : ""}"><td class="pcb-cat">${h(T(l))}${NOT_SYSTEM.includes(c) ? `<small>${L("alag", "add-on")}</small>` : ""}</td>
        <td><select class="input pcb-sel" data-part="${c}" aria-label="${h(T(l))}">${opts}</select></td>
        <td class="num">${p.id === "none" ? "—" : `<input class="input pcb-cost ${own ? "own" : ""}" type="number" min="0" step="50" inputmode="numeric" data-cost="${c}" value="${cost || ""}" aria-label="${h(T(l))} — ${h(L("kharid rate", "buying rate"))}" title="${h(own ? L("Aapka daala rate", "Your rate") : L("Market ka andaaza — vendor ka rate daalo", "Market estimate — type the vendor's rate"))}">`}</td>
        <td class="num"><b>${cost ? inr(sellOf(c)) : "—"}</b></td></tr>`;
    }).join("") + "</tbody>";
  $$("[data-part]", t).forEach((s) => s.addEventListener("change", () => { ST.build[s.dataset.part] = s.value; save(); drawAll(el); }));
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
  HOOK.newQuote({ to_party: {}, items, note_internal: note });
  toast(L("📄 Quotation khuli — customer chuno aur Save karo", "📄 The quotation is open — pick the customer and press Save"));
}

