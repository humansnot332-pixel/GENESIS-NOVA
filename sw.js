// Genesis CRM service worker — makes the app installable and opens the shell offline.
// Data (Supabase) is never cached: every API call always goes to the network.
const CACHE = "gnova-v397";
// the 32 MB video engine (ffmpeg/) lives in its own cache, kept across deploys — it never changes with the CRM
const ENGINE = "gnova-ffmpeg-0.12.10";
// big libraries (PDF, Excel, video…): *.min.js files that change once in months — they stay on the device across deploys, so the
// first PDF after an update does not wait for a download. Changed one of them? Bump this number.
const LIBS = "gnova-libs-1";
const SHELL = ["./", "index.html", "styles.css", "start.js", "main.js", "core.js", "comms.js", "mloop.js", "mfa.js", "biz.js", "login-fx.js", "import.js", "legacy.js", "i18n.js", "data.js", "config.js", "rte.js", "obf.js", "vpo.js", "files.js", "push.js", "qcheck.js", "qpdf.js", "qpick.js", "lprod.js", "renup.js", "catimp.js", "erpitems.js", "sales.js", "proforma.js", "datebar.js", "daysum.js", "taskalert.js", "tour.js", "welcome.js", "hr.js", "pg-quotes.js", "pg-admin.js", "pg-profile.js", "pcard.js", "teams.js", "fx.js", "autodesk.js", "avatars.js", "logins.js", "attendance.js", "rules.js", "pcb.js", "pcparts.js", "pcrates.js", "launch.js", "stxl.js", "oxl.js", "tally.js", "safety.js", "appoff.js", "ovt.js", "find.js", "chat.js", "adsk.js", "lsearch.js", "fest.js", "qtpl.js", "qtpl.css", "rsales.js", "qxl.js", "festui.js",
  "frame-guard.js", "pdfview.html", "pdfview.js", "supabase.js", "manifest.webmanifest", "icon-192.png",
  "fonts/inter-latin.woff2", "fonts/inter-latin-ext.woff2", "fonts/sora-latin.woff2"];

self.addEventListener("install", (e) => {
  // cache: "reload" → every file straight from the server (never an older copy from the browser's HTTP cache,
  // which made a new version still show the old screens until the next reload)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).catch(() => {}).then(() => self.skipWaiting()));
});
// the last versions stay for pages that are still open on them: such a page asks for its own ?v= and keeps getting files that fit together
const OLDER = 6, verOf = (k) => +(/^gnova-v(\d+)$/.exec(k)?.[1] || 0);
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => {
    const older = ks.filter((k) => k !== CACHE && verOf(k) >= 387).sort((a, b) => verOf(b) - verOf(a)).slice(0, OLDER);      // before 387 files had no ?v=
    return Promise.all(ks.filter((k) => k !== CACHE && k !== ENGINE && k !== LIBS && !older.includes(k)).map((k) => caches.delete(k)));
  }).then(() => self.clients.claim()));
});
// our own files: answer from cache at once (instant open). A deploy bumps CACHE above → the new worker
// installs every file fresh → the page reloads itself to the new version. So a cached file is never re-checked on
// every open (that was ~30 extra requests each time, fighting the data requests on mobile internet), and neither is
// index.html: a newer index.html next to these files would be two versions mixed. A file not cached yet is fetched once and kept.
// ?v= (tools/bump.mjs) says which version the page is: its files come from that version's cache, never from another one's.
// A file missing from its version's cache (an iPhone empties caches by itself): is the server still on that version? If it has a newer one,
// the page does not get that newer file — it gets "import not found", and safety.js (healStale) opens the new version. So two versions never meet.
let live = null;
const liveVer = () => {
  if (!live || Date.now() - live.at > 30e3) live = { at: Date.now(), v: fetch("./", { cache: "no-cache", credentials: "same-origin" }).then((r) => (r.ok ? r.text() : "")).then((t) => +(/start\.js\?v=(\d+)/.exec(t)?.[1] || 0)).catch(() => 0) };
  return live.v;
};
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.endsWith("quote.html") || /\/(rest|auth|functions|storage|realtime)\/v1\//.test(u.pathname)) return;
  if (/\.mp4$/.test(u.pathname)) return;   // the login film: the browser asks for it in parts (iPhone needs that), so it goes straight to the server
  const page = e.request.mode === "navigate" || /\/(index\.html)?$/.test(u.pathname), v = u.searchParams.get("v");
  const name = /\/ffmpeg\//.test(u.pathname) ? ENGINE : /\.min\.js$/.test(u.pathname) ? LIBS : /^\d+$/.test(v || "") ? "gnova-v" + v : CACHE;
  e.respondWith((async () => {
    const other = name.startsWith("gnova-v") && name !== CACHE, c = !other || await caches.has(name) ? await caches.open(name) : null;
    const cached = c && await c.match(e.request, { ignoreSearch: !page });
    if (cached) return cached;
    const [r, now] = await Promise.all([fetch(u.href, { cache: "no-cache", credentials: "same-origin" }).catch(() => null), name === "gnova-v" + v && /\.js$/.test(u.pathname) ? liveVer() : 0]);
    if (now > +v) return new Response(`throw new Error("import not found: version ${now} is out, this page is ${+v}");`, { headers: { "content-type": "text/javascript", "cache-control": "no-store" } });
    if (r?.ok && r.type === "basic" && !other) e.waitUntil(c.put(e.request, r.clone()).catch(() => {}));      // the server only has the newest version: never kept under another one's name
    return r || (await caches.match("index.html"));
  })());
});

// ---- phone notifications (Web Push): a ticket given to this person — shown even when the app is closed
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : "" }; }
  const opt = { body: d.body || "", icon: "icon-192.png", badge: "badge-96.png", data: { url: d.url || "" },
    vibrate: [250, 120, 250, 120, 400], requireInteraction: !!d.urgent, timestamp: Date.now() };
  if (d.tag) { opt.tag = d.tag; opt.renotify = true; }
  e.waitUntil(self.registration.showNotification(d.title || "Genesis Nova", opt));
});
// tap → the app (already open: it jumps to the ticket; closed: it opens on the ticket)
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const hash = String(e.notification.data?.url || "").replace(/^[^#]*/, "");
  const url = new URL("./" + hash, self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const w = wins.find((c) => c.url.startsWith(self.registration.scope));
    if (w) { w.postMessage({ type: "open", hash }); return w.focus(); }
    return self.clients.openWindow(url);
  })());
});
