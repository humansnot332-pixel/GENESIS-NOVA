// Pure helpers for adsk-sync (no network, no database) — tested locally with a file made by openssl.
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";

const enc = new TextEncoder();

/** base64(HMAC-SHA256(key, msg)) — Autodesk's "signature" header. */
export async function hmac(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)))));
}

/** Autodesk's export file: `openssl enc -aes-256-cbc -md sha512 -k <password>` of a zip that holds one CSV. */
export async function openExport(file: Uint8Array, password: string): Promise<string> {
  if (strFromU8(file.slice(0, 8)) !== "Salted__") throw new Error("Autodesk file is not in the expected locked format");
  const salt = file.slice(8, 16), pw = enc.encode(password);
  const buf = new Uint8Array(pw.length + salt.length); buf.set(pw); buf.set(salt, pw.length);
  const d = new Uint8Array(await crypto.subtle.digest("SHA-512", buf));       // EVP_BytesToKey, one SHA-512 round = 64 bytes ≥ key 32 + iv 16
  const key = await crypto.subtle.importKey("raw", d.slice(0, 32), "AES-CBC", false, ["decrypt"]);
  let zip: Uint8Array;
  try { zip = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv: d.slice(32, 48) }, key, file.slice(16))); }
  catch { throw new Error("Autodesk file could not be unlocked (wrong password)"); }
  const files = Object.entries(unzipSync(zip)).filter(([n]) => /\.csv$/i.test(n));
  if (!files.length) throw new Error("No CSV inside the Autodesk file");
  return strFromU8(files[0][1]);
}

/** RFC 4180 CSV → rows of cells (quotes, doubled quotes, commas and line breaks inside quotes). */
export function parseCsv(t: string): string[][] {
  const out: string[][] = []; let row: string[] = [], cell = "", q = false;
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x !== "")) out.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x !== "")) out.push(row);
  return out;
}

/** "2027-03-14", "2027-03-14T00:00:00Z", "03/14/2027", "14-Mar-2027" → "2027-03-14" (or null). */
export function isoDate(v: string | undefined): string | null {
  const s = String(v || "").trim(); if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);                       // Autodesk (US) month/day/year
  if (m) return ok(+m[3], +m[1], +m[2]);
  m = s.match(/^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ](\d{4})$/);
  if (m) { const mo = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[2].toLowerCase()) / 3 + 1; return mo > 0 ? ok(+m[3], mo, +m[1]) : null; }
  return null;
}
function ok(y: number, mo: number, d: number) {
  const x = new Date(Date.UTC(y, mo - 1, d));
  return x.getUTCFullYear() === y && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null;
}

const cut = (v: unknown, n: number) => { const s = String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").trim(); return s ? s.slice(0, n) : null; };

/** ExportSubscriptions CSV → adsk_subs rows (columns found by their header names). */
export function subsRows(csv: string, env: string, partnerCsn: string, runId: number, seenAt: string) {
  const rows = parseCsv(csv); if (!rows.length) return [];
  const hd = rows[0].map((h) => h.trim()), at = (name: string) => hd.indexOf(name);
  const col = (r: string[], ...names: string[]) => { for (const n of names) { const i = at(n); if (i >= 0 && String(r[i] ?? "").trim()) return String(r[i]).trim(); } return ""; };
  if (at("subscriptionId") < 0) throw new Error("Autodesk file has no subscriptionId column");
  const seen = new Set<string>(), out = [];
  for (const r of rows.slice(1)) {
    const id = col(r, "subscriptionId"); if (!id || seen.has(id)) continue; seen.add(id);
    const endTxt = col(r, "endDate"), qty = parseFloat(col(r, "quantity"));
    const admin = [col(r, "endCustomer.account.primaryAdminFirstName"), col(r, "endCustomer.account.primaryAdminLastName")].filter(Boolean).join(" ");
    out.push({
      env, sub_id: cut(id, 60), ref_no: cut(col(r, "subscriptionReferenceNumber"), 60), partner_csn: cut(partnerCsn, 20),
      cust_csn: cut(col(r, "endCustomer.account.endCustomerCsn", "accounts.soldTo.csn"), 20),
      company: cut(col(r, "endCustomer.account.name", "accounts.soldTo.name"), 200), city: cut(col(r, "endCustomer.account.city"), 80),
      product: cut(col(r, "offeringName", "marketingName"), 200), offering: cut(col(r, "offeringCode", "offeringId"), 60),
      qty: isFinite(qty) ? qty : null, start_date: isoDate(col(r, "startDate")), end_date: isoDate(endTxt), end_raw: isoDate(endTxt) ? null : cut(endTxt, 40),
      status: cut(col(r, "status"), 30), auto_renew: cut(col(r, "autoRenew"), 10), term: cut(col(r, "term"), 40),
      admin_name: cut(admin, 120), admin_email: cut(col(r, "endCustomer.account.primaryAdminEmail", "endCustomer.purchaser.email"), 160),
      run_id: runId, seen_at: seenAt,
    });
  }
  return out;
}
