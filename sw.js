// Genesis CRM service worker — makes the app installable and opens the shell offline.
// Data (Supabase) is never cached: every API call always goes to the network.
const CACHE = "gnova-v377";
// the 32 MB video engine (ffmpeg/) lives in its own cache, kept across deploys — it never changes with the CRM
const ENGINE = "gnova-ffmpeg-0.12.10";
// big libraries (PDF, Excel, video…): *.min.js files that change once in months — they stay on the device across deploys, so the
// first PDF after an update does not wait for a download. Changed one of them? Bump this number.
const LIBS = "gnova-libs-1";
const SHELL = ["./", "index.html", "styles.css", "main.js", "core.js", "comms.js", "biz.js", "login-fx.js", "import.js", "legacy.js", "i18n.js", "data.js", "config.js", "rte.js", "obf.js", "vpo.js", "files.js", "push.js", "qcheck.js", "qpdf.js", "qpick.js", "lprod.js", "renup.js", "catimp.js", "erpitems.js", "sales.js", "proforma.js", "datebar.js", "daysum.js", "taskalert.js", "tour.js", "welcome.js", "hr.js", "pg-quotes.js", "pg-admin.js", "pg-profile.js", "pcard.js", "teams.js", "fx.js", "autodesk.js", "avatars.js", "logins.js", "attendance.js", "rules.js", "pcb.js", "pcparts.js", "pcrates.js", "launch.js", "stxl.js", "oxl.js", "tally.js", "safety.js", "appoff.js", "ovt.js", "find.js", "chat.js", "adsk.js", "lsearch.js", "fest.js", "qtpl.js", "qtpl.css", "rsales.js", "qxl.js", "festui.js",
  "frame-guard.js", "pdfview.html", "pdfview.js", "supabase.js", "manifest.webmanifest", "icon-192.png",
  "fonts/inter-latin.woff2", "fonts/inter-latin-ext.woff2", "fonts/sora-latin.woff2"];

self.addEventListener("install", (e) => {
  // cache: "reload" → every file straight from the server (never an older copy from the browser's HTTP cache,
  // which made a new version still show the old screens until the next reload)
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== ENGINE && k !== LIBS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// our own files: answer from cache at once (instant open). A deploy bumps CACHE above → the new worker
// installs every file fresh → the page reloads itself to the new version. So a cached file is never re-checked on
// every open (that was ~30 extra requests each time, fighting the data requests on mobile internet);
// only the page itself (index.html) is refreshed in the background. A file not cached yet is fetched once and kept.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.endsWith("quote.html") || /\/(rest|auth|functions|storage|realtime)\/v1\//.test(u.pathname)) return;
  if (/\.mp4$/.test(u.pathname)) return;   // the login film: the browser asks for it in parts (iPhone needs that), so it goes straight to the server
  const page = e.request.mode === "navigate" || /\/(index\.html)?$/.test(u.pathname);
  e.respondWith(caches.open(/\/ffmpeg\//.test(u.pathname) ? ENGINE : /\.min\.js$/.test(u.pathname) ? LIBS : CACHE).then(async (c) => {
    const cached = await c.match(e.request, { ignoreSearch: !page });
    const net = () => fetch(u.href, { cache: "no-cache", credentials: "same-origin" }).then((r) => { if (r.ok && r.type === "basic") c.put(e.request, r.clone()); return r; }).catch(() => null);
    if (cached) { if (page) e.waitUntil(net()); return cached; }
    return (await net()) || caches.match("index.html");
  }));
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
