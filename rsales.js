// =====================================================================
//  📈 Reports → Sales: team-wise, salesperson-wise, product-wise, month-wise
//   Sales = WON quotations without GST, line by line (same rule as the Sales page).
//   One server call (sales_report, migration 172); database rules decide what each person sees.
// =====================================================================
import { sb, S, h, inr, inrShort, num, isMgr, download, toCSV, userName } from "./core.js";
import { L } from "./i18n.js";

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const MON = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const fyName = (y) => `FY ${String(y).slice(2)}-${String(y + 1).slice(2)}`;
const CATS = ["Autodesk", "Other software", "Hardware", "Services & AMC", "Other"];
const title = (s) => String(s || "").replace(/\b\w/g, (c) => c.toUpperCase());

function periods() {
  const now = new Date(), y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const qs = new Date(now.getFullYear(), now.getMonth() - (now.getMonth() % 3), 1);   // Apr / Jul / Oct / Jan
  const ago = new Date(now); ago.setFullYear(now.getFullYear() - 1); ago.setDate(ago.getDate() + 1);
  return [
    ["fy", fyName(y), `${y}-04-01`, iso(now)],
    ["lfy", fyName(y - 1), `${y - 1}-04-01`, `${y}-03-31`],
    ["q", L("Is quarter", "This quarter"), iso(qs), iso(now)],
    ["m", L("Is mahine", "This month"), iso(new Date(now.getFullYear(), now.getMonth(), 1)), iso(now)],
    ["lm", L("Pichhla mahina", "Last month"), iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)), iso(new Date(now.getFullYear(), now.getMonth(), 0))],
    ["12m", L("12 mahine", "12 months"), iso(ago), iso(now)],
    ["all", L("Sab time", "All time"), "", ""],
  ];
}
const F = { p: localStorage.getItem("gn.rs.p") || "fy", cat: "", vs: 1, tbl: {} };
const CACHE = new Map(), TTL = 3 * 60e3;
async function fetchReport(from, to) {
  const key = from + "|" + to, hit = CACHE.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const p = Promise.resolve(sb.rpc("sales_report", { p_from: from || null, p_to: to || null })).then((r) => { if (r.error) { CACHE.delete(key); throw r.error; } return r.data; });
  CACHE.set(key, { p, at: Date.now() }); p.catch(() => {});
  return p;
}
export const salesReportReset = () => CACHE.clear();

// ▲ 12% / ▼ 8% — arrow + text, so the colour is never the only signal
function delta(now, before) {
  if (before == null) return "";
  if (!+before) return now > 0 ? `<span class="rs-d up">▲ ${L("naya", "new")}</span>` : `<span class="rs-d">—</span>`;
  const p = ((now - before) / Math.abs(before)) * 100, r = Math.abs(p) >= 100 ? Math.round(p) : p.toFixed(1);
  return `<span class="rs-d ${p > 0.05 ? "up" : p < -0.05 ? "dn" : ""}">${p > 0.05 ? "▲" : p < -0.05 ? "▼" : "•"} ${Math.abs(r)}%</span>`;
}
const share = (v, t) => (t ? ((v / t) * 100).toFixed(1) : "0.0") + "%";
const tblBtn = (k) => `<button class="btn ghost sm rs-tt" data-tt="${k}" aria-pressed="${!!F.tbl[k]}">${F.tbl[k] ? L("📊 Chart", "📊 Chart") : L("📋 Table", "📋 Table")}</button>`;

// ---- month-wise: this FY vs an earlier FY, one pair of bars per month ----------------------------
function monthPairs(months, fy0, back) {
  const by = new Map((months || []).map((m) => [m.m, +m.amt || 0])), y = +fy0.slice(0, 4), cur = iso(new Date()).slice(0, 7);
  return MON.map((l, i) => {
    const mm = (yy) => { const d = new Date(yy, 3 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
    const a = mm(y), b = mm(y - back);
    return { l, a: a > cur ? null : by.get(a) || 0, b: by.get(b) || 0, now: a === cur };
  });
}
function pairChart(rows, la, lb, width = 640) {
  const W = Math.max(340, Math.min(1500, Math.round(width))), H = W < 600 ? 220 : 250, pb = 24, pt = 18, max = Math.max(1, ...rows.map((r) => Math.max(r.a || 0, r.b)));
  const raw = max / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) || 10 * mag;
  const top = Math.ceil(max / step) * step, ticks = [...Array(Math.round(top / step) + 1)].map((_, i) => i * step);
  const pl = Math.max(30, Math.ceil(Math.max(...ticks.map((t) => inrShort(t).length)) * 6.3) + 10);
  const bw = (W - pl) / rows.length, w = Math.min(24, (bw - 12) / 2), y = (v) => pt + (H - pt - pb) * (1 - v / top);
  const bar = (x, v, cls) => { const yy = y(v), hh = Math.max(0, H - pb - yy), r = Math.min(4, w / 2, hh); return hh > 0 ? `<path class="${cls}" d="M${x},${H - pb} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + w - r} Q${x + w},${yy} ${x + w},${yy + r} V${H - pb} Z"/>` : ""; };
  return `<div class="chart rs-pair" role="img" aria-label="${h(la)} vs ${h(lb)}"><svg viewBox="0 0 ${W} ${H}">
    <g class="grid">${ticks.map((t) => `<line x1="${pl}" x2="${W}" y1="${y(t)}" y2="${y(t)}"/>`).join("")}</g>
    <g class="axis">${ticks.map((t) => `<text x="${pl - 6}" y="${y(t) + 4}" text-anchor="end">${h(inrShort(t))}</text>`).join("")}
      ${rows.map((r, i) => `<text x="${pl + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle" class="${r.now ? "today" : ""}">${r.l}</text>`).join("")}</g>
    ${rows.map((r, i) => {
      const cx = pl + i * bw + bw / 2, tip = `${r.l} · ${la}: ${r.a == null ? L("abhi baaki", "not yet") : inr(r.a)} · ${lb}: ${inr(r.b)}`;
      return `<g class="col" tabindex="0" data-tv="${h(r.a == null ? "—" : inrShort(r.a))} vs ${h(inrShort(r.b))}" data-tip="${h(tip)}"><rect class="hit" x="${pl + i * bw}" y="${pt - 14}" width="${bw}" height="${H - pt - pb + 14}"/>
        ${bar(cx - w - 1, r.b, "bar rs-prev")}${r.a == null ? "" : bar(cx + 1, r.a, "bar rs-cur")}</g>`;
    }).join("")}
  </svg></div>`;
}

// ---- product families: one bar per family, split new | renewal ----------------------------------
function famBars(rows, total) {
  const max = Math.max(1, ...rows.map((r) => +r.amt));
  return rows.map((r) => {
    const nw = (+r.amt - +r.renew) / max * 100, rn = +r.renew / max * 100;
    return `<div class="rs-fb" title="${h(r.fam)}: ${h(inr(r.amt))} · ${L("Naya", "New")} ${h(inr(+r.amt - +r.renew))} · ${L("Renewal", "Renewal")} ${h(inr(r.renew))} · ${num(r.n)} ${L("deals", "deals")}">
      <span class="l">${h(r.fam)}<em>${h(r.cat)}</em></span>
      <span class="trk">${nw > 0 ? `<i class="nw" style="width:${nw}%"></i>` : ""}${rn > 0 ? `<i class="rn" style="width:${rn}%"></i>` : ""}</span>
      <span class="n">${h(inrShort(r.amt))}<em>${share(+r.amt, total)}</em></span></div>`;
  }).join("") || `<div class="empty">${L("Is period mein koi sale nahi", "No sales in this period")}</div>`;
}

// ---- who sold it: people → teams ------------------------------------------------------------------
function teamsOf(people) {
  const FORMER = L("Purane log (ERP)", "Former staff (ERP)"), NOTEAM = L("Team nahi di", "No team");
  const ppl = (people || []).map((p) => {
    const crm = p.uid && S.teamById.get(p.uid);
    const name = crm ? crm.full_name : p.uid ? userName(p.uid) : title(p.erp || L("Pata nahi", "Unknown"));
    const team = p.uid && p.active !== false ? (p.team_id ? S.teamsById?.get(p.team_id)?.name || `Team ${p.team_id}` : NOTEAM) : FORMER;
    return { ...p, name, team, amt: +p.amt, former: team === FORMER };
  });
  const m = new Map();
  ppl.forEach((p) => { const t = m.get(p.team) || { team: p.team, amt: 0, n: 0, people: [] }; t.amt += p.amt; t.n += +p.n; t.people.push(p); m.set(p.team, t); });
  return [...m.values()].sort((a, b) => (a.team === FORMER) - (b.team === FORMER) || b.amt - a.amt);
}

export async function viewSalesReport(el, { openLead } = {}) {
  const P = periods(), per = P.find((p) => p[0] === F.p) || P[0], [, plabel, from, to] = per;
  el.classList.add("rs-busy");
  const d = await fetchReport(from, to);
  el.classList.remove("rs-busy");
  const t = d?.total || { amt: 0, n: 0, cust: 0 }, tot = +t.amt;
  const fy0 = d?.fy_start || `${new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1}-04-01`, fyY = +fy0.slice(0, 4);
  const pairs = monthPairs(d?.months, fy0, F.vs), la = fyName(fyY), lb = fyName(fyY - F.vs);
  const ytdA = pairs.reduce((s, r) => s + (r.a || 0), 0), ytdB = pairs.reduce((s, r) => s + (r.a == null ? 0 : r.b), 0);
  const best = pairs.filter((r) => r.a != null).sort((a, b) => b.a - a.a)[0];
  const teams = teamsOf(d?.people), mgr = isMgr();
  const medal = new Map(teams.flatMap((x) => x.people).filter((p) => p.amt > 0).sort((a, b) => b.amt - a.amt).slice(0, 3).map((p, i) => [p, ["🥇", "🥈", "🥉"][i]]));
  const famAll = d?.families || [], catTot = CATS.map((c) => ({ c, v: famAll.filter((f) => f.cat === c).reduce((s, f) => s + +f.amt, 0) })).filter((x) => x.v > 0);
  const fams = famAll.filter((f) => !F.cat || f.cat === F.cat), famTop = fams.slice(0, 12), famRest = fams.slice(12);
  if (famRest.length) famTop.push({ fam: L(`Baaki ${famRest.length}`, `${famRest.length} more`), cat: "", amt: famRest.reduce((s, f) => s + +f.amt, 0), renew: famRest.reduce((s, f) => s + +f.renew, 0), n: famRest.reduce((s, f) => s + +f.n, 0) });
  const famTot = fams.reduce((s, f) => s + +f.amt, 0), renTot = fams.reduce((s, f) => s + +f.renew, 0);
  const noTeam = teams.find((x) => x.team === L("Team nahi di", "No team"));

  el.innerHTML = `
    <div class="toolbar rs-bar"><div class="seg" role="tablist" aria-label="Period">${P.map(([k, l]) => `<button class="seg-b ${F.p === k ? "on" : ""}" role="tab" aria-selected="${F.p === k}" data-rp="${k}">${h(l)}</button>`).join("")}</div>
      <span class="sp" style="flex:1"></span><button class="btn" id="rsExp">⬇ Export</button></div>
    <div class="kpis rs-kpis">
      <div class="card kpi"><div class="l">${L("Sales", "Sales")} · ${h(plabel)}</div><div class="v">${h(inrShort(tot))}</div><div class="s">${L("bina GST", "without GST")} ${d?.prev != null ? `· ${delta(tot, d.prev)} ${L("pichhle period se", "vs previous period")}` : ""}</div></div>
      <div class="card kpi"><div class="l">${L("Pichhle saal isi period se", "vs same period last year")}</div><div class="v">${d?.ly != null ? delta(tot, d.ly) : "—"}</div><div class="s">${d?.ly != null ? L("tab", "then") + " " + h(inrShort(d.ly)) : L("Sab time chuna hai", "All time selected")}</div></div>
      <div class="card kpi"><div class="l">${L("Deals jeete", "Deals won")}</div><div class="v">${num(t.n)}</div><div class="s">${num(t.cust)} ${L("customers", "customers")}</div></div>
      <div class="card kpi"><div class="l">${L("Average deal", "Average deal")}</div><div class="v">${h(inrShort(t.n ? tot / t.n : 0))}</div><div class="s">${L("ek deal ka", "per deal")}</div></div>
      <div class="card kpi"><div class="l">${L("Renewal ka hissa", "Renewal share")}</div><div class="v">${share(famAll.reduce((s, f) => s + +f.renew, 0), tot)}</div><div class="s">${L("baaki naya business", "rest is new business")}</div></div>
    </div>

    <div class="card"><div class="card-h"><h3>📅 ${L("Month-wise compare", "Month-wise compare")}</h3><span class="sp"></span>
        <span class="rs-leg"><i class="cur"></i>${h(la)}</span><span class="rs-leg"><i class="prev"></i><select id="rsVs" class="rs-vs" aria-label="${L("Kis saal se compare", "Compare with")}">${[1, 2].map((k) => `<option value="${k}" ${F.vs === k ? "selected" : ""}>${fyName(fyY - k)}</option>`).join("")}</select></span>${tblBtn("mo")}</div>
      <div class="card-b">
        <div class="rs-sum">${L("Saal abhi tak", "Year to date")}: <b>${h(inr(ytdA))}</b> vs <b>${h(inr(ytdB))}</b> ${L("pichhle saal ke isi mahinon mein", "in the same months last year")} ${delta(ytdA, ytdB)}${best && best.a > 0 ? ` · ${L("Sabse achha mahina", "Best month")}: <b>${best.l}</b> (${h(inrShort(best.a))})` : ""}</div>
        ${F.tbl.mo ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L("Mahina", "Month")}</th><th class="num">${h(la)}</th><th class="num">${h(lb)}</th><th class="num">${L("Badlaav", "Change")}</th></tr></thead><tbody>
          ${pairs.map((r) => `<tr style="cursor:default"><td>${r.l}</td><td class="num">${r.a == null ? "—" : h(inr(r.a))}</td><td class="num">${h(inr(r.b))}</td><td class="num">${r.a == null ? "" : delta(r.a, r.b)}</td></tr>`).join("")}
          <tr class="rs-totr"><td>${L("Saal abhi tak", "Year to date")}</td><td class="num">${h(inr(ytdA))}</td><td class="num">${h(inr(ytdB))}</td><td class="num">${delta(ytdA, ytdB)}</td></tr></tbody></table></div>` : pairChart(pairs, la, lb, (el.clientWidth || 700) - 34)}
      </div></div>

    <div class="cols sec rs-cols">
      <div class="card"><div class="card-h"><h3>👥 ${mgr ? L("Team-wise sales", "Team-wise sales") : L("Meri sales", "My sales")}</h3><span class="sp"></span><span class="mu rs-tot">${h(inr(tot))}</span></div>
        <div class="tbl-wrap"><table class="tbl rs-ppl"><thead><tr><th>${L("Team / Naam", "Team / Name")}</th><th class="num">${L("Deals", "Deals")}</th><th class="num">${L("Sales", "Sales")}</th><th class="num">${L("Hissa", "Share")}</th><th class="rs-shbar"></th></tr></thead><tbody>
          ${teams.map((tm, ti) => `<tr class="rs-team" data-tg="${ti}"><td><span class="rs-car">▾</span> <b>${h(tm.team)}</b> <span class="mu">· ${tm.people.length}</span></td><td class="num">${num(tm.n)}</td><td class="num"><b>${h(inr(tm.amt))}</b></td><td class="num">${share(tm.amt, tot)}</td><td class="rs-shbar"><span class="trk"><i style="width:${tot ? (tm.amt / tot) * 100 : 0}%"></i></span></td></tr>
            ${tm.people.sort((a, b) => b.amt - a.amt).map((p) => `<tr class="rs-p" data-tp="${ti}" style="cursor:default"><td>${medal.get(p) || "<span class=rs-dot></span>"} ${h(p.name)}${p.former ? ` <span class="rs-tag">ERP</span>` : ""}</td><td class="num">${num(p.n)}</td><td class="num">${h(inr(p.amt))}</td><td class="num">${share(p.amt, tot)}</td><td class="rs-shbar"><span class="trk"><i class="p" style="width:${tot ? (p.amt / tot) * 100 : 0}%"></i></span></td></tr>`).join("")}`).join("") || `<tr><td colspan="5" class="empty">${L("Is period mein koi sale nahi", "No sales in this period")}</td></tr>`}
        </tbody></table></div>
        ${mgr && noTeam ? `<div class="rs-note">💡 ${L(`${noTeam.people.length} logon ki team set nahi hai. Team page pe team do, tab team-wise sahi dikhega.`, `${noTeam.people.length} people have no team. Set their team on the Team page to see them under it.`)}</div>` : ""}
      </div>
      <div class="card"><div class="card-h"><h3>🏆 ${L("Top 10 customers", "Top 10 customers")}</h3></div>
        <div class="tbl-wrap"><table class="tbl"><tbody>
          ${(d?.customers || []).map((c, i) => `<tr ${c.lead_id ? `data-rl="${c.lead_id}"` : `style="cursor:default"`}><td class="mu" style="width:22px">${i + 1}</td><td class="co">${h(c.name)}</td><td class="num">${h(inrShort(c.amt))}</td></tr>`).join("") || `<tr><td class="empty">—</td></tr>`}
        </tbody></table></div></div>
    </div>

    <div class="card sec"><div class="card-h"><h3>📦 ${L("Product-wise sales", "Product-wise sales")}</h3><span class="sp"></span>
        <span class="rs-leg"><i class="nw"></i>${L("Naya", "New")}</span><span class="rs-leg"><i class="rn"></i>Renewal</span>${tblBtn("pr")}</div>
      <div class="card-b">
        <div class="chips rs-cats"><button class="chip ${F.cat ? "" : "on"}" data-rc="">${L("Sab", "All")} · ${h(inrShort(tot))}</button>${catTot.map((x) => `<button class="chip ${F.cat === x.c ? "on" : ""}" data-rc="${h(x.c)}">${h(x.c)} · ${h(inrShort(x.v))} <span class="rs-pc">${share(x.v, tot)}</span></button>`).join("")}</div>
        <div class="rs-sum">${h(F.cat || L("Sab products", "All products"))}: <b>${h(inr(famTot))}</b> · ${L("Naya", "New")} ${share(famTot - renTot, famTot)} · Renewal ${share(renTot, famTot)}</div>
        ${F.tbl.pr ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>${L("Product", "Product")}</th><th>${L("Category", "Category")}</th><th class="num">${L("Deals", "Deals")}</th><th class="num">${L("Naya", "New")}</th><th class="num">Renewal</th><th class="num">${L("Total", "Total")}</th><th class="num">${L("Hissa", "Share")}</th></tr></thead><tbody>
          ${fams.map((f) => `<tr style="cursor:default"><td>${h(f.fam)}</td><td class="mu">${h(f.cat)}</td><td class="num">${num(f.n)}</td><td class="num">${h(inr(+f.amt - +f.renew))}</td><td class="num">${h(inr(f.renew))}</td><td class="num"><b>${h(inr(f.amt))}</b></td><td class="num">${share(+f.amt, famTot)}</td></tr>`).join("")}</tbody></table></div>` : famBars(famTop, famTot)}
      </div></div>
    <p class="mu rs-foot">${L("Sales = jeeti hui quotations, bina GST, quotation ki date se. Purani ERP sales mein salesperson ka naam ERP se liya gaya hai.", "Sales = won quotations, without GST, by quotation date. For old ERP sales the salesperson's name comes from the ERP.")}</p>`;

  const again = () => viewSalesReport(el, { openLead });
  $$("[data-rp]", el).forEach((b) => b.onclick = () => { F.p = b.dataset.rp; localStorage.setItem("gn.rs.p", F.p); again(); });
  $$("[data-rc]", el).forEach((b) => b.onclick = () => { F.cat = b.dataset.rc; again(); });
  $$("[data-tt]", el).forEach((b) => b.onclick = () => { F.tbl[b.dataset.tt] = !F.tbl[b.dataset.tt]; again(); });
  $("#rsVs", el).onchange = (e) => { F.vs = +e.target.value; again(); };
  $$("[data-tg]", el).forEach((tr) => tr.onclick = () => { const shut = tr.classList.toggle("shut"); $$(`[data-tp="${tr.dataset.tg}"]`, el).forEach((x) => x.hidden = shut); });
  $$("[data-rl]", el).forEach((tr) => tr.onclick = () => openLead?.(+tr.dataset.rl));
  $("#rsExp", el).onclick = () => {
    const rows = [
      ...teams.flatMap((tm) => tm.people.map((p) => ({ s: "Salesperson", a: tm.team, b: p.name, n: p.n, amt: p.amt }))),
      ...famAll.map((f) => ({ s: "Product", a: f.cat, b: f.fam, n: f.n, amt: f.amt, ren: f.renew })),
      ...pairs.map((r) => ({ s: "Month", a: r.l, b: `${la} vs ${lb}`, amt: r.a ?? "", prev: r.b })),
    ];
    download(`sales-report-${from || "start"}-to-${to || "today"}.csv`, toCSV(rows, [["s", "Section"], ["a", "Team / Category / Month"], ["b", "Name / Product"], ["n", "Deals"], ["amt", "Sales (no GST)"], ["ren", "Renewal part"], ["prev", "Compared year"]]));
  };
}
