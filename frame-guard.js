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
    box.appendChild(row);
    r.innerHTML = ""; r.appendChild(box);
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
