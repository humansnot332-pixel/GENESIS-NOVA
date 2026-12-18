// Clickjacking guard: the CRM must never run inside someone else's frame.
if (window.top !== window.self) { document.documentElement.style.display = "none"; window.top.location = window.self.location; }

// Boot rescue: if the app can't start (a file didn't load, an old cached copy after an update, no internet),
// never leave an endless "Loading…". First it heals itself once (fresh files, no old cache); if that
// doesn't help it shows WHY, with buttons: open again · open clean (clears the app's stored files).
(function () {
  var HEAL = "gnova_healed_at";
  function stillBooting() {
    var r = document.getElementById("root");
    return r && !r.querySelector(".app, .auth-form") && /Loading/.test(r.textContent) && !r.dataset.err;
  }
  function cleanOpen() {
    var jobs = [];
    try { if (navigator.serviceWorker) jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); })); } catch (e) { /* ignore */ }
    try { if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); })); } catch (e) { /* ignore */ }
    Promise.all(jobs).catch(function () {}).then(function () { location.reload(); });
  }
  function healOnce() {          // one automatic clean reload per 10 minutes — never a reload loop
    var last = 0; try { last = +sessionStorage.getItem(HEAL) || 0; } catch (e) { /* ignore */ }
    if (Date.now() - last < 10 * 60e3 || !navigator.onLine) return false;
    try { sessionStorage.setItem(HEAL, String(Date.now())); } catch (e) { return false; }
    cleanOpen(); return true;
  }
  function swVer() {
    try { return window.caches ? caches.keys().then(function (ks) { return ks.filter(function (k) { return /^gnova-/.test(k); }).join(",") || "none"; }).catch(function () { return "?"; }) : Promise.resolve("none"); }
    catch (e) { return Promise.resolve("?"); }
  }
  // Tell Watchtower once per tab: "CRM band hai" becomes a critical problem with a fix prompt there.
  // Only a signed-in tab can report (the server needs to know who); nothing is sent when offline.
  function report(msg, ver) {
    try {
      if (!navigator.onLine || sessionStorage.getItem("gnova_boot_reported")) return;
      var tok = null;
      for (var i = 0; i < sessionStorage.length; i++) {
        var k = sessionStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k)) { try { tok = JSON.parse(sessionStorage.getItem(k)).access_token; } catch (e) { /* ignore */ } }
      }
      if (!tok) return;
      sessionStorage.setItem("gnova_boot_reported", "1");
      import("./config.js").then(function (m) {
        var c = m.CONFIG;
        return fetch(c.SUPABASE_URL + "/rest/v1/rpc/log_client_error", {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: c.SUPABASE_ANON_KEY, Authorization: "Bearer " + tok },
          body: JSON.stringify({ p_msg: "BOOT: " + msg, p_stack: "Page: " + location.href + "\nApp files (SW cache): " + ver, p_route: "boot", p_ua: navigator.userAgent })
        });
      }).catch(function () { /* config.js itself broken — the fix prompt below still works */ });
    } catch (e) { /* ignore */ }
  }
  function fixPrompt(msg, ver) {
    var t = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    return [
      "Genesis Nova CRM is NOT opening — the app fails to start in the browser.",
      "",
      "Error shown: " + msg,
      "Page: " + location.href,
      "Time (IST): " + t,
      "App files (service-worker cache): " + ver,
      "Browser: " + navigator.userAgent,
      "",
      "Fix it end to end, in this order:",
      "1. git log -10 on main of humansnot332-pixel/GENESIS-NOVA: which recent commit touched the file in the error?",
      "2. Open the live site in headless Chromium (Playwright), read every console error and failed request (404).",
      "3. Find the real cause (syntax error, missing file, bad import, CSP). Fix it, or revert the bad commit if the fix is not quick.",
      "4. Bump CACHE in sw.js, push to main, wait for the GitHub Pages run, then open the site again in headless Chromium and confirm the login screen shows with no console errors.",
      "5. Check Supabase project broeopflwofwffjoalfh is ACTIVE_HEALTHY and select public.ops_snapshot() works; then mark the Watchtower 'boot' problem fixed (ops_set).",
      "Rules: test on a local copy, never on live data; no service_role key in the repo; never send the owner's email outside.",
      "Reply in short Hinglish: kya band tha, kyun, kya fix kiya, kya baaki hai."
    ].join("\n");
  }
  function copy(text, el) {
    function done() { el.textContent = "✅ Prompt copy ho gaya — Claude Code chat mein paste karo"; }
    function old() {
      var ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); done(); } catch (e) { /* ignore */ } ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, old); else old();
  }
  function show(msg) {
    if (!stillBooting()) return;
    if (healOnce()) return;
    var r = document.getElementById("root");
    r.dataset.err = "1";
    var off = !navigator.onLine;
    var box = document.createElement("div");
    box.style.cssText = "max-width:520px;margin:16vh auto;padding:22px 24px;border:1px solid #f3c2c2;background:#fdecec;color:#7f1d1d;border-radius:14px;font:14px/1.5 system-ui,sans-serif";
    var b = document.createElement("b"); b.style.fontSize = "16px";
    b.textContent = off ? "📡 Internet nahi hai" : "App abhi khul nahi paya"; box.appendChild(b);
    var p = document.createElement("div"); p.style.marginTop = "6px";
    p.textContent = off ? "Internet / WiFi check karo — wapas aate hi app apne aap khul jayega." : "Ek baar dobara kholo. Na khule toh “Saaf karke kholo” dabao — data safe hai, sirf app ki purani files hatengi.";
    box.appendChild(p);
    var d = document.createElement("div"); d.style.cssText = "margin-top:8px;color:#991b1b;font-size:12px;opacity:.8"; d.textContent = "Wajah: " + msg; box.appendChild(d);
    var row = document.createElement("div"); row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;margin-top:14px";
    function btn(t, fn, main) {
      var x = document.createElement("button"); x.type = "button"; x.textContent = t; x.onclick = fn;
      x.style.cssText = "font:600 14px system-ui,sans-serif;padding:9px 14px;border-radius:9px;cursor:pointer;border:1px solid " + (main ? "#0f766e;background:#0f766e;color:#fff" : "#d6b4b4;background:#fff;color:#7f1d1d");
      row.appendChild(x);
    }
    btn("↻ Dobara kholo", function () { location.reload(); }, true);
    btn("🧹 Saaf karke kholo", cleanOpen);
    var ver = "?";
    if (!off) btn("📋 Fix prompt copy karo", function () { copy(fixPrompt(msg, ver), this); });
    box.appendChild(row);
    r.innerHTML = ""; r.appendChild(box);
    if (!off) swVer().then(function (v) { ver = v; report(msg, v); });
    if (off) window.addEventListener("online", function () { location.reload(); }, { once: true });
  }
  window.addEventListener("error", function (e) {
    var t = e.target;
    if (t && t.tagName === "IMG") return;                 // a broken picture is never a reason to stop the app
    if (t && (t.src || t.href)) show("File nahi mili: " + (t.src || t.href).split("/").slice(-2).join("/"));
    else if (e.message) show((e.filename ? e.filename.split("/").pop() + ": " : "") + e.message);
  }, true);
  window.addEventListener("unhandledrejection", function (e) { show(String((e.reason && e.reason.message) || e.reason)); });
  setTimeout(function () {
    if (!window.supabase) show("supabase.js load nahi hui");
    else show("App 15 second mein start nahi hua");
  }, 15000);
})();
