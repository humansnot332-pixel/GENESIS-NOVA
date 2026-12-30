// =====================================================================
//  Document → PDF file, made in the browser (no server): the same page the
//  Print button shows, drawn at A4 width, cut into pages between rows /
//  paragraphs (never through a line), with a clickable link where asked.
//  Used to attach the quotation PDF to Gmail / Outlook drafts.
// =====================================================================
import { loadScript } from "./core.js";

const A4W = 794, A4H = 1123;          // CSS px at 96 dpi
const PAD_Y = 30;                       // top / bottom white space on every page (px)
const SCALE = 2;                        // sharp text when zoomed / printed
const BREAK_AT = "tr, p, li, h1, h2, h3, h4, .hd, .hd2, .qlinkbox, .qterms, .rich > *, img";
// never cut through these (a page break passing beside a list line must not slice the stamp next to it):
// a signature block counts from its first to its last line (its column may be stretched taller than that)
const SOLID = "img, svg, canvas, tr, .sign, .t-sg, [data-pdf-keep]";
const GROUP = ".sign, .t-sg, [data-pdf-keep]";
function solidBoxes(scope, rel) {
  return [...scope.querySelectorAll(SOLID)].map((el) => {
    if (el.matches(GROUP) && el.children.length) {
      const rs = [...el.children].map(rel).filter((r) => r.height > 0);
      if (rs.length) return { top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
    }
    return rel(el);
  }).filter((b) => b.bottom - b.top > 2);
}
// where a page may end: under a row / line / block, or just above a solid thing — never through one
// a heading never ends a page alone: no cut just under one; it may go just above it (with its section)
const HEADS = ".bar, h1, h2, h3, h4";
function cutPoints(scope, rel, lo, hi) {
  const solid = solidBoxes(scope, rel), heads = [...scope.querySelectorAll(HEADS)].map(rel).filter((r) => r.height > 0);
  const clear = (y) => !solid.some((b) => b.top < y - 1 && b.bottom > y + 1) && !heads.some((r) => r.top < y - 1 && r.bottom > y + 1);
  const orphan = (y) => heads.some((r) => r.bottom <= y + 1 && y - r.bottom < 36);
  const ys = [...scope.querySelectorAll(BREAK_AT)].map((el) => Math.round(rel(el).bottom))
    .concat(solid.map((b) => Math.floor(b.top) - 2), heads.map((r) => Math.floor(r.top) - 2));
  return [...new Set(ys)].filter((y) => y > lo && y < hi && clear(y) && !orphan(y)).sort((a, b) => a - b);
}

let libs = null, formLib = null;
const loadLibs = () => (libs ||= Promise.all([loadScript("html2canvas.min.js"), loadScript("jspdf.umd.min.js")])
  .then(() => { if (!window.html2canvas || !window.jspdf?.jsPDF) throw new Error("PDF library not loaded"); })
  .catch((e) => { libs = null; throw e; }));
/** load the PDF libraries ahead (idle time) so the first PDF click does not wait for them */
export const pdfWarm = () => loadLibs().catch(() => {});
const loadFormLib = () => (formLib ||= loadScript("pdf-lib.min.js")
  .then(() => { if (!window.PDFLib?.PDFDocument) throw new Error("PDF form library not loaded"); })
  .catch((e) => { formLib = null; throw e; }));

/**
 * fill(root) puts the document's HTML into root (a .qdoc box at A4 width).
 * marks: selector of elements whose place on the PDF is wanted (for form fields) →
 *   [{ key, page, x, top, w, h }] in PDF points, top measured from the top of that page
 * → { blob, pages, bytes, marks }
 */
export async function htmlToPdf(fill, opts = {}) {
  const stage = document.createElement("div");
  stage.className = "pdf-stage"; stage.setAttribute("aria-hidden", "true");
  const root = document.createElement("div"); root.style.width = A4W + "px";
  stage.append(root); document.body.append(stage);
  try { await fill(root); return await elementToPdf(root, { ...opts, width: A4W }); }
  finally { stage.remove(); }
}
// html2canvas copies the whole page before it draws one part of it: the CRM behind the document (menu, lists, the open
// quotation) is left out of that copy — the PDF is ready in half the time and looks the same
const onlyThis = (root) => { const body = root.ownerDocument.body; return (el) => el.parentElement === body && !el.contains(root); };
/** an element already laid out (in this page or in an iframe), `width` CSS px wide → A4 portrait PDF */
export async function elementToPdf(root, { title = "Document", linkSel = null, url = null, marks: markSel = null, width = A4W } = {}) {
  await loadLibs();
  const W = width, Hpg = W * 297 / 210, PAD = PAD_Y * W / A4W;
  // the same pixels on the page whatever the layout width (a 1040px design drawn at x2 is 70% more work for no sharper print)
  const SC = Math.max(1.5, SCALE * A4W / W);
  {
    await root.ownerDocument.fonts?.ready;
    await Promise.all([...root.querySelectorAll("img")].map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })));
    const top0 = root.getBoundingClientRect().top, total = Math.ceil(root.scrollHeight);
    const rel = (el) => { const r = el.getBoundingClientRect(); return { top: r.top - top0, bottom: r.bottom - top0, left: r.left - root.getBoundingClientRect().left, width: r.width, height: r.height }; };
    const cuts = cutPoints(root, rel, 0, total);
    const forced = [...root.querySelectorAll(".qannex, [data-pdf-break]")].map((el) => Math.round(rel(el).top)).filter((y) => y > 0 && y < total);
    const link = linkSel && url ? root.querySelector(linkSel) : null, lr = link ? rel(link) : null;
    const want = markSel ? [...root.querySelectorAll(markSel)].map((el) => ({ key: el.dataset.pi != null ? "it" + el.dataset.pi : el.dataset.pk != null ? "it" + el.dataset.pk : el.dataset.tot, r: rel(el) })) : [];
    const marks = [];

    // fixed pages: every [data-pdf-page] section is one A4 sheet, edge to edge — as tall as a sheet, or shrunk to fit one
    const secs = [...root.querySelectorAll("[data-pdf-page]")];
    if (secs.length) return pagesPdf(root, secs, { W, Hpg, SC, title, rel, link, url, markSel });

    const canvas = await window.html2canvas(root, { scale: SC, backgroundColor: "#ffffff", useCORS: true, logging: false, windowWidth: W, ignoreElements: onlyThis(root) });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait", compress: true });
    pdf.setProperties({ title, creator: "Genesis Nova CRM" });
    const pw = pdf.internal.pageSize.getWidth(), k = pw / W, room = Hpg - 2 * PAD;
    let y = 0, page = 0;
    while (y < total - 1) {
      const limit = y + room;
      let cut = forced.find((f) => f > y + 40 && f <= limit);
      if (cut == null) cut = limit >= total ? total : ([...cuts].reverse().find((c) => c > y + room * 0.45 && c <= limit) ?? limit);
      const h = Math.max(1, Math.min(cut, total) - y);
      const part = document.createElement("canvas");
      part.width = canvas.width; part.height = Math.ceil(h * SC);
      const g = part.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, part.width, part.height);
      g.drawImage(canvas, 0, Math.floor(y * SC), canvas.width, part.height, 0, 0, part.width, part.height);
      if (page) pdf.addPage();
      pdf.addImage(part.toDataURL("image/jpeg", 0.9), "JPEG", 0, PAD * k, pw, h * k, undefined, "FAST");
      // the online link stays clickable in the PDF
      if (lr && lr.top >= y && lr.bottom <= cut) pdf.link(lr.left * k, (PAD + lr.top - y) * k, lr.width * k, lr.height * k, { url });
      for (const m of want) if (m.r.top >= y - 0.5 && m.r.bottom <= cut + 0.5) marks.push({ key: m.key, page, x: m.r.left * k, top: (PAD + m.r.top - y) * k, w: m.r.width * k, h: m.r.height * k });
      y = cut; page++;
    }
    const blob = pdf.output("blob");
    return { blob, pages: page, bytes: blob.size, marks };
  }
}

const MIN_FIT = 0.6;       // a page is shrunk at most to 60 % — anything longer continues on an extra sheet
async function pagesPdf(root, secs, { W, Hpg, SC, title, rel, link, url, markSel }) {
  secs.forEach((el) => { el.style.minHeight = Math.floor(Hpg) + "px"; });
  // drawn inside a hidden frame (the customer's page): make the frame tall enough for the grown sections
  const fe = root.ownerDocument.defaultView?.frameElement;
  if (fe) fe.style.height = Math.ceil(root.scrollHeight + 40) + "px";
  // the new sizes count at once (reading a size makes the browser lay the page out). Never wait for a screen frame here:
  // the PDF tab is in front by now, and a tab in the background gets no frames at all → the PDF would never come
  void root.offsetHeight;
  const lr = link ? rel(link) : null;
  const want = markSel ? [...root.querySelectorAll(markSel)].map((el) => ({ key: el.dataset.pi != null ? "it" + el.dataset.pi : el.dataset.pk != null ? "it" + el.dataset.pk : el.dataset.tot, r: rel(el) })) : [];
  // plan the sheets first (top, height, fit) — a section too long even shrunk to MIN_FIT goes on more sheets, cut between rows
  const plan = secs.map((el) => {
    const b = rel(el), h = Math.max(1, b.height), fit = Math.min(1, Hpg / h);
    if (fit >= MIN_FIT) return [[b.top, h, fit]];
    const room = Hpg / MIN_FIT, out = [];
    const cuts = cutPoints(el, rel, b.top, b.bottom);
    let y = b.top;
    while (y < b.bottom - 1) {
      const limit = y + room;
      const cut = limit >= b.bottom ? b.bottom : ([...cuts].reverse().find((c) => c > y + room * 0.45 && c <= limit) ?? limit);
      out.push([y, cut - y, MIN_FIT]); y = cut;
    }
    return out;
  });
  // "Page 1 of 2" in each section's footer → the real numbers (only differs when a section needed extra sheets)
  const total = plan.reduce((n, x) => n + x.length, 0);
  let upto = 0;
  secs.forEach((el, i) => { upto += plan[i].length; el.querySelectorAll("[data-pgn]").forEach((t) => { t.textContent = `Page ${upto} of ${total}`; }); });
  const canvas = await window.html2canvas(root, { scale: SC, backgroundColor: "#ffffff", useCORS: true, logging: false, windowWidth: W, windowHeight: Math.ceil(root.scrollHeight), ignoreElements: onlyThis(root) });
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait", compress: true });
  pdf.setProperties({ title, creator: "Genesis Nova CRM" });
  const pw = pdf.internal.pageSize.getWidth(), k = pw / W, marks = [];
  let page = 0;
  for (const [top, h, fit] of plan.flat()) {     // canvas rows top…top+h → one PDF page, scaled by fit, centred across
    const part = document.createElement("canvas");
    part.width = canvas.width; part.height = Math.max(1, Math.ceil(h * SC));
    const g = part.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, part.width, part.height);
    g.drawImage(canvas, 0, Math.floor(top * SC), canvas.width, part.height, 0, 0, part.width, part.height);
    if (page) pdf.addPage();
    const x0 = (pw - pw * fit) / 2;
    pdf.addImage(part.toDataURL("image/jpeg", 0.9), "JPEG", x0, 0, pw * fit, h * k * fit, undefined, "FAST");
    const inside = (r) => r.top >= top - 0.5 && r.bottom <= top + h + 0.5;
    if (lr && inside(lr)) pdf.link(x0 + lr.left * k * fit, (lr.top - top) * k * fit, lr.width * k * fit, lr.height * k * fit, { url });
    for (const m of want) if (inside(m.r)) marks.push({ key: m.key, page, x: x0 + m.r.left * k * fit, top: (m.r.top - top) * k * fit, w: m.r.width * k * fit, h: m.r.height * k * fit });
    page++;
  }
  const blob = pdf.output("blob");
  return { blob, pages: page, bytes: blob.size, marks };
}

/** Blob → base64 (no "data:" prefix) — for Outlook attachments */
export const blobB64 = (blob) => new Promise((ok, no) => {
  const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1] || ""); f.onerror = no; f.readAsDataURL(blob);
});

/** save a Blob on this device */
export function saveBlob(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/**
 * A PDF to look at: our own viewer page (pdfview.html) — it shows the PDF with Download + Print, and Download
 * always works even when a browser will not show a PDF inline. A blob PDF opened straight in a new tab can stay
 * blank (newer Chrome, phones, a "download PDFs" setting), so a PDF never goes there directly any more.
 * Call pdfTab() AT THE CLICK, before any await (else the popup blocker may stop the tab); .show() once the PDF is made.
 * No tab (blocked) → the PDF is downloaded instead.
 */
export function pdfTab() {
  let w = null, tick = null;
  // the viewer says when it is ready: this tab is in the background by then, where a timer runs only once a second
  const onMsg = (e) => { if (w && e.source === w && e.origin === location.origin && e.data?.type === "gn-pdf-ready") tick?.(); };
  addEventListener("message", onMsg);
  try { w = window.open(new URL("pdfview.html", location.href.split("#")[0]).href, "_blank"); } catch { /* blocked */ }
  return {
    show(blob, name) {
      if (!w || w.closed) { removeEventListener("message", onMsg); saveBlob(blob, name); return; }
      blob.arrayBuffer().then((buf) => {
        const t0 = Date.now(); let sent = false;
        const end = () => { sent = true; removeEventListener("message", onMsg); };
        const wait = () => {
          if (sent) return;
          if (w.closed) return end();
          let ready = false; try { ready = !!w.__pdfViewReady; } catch { /* not loaded yet */ }
          if (ready) { end(); w.postMessage({ type: "gn-pdf", name, buf }, location.origin, [buf]); return; }
          if (Date.now() - t0 > 20000) { end(); saveBlob(blob, name); return; }   // the viewer never loaded → the file itself
        };
        tick = wait;
        const loop = () => { wait(); if (!sent) setTimeout(loop, 120); };
        loop();
      });
    },
    close() { removeEventListener("message", onMsg); try { if (w && !w.closed) w.close(); } catch { /* ignore */ } },
  };
}
/** a PDF made after some waiting (no tab opened at the click): the viewer if the browser allows it, else a download */
export function showPdf(blob, name) { pdfTab().show(blob, name); }

/**
 * Turns marks into PDF form fields: "itN" → a tick box (ticked when checked[N]); anything else → a read-only
 * text box laid over the printed value (white background), named "t_<key>". Ticking a box runs `script`
 * (PDF JavaScript), which fills the text boxes again.
 */
export async function makeFillable(blob, marks, { checked = {}, script = "", values = {}, tickTop = false, calc = null } = {}) {
  await loadFormLib();
  const { PDFDocument, StandardFonts, rgb, TextAlignment, PDFName, PDFHexString } = window.PDFLib;
  const doc = await PDFDocument.load(await blob.arrayBuffer());
  const form = doc.getForm(), pages = doc.getPages();
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const teal = rgb(0.06, 0.46, 0.43), white = rgb(1, 1, 1);
  const action = script ? doc.context.register(doc.context.obj({ Type: "Action", S: "JavaScript", JS: PDFHexString.fromText(script) })) : null;
  const calcOrder = [];   // total boxes with their own "calculate" script → the form's calculation order (/CO)
  for (const m of marks) {
    const pg = pages[m.page]; if (!pg) continue;
    const H = pg.getHeight();
    if (m.key.startsWith("it")) {
      const size = 10, cb = form.createCheckBox(m.key);
      const cy = tickTop ? Math.min(m.h / 2, 11) : m.h / 2;     // tickTop: level with the item's first line
      cb.addToPage(pg, { x: m.x + (m.w - size) / 2, y: H - m.top - cy - size / 2, width: size, height: size, borderWidth: 1, borderColor: teal, backgroundColor: white, textColor: teal });
      if (checked[m.key.slice(2)]) cb.check();
      // the click runs the script: /A (Acrobat, Firefox) and mouse-up /AA /U (Chrome) — running twice is harmless.
      // (Microsoft Edge's built-in viewer runs no PDF scripts: the ticks work there, the totals cannot change.)
      if (action) cb.acroField.getWidgets().forEach((w) => { w.dict.set(PDFName.of("A"), action); w.dict.set(PDFName.of("AA"), doc.context.obj({ U: action })); });
    } else {
      const tf = form.createTextField("t_" + m.key), big = m.key === "grand", words = m.key === "words";
      tf.addToPage(pg, { x: m.x + 1, y: H - m.top - m.h + 1, width: Math.max(10, m.w - 2), height: Math.max(8, m.h - 2), borderWidth: 0, backgroundColor: white, font: big ? bold : font });
      tf.setAlignment(words ? TextAlignment.Left : TextAlignment.Right);
      // the text must fit even when ticking more items adds a digit (one spare character)
      const f = big ? bold : font, sample = String(values[m.key] ?? "") + "0", room = Math.max(8, m.w - 6);
      const fit = sample.length > 1 ? room / f.widthOfTextAtSize(sample, 1) : 99;
      tf.setFontSize(Math.max(5.5, Math.min(big ? 11 : 9, m.h * (big ? 0.55 : 0.6), fit)));
      tf.setText(String(values[m.key] ?? ""));
      tf.updateAppearances(big ? bold : font);
      tf.enableReadOnly();
      const cs = calc ? calc(m.key) : "";
      if (cs) {
        tf.acroField.dict.set(PDFName.of("AA"), doc.context.obj({ C: doc.context.register(doc.context.obj({ Type: "Action", S: "JavaScript", JS: PDFHexString.fromText(cs) })) }));
        calcOrder.push(tf.acroField.ref);
      }
    }
  }
  if (calcOrder.length) form.acroForm.dict.set(PDFName.of("CO"), doc.context.obj(calcOrder));
  return new Blob([await doc.save({ updateFieldAppearances: false })], { type: "application/pdf" });
}
