// =====================================================================
//  pg-profile.js · My profile (from main.js, loaded on first use)
// =====================================================================
import { S, modal, h, roleLabel, isMgr, SIG_STYLES, sigStyle, canAnim, confirmBox, toast, friendly, mailHtml, closeModal, busy, sb, loadTeam } from "./core.js";
import { L, isEn, getLang, setLang } from "./i18n.js";
import * as AV from "./avatars.js";
import { mySignature, defaultSignature } from "./comms.js";
import * as LG from "./logins.js";
import { pushCard } from "./push.js";
import { ACT, $, pwOk, renderShell, route } from "./main.js";

// ---------------------------------------------------------------------
//  PROFILE
// ---------------------------------------------------------------------
ACT.profile = () => {
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [bm, bd] = String(S.me.birthday || "").split("-");
  const m = modal({
    title: L("Mera profile", "My profile"), body: `
      <div class="pf-top">
        <div class="pf-ph">${AV.avatar(S.me, 84, "pf-av")}<label class="pf-cam" for="pfFile" title="${h(L("Photo badlo — GIF bhi chalega (animated)", "Change photo — a GIF works too (animated)"))}">📷</label>
          <input type="file" id="pfFile" accept="image/*" hidden></div>
        <div class="pf-id"><b id="pfName">${h(S.me.full_name)}</b><span>${h(S.me.designation || roleLabel(S.me))}</span><small class="mu">${h(S.me.email)} · ${h(roleLabel(S.me))}${isMgr() ? "" : ` · Target ${S.me.daily_target}${L("/din", "/day")}`}</small>
          <div class="row" id="pfBtns" style="gap:6px;margin-top:8px"></div></div>
      </div>
      <div class="sec-t">👤 ${L("Mere baare mein", "About me")}</div>
      <div class="grid2"><div><label class="f">${L("Naam (email signature mein jayega)", "Name (goes in the email signature)")}</label><input class="input" id="pn" maxlength="80" value="${h(S.me.full_name)}"></div>
        <div><label class="f">Designation</label><input class="input" id="pd" maxlength="80" value="${h(S.me.designation || "")}" placeholder="e.g. Sales Executive"></div>
        <div><label class="f">🎂 Birthday <span class="mu">(${L("saal nahi", "no year")})</span></label><div class="row" style="gap:8px;flex-wrap:nowrap">
          <select class="input" id="pbd" aria-label="Day"><option value="">${L("Din", "Day")}</option>${Array.from({ length: 31 }, (_, k) => String(k + 1).padStart(2, "0")).map((d) => `<option ${d === bd ? "selected" : ""}>${d}</option>`).join("")}</select>
          <select class="input" id="pbm" aria-label="Month"><option value="">${L("Mahina", "Month")}</option>${MON.map((x, k) => { const v = String(k + 1).padStart(2, "0"); return `<option value="${v}" ${v === bm ? "selected" : ""}>${x}</option>`; }).join("")}</select></div></div>
        <div><label class="f">📍 ${L("Sheher / office", "City / office")}</label><input class="input" id="ploc" maxlength="60" value="${h(S.me.location || "")}" placeholder="${h(L("jaise Mumbai — Andheri", "e.g. Mumbai — Andheri"))}"></div>
        <div style="grid-column:1/-1"><label class="f">✨ ${L("Mere baare mein (team ko dikhega)", "About me (the team sees this)")} <span class="mu" id="pabC"></span></label>
          <textarea class="input" id="pab" maxlength="200" rows="2" placeholder="${h(L("jaise: Autodesk + Adobe specialist · 5 saal sales", "e.g. Autodesk + Adobe specialist · 5 years in sales"))}">${h(S.me.about || "")}</textarea></div></div>
      <div class="sec-t">📞 Contact</div>
      <div class="grid2"><div><label class="f">Phone (signature)</label><input class="input" id="pph" maxlength="40" value="${h(S.me.phone || "")}" placeholder="+91 …"></div>
        <div><label class="f">WhatsApp</label><input class="input" id="pwa" inputmode="tel" maxlength="20" value="${h(S.me.whatsapp || "")}" placeholder="${h(L("Phone se alag ho toh", "If different from the phone"))}"></div></div>
      <div class="sec-t">✍️ ${L("Email signature", "Email signature")}</div>
      <label class="f" for="psig">${L("Har mail ke neeche apne aap lagega — mail likhte waqt delete nahi hota", "Added under every mail by itself — it can't be deleted by mistake while writing")}</label>
      <textarea class="input" id="psig" rows="7" maxlength="600" style="font-size:13px;line-height:1.5">${h(mySignature())}</textarea>
      <div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn sm ghost" id="psigDef">↺ ${L("Default signature wapas lao", "Back to the default signature")}</button><span class="mu" style="font-size:12px">${L("Naam / designation / phone badle toh Default dabao", "Changed your name / designation / phone? Press Default")}</span></div>
      <label class="f" style="margin-top:14px">${L("Signature design", "Signature design")}</label>
      <div class="sig-pick" role="radiogroup" aria-label="${h(L("Signature design", "Signature design"))}">${SIG_STYLES.map(([k, l, d]) => `<button type="button" class="sig-opt ${k === sigStyle() ? "on" : ""}" data-sigst="${k}" role="radio" aria-checked="${k === sigStyle()}">
        <span class="sig-sw sw-${k}" aria-hidden="true"><i></i><b></b><b></b></span><span class="sig-tx"><b>${h(l)}</b><small>${h(d)}</small></span></button>`).join("")}</div>
      <div class="sig-prev" id="psigPrev" aria-live="polite"></div>
      <div class="mu" style="font-size:12px;margin-top:4px">${L("Gmail aur Outlook web mein design poora dikhta hai. Outlook desktop app mein gradient ki jagah ek rang aur animation ki jagah still dikhta hai.", "Shown in full in Gmail and Outlook on the web. The Outlook desktop app shows a solid colour instead of a gradient and a still image instead of motion.")}</div>
      <div class="sec-t">⚙️ ${L("Settings", "Settings")}</div>
      <div class="grid2"><div><label class="f">${L("Email kholne ke liye", "Open emails in")}</label><select class="input" id="pmp">${[["gmail", "Gmail"], ["outlook", "Outlook (web)"], ["mailto", L("Computer ka mail app", "Computer's mail app")]].map(([k, l]) => `<option value="${k}" ${k === S.me.mail_provider ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div><label class="f">Language / Bhasha</label><select class="input" id="plang"><option value="en" ${isEn() ? "selected" : ""}>English</option><option value="hinglish" ${isEn() ? "" : "selected"}>Hinglish</option></select></div></div>
      <div class="set-rows"><div id="pPush"></div>
        <div class="card set-row"><div class="sr-main"><div class="sr-t">${L("App guide", "App guide")}</div>
          <div class="sr-d">${L("CRM ka chhota tour phir se dekho.", "Take the short tour of the CRM again.")}</div></div>
          <div class="sr-act"><button type="button" class="btn sm" id="pTour">${L("Guide dekho", "Replay guide")}</button></div></div></div>
      <div class="sec-t">🔑 ${L("Mere logins — kab, kis device se", "My logins — when, on which device")}</div>
      <div id="pLogins"></div>
      <div class="sec-t">🔐 ${L("Password badlo", "Change password")}</div>
      <input class="input" id="pp1" type="password" placeholder="${h(L("Naya password (10+ chars)", "New password (10+ chars)"))}" autocomplete="new-password" style="margin-bottom:8px">
      <input class="input" id="pp2" type="password" placeholder="Confirm" autocomplete="new-password">`,
    foot: `<button class="btn" data-close>Close</button><button class="btn primary" id="ps">Save</button>`,
  });
  m.classList.add("pf-modal");
  LG.fillLogins($("#pLogins", m));
  const ab = $("#pab", m), abC = () => { $("#pabC", m).textContent = `${ab.value.length}/200`; }; ab.oninput = abC; abC();
  // the photo buttons follow the photo: "Add" when there is none, "Change" + "Remove" when there is
  const photoBtns = () => {
    $("#pfBtns", m).innerHTML = `<label class="btn sm" for="pfFile">📷 ${S.me.avatar_at ? L("Photo badlo", "Change photo") : L("Photo lagao", "Add a photo")}</label>${S.me.avatar_at ? `<button type="button" class="btn sm ghost" id="pfRm">${L("Hatao", "Remove")}</button>` : ""}${canAnim(S.me) ? `<span class="mu" style="font-size:12px;align-self:center">✨ ${L("GIF daalo toh animated photo", "Pick a GIF for an animated photo")}</span>` : ""}`;
    $("#pfRm", m)?.addEventListener("click", async () => {
      if (!(await confirmBox(L("Apni photo hatani hai?", "Remove your photo?"), L("Haan, hatao", "Yes, remove"), { danger: true }))) return;
      try { await AV.setMyPhoto(null); photoBtns(); toast(L("Photo hata di", "Photo removed")); } catch (er) { toast(friendly(er), true); }
    });
  };
  photoBtns();
  $("#pfFile", m).onchange = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    const box = $(".pf-ph", m); box.classList.add("busy");
    try { await AV.setMyPhoto(await AV.photoToDataUrl(f, 160, canAnim(S.me))); photoBtns(); toast(L("📷 Photo lag gayi", "📷 Photo updated")); }
    catch (er) { toast(/not an image/.test(er?.message) ? L("Ye photo nahi hai", "That isn't a picture") : /anim browser/.test(er?.message) ? L("Animated photo ke liye Chrome / Edge use karo (ya chhota GIF lo)", "For an animated photo use Chrome / Edge (or a smaller GIF)") : /too big/.test(er?.message) ? L("Photo bahut bhaari hai — dusri try karo", "That photo is too heavy — try another") : friendly(er), true); }
    finally { box.classList.remove("busy"); }
  };
  // signature style: pick → live preview of the real mail HTML
  let sigPick = sigStyle();
  const sigPrev = () => { $("#psigPrev", m).innerHTML = mailHtml($("#psig", m).value, { style: sigPick }); };
  m.querySelectorAll("[data-sigst]").forEach((b) => b.onclick = () => {
    sigPick = b.dataset.sigst;
    m.querySelectorAll("[data-sigst]").forEach((x) => { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-checked", on); });
    sigPrev();
  });
  $("#psig", m).addEventListener("input", sigPrev); sigPrev();
  $("#psigDef", m).onclick = () => { $("#psig", m).value = defaultSignature({ ...S.me, full_name: $("#pn", m).value.trim() || S.me.full_name, designation: $("#pd", m).value.trim(), phone: $("#pph", m).value.trim() }); sigPrev(); };
  pushCard($("#pPush", m)).catch(() => {});
  $("#pTour", m).onclick = () => { closeModal(); setTimeout(() => import("./welcome.js").then((w) => w.startWelcome({ replay: true })), 250); };
  $("#ps", m).onclick = (e) => busy(e.target, async () => {
    const n = $("#pn", m).value.trim(), p1 = $("#pp1", m).value, p2 = $("#pp2", m).value;
    const d0 = $("#pbd", m).value, m0 = $("#pbm", m).value, wa = $("#pwa", m).value.replace(/[^\d+]/g, "");
    if (!!d0 !== !!m0) return toast(L("Birthday mein din aur mahina dono chuno", "Pick both the day and the month for the birthday"), true);
    if (d0 && +d0 > [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][+m0 - 1]) return toast(L("Ye date us mahine mein nahi hoti", "That month has no such day"), true);
    if (wa && wa.replace(/\D/g, "").length < 10) return toast(L("WhatsApp number poora daalo", "Enter the full WhatsApp number"), true);
    const upd = { full_name: n || S.me.full_name, designation: $("#pd", m).value.trim() || null, phone: $("#pph", m).value.trim() || null, mail_provider: $("#pmp", m).value, lang: $("#plang", m).value,
      whatsapp: wa || null, birthday: d0 ? `${m0}-${d0}` : null, location: $("#ploc", m).value.trim() || null, about: ab.value.trim() || null, sig_style: sigPick };
    { const sg = $("#psig", m).value.trim().slice(0, 600); upd.signature = !sg || sg === defaultSignature({ ...S.me, ...upd }).trim() || sg === defaultSignature(S.me).trim() ? null : sg; }
    if (upd.lang !== getLang()) setLang(upd.lang);
    { const { error } = await sb.from("profiles").update(upd).eq("id", S.me.id); if (error) throw error; Object.assign(S.me, upd); }
    if (p1) {
      if (p1 !== p2) return toast("Password match nahi hua", true);
      if (!pwOk(p1)) return toast("10+ chars, letters + number", true);
      const { error } = await sb.auth.updateUser({ password: p1 }); if (error) throw error;
    }
    closeModal(); toast("Saved ✔"); await loadTeam(); renderShell(); route();
  });
};

