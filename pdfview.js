// Genesis CRM — PDF viewer tab.
// The CRM opens this page at the click itself (so no popup blocker stops it), makes the PDF, then hands it over
// with postMessage. Here it is shown inline, with Download + Print that always work — even when the browser
// will not show a PDF inline (phone, a PDF setting, an extension): Download still gives the file.
(function () {
  "use strict";
  if (window.top !== window.self) { document.documentElement.style.display = "none"; return; }   // never inside someone else's frame
  var HI = false; try { HI = localStorage.getItem("crm_lang") === "hinglish"; } catch (e) { /* storage blocked */ }
  function L(hi, en) { return HI ? hi : en; }
  var $ = function (id) { return document.getElementById(id); };
  $("wt").textContent = L("PDF ban raha hai…", "PDF is being made…");
  $("ws").textContent = L("Bas kuch second.", "A few seconds.");
  window.__pdfViewReady = true;
  var shown = false;

  function show(buf, name) {
    if (shown) return; shown = true;
    name = String(name || "document.pdf").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").trim() || "document.pdf";
    if (!/\.pdf$/i.test(name)) name += ".pdf";
    var url = URL.createObjectURL(new Blob([buf], { type: "application/pdf" }));
    document.title = name; $("nm").textContent = name;
    var dl = $("dl"); dl.href = url; dl.download = name; dl.hidden = false;
    var raw = $("raw"); raw.href = url; raw.hidden = false; raw.title = L("Sirf PDF, poore tab mein", "Only the PDF, in the whole tab");
    var fr = document.createElement("iframe"); fr.title = name; fr.src = url;
    $("main").replaceChildren(fr);
    var pr = $("pr"); pr.hidden = false;
    pr.onclick = function () {
      try { fr.contentWindow.focus(); fr.contentWindow.print(); }
      catch (e) { location.href = url; }        // the PDF in the whole tab — its own print button is there
    };
    var hint = $("hint"); hint.hidden = false;
    hint.textContent = L("PDF na dikhe toh Download dabao", "PDF not showing? Press Download");
  }

  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin || !e.data || e.data.type !== "gn-pdf") return;
    show(e.data.buf, e.data.name);
  });
  try { if (window.opener) window.opener.postMessage({ type: "gn-pdf-ready" }, location.origin); } catch (e) { /* the CRM looks by itself too */ }
  // nothing came (the CRM tab was closed / it failed there): say so instead of spinning for ever
  setTimeout(function () {
    if (shown) return;
    $("wt").textContent = L("PDF nahi aaya", "The PDF did not arrive");
    $("ws").textContent = L("CRM wale tab mein error dekho aur button dobara dabao. Ye tab band kar sakte ho.",
                            "Check the CRM tab for an error and press the button again. You can close this tab.");
    var s = document.querySelector(".spin"); if (s) s.remove();
  }, 60000);
})();
