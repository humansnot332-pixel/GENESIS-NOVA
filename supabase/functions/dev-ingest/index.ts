// =====================================================================
//  dev-ingest — the letter box of the Developer Panel (migration 225).
//  Every app the developer has built carries pulse.js (next to this file); it posts errors, bugs, glitches and
//  "the app was opened" here. The app's key can only drop problems in: it reads nothing back except the renewal notice.
//  Public on purpose (verify_jwt off, any website may post): size, shape and key are checked here, the hourly limit,
//  the grouping and the removal of private data are in the database (dev_ingest).
// =====================================================================
const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "86400", "Content-Type": "application/json", "Cache-Control": "no-store" };
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: H });
const MAX = 40_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
  if (req.method !== "POST") return out({ ok: false }, 405);
  if (Number(req.headers.get("content-length") || 0) > MAX) return out({ ok: false }, 413);
  let p: Record<string, unknown>;
  try {
    const t = await req.text();
    if (t.length > MAX) return out({ ok: false }, 413);
    p = JSON.parse(t);
  } catch { return out({ ok: false }, 400); }
  const k = p && typeof p === "object" && !Array.isArray(p) ? String(p.k || "") : "";
  if (!/^dp_[0-9a-f]{32}$/.test(k)) return out({ ok: false }, 401);
  delete p.k;
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/dev_ingest`, {
      method: "POST", headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ p_key: k, p }),
    });
    if (!r.ok) { console.error("dev_ingest", r.status, (await r.text()).slice(0, 300)); return out({ ok: false }, 502); }
    const a = await r.json();
    return out(a, a?.ok ? 200 : a?.wait ? 429 : 401);
  } catch (e) { console.error("dev_ingest", String(e).slice(0, 300)); return out({ ok: false }, 502); }
});
