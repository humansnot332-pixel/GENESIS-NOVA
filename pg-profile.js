// =====================================================================
//  pg-profile.js · My profile (from main.js, loaded on first use)
// =====================================================================
import { S, modal, h, roleLabel, isMgr, SIG_STYLES, sigStyle, canAnim, canSig, confirmBox, toast, friendly, mailHtml, closeModal, busy, sb, loadTeam } from "./core.js";
import { L, isEn, getLang, setLang } from "./i18n.js";
import * as AV from "./avatars.js";
import { mySignature, defaultSignature } from "./comms.js";
import * as LG from "./logins.js";
import { pushCard } from "./push.js";
import { ACT, $, pwOk, renderShell, route } from "./main.js";

// ---------------------------------------------------------------------
//  PROFILE
// ---------------------------------------------------------------------
// ✦ Signature (migration 150) — only for the owner (canSig, migration 151)
const sigSw = (id, on, label) => `<label class="pc-sw"><input type="checkbox" id="${id}" ${on ? "checked" : ""}><span class="sw"></span><span>${label}</span></label>`;
function sigSection() {
  const hl = Array.isArray(S.me.sig_hl) ? S.me.sig_hl : [];
  return `<div class="sec-t">✦ Signature profile</div>
    <div class="mu" style="font-size:12.5px;margin:-4px 0 10px">${L("Team mein koi aapki photo / naam pe tap kare to aapka kaala-laal Signature card khulta hai. Intro on ho to pehle 1 second aapki intro photo / GIF beech mein aati hai, phir snap.", "When someone in the team taps your photo / name, your black-and-red Signature card opens. With the intro on, your intro picture / GIF shows in the middle for a second first, then a snap.")}</div>
    <div class="sg-intro"><span class="sg-thumb" id="sgThumb">🎞</span>
      <div style="display:grid;gap:8px">
        ${sigSw("sgOn", S.me.sig_intro !== false, h(L("Intro chalao", "Play my intro")))}
        ${sigSw("sgSnd", S.me.sig_sound !== false, h(L("Snap ki aawaz", "Snap sound")))}
        <div class="row" style="gap:6px" id="sgBtns"></div>
        <input type="file" id="sgFile" accept="image/*" hidden></div></div>
    <label class="f" style="margin-top:12px">💬 ${L("Mera message (card pe dikhega)", "My note (shown on my card)")} <span class="mu" id="sgNC"></span></label>
    <textarea class="input" id="sgNote" maxlength="240" rows="2" placeholder="${h(L("jaise: CRM mein kuch bhi atke, seedha mujhe message karo.", "e.g. Stuck anywhere in the CRM? Message me directly."))}">${h(S.me.sig_note || "")}</textarea>
    <label class="f" style="margin-top:12px">⭐ ${L("3 highlights (bada number / chhota likha)", "3 highlights (big value / small label)")}</label>
    <div class="sg-hl">${[0, 1, 2].map((i) => `<input class="input" data-hv="${i}" maxlength="12" placeholder="${["v201", "25", "☕ ∞"][i]}" value="${h(hl[i]?.v || "")}"><input class="input" data-hl="${i}" maxlength="30" placeholder="${h([L("Genesis Nova updates", "Genesis Nova updates"), L("log roz use karte", "people use it daily"), "coffee"][i])}" value="${h(hl[i]?.l || "")}">`).join("")}</div>`;
}
function wireSig(m) {
  if (!canSig(S.me)) return;
  const nt = $("#sgNote", m), nc = () => { $("#sgNC", m).textContent = `${nt.value.length}/240`; }; nt.oninput = nc; nc();
  const paint = async () => {
    const t = $("#sgThumb", m);
    $("#sgBtns", m).innerHTML = `<label class="btn sm" for="sgFile">🎞 ${S.me.intro_at ? L("Intro badlo", "Change intro") : L("Intro photo / GIF lagao", "Add an intro picture / GIF")}</label>${S.me.intro_at ? `<button type="button" class="btn sm" id="sgPlay">▶ ${L("Dekho", "Watch")}</button><button type="button" class="btn sm ghost" id="sgRm">${L("Hatao", "Remove")}</button>` : ""}`;
    t.style.backgroundImage = ""; t.textContent = "🎞";
    if (S.me.intro_at) { const r = await import("./pcard.js").then((p) => p.introOf(S.me)).catch(() => null); if (r?.img) { t.style.backgroundImage = `url("${r.img}")`; t.textContent = ""; } }
    $("#sgPlay", m)?.addEventListener("click", () => { closeModal(); setTimeout(() => import("./pcard.js").then((p) => p.openPerson(S.me.id, document.querySelector(".me-btn .av"))), 250); });
    $("#sgRm", m)?.addEventListener("click", async () => {
      if (!(await confirmBox(L("Intro photo hatani hai?", "Remove your intro picture?"), L("Haan, hatao", "Yes, remove"), { danger: true }))) return;
      try { const p = await import("./pcard.js"); await p.setMyIntro(null); paint(); toast(L("Intro hata diya", "Intro removed")); } catch (er) { toast(friendly(er), true); }
    });
  };
  paint();
  $("#sgFile", m).onchange = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    const t = $("#sgThumb", m); t.classList.add("busy");
    try { const p = await import("./pcard.js"); await p.setMyIntro(await p.introFromFile(f)); await paint(); toast(L("🎞 Intro lag gaya — ▶ Dekho dabao", "🎞 Intro saved — press ▶ Watch")); }
    catch (er) { toast(/not an image/.test(er?.message) ? L("Ye photo nahi hai", "That isn't a picture") : /too big/.test(er?.message) ? L("Bahut bhaari hai (GIF 2 MB tak) — chhota GIF lo", "Too heavy (GIF up to 2 MB) — use a smaller GIF") : friendly(er), true); }
    finally { t.classList.remove("busy"); }
  };
}
const sigValues = (m) => canSig(S.me) ? {
  sig_intro: $("#sgOn", m).checked, sig_sound: $("#sgSnd", m).checked, sig_note: $("#sgNote", m).value.trim() || null,
  sig_hl: (() => { const a = [0, 1, 2].map((i) => ({ v: $(`[data-hv="${i}"]`, m).value.trim(), l: $(`[data-hl="${i}"]`, m).value.trim() })).filter((x) => x.v || x.l); return a.length ? a : null; })(),
} : {};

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
      ${canSig(S.me) ? sigSection() : ""}
      <div class="sec-t">📞 Contact</div>
      <div class="grid2"><div><label class="f">Phone (signature)</label><input class="input" id="pph" maxlength="40" value="${h(S.me.phone || "")}" placeholder="+91 …"></div>
        <div><label class="f">WhatsApp</label><input class="input" id="pwa" inputmode="tel" maxlength="20" value="${h(S.me.whatsapp || "")}" placeholder="${h(L("Phone se alag ho toh", "If different from the phone"))}"></div></div>
      <div class="sec-t">✍️ ${L("Email signature", "Email signature")}</div>
      <label class="f" for="psig">${L("Har mail ke neeche apne aap lagega — mail likhte waqt delete nahi hota", "Added under every mail by itself — it can't be deleted by mistake while writing")}</label>
      <textarea class="input" id="psig" rows="7" maxlength="600" style="font-size:13px;line-height:1.5">${h(mySignature())}</textarea>
      <div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn sm ghost" id="psigDef">↺ ${L("Default signature wapas lao", "Back to the default signature")}</button><span class="mu" style="font-size:12px">${L("Naam / designation / phone badle toh Default dabao", "Changed your name / designation / phone? Press Default")}</span></div>
      <label class="f" style="margin-top:14px">${L("Signature design", "Signature design")}</label>
      <div class="sig-pick" role="radiogroup" aria-label="${h(L("Signature design", "Signature design"))}">${SIG_STYLES.map(([k, l, d, mo]) => `<button type="button" class="sig-opt ${k === sigStyle() ? "on" : ""}" data-sigst="${k}" role="radio" aria-checked="${k === sigStyle()}">
        <span class="sig-sw sw-${k}" aria-hidden="true"><i></i><b></b><b></b></span><span class="sig-tx"><b>${h(l)}${mo ? ` <em class="sig-mo">${L("Motion", "Motion")}</em>` : ""}</b><small>${h(d)}</small></span></button>`).join("")}</div>
      <div class="sig-prev" id="psigPrev" aria-live="polite"></div>
      <div class="mu" style="font-size:12px;margin-top:4px">${L("Gmail aur Outlook web mein design poora dikhta hai. Outlook desktop app mein Motion wale design still dikhte hain (ek saaf frame).", "Shown in full in Gmail and Outlook on the web. The Outlook desktop app shows the Motion designs as a clean still image.")}</div>
      <div class="sec-t">⚙️ ${L("Settings", "Settings")}</div>
      <div class="grid2"><div><label class="f">${L("Email kholne ke liye", "Open emails in")}</label><select class="input" id="pmp">${[["gmail", "Gmail"], ["outlook", "Outlook (web)"], ["mailto", L("Computer ka mail app", "Computer's mail app")]].map(([k, l]) => `<option value="${k}" ${k === S.me.mail_provider ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div><label class="f">Language / Bhasha</label><select class="input" id="plang"><option value="en" ${isEn() ? "selected" : ""}>English</option><option value="hinglish" ${isEn() ? "" : "selected"}>Hinglish</option></select></div></div>
      <div class="set-rows"><div id="pPush"></div>
        <div class="card set-row"><div class="sr-main"><div class="sr-t">${L("App guide", "App guide")}</div>
          <div class="sr-d">${L("CRM ka chhota tour phir se dekho.", "Take the short tour of the CRM again.")}</div></div>
          <div class="sr-act"><button type="button" class="btn sm" id="pTour">${L("Guide dekho", "Replay guide")}</button></div></div></div>
      <div class="sec-t">🛡 ${L("2-step login — password + phone ka code", "2-step login — password + phone code")}</div>
      <div id="p2s"></div>
      <div class="sec-t">🔑 ${L("Mere logins — kab, kis device se", "My logins — when, on which device")}</div>
      <div id="pLogins"></div>
      <div class="sec-t">🔐 ${L("Password badlo", "Change password")}</div>
      <input class="input" id="pp1" type="password" placeholder="${h(L("Naya password (10+ chars)", "New password (10+ chars)"))}" autocomplete="new-password" style="margin-bottom:8px">
      <input class="input" id="pp2" type="password" placeholder="Confirm" autocomplete="new-password">
      <div id="pp3w" hidden style="margin-top:8px"><input class="input tf-code" id="pp3" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="${h(L("Phone ka code", "Phone code"))}"></div>`,
    foot: `<button class="btn" data-close>Close</button><button class="btn primary" id="ps">Save</button>`,
  });
  m.classList.add("pf-modal");
  LG.fillLogins($("#pLogins", m));
  import("./mfa.js").then((M) => M.card($("#p2s", m))).catch(() => {});
  wireSig(m);
  const ab = $("#pab", m), abC = () => { $("#pabC", m).textContent = `${ab.value.length}/200`; }; ab.oninput = abC; abC();
  // the photo buttons follow the photo: "Add" when there is none, "Change" + "Remove" when there is
  const photoBtns = () => {
    $("#pfBtns", m).innerHTML = `<label class="btn sm" for="pfFile">📷 ${S.me.avatar_at ? L("Photo badlo", "Change photo") : L("Photo lagao", "Add a photo")}</label>${S.me.avatar_at ? `<button type="button" class="btn sm ghost" id="pfRm">${L("Hatao", "Remove")}</button>` : ""}`;
    $("#pfRm", m)?.addEventListener("click", async () => {
      if (!(await confirmBox(L("Apni photo hatani hai?", "Remove your photo?"), L("Haan, hatao", "Yes, remove"), { danger: true }))) return;
      const done = AV.setMyPhoto(null); photoBtns();
      try { await done; toast(L("Photo hata di", "Photo removed")); } catch (er) { photoBtns(); toast(friendly(er), true); }
    });
  };
  photoBtns();
  $("#pfFile", m).onchange = async (e) => {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
    const box = $(".pf-ph", m); box.classList.add("busy");
    try {
      const done = AV.setMyPhoto(await AV.photoToDataUrl(f, 160, canAnim(S.me))); photoBtns(); box.classList.remove("busy");   // seen at once
      try { await done; } catch (e2) { photoBtns(); throw e2; }
      toast(L("📷 Photo lag gayi", "📷 Photo updated"));
    }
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
      whatsapp: wa || null, birthday: d0 ? `${m0}-${d0}` : null, location: $("#ploc", m).value.trim() || null, about: ab.value.trim() || null, sig_style: sigPick, ...sigValues(m) };
    { const sg = $("#psig", m).value.trim().slice(0, 600); upd.signature = !sg || sg === defaultSignature({ ...S.me, ...upd }).trim() || sg === defaultSignature(S.me).trim() ? null : sg; }
    const langChanged = upd.lang !== getLang();
    if (langChanged) setLang(upd.lang);
    { const { error } = await sb.from("profiles").update(upd).eq("id", S.me.id); if (error) throw error; Object.assign(S.me, upd); }
    if (p1) {
      if (p1 !== p2) return toast("Password match nahi hua", true);
      if (!pwOk(p1)) return toast("10+ chars, letters + number", true);
      const M = await import("./mfa.js"), w3 = $("#pp3w", m);
      if (!w3.hidden) await M.stepUp($("#pp3", m).value);
      const { error } = await sb.auth.updateUser({ password: p1 });
      if (error && M.needsCode(error)) { w3.hidden = false; $("#pp3", m).focus(); return toast(L("2-step chalu hai — phone ka code bhi daalo, phir Save", "2-step is on — enter the phone code too, then Save"), true); }
      if (error) throw error;
    }
    closeModal(); toast("Saved ✔");
    if (langChanged) { await loadTeam(); renderShell(); route(); return; }
    const t = S.teamById?.get(S.me.id); if (t) Object.assign(t, upd);   // v208: patch what shows my name, no page rebuild
    const mb = document.querySelector(".me-btn");
    if (mb) { mb.querySelector(".me-t b").textContent = S.me.full_name; mb.querySelector(".me-t small").textContent = S.me.designation || roleLabel(S.me);
      mb.title = `${L("Mera profile", "My profile")} — ${S.me.full_name}${S.me.designation ? " · " + S.me.designation : ""}`; }
    AV.paintAvatars();
  });
};

