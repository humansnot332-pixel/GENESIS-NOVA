/* pulse.js — tells the developer when this app breaks, so it can be fixed before anyone calls.
   Sends only: the error text, the screen (without link parameters), the app version, the browser and a random device number.
   Never sends names, form text, passwords or customer data. If it cannot send, the app is not affected.
   Version 2: the developer can also switch the app off in the panel. Then one message covers the whole screen until it is on again. */
(function () {
  "use strict";
  var KEY = "__KEY__", VERSION = "__VERSION__", TO = "__URL__";
  if (window.pulse) return;
  var q = [], seen = {}, total = 0, timer = 0, W = window, D = document;
  // <script src="pulse.js" data-notice="#/owner,#/staff">: the renewal line shows only on these screens, never to the client's own customers
  var tag = D.currentScript, SCREENS = String(tag && tag.getAttribute("data-notice") || "").split(",").filter(Boolean), line = "";
  var id = ""; try { id = localStorage.getItem("pulse_id") || ""; } catch (e) { /* private window */ }
  if (!id) { id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); try { localStorage.setItem("pulse_id", id); } catch (e) { /* ignore */ } }
  var NOISE = /ResizeObserver loop|^Script error\.?$|AbortError|aborted a request|user aborted|(chrome|moz|safari-web)-extension/i;
  function where() { return (location.pathname + location.hash).split("?")[0].slice(0, 90); }
  function pack(open) { return JSON.stringify({ k: KEY, pv: 2, s: id, v: VERSION, o: open ? 1 : 0, ua: navigator.userAgent.slice(0, 180), e: q.splice(0, 20) }); }
  // t: error | bug | glitch | slow · the same problem again is only counted, and the count follows once a minute
  function note(t, m, d, full) {
    try {
      m = String(m || "").slice(0, 300); d = String(d || "").slice(0, 2500);
      if (off || !m || NOISE.test(m) || NOISE.test(d)) return;
      var k = t + m.slice(0, 120);
      if (seen[k]) { seen[k].n++; return; }
      if (++total > 40) return;
      var ev = { t: t, m: m, d: d, p: where(), n: 1, f: full ? 1 : 0 };
      q.push(ev); seen[k] = { ev: ev, n: 0 };
      if (!timer) timer = setTimeout(send, 2500);
    } catch (e) { /* never break the app */ }
  }
  function again() {
    for (var k in seen) if (seen[k].n) { var a = seen[k].ev; q.push({ t: a.t, m: a.m, d: a.d, p: a.p, n: Math.min(seen[k].n, 100), f: a.f }); seen[k].n = 0; }
  }
  // how: "open" = the app was opened · "ping" = still in use · nothing = only if there is something to tell
  function send(how) {
    timer = 0; if (!how && !q.length) return;
    var keep = q.slice(0, 20), body = pack(how === "open");
    try {
      realFetch.call(W, TO, { method: "POST", body: body, headers: { "Content-Type": "text/plain" }, keepalive: body.length < 60000, credentials: "omit" })
        .then(function (r) { return r.json().then(function (a) { answer(a, r.status); }); }).then(null, function () { if (q.length < 40) q = keep.concat(q); });
    } catch (e) { q = keep.concat(q); }
    if (q.length) timer = setTimeout(send, 5000);
  }
  var realFetch = W.fetch;
  if (!realFetch) return;

  // 0 · switched off by the developer: remembered on the device, so the next opening shows it at once and then asks again
  var off = "", wall = null, asked = Date.now(), waiting = 0;
  try { off = localStorage.getItem("pulse_off") || ""; } catch (e) { /* private window */ }
  function answer(a, status) {
    if (a && a.off) setOff(String(a.off.m || "").slice(0, 300) || "This app is closed for a short time. Please try again later.");
    else if (a && a.ok || status === 401) setOff("");                     // 401: the panel does not know this app any more → never leave it closed
    if (a && a.notice) notice(a.notice);
  }
  function ask() {
    asked = Date.now();
    return realFetch.call(W, TO, { method: "POST", body: JSON.stringify({ k: KEY, c: 1 }), headers: { "Content-Type": "text/plain" }, credentials: "omit" })
      .then(function (r) { return r.json().then(function (a) { answer(a, r.status); }); }).then(null, function () { /* no internet: as it was */ });
  }
  function setOff(m) {
    if (m !== off) { off = m; try { if (m) localStorage.setItem("pulse_off", m); else localStorage.removeItem("pulse_off"); } catch (e) { /* ignore */ } }
    draw();
  }
  function draw() {
    if (!off) { if (wall) { var w = wall; wall = null; if (w.close && w.open) w.close(); if (w.parentNode) w.parentNode.removeChild(w); } return; }
    if (!D.body) { if (!waiting) waiting = setTimeout(function () { waiting = 0; draw(); }, 30); return; }
    if (!wall) {
      var p = D.createElement("p"), b = D.createElement("button"); wall = D.createElement("dialog"); wall.id = "pulse-off"; wall.setAttribute("aria-label", "App closed");
      wall.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:24px;border:0;box-sizing:border-box;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:20px;background:#fff;color:#14171a;text-align:center";
      p.style.cssText = "margin:0;max-width:440px;font:500 19px/1.5 system-ui,sans-serif;color:#14171a;white-space:pre-wrap;overflow-wrap:anywhere";
      b.type = "button"; b.textContent = "Try again"; b.style.cssText = "min-height:44px;padding:0 20px;border:0;border-radius:8px;background:#14171a;color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer";
      b.onclick = function () { b.disabled = true; b.textContent = "Checking…"; ask().then(function () { setTimeout(function () { b.disabled = false; b.textContent = "Try again"; }, 600); }); };
      wall.addEventListener("cancel", function (e) { e.preventDefault(); });
      wall.addEventListener("close", function () { if (off && wall) setTimeout(draw, 0); });   // Chrome lets a second Esc close it
      ["keydown", "keyup", "keypress"].forEach(function (t) { wall.addEventListener(t, function (e) { e.stopPropagation(); }); });   // the app's own shortcuts rest too
      wall.appendChild(p); wall.appendChild(b); wall.p = p;
    }
    if (wall.p.textContent !== off) wall.p.textContent = off;
    if (!wall.isConnected) D.body.appendChild(wall);
    if (wall.showModal && !wall.open) try { wall.showModal(); } catch (e) { wall.setAttribute("open", ""); }
  }
  if (off) draw();
  setInterval(function () {
    if (off) draw();                                                      // the app redrew itself: put the message back
    if (!D.hidden && navigator.onLine && Date.now() - asked > (off ? 120e3 : 600e3)) ask();
  }, 1000);
  D.addEventListener("visibilitychange", function () { if (!D.hidden && Date.now() - asked > (off ? 5e3 : 300e3)) ask(); });

  // 1 · errors: the code broke
  W.addEventListener("error", function (e) {
    var el = e.target;
    if (el && el !== W && el.tagName) {                                  // a file of the app did not load
      if (!navigator.onLine) return;
      var src = String(el.src || el.href || "").split("?")[0]; if (!src || /^(data|blob):/.test(src)) return;
      note("glitch", el.tagName === "IMG" ? "Picture did not load: " + src.slice(-90) : "File did not load: " + src.slice(-90), src); return;
    }
    note("error", e.message, (e.error && e.error.stack) || (e.filename + ":" + e.lineno));
  }, true);
  W.addEventListener("unhandledrejection", function (e) {
    var r = e.reason; if (/Failed to fetch|NetworkError|Load failed/i.test(String(r && r.message || r))) return;   // counted below, with its address
    note("error", r && r.message || r, r && r.stack);
  });

  // 2 · bugs: the server answered with an error, or not at all
  function call(method, url, status, ms) {
    url = String(url || "").split("?")[0]; if (url.indexOf(TO) === 0) return;
    if (/^(data|blob|(chrome|moz|safari-web)-extension):/.test(url)) return;
    var short = url.replace(location.origin, "").replace(/^https?:\/\//, "").slice(-100);
    if (status >= 500) note("bug", "Server error " + status + ": " + method + " " + short, url);
    else if (!status && navigator.onLine) note("bug", "No answer from the server: " + method + " " + short, url);
    else if (ms > 12000 && !D.hidden) note("slow", "Slow answer: " + method + " " + short, Math.round(ms / 1000) + " seconds");
  }
  W.fetch = function (input, init) {
    var t = Date.now(), url = input && input.url || input, m = (init && init.method || input && input.method || "GET").toUpperCase(), p = realFetch.apply(this, arguments);
    p.then(function (r) { call(m, url, r.status || 200, Date.now() - t); }, function (e) { if (!e || e.name !== "AbortError") call(m, url, 0, 0); });
    return p;
  };
  var X = W.XMLHttpRequest && W.XMLHttpRequest.prototype;
  if (X) {
    var open = X.open, sendX = X.send;
    X.open = function (m, u) { this.__p = [String(m || "GET").toUpperCase(), u]; return open.apply(this, arguments); };
    X.send = function () {
      var x = this, t = Date.now(), gone = false;
      x.addEventListener("abort", function () { gone = true; });
      x.addEventListener("loadend", function () { if (!gone && x.__p) call(x.__p[0], x.__p[1], x.status, Date.now() - t); });
      return sendX.apply(x, arguments);
    };
  }

  // 3 · glitches: nothing crashed, but the person had trouble
  var changed = 0, last = null, clicks = 0, from = 0;
  try { new MutationObserver(function () { changed = 1; }).observe(D.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); } catch (e) { changed = 1; }
  D.addEventListener("click", function (e) {
    var b = e.target && e.target.closest && e.target.closest("button,a,[role=button]"), now = Date.now();
    if (!b) { last = null; return; }
    if (b === last && !changed && now - from < 4000) { if (++clicks === 5) note("glitch", "Button pressed 5 times, nothing happened: " + (b.id ? "#" + b.id : (b.getAttribute("aria-label") || b.textContent || b.tagName).trim().slice(0, 30)), "on " + where()); }
    else { last = b; clicks = 1; from = now; }
    changed = 0;
  }, true);
  var beat = Date.now(), hid = D.hidden;
  D.addEventListener("visibilitychange", function () { hid = true; if (D.hidden) flush(); });
  setInterval(function () {
    var late = Date.now() - beat - 1000; beat = Date.now();
    if (!hid && !D.hidden && late > 4000 && late < 30000) note("glitch", "Screen froze", Math.round(late / 1000) + " seconds on " + where());
    hid = D.hidden;
  }, 1000);
  W.addEventListener("load", function () {
    setTimeout(function () {
      var n = performance.getEntriesByType && performance.getEntriesByType("navigation")[0];
      if (n && n.loadEventEnd > 8000 && !D.hidden) note("slow", "The app opened slowly", Math.round(n.loadEventEnd / 1000) + " seconds");
    }, 0);
    setTimeout(function () {
      var b = D.body; if (!b || off || D.hidden || !navigator.onLine) return;
      var own = D.getElementById("pulse-notice"), text = (b.innerText || "").replace(own ? own.innerText : "", "");
      if (!text.trim() && !b.querySelector("img,canvas,svg,video,input,iframe")) note("error", "The app opened blank", "Nothing on the screen 10 seconds after loading", true);
    }, 10000);
  });

  // the renewal line (only if the developer switched it on for this app)
  function notice(t) {
    if (t) line = String(t).slice(0, 200);
    var b = D.getElementById("pulse-notice"), at = location.pathname + location.hash;
    if (!line || (SCREENS.length && !SCREENS.some(function (x) { return at.indexOf(x) >= 0; }))) { if (b) b.parentNode.removeChild(b); return; }
    if (b || !D.body) return;
    var x = D.createElement("button"), css = D.createElement("style"); b = D.createElement("div"); b.id = "pulse-notice"; b.setAttribute("role", "status");
    b.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;max-width:560px;margin:auto;z-index:2147483000;display:flex;gap:12px;align-items:center;padding:12px 14px;border-radius:10px;background:#0b0b10;color:#fff;font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.3)";
    css.textContent = "@media print{#pulse-notice{display:none!important}}";   // never on a printed bill
    var s = D.createElement("span"); s.style.flex = "1"; s.textContent = line;
    x.type = "button"; x.textContent = "OK"; x.style.cssText = "font:600 14px system-ui,sans-serif;border:0;border-radius:8px;padding:8px 14px;background:#fff;color:#0b0b10;cursor:pointer";
    x.onclick = function () { line = ""; b.parentNode.removeChild(b); };
    b.appendChild(css); b.appendChild(s); b.appendChild(x); D.body.appendChild(b);
  }
  W.addEventListener("hashchange", function () { if (line) notice(); });

  function flush() {                                                      // the tab is closing: hand over what is left
    again(); if (!q.length || !navigator.sendBeacon) return;
    try { navigator.sendBeacon(TO, pack(false)); } catch (e) { /* ignore */ }
  }
  W.addEventListener("pagehide", flush);
  W.addEventListener("online", function () { if (q.length) send(); });
  setInterval(function () { again(); if (q.length && navigator.onLine) send(); }, 60000);
  setInterval(function () { if (!D.hidden && navigator.onLine) send("ping"); }, 30 * 60000);
  // the app's own code may also call: pulse.report("Bill total is wrong") · pulse.error(err)
  W.pulse = { report: function (m, d) { note("bug", m, d); }, error: function (e, d) { note("error", e && e.message || e, d || e && e.stack); } };
  send("open");
})();
