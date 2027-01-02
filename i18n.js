// =====================================================================
//  Genesis CRM — language: "hinglish" (source text) or "en".
//  The UI is written in Hinglish. In English mode every rendered text
//  node, placeholder, title and aria-label is translated on the fly
//  (MutationObserver), so pages, toasts, modals, notifications and
//  server messages all switch together. User data is never touched.
// =====================================================================
let LANG = "en";   // English by default; Hinglish only when the person picked it
try { LANG = localStorage.getItem("crm_lang") === "hinglish" ? "hinglish" : "en"; } catch { /* storage blocked */ }
export const getLang = () => LANG;
export const isEn = () => LANG === "en";
/** pick text by language inline: L("Hinglish", "English") */
export const L = (hi, en) => (LANG === "en" ? en : hi);

// [Hinglish, English] — whole text nodes AND multi-word fragments of sentences
const D = [
  // HR Form 16 (v212)
  ["Form 16 sirf HR upload kar sakta hai", "Only HR can upload Form 16"],
  ["Form 16 ka financial year (FY) chuno", "Pick the financial year (FY) for the Form 16"],
  // ---------- lock release reasons (saved as Hinglish text, shown later in history / requests) ----------
  ["Number band / galat", "Number off / wrong"], ["Interested nahi", "Not interested"], ["Baad mein call karo", "Call back later"],
  ["Kahin aur se le liya", "Bought elsewhere"], ["Mera area / product nahi", "Not my area / product"],
  // ---------- navigation / titles ----------
  ["Aaj ki calling", "Today's calls"], ["Inbox (replies)", "Inbox (replies)"], ["Follow-ups & tasks", "Follow-ups & tasks"],
  ["Email / WA templates", "Email / WA templates"], ["Lock requests", "Lock requests"], ["Audit log", "Audit log"],
  // ---------- login / auth ----------
  ["Har call, har lead, har RFQ — ek jagah.", "Every call, every lead, every RFQ — in one place."],
  ["Team ke liye secure CRM: auto leads, RFQ tracking, follow-ups aur live reports.", "A secure CRM for your team: auto leads, RFQ tracking, follow-ups and live reports."],
  ["✓ Naye leads har Mon / Wed / Fri apne aap", "✓ New leads automatically every Mon / Wed / Fri"],
  ["✓ IndiaMART & website RFQs seedha inbox mein", "✓ IndiaMART & website RFQs straight to your inbox"],
  ["✓ Role-based access, audit log", "✓ Role-based access, audit log"],
  ["Apne work email se login karo.", "Sign in with your work email."], ["Password bhool gaye?", "Forgot password?"],
  ["Email ya password galat hai", "Wrong email or password"], ["Bahut galat attempts.", "Too many wrong attempts."], ["sec ruko.", "seconds, then try again."],
  ["Email daalo — reset link bhejenge.", "Enter your email — we'll send a reset link."], ["Reset link bhejo", "Send reset link"],
  ["Email check karo", "Check your email"], ["Agar ye email registered hai to reset link aa jayega.", "If this email is registered, a reset link is on its way."],
  ["Naya password", "New password"], ["Kam se kam 10 characters, letters + number.", "At least 10 characters, letters + a number."],
  ["Dono password same nahi hain", "The two passwords don't match"], ["10+ characters, letters aur number dono", "10+ characters with letters and a number"],
  ["Password update ho gaya ✔", "Password updated ✔"], ["Account activate nahi hai", "Account not activated"],
  ["Aapka login ban gaya hai, par Admin ne abhi tak access nahi diya. Admin se bolo Team page se aapko activate kare.", "Your login exists, but an Admin hasn't given you access yet. Ask an Admin to activate you from the Team page."],
  ["Profile load nahi hua:", "Could not load profile:"], ["Inactivity ki wajah se logout", "Logged out due to inactivity"],
  ["Logout karna hai?", "Log out?"], ["Setup baaki hai", "Setup pending"],
  ["mein apna Supabase URL aur anon key daalo. Steps", "— add your Supabase URL and anon key. Steps are in"],
  ["App load nahi hua", "App failed to load"], ["File nahi mili:", "File not found:"],
  ["App start nahi hua. Browser console (Cmd+Option+J) ka screenshot bhejo.", "App did not start. Send a screenshot of the browser console (Cmd+Option+J)."],
  ["supabase.js load nahi hui — ise GitHub pe upload karo.", "supabase.js did not load — upload it to GitHub."],
  ["Check karo ki GitHub repo mein ye saari files hain: index.html, styles.css, main.js, core.js, data.js, config.js, supabase.js, 591.supabase.js, frame-guard.js.", "Check that the GitHub repo has all these files: index.html, styles.css, main.js, core.js, data.js, config.js, supabase.js, 591.supabase.js, frame-guard.js."],
  // ---------- dashboard ----------
  ["Namaste, main", "Hello, this is"], ["Namaste,", "Hello,"], ["Namaste", "Hello"],
  ["Calling shuru karo", "Start calling"], ["Meri calls aaj", "My calls today"], ["Team calls aaj", "Team calls today"], ["log online", "online"],
  ["Follow-ups (24 ghante)", "Follow-ups (24 hours)"], ["Mere active leads", "My active leads"], ["free pool mein · +", "in free pool · +"],
  ["is hafte", "this week"], ["Unread replies", "Unread replies"], ["emails aaj bheje", "emails sent today"],
  ["🙋 Lock requests", "🙋 Lock requests"], ["Koi aapka lead maang raha hai", "Someone is asking for your lead"],
  ["Meri calls", "My calls"], ["— last 14 din", "— last 14 days"], ["🏆 Aaj ka leaderboard", "🏆 Today's leaderboard"],
  ["Abhi koi employee nahi", "No employees yet"], ["Aane wale follow-ups", "Upcoming follow-ups"],
  ["Koi follow-up pending nahi 🎉", "No pending follow-ups 🎉"], ["Abhi koi RFQ nahi", "No RFQs yet"], ["Sab →", "All →"],
  ["📢 Sab ko announcement", "📢 Announcement to everyone"], ["Announcement bhej diya ✔", "Announcement sent ✔"],
  // ---------- today / queue ----------
  ["Aaj ka target", "Today's target"], ["Next lead call karo", "Call next lead"], ["⏰ Follow-ups due", "⏰ Follow-ups due"],
  ["Koi follow-up due nahi", "No follow-ups due"], ["🆕 Fresh leads", "🆕 Fresh leads"], ["Aapke naam koi fresh lead nahi", "No fresh leads assigned to you"],
  ["Neeche free pool se lo — ya \"Next lead\" dabao, system apne aap agla free lead lock kar dega.", "Pick one from the free pool below — or press \"Call next lead\" and the system will lock the next free lead for you."],
  ["🔓 Free pool — jo pehle lock kare uska (", "🔓 Free pool — first to lock gets it ("], ["Pool khaali hai", "Pool is empty"], ["— Automation se naye leads lao", "— bring new leads from Automation"],
  ["🔒 Lock & open", "🔒 Lock & open"], ["Abhi koi free lead nahi mila — refresh karke dekho", "No free lead available right now — try refreshing"], ["🎉 Queue khatam!", "🎉 Queue finished!"],
  // ---------- lead drawer ----------
  ["Aap is lead pe kaam kar rahe ho", "You are working on this lead"], ["permanent (won)", "permanent (won)"],
  ["· har call / email pe apne aap badhta hai", "· extends automatically with every call / email"],
  ["is lead pe kaam kar raha/rahi hai", "is working on this lead"], ["is RFQ pe kaam kar raha/rahi hai", "is working on this RFQ"],
  [". Aap dekh sakte ho, par call / email / edit sirf", ". You can view it, but only this person can call / email / edit:"],
  ["Aap dekh sakte ho, edit / quote / email sirf", "You can view it; only this person can edit / quote / email:"],
  ["karega.", ""], ["Free lead", "Free lead"], ["Jo pehle lock karega, wahi kaam karega. Lock karte hi number dikhega.", "Whoever locks it first works on it. The number appears once you lock it."],
  ["🔒 Lock karke shuru karo", "🔒 Lock & start"], ["🙋 Request access", "🙋 Request access"], ["Force release", "Force release"],
  ["Call ka result", "Call outcome"], ["Short note (optional) — kisse baat hui, kya bola…", "Short note (optional) — who you spoke to, what they said…"],
  ["Uthaya nahi", "No answer"], ["Busy, baad mein", "Busy, call later"], ["Interested nahi", "Not interested"], ["Galat number", "Wrong number"],
  ["Interested hai", "Interested"], ["Quote bheja", "Quote sent"], ["Demo / meeting fix", "Demo / meeting fixed"], ["Deal ho gayi 🎉", "Deal won 🎉"],
  ["Kal", "Tomorrow"], ["+3 din", "+3 days"], ["+1 hafta", "+1 week"], ["Skip → next lead", "Skip → next lead"],
  ["🎯 Call script", "🎯 Call script"], ["bol raha/rahi hoon", "calling from"], ["Poocho:", "Ask:"],
  ["Note add karo", "Add note"], ["RFQ banao", "Create RFQ"], ["Quotation banao", "Create quotation"], ["Abhi koi activity nahi", "No activity yet"],
  ["Koi open task nahi", "No open tasks"], ["bheje ·", "sent ·"], ["replies · last reply", "replies · last reply"],
  ["🔒 Lead aapke naam lock ho gaya", "🔒 Lead locked to you"], ["Lead release karna hai? Phir koi bhi isko le sakta hai.", "Release this lead? Anyone will be able to take it."],
  ["🔓 Lead release ho gaya — ab pool mein hai", "🔓 Lead released — it's back in the pool"], ["Release nahi hua", "Release failed"],
  ["ka lock hatana hai? Unhe notification jayega.", "— remove their lock? They will be notified."], ["ka lock hatana hai?", "— remove their lock?"],
  ["Lead ab aapke paas locked nahi hai", "This lead is no longer locked to you"], ["Follow-up hata diya", "Follow-up removed"],
  ["Date choose karo", "Choose a date"], ["Haan, karo", "Yes, do it"], ["Haan, badlo", "Yes, change it"],
  ["\" ko permanently delete karna hai?", "\" — delete permanently?"], ["ne ye lead lock kar liya", "locked this lead"],
  ["Naya lead", "New lead"], ["Company naam zaroori hai", "Company name is required"], ["Lead add ho gaya ✔", "Lead added ✔"],
  ["Ye lead aapke paas locked nahi hai", "This lead isn't locked to you"], ["Lock badal gaya — status update nahi hua", "Lock changed — status was not updated"],
  ["Card ko drag karke status badlo · har column max 100 dikhte hain", "Drag a card to change status · max 100 shown per column"],
  // ---------- leads table ----------
  ["Search company, contact, phone, city…", "Search company, contact, phone, city…"], ["Sab leads", "All leads"],
  ["🔒 Mere (locked by me)", "🔒 Mine (locked by me)"], ["🔒 Doosron ke paas", "🔒 Locked by others"], ["🔒 Aap", "🔒 You"],
  ["Koi lead nahi mila", "No leads found"], ["Filters badal ke dekho", "Try changing the filters"],
  ["✉️ Bulk email", "✉️ Bulk email"], ["Ek baar mein max 50 companies ko bulk email (Gmail limit) — kam select karo", "Bulk email is limited to 50 companies at a time (Gmail limit) — select fewer"],
  ["Bulk email sirf apne locked leads ko — pehle lock karo", "Bulk email only goes to leads locked by you — lock them first"],
  ["Selected leads mein kisi ka email address nahi hai", "None of the selected leads has an email address"],
  ["leads skip (doosron ke / free) — sirf aapke", "leads skipped (others' / free) — will go only to your"], ["leads ko jayega", "leads"],
  ["leads assign ho gaye ✔", "leads assigned ✔"], ["leads distribute hue", "leads distributed"],
  ["CSV se leads import", "Import leads from CSV"], ["Excel mein", "In Excel use"], ["karo. Columns (header row mein):", "Columns (in the header row):"],
  [". Duplicate phone numbers apne aap skip honge.", ". Duplicate phone numbers are skipped automatically."],
  ["File 5MB se badi hai", "File is larger than 5 MB"], ["CSV khaali hai", "CSV is empty"], ["Company column nahi mila", "Company column not found"],
  // ---------- RFQs ----------
  ["Naya RFQ", "New RFQ"], ["Ye RFQ aapke paas hai", "This RFQ is yours"], ["Free RFQ", "Free RFQ"],
  ["Lock karo — phir sirf aap is pe kaam karoge.", "Lock it — then only you can work on it."], ["🔒 Lock karo", "🔒 Lock"],
  ["🔒 RFQ aapke naam lock", "🔒 RFQ locked to you"], ["RFQ release karna hai?", "Release this RFQ?"],
  ["Company aur product zaroori", "Company and product are required"], ["Save nahi hua — RFQ ab aapke paas locked nahi hai", "Not saved — this RFQ is no longer locked to you"],
  ["Lead kholo", "Open lead"], ["Aap (save pe)", "You (on save)"], ["Koi RFQ nahi", "No RFQs"],
  ["IndiaMART / website se naye RFQ apne aap yahan aayenge.", "New RFQs from IndiaMART / your website will appear here automatically."],
  ["Website / Google Form se RFQ", "RFQs from your website / Google Form"], ["Apni website ke enquiry form ko is URL pe", "Point your website enquiry form to this URL with"],
  ["karo. RFQ + lead apne aap ban jayega aur sabko live notification jayega.", ". An RFQ + lead is created automatically and everyone gets a live notification."],
  [". Bot se bachne ke liye ek hidden field", ". To block bots, keep a hidden field"], ["khaali rakho. Website ka domain", "empty. Your website domain must be in the"],
  ["secret mein hona chahiye; server-to-server (Zapier / Apps Script) ke liye header", "secret; for server-to-server (Zapier / Apps Script) send the header"],
  // ---------- tasks / quotes ----------
  ["Mere", "Mine"], ["🔴 Overdue", "🔴 Overdue"], ["🟡 Aaj", "🟡 Today"], ["📅 Aage", "📅 Later"], ["Naya task", "New task"],
  ["Kya karna hai *", "What needs to be done *"], ["Kab", "When"], ["Kisko", "Assign to"], ["Title aur time daalo", "Enter a title and time"],
  ["GST quotations — CGST/SGST ya IGST state ke hisaab se apne aap.", "GST quotations — CGST/SGST or IGST applied automatically by state."],
  ["Abhi koi quotation nahi", "No quotations yet"], ["Lead ya RFQ se “Quotation banao” dabao.", "Press “Create quotation” on a lead or RFQ."],
  ["Nayi quotation", "New quotation"], ["Customer naam daalo", "Enter the customer name"],
  // ---------- reports / team / automation / audit ----------
  ["Meri performance", "My performance"], ["Naam", "Name"], ["Avg / din", "Avg / day"], ["Is period mein koi call nahi", "No calls in this period"],
  ["Emails bheje", "Emails sent"], ["Companies jinhone reply kiya", "Companies that replied"], ["Is period mein CRM se koi email nahi gaya", "No emails sent from the CRM in this period"],
  ["🔒 Disable karte hi user ka login band, aur uske pending (new/contacted) leads pool mein wapas. Har change Audit log mein record hota hai.", "🔒 Disabling a user stops their login immediately and returns their pending (new/contacted) leads to the pool. Every change is recorded in the Audit log."],
  ["Naya user", "New user"], ["Naam *", "Name *"], ["Kuch select nahi = saari categories", "Nothing selected = all categories"],
  ["User ko ye password do; wo login ke baad Profile se badal sakta hai.", "Give the user this password; they can change it from Profile after logging in."],
  ["Naam aur email daalo", "Enter name and email"], ["User ban gaya ✔ — email + password share karo", "User created ✔ — share the email + password"],
  ["ko disable karna hai? Login turant band ho jayega.", "— disable? Their login stops immediately."],
  ["Read-only (Admin edit karega)", "Read-only (Admin can edit)"], ["Abhi chalao", "Run now"], ["Schedule ka wait kiye bina abhi naye leads/RFQs lao.", "Fetch new leads/RFQs now without waiting for the schedule."],
  ["Max naye leads per run", "Max new leads per run"], ["> Naye leads team mein apne aap baanto (least-loaded first, category match)", "Auto-distribute new leads to the team (least-loaded first, category match)"],
  ["Naye leads team mein apne aap baanto (least-loaded first, category match)", "Auto-distribute new leads to the team (least-loaded first, category match)"],
  ["Kam se kam ek din choose karo", "Choose at least one day"], ["Abhi tak koi run nahi", "No runs yet"], ["Chal raha hai… 1-2 minute lag sakte hain", "Running… this can take 1-2 minutes"],
  ["entries · 180 din tak rakhe jaate hain", "entries · kept for 180 days"],
  // ---------- profile ----------
  ["Mera profile", "My profile"], ["Naam (email signature mein jayega)", "Name (used in email signature)"], ["Email kholne ke liye", "Open emails in"],
  ["Computer ka mail app", "Computer mail app"], ["Password badlo", "Change password"], ["Password match nahi hua", "Passwords don't match"],
  // ---------- composer ----------
  ["— Blank (sirf signature) —", "— Blank (signature only) —"], ["— Blank —", "— Blank —"], ["Mere templates", "My templates"], ["Mere templates · English", "My templates · English"], ["Mere templates · Hinglish", "My templates · Hinglish"],
  ["Email address nahi hai — upar daal do (lead mein bhi save ho jayega).", "No email address — add one above (it will be saved to the lead too)."],
  ["Phone number nahi hai.", "No phone number."], ["Ye number landline lagta hai — WhatsApp shayad na chale.", "This looks like a landline — WhatsApp may not work."],
  ["email gaya tha — dobara bhejna hai?", "was emailed — send again?"],
  [") — har company ko alag dikhega, ek doosre ka email nahi dikhega", ") — each company sees it separately, nobody sees the others' email"],
  ["Koi valid email nahi", "No valid email"], ["leads skip (email nahi hai)", "leads skipped (no email)"],
  ["**text** = bold. Aap kuch bhi edit kar sakte ho — bhejne se pehle sab yahin badlo.", "**text** = bold. You can edit anything — change it here before sending."],
  ["3 din baad follow-up reminder set karo", "Set a follow-up reminder in 3 days"], ["mein kholo ↗", "↗"], ["mein kholo", ""],
  ["WhatsApp kholo", "Open WhatsApp"], ["Pehle text select karo", "Select some text first"],
  ["Template badalne se aapke changes chale jayenge. Continue?", "Changing the template will discard your edits. Continue?"],
  ["Copied ✔ — kahin bhi paste karo", "Copied ✔ — paste it anywhere"], ["Formatting ke saath copy", "Copy with formatting"], ["Copy nahi hua", "Copy failed"],
  ["Browser ne naya tab block kiya.", "The browser blocked the new tab."], ["Email galat hai:", "Invalid email:"], ["To mein email daalo", "Enter an email in To"],
  ["Kisi selected lead ka email nahi hai", "None of the selected leads has an email"], ["Subject daalo", "Enter a subject"],
  ["Message lamba tha — body clipboard mein copy hai, compose mein Ctrl+V / Cmd+V karo", "The message was long — the body is on your clipboard, press Ctrl+V / Cmd+V in the compose window"],
  ["mein draft ready — wahan Send dabao", "draft ready — press Send there"], ["Number nahi hai", "No number"],
  ["💬 WhatsApp khul raha hai — wahan Send dabao", "💬 Opening WhatsApp — press Send there"],
  ["🔒 Lock aapke naam — ab sirf aap is pe kaam karoge", "🔒 Locked to you — now only you work on it"],
  ["is pe kaam kar raha hai — pehle \"Request access\" karo", "is working on it — send a \"Request access\" first"],
  ["is pe kaam kar raha hai (till", "is working on it (till"], ["Aapke paas already", "You already have"],
  ["active locks hain — pehle kuch release karo", "active locks — release some first"], ["Lock nahi mil paya", "Could not get the lock"], ["Koi aur", "Someone else"],
  // ---------- templates ----------
  ["Template save karo", "Save template"], ["💾 Template save", "💾 Save template"], ["Poori team ke liye (company template)", "For the whole team (company template)"],
  ["Tip: company naam ki jagah", "Tip: instead of the company name write"], [", contact ke liye", ", for the contact"],
  ["likho — har lead ke liye apne aap bhar jayega.", "— it fills in automatically for every lead."], ["Naam daalo", "Enter a name"], ["Template saved ✔", "Template saved ✔"],
  ["Naya template", "New template"], ["Mera", "Mine"], ["Abhi koi template nahi", "No templates yet"], ["Preview sample data ke saath.", "Preview with sample data."],
  ["\" delete karna hai?", "\" — delete?"], ["Template edit", "Edit template"], ["Kahan use ho", "Use for"], ["Leads + RFQs", "Leads + RFQs"],
  ["Sirf leads", "Leads only"], ["Sirf RFQs", "RFQs only"], ["Auto-select stage", "Auto-select stage"], ["Naya lead", "New lead"],
  ["Follow-up (reply nahi aaya)", "Follow-up (no reply yet)"], ["Quote bheja", "Quote sent"], ["+ Variable daalo", "+ Insert variable"],
  ["= contact naam, nahi ho toh \"Sir/Madam\"", "= contact name, or \"Sir/Madam\" if missing"], ["Company template (poori team dekh payegi)", "Company template (visible to the whole team)"],
  ["Naam aur message zaroori hain", "Name and message are required"], ["Dono languages", "Both languages"],
  // ---------- inbox ----------
  ["setup nahi", "not set up"], ["connect nahi", "not connected"], ["Gmail setup dobara", "Set up Gmail again"],
  ["Saare replies", "All replies"], ["Search company, email, subject…", "Search company, email, subject…"],
  ["Abhi koi reply nahi", "No replies yet"], ["Jin companies ko CRM se mail kiya hai, unke reply yahan aayenge.", "Replies from companies you emailed through the CRM will appear here."],
  ["Pehle upar se Gmail / Outlook connect karo.", "Connect Gmail / Outlook above first."], ["← Koi reply select karo", "← Select a reply"],
  ["Bheja", "Sent"], ["✅ Reply aaya", "✅ Replied"], ["din, no reply", "days, no reply"], ["Follow-up bhejo", "Send follow-up"],
  ["Koi pending follow-up nahi 🎉", "No pending follow-ups 🎉"], ["Abhi tak CRM se koi email nahi gaya", "No emails sent from the CRM yet"],
  ["Message nahi mila", "Message not found"], ["🔥 Interested mark", "🔥 Mark interested"], ["⏰ Kal follow-up", "⏰ Follow-up tomorrow"],
  ["⏰ Kal ka follow-up set", "⏰ Follow-up set for tomorrow"], ["💰 Quote maanga", "💰 Quote requested"], ["Inbox mein wapas", "Back in inbox"],
  ["(email reply se)", "(from email reply)"], ["🔗 Gmail replies connect karo", "🔗 Connect Gmail replies"],
  ["Ye aapke", "This installs a small script in your"], ["apne Gmail", "own Gmail"],
  ["mein ek chhota script lagata hai jo har 10 minute mein check karta hai ki jin companies ko aapne CRM se mail kiya, unka reply aaya ya nahi — aur sirf wahi replies yahan dikhata hai. Koi aur email CRM mein nahi aata.", "that checks every 10 minutes whether the companies you emailed from the CRM have replied — and shows only those replies here. No other email ever comes into the CRM."],
  ["Neeche", "Click"], ["Code banao", "Generate code"], ["dabao aur code copy karo.", "below and copy the code."],
  ["kholo (usi Gmail account se jisse mail bhejte ho).", "(with the same Gmail account you send mail from)."],
  ["Wahan ka sara code hata ke ye code paste karo → 💾 Save.", "Delete everything there, paste this code → 💾 Save."],
  ["Upar function list mein", "In the function list at the top select"], ["select karke", "and press"], ["→ apna account →", "→ your account →"],
  ["Bas! 10 minute mein pehli sync ho jayegi. Status yahan Inbox mein dikhega.", "Done! The first sync happens within 10 minutes. The status shows here in the Inbox."],
  ["🔒 Code mein aapka personal token hai. Naya code banane se purana token band ho jata hai.", "🔒 The code contains your personal token. Generating new code disables the old token."],
  ["Naya code banao", "Generate new code"], ["Copy nahi hua — select karke copy karo", "Copy failed — select it and copy manually"],
  ["Outlook replies padhne ke liye Admin ko ek baar Microsoft (Azure) mein free app register karni hogi (5 minute). Steps", "To read Outlook replies an Admin must register a free app in Microsoft (Azure) once (5 minutes). Steps are in"],
  ["mein hain. Uske baad", ". After that, as soon as you add"], ["daalte hi yahan \"Outlook connect\" button aa jayega.", "to config.js an \"Outlook connect\" button appears here."],
  ["Gmail / Google Workspace wale abhi “Gmail connect” use kar sakte hain.", "Gmail / Google Workspace users can use “Gmail connect” right away."],
  ["Outlook login chahiye", "Outlook sign-in needed"], ["naye Outlook replies", "new Outlook replies"], ["naye replies", "new replies"],
  // ---------- notifications / requests ----------
  ["Sab read", "Mark all read"], ["Koi notification nahi", "No notifications"], ["✅ De do", "✅ Approve"], ["Mana karo", "Decline"], ["Mana", "Decline"],
  ["✅ Lock transfer ho gaya", "✅ Lock transferred"], ["Request decline ki", "Request declined"], ["Request ab pending nahi hai", "This request is no longer pending"],
  ["🙋 Mujhse maange gaye", "🙋 Requested from me"], ["📤 Maine maange", "📤 My requests"], ["👥 Team ke pending requests", "👥 Team's pending requests"],
  ["maang raha/rahi hai", "is requesting it"], ["se access maango", "— request access"],
  ["ke paas locked hai (till", "has it locked (till"], ["). Request bhejne pe unhe notification jayega; wo approve karenge toh lock aapke naam ho jayega.", "). They'll get a notification; if they approve, the lock moves to you."],
  ["Reason (optional)", "Reason (optional)"], ["e.g. Ye mera purana client hai / unhone mujhe call kiya", "e.g. This is my old client / they called me"],
  ["Request bhejo", "Send request"], ["Lead ab free hai — seedha lock kar lo", "The lead is free now — just lock it"],
  ["Request pehle se bheji hui hai", "Request already sent"], ["ko bhej di ✔", "— request sent ✔"],
  // ---------- server-side texts (DB notifications / activity / errors) ----------
  ["Lock hataya gaya", "Lock removed"], ["ne aapka lock release kiya", "released your lock"], ["ye lead maang raha/rahi hai", "is requesting this lead"],
  ["ye RFQ maang raha/rahi hai", "is requesting this RFQ"], ["✅ Access mil gaya", "✅ Access granted"], ["❌ Request decline hui", "❌ Request declined"],
  ["ne lock aapko de diya", "gave you the lock"], ["ne request mana ki", "declined your request"], ["lead aapko assign hue", "leads assigned to you"],
  ["naye leads aapko mile", "new leads for you"], ["📨 Naya RFQ:", "📨 New RFQ:"], ["🔒 Lock liya:", "🔒 Locked by:"], ["🔓 Release kiya:", "🔓 Released by:"],
  ["✉️ Email bheja →", "✉️ Email sent →"], ["delete ki", "deleted"], ["— saath mein delete:", "— also deleted:"], ["Signature profile sirf IT Head, Director aur allowed Admins ke liye hai", "The Signature profile is only for the IT Head, the Director and allowed Admins"], ["Signature profile sirf owner ke liye hai", "The Signature profile is only for the owner"],
  ["Vendor PO sirf Admin delete kar sakta hai", "Only an Admin can delete a Vendor PO"], ["Order sirf Manager / Admin delete kar sakta hai", "Only a Manager / Admin can delete an order"], ["📩 Reply aaya:", "📩 Reply received:"], ["⚠️ Mail nahi pahuncha:", "⚠️ Mail not delivered:"], ["❌ Mail nahi pahuncha", "❌ Not delivered"], ["⚠️ Mail nahi pahuncha (bounce) — email address check karo", "⚠️ Mail not delivered (bounce) — check the email address"], ["Email address galat ya band ho sakta hai — lead ka email check karo.", "The email address may be wrong or closed — check the lead's email."],
  ["CRM se bheji mail ka jab reply aayega, yahan dikhega.", "Answers to the mails you send from the CRM show up here."],  ["banayi —", "created —"],
  ["naye RFQs add hue", "new RFQs added"], ["naye leads,", "new leads,"], ["assign hue", "assigned"],
  ["Lead reassign sirf Manager/Admin kar sakta hai", "Only a Manager/Admin can reassign leads"], ["Admin apna khud ka role/active nahi hata sakta", "An Admin can't remove their own role / active status"],
  ["Lock badalne ke liye Claim / Release button use karo", "Use the Lock / Release buttons to change a lock"],
  ["Ye quotation kisi aur ki hai — unse ya manager se bhejwao", "This quotation belongs to someone else — ask them or a manager to send it"],
  ["Is quotation ka customer kisi aur ke paas lock hai — pehle Request bhejo", "This quotation's customer is locked by someone else — send a request first"],
  ["Ye product line pehle se kisi aur ke paas hai", "Someone else already holds this product line"], ["Sirf Admin / Manager", "Admin / Manager only"], ["Follow-up ka time galat hai", "The follow-up time isn't valid"], ["Galat status", "That status isn't valid"], ["Sirf Admin", "Admins only"], ["Password kam se kam 10 characters, letters + number", "Password needs at least 10 characters, letters + a number"],
  ["Role galat hai", "Invalid role"], ["User limit (40) poori ho gayi", "User limit (40) reached"], ["Khud ko disable nahi kar sakte", "You can't disable yourself"],
  ["Khud ko delete nahi kar sakte", "You can't delete yourself"], ["Not allowed (token galat ya user inactive)", "Not allowed (wrong token or inactive user)"],
  ["Aapko ye karne ki permission nahi hai", "You don't have permission to do this"], ["Ye phone number pehle se kisi lead mein hai", "This phone number already belongs to another lead"],
  ["Internet / server se connect nahi ho paya", "Could not connect to the internet / server"],
  ["Ye record ab aapke paas locked nahi hai (ya mila nahi) — refresh karo", "This record is no longer locked to you (or wasn't found) — refresh"],
  ["load nahi hui", "failed to load"], ["Data nahi hai", "No data"], ["Kuch nahi mila", "Nothing found"],
  ["Company, phone, RFQ… ya page ka naam", "Company, phone, RFQ… or a page name"], ["Search leads…", "Search leads…"],
  // ---------- business suite (server texts) ----------
  ["🛠 Ticket aapko assign hua:", "🛠 Ticket assigned to you:"], ["👁 Quotation kholi gayi:", "👁 Quotation opened:"],
  ["Pehli baar dekhi — abhi call karne ka sahi time hai!", "Opened for the first time — great moment to call!"], ["Dobara dekhi:", "Viewed again:"],
  ["👁 Mail khola:", "👁 Mail opened:"], ["🔗 Mail ka link khola:", "🔗 Clicked a link in the mail:"], ["Pehli baar khola — abhi call karne ka sahi time hai!", "Opened for the first time — great moment to call!"],
  ["Dobara khola:", "Opened again:"], ["👁 Customer ne mail khola:", "👁 Customer opened the mail:"],
  ["📧 Enquiry mail aayi — RFQ nahi bana:", "📧 Enquiry mail came in — no RFQ made:"], ["mail mein nahi mila — mail dekh ke RFQ khud banao", "not in the mail — check the mail and create the RFQ yourself"],
  ["nahi mila — call karke pooch lo", "not in the mail — ask on the call"], ["IndiaMART: har 15 minute apne aap chalta hai (alag se)", "IndiaMART: runs on its own every 15 minutes"],
  ["IndiaMART: key nahi daali — Automation → IndiaMART mein key daalo", "IndiaMART: no key yet — add it in Automation → IndiaMART"], ["pehle se the", "were already there"],
  ["✅ Quotation ACCEPT hui:", "✅ Quotation ACCEPTED:"], ["✏️ Customer ne changes maange:", "✏️ Customer requested changes:"],
  ["🔁 Renewal aaj:", "🔁 Renewal today:"], ["din mein:", "days:"], ["📊 Aaj ka report", "📊 Today's report"],
  ["👁 Customer ne quotation online dekhi:", "👁 Customer viewed quotation online:"], ["✅ Customer ne quotation online accept ki:", "✅ Customer accepted quotation online:"],
  ["duplicate lead(s) merge kiye", "duplicate lead(s) merged"], ["payment mila", "payment received"],
  // ---------- lock system / server notifications (035–037) ----------
  ["lead ka lock khatam — pool mein chale gaye", "lead lock(s) expired — back in the pool"],
  ["In par 3 din kaam nahi hua. Ab 7 din tak aap inhe dobara lock nahi kar sakte.", "No work on them for 3 days. You can't re-lock them for 7 days."],
  ["In par kaam nahi hua. Har lead pe ek chance kam hua — chances khatam hone par 7 din ka ban lagta hai.", "No work was done on them. Each lead used up one chance — once the chances run out, a 7-day ban starts."],
  ["kal tak chhoot jayenge", "will expire by tomorrow"],
  ["Aaj ek call / email kar do — lock apne aap 3 din badh jayega. List: Locks page → \"24 ghante mein khatam\".", "Make one call / email today — the lock extends by 3 days automatically. List: Locks page → \"Expiring in 24h\"."],
  ["aapse wapas pool mein", "taken back from you to the pool"], ["kaam nahi hua —", "no work done —"], ["koi call / email nahi", "no call / email"], ["Kaam nahi hua", "No work done"],
  ["Alag-alag log chuno", "Pick two different people"], ["Jisko dena hai wo active nahi hai", "The person you're giving it to is not active"], ["Ye user active nahi hai", "This user is not active"],
  ["ka kaam aapko mila", "— their work is now yours"],
  ["🚨 RFQ pe", "🚨 No call on an RFQ for"], ["min se koi call nahi:", "min:"], ["— kisi ko assign karo", "— assign it to someone"],
  ["⚡ Naya RFQ aapko diya:", "⚡ New RFQ assigned to you:"], ["min mein call karo, warna aage chala jayega", "min to call, or it moves to someone else"],
  ["⏩ RFQ aage bheja:", "⏩ RFQ moved on:"], ["min mein call / email nahi hua →", "min with no call / email → moved to"],
  ["min tak kisi ne nahi liya", "min nobody took it"], ["min mein koi call / email nahi", "min with no call / email"], ["Pool mein", "In the pool for"],
  ["↩️ Lead wapas mila:", "↩️ Lead handed back to you:"], ["ne ye lead dobara aapko diya", "gave this lead back to you"],
  ["✅ Aapke lock chances reset hue", "✅ Your lock chances were reset"], ["ne aapke saare chances / ban hata diye", "cleared all your chances / bans"],
  ["ne is lead ka chance / ban hata diya — ab aap ise dobara lock kar sakte ho", "cleared your chance / ban on this lead — you can lock it again"],
  ["↩️ Wapas diya →", "↩️ Handed back →"], ["Wapas diya:", "Handed back by"],
  ["⛔ Aapka access band kiya gaya", "⛔ Your access was turned off"], ["🔑 Aapka access update hua", "🔑 Your access was updated"],
  ["ne aapki settings badli — CRM apne aap update ho gaya", "changed your settings — your CRM updated itself"],
  ["📭 Aapka Gmail sync", "📭 Your Gmail sync has been stopped for"], ["ka Gmail sync", "— Gmail sync stopped for"],
  ["din se ruka hai", "days"], ["ghante se ruka hai", "hours"],
  ["Customer ke replies CRM mein nahi aa rahe. Theek karo: script.google.com → apna Genesis project → \"setup\" chuno → Run → Allow. (Ya Inbox → Gmail setup se naya code.)", "Customer replies aren't reaching the CRM. Fix: script.google.com → your Genesis project → pick \"setup\" → Run → Allow. (Or Inbox → Gmail setup for a new code.)"],
  ["Unke customer replies CRM mein nahi aa rahe. Unhe bolo: script.google.com → Genesis project → \"setup\" Run karein.", "Their customer replies aren't reaching the CRM. Ask them to run \"setup\" in script.google.com → Genesis project."],
  // ---------- undo / redo (017) ----------
  ["Ye change mila nahi", "Change not found"], ["Ye khud ek undo/redo hai", "This is itself an undo / redo"], ["Is change ka undo nahi ho sakta (settings / users)", "This change can't be undone (settings / users)"],
  ["30 din se purana change undo nahi hota", "Changes older than 30 days can't be undone"], ["Sirf apne changes undo kar sakte ho", "You can only undo your own changes"],
  ["24 ghante se purana change — Manager se bolo", "Older than 24 hours — ask a Manager"], ["Ye lead ab aapke paas nahi hai", "This lead is no longer yours"], ["Ye pehle se undo ho chuka hai", "This was already undone"],
  ["Undo nahi hua — ye cheez baad mein kisi ne badal di ya hata di hai", "Couldn't undo — someone changed or removed it afterwards"], ["Redo ke liye pehle undo hona chahiye", "Undo something first, then redo"],
  ["Wapas nahi aaya:", "Not restored:"], ["iska phone ya number ab kisi naye record par hai. Pehle naya wala delete ya merge karo", "its phone or number is now on a newer record. Delete or merge the newer one first"],
  ["Undo karne ke liye koi change nahi", "Nothing to undo"], ["Redo karne ke liye kuch nahi", "Nothing to redo"],
  // ---------- auto-leads (011/018/019 + auto-ingest) ----------
  ["nahi mila (website bhi check ki)", "not found (website checked too)"], ["Pehle se CRM mein hai (duplicate)", "Already in the CRM (duplicate)"], ["company website se mila", "found on the company website"],
  ["Website khuli nahi (band / galat website)", "Website didn't open (down / wrong website)"], ["Company ka naam website pe nahi mila", "Company name not found on the website"],
  ["Email website se match nahi hua", "Email doesn't match the website"], ["website pe likha", "listed on the website"],
  ["naye leads — sab mein phone, email, website aur address hai", "new leads — all have phone, email, website and address"],
  ["naye genuine leads — website, naam aur email verify kiye hue", "new genuine leads — website, name and email verified"],
  ["poore leads (baaki verify ho rahe hain)", "complete leads (the rest are being verified)"], ["adhure leads reject hue", "incomplete leads rejected"], ["leads reject hue", "leads rejected"],
  ["naye leads add hue (free)", "new leads added (free)"], ["OSM: cities / queries mein koi pehchani city ya business type nahi", "OSM: no known city or business type in cities / queries"],
  ["searches shuru — naye leads agle 10–30 minute mein apne aap aayenge", "searches started — new leads arrive automatically in the next 10–30 minutes"],
  ["IndiaMART: key set nahi hai (INDIAMART_CRM_KEY) — skip", "IndiaMART: key not set (INDIAMART_CRM_KEY) — skipped"], ["(5 min mein 1 hi call allowed)", "(only 1 call allowed per 5 min)"],
  ["IndiaMART adhura", "IndiaMART incomplete"], ["nahi) — skip:", "missing) — skipped:"],
  ["TradeIndia adhura", "TradeIndia incomplete"], ["ExportersIndia adhura", "ExportersIndia incomplete"], ["JustDial adhura", "JustDial incomplete"],
  ["jawab JSON nahi aaya — key / ID check karo, ya portal se mila API link daalo", "the reply wasn't JSON — check the key / IDs, or add the API link the portal gave you"],
  ["key nahi daali — Automation mein daalo", "no key yet — add it in Automation"], ["koi nayi enquiry nahi", "no new enquiries"], ["RFQ nahi bana —", "RFQ not created —"],
  ["API link portal ki apni https site ka hona chahiye", "The API link must be on the portal's own https site"], ["TradeIndia User ID sahi nahi", "The TradeIndia User ID isn't valid"],
  ["TradeIndia Profile ID sahi nahi", "The TradeIndia Profile ID isn't valid"], ["ExportersIndia ka email sahi nahi", "The ExportersIndia email isn't valid"], ["Sirf Admin link bana sakta hai", "Only an Admin can make the link"],
  ["Email galat hai", "Invalid email"], ["Ye details zaroori hain:", "These details are required:"], ["Save nahi hua", "Could not save"], ["Abhi backup lo", "Back up now"],
  // ---------- bell / phone notifications ----------
  ["📊 Aaj ka hisaab:", "📊 Today's money:"], ["📊 Aaj ka din", "📊 Your day"], ["replies bina jawab", "replies unanswered"],
  ["Login khatam ho gaya — dobara login karo", "Your login has ended — sign in again"], ["Pehle phone ka code daalo", "Enter the code from your phone first"],
  ["Apna 2-step yahan se nahi hatta — Mera profile se hatao, ya dusre Admin se bolo", "You can't remove your own 2-step here — use My profile, or ask another Admin"], ["Is user ka 2-step chalu nahi hai", "This person doesn't have 2-step on"],
  ["🔐 2-step login chalu ho gaya", "🔐 2-step login is on"], ["Ab password ke saath phone ka code bhi lagega. Aap nahi the? Turant Admin ko batao.", "Your login now needs the code from your phone too. Wasn't you? Tell an Admin now."],
  ["🔓 2-step login band ho gaya", "🔓 2-step login is off"], ["Ab sirf password se login hoga. Aap nahi the? Turant password badlo.", "The password alone is enough again. Wasn't you? Change your password now."],
  ["🔓 2-step hataya gaya:", "🔓 2-step removed:"], ["Kisne hataya:", "Removed by:"], ["Galat laga? Turant password badlo.", "Looks wrong? Change the password now."],
  ["⚠️ Aapke password se login hua, par code nahi diya", "⚠️ Someone used your password but gave no code"], ["⚠️ Password sahi, code nahi:", "⚠️ Right password, no code:"], ["galat code", "wrong codes"],
  ["aap the to theek hai. Aap nahi the to turant password badlo.", "fine if it was you. If not, change your password now."], ["unse pucho, warna unka password badlo.", "ask them; if it wasn't them, change their password."],
  ["galat lage to Team page → Logins se bahar karo.", "if it looks wrong, sign it out from Team page → Logins."],
  ["🔐 Naye device se login", "🔐 Login from a new device"], ["Naye device se login", "Login from a new device"],
  ["aap nahi the? Turant password badlo aur Mera profile → Logins se us device ko bahar karo.", "wasn't you? Change your password now and sign that device out from My profile → Logins."],
  ["billing shuru karo", "start billing"], ["badlav chahiye", "changes needed"], ["vendor ka email daalo aur bhejo", "add the vendor's email and send it"],
  ["vendor ko mail chala gaya", "mailed to the vendor"], ["📦 Saara maal aa gaya — ab invoice banao", "📦 All goods received — make the invoice now"],
  ["check karke customer ko bhejo", "check it and send it to the customer"], ["📋 OBF tayyar hai — PO + cost bharke Director ko bhejo", "📋 OBF is ready — fill in PO + cost and send it to the Director"],
  ["se jawab nahi — call / WhatsApp karo", "with no reply — call / WhatsApp them"], ["abhi tak kholi nahi", "not opened yet"],
  // ---------- small UI words ----------
  ["Kisne", "Who"], ["180 din tak rakhe jaate hain", "kept for 180 days"],
  // ---------- leave / attendance (notifications + server messages) ----------
  ["✅ Leave approve ho gayi", "✅ Leave approved"], ["❌ Leave reject hui", "❌ Leave rejected"],
  ["✅ Attendance theek ho gayi", "✅ Attendance corrected"], ["❌ Attendance ticket reject", "❌ Attendance ticket rejected"],
  ["🌴 Is mahine ki casual leave mili", "🌴 This month's casual leave added"], ["🎁 Comp-off mila", "🎁 Comp-off granted"],
  ["🌴 Casual leave balance badla", "🌴 Casual leave balance changed"], ["ab balance:", "balance now:"],
  ["Sirf Admin / Director / IT Head approve kar sakte hain", "Only an Admin / Director / IT Head can approve"],
  ["Sirf Admin / Director / IT Head decide kar sakte hain", "Only an Admin / Director / IT Head can decide"],
  ["Sirf Admin / Director / IT Head de sakte hain", "Only an Admin / Director / IT Head can give this"],
  ["Sirf Admin / Director / IT Head badal sakte hain", "Only an Admin / Director / IT Head can change this"],
  ["In dates ki leave pehle se apply / approve hai", "Leave for these dates is already applied / approved"],
  ["Itni purani leave apply nahi ho sakti (30 din tak)", "Leave can't be applied that far back (30 days max)"],
  ["Is din ka ticket pehle se pending hai", "A ticket for this day is already pending"], ["Pichhle 45 din ke andar ka din chuno", "Pick a day within the last 45 days"],
  ["Is din ka comp-off pehle se diya hai", "Comp-off for this day was already given"],
  ["Itna kam nahi ho sakta — balance minus mein chala jayega", "Can't remove that much — the balance would go below zero"],
  ["Comp-off sirf diya ja sakta hai — galti se diya toh history se wapas lo", "Comp-off can only be given — if it was a mistake, take it back from the history"],
  ["Is comp-off mein se leave li ja chuki hai — wapas nahi ho sakta", "Leave was already taken from this comp-off — it can't be taken back"],
  ["Har mahine 0 se 5 din (0.5 ke step mein)", "0 to 5 days a month (in steps of 0.5)"], ["Carry rule sahi chuno", "Pick a valid carry rule"],
  ["Comp-off validity 0–730 din", "Comp-off validity: 0–730 days"], ["Din 0.5 se 30 tak (0.5 ke step mein)", "Days: 0.5 to 30 (in steps of 0.5)"],
  ["Kaam wala din pichhle 1 saal ke andar ka chuno", "Pick a worked day within the last year"], ["Ye user active nahi hai", "This user isn't active"],
  ["⏰ Late ka rule — din kata", "⏰ Late rule — a day deducted"], ["⏰ Aaj late aaye", "⏰ Late today"], ["Is mahine late:", "Late this month:"], ["agla late =", "next late ="],
  ["⏰ Aaj CRM abhi tak nahi khola", "⏰ You haven't opened the CRM yet today"], ["🕙 Abhi tak nahi aaye", "🕙 Not in yet"],
  ["Office aa gaye ho toh CRM khol lo — attendance ussi se lagti hai. Chhutti pe ho toh leave apply karo.", "If you're at the office, open the CRM — that's what marks your attendance. On leave? Apply for it."],
  ["Sirf Admin / Director / IT Head", "Only an Admin / Director / IT Head"],
  // ---------- server messages saved in Hinglish (lead history, notifications, chat, errors) — v188 ----------
  // server errors without an English line (found by the v194 audit of every `raise exception`)
  ["Proforma nahi mila", "Proforma not found"], ["Ye proforma cancel ho chuka hai", "This proforma is already cancelled"], ["Ye proforma aapka nahi hai", "This proforma isn't yours"],
  ["Kuch locks aapki team ke nahi", "Some of these locks aren't your team's"], ["Sirf apni team ke andar handover", "Handover only inside your own team"],
  ["Sirf apni team ke logon ko assign kar sakte ho", "You can assign only to people in your own team"], ["Sirf apni team", "Only your own team"],
  ["Sirf Admin / Director / IT Head / HR decide kar sakte hain", "Only an Admin / Director / IT Head / HR can decide"],
  ["Sirf Admin / Director / IT Head / HR approve kar sakte hain", "Only an Admin / Director / IT Head / HR can approve"],
  ["Sirf Admin / Director / IT Head / HR de sakte hain", "Only an Admin / Director / IT Head / HR can give this"],
  ["Punch out ke baad aaj wapas punch in nahi hota", "After punching out you can't punch in again today"], ["Aaj ka punch in nahi mila", "No punch-in found for today"],
  ["Aaj ka punch out ho chuka hai", "You've already punched out today"], ["Ye mail aapki nahi hai", "This mail isn't yours"],
  ["sirf admin ye import chala sakta hai", "only an admin can run this import"], ["ek baar mein 500 tak quotations bhejo", "send at most 500 quotations at a time"],
  ["ek baar mein 2000 tak products bhejo", "send at most 2000 products at a time"],
  ["AMC period 1 se 60 mahine tak hi ho sakta hai", "The AMC period can be 1 to 60 months"],
  ["Proforma ki date aaj se 90 din pehle se 30 din aage tak hi ho sakti hai", "The proforma date can be at most 90 days back or 30 days ahead"],
  ["Amount total (GST ke saath) se zyada ya 0 nahi ho sakta", "The amount can't be 0 or more than the total (incl. GST)"],
  ["Sirf apni quotation revise kar sakte ho", "You can revise only your own quotation"], ["Ye push address sahi nahi hai", "This push address isn't valid"],
  ["Director ko bheja hua OBF badla nahi ja sakta", "An OBF sent to the Director can't be changed"],
  ["Tally ke hisaab se paid (auto)", "Paid as per Tally (auto)"], ["Tally se aaya", "Came from Tally"],
  ["Tally ne koi pending bill nahi bheja — bill-wise details band ho sakte hain, isliye payments nahi chhede", "Tally sent no pending bills — bill-wise details may be off, so payments were left as they are"],
  ["customer ko yaad dilao — call / WhatsApp / mail", "remind the customer — call / WhatsApp / mail"],
  // late attendance ticket requests (migration 146)
  ["Is din ka ticket abhi seedha raise ho sakta hai", "This day's ticket can still be raised directly"],
  ["Request mein thoda detail likho (kam se kam 20 akshar)", "Write a bit more in the request (at least 20 characters)"],
  ["Is din ki request pehle se hai", "There's already a request for this day"], ["Request nahi mili", "Request not found"],
  ["Ye request aapke decide karne ki nahi", "This request isn't yours to decide"], ["Apni request khud approve nahi kar sakte", "You can't approve your own request"],
  ["Is request pe faisla ho chuka hai", "This request is already decided"], ["Sirf apni pending request hata sakte ho", "You can withdraw only your own pending request"],
  // outlook-sync edge function errors (shown in Inbox / Company → Outlook)
  ["Client ID / Tenant ID galat hai", "Client ID / Tenant ID is wrong"], ["Client ID nahi hai — Company settings → Outlook mein daalo", "No Client ID — add it in Company settings → Outlook"],
  ["Client secret galat hai ya expire ho gaya — naya secret banao aur daalo", "The client secret is wrong or expired — make a new secret and add it"],
  ["Client secret nahi hai — Company settings → Outlook mein daalo", "No client secret — add it in Company settings → Outlook"],
  ["Is email ka Microsoft 365 mailbox nahi mila (CRM profile ka email Outlook wala hi hona chahiye)", "No Microsoft 365 mailbox for this email (the CRM profile email must be the Outlook one)"],
  ["Outlook connect nahi hai", "Outlook isn't connected"],
  ["Permission nahi — Entra app mein Application permission Mail.Read + Grant admin consent karo", "No permission — in the Entra app add Application permission Mail.Read and press Grant admin consent"],
  ["Tenant ID nahi hai — Company settings → Outlook mein daalo (server sync ko tenant ID chahiye)", "No Tenant ID — add it in Company settings → Outlook (server sync needs the tenant ID)"],
  ["Ye Gmail / free email hai, Outlook (Microsoft 365) mailbox nahi — profile mein mail app Gmail rakho, ya CRM email office wala karo", "This is a Gmail / free email, not an Outlook (Microsoft 365) mailbox — set the mail app to Gmail in the profile, or use the office email in the CRM"],
  // Team Chat
  ["ne group banaya", "created the group"], ["chat mein aaye", "joined the chat"], ["ne ek message pin kiya", "pinned a message"],
  ["ne pin hataya", "removed the pin"], ["chat se gaye", "left the chat"], ["ne task diya", "gave you a task"],
  ["ne naam rakha:", "renamed the chat:"], ["Sirf Admin kisi ko group se nikal sakta hai", "Only an Admin can remove someone from a group"], ["Sirf group se nikal sakte hain", "People can only be removed from a group"], ["Khud ke liye Chat chhodo dabao", "To leave yourself, press Leave chat"], ["Ye group mein nahi hai", "This person isn't in the group"], ["ne jode:", "added:"],
  ["Kisi ko chuno", "Pick someone"], ["Zyada log — group banao (60 tak)", "Too many people — make a group (up to 60)"],
  ["Naam 80 akshar tak", "Name: up to 80 characters"], ["Naam 1–80 akshar", "Name: 1–80 characters"],
  ["Ye record aapko nahi dikhta", "You can't see this record"], ["Aap is chat mein nahi ho", "You're not in this chat"],
  ["Sirf group banane wala ya Admin group delete kar sakta hai", "Only the person who made the group, or an Admin, can delete it"], ["Sirf group delete hota hai", "Only a group can be deleted"], ["Ye chat delete nahi hota — group ho to chhodo", "This chat can't be deleted — leave it if it is a group"],
  ["Announcements mein sirf Admin likh sakte hain", "Only Admins can write in Announcements"],
  ["Message 4000 akshar tak", "Message: up to 4000 characters"], ["Ek baar mein 10 files tak", "Up to 10 files at a time"],
  ["File ka path galat hai", "Wrong file path"], ["Poll: sawaal + 2 se 6 options", "Poll: a question + 2 to 6 options"],
  ["Khali message", "Empty message"], ["Khali message — delete karo", "Empty message — delete it instead"],
  ["Baad mein: 30 din tak", "Send later: up to 30 days"], ["Sirf apna message edit kar sakte ho", "You can only edit your own messages"],
  ["Ye message edit nahi hoga", "This message can't be edited"], ["Message nahi mila", "Message not found"],
  ["Sirf apna message delete kar sakte ho", "You can only delete your own messages"], ["Undo ka time nikal gaya", "Too late to undo"],
  ["Emoji galat", "Invalid emoji"], ["Vote galat", "Invalid vote"], ["Bahut saare reactions", "Too many reactions"],
  ["Sirf Admin pin kar sakte hain", "Only Admins can pin here"],
  ["Is chat mein log nahi jod sakte — naya chat banao", "You can't add people to this chat — start a new one"],
  ["Ye chat chhod nahi sakte — mute kar lo", "You can't leave this chat — mute it instead"],
  ["Sirf group ka naam badalta hai", "Only groups can be renamed"], ["Is message ka task pehle se bana hai", "This message already has a task"],
  ["Task sirf chat ke logon ko", "Tasks can only go to people in this chat"], ["Date sahi chuno", "Pick a valid date"],
  ["Login karo", "Please log in"], ["Login chahiye", "Please log in"],
  // HR file
  ["Ye HR hi badal sakta hai", "Only HR can change this"], ["Sirf HR / Admin", "HR / Admin only"],
  ["Letter nahi mila (ya accept ho chuka hai)", "Letter not found (or already accepted)"], ["Letter nahi mila", "Letter not found"],
  ["Apna poora naam likho", "Type your full name"], ["Last day aaj ya aage ki honi chahiye", "The last day must be today or later"],
  ["Ab withdraw nahi ho sakta — HR se baat karo", "It can't be withdrawn now — talk to HR"], ["Resignation nahi mili", "Resignation not found"],
  // Office Rules
  ["Sirf Admin / HR rules badal sakte hain", "Only Admin / HR can change the rules"], ["Galat data", "Invalid data"],
  ["Har rule ka naam likho", "Give every rule a name"], ["Har rule ka heading likho", "Give every rule a heading"],
  ["type sahi chuno", "pick a type"], ["kya ginna hai chuno", "pick what to count"], ["har / zyada chuno", "pick every / over"],
  ["ginti 1–31", "count 1–31"], ["time HH:MM likho", "type the time as HH:MM"],
  ["katna 0 se 5 din (0.5 ke step mein)", "deduct 0 to 5 days (in steps of 0.5)"],
  ["Sirf Admin / Director / IT Head / HR", "Only an Admin / Director / IT Head / HR"], ["Sirf Admin / HR badal sakte hain", "Only Admin / HR can change this"],
  ["Har mahine 0 se 5 din (0.5 ke step mein)", "Per month: 0 to 5 days (in steps of 0.5)"], ["Carry rule sahi chuno", "Pick a valid carry rule"],
  ["— din kata", "— a day deducted"], ["agla late pe rule lagega", "the rule applies on the next late"],
  // quotations, proformas, OBF, vendor POs, renewals, payments
  ["Customer ne quotation online dekhi", "The customer viewed the quotation online"],
  ["Customer ne quotation online accept ki", "The customer accepted the quotation online"],
  ["Renewal apne aap set:", "Renewal set automatically:"], ["Optional jode:", "Optional items added:"], ["➕ Jode:", "➕ Added:"], ["➖ Hataye:", "➖ Removed:"],
  ["Naya total", "New total"], ["customer ke mail se", "from the customer's mail"], ["follow-ups baaki", "follow-ups pending"],
  ["customer ne link abhi tak nahi khola — follow-up karo", "the customer hasn't opened the link yet — follow up"],
  ["aaj call karo", "call them today"], ["call / WhatsApp karo", "call / WhatsApp them"],
  ["aapka Gmail connect nahi", "your Gmail isn't connected"], ["aapka Gmail not connected", "your Gmail isn't connected"], ["PDF bhejo", "send the PDF yourself"],
  ["customer ka email missing hai", "the customer's email is missing"], ["customer ka email nahi hai", "the customer's email is missing"],
  ["📦 Maal nahi aaya:", "📦 Goods not received:"], ["Maal nahi aaya:", "Goods not received:"],
  ["vendor ko call karo, aa gaya ho toh \"Maal aa gaya\" dabao", "call the vendor; if it has arrived, press \"Received\""],
  ["check karke vendor ko bhejo", "check it and send it to the vendor"], ["check karke customer ko bhejo", "check it and send it to the customer"],
  ["customer ko mail chala gaya ✔", "mail sent to the customer ✔"], ["customer ko reminder mail chala gaya ✔", "reminder mail sent to the customer ✔"],
  ["rate daalo aur customer ko bhejo", "fill in the rate and send it to the customer"],
  ["Bheja hua PO badla nahi ja sakta", "A sent PO can't be changed"],
  ["Ye OBF pehle hi Director ko bheja ja chuka hai", "This OBF has already gone to the Director"], ["OBF mein koi item nahi hai", "The OBF has no items"],
  ["Sirf Director / Admin OBF approve kar sakte hain", "Only the Director / an Admin can approve OBFs"], ["OBF nahi mila", "OBF not found"],
  ["PO date pichhli tareekh ki nahi ho sakti — aaj ya aage ki date daalo", "The PO date can't be in the past — pick today or a later date"],
  ["OBF ka data galat hai", "The OBF data is not valid"], ["Customer ka naam likho", "Write the customer's name"], ["Director ko bheja hua OBF badla nahi ja sakta", "An OBF sent to the Director can't be changed"],
  ["PO ka data galat hai", "The PO data is not valid"], ["Vendor ka naam likho", "Write the vendor's name"], ["PO mein koi item nahi hai", "The PO has no items"],
  ["OBF date pichhli tareekh ki nahi ho sakti — aaj ya aage ki date daalo", "The OBF date can't be in the past — pick today or a later date"],
  ["Ye OBF approval ke liye pending nahi hai", "This OBF isn't waiting for approval"], ["Wapas bhejne ki wajah likho", "Write why you're sending it back"],
  ["Quotation nahi mili", "Quotation not found"], ["Ye quotation aapki nahi hai", "This quotation isn't yours"], ["Koi item nahi chuna", "No items picked"],
  ["In mein se kuch leads aapki team ke nahi hain", "Some of these leads aren't in your team"],
  // Tally, imports, settings
  ["Tally connector key galat hai", "Wrong Tally connector key"], ["Tally ka jawab bahut bada hai", "Tally's reply is too big"],
  ["XML padh nahi paye:", "Couldn't read the XML:"], ["pehle se CRM mein", "already in the CRM"], ["Kind sahi chuno", "Pick a valid kind"],
  ["Dates sahi chuno", "Pick valid dates"], ["Sirf Admin key daal sakta hai", "Only an Admin can set the key"], ["Ye key sahi nahi lagti", "This key doesn't look right"], ["Ye client secret nahi hai (Value lagbhag 40 characters ki hoti hai), purana secret waise hi rakha hai", "This is not a client secret (the Value is about 40 characters); the saved secret is unchanged"],
  ["Sirf Admin dusre ka Outlook band kar sakta hai", "Only an Admin can turn off someone else's Outlook"],
  ["Outlook sirf woh banda khud login karke on kar sakta hai", "Only that person can turn on Outlook, by signing in themselves"],
  ["Animated photo ki permission sirf Admin de sakta hai", "Only an Admin can allow animated photos"],
  ["Animated (GIF) photo sirf IT Head, Director aur allowed Admins ke liye hai", "Animated (GIF) photos are only for the IT Head, the Director and allowed Admins"],
  ["Khud ko khud report nahi kar sakte", "You can't report to yourself"],
  ["⚠️ PC backup 2 din se nahi chala", "⚠️ The PC backup hasn't run for 2 days"],
];
// patterns with a changing part: [regex, replacement]
const RX = [
  [/Aakhri PC backup: (.+?)\. Backup wala PC on karo — Company → Backup mein status dekho\./gu, (m, t) => `Last PC backup: ${t.replace("kabhi nahi", "never")}. Turn on the backup PC — see the status in Company → Backup.`],
  // server messages with numbers / codes inside (v188) — these run before the plain "N din" rule
  [/ ne (.+?) ko group se nikala/gu, " removed $1 from the group"],
  [/(\d{1,2} [A-Z][a-z]{2}) ka ticket raise karne ki permission — /gu, "Permission to raise the ticket for $1 — "],
  [/Late ticket request approve — (\d{1,2} [A-Z][a-z]{2}) ka ticket ab raise karo/gu, "Late ticket request approved — raise the ticket for $1 now"],
  [/Late ticket request reject — /gu, "Late ticket request rejected — "],
  [/Balance kam hai — (.+?): ([\d.]+) din bacha \(pending mila ke\)/gu, "Not enough balance — $1: $2 day(s) left (counting pending)"],
  [/Is quotation ka OBF (\S*) ?approve ho chuka hai — sirf Admin ise delete kar sakta hai/gu, "This quotation's OBF $1 is already approved — only an Admin can delete it"],
  [/Is quotation ka OBF (\S*) ?Director ke paas hai — sirf Admin ise delete kar sakta hai/gu, "This quotation's OBF $1 is with the Director — only an Admin can delete it"],
  [/Mail mein ([a-z /]+?) (?:nahi mila — call karke pooch lo|not in the mail — ask on the call)/gu, "The mail has no $1 — ask on the call"],
  [/Proforma (\S+ )?banaya — (quotation )?(\S+) ke item ([\d, ]+?)(?= \(|$)/gu,
    (m, pi, q, no, it) => `Proforma ${pi || ""}made — ${q ? "quotation " : ""}${no}, item${it.includes(",") ? "s" : ""} ${it}`],
  [/WON — customer ne item ([\d, ]+?) approve kiye, proforma bheja/gu, (m, it) => `WON — the customer approved item${it.includes(",") ? "s" : ""} ${it}, proforma sent`],
  [/(₹[\d,.]+) GST ke saath/gu, "$1 incl. GST"], [/\(GST ke saath\)/gu, "(incl. GST)"],
  [/Customer ne quotation (\S+) online (dekhi|accept ki)/gu, (m, q, v) => `The customer ${v === "dekhi" ? "viewed" : "accepted"} quotation ${q} online`],
  [/📥 (.+?) ne rate bheje/gu, (m, v) => `📥 ${v} sent rates`],
  [/(\d+) din mein due:/gu, (m, n) => `due in ${n} ${n === "1" ? "day" : "days"}:`],
  [/(₹[\d,.]+) baaki(?= —)/gu, "$1 due"],
  [/Customer ko follow-up mail chala gaya \((\d+) din baad\)/gu, (m, n) => `Follow-up mail sent to the customer (after ${n} ${n === "1" ? "day" : "days"})`],
  [/(\d+) din se jawab nahi/gu, (m, n) => `No reply for ${n} ${n === "1" ? "day" : "days"}`],
  [/Is quotation ka OBF (\S*) ?(approve ho chuka hai|Director ke paas hai) — sirf Admin ise delete kar sakta hai/gu,
    (m, o, s) => `This quotation's OBF ${o} ${s.startsWith("approve") ? "is approved" : "is with the Director"} — only an Admin can delete it`],
  [/\((\d+) tak maaf\)/gu, "($1 forgiven)"],
  [/(\d{1,2}:\d{2} [AP]M) ke baad aaye/gu, "Came in after $1"],
  [/Balance kam hai — (Casual leave|Comp-off): ([\d.]+) din bacha \(pending mila ke\)/gu, (m, k, n) => `Not enough balance — ${k}: ${n} ${n === "1" ? "day" : "days"} left (counting pending ones)`],
  [/valid (\d{1,2} \p{L}{3}) tak/gu, "valid till $1"],
  // notifications (numbers / names inside)
  [/OBF (\S+) approve karo:/gu, "Approve OBF $1:"], [/OBF (\S+) APPROVE ho gaya/gu, "OBF $1 APPROVED"], [/OBF (\S+) wapas aaya/gu, "OBF $1 sent back"],
  [/Vendor PO (\S+) bana:/gu, "Vendor PO $1 created:"], [/Order (\S+) bana(?=$|[^\p{L}])/gu, "Order $1 created"], [/(\d+) vendor PO bane/gu, (m, n) => n + (n === "1" ? " vendor PO" : " vendor POs") + " created"],
  [/Renewal quotation (\S+) bani:/gu, "Renewal quotation $1 created:"], [/(\d{1,2} \p{L}{3}) ko khatam/gu, "ends $1"],
  [/Renewal (\d+) days:/gu, (m, n) => "Renewal in " + n + (n === "1" ? " day:" : " days:")], [/Aaj ka hisaab: baaki/gu, "Today: due"], [/(^|[^\p{L}])baaki ₹/gu, "$1due ₹"],
  [/(^|[^\p{L}])Adhura:(?=\s)/gu, "$1Incomplete:"], [/(^|[^\p{L}])(email|phone|website|address|pincode)(, (?:email|phone|website|address|pincode))* nahi(?=$|[^\p{L}])/gu, (m) => m.replace(/ nahi$/, " missing")],
  [/(\d+) din(?=$|[^\p{L}])/gu, (m, n) => n + (n === "1" ? " day" : " days")], [/(\d+) ghante(?=$|[^\p{L}])/gu, (m, n) => n + (n === "1" ? " hour" : " hours")],
  [/(\d+) lead(?= taken back)/gu, (m, n) => n + (n === "1" ? " lead" : " leads")],
];

// the notification list shows the leading emoji separately → also match the text without it
const EMO = /^[^\p{L}\p{N}"'(\[]+\s+/u;
for (const [a, b] of D.slice()) if (EMO.test(a) && EMO.test(b)) D.push([a.replace(EMO, ""), b.replace(EMO, "")]);
const EXACT = new Map(D.map(([a, b]) => [a.replace(/\s+/g, " ").trim(), b]));
// fragments used inside longer sentences: only multi-word, longest first
const FRAG = D.filter(([a]) => /\s/.test(a.trim()) && a.trim().length >= 6)
  .sort((x, y) => y[0].length - x[0].length)
  .map(([a, b]) => [new RegExp("(^|[^\\p{L}])" + a.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|[^\\p{L}])", "gu"), b]);

/** translate one piece of UI text (no-op in Hinglish mode) */
// the same UI strings repeat on every render → remember each answer (the regex pass is the slow part)
const MEMO = new Map(), RAW = new Map();     // RAW: the exact text as it came → its answer (skips the trim / regex work)
export function tr(text) {
  if (LANG !== "en" || !text) return text;
  const hit = RAW.get(text); if (hit !== undefined) return hit;
  const res = tr0(text);
  if (RAW.size > 30000) RAW.clear();
  RAW.set(text, res);
  return res;
}
function tr0(text) {
  if (!/[a-z]/i.test(text)) return text;
  const lead = text.match(/^\s*/)[0], tail = text.match(/\s*$/)[0], core = text.trim().replace(/\s+/g, " ");
  let out = MEMO.get(core);
  if (out === undefined) {
    out = EXACT.get(core);
    if (out === undefined) {
      out = core;
      // fragments are multi-word → a single word can only be changed by RX
      if (core.includes(" ")) for (const [re, en] of FRAG) if (re.test(out)) { re.lastIndex = 0; out = out.replace(re, (_, pre) => pre + en); }
      for (const [re, en] of RX) { re.lastIndex = 0; out = out.replace(re, en); }
    }
    if (MEMO.size > 20000) MEMO.clear();
    MEMO.set(core, out);
  }
  return out === core ? text : lead + out + tail;
}

// ---------- DOM translator ----------
const SKIP = "script,style,textarea,pre,code,[data-raw],.co,.ib-co,.ib-sub,.ib-body,.ib-snip,#cPreview,.qdoc";
// the same test as el.matches(SKIP), without the selector engine (it runs for every element on every render)
const SKIP_TAG = new Set(["SCRIPT", "STYLE", "TEXTAREA", "PRE", "CODE"]), SKIP_CLS = ["co", "ib-co", "ib-sub", "ib-body", "ib-snip", "qdoc"];
const isSkip = (e) => {
  if (SKIP_TAG.has(e.tagName) || e.id === "cPreview" || e.hasAttribute("data-raw")) return true;
  const c = e.classList; if (!c.length) return false;
  for (const k of SKIP_CLS) if (c.contains(k)) return true;
  return false;
};
const inSkip = (e) => { for (; e; e = e.parentElement) if (isSkip(e)) return true; return false; };
const ATTRS = ["placeholder", "title", "aria-label", "label"];
function translateNode(n) {
  if (n.nodeType === 3) {
    const p = n.parentElement;
    if (!p || inSkip(p)) return;
    const t = tr(n.nodeValue);
    if (t !== n.nodeValue) n.nodeValue = t;
    return;
  }
  if (n.nodeType !== 1) return;
  // a text box's typed value is never touched, but its placeholder / tooltip is UI text
  const attrs = (e) => { for (const a of ATTRS) if (e.hasAttribute(a)) { const v = e.getAttribute(a), t = tr(v); if (t !== v) e.setAttribute(a, t); } };
  if (isSkip(n)) { if (n.matches("textarea, input, select") && !n.closest("[data-raw]")) attrs(n); n.querySelectorAll?.("textarea").forEach((x) => !x.closest("[data-raw]") && attrs(x)); return; }
  attrs(n);
  const w = document.createTreeWalker(n, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (x) => (x.nodeType === 1 && isSkip(x) ? (x.tagName === "TEXTAREA" && !x.closest("[data-raw]") && attrs(x), NodeFilter.FILTER_REJECT) : NodeFilter.FILTER_ACCEPT),
  });
  let x;
  while ((x = w.nextNode())) {
    if (x.nodeType === 3) { const t = tr(x.nodeValue); if (t !== x.nodeValue) x.nodeValue = t; }
    else if (x.hasAttributes()) for (const a of ATTRS) { const v = x.getAttribute(a); if (v) { const t = tr(v); if (t !== v) x.setAttribute(a, t); } }
  }
}
let obs = null;
function startObserver() {
  if (obs || !document.body) return;
  obs = new MutationObserver((list) => {
    if (LANG !== "en") return;
    for (const m of list) {
      if (m.type === "characterData") translateNode(m.target);
      else if (m.type === "attributes") translateNode(m.target.nodeType === 1 ? m.target : m.target.parentNode);
      else m.addedNodes.forEach(translateNode);
    }
  });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
export function applyLangToDom() {
  document.documentElement.lang = LANG === "en" ? "en" : "hi-Latn";
  if (LANG === "en" && document.body) translateNode(document.body);
}
export function setLang(l) {
  LANG = l === "en" ? "en" : "hinglish";
  try { localStorage.setItem("crm_lang", LANG); } catch { /* ignore */ }
  applyLangToDom();
}
// native dialogs
const _prompt = window.prompt.bind(window), _confirm = window.confirm.bind(window);
window.prompt = (m, d) => _prompt(tr(m), d);
window.confirm = (m) => _confirm(tr(m));

if (document.body) { startObserver(); applyLangToDom(); }
else document.addEventListener("DOMContentLoaded", () => { startObserver(); applyLangToDom(); });
