// =====================================================================
//  Reply in the customer's conversation ("loop", v393).
//  The composer used to make a new mail every time, also after the customer had answered. This box sits on top of the
//  composer and lets the person choose: answer in that mail (a real Outlook "Reply all") or send a new mail.
//    • the answer is about the quotation being sent → "reply" is already chosen
//    • another matter, answered in the last 30 days → the CRM asks (Send waits for the choice)
//    • older → a new mail, the reply is one click away
//    • nobody has answered yet → a new mail; going on in our own mail is one click away (v397)
//  The quotation window has the same choice as a bar on top (loopBar, v397): its button opens the composer with that mail already chosen.
//  Which mails can be answered is decided by the server from the person's own mailbox (edge function outlook-draft, action "thread").
// =====================================================================
import { sb, h, ago, S, userName, busy } from "./core.js";
import { L } from "./i18n.js";

const RE = (s) => { const v = String(s || "").trim(); return /^(re|aw|sv|antw)\s*:/i.test(v) ? v : "Re: " + v; };

/**
 * m: the composer window · ctx: { lead, rfq, reply, quotes: [ids], want: the mail chosen in the quotation { id, user_id } }
 * ui: { box, sub (subject input), to, cc (pickers with get/set) }
 * → { use(): the chosen mail or null · wait(): text when Send has to wait · newMail() · subject() }
 */
export function loopBox(m, { box, lead = null, rfq = null, reply = null, want = null, quotes = [], sub, to, cc }) {
  let list = null, cur = null, err = false, elsewhere = null, shown = false, more = false;      // cur: null = not chosen yet · "new" · a mail's id
  const mine = () => (list || []).find((x) => x.id === cur) || null;
  // what stood in Subject / To / CC before the reply was chosen; the person's own changes to To / CC stay
  const was = { sub: null, to: null, cc: null }, put = { to: null, cc: null };
  const same = (a, b) => [...a].sort().join() === [...b].sort().join();
  const fields = () => {
    const x = mine();
    if (x) {
      if (was.sub === null) was.sub = sub.value;
      sub.value = RE(x.subject); sub.readOnly = true; sub.classList.add("loop-lock");
      sub.title = L("Loop mein subject wahi rehta hai — badla toh nayi mail ban jayegi", "In a reply the subject stays the same — changed, it would become a new mail");
      for (const [k, p] of [["to", to], ["cc", cc]]) {
        if (!p) continue;
        const now = p.get();
        if (put[k] && !same(now, put[k])) continue;
        if (!put[k]) was[k] = now;
        // somebody the person had already put in CC stays there
        const next = k === "to" ? x.to : [...new Set([...x.cc, ...(was.cc || [])])].filter((e) => !x.to.includes(e));
        p.set(next.length || k === "cc" ? next : now); put[k] = p.get();
      }
    } else {
      if (was.sub !== null) { sub.value = was.sub; was.sub = null; }
      sub.readOnly = false; sub.classList.remove("loop-lock"); sub.title = "";
      for (const [k, p] of [["to", to], ["cc", cc]]) { if (p && put[k] && same(p.get(), put[k])) p.set(was[k] || []); put[k] = null; }
    }
  };
  const pick = (v) => { cur = v; fields(); draw(); };
  const who = (x) => x.own ? L("Tumhari mail", "Your mail") + (x.to[0] ? " → " + x.to[0] + (x.to.length > 1 ? ` +${x.to.length - 1}` : "") : "") : x.name || x.from;
  const line = (x) => `<b>${h(x.subject || "(no subject)")}</b> <span class="mu">· ${h(who(x))} · ${h(ago(x.at))}</span>`;
  function draw() {
    if (!m.isConnected) return;
    box.classList.toggle("ask", shown && !!list?.length && cur === null);
    if (!shown) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    if (err) {
      box.innerHTML = `<div class="loop-t">⚠️ ${L("Customer ki purani mail abhi Outlook se nahi mili — ye nayi mail jayegi.", "Couldn't get the customer's mail from Outlook just now — this goes as a new mail.")} <button type="button" class="btn sm" data-loop-re>↻ ${L("Dobara dekho", "Try again")}</button></div>`;
      box.querySelector("[data-loop-re]").onclick = () => { err = false; list = null; cur = null; find(true); };
      return;
    }
    if (!list) { box.innerHTML = `<div class="loop-t mu">⏳ ${L("Customer ka reply Outlook mein dekh rahe hain…", "Looking up the customer's reply in Outlook…")}</div>`; return; }
    if (!list.length) {
      box.innerHTML = elsewhere ? `<div class="loop-t mu">ℹ️ ${elsewhere.mine ? L("Customer ki wo mail ab tumhare Outlook mein nahi hai (delete ho gayi?), isliye ye nayi mail jayegi.", "That mail is no longer in your Outlook (deleted?), so this goes as a new mail.")
        : L(`Customer ka reply <b>${h(elsewhere.who)}</b> ke Outlook mein hai, tumhare mein nahi — isliye ye nayi mail jayegi.`, `The customer's reply is in <b>${h(elsewhere.who)}</b>'s Outlook, not in yours — so this goes as a new mail.`)}</div>` : "";
      box.hidden = !elsewhere; return;
    }
    const x = mine(), top = x || list[0], on = (v) => `class="${v ? "on" : ""}" aria-pressed="${v}"`;
    box.innerHTML = `<div class="loop-t">↩ ${reply ? L("Is mail ka jawab", "Answering this mail") : top.own ? L("Ye quotation mail ho chuki hai, reply abhi nahi aaya", "This quotation was already mailed, no reply yet") : L("Customer ka reply aaya hua hai", "The customer has replied")}${list.length > 1 && more ? "" : ": " + line(top)}</div>
      ${list.length > 1 && more ? `<select class="input" data-loop-m aria-label="${h(L("Kaunsi mail", "Which mail"))}">${list.map((y) => `<option value="${y.id}" ${y.id === top.id ? "selected" : ""}>${h(`${y.subject || "(no subject)"} · ${who(y)} · ${ago(y.at)}`)}</option>`).join("")}</select>` : ""}
      <div class="loop-b" role="group" aria-label="${h(L("Kaise bhejna hai", "How to send it"))}">
        <button type="button" data-loop="re" ${on(!!x)}>↩ <span><b>${top.own ? L("Usi mail mein aage likho", "Go on in that mail") : L("Isi mail par reply", "Reply in this mail")}</b><small>${L("Loop chalta rahega, purani baatcheet neeche", "Same conversation, the earlier mails below")}</small></span></button>
        <button type="button" data-loop="new" ${on(cur === "new")}>✉️ <span><b>${L("Nayi mail", "New mail")}</b><small>${L("Alag subject, alag mail", "Its own subject, its own mail")}</small></span></button></div>
      ${list.length > 1 && !more ? `<button type="button" class="loop-more" data-loop-more>${L(`Is customer ki ${list.length - 1} aur mail`, `${list.length - 1} more with this customer`)} ▾</button>` : ""}
      ${cur === null ? `<div class="loop-q">👆 ${L("Pehle chuno: isi mail ke loop mein, ya nayi mail?", "Choose first: in this conversation, or a new mail?")}</div>` : ""}`;
    box.querySelector('[data-loop="re"]').onclick = () => pick(top.id);
    box.querySelector('[data-loop="new"]').onclick = () => pick("new");
    const sel = box.querySelector("[data-loop-m]"); if (sel) sel.onchange = () => { if (x) fieldsOff(); pick(+sel.value); };
    const mb = box.querySelector("[data-loop-more]"); if (mb) mb.onclick = () => { more = true; draw(); };
  }
  const fieldsOff = () => { const c = cur; cur = "new"; fields(); cur = c; };       // another mail of the list: start from what was there before
  async function find(again = false) {
    // a reply the person can see in the CRM: the box is there from the start, and tells where the mail is when it can't be answered from here
    let seen = reply ? { id: reply.id, user_id: reply.user_id } : want;
    const near = seen || (!lead?.id && !rfq?.id) ? Promise.resolve(null)
      : sb.from("email_messages").select("id, user_id").eq("direction", "in").eq("provider", "outlook").eq(lead?.id ? "lead_id" : "rfq_id", lead?.id || rfq.id)
        .or("intent.is.null,intent.not.in.(bounce,auto_reply)").gte("created_at", new Date(Date.now() - 120 * 864e5).toISOString()).order("created_at", { ascending: false }).limit(1).then(({ data }) => data?.[0] || null, () => null);
    if (seen || again) { shown = true; draw(); } else near.then((r) => { if (r && !list) { seen = r; shown = true; draw(); } });
    const body = { action: "thread", own: true, quotes, ...(want ? { want: want.id } : {}), ...(reply ? { id: reply.id } : lead?.id ? { lead: lead.id } : rfq?.id ? { rfq: rfq.id } : {}) };
    let d = null;
    for (let i = 0; i < 2 && !d?.ok; i++) {          // a short hiccup (network / Microsoft) is asked once more before it becomes "a new mail"
      if (i) await new Promise((ok) => setTimeout(ok, 900));
      try { const r = await sb.functions.invoke("outlook-draft", { body }); d = r.error ? null : r.data; } catch { d = null; }
      if (!m.isConnected) return;
      if (d && !d.ok && d.code && d.code !== "fail") break;          // no permission / no mailbox: asking again changes nothing
    }
    seen = seen || (await near);
    if (!d?.ok) { err = !!seen; shown = err; list = []; cur = "new"; return draw(); }
    list = d.list || [];
    if (!list.length) { elsewhere = seen ? { mine: seen.user_id === S.me.id, who: userName(seen.user_id) } : null; shown = !!elsewhere; cur = "new"; return draw(); }
    shown = true;
    const hit = reply ? list[0] : (want && list.find((x) => x.id === want.id)) || list.find((x) => x.same && !x.own);
    if (hit && hit !== list[0]) more = true;             // another mail than the first one is chosen: the list shows which
    pick(hit ? hit.id : !list[0].own && Date.now() - new Date(list[0].at) < 30 * 864e5 ? null : "new");
  }
  find();
  return {
    use: mine, newMail: () => pick("new"),
    // the template was changed: its subject waits below the reply's
    subject: () => { if (!mine()) return; was.sub = sub.value; sub.value = RE(mine().subject); },
    wait: () => {
      if (!list && shown) return L("Ek second — customer ka reply Outlook mein dekh rahe hain", "One second — looking up the customer's reply in Outlook");
      if (list?.length && cur === null) { box.scrollIntoView({ block: "center", behavior: "smooth" }); box.classList.remove("nudge"); void box.offsetWidth; box.classList.add("nudge"); return L("Pehle chuno: isi mail par reply, ya nayi mail?", "Choose first: reply in this mail, or a new mail?"); }
      return "";
    },
  };
}

/** The bar on top of a quotation: is there a mail to go on in?  onGo({ id, user_id }) opens the composer with that mail chosen. */
export async function loopBar(q, m, onGo) {
  const { data: x, error } = await sb.rpc("quote_loop", { p_id: q.id });
  if (error) return console.warn("quote_loop", error.message);          // only the bar is missing; Email asks Outlook itself
  m.querySelector(".qloop")?.remove();
  if (!x?.id || !m.isConnected) return;
  const mine = x.user_id === S.me.id, sent = x.kind === "sent";
  const box = document.createElement("div"); box.className = "qloop" + (sent ? " wait" : ""); box.setAttribute("role", "note");
  box.innerHTML = `<span class="ql-i" aria-hidden="true">${sent ? "✉️" : "💬"}</span><div class="ql-t"><b>${
      sent ? L("Mail ja chuki hai, reply abhi nahi aaya", "Mailed, no reply yet")
      : !mine ? L(`Customer ka reply ${h(userName(x.user_id))} ke Outlook mein hai`, `The customer's reply is in ${h(userName(x.user_id))}'s Outlook`)
      : x.kind === "other" ? L("Is customer ki aakhri mail", "This customer's last mail") : L("Customer ka reply aaya hai", "The customer has replied")}</b>
    <span class="ql-s">${h(x.subject || "(no subject)")} · ${sent ? "→ " : ""}${h(String(x.who || "").split(",")[0])} · ${h(ago(x.at))}</span>${x.text ? `<span class="ql-q">“${h(x.text)}”</span>` : ""}</div>
    ${mine ? `<button type="button" class="btn sm primary" title="${h(L("Nayi mail nahi banegi — isi mail ke loop mein jayegi, PDF ke saath", "No new mail — it goes in this same conversation, with the PDF"))}">↩ ${sent ? L("Usi mail mein aage likho", "Go on in that mail") : L("Isi mail par reply", "Reply in this mail")}</button>` : ""}`;
  const lock = m.querySelector(".qlockbar"), b = box.querySelector("button");
  if (lock) lock.after(box); else m.querySelector(".modal-b").prepend(box);
  if (b) b.onclick = () => busy(b, () => onGo({ id: x.id, user_id: x.user_id }));
}
