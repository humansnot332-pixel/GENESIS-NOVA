// New version of the CRM: node tools/bump.mjs [number]   ·   check only: node tools/bump.mjs --check
// Run it before every deploy. It writes ONE version number into sw.js (the cache name) and index.html (every file gets ?v=number).
// Why the ?v=: an iPhone keeps the app files in memory and hands out those OLD ones even after a reload, while a page opened for the
// first time comes new → "Importing binding name 'showPdf' is not found" (Watchtower #20). A new address can never be an old file.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), ".."), at = (f) => join(ROOT, f);
const check = process.argv.includes("--check"), arg = process.argv.find((a) => /^\d+$/.test(a));
const sw0 = readFileSync(at("sw.js"), "utf8"), html0 = readFileSync(at("index.html"), "utf8");
const now = +/const CACHE = "gnova-v(\d+)"/.exec(sw0)[1], v = check ? now : +arg || now + 1;
// not part of the app's module graph: plain scripts, the service worker and the customer pages' own scripts
const SKIP = new Set(["sw.js", "frame-guard.js", "supabase.js", "pdfview.js", "quote.js", "enquiry.js", "vrate.js", "start.js", "591.supabase.js"]);
const mods = readdirSync(ROOT).filter((f) => f.endsWith(".js") && !f.endsWith(".min.js") && !SKIP.has(f)).sort();
const map = JSON.stringify({ imports: Object.fromEntries(mods.map((f) => ["./" + f, `./${f}?v=${v}`])) });
const hash = "sha256-" + createHash("sha256").update(map).digest("base64");
const html = html0
  .replace(/<script type="importmap">[^<]*<\/script>/, () => `<script type="importmap">${map}</script>`)
  .replace(/script-src 'self'(?: 'sha256-[^']+')?;/, () => `script-src 'self' '${hash}';`)
  .replace(/(href|src)="([\w.-]+\.(?:js|css))(?:\?v=\d+)?"/g, (_, a, f) => `${a}="${f}?v=${v}"`);
const sw = sw0.replace(/const CACHE = "gnova-v\d+"/, `const CACHE = "gnova-v${v}"`);
// (*.min.js and ffmpeg/ have their own long-lived cache in sw.js and do not change with a version)
// problems that would break the app for everybody → stop here
const bad = [], shell = JSON.parse(/const SHELL = (\[[\s\S]*?\]);/.exec(sw)[1]);
shell.forEach((f) => { if (f !== "./" && !existsSync(at(f))) bad.push("sw.js lists a file that does not exist: " + f); });
[...html.matchAll(/(?:href|src)="([\w.-]+\.(?:js|css))\?v=/g)].forEach(([, f]) => { if (!existsSync(at(f))) bad.push("index.html asks for a file that does not exist: " + f); });
if (!html.includes(map) || !html.includes(hash)) bad.push("index.html: the import map or its CSP hash is missing");
if (html.indexOf("importmap") > html.search(/modulepreload|type="module"/)) bad.push("index.html: the import map must come before the first module");
[...mods, "start.js"].forEach((f) => { for (const [, i] of readFileSync(at(f), "utf8").matchAll(/(?:from|import)\s*\(?\s*"(\.\/[^"]+)"/g)) if (!/^\.\/ffmpeg\/|\.min\.js$|\?/.test(i) && !mods.includes(i.slice(2))) bad.push(`${f} imports ${i}, which is not in the map`); });
if (check && (html !== html0 || sw !== sw0)) bad.push("index.html and sw.js do not fit together — run: node tools/bump.mjs");
if (bad.length) { console.error("NOT OK\n" + bad.join("\n")); process.exit(1); }
if (!check) { writeFileSync(at("index.html"), html); writeFileSync(at("sw.js"), sw); }
console.log(`v${v} ok · ${mods.length} files in the map`);
