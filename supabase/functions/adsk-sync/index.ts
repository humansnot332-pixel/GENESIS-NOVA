// =====================================================================
//  adsk-sync — Autodesk Partner WebServices → adsk_subs (never Renewals)
//
//  Every 15 min from pg_cron (x-cron-secret), or from an Admin in Automation → Autodesk:
//    · an export already asked for → is it ready? → download, unlock (aes-256-cbc / sha512 with the
//      password Autodesk gave), unzip, read the CSV, keep the rows in adsk_subs
//    · else, once a day (or when an Admin presses Sync now) → ask Autodesk for a new
//      ExportSubscriptions file, one per partner CSN
//    · then adsk_match() ties each subscription to its CRM customer (Autodesk health page)
//    · { action: "test" } → only checks that the keys give a token
//  Environment (stg / live), partner CSNs and the callback URL: settings 'autodesk'.
//  Keys: Supabase secrets ADSK_STG_CLIENT_ID / _SECRET and ADSK_LIVE_CLIENT_ID / _SECRET.
//  Renewals change only when an Admin / Manager imports from the preview in the CRM.
// =====================================================================
import { admin, cors, getCaller, json, verifySecret } from "./_shared/util.ts";
import { hmac, openExport, parseCsv, subsRows } from "./lib.ts";

const HOST = { stg: "https://enterprise-api-stg.autodesk.com", live: "https://enterprise-api.autodesk.com" } as const;
type Env = keyof typeof HOST;
const SINCE = "2015-01-01";                   // every subscription that started since then (Autodesk needs a start filter)
const now = () => new Date().toISOString();
const ts = () => Math.floor(Date.now() / 1000).toString();
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
type Cfg = Record<string, unknown> & { env?: string; csn?: string; csns?: string[] };
type Run = { id: number; env: string; csn: string; export_id: string; pw: string; started_at: string };

const keysOf = (env: Env) => {
  const p = env === "live" ? "ADSK_LIVE" : "ADSK_STG";
  return { p, ci: (Deno.env.get(p + "_CLIENT_ID") || "").trim(), cs: (Deno.env.get(p + "_CLIENT_SECRET") || "").trim() };
};

async function why(r: Response) {
  const t = await r.text().catch(() => "");
  try { const j = JSON.parse(t), e = j.errors?.[0] || j.error || j; return `HTTP ${r.status}${e.code ? " · " + e.code : ""}${e.message || e.Error ? " · " + (e.message || e.Error) : ""}`; }
  catch { return `HTTP ${r.status} ${t.slice(0, 150)}`; }
}

async function connect(env: Env, cfg: Cfg) {
  const { p, ci, cs } = keysOf(env);
  if (!ci || !cs) throw new Error(`Autodesk ${env.toUpperCase()} keys are not in Supabase secrets (${p}_CLIENT_ID / ${p}_CLIENT_SECRET)`);
  const cb = String(cfg[env + "_callback"] || "test.com"), t = ts();
  const r = await fetch(HOST[env] + "/v2/oauth/generateaccesstoken?grant_type=client_credentials", {
    method: "POST", signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Basic " + btoa(ci + ":" + cs), timestamp: t, signature: await hmac(cs, cb + ci + t) },
  });
  if (!r.ok) throw new Error("Autodesk login failed: " + await why(r));
  const tok = String((await r.json().catch(() => ({}))).access_token || "");
  if (!tok) throw new Error("Autodesk login gave no token");
  return async (method: string, path: string, csn: string, body?: unknown) => {
    const t2 = ts();
    return fetch(HOST[env] + path, {
      method, redirect: "manual", signal: AbortSignal.timeout(30000), body: body === undefined ? undefined : JSON.stringify(body),
      headers: { Authorization: "Bearer " + tok, CSN: csn, timestamp: t2, signature: await hmac(cs, cb + tok + t2), "Content-Type": "application/json", Accept: "application/json" },
    });
  };
}
type Call = Awaited<ReturnType<typeof connect>>;

async function log(status: "ok" | "error", line: string) {
  await admin.from("ingest_runs").insert({ trigger: "autodesk", status, finished_at: now(), leads_added: 0, rfqs_added: 0, log: [line] });
}
async function failRun(id: number, env: string, csn: string, msg: string) {
  await admin.from("adsk_runs").update({ status: "error", finished_at: now(), error: msg.slice(0, 1000), pw: null }).eq("id", id);
  await log("error", `🅰️ Autodesk ${env} (CSN ${csn}): ${msg}`);
}

async function poll(call: Call, env: Env, run: Run) {
  try {
    const r = await call("GET", `/v2/export/subscriptions/${encodeURIComponent(run.export_id)}`, run.csn);
    if (r.status === 303 || r.status === 302) {
      const loc = r.headers.get("location") || ""; await r.body?.cancel();
      if (!/^https:\/\/[a-z0-9.-]+\.amazonaws\.com\//.test(loc)) throw new Error("Autodesk sent an unexpected download link");
      const f = await fetch(loc, { signal: AbortSignal.timeout(90000) });
      if (!f.ok) throw new Error("Download failed: HTTP " + f.status);
      const csv = await openExport(new Uint8Array(await f.arrayBuffer()), run.pw);
      const seen = now(), rows = subsRows(csv, env, run.csn, run.id, seen);
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await admin.from("adsk_subs").upsert(rows.slice(i, i + 500), { onConflict: "env,sub_id" });
        if (error) throw new Error("Saving rows: " + error.message);
      }
      await admin.from("adsk_runs").update({ status: "done", finished_at: seen, rows: rows.length, pw: null, error: null }).eq("id", run.id);
      await log("ok", `🅰️ Autodesk ${env}: ${rows.length} subscriptions received (CSN ${run.csn})`);
      await admin.rpc("adsk_match", { p_env: env });            // tie the subscriptions to CRM customers (177)
      return { run: run.id, rows: rows.length };
    }
    if (r.ok) {
      const j = await r.json().catch(() => ({}));
      if (Date.now() - Date.parse(run.started_at) > 3 * 3600e3) { await failRun(run.id, env, run.csn, "The Autodesk export did not finish in 3 hours"); return { run: run.id, error: "timeout" }; }
      return { run: run.id, processing: true, status: j.status || "processing" };
    }
    const msg = await why(r);
    if (r.status === 429 || r.status >= 500) return { run: run.id, retry: msg };       // too fast / Autodesk hiccup: the next tick tries again
    await failRun(run.id, env, run.csn, "Export status: " + msg); return { run: run.id, error: msg };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e); await failRun(run.id, env, run.csn, msg); return { run: run.id, error: msg };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "POST only" }, 405);
  let who = "cron", manual = false;
  if (!(await verifySecret("crm_cron_secret", "CRON_SECRET", req.headers.get("x-cron-secret")))) {
    const me = await getCaller(req);
    if (!me || me.role !== "admin") return json(req, { error: "Sirf Admin" }, 403);
    who = me.full_name; manual = true;
  }
  const body = await req.json().catch(() => ({}));
  const { data: st } = await admin.from("settings").select("value").eq("key", "autodesk").maybeSingle();
  const cfg: Cfg = (st?.value as Cfg) || {};
  const env: Env = cfg.env === "live" ? "live" : "stg";
  const csns = [...new Set((cfg.csns?.length ? cfg.csns : cfg.csn ? [cfg.csn] : []).map(String))].filter((c) => /^\d{6,20}$/.test(c));

  try {
    if (body.action === "test") {
      await connect(env, cfg);
      await admin.from("settings").update({ value: { ...cfg, [env + "_token_ok"]: now().slice(0, 10) }, updated_at: now() }).eq("key", "autodesk");
      return json(req, { ok: true, env });
    }
    if (body.action === "probe") {
      // Staging only, read-only: which usage exports does Autodesk offer and what do they ask for?
      // Fixed list of paths (no caller-given URL); export passwords are never returned.
      if (env !== "stg") throw new Error("Probe runs on Staging only");
      const call = await connect(env, cfg), out = [];
      const csn = csns[csns.length - 1];
      // only these Autodesk paths; the caller picks one by number and may add simple query values / a JSON body
      const PATHS = ["/v1/export/usage", "/v1/export/bulk-usage", "/v2/export/usage", "/v2/export/bulk-usage"];
      const clean = (v: unknown) => String(v ?? "").replace(/[^A-Za-z0-9_.:,-]/g, "").slice(0, 40);
      const tries = (Array.isArray(body.tries) ? body.tries : []).slice(0, 6) as { p?: number; m?: string; q?: Record<string, unknown>; b?: unknown; id?: string }[];
      for (const [i, t] of tries.entries()) {
        const base = PATHS[Number(t.p) || 0]; if (!base) continue;
        const qs = new URLSearchParams(Object.entries(t.q || {}).map(([k, v]) => [clean(k), clean(v)])).toString();
        const path = base + (t.id ? "/" + clean(t.id) : "") + (qs ? "?" + qs : "");
        const m = t.m === "GET" ? "GET" : "POST";
        const r = await call(m, path, csn, m === "GET" ? undefined : (t.b ?? {}));
        let txt = await r.text().catch(() => "");
        txt = txt.replace(/"password"\s*:\s*"[^"]*"/gi, '"password":"(hidden)"');
        out.push({ i, m, path, status: r.status, loc: r.headers.get("location") ? "(download link)" : undefined, body: txt.slice(0, 500) });
        await sleep(1600);
      }
      return json(req, { ok: true, env, csn, out });
    }
    if (body.action === "usage_start" || body.action === "usage_peek") {
      // Trial of ExportBulkUsage (last 30 days): what columns come and for how many customers.
      // Only counts go back — no usage rows are stored or returned.
      const call = await connect(env, cfg), csn = csns.includes(String(body.csn)) ? String(body.csn) : csns[csns.length - 1];
      if (body.action === "usage_start") {
        const d = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
        const r = await call("POST", `/v1/export/bulk-usage?partnerCsn=${csn}&fromDate=${d(31)}&toDate=${d(1)}`, csn, {});
        const txt = await r.text(); let j: { id?: string; password?: string } = {};
        try { j = JSON.parse(txt); } catch { /* not json */ }
        if (!(j.id && j.password)) return json(req, { ok: false, status: r.status, body: txt.slice(0, 300) });
        const { data } = await admin.from("adsk_runs").insert({ env, csn, kind: "usage", export_id: j.id, pw: j.password, who }).select("id").single();
        return json(req, { ok: true, run: data?.id });
      }
      const { data: run } = await admin.from("adsk_runs").select("id, csn, export_id, pw").eq("env", env).eq("kind", "usage").eq("status", "processing").order("id", { ascending: false }).limit(1).maybeSingle();
      if (!run) return json(req, { ok: false, error: "no usage export waiting" });
      const r = await call("GET", `/v1/export/bulk-usage/${encodeURIComponent(run.export_id)}`, run.csn);
      if (r.status !== 303 && r.status !== 302) return json(req, { ok: true, status: r.status, body: (await r.text()).slice(0, 300) });
      const loc = r.headers.get("location") || ""; await r.body?.cancel();
      if (!/^https:\/\/[a-z0-9.-]+\.amazonaws\.com\//.test(loc)) throw new Error("Autodesk sent an unexpected download link");
      const f = await fetch(loc, { signal: AbortSignal.timeout(90000) });
      const csv = await openExport(new Uint8Array(await f.arrayBuffer()), run.pw);
      const rows = parseCsv(csv), hd = rows[0] || [], body2 = rows.slice(1);
      const filled: Record<string, number> = {}, distinct: Record<string, number> = {}, example: Record<string, string> = {};
      hd.forEach((h, i) => {
        const vals = body2.map((x) => String(x[i] ?? "").trim()).filter(Boolean);
        filled[h] = vals.length;
        if (/csn|email|product|feature|user|seat|date|name|id$/i.test(h)) distinct[h] = new Set(vals).size;
        if (vals.length && !/csn|mail|name|user|addr|phone|city|login|first|last/i.test(h)) example[h] = vals[0].slice(0, 30);
      });
      await admin.from("adsk_runs").update({ status: "done", finished_at: now(), rows: body2.length, pw: null }).eq("id", run.id);
      return json(req, { ok: true, rows: body2.length, columns: hd, filled, distinct, example });
    }
    const { ci, cs } = keysOf(env);
    if (!ci || !cs || !csns.length) {
      if (!manual) return json(req, { ok: true, env, skipped: !csns.length ? "no CSN" : "no keys" });
      throw new Error(!csns.length ? "No partner CSN saved in Automation → Autodesk" : `Autodesk ${env.toUpperCase()} keys are not in Supabase secrets`);
    }

    // 1 · exports already asked for: ready yet?
    const { data: open } = await admin.from("adsk_runs").select("id, env, csn, export_id, pw, started_at").eq("env", env).eq("kind", "subscriptions").eq("status", "processing").order("id");
    if (open?.length) {
      const call = await connect(env, cfg), out = [];
      for (const run of open as Run[]) { out.push(await poll(call, env, run)); await sleep(1200); }
      return json(req, { ok: true, env, polled: out });
    }

    // 2 · a new export: when an Admin asks, or once a day
    const { data: last } = await admin.from("adsk_runs").select("started_at").eq("env", env).eq("kind", "subscriptions").order("id", { ascending: false }).limit(1);
    if (!manual && last?.[0] && Date.now() - Date.parse(last[0].started_at) < 23 * 3600e3) return json(req, { ok: true, env, idle: true });
    const call = await connect(env, cfg), started = [];
    for (const csn of csns) {
      const r = await call("POST", "/v2/export/subscriptions", csn, { startDateSince: SINCE });
      const txt = await r.text(); let j: { id?: string; password?: string } = {};
      try { j = JSON.parse(txt); } catch { /* not json */ }
      if ((r.status === 202 || r.status === 200) && j.id && j.password) {
        const { data } = await admin.from("adsk_runs").insert({ env, csn, export_id: j.id, pw: j.password, who }).select("id").single();
        started.push({ csn, run: data?.id });
      } else {
        const msg = `Export request: HTTP ${r.status} ${txt.slice(0, 200)}`;
        await admin.from("adsk_runs").insert({ env, csn, status: "error", finished_at: now(), error: msg, who });
        await log("error", `🅰️ Autodesk ${env} (CSN ${csn}): ${msg}`);
        started.push({ csn, error: msg });
      }
      await sleep(1500);                        // Autodesk stops calls that come too fast ("spike arrest")
    }
    return json(req, { ok: true, env, started });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!manual) await log("error", `🅰️ Autodesk ${env}: ${msg}`);
    return json(req, { ok: false, env, error: msg }, manual ? 200 : 500);
  }
});
