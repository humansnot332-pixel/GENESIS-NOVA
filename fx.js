// =====================================================================
//  fx.js · small moments of motion — only where they mean something.
//   🎉 celebrate()   confetti burst for real wins (deal won, OBF approved, invoice fully paid)
//   🔒 lockFlash()   the lock bar shines once when a lead becomes yours
//   ▮  navGlide()    the sidebar's active pill glides to the new page
//   💧 ripple        primary buttons answer the tap from where you touched
//   🔔 bump(el)      a badge hops when its number goes up
//  Everything is off when the device asks for reduced motion.
// =====================================================================
const calm = () => document.documentElement.dataset.fx === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches;     // off: Developer Panel → Screen effects

// ---------------------------------------------------------------- 🎉 confetti (canvas, ~1.4 s, then gone)
let lastBurst = 0;
export function celebrate(from) {
  if (Date.now() - lastBurst < 1500) return;
  lastBurst = Date.now();
  festPill();
  if (calm()) return;
  const W = innerWidth, H = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  const cv = document.createElement("canvas");
  cv.className = "fx-confetti"; cv.width = W * dpr; cv.height = H * dpr; cv.setAttribute("aria-hidden", "true");
  document.body.append(cv);
  const c = cv.getContext("2d"); c.scale(dpr, dpr);
  const r = from && from.getBoundingClientRect ? from.getBoundingClientRect() : null;
  const ox = r && r.width ? r.left + r.width / 2 : W / 2, oy = r && r.height ? r.top + r.height / 2 : H * 0.38;
  // festival days (festui.js sets <html data-fest>): the festival's own colours
  const tri = ["#ff9933", "#ffffff", "#138808", "#1f3c88"];
  const cols = { christmas: ["#f8fafc", "#e9c46a", "#d4a640", "#b91c1c", "#15803d"], newyear: ["#e9c46a", "#f5d98b", "#ffffff", "#93c5fd", "#1e3a8a"],
    sankranti: ["#f97316", "#facc15", "#ec4899", "#38bdf8", "#ffffff"], republic: tri, independence: tri,
    holi: ["#ec4899", "#facc15", "#22c55e", "#6366f1", "#f97316", "#06b6d4"], ganpati: ["#f97316", "#facc15", "#dc2626", "#15803d", "#e9c46a"],
    diwali: ["#fbbf24", "#fde68a", "#f97316", "#dc2626", "#e9c46a"] }[document.documentElement.dataset.fest]
    || ["#0f766e", "#14b8a6", "#f59e0b", "#f43f5e", "#6366f1", "#22c55e", "#facc15"];
  const N = W < 640 ? 70 : 110;
  const P = Array.from({ length: N }, (_, i) => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.1, v = 6 + Math.random() * 9;
    return { x: ox, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, w: 5 + Math.random() * 5, h: 7 + Math.random() * 7,
             rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35, col: cols[i % cols.length], dot: Math.random() < 0.28 };
  });
  const t0 = performance.now(), LIFE = 1500;
  const step = (t) => {
    const k = (t - t0) / LIFE;
    c.clearRect(0, 0, W, H);
    for (const p of P) {
      p.vy += 0.3; p.vx *= 0.986; p.vy *= 0.986; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      c.save(); c.globalAlpha = Math.max(0, 1 - k * k); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.col;
      if (p.dot) { c.beginPath(); c.arc(0, 0, p.w / 2, 0, 6.3); c.fill(); }
      else c.fillRect(-p.w / 2, -p.h / 2, p.w, Math.max(2, p.h * Math.abs(Math.cos(p.rot * 1.7))));
      c.restore();
    }
    if (k < 1) requestAnimationFrame(step); else cv.remove();
  };
  requestAnimationFrame(step);
}

// festival days: a small festive line with the win ("🎄 Merry Christmas!"), gone in 2.6 s
function festPill() {
  const t = document.documentElement.dataset.festWin; if (!t) return;
  document.querySelector(".fx-fpill")?.remove();
  const d = document.createElement("div"); d.className = "fx-fpill"; d.setAttribute("role", "status"); d.textContent = t;
  document.body.append(d); setTimeout(() => d.remove(), 2600);
}

// ---------------------------------------------------------------- 🔒 the lock bar shines once
export function lockFlash(root = document) {
  if (calm()) return;
  const bar = root.querySelector(".lockbar.mine");
  if (!bar) return;
  bar.classList.remove("fx-just"); void bar.offsetWidth; bar.classList.add("fx-just");
  setTimeout(() => bar.classList.remove("fx-just"), 1300);
}

// ---------------------------------------------------------------- ▮ sidebar pill glides to the open page
// The pill is the open page's own link (.nav a.on::before in styles.css), not a separate box placed by measurement:
// when a number appears in the menu, a name wraps or the window changes, it moves with its link. Only the glide from
// the last page is animated here; without it (motion off, old browser) the pill is simply already in place.
let navLast = null;
export function navGlide() {
  const a = document.querySelector(".nav a.on"), old = navLast;
  navLast = a;
  if (!a || !old || a === old || !old.isConnected || calm() || !a.offsetHeight || !old.offsetHeight) return;
  try {
    a.animate([{ transform: `translateY(${old.offsetTop - a.offsetTop}px)`, height: old.offsetHeight + "px" }, { transform: "none", height: a.offsetHeight + "px" }],
      { duration: 340, easing: "cubic-bezier(.3,1.25,.4,1)", pseudoElement: "::before" });
  } catch { /* no animation on ::before here — the pill is in place anyway */ }
}

// ---------------------------------------------------------------- 🔔 a badge hops when its number goes up
const seen = new WeakMap();
export function bump(el) {
  if (!el) return;
  const n = parseInt(el.textContent, 10) || 0, was = seen.get(el);
  seen.set(el, n);
  if (calm() || was === undefined || n <= was || el.hidden) return;
  el.classList.remove("fx-bump"); void el.offsetWidth; el.classList.add("fx-bump");
}

// ---------------------------------------------------------------- 💧 ripple on primary buttons (one listener for the app)
let rippleOn = false;
export function initFx() {
  if (rippleOn) return; rippleOn = true;
  addEventListener("pointerdown", (e) => {
    if (calm() || e.button) return;
    const b = e.target.closest && e.target.closest(".btn.primary, .btn.good, .chip.on");
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2;
    const s = document.createElement("span");
    s.className = "fx-rip";
    s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    b.append(s);
    setTimeout(() => s.remove(), 600);
  }, { passive: true });
}
