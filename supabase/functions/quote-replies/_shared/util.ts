// Shared helpers (the same as the other Genesis CRM edge functions use; only what quote-replies needs).
import { createClient, SupabaseClient } from "jsr:@supabase/supabase-js@2";

export const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

/** Service-role client: bypasses RLS. Only ever used server-side. */
export const admin: SupabaseClient = createClient(SB_URL, SRK, { auth: { persistSession: false, autoRefreshToken: false } });

export function json(_req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

/** Constant-time string compare (avoids timing leaks on secrets). */
export function safeEq(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

/** Checks a shared secret against Supabase Vault (service-role-only RPC), falling back to an env var. */
export async function verifySecret(vaultName: string, envName: string, given: string | null): Promise<boolean> {
  if (!given) return false;
  const env = Deno.env.get(envName);
  if (env && safeEq(given, env)) return true;
  const { data, error } = await admin.rpc("verify_secret", { secret_name: vaultName, given });
  return !error && data === true;
}
