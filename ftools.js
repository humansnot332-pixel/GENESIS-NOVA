// =====================================================================
//  ftools.js · the 📎 Files window — tools appear by themselves for the file you drop
//   • photos → compress / photos → 1 PDF / scan look / size + crop / as is
//   • PDFs   → join into 1 PDF (drag ⋮⋮ to set the order) / compress / pages (keep, rotate, split) /
//              stamp (company seal, my sign, CONFIDENTIAL, DRAFT, own text)
//   • Excel / CSV → PDF / CSV / .xlsx (pick the sheet, portrait / landscape)
//   • make: 🔳 UPI QR (amount from the quotation / OBF of a record chat) · 🧮 GST / margin
//   Everything runs on this phone / laptop before the upload — nothing goes to any outside site.
//   Used by Team Chat (📎, paste, drop) and support tickets ("Add photo / file").
//   Libraries load only when needed: pdf-lib.min.js, xlsx-style.min.js, html2canvas + jspdf, qrcode.js.
// =====================================================================
import { sb, S, h, L, ic, toast, loadScript } from "./core.js";

const MAXF = 25 * 1024 * 1024;          // the storage limit for one file
const MAXIN = 100 * 1024 * 1024;        // what a tool can take in (it comes out smaller)
const MAXV = 2 * 1024 * 1024 * 1024;     // a video going in (read from disk bit by bit — vtools.js)
let vtP = null;
const needVt = () => (vtP ||= import("./vtools.js").catch((e) => { vtP = null; throw e; }));
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round((n || 0) / 1024)) + " KB");
const $1 = (s, r = document) => r.querySelector(s);
// small copies of vtools' helpers, so drawing never waits for the video module
const vt_t = (s) => { s = Math.max(0, +s || 0); const m = Math.floor(s / 60), x = s - m * 60; return `${m}:${x < 10 ? "0" : ""}${x.toFixed(1)}`; };
const vt_p = (v) => { const m = String(v || "").trim().match(/^(?:(\d{1,3}):)?(\d{1,4}(?:\.\d+)?)$/); return m ? (+(m[1] || 0)) * 60 + +m[2] : null; };
let vtPlan = () => ({ w: 0, h: 0, est: 0 });
const vtReady = () => needVt().then((V) => { vtPlan = V.plan; }, () => {});
const $$1 = (s, r = document) => [...r.querySelectorAll(s)];
const base = (n) => String(n || "file").replace(/\.[A-Za-z0-9]{1,5}$/, "");
const today = () => new Date().toISOString().slice(0, 10);
const kindOf = (f) => {
  const t = f.type || "", n = (f.name || "").toLowerCase();
  if (/^image\/(jpeg|png|webp|gif|bmp|heic|heif)$/.test(t) || /\.(jpe?g|png|webp|bmp|heic|heif)$/.test(n)) return "img";
  if (t === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (/sheet|excel|csv/.test(t) || /\.(xlsx|xlsm|xls|csv|ods)$/.test(n)) return "xls";
  if (/^video\//.test(t) || /\.(mp4|mov|m4v|webm|mkv|avi|3gp|3g2|wmv|flv|mpe?g|ts|mts|m2ts|ogv|vob)$/.test(n)) return "vid";
  return "other";
};
const ICON = { img: "🖼", pdf: "📕", xls: "📗", vid: "🎞️", other: "📄" };

// ------------------------------------------------ a small window (same look as the chat's windows)
export function layer(title, body, foot, { wide = false } = {}) {
  const w = document.createElement("div"); w.className = "chx-layer";
  w.innerHTML = `<div class="chx-scrim"></div><div class="chx-box ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${h(title)}">
    <div class="chx-h"><b>${h(title)}</b><button class="btn ghost icon" data-x aria-label="${h(L("Band karo", "Close"))}">${ic("x")}</button></div>
    <div class="chx-b">${body}</div>${foot ? `<div class="chx-f">${foot}</div>` : ""}</div>`;
  const close = () => { w.remove(); removeEventListener("keydown", key, true); w.onclose?.(); };
  const key = (e) => { if (e.key === "Escape" && w === [...document.querySelectorAll(".chx-layer")].pop()) { e.stopPropagation(); close(); } };
  addEventListener("keydown", key, true);
  // the backdrop closes only for a tap that started on it (a drag / crop that ends outside the box must not close it)
  const sc = w.querySelector(".chx-scrim"); let downHere = false;
  w.addEventListener("pointerdown", (e) => { downHere = e.target === sc; }, true);
  sc.onclick = () => { if (downHere) close(); downHere = false; };
  w.querySelector("[data-x]").onclick = close;
  w.addEventListener("click", (e) => { if (e.target.closest("[data-cancel]")) close(); });
  document.body.append(w);
  w.close = close;
  return w;
}

// ------------------------------------------------ libraries, loaded on first use
let pdfLib = null, xlsLib = null, h2c = null, qrLib = null;
const needPdf = () => (pdfLib ||= loadScript("pdf-lib.min.js").then(() => { if (!window.PDFLib?.PDFDocument) throw new Error("PDF library"); }).catch((e) => { pdfLib = null; throw e; }));
const needXls = () => (xlsLib ||= loadScript("xlsx-style.min.js").then(() => { if (!window.XLSX?.read) throw new Error("Excel library"); }).catch((e) => { xlsLib = null; throw e; }));
const needH2c = () => (h2c ||= Promise.all([loadScript("html2canvas.min.js"), loadScript("jspdf.umd.min.js")]).then(() => { if (!window.html2canvas || !window.jspdf?.jsPDF) throw new Error("PDF library"); }).catch((e) => { h2c = null; throw e; }));
const needQr = () => (qrLib ||= import("./qrcode.js").then((m) => { const q = m.default || m.qrcode; q.stringToBytes = (s) => [...new TextEncoder().encode(s)]; return q; }).catch((e) => { qrLib = null; throw e; }));

// ------------------------------------------------ photos
/** a photo → JPEG; crop = {x,y,w,h} in the photo's own pixels; box = exact output size {w,h}; max = longest side */
export async function toJpeg(file, max = 1600, q = 0.72, bw = false, { crop = null, box = null } = {}) {
  const bmp = await createImageBitmap(file);
  const c = crop || { x: 0, y: 0, w: bmp.width, h: bmp.height };
  let ow, oh;
  if (box) { ow = box.w; oh = box.h; } else { const s = Math.min(1, max / Math.max(c.w, c.h)); ow = Math.round(c.w * s); oh = Math.round(c.h * s); }
  const cv = document.createElement("canvas"); cv.width = Math.max(1, ow); cv.height = Math.max(1, oh);
  const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
  g.imageSmoothingQuality = "high"; g.drawImage(bmp, c.x, c.y, c.w, c.h, 0, 0, cv.width, cv.height);
  bmp.close?.();
  if (bw) { const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data; for (let i = 0; i < p.length; i += 4) { const y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; const x = y > 150 ? 255 : y < 90 ? 0 : (y - 90) * 4.25; p[i] = p[i + 1] = p[i + 2] = x; } g.putImageData(d, 0, 0); }
  const blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", q)); return { blob, w: cv.width, h: cv.height, size: blob.size };
}
// photos → one A4 PDF: each photo is a JPEG page (written by hand, no library)
export function jpegsToPdf(list) {
  const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
  const put = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(`${n} 0 obj\n`); body(); put("\nendobj\n"); };
  put("%PDF-1.4\n");
  const n = list.length, pages = list.map((_, i) => 3 + i * 3);
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Kids [${pages.map((p) => p + " 0 R").join(" ")}] /Count ${n} >>`));
  for (let i = 0; i < n; i++) {
    const { w, h: hh, bytes } = list[i], pg = 3 + i * 3, ct = pg + 1, im = pg + 2;
    const s = Math.min(555 / w, 802 / hh), dw = (w * s).toFixed(2), dh = (hh * s).toFixed(2), x = ((595 - w * s) / 2).toFixed(2), y = ((842 - hh * s) / 2).toFixed(2);
    const cs = `q ${dw} 0 0 ${dh} ${x} ${y} cm /Im${i} Do Q`;
    obj(pg, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${ct} 0 R >>`));
    obj(ct, () => put(`<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`));
    obj(im, () => { put(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${hh} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`); put(bytes); put("\nendstream"); });
  }
  const xref = len, total = 3 + n * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n` + Array.from({ length: total - 1 }, (_, i) => String(offs[i + 1]).padStart(10, "0") + " 00000 n \n").join(""));
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}
const SIZES = {
  dp: { w: 640, h: 640, label: () => L("WhatsApp DP 640", "WhatsApp DP 640") },
  web: { max: 1200, label: () => L("Website 1200 px", "Website 1200 px") },
  pass: { w: 413, h: 531, label: () => L("Passport 35×45", "Passport 35×45") },
  own: { label: () => L("Apna size…", "Own size…") },
};
// the centre part of a photo with the shape w:h
const centre = (W, H, w, hh) => { const r = w / hh; return W / H > r ? { x: Math.round((W - H * r) / 2), y: 0, w: Math.round(H * r), h: H } : { x: 0, y: Math.round((H - W / r) / 2), w: W, h: Math.round(W / r) }; };

// tap a photo → draw a box on it (move it, pull its corners); → {x,y,w,h} in the photo's pixels, or null
function cropper(p, ratio = 0) {
  return new Promise((done) => {
    const w = layer(L("✂️ Photo kaato", "✂️ Crop the photo"), `
      <div class="tv-chips" id="crR">${[[0, L("Free", "Free")], [1, "1:1"], [7 / 9, L("Passport", "Passport")], [16 / 9, "16:9"], [4 / 3, "4:3"]].map(([r, t]) => `<span class="tv-chip ${Math.abs(r - ratio) < 0.01 ? "on" : ""}" data-r="${r}">${t}</span>`).join("")}</div>
      <div class="tv-crop" id="crBox"><img src="${p.prev}" alt="" draggable="false"><div class="tv-crop-r" id="crRect"><i data-c="nw"></i><i data-c="ne"></i><i data-c="sw"></i><i data-c="se"></i></div></div>`,
      `<button class="btn" id="crReset">${h(L("Poori photo", "Whole photo"))}</button><span style="flex:1"></span><button class="btn" data-cancel>Cancel</button><button class="btn primary" id="crOk">${h(L("Theek hai", "Done"))}</button>`, { wide: true });
    let ok = false; w.onclose = () => !ok && done(undefined);
    const img = $1("img", w), rect = $1("#crRect", w);
    let r = null, W = 0, H = 0, nat = { w: 1, h: 1 };
    const paint = () => Object.assign(rect.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
    const fit = () => {
      W = img.clientWidth; H = img.clientHeight; nat = { w: img.naturalWidth, h: img.naturalHeight };
      const k = W / nat.w, c = p.crop;
      r = c ? { x: c.x * k, y: c.y * k, w: c.w * k, h: c.h * k } : ratio ? (() => { const q = centre(W, H, ratio, 1); return { x: q.x, y: q.y, w: q.w, h: q.h }; })() : { x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 };
      paint();
    };
    img.complete ? requestAnimationFrame(fit) : (img.onload = fit);
    $$1("[data-r]", w).forEach((b) => b.onclick = () => {
      ratio = +b.dataset.r; $$1("[data-r]", w).forEach((x) => x.classList.toggle("on", x === b));
      if (ratio) { const q = centre(r.w, r.h, ratio, 1); r = { x: r.x + q.x, y: r.y + q.y, w: q.w, h: q.h }; paint(); }
    });
    let drag = null;
    rect.addEventListener("pointerdown", (e) => { e.preventDefault(); rect.setPointerCapture(e.pointerId); drag = { c: e.target.dataset.c || "move", x: e.clientX, y: e.clientY, r: { ...r } }; });
    rect.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y, o = drag.r, MIN = 24;
      let n = { ...o };
      if (drag.c === "move") { n.x = Math.min(Math.max(0, o.x + dx), W - o.w); n.y = Math.min(Math.max(0, o.y + dy), H - o.h); }
      else {
        const L0 = drag.c.includes("w"), T0 = drag.c.includes("n");
        let x1 = L0 ? Math.min(Math.max(0, o.x + dx), o.x + o.w - MIN) : o.x, x2 = L0 ? o.x + o.w : Math.max(Math.min(W, o.x + o.w + dx), o.x + MIN);
        let y1 = T0 ? Math.min(Math.max(0, o.y + dy), o.y + o.h - MIN) : o.y, y2 = T0 ? o.y + o.h : Math.max(Math.min(H, o.y + o.h + dy), o.y + MIN);
        if (ratio) { const ww = x2 - x1, hh = ww / ratio; if (T0) y1 = Math.max(0, y2 - hh); else y2 = Math.min(H, y1 + hh); const h2 = y2 - y1; if (L0) x1 = x2 - h2 * ratio; else x2 = x1 + h2 * ratio; }
        n = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      }
      r = n; paint();
    });
    const up = () => { drag = null; }; rect.addEventListener("pointerup", up); rect.addEventListener("pointercancel", up);
    $1("#crReset", w).onclick = () => { ok = true; w.close(); done(null); };
    $1("#crOk", w).onclick = () => { const k = nat.w / W; ok = true; w.close(); done({ x: Math.round(r.x * k), y: Math.round(r.y * k), w: Math.max(1, Math.round(r.w * k)), h: Math.max(1, Math.round(r.h * k)) }); };
  });
}

// ------------------------------------------------ PDFs (pdf-lib)
const pnum = (x) => (x && typeof x.asNumber === "function" ? x.asNumber() : 0);
// PNG row filters (PDF Flate images with /Predictor ≥ 10)
function unpredict(src, colors, cols) {
  const bpr = colors * cols, rows = Math.floor(src.length / (bpr + 1)), out = new Uint8Array(rows * bpr);
  for (let y = 0; y < rows; y++) {
    const t = src[y * (bpr + 1)], s = y * (bpr + 1) + 1, o = y * bpr;
    for (let i = 0; i < bpr; i++) {
      const a = i >= colors ? out[o + i - colors] : 0, b = y ? out[o - bpr + i] : 0, c = y && i >= colors ? out[o - bpr + i - colors] : 0, x = src[s + i];
      let v = x;
      if (t === 1) v = x + a; else if (t === 2) v = x + b; else if (t === 3) v = x + ((a + b) >> 1);
      else if (t === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      out[o + i] = v & 255;
    }
  }
  return out;
}
/** makes the big pictures inside a PDF smaller (text and drawings stay sharp) → number of pictures made smaller */
async function shrinkPdf(doc, max = 1600, q = 0.66) {
  const { PDFName, PDFRawStream, PDFArray, PDFRef, decodePDFRawStream } = window.PDFLib;
  const ctx = doc.context, N = (s) => PDFName.of(s), all = ctx.enumerateIndirectObjects();
  const masks = new Set();
  for (const [, o] of all) if (o instanceof PDFRawStream) for (const k of ["SMask", "Mask"]) { const m = o.dict.get(N(k)); if (m instanceof PDFRef) masks.add(m.toString()); }
  let n = 0;
  for (const [ref, o] of all) {
    try {
      if (!(o instanceof PDFRawStream) || masks.has(ref.toString())) continue;
      const d = o.dict;
      if (String(d.get(N("Subtype"))) !== "/Image" || String(d.get(N("ImageMask"))) === "true" || d.get(N("Decode"))) continue;
      const W = pnum(d.lookup(N("Width"))), H = pnum(d.lookup(N("Height"))), bpc = pnum(d.lookup(N("BitsPerComponent")));
      if (W * H < 250000 || o.contents.length < 60000) continue;
      let f = d.lookup(N("Filter")); if (f instanceof PDFArray) { if (f.size() !== 1) continue; f = f.lookup(0); }
      f = String(f || "");
      let cs = d.lookup(N("ColorSpace")), comps = 0;
      if (cs instanceof PDFArray && String(cs.lookup(0)) === "/ICCBased") comps = pnum(cs.lookup(1)?.dict?.lookup(N("N")));
      else comps = { "/DeviceRGB": 3, "/DeviceGray": 1, "/CalRGB": 3, "/CalGray": 1 }[String(cs)] || 0;
      if (comps !== 1 && comps !== 3) continue;
      let src;
      if (f === "/DCTDecode") src = await createImageBitmap(new Blob([o.contents], { type: "image/jpeg" }));
      else if (f === "/FlateDecode" && bpc === 8) {
        let raw = decodePDFRawStream(o).decode();
        const dp = d.lookup(N("DecodeParms")), pred = dp ? pnum(dp.lookup(N("Predictor"))) : 0;
        if (pred >= 10) raw = unpredict(raw, comps, pnum(dp.lookup(N("Columns"))) || W); else if (pred > 1) continue;
        if (raw.length < W * H * comps) continue;
        const id = new ImageData(W, H), px = id.data;
        for (let i = 0, j = 0; i < W * H; i++, j += comps) { const k = i * 4; px[k] = raw[j]; px[k + 1] = raw[comps === 3 ? j + 1 : j]; px[k + 2] = raw[comps === 3 ? j + 2 : j]; px[k + 3] = 255; }
        src = await createImageBitmap(id);
      } else continue;
      const s = Math.min(1, max / Math.max(W, H)), cw = Math.max(1, Math.round(W * s)), ch = Math.max(1, Math.round(H * s));
      const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
      const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch); g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, cw, ch); src.close?.();
      const jb = new Uint8Array(await (await new Promise((r) => cv.toBlob(r, "image/jpeg", q))).arrayBuffer());
      if (jb.length > o.contents.length * 0.8) continue;
      const nd = { Type: "XObject", Subtype: "Image", Width: cw, Height: ch, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "DCTDecode" };
      const ns = ctx.stream(jb, nd); const sm = d.get(N("SMask")); if (sm) ns.dict.set(N("SMask"), sm);
      ctx.assign(ref, ns); n++;
    } catch { /* that picture stays as it was */ }
  }
  return n;
}
// "1-3, 5, 8-" → page indexes (0-based) in that order; null when it can't be read
function pageList(spec, count) {
  const s = String(spec || "").trim(); if (!s) return [...Array(count).keys()];
  const out = [];
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)?\s*(-)?\s*(\d+)?$/); if (!m || (!m[1] && !m[3])) return null;
    const a = m[1] ? +m[1] : 1, b = m[2] ? (m[3] ? +m[3] : count) : a;
    if (a < 1 || b < 1 || a > count || b > count) return null;
    for (let i = a; a <= b ? i <= b : i >= b; i += a <= b ? 1 : -1) out.push(i - 1);
  }
  return out.length ? out : null;
}
const dataBytes = (url) => Uint8Array.from(atob(String(url).split(",")[1] || ""), (c) => c.charCodeAt(0));
async function stampPdf(doc, { marks, where, text, seal, sign }) {
  const { StandardFonts, degrees, rgb } = window.PDFLib;
  const pages = doc.getPages(); if (!pages.length) return;
  const pick = where === "all" ? pages : where === "first" ? [pages[0]] : [pages[pages.length - 1]];
  const sealImg = marks.has("seal") && seal ? await doc.embedPng(dataBytes(seal)) : null;
  const signImg = marks.has("sign") && sign ? await doc.embedPng(dataBytes(sign)) : null;
  const words = [marks.has("conf") && "CONFIDENTIAL", marks.has("draft") && "DRAFT", marks.has("own") && String(text || "").replace(/[^\x20-\x7E]/g, "").trim().slice(0, 40)].filter(Boolean);
  const font = words.length ? await doc.embedFont(StandardFonts.HelveticaBold) : null;
  for (const pg of pick) {
    const mb = pg.getMediaBox(), W = mb.width, H = mb.height, X = mb.x, Y = mb.y;
    let right = X + W - 36;
    if (sealImg) { const w = Math.min(96, W * 0.18), hh = w * sealImg.height / sealImg.width; pg.drawImage(sealImg, { x: right - w, y: Y + 34, width: w, height: hh, opacity: 0.92 }); right -= w + 12; }
    if (signImg) { const w = Math.min(130, W * 0.24), hh = w * signImg.height / signImg.width; pg.drawImage(signImg, { x: right - w, y: Y + 38, width: w, height: hh }); }
    words.forEach((t, i) => {
      const a = Math.atan2(H, W), diag = Math.hypot(W, H), size = Math.min(110, (diag * 0.62) / Math.max(1, font.widthOfTextAtSize(t, 1)));
      const tw = font.widthOfTextAtSize(t, size), cx = X + W / 2, cy = Y + H / 2 + (i - (words.length - 1) / 2) * size * 1.3;
      pg.drawText(t, { x: cx - (tw / 2) * Math.cos(a) + (size / 3) * Math.sin(a), y: cy - (tw / 2) * Math.sin(a) - (size / 3) * Math.cos(a), size, font, color: rgb(0.75, 0.1, 0.1), opacity: 0.16, rotate: degrees((a * 180) / Math.PI) });
    });
  }
}

// ------------------------------------------------ my signature (kept on this device) + the company seal (Admin → Company)
const SIGN_KEY = "gn_my_sign";
const mySign = () => { try { return localStorage.getItem(SIGN_KEY) || ""; } catch { return ""; } };
let sealP = null;
const companySeal = () => (sealP ||= sb.from("settings").select("value").eq("key", "company_seal").maybeSingle().then((r) => r.data?.value?.img || "", () => ""));
export const forgetSeal = () => { sealP = null; };
/** a picture → transparent PNG data URL, white / near-white made see-through, at most `max` px */
export async function toStampPng(file, max = 600) {
  const bmp = await createImageBitmap(file), s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas"); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
  const g = cv.getContext("2d"); g.drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close?.();
  const d = g.getImageData(0, 0, cv.width, cv.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) { const m = Math.min(p[i], p[i + 1], p[i + 2]); if (m > 235) p[i + 3] = 0; else if (m > 200) p[i + 3] = Math.round(p[i + 3] * (235 - m) / 35); }
  g.putImageData(d, 0, 0);
  return cv.toDataURL("image/png");
}
function signPad() {
  return new Promise((done) => {
    const w = layer(L("✍️ Apna sign", "✍️ Your signature"), `
      <p class="mu" style="margin:0 0 8px;font-size:12.5px">${h(L("Ungli / mouse se sign karo, ya sign ki photo lagao. Ye sirf isi phone / laptop pe yaad rahega.", "Sign with a finger / the mouse, or add a photo of your signature. It is kept on this phone / laptop only."))}</p>
      <canvas class="tv-pad" id="spC" width="900" height="300"></canvas>
      <div class="row" style="margin-top:8px"><button class="btn sm" id="spClr">${h(L("Saaf karo", "Clear"))}</button><label class="btn sm" for="spIn">🖼 ${h(L("Sign ki photo", "Signature photo"))}</label><input type="file" id="spIn" accept="image/*" hidden></div>`,
      `<button class="btn" data-cancel>Cancel</button><button class="btn primary" id="spOk">${h(L("Save", "Save"))}</button>`);
    let ok = false, inked = false, photo = null; w.onclose = () => !ok && done("");
    const c = $1("#spC", w), g = c.getContext("2d");
    const clear = () => { g.clearRect(0, 0, c.width, c.height); inked = false; photo = null; };
    g.lineWidth = 5; g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#0b2a6b";
    const at = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    let down = false;
    c.addEventListener("pointerdown", (e) => { e.preventDefault(); c.setPointerCapture(e.pointerId); down = true; if (photo) clear(); g.beginPath(); g.moveTo(...at(e)); });
    c.addEventListener("pointermove", (e) => { if (!down) return; g.lineTo(...at(e)); g.stroke(); inked = true; });
    const up = () => { down = false; }; c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    $1("#spClr", w).onclick = clear;
    $1("#spIn", w).onchange = async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      try { photo = await toStampPng(f, 900); const im = new Image(); im.onload = () => { g.clearRect(0, 0, c.width, c.height); const s = Math.min(c.width / im.width, c.height / im.height); g.drawImage(im, (c.width - im.width * s) / 2, (c.height - im.height * s) / 2, im.width * s, im.height * s); }; im.src = photo; }
      catch { toast(L("Ye photo nahi khuli", "This photo couldn't be opened"), true); }
    };
    $1("#spOk", w).onclick = () => {
      if (!inked && !photo) return toast(L("Pehle sign karo", "Sign first"), true);
      // trim the empty edges
      const d = g.getImageData(0, 0, c.width, c.height).data; let x1 = c.width, y1 = c.height, x2 = 0, y2 = 0;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 20) { if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
      if (x2 <= x1 || y2 <= y1) return toast(L("Pehle sign karo", "Sign first"), true);
      const o = document.createElement("canvas"); o.width = x2 - x1 + 12; o.height = y2 - y1 + 12; o.getContext("2d").drawImage(c, x1 - 6, y1 - 6, o.width, o.height, 0, 0, o.width, o.height);
      const url = o.toDataURL("image/png");
      try { localStorage.setItem(SIGN_KEY, url); } catch { /* still used this time */ }
      ok = true; w.close(); done(url);
    };
  });
}

// ------------------------------------------------ Excel / CSV
async function readBook(file) {
  await needXls();
  const n = file.name.toLowerCase(), buf = await file.arrayBuffer();
  if (n.endsWith(".csv") || /csv/.test(file.type)) return window.XLSX.read(new TextDecoder().decode(buf), { type: "string", raw: true });
  return window.XLSX.read(new Uint8Array(buf), { type: "array" });
}
const sheetRows = (ws) => {
  const rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", blankrows: false });
  let cols = 0; rows.forEach((r) => { for (let i = r.length - 1; i >= 0; i--) if (String(r[i]).trim()) { cols = Math.max(cols, i + 1); break; } });
  return rows.filter((r) => r.some((x) => String(x).trim())).map((r) => Array.from({ length: cols }, (_, i) => r[i] ?? ""));
};
/** sheets → one A4 PDF (a table, header row on every page) */
async function sheetsToPdf(sheets, { land = false, fit = true } = {}) {
  await needH2c();
  const PW = land ? 1123 : 794, PH = land ? 794 : 1123, PAD = 34;
  const { jsPDF } = window.jspdf, pdf = new jsPDF({ unit: "pt", format: "a4", orientation: land ? "landscape" : "portrait", compress: true });
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
  const stage = document.createElement("div"); stage.className = "pdf-stage tv-xstage"; stage.setAttribute("aria-hidden", "true"); document.body.append(stage);
  let pages = 0;
  try {
    for (const { name, rows } of sheets) {
      if (!rows.length) continue;
      const head = rows[0], body = rows.slice(1, 5001);
      let fs = 11;
      const mk = () => { const pg = document.createElement("div"); pg.className = "tv-xpage"; Object.assign(pg.style, { width: PW + "px", height: PH + "px", padding: PAD + "px", fontSize: fs + "px" }); stage.replaceChildren(pg); return pg; };
      const table = (rs) => `<div class="tv-xt">${h(name)}</div><table><thead><tr>${head.map((c) => `<th>${h(c)}</th>`).join("")}</tr></thead><tbody>${rs.map((r) => `<tr>${r.map((c) => `<td>${h(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      if (fit) { // smaller letters until the widest table fits the page
        const pg = mk(); pg.innerHTML = table(body.slice(0, 200));
        while (fs > 6 && pg.querySelector("table").scrollWidth > PW - 2 * PAD + 1) { fs -= 0.5; pg.style.fontSize = fs + "px"; }
      }
      let i = 0;
      while (i < body.length || (i === 0 && !body.length)) {
        const pg = mk(); pg.innerHTML = table([]); const tb = pg.querySelector("tbody");
        while (i < body.length) {
          const tr = document.createElement("tr"); tr.innerHTML = body[i].map((c) => `<td>${h(c)}</td>`).join(""); tb.append(tr);
          if (pg.scrollHeight > PH + 1 && tb.rows.length > 1) { tr.remove(); break; }
          i++;
        }
        const cv = await window.html2canvas(pg, { scale: 1.6, backgroundColor: "#ffffff", logging: false, windowWidth: PW });
        if (pages) pdf.addPage("a4", land ? "landscape" : "portrait");
        pdf.addImage(cv.toDataURL("image/jpeg", 0.72), "JPEG", 0, 0, pw, ph, undefined, "FAST"); pages++;
        if (!body.length || pages > 300) break;
      }
    }
  } finally { stage.remove(); }
  return { blob: pdf.output("blob"), pages };
}

// =====================================================================
//  The 📎 Files window
//   send({ text, files: [{ name, blob, conv?, w?, h? }] }) → true when sent
//   opts: start (files) · text (show the message box) · make (UPI QR / GST buttons) · rec ({type,id} of a record chat)
// =====================================================================
export function openFiles({ start = null, send, text = true, make = false, rec = null, title = null } = {}) {
  const items = [];             // { f, kind, prev, out, crop, err, wb, info }
  const touched = new Set();
  const st = {
    img: { mode: "compress", size: "web", own: 1000 },
    pdf: { merge: false, small: false, pages: false, stamp: false, keep: "", rot: 0, split: false, marks: new Set(), where: "last", text: "" },
    xls: { to: "pdf", sheet: 0, land: false, fit: true },
    vid: { mode: "as", q: "auto", gifW: 480, gifFps: 10, sel: 0 },
  };
  const ctl = new AbortController();   // closing the window stops a video that is being made
  let pdfRes = null, pdfJob = null, pdfVer = 0, timer = 0;
  const w = layer(title || L("📎 Files bhejo — tools apne aap", "📎 Send files — tools by themselves"), `
    <div class="chv-drop" id="cvDrop">
      <span class="cvd-ic">${ic("upload")}</span>
      <div class="cvd-t"><b><span class="cvd-pc">${h(L("Files yahan chhodo", "Drop files here"))}</span><span class="cvd-ph">${h(L("Files jodo", "Add files"))}</span><span class="cvd-more">${h(L("Aur files jodo", "Add more files"))}</span></b><small>${h(L("Photo, PDF, Excel ya video — ek saath kai files", "Photo, PDF, Excel or video — several at once"))}</small></div>
      <div class="cvd-b"><button type="button" class="btn primary" id="cvPick">${ic("folder")}${h(L("Files chuno", "Choose files"))}</button>
        <button type="button" class="btn" id="cvCam">${ic("camera")}${h(L("Camera", "Camera"))}</button>${navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder ? `<button type="button" class="btn" id="cvRec">${ic("video")}${h(L("Screen record", "Screen record"))}</button>` : ""}</div></div>
    ${make ? `<div class="cvd-or"><span>${h(L("ya naya banao", "or make"))}</span></div>
    <div class="cvd-mk"><button type="button" id="mkQr"><i>${ic("qr")}</i><span><b>UPI QR</b><small>${h(L("Customer scan karke pay kare", "The customer scans to pay"))}</small></span></button>
      <button type="button" id="mkGst"><i>${ic("calc")}</i><span><b>${h(L("GST / margin", "GST / margin"))}</b><small>${h(L("Rate ka hisaab lagao", "Work out a rate"))}</small></span></button></div>` : ""}
    <div id="cvList"></div><div id="cvTools"></div>
    ${text ? `<input class="input" id="cvText" maxlength="4000" placeholder="${h(L("Saath mein message (optional)", "A message with it (optional)"))}" style="margin-top:10px">` : ""}
    <p class="mu" id="cvNote" style="font-size:12px;margin:8px 0 0"></p>
    <input type="file" id="cvIn" multiple hidden><input type="file" id="cvCamIn" accept="image/*" capture="environment" hidden>`,
    `<button class="btn" data-cancel>Cancel</button><button class="btn primary" id="cvGo" disabled>${h(L("Bhejo", "Send"))}</button>`, { wide: true });
  w.onclose = () => { ctl.abort(); items.forEach((p) => { p.prev && URL.revokeObjectURL(p.prev); p.url && URL.revokeObjectURL(p.url); }); };
  const of = (k) => items.filter((p) => p.kind === k && !p.err);

  const add = async (fs) => {
    for (const f of fs) {
      const kind = kindOf(f), lim = kind === "img" || kind === "pdf" || kind === "xls" ? MAXIN : kind === "vid" ? MAXV : MAXF;
      if (f.size > lim) { toast(`${f.name}: ${L(`${kb(lim)} se badi file nahi`, `files over ${kb(lim)} can't go`)}`, true); continue; }
      const p = { f, kind, prev: kind === "img" ? URL.createObjectURL(f) : null, out: null, crop: null };
      items.push(p);
      if (kind === "vid") vtReady().then(needVt).then((V) => V.probe(f)).then((info) => { p.info = info; if (info.light && info.video) p.url = URL.createObjectURL(f); autoPick(); draw(); }, () => { p.info = { light: false }; autoPick(); draw(); });
      if (kind === "xls") readBook(f).then((wb) => { p.wb = wb; const ws = wb.Sheets[wb.SheetNames[0]]; p.info = `${wb.SheetNames.length} ${L("sheet", wb.SheetNames.length > 1 ? "sheets" : "sheet")} · ${sheetRows(ws).length} ${L("rows", "rows")}`; draw(); }, () => { p.err = L("Ye Excel khul nahi rahi — waise hi jaayegi", "This Excel won't open — it goes as is"); p.kind = "other"; draw(); });
    }
    autoPick(); await refresh();
  };
  // the best tools, picked by themselves (until the person changes them)
  const autoPick = () => {
    const pdfs = of("pdf"), tot = pdfs.reduce((a, p) => a + p.f.size, 0);
    if (!touched.has("merge")) st.pdf.merge = pdfs.length > 1;
    if (!touched.has("small")) st.pdf.small = pdfs.some((p) => p.f.size > 1.5 * 1048576) || tot > MAXF;
    const vids = of("vid").filter((p) => p.info);
    if (!touched.has("vid") && vids.length) st.vid.mode = vids.some((p) => p.f.size > MAXF || !p.info.light) ? "small" : vids.some((p) => p.info.fmt !== "MP4" || (p.info.video && p.info.vcodec !== "avc")) ? "mp4" : "as";
    if (st.vid.mode === "as" && vids.some((p) => p.f.size > MAXF)) st.vid.mode = "small";
  };
  const refresh = async () => { await runImgs(); queuePdf(); draw(); };

  // ---------- photos
  const runImgs = async () => {
    const m = st.img.mode;
    for (const p of of("img")) {
      p.out = null; if (m === "as") continue;
      try {
        if (m === "size") {
          const z = SIZES[st.img.size], bmp = await createImageBitmap(p.f), W = bmp.width, H = bmp.height; bmp.close?.();
          if (z.w) p.out = await toJpeg(p.f, 0, 0.86, false, { crop: p.crop || centre(W, H, z.w, z.h), box: { w: z.w, h: z.h } });
          else p.out = await toJpeg(p.f, z.max || Math.max(100, Math.min(6000, +st.img.own || 1000)), 0.86, false, { crop: p.crop });
        } else {
          p.out = await toJpeg(p.f, m === "scan" ? 2000 : 1600, m === "scan" ? 0.62 : 0.72, m === "scan", { crop: p.crop });
          if (m === "compress" && !p.crop && p.out.size >= p.f.size) p.out = null;
        }
      } catch { p.out = null; }
    }
  };

  // ---------- PDFs: worked out in the background whenever a choice changes
  const pdfBusy = () => st.pdf.merge || st.pdf.small || st.pdf.pages || st.pdf.stamp;
  const queuePdf = () => {
    pdfRes = null; const v = ++pdfVer;
    clearTimeout(timer);
    if (!of("pdf").length || !pdfBusy()) { pdfJob = null; return; }
    pdfJob = new Promise((ok) => { timer = setTimeout(() => buildPdfs(v).then(ok, (e) => { if (v === pdfVer) { pdfRes = { err: e?.message || String(e) }; draw(); } ok(); }), 350); });
  };
  const buildPdfs = async (v) => {
    await needPdf();
    const { PDFDocument, degrees } = window.PDFLib, P = st.pdf;
    const pdfs = of("pdf"), docs = [];
    for (const p of pdfs) {
      try { p.doc ||= await PDFDocument.load(await p.f.arrayBuffer(), { updateMetadata: false }); p.pages = p.doc.getPageCount(); docs.push(p); }
      catch (e) { p.err = /encrypt/i.test(e?.message || "") ? L("🔒 Password wala PDF — waise hi jaayega", "🔒 A password PDF — it goes as is") : L("Ye PDF khul nahi raha — waise hi jaayega", "This PDF won't open — it goes as is"); }
      if (v !== pdfVer) return;
    }
    if (!docs.length) { pdfRes = { list: [] }; draw(); return; }
    const groups = P.merge && docs.length > 1 ? [{ name: `${base(docs[0].f.name)}_full.pdf`, src: docs }] : docs.map((p) => ({ name: p.f.name.replace(/\.pdf$/i, "") + ".pdf", src: [p] }));
    const seal = P.marks.has("seal") ? await companySeal() : "", sign = P.marks.has("sign") ? mySign() : "";
    const out = [];
    for (const g of groups) {
      let doc = await PDFDocument.create();
      for (const p of g.src) (await doc.copyPages(p.doc, p.doc.getPageIndices())).forEach((pg) => doc.addPage(pg));
      const before = g.src.reduce((a, p) => a + p.f.size, 0), count = doc.getPageCount();
      if (P.pages) {
        const keep = pageList(P.keep, count);
        if (!keep) throw new Error(L(`Pages samajh nahi aaye — 1 se ${count} ke beech likho, jaise 1-3, 5`, `Couldn't read the pages — use 1 to ${count}, like 1-3, 5`));
        if (keep.length !== count || keep.some((x, i) => x !== i)) { const nd = await PDFDocument.create(); (await nd.copyPages(doc, keep)).forEach((pg) => nd.addPage(pg)); doc = nd; }
        if (P.rot) doc.getPages().forEach((pg) => pg.setRotation(degrees((pg.getRotation().angle + P.rot) % 360)));
      }
      if (P.small) await shrinkPdf(doc);
      if (P.stamp && P.marks.size) await stampPdf(doc, { marks: P.marks, where: P.where, text: P.text, seal, sign });
      if (v !== pdfVer) return;
      const nm = g.name.replace(/\.pdf$/i, "");
      if (P.pages && P.split && doc.getPageCount() > 1) {
        const n = Math.min(doc.getPageCount(), 50);
        for (let i = 0; i < n; i++) { const one = await PDFDocument.create(); const [pg] = await one.copyPages(doc, [i]); one.addPage(pg); const b = new Blob([await one.save()], { type: "application/pdf" }); out.push({ name: `${nm}_p${i + 1}.pdf`, blob: b, pages: 1, before: 0 }); }
      } else {
        let b = new Blob([await doc.save()], { type: "application/pdf" });
        const only = g.src.length === 1 && !P.pages && !(P.stamp && P.marks.size);
        if (only && b.size >= before) b = g.src[0].f;   // nothing to gain — keep the original
        out.push({ name: `${nm}.pdf`, blob: b, pages: doc.getPageCount(), before });
      }
      if (v !== pdfVer) return;
    }
    pdfRes = { list: out }; draw();
  };

  // ---------- drawing
  const opt = (k, on, a, b, attr = "data-o") => `<button type="button" class="chv-opt ${on ? "on" : ""}" ${attr}="${k}"><b>${h(a)}</b><span>${h(b)}</span></button>`;
  const chip = (k, on, t, attr) => `<span class="tv-chip ${on ? "on" : ""}" ${attr}="${h(k)}" role="button" tabindex="0">${t}</span>`;
  const auto = (t) => `<div class="tv-auto">✨ <span>${t}</span></div>`;
  function draw() {
    $1("#cvDrop", w).classList.toggle("has", items.length > 0);   // files are in → the box gets small
    const imgs = of("img"), pdfs = of("pdf"), xls = of("xls"), P = st.pdf, merge = P.merge && pdfs.length > 1;
    $1("#cvList", w).innerHTML = items.map((p, i) => {
      const grip = p.kind === "pdf" && !p.err && merge;
      const vi = p.kind === "vid" ? (p.info ? (p.info.dur ? ` · ${vt_t(p.info.dur)}${p.info.w ? ` · ${p.info.w}×${p.info.h}` : ""}` : "") + (p.info.light ? "" : ` · ${h(L("bhaari engine", "heavy engine"))}`) : ` · ⏳`) : "";
      const sub = p.err ? `<span class="bad">${h(p.err)}</span>` : `${kb(p.f.size)}${vi}${p.info && p.kind !== "vid" ? " · " + h(p.info) : ""}${p.pages ? ` · ${p.pages} ${L("pages", "pages")}` : ""}${p.out ? ` → <b class="ok">${kb(p.out.size)}</b>${p.out.size < p.f.size ? ` (${Math.max(0, Math.round((1 - p.out.size / p.f.size) * 100))}% ${h(L("chhota", "smaller"))})` : ""}` : ""}`;
      const vsel = p.kind === "vid" && of("vid").length > 1 ? ` data-vsel="${of("vid").indexOf(p)}"` : "";
      return `<div class="chv-fl ${grip ? "g" : ""} ${vsel && of("vid").indexOf(p) === st.vid.sel ? "sel" : ""}" data-i="${i}"${vsel}>${grip ? `<span class="tv-grip" data-grip="${i}" title="${h(L("Pakad ke upar / neeche karo", "Drag up / down"))}">⋮⋮</span>` : ""}${p.prev ? `<button type="button" class="tv-thumb" data-crop="${i}" title="${h(L("Tap karke kaato", "Tap to crop"))}"><img src="${p.prev}" alt="">${p.crop ? "<i>✂️</i>" : ""}</button>` : `<span class="fi">${ICON[p.kind]}</span>`}
        <div><b>${h(p.f.name)}</b><small class="mu">${sub}</small></div><button class="btn ghost icon sm" data-rm="${i}" aria-label="Remove">${ic("x")}</button></div>`;
    }).join("");
    let t = "";
    // photos
    if (imgs.length) {
      const m = st.img.mode;
      t += auto(m === "compress" && !touched.has("img") ? L(`<b>${imgs.length} photo mile</b> → apne aap <b>chhota</b> kar diye (padhne layak rahenge). Photo pe tap karke kaat bhi sakte ho.`, `<b>${imgs.length} photo${imgs.length > 1 ? "s" : ""}</b> → made <b>smaller</b> by themselves (still readable). Tap a photo to crop it.`) : L("Photo pe tap karke kaat sakte ho.", "Tap a photo to crop it."));
      t += `<div class="chv-opts c5">${[["compress", L("🗜 Chhota karo", "🗜 Compress"), L("3 MB → ~300 KB", "3 MB → ~300 KB")], ["pdf", L("📕 Photos → 1 PDF", "📕 Photos → 1 PDF"), L("Saare ek A4 PDF mein", "All in one A4 PDF")], ["scan", L("📄 Scan jaisa", "📄 Scan look"), L("Saaf black & white", "Clean black & white")], ["size", L("📐 Size / crop", "📐 Size / crop"), L("Size badlo, kaato", "Resize, crop")], ["as", L("📎 Waise hi", "📎 As is"), L("Koi badlaav nahi", "No changes")]].map(([k, a, b]) => opt(k, m === k, a, b, "data-im")).join("")}</div>`;
      if (m === "size") t += `<div class="tv-sub"><span class="t">📐 ${h(L("SIZE", "SIZE"))}</span><div class="tv-chips">${Object.keys(SIZES).map((k) => chip(k, st.img.size === k, h(SIZES[k].label()), "data-sz")).join("")}</div>
        ${st.img.size === "own" ? `<label class="row" style="gap:8px;font-size:13px">${h(L("Lambi side (px)", "Longest side (px)"))} <input class="input" id="szOwn" type="number" min="100" max="6000" value="${h(st.img.own)}" style="width:110px"></label>` : ""}</div>`;
    }
    // PDFs
    if (pdfs.length) {
      const picks = [merge && L("1 PDF mein jodo", "join into 1 PDF"), P.small && L("chhota karo", "compress")].filter(Boolean);
      t += auto(pdfs.length > 1 ? L(`<b>${pdfs.length} PDF mile</b>${picks.length ? ` → apne aap chuna: <b>${picks.join(" + ")}</b>` : ""}.${merge ? " Order badalna ho to ⋮⋮ pakad ke khiskao." : ""}`, `<b>${pdfs.length} PDFs</b>${picks.length ? ` → picked by itself: <b>${picks.join(" + ")}</b>` : ""}.${merge ? " To change the order, drag ⋮⋮." : ""}`)
        : P.small && !touched.has("small") ? L(`<b>Bada PDF</b> → apne aap <b>chhota karo</b> chuna.`, `<b>A big PDF</b> → <b>compress</b> picked by itself.`) : L("PDF mila → chhota karna, pages ya stamp ho to chuno.", "A PDF → pick compress, pages or a stamp if needed."));
      t += `<div class="chv-opts">${pdfs.length > 1 ? opt("merge", P.merge, L("🔗 1 PDF mein jodo", "🔗 Join into 1 PDF"), L("Sab ek file mein, isi order mein", "All in one file, in this order")) : ""}${opt("small", P.small, L("🗜 Chhota karo", "🗜 Compress"), L("Mail / WhatsApp layak size", "Mail / WhatsApp size"))}${opt("pages", P.pages, L("✂️ Pages", "✂️ Pages"), L("Rakho / hatao / ghumao", "Keep / remove / rotate"))}${opt("stamp", P.stamp, L("🖋 Stamp / sign", "🖋 Stamp / sign"), L("Seal, sign, watermark", "Seal, sign, watermark"))}</div>`;
      if (P.pages) t += `<div class="tv-sub"><span class="t">✂️ ${h(L("PAGES", "PAGES"))}</span>
        <label style="display:grid;gap:4px;font-size:12.5px">${h(L("Kaunse pages rakhne hain (khali = saare)", "Pages to keep (empty = all)"))}<input class="input" id="pgKeep" maxlength="200" placeholder="${h(L("jaise 1-3, 5, 8-", "like 1-3, 5, 8-"))}" value="${h(P.keep)}"></label>
        <div class="tv-chips">${[[0, L("Seedha", "Upright")], [90, "↻ 90°"], [180, "↻ 180°"], [270, "↺ 90°"]].map(([r, tx]) => chip(r, P.rot === r, h(tx), "data-rot")).join("")}</div>
        <label class="check" style="font-size:13px"><input type="checkbox" id="pgSplit" ${P.split ? "checked" : ""}> ${h(L("Har page alag file", "Each page a separate file"))}</label></div>`;
      if (P.stamp) {
        const has = (k) => P.marks.has(k);
        t += `<div class="tv-sub"><span class="t">🖋 ${h(L("STAMP / SIGN", "STAMP / SIGN"))}</span>
          <div class="tv-chips">${chip("seal", has("seal"), "🔵 " + h(L("Company seal", "Company seal")), "data-mk")}${chip("sign", has("sign"), "✍️ " + h(L("Mera sign", "My sign")), "data-mk")}${chip("conf", has("conf"), "CONFIDENTIAL", "data-mk")}${chip("draft", has("draft"), "DRAFT", "data-mk")}${chip("own", has("own"), "+ " + h(L("Apna text", "Own text")), "data-mk")}</div>
          ${has("own") ? `<input class="input" id="stText" maxlength="40" placeholder="${h(L("Jaise: COPY FOR GENESIS (English mein)", "Like: COPY FOR GENESIS"))}" value="${h(P.text)}">` : ""}
          <div class="tv-chips">${[["last", L("Sirf aakhri page", "Last page only")], ["all", L("Har page", "Every page")], ["first", L("Pehla page", "First page")]].map(([k, tx]) => chip(k, P.where === k, h(tx), "data-wh")).join("")}</div>
          ${has("sign") && mySign() ? `<button type="button" class="linkbtn" id="stSign">✏️ ${h(L("Sign badlo", "Change sign"))}</button>` : ""}
          <small class="mu">${h(L("Seal aur sign page ke neeche daayein kone mein; CONFIDENTIAL / DRAFT halke se tircha beech mein.", "Seal and sign go at the bottom right; CONFIDENTIAL / DRAFT goes lightly across the middle."))}</small></div>`;
      }
      if (pdfBusy()) {
        const r = pdfRes;
        t += `<div class="tv-sum">${!r ? `<span>⏳ ${h(L("PDF ban raha hai…", "Making the PDF…"))}</span>` : r.err ? `<span class="bad">${h(r.err)}</span>`
          : r.list.length > 3 ? `<span>📕 <b>${r.list.length} ${h(L("PDF files", "PDF files"))}</b></span><span class="ok">${kb(r.list.reduce((a, x) => a + x.blob.size, 0))}</span>`
          : r.list.map((x) => `<span>📕 <b>${h(x.name)}</b> · ${x.pages} ${h(L("pages", "pages"))}</span><span>${x.before ? `${kb(x.before)} → ` : ""}<span class="ok">${kb(x.blob.size)}</span>${x.blob.size > MAXF ? ` <span class="bad">${h(L("— 25 MB se bada!", "— over 25 MB!"))}</span>` : ""}</span>`).join("</div><div class=\"tv-sum\">")}</div>`;
      }
    }
    // Excel
    if (xls.length) {
      const X = st.xls, p0 = xls[0], n0 = p0.f.name.toLowerCase(), wb = p0.wb;
      t += auto(L(`<b>Excel mila</b> → kya banana hai chuno.`, `<b>An Excel file</b> → pick what to make.`));
      t += `<div class="chv-opts">${opt("pdf", X.to === "pdf", L("📄 PDF banao", "📄 Make a PDF"), L("Print / mail layak, A4", "For print / mail, A4"), "data-xt")}${!n0.endsWith(".csv") ? opt("csv", X.to === "csv", L("🧾 CSV banao", "🧾 Make a CSV"), L("Doosre software ke liye", "For other software"), "data-xt") : ""}${!n0.endsWith(".xlsx") ? opt("xlsx", X.to === "xlsx", L("📗 Excel (.xlsx)", "📗 Excel (.xlsx)"), L("CSV / purana .xls → naya", "CSV / old .xls → new"), "data-xt") : ""}${opt("as", X.to === "as", L("📎 Waise hi", "📎 As is"), L("Koi badlaav nahi", "No changes"), "data-xt")}</div>`;
      if (wb && X.to !== "as" && X.to !== "xlsx") t += `<div class="tv-sub"><span class="t">${h(L("KAUNSI SHEET", "WHICH SHEET"))}${xls.length > 1 ? ` · ${h(L("har Excel mein", "in every Excel"))}` : ""}</span>
        ${wb.SheetNames.length > 1 ? `<div class="tv-chips">${wb.SheetNames.slice(0, 12).map((s, i) => chip(i, X.sheet === i, h(s), "data-sh")).join("")}${chip(-1, X.sheet === -1, h(L("Saari sheets", "All sheets")), "data-sh")}</div>` : `<small class="mu">${h(wb.SheetNames[0])}</small>`}
        ${X.to === "pdf" ? `<div class="tv-chips">${chip("p", !X.land, h(L("Khada (portrait)", "Portrait")), "data-ld")}${chip("l", X.land, h(L("Leta (landscape)", "Landscape")), "data-ld")}${chip("fit", X.fit, h(L("Page mein fit", "Fit to page")), "data-fit")}</div>` : ""}</div>`;
    }
    // videos
    const vids = of("vid");
    if (vids.length) t += vidTools(vids);
    $1("#cvTools", w).innerHTML = t;
    const any = imgs.length || pdfs.length || xls.length || vids.length;
    $1("#cvNote", w).textContent = any ? L("🔒 Sab kuch aapke phone / laptop pe hi hota hai — upload se pehle. File kahin bahar nahi jaati.", "🔒 All of this happens on your own phone / laptop, before the upload. The file goes nowhere else.") : make || !items.length ? L("File daalte hi uske kaam ke tools apne aap aa jaayenge.", "Add a file and its tools show up by themselves.") : "";
    const go = $1("#cvGo", w), making = (imgs.length && st.img.mode === "pdf") || (pdfs.length && pdfBusy()) || (xls.length && st.xls.to !== "as");
    go.disabled = !items.length || (pdfs.length && pdfBusy() && !pdfRes) || !!pdfRes?.err || vids.some((p) => !p.info) || (st.vid.mode === "as" && vids.some((p) => p.f.size > MAXF));
    go.textContent = making || (vids.length && st.vid.mode !== "as") ? L("✨ Banao aur bhejo", "✨ Make and send") : L("Bhejo", "Send");
    wire();
  }
  function vidTools(vids) {
    const V = st.vid; let t = "";
    if (vids.some((p) => !p.info)) return auto(L("⏳ Video dekh rahe hain…", "⏳ Looking at the video…"));
    if (V.sel >= vids.length) V.sel = 0;
    const p = vids[V.sel], i = p.info, big = vids.some((x) => x.f.size > MAXF), heavyAny = vids.some((x) => !x.info.light);
    const what = { small: L("chhota karke MP4 (25 MB ke andar)", "made smaller as MP4 (under 25 MB)"), mp4: L("MP4 mein badla (har phone / laptop pe chalega)", "turned into MP4 (plays everywhere)"), as: L("waise hi", "as is") }[V.mode];
    t += auto(touched.has("vid") ? (vids.length > 1 ? L("Video pe tap karke chuno kaunsa kaatna hai.", "Tap a video to pick which one to trim.") : L("Neeche se kaato, photo nikaalo ya GIF banao.", "Trim below, take a photo or make a GIF."))
      : L(`<b>${vids.length > 1 ? vids.length + " video" : "Video"} mila${big ? " (25 MB se bada)" : ""}</b> → apne aap <b>${what}</b> chuna.${heavyAny ? " Ye format browser khud nahi kholta — bhaari engine lagega (pehli baar ~32 MB aayega)." : ""}`,
        `<b>${vids.length > 1 ? vids.length + " videos" : "A video"}${big ? " (over 25 MB)" : ""}</b> → <b>${what}</b> picked by itself.${heavyAny ? " The browser can't open this format itself — the heavy engine is used (~32 MB the first time)." : ""}`));
    const O = [["small", L("🗜 Chhota karo", "🗜 Compress"), L("MP4, 25 MB ke andar", "MP4, under 25 MB")], ["mp4", L("🎬 MP4 banao", "🎬 Make MP4"), L("Har jagah chale", "Plays everywhere")], ["gif", L("🎞 GIF banao", "🎞 Make a GIF"), L(`${15} sec tak, bina awaaz`, "Up to 15 s, no sound")],
      ["audio", L("🔊 Sirf awaaz", "🔊 Sound only"), L("Audio file (M4A / MP3)", "Audio file (M4A / MP3)")], ["frame", L("🖼 Photo nikaalo", "🖼 Take a photo"), L("Video ka ek frame", "One frame of the video")], ["as", L("📎 Waise hi", "📎 As is"), big ? L("25 MB se badi — nahi jaayegi", "Over 25 MB — can't go") : L("Koi badlaav nahi", "No changes")]];
    t += `<div class="chv-opts c6">${O.map(([k, a, b]) => `<button type="button" class="chv-opt ${V.mode === k ? "on" : ""}" data-vm="${k}" ${k === "as" && big ? "disabled" : ""}><b>${h(a)}</b><span>${h(b)}</span></button>`).join("")}</div>`;
    if (V.mode === "as") return t;
    const dur = i.dur || 0, tr = p.trim, len = tr ? tr[1] - tr[0] : dur;
    t += `<div class="tv-sub tv-vbox">${p.url ? `<video class="tv-vid" id="vPlay" src="${p.url}" controls playsinline preload="metadata"></video>` : `<div class="tv-novid">🎞 ${h(L("Is format ka preview browser nahi dikha sakta — time likh ke kaato.", "The browser can't preview this format — type the times to trim."))}</div>`}`;
    if (V.mode === "frame") {
      t += p.url ? `<small class="mu">⏸ ${h(L("Video ko wahan roko jahan ki photo chahiye", "Pause the video where you want the photo"))} — <b id="vAtT">${h(vt_t(p.at || 0))}</b></small>`
        : `<label class="tv-tin">${h(L("Kis second ki photo", "Photo at (m:ss)"))} <input class="input" id="vAt" value="${h(vt_t(p.at || 0))}" inputmode="decimal"></label>`;
    } else {
      t += `<div class="tv-trim"><span class="t">✂️ ${h(L("KAATO", "TRIM"))}</span>
        <label class="tv-tin">${h(L("Shuru", "Start"))} <input class="input" id="vS" value="${h(vt_t(tr ? tr[0] : 0))}" inputmode="decimal"></label>
        <label class="tv-tin">${h(L("Khatam", "End"))} <input class="input" id="vE" value="${h(vt_t(tr ? tr[1] : dur))}" inputmode="decimal"></label>
        ${p.url ? `<button type="button" class="btn sm" data-vset="s" title="${h(L("Video jahan ruka hai, wahan se shuru", "Start where the video is paused"))}">⇤ ${h(L("Yahan se shuru", "Start here"))}</button><button type="button" class="btn sm" data-vset="e" title="${h(L("Video jahan ruka hai, wahan khatam", "End where the video is paused"))}">${h(L("Yahan khatam", "End here"))} ⇥</button>` : ""}
        ${tr ? `<button type="button" class="linkbtn" data-vset="x">${h(L("Poora video", "Whole video"))}</button>` : ""}
        ${dur ? `<small class="mu">${h(tr ? L(`${vt_t(len)} ka hissa jaayega (poora ${vt_t(dur)})`, `${vt_t(len)} goes (of ${vt_t(dur)})`) : L(`Poora ${vt_t(dur)}`, `All ${vt_t(dur)}`))}</small>` : ""}</div>`;
    }
    if (V.mode === "small") t += `<div class="tv-chips">${[["auto", L("Auto (25 MB ke andar, best quality)", "Auto (under 25 MB, best quality)")], ["720", "720p"], ["480", L("480p (sabse chhota)", "480p (smallest)")]].map(([k, x]) => chip(k, V.q === k, h(x), "data-vq")).join("")}</div>`;
    if (V.mode === "gif") t += `<div class="tv-chips">${[[320, L("320 px (chhota)", "320 px (small)")], [480, "480 px"], [640, L("640 px (saaf)", "640 px (sharp)")]].map(([k, x]) => chip(k, V.gifW === k, h(x), "data-gw")).join("")}${[[10, "10 fps"], [15, L("15 fps (smooth)", "15 fps (smooth)")]].map(([k, x]) => chip(k, V.gifFps === k, h(x), "data-gf")).join("")}</div>
      ${len > 15 ? `<small class="mu">⚠️ ${h(L("GIF 15 sec tak hi — shuru ke 15 sec banenge. Upar se kaat lo.", "A GIF is up to 15 s — the first 15 s are used. Trim above."))}</small>` : ""}`;
    t += `</div>`;
    // what comes out
    if (V.mode === "small" || V.mode === "mp4") {
      t += `<div class="tv-sum">${vids.map((x) => {
        if (!x.info.dur) return `<span>🎞 <b>${h(x.f.name)}</b></span><span>${h(L("size convert ke baad pata chalega", "size shown after converting"))}</span>`;
        const pl = vtPlan(x.info, { mode: V.mode, q: V.q, trim: x.trim, maxB: MAXF });
        return `<span>🎞 <b>${h(x.f.name)}</b> · ${pl.w}×${pl.h}</span><span>${kb(x.f.size)} → ~<span class="${pl.est > MAXF ? "bad" : "ok"}">${kb(pl.est)}</span>${pl.low ? ` <span class="bad">${h(L("— lamba video, quality kam hogi; kaat ke bhejo", "— a long video, low quality; trim it"))}</span>` : ""}${pl.est > MAXF ? ` <span class="bad">${h(L("— 25 MB se upar, Chhota karo chuno", "— over 25 MB, pick Compress"))}</span>` : ""}</span>`;
      }).join('</div><div class="tv-sum">')}</div>`;
    }
    if (heavyAny) t += `<small class="mu">🐢 ${h(L("Bhaari engine slow hai: 1 minute ka video ~1–3 minute lega. Laptop pe jaldi hota hai.", "The heavy engine is slow: a 1-minute video takes ~1–3 minutes. Faster on a laptop."))}</small>`;
    return t;
  }
  function wireVid() {
    const vids = of("vid"); if (!vids.length) return;
    const p = vids[Math.min(st.vid.sel, vids.length - 1)], pl = $1("#vPlay", w);
    $$1("[data-vm]", w).forEach((b) => b.onclick = () => { st.vid.mode = b.dataset.vm; touched.add("vid"); draw(); });
    $$1("[data-vq]", w).forEach((b) => b.onclick = () => { st.vid.q = b.dataset.vq; draw(); });
    $$1("[data-gw]", w).forEach((b) => b.onclick = () => { st.vid.gifW = +b.dataset.gw; draw(); });
    $$1("[data-gf]", w).forEach((b) => b.onclick = () => { st.vid.gifFps = +b.dataset.gf; draw(); });
    $$1("[data-vsel]", w).forEach((r) => r.addEventListener("click", (e) => { if (e.target.closest("button")) return; st.vid.sel = +r.dataset.vsel; touched.add("vid"); draw(); }));
    const dur = p?.info?.dur || 0;
    const setTrim = (a, b) => {
      a = Math.max(0, a); b = dur ? Math.min(dur, b) : b;
      if (!(b - a >= 0.5)) return toast(L("Khatam, shuru se kam se kam 0.5 sec baad hona chahiye", "The end must be at least 0.5 s after the start"), true);
      p.trim = a <= 0.05 && (!dur || b >= dur - 0.05) ? null : [+a.toFixed(2), +b.toFixed(2)]; draw();
    };
    if (pl) {
      pl.addEventListener("loadedmetadata", () => { if (p.at) pl.currentTime = p.at; else if (p.trim) pl.currentTime = p.trim[0]; }, { once: true });
      pl.addEventListener("timeupdate", () => { p.at = pl.currentTime; const x = $1("#vAtT", w); if (x) x.textContent = vt_t(p.at); });
      pl.addEventListener("seeked", () => { p.at = pl.currentTime; const x = $1("#vAtT", w); if (x) x.textContent = vt_t(p.at); });
    }
    $$1("[data-vset]", w).forEach((b) => b.onclick = () => {
      const k = b.dataset.vset, now = pl ? pl.currentTime : 0, cur = p.trim || [0, dur];
      if (k === "x") { p.trim = null; return draw(); }
      if (k === "s") setTrim(now, cur[1]); else setTrim(cur[0], now);
    });
    const tin = (id, fn) => $1(id, w)?.addEventListener("change", (e) => { const v = vt_p(e.target.value); if (v === null) { toast(L("Time aise likho: 1:05 ya 65", "Write the time like 1:05 or 65"), true); return draw(); } fn(v); });
    tin("#vS", (v) => setTrim(v, (p.trim || [0, dur])[1] || v + 1));
    tin("#vE", (v) => setTrim((p.trim || [0, dur])[0], v));
    tin("#vAt", (v) => { p.at = Math.max(0, dur ? Math.min(dur, v) : v); });
  }
  function wire() {
    wireVid();
    $$1("[data-rm]", w).forEach((b) => b.onclick = () => { const p = items.splice(+b.dataset.rm, 1)[0]; p?.prev && URL.revokeObjectURL(p.prev); autoPick(); queuePdf(); draw(); });
    $$1("[data-crop]", w).forEach((b) => b.onclick = async () => {
      const p = items[+b.dataset.crop], z = st.img.mode === "size" ? SIZES[st.img.size] : null;
      const c = await cropper(p, z?.w ? z.w / z.h : 0); if (c === undefined) return;
      p.crop = c; if (c && st.img.mode === "as") { st.img.mode = "compress"; touched.add("img"); }
      await runImgs(); draw();
    });
    $$1("[data-im]", w).forEach((b) => b.onclick = async () => { st.img.mode = b.dataset.im; touched.add("img"); await runImgs(); draw(); });
    $$1("[data-sz]", w).forEach((b) => b.onclick = async () => { st.img.size = b.dataset.sz; await runImgs(); draw(); });
    $1("#szOwn", w)?.addEventListener("change", async (e) => { st.img.own = Math.max(100, Math.min(6000, +e.target.value || 1000)); await runImgs(); draw(); });
    $$1("[data-o]", w).forEach((b) => b.onclick = () => {
      const k = b.dataset.o; st.pdf[k] = !st.pdf[k]; touched.add(k);
      if (k === "stamp" && st.pdf.stamp && !st.pdf.marks.size) st.pdf.marks.add(mySign() ? "sign" : "conf");
      queuePdf(); draw();
    });
    $1("#pgKeep", w)?.addEventListener("change", (e) => { st.pdf.keep = e.target.value; queuePdf(); draw(); });
    $1("#pgSplit", w)?.addEventListener("change", (e) => { st.pdf.split = e.target.checked; queuePdf(); draw(); });
    $$1("[data-rot]", w).forEach((b) => b.onclick = () => { st.pdf.rot = +b.dataset.rot; queuePdf(); draw(); });
    $$1("[data-wh]", w).forEach((b) => b.onclick = () => { st.pdf.where = b.dataset.wh; queuePdf(); draw(); });
    $1("#stText", w)?.addEventListener("change", (e) => { st.pdf.text = e.target.value; queuePdf(); draw(); });
    $1("#stSign", w)?.addEventListener("click", async () => { if (await signPad()) { queuePdf(); draw(); } });
    $$1("[data-mk]", w).forEach((b) => b.onclick = async () => {
      const k = b.dataset.mk, M = st.pdf.marks;
      if (M.has(k)) M.delete(k);
      else {
        if (k === "seal" && !(await companySeal())) return toast(L("Company seal abhi laga nahi hai — Admin → Company → Company seal mein lagao", "No company seal yet — add it in Admin → Company → Company seal"), true);
        if (k === "sign" && !mySign() && !(await signPad())) return;
        M.add(k);
      }
      queuePdf(); draw();
    });
    $$1("[data-xt]", w).forEach((b) => b.onclick = () => { st.xls.to = b.dataset.xt; draw(); });
    $$1("[data-sh]", w).forEach((b) => b.onclick = () => { st.xls.sheet = +b.dataset.sh; draw(); });
    $$1("[data-ld]", w).forEach((b) => b.onclick = () => { st.xls.land = b.dataset.ld === "l"; draw(); });
    $$1("[data-fit]", w).forEach((b) => b.onclick = () => { st.xls.fit = !st.xls.fit; draw(); });
    $$1(".tv-chip[role=button]", w).forEach((b) => b.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.click(); } });
    // drag ⋮⋮ to set the order of the PDFs
    $$1("[data-grip]", w).forEach((g) => g.onpointerdown = (e) => {
      // window-level listeners: moving the row in the page would drop a pointer capture on it
      e.preventDefault(); const row = g.closest(".chv-fl"), list = $1("#cvList", w); row.classList.add("drag");
      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return; ev.preventDefault();
        const rows = $$1(".chv-fl.g", list).filter((r) => r !== row);
        const after = rows.find((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
        if (after) { if (row.nextElementSibling !== after) list.insertBefore(row, after); } else if (rows.length && rows[rows.length - 1].nextElementSibling !== row) rows[rows.length - 1].after(row);
      };
      const up = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        row.classList.remove("drag");
        const order = $$1(".chv-fl", list).map((r) => items[+r.dataset.i]);
        if (order.some((x, i) => x !== items[i])) { items.splice(0, items.length, ...order); queuePdf(); }
        draw();
      };
      addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    });
  }

  // ---------- the files that go
  async function outputs(prog = () => {}) {
    const files = [], imgs = of("img"), pdfs = of("pdf"), xls = of("xls");
    // photos
    const m = st.img.mode;
    if (imgs.length && m === "pdf") {
      const list = [];
      for (const p of imgs) { const o = p.out || await toJpeg(p.f, 1600, 0.72, false, { crop: p.crop }).catch(() => null); if (o) list.push({ p, o }); else files.push({ name: p.f.name, blob: p.f }); }
      if (list.length) {
        const pdf = jpegsToPdf(await Promise.all(list.map(async ({ o }) => ({ w: o.w, h: o.h, bytes: new Uint8Array(await o.blob.arrayBuffer()) }))));
        files.push({ name: `Photos_${list.length}_${today()}.pdf`, blob: pdf, conv: `${kb(list.reduce((a, x) => a + x.p.f.size, 0))} → ${kb(pdf.size)}` });
      }
    } else for (const p of imgs) {
      if (p.out && m !== "as" && (p.out.size < p.f.size || p.crop || m !== "compress")) files.push({ name: base(p.f.name) + (m === "scan" ? "_scan" : m === "size" ? `_${p.out.w}x${p.out.h}` : "") + ".jpg", blob: p.out.blob, conv: `${kb(p.f.size)} → ${kb(p.out.size)}`, w: p.out.w, h: p.out.h });
      else files.push({ name: p.f.name, blob: p.f });
    }
    // PDFs
    if (pdfs.length && pdfBusy()) {
      if (pdfJob) await pdfJob;
      if (pdfRes?.err) throw new Error(pdfRes.err);
      for (const x of pdfRes?.list || []) files.push({ name: x.name, blob: x.blob, conv: x.before && x.blob.size !== x.before ? `${kb(x.before)} → ${kb(x.blob.size)}` : "" });
      of("pdf").filter((p) => !p.doc).forEach((p) => files.push({ name: p.f.name, blob: p.f }));
    } else pdfs.forEach((p) => files.push({ name: p.f.name, blob: p.f }));
    // Excel
    const X = st.xls;
    for (const p of xls) {
      if (X.to === "as" || !p.wb) { files.push({ name: p.f.name, blob: p.f }); continue; }
      const names = p.wb.SheetNames, pick = X.sheet === -1 || X.sheet >= names.length ? names : [names[Math.max(0, X.sheet)]];
      const tag = pick.length === 1 && names.length > 1 ? "_" + pick[0].replace(/[^A-Za-z0-9]+/g, "_").slice(0, 30) : "";
      if (X.to === "pdf") {
        const r = await sheetsToPdf(pick.map((n) => ({ name: n, rows: sheetRows(p.wb.Sheets[n]) })), { land: X.land, fit: X.fit });
        files.push({ name: `${base(p.f.name)}${tag}.pdf`, blob: r.blob, conv: `${r.pages} ${L("pages", "pages")}` });
      } else if (X.to === "csv") {
        for (const n of pick) files.push({ name: `${base(p.f.name)}${pick.length > 1 || names.length > 1 ? "_" + n.replace(/[^A-Za-z0-9]+/g, "_").slice(0, 30) : ""}.csv`, blob: new Blob(["﻿" + window.XLSX.utils.sheet_to_csv(p.wb.Sheets[n])], { type: "text/csv" }) });
      } else {
        const out = window.XLSX.write(p.wb, { bookType: "xlsx", type: "array" });
        files.push({ name: `${base(p.f.name)}.xlsx`, blob: new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }) });
      }
    }
    // videos
    const vids = of("vid"), V = st.vid;
    for (const [n, p] of vids.entries()) {
      if (V.mode === "as") { files.push({ name: p.f.name, blob: p.f }); continue; }
      const job = { mode: V.mode, q: V.q, trim: p.trim || null, at: p.at || 0, gifW: V.gifW, gifFps: V.gifFps, maxB: MAXF }, sig = JSON.stringify(job);
      if (p.vout?.sig !== sig) {
        const VT = await needVt(), tag = vids.length > 1 ? `${n + 1}/${vids.length} · ` : "";
        prog(tag + L("video ban raha hai…", "making the video…"));
        const r = await VT.run(p.f, p.info, job, (x, lab) => prog(`${tag}${lab ? lab + " " : ""}${Math.round(x * 100)}%`), ctl.signal);
        p.vout = { sig, r };
      }
      const r = p.vout.r, video = V.mode === "small" || V.mode === "mp4";
      if (video && r.blob.size >= p.f.size && p.f.size <= MAXF && /mp4/i.test(p.f.type) && !p.trim) files.push({ name: p.f.name, blob: p.f });   // nothing to gain
      else files.push({ name: r.name, blob: r.blob, conv: video || V.mode === "audio" ? `${kb(p.f.size)} → ${kb(r.blob.size)}` : r.note || "" });
    }
    items.filter((p) => p.kind === "other").forEach((p) => files.push({ name: p.f.name, blob: p.f }));
    return files;
  }

  $1("#cvPick", w).onclick = () => $1("#cvIn", w).click();
  $1("#cvCam", w).onclick = () => $1("#cvCamIn", w).click();
  $1("#cvRec", w)?.addEventListener("click", async () => {
    try { const VT = await needVt(); const f = await VT.screenRecord({ layer, hide: w }); if (f) add([f]); }
    catch (e) { w.style.display = ""; toast(e?.message || String(e), true); }
  });
  $1("#cvIn", w).onchange = (e) => { add([...e.target.files]); e.target.value = ""; };
  $1("#cvCamIn", w).onchange = (e) => { add([...e.target.files]); e.target.value = ""; };
  $1("#mkQr", w)?.addEventListener("click", () => upiQr({ send, rec }));
  $1("#mkGst", w)?.addEventListener("click", () => gstCalc({ send }));
  const drop = $1("#cvDrop", w);
  ["dragover", "dragenter"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("on"); }));
  drop.addEventListener("dragleave", (e) => { if (!drop.contains(e.relatedTarget)) drop.classList.remove("on"); });
  drop.addEventListener("click", (e) => { if (!e.target.closest("button")) $1("#cvIn", w).click(); });
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("on"); add([...e.dataTransfer.files]); });
  $1("#cvGo", w).onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = "⏳ " + L("Ban raha hai…", "Working…");
    try {
      const files = await outputs((x) => { b.textContent = "⏳ " + x; });
      const big = files.find((f) => f.blob.size > MAXF);
      if (big) throw new Error(`${big.name}: ${kb(big.blob.size)} — ${L("25 MB se badi file nahi ja sakti. Chhota karo chuno, ya pages kam karo.", "files over 25 MB can't go. Pick compress, or keep fewer pages.")}`);
      b.textContent = "⏳ " + L("Bhej rahe hain…", "Sending…");
      const ok = await send({ text: $1("#cvText", w)?.value.trim() || "", files });
      if (ok) { w.close(); return; }
    } catch (err) { if (!ctl.signal.aborted) toast(err?.message || String(err), true); }
    if (!ctl.signal.aborted) draw();
  };
  draw();
  if (start?.length) add(start); else if (!start) $1("#cvIn", w).click();
  return w;
}

// =====================================================================
//  🔳 UPI QR — the customer scans it with GPay / PhonePe / Paytm
// =====================================================================
const UPI_RX = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;
const money = (n) => Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export async function upiQr({ send = null, rec = null } = {}) {
  const co = S.settings.company || {};
  const w = layer(L("🔳 UPI QR banao", "🔳 Make a UPI QR"), `
    <div class="tv-form"><label>UPI ID<input class="input" id="uqId" maxlength="120" placeholder="name@bank" value="${h(co.upi || "")}"></label>
      <label>${h(L("Amount (₹) — khali = customer khud likhe", "Amount (₹) — empty = the customer types it"))}<input class="input" id="uqAmt" inputmode="decimal" maxlength="14" placeholder="0"></label>
      <label class="full">${h(L("Naam (customer ko dikhega)", "Name (the customer sees it)"))}<input class="input" id="uqName" maxlength="60" value="${h(co.name || "")}"></label>
      <label class="full">${h(L("Note (customer ko dikhega)", "Note (the customer sees it)"))}<input class="input" id="uqNote" maxlength="60" placeholder="${h(L("jaise quotation no.", "like the quotation no."))}"></label></div>
    <div class="tv-mk" id="uqFrom" hidden></div>
    <div class="tv-qr"><canvas id="uqC" width="600" height="760" aria-label="UPI QR"></canvas><div><div class="mu" id="uqMsg" style="font-size:12.5px"></div></div></div>
    ${co.upi ? "" : `<p class="mu" style="font-size:12px;margin:8px 0 0">${h(L("Tip: Admin → Company mein UPI ID ek baar daal do, phir sabke liye apne aap aayegi.", "Tip: put the UPI ID in Admin → Company once and it fills in for everyone."))}</p>`}`,
    `<button class="btn" id="uqSave">⬇ ${h(L("Photo save", "Save photo"))}</button><button class="btn" id="uqCopy">📋 ${h(L("Link copy", "Copy link"))}</button>${send ? `<button class="btn primary" id="uqSend">${h(L("Chat mein bhejo", "Send in chat"))}</button>` : ""}`);
  const QR = await needQr().catch(() => null);
  if (!QR) { w.close(); return toast(L("QR banane wali file load nahi hui — internet check karo", "The QR maker didn't load — check the internet"), true); }
  const c = $1("#uqC", w), g = c.getContext("2d"), v = (id) => $1(id, w).value.trim();
  const amt = () => { const a = Number(v("#uqAmt").replace(/[,₹\s]/g, "")); return a > 0 ? Math.round(a * 100) / 100 : 0; };
  const link = () => {
    const q = [["pa", v("#uqId")], ["pn", v("#uqName")], ["am", amt() ? amt().toFixed(2) : ""], ["cu", "INR"], ["tn", v("#uqNote")]].filter(([, x]) => x);
    return "upi://pay?" + q.map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join("&");
  };
  const ok = () => UPI_RX.test(v("#uqId"));
  const paint = () => {
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    const msg = $1("#uqMsg", w);
    if (!ok()) { g.fillStyle = "#9ca3af"; g.font = "600 26px Inter, system-ui, sans-serif"; g.textAlign = "center"; g.fillText(L("UPI ID likho", "Type the UPI ID"), 300, 300); msg.textContent = v("#uqId") ? L("UPI ID sahi nahi lag rahi (jaise name@okhdfc)", "The UPI ID doesn't look right (like name@okhdfc)") : ""; return; }
    const qr = QR(0, "M"); qr.addData(link()); qr.make();
    const n = qr.getModuleCount(), size = 440, cell = Math.floor(size / (n + 8)), qs = cell * n, x0 = (600 - qs) / 2, y0 = 40 + (size - qs) / 2;
    g.fillStyle = "#111827";
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect(x0 + k * cell, y0 + r * cell, cell, cell);
    g.textAlign = "center"; g.fillStyle = "#4b5563"; g.font = "600 24px Inter, system-ui, sans-serif"; g.fillText(v("#uqName").slice(0, 40) || v("#uqId"), 300, 530);
    g.fillStyle = "#111827"; g.font = "800 46px Inter, system-ui, sans-serif"; g.fillText(amt() ? "₹ " + money(amt()) : L("Amount aap likho", "Enter the amount"), 300, 590);
    g.fillStyle = "#6b7280"; g.font = "500 22px Inter, system-ui, sans-serif"; g.fillText(v("#uqNote").slice(0, 48), 300, 630);
    g.font = "500 20px Inter, system-ui, sans-serif"; g.fillText(L("GPay / PhonePe / Paytm — kisi bhi UPI app se scan karo", "Scan with any UPI app — GPay / PhonePe / Paytm"), 300, 690);
    g.fillStyle = "#9ca3af"; g.font = "500 18px Inter, system-ui, sans-serif"; g.fillText(v("#uqId"), 300, 724);
    msg.innerHTML = amt() > 100000 ? `⚠️ ${h(L("₹1 lakh se upar: bahut se bank ek UPI payment mein 1–2 lakh tak hi dete hain. Bada amount ho to NEFT / RTGS behtar.", "Over ₹1 lakh: many banks allow only ₹1–2 lakh in one UPI payment. For a big amount, NEFT / RTGS is better."))}` : "";
  };
  ["#uqId", "#uqAmt", "#uqName", "#uqNote"].forEach((id) => $1(id, w).addEventListener("input", paint));
  paint();
  // a quotation / OBF chat → its amount in one tap
  if (rec && (rec.type === "quote" || rec.type === "obf")) {
    const q = rec.type === "quote" ? sb.from("quotations").select("quote_no, grand_total").eq("id", rec.id).maybeSingle() : sb.from("obfs").select("obf_no, grand_total").eq("id", rec.id).maybeSingle();
    q.then(({ data }) => {
      if (!data) return; const no = data.quote_no || data.obf_no, box = $1("#uqFrom", w); if (!box) return;
      box.hidden = false; box.innerHTML = `${h(L("Amount kahan se:", "Amount from:"))} <span class="tv-chip" role="button" tabindex="0" id="uqRec">${h(no)} · ₹ ${h(money(data.grand_total))}</span>`;
      $1("#uqRec", w).onclick = () => { $1("#uqAmt", w).value = money(data.grand_total); if (!v("#uqNote")) $1("#uqNote", w).value = no; $1("#uqRec", w).classList.add("on"); paint(); };
    }, () => {});
  }
  const png = () => new Promise((r) => c.toBlob(r, "image/png"));
  const need = () => { if (ok()) return true; toast(L("Pehle sahi UPI ID likho", "Type a valid UPI ID first"), true); return false; };
  const fname = () => `UPI_QR_${(v("#uqNote") || (amt() ? String(amt()) : "pay")).replace(/[^A-Za-z0-9-]+/g, "_").slice(0, 40)}.png`;
  $1("#uqSave", w).onclick = async () => { if (!need()) return; const b = await png(); const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = fname(); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  $1("#uqCopy", w).onclick = async () => { if (!need()) return; try { await navigator.clipboard.writeText(link()); toast(L("📋 UPI link copy ho gaya — phone pe tap karne se UPI app khulega", "📋 UPI link copied — tapping it on a phone opens a UPI app")); } catch { toast(L("Copy nahi hua", "Couldn't copy"), true); } };
  $1("#uqSend", w)?.addEventListener("click", async (e) => {
    if (!need()) return; e.currentTarget.disabled = true;
    const sent = await send({ text: `🔳 UPI QR${amt() ? " · ₹ " + money(amt()) : ""}${v("#uqNote") ? " · " + v("#uqNote") : ""}\n${link()}`, files: [{ name: fname(), blob: await png(), w: 600, h: 760 }] });
    if (sent) w.close(); else e.currentTarget.disabled = false;
  });
}

// =====================================================================
//  🧮 GST / margin — buy price + margin → sell price + GST, or a price with GST → without
// =====================================================================
export function gstCalc({ send = null } = {}) {
  const st = { mode: "fwd", unit: "%" };
  const w = layer(L("🧮 GST / margin", "🧮 GST / margin"), `
    <div class="tv-mk" style="margin:0 0 10px"><span class="tv-seg" id="gcMode"><span data-m="fwd" class="on">${h(L("Buy price se", "From the buy price"))}</span><span data-m="rev">${h(L("GST wale price se ulta", "Back from a price with GST"))}</span></span></div>
    <div class="tv-form" id="gcF"></div><div class="tv-res" id="gcR"></div>`,
    `<button class="btn" id="gcCopy">📋 ${h(L("Copy", "Copy"))}</button>${send ? `<button class="btn primary" id="gcSend">${h(L("Chat mein bhejo", "Send in chat"))}</button>` : ""}`);
  const num = (id) => { const x = Number(String($1(id, w)?.value || "").replace(/[,₹\s]/g, "")); return isFinite(x) && x > 0 ? x : 0; };
  const rs = (n) => "₹ " + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const gstSel = `<label>GST<select class="input" id="gcG">${[18, 28, 12, 5, 0].map((x) => `<option value="${x}">${x}%</option>`).join("")}</select></label>`;
  let lines = [];
  const form = () => {
    $1("#gcF", w).innerHTML = st.mode === "fwd"
      ? `<label>${h(L("Buy price (₹, bina GST)", "Buy price (₹, without GST)"))}<input class="input" id="gcB" inputmode="decimal" maxlength="14"></label>
         <label>${h(L("Margin", "Margin"))}<span style="display:flex;gap:6px;align-items:center"><input class="input" id="gcM" inputmode="decimal" maxlength="12" value="10" style="min-width:0;flex:1"><span class="tv-seg" id="gcU"><span data-u="%" class="${st.unit === "%" ? "on" : ""}">%</span><span data-u="₹" class="${st.unit === "₹" ? "on" : ""}">₹</span></span></span></label>
         ${gstSel}<label>Qty<input class="input" id="gcQ" inputmode="numeric" maxlength="6" value="1"></label>`
      : `<label>${h(L("Price (₹, GST ke saath)", "Price (₹, with GST)"))}<input class="input" id="gcP" inputmode="decimal" maxlength="14"></label>${gstSel}
         <label>${h(L("Buy price (optional, profit ke liye)", "Buy price (optional, for profit)"))}<input class="input" id="gcB" inputmode="decimal" maxlength="14"></label><label>Qty<input class="input" id="gcQ" inputmode="numeric" maxlength="6" value="1"></label>`;
    $$1("input,select", $1("#gcF", w)).forEach((i) => i.addEventListener("input", calc));
    $$1("#gcU [data-u]", w).forEach((b) => b.onclick = () => { st.unit = b.dataset.u; $$1("#gcU [data-u]", w).forEach((x) => x.classList.toggle("on", x === b)); calc(); });
    calc(); setTimeout(() => $1(st.mode === "fwd" ? "#gcB" : "#gcP", w)?.focus(), 30);
  };
  const calc = () => {
    const g = +$1("#gcG", w).value, q = Math.max(1, Math.round(num("#gcQ")) || 1);
    let sell, buy = num("#gcB");
    if (st.mode === "fwd") { const m = num("#gcM"); sell = st.unit === "%" ? buy * (1 + m / 100) : buy + m; }
    else sell = num("#gcP") / (1 + g / 100);
    sell = Math.round(sell * 100) / 100;
    const tax = Math.round(sell * g) / 100, inc = sell + tax, profit = buy ? (sell - buy) * q : null;
    lines = [[L("Sell price (bina GST) · 1 ka", "Sell price (without GST) · each"), rs(sell)], [`GST ${g}% · ${L("1 ka", "each")}`, rs(tax)], [L("GST ke saath · 1 ka", "With GST · each"), rs(inc)]];
    if (q > 1) lines.push([`${L("Total", "Total")} × ${q}`, rs(inc * q)]);
    if (profit != null && sell) lines.push([L("Aapka profit", "Your profit"), `${rs(profit)} (${((profit / (sell * q)) * 100).toFixed(1)}% ${L("of sell", "of sell")})`]);
    $1("#gcR", w).innerHTML = sell ? lines.map(([a, b], i) => `<div class="${i === (q > 1 ? 3 : 2) ? "big" : ""}"><span>${h(a)}</span><b class="${a === L("Aapka profit", "Your profit") ? (profit < 0 ? "bad" : "pr") : ""}">${h(b)}</b></div>`).join("") : `<div><span class="mu">${h(L("Price likho — hisaab yahin dikhega", "Type a price — the maths shows here"))}</span></div>`;
  };
  const txt = () => `🧮 ${L("GST / margin", "GST / margin")}\n` + lines.map(([a, b]) => `${a}: ${b}`).join("\n");
  $$1("#gcMode [data-m]", w).forEach((b) => b.onclick = () => { st.mode = b.dataset.m; $$1("#gcMode [data-m]", w).forEach((x) => x.classList.toggle("on", x === b)); form(); });
  $1("#gcCopy", w).onclick = async () => { try { await navigator.clipboard.writeText(txt()); toast(L("📋 Copy ho gaya", "📋 Copied")); } catch { toast(L("Copy nahi hua", "Couldn't copy"), true); } };
  $1("#gcSend", w)?.addEventListener("click", async (e) => { if (!lines.length || !$1("#gcR .big", w)) return toast(L("Pehle price likho", "Type a price first"), true); e.currentTarget.disabled = true; if (await send({ text: txt(), files: [] })) w.close(); else e.currentTarget.disabled = false; });
  form();
}
