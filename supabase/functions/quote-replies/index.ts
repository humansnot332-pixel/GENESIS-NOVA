// =====================================================================
//  quote-replies — a customer answered a quotation and one of us wrote back straight from Outlook (not through the CRM):
//  that answer brings the quotation's follow-up back (2 days on). Mails sent through the CRM do this in the database (migration 217).
//
//  Called by pg_cron every 5 minutes (header x-cron-secret), and only while some answer is still open (quote_replies_kick).
//  Reads Sent Items of that one conversation: only the date and the addresses, never the text. Same app + permission (Mail.Read) as outlook-sync.
// =====================================================================
import { admin, json, verifySecret } from "./_shared/util.ts";

const G = Deno.env.get("MS_GRAPH_BASE") || "https://graph.microsoft.com/v1.0";
const LOGIN = Deno.env.get("MS_LOGIN_BASE") || "https://login.microsoftonline.com";

async function graphToken(): Promise<string> {
  const { data: st } = await admin.from("settings").select("value").eq("key", "outlook").maybeSingle();
  const { data: secret } = await admin.rpc("outlook_secret");
  const id = String(st?.value?.client_id || "").trim(), tenant = String(st?.value?.tenant_id || "").trim();
  if (!id || !tenant || !secret) throw new Error("Outlook setup missing");
  const r = await fetch(`${LOGIN}/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: id, client_secret: String(secret), scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) throw new Error("Microsoft sign-in failed: " + String(j.error || r.status));
  return j.access_token;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json(req, { ok: true });
  if (!(await verifySecret("crm_cron_secret", "CRON_SECRET", req.headers.get("x-cron-secret")))) return json(req, { ok: false }, 401);
  const { data: open, error } = await admin.rpc("quote_replies_open");
  if (error) return json(req, { ok: false, error: error.message }, 500);
  if (!open?.length) return json(req, { ok: true, open: 0, back: 0 });
  let back = 0; const errors: string[] = [];
  try {
    const token = await graphToken();
    for (const q of open) {
      const url = `${G}/users/${encodeURIComponent(q.email)}/mailFolders/sentitems/messages?$filter=` +
        encodeURIComponent(`conversationId eq '${String(q.thread).replace(/'/g, "''")}'`) + "&$select=id,sentDateTime,toRecipients,ccRecipients&$top=50";
      const r = await fetch(url, { headers: { Authorization: "Bearer " + token } });
      if (!r.ok) { errors.push(String(r.status)); await r.body?.cancel(); if (r.status === 429) break; continue; }
      const { value = [] } = await r.json();
      // written after their answer, and to them (a forward to a colleague is not an answer)
      // deno-lint-ignore no-explicit-any
      const at = value.filter((m: any) => new Date(m.sentDateTime) > new Date(q.replied_at) &&
        // deno-lint-ignore no-explicit-any
        [...(m.toRecipients || []), ...(m.ccRecipients || [])].some((x: any) => String(x?.emailAddress?.address || "").toLowerCase() === q.reply_from))
        // deno-lint-ignore no-explicit-any
        .map((m: any) => String(m.sentDateTime)).sort().pop();
      if (!at) continue;
      const { error: e } = await admin.rpc("quote_fu_sent", { p_quote: q.quote_id, p_at: at });
      if (e) errors.push(e.message); else back++;
    }
  } catch (e) { errors.push(String((e as Error).message).slice(0, 200)); }
  return json(req, { ok: !errors.length, open: open.length, back, ...(errors.length ? { errors: errors.slice(0, 5) } : {}) });
});
