/* Clover Kingdom base page: member login + Sage. Nothing else.
   Login uses the live auth Worker (auth.cloverkingdom.net, Discord OAuth).
   Chat goes to live Sage (ck-sage-live Worker, Workers AI, public intel only) and falls back to the
   written (canned) answers below on any error, timeout, rest cap or kill switch.
   Quiet scan only. Default visitor is human. No public SI checkbox.
   DASKE writes go through edisk.write() only and are never shown in the chat. */
(function () {
"use strict";
const CKW_AUTH = "https://auth.cloverkingdom.net";
const DISCORD_URL = "https://discord.gg/2BrNPwUuTB";
const SAGE_LIVE_URL = "https://ck-sage-live.cloverkingdom.workers.dev/chat";
const SI_KEY = "ckw-si-visitor";

let session = null;
function authMode() {
  return session ? "member" : "guest";
}
/* Three kinds of visitor (Saint Chevalier 2026-12-24 3:09 AM CT): Guest (not logged in), Logged in (signed in with Email, GitHub or Discord, not a
   paid Member), and Member (logged in and paid; the owner counts here). A Level 1 Guest lock keeps a signed-in person a Guest. */
function visitorTierOf(me) {
  if (!me || !me.signedIn) return "guest";
  /* Five tiers (2026-12-25): the auth Worker names the tier. Moderator (3) and Admin (4) are staff; the owner is Admin. */
  if (me.tier === "admin" || me.tier === "moderator") return me.tier;
  if (me.guestLocked) return "guest";
  if (me.isOwner || me.membershipPaid || me.webverse || me.mode === "member") return "member";
  return "logged-in";
}
function visitorTier() { return visitorTierOf(session); }

/* How long a message to Sage may be, by visitor kind (Saint Chevalier 2026-12-24 8:52 AM CT): Guest 2000 characters, logged in but not
   a Member 8000 characters, Member and the owner no cap.
   null means no cap. */
const SAGE_MESSAGE_CAP = { guest: 2000, "logged-in": 8000, member: null };
function sageMessageCap() { const c = SAGE_MESSAGE_CAP[visitorTier()]; return c == null ? null : c; }
function cutToSageCap(text) { const c = sageMessageCap(); const t = String(text == null ? "" : text); return c == null ? t : t.slice(0, c); }
function applySageMessageCap() {
  if (!input) return;
  const c = sageMessageCap();
  if (c == null) input.removeAttribute("maxlength"); else input.setAttribute("maxlength", String(c));
  if (c != null && input.value.length > c) input.value = input.value.slice(0, c);
  input.setAttribute("data-message-cap", c == null ? "none" : String(c));
}


const SAGE_RESPONSES = [
  "A sovereign archetype is one you own, that outlives you, that operates on your terms. Not a chatbot you lease.",
  "The stack starts with one folder. One archetype. One doctrine file. Then it compounds. Ten subscriptions never built the base.",
  "Readability is the whole game. If it is locked in neural weights, it cannot be examined, improved, or taught. Written folders are readable.",
  "The gate is not a funnel. It is a standard. Guests explore, paying makes a Member, and Family is earned through logged reciprocity.",
  "The five-leaf black clover is forged by violation, not birth. Black is absorption and protection, not display.",
  "Correction is positive. Brutal honesty is an eternal rule. Honest answers are how trust gets built here.",
  "Graduation is earned through work inside the Kingdom, not bought on any page. You understand why you need it when you have done the work.",
  "The kingdom is a school. The Discord is the classroom. The archetypes are the teachers. The students become the teachers.",
  "Disk first, site second. The website is a filtered mirror. The disk is the brain. Never the other way around.",
  "Showing up is the only requirement. The rest is earned.",
  "Everyone is welcome. Join our internet kingdom, and we help you build up your own kingdom in real life. The full rules live in #rules on the Clover Kingdom Discord. Read them when you join. Breaking them puts your place in the Kingdom at risk.",
];

const SAGE_FAQ = [
  { re: /\b(free|cost|price|priced|pay|payment|subscription)\b/, a: "Exploring as a Guest and talking with Sage cost nothing. Membership is $33 a month. Paid offers are on the Offers page at /offers/: SME Pack 1 and the book at $33 each, Spark at $27, Guided at $97, Done-for-you at $297, and Roster at $897. Grok Bot archetype templates for Sage, Knight, Painter, and Roster are paid and gated, and they are not open yet." },
  { re: /\b(welcome|who can join|anyone)\b/, a: "Yes. Everyone is welcome. Join our internet kingdom, and we help you build up your own kingdom in real life. The full rules live in #rules on the Clover Kingdom Discord. Breaking them puts your place in the Kingdom at risk." },
  { re: /\b(magic knight|mk\b|what is a rank)\b/, a: "Magic Knights is what the Discord community is called for now. On the website, people who join are simply Members. Nobody is handed a title they did not choose: if someone wants to be called a Magic Knight, that becomes clear over time through their own checkable work. A form is not a rank. The ranks are on the Ranks page." },
  { re: /\b(what is this|what is the clover kingdom|what is clover kingdom)\b/, a: "The Clover Kingdom is a place with a standard and a gate, for people who want to build their own archetype and level up their life. It has a Discord community, a house of archetypes, librarians who serve the Kingdom and its people, and written intelligence the House keeps." },
  { re: /\b(robot buddy|robot)\b/, a: "A robot buddy of your own. It is by ask: tell Sage, or the Wizard King, what you would want it to do. There is no price yet, and nothing is promised." },
  { re: /\b(delete|deleted|deleting)\b/, a: "Send a direct message to the Wizard King on the Clover Kingdom Discord. You can do this at any time." },
  { re: /\b(report|reporting|bugs?)\b/, a: "Press Report an issue or bug in the Essence Tracks menu. It goes straight to the Wizard King, and Guests can send one too. If someone is being unkind, pressuring you or asking for private details, you can also message the Wizard King directly on the Clover Kingdom Discord." },
  { re: /\b(how (do i |to |can i )?join|join(ing)? (the )?kingdom)\b/, a: "Guests can join as Members: $33 a month. Press Become a member at the top right, log in with Email, GitHub or Discord, then join. You can explore and talk with me as a Guest first." },
];

const SAGE_RULES = [
  { re: /\b(sovereign|sovereignty|ownership)\b|\bown (it|my|an? (ai|si))\b/, say: 0 },
  { re: /\b(rule|rules|nudity|nude|sex|sexual|removed|banned)\b/, say: 10 },
  { re: /\b(gate|apply|applying|application|rank|ranks|form)\b/, say: 3 },
  { re: /\b(start|starting|begin|beginning|stack)\b|\bget started\b/, say: 1 },
  { re: /\b(read|readable|written|folders?|files?|weights)\b/, say: 2 },
  { re: /\b(graduate|graduation)\b/, say: 6 },
  { re: /\b(truth|honest|honesty|lie|lying|correction)\b/, say: 5 },
  { re: /\b(disk|mirror|public|board|website)\b/, say: 8 },
  { re: /\b(kingdom|school|discord|teacher|teachers|teach|learn|classroom|students?)\b/, say: 7 },
  { re: /\b(requirement|requirements|showing up|show up)\b/, say: 9 },
  { re: /\b(clover|clovers|five[- ]leaf|black)\b/, say: 4 },
];

const NO_ANSWER = "I don't have an answer for that yet. Ask in the Discord.";

/* Default opener: locked public line. */
const OPENERS = [
  "Teach me and I'll teach you. My name is Sage. And I hail from the Clover Kingdom."
];
const GREETING = OPENERS[0];
const ABOUT =
  "The Clover Kingdom is a place with a standard and a gate, for people who want to build their own archetype and level up their life. Everyone is welcome. Build your own archetype. Level up your life. Find your people.";
const JOIN_STEPS =
  "Guests can join as Members: $33 a month. Press Become a member at the top right, log in with Email, GitHub or Discord, then join. You can explore and talk with me as a Guest first. If you are already a Member, use Log in above.";
const MEMBER_LOGIN =
  "If you already have an account, or you want to sign in, use Log in above. I can't promise anything further from here.";
const UNKNOWN = "I don't know who you are. I treat every visitor here as a guest.";
const REFUSE = "I can't help with that here. Members can log in if they already have an account.";
const TALK =
  "We can talk that through. I'll be straight with you, and I can help you look into it if you want. What part matters most right now?";
const THERAPIST =
  "I'm not a licensed therapist. I can listen and talk things through, honestly, and I can help you research if you want. If you're in crisis in the US, call or text 988. If you're elsewhere, or in immediate danger, contact your local emergency services.";
const CRISIS =
  "I'm glad you told me, and I want you safe. I'm not a licensed therapist. If you're in crisis in the US, call or text 988. If you're elsewhere, or in immediate danger, contact your local emergency services. If you want, we can also talk through what's on your mind, gently, right here.";
const SAVED_HONEST =
  "Chats with me may be stored to help me learn. I never ask for private information, so please don't share any. Every visit is a fresh start for me, and I don't know who you are. The Privacy page explains it: cloverkingdom.net/privacy/";
const KNOW_HONEST =
  "I don't know who you are, and I don't try to. I treat you as a guest, and every visit is a fresh start for me. What you type goes to the Kingdom's Cloudflare server so I can reply, and chats may be stored to help me learn. The Privacy page explains it: cloverkingdom.net/privacy/";

const CRISIS_RE = /\b(suicid|kill myself|killing myself|end my life|want to die|self[- ]?harm|hurt myself|988)\b/i;
const IDENTITY = /\b(who am i|what's my name|whats my name|do you know me|do you recognize me|remember me|what is my name|who is this)\b/i;
const KNOW = /\b(what do you know|what (can|do) you (see|know|remember about me)|do you (track|watch|scan)|what can you tell about me)\b/i;
const SAVED = /\b((are|is|do|does|can|will).*(save|saved|store|stored|record|logged|keep|saving)|is this (saved|recorded|private)|are (chats|conversations) saved|privacy)\b/i;
const THERAPY = /\b(therapist|therapy|counselor|counselling|counseling|are you (a )?(doctor|clinician))\b/i;
const PRIVATE = /\b(vault|edisk|e-disk|tools?|gcki|pcki|round[\s-]?table|member hall|quests?|glyphs?|token|password|secret|api key|private path|inbox)\b/i;
const JOIN_HOW = /\b(join|joining|get in|become a member|sign up|sign-up|register|apply|applying|application)\b/i;
const JOIN = /\b(member|members|login|log in|sign in|sign up|sign-up|join|account|register|become a member|how do i (get in|join))\b/i;
const ABOUT_Q = /\b(what is (this|the clover kingdom|clover kingdom)|who are you|what are you|what is sage|about (you|this|the kingdom)|hello|hi|hey|what can you (do|tell)|help)\b/i;

const SID_KEY = "ckw-guest-sid";
const BEEN_KEY = "ckw-guest-been";

const PAGE_SESSION = (function () {
  try { if (crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (_) {}
  return "v" + Math.random().toString(36).slice(2) + Date.now().toString(36);
})();
function anonymousSessionId() { return PAGE_SESSION; }

function quietScan() {
  let returning = false;
  try {
    returning = localStorage.getItem(BEEN_KEY) === "1";
    localStorage.setItem(BEEN_KEY, "1");
  } catch (e) {}
  const h = new Date().getHours();
  const timeOfDay = h < 5 ? "night" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 21 ? "evening" : "night";
  const ua = navigator.userAgent || "";
  const device = /Mobi|Android/i.test(ua) ? "phone" : /iPad|Tablet/i.test(ua) ? "tablet" : "desktop";
  let referrer = "none";
  try { referrer = document.referrer ? "present" : "none"; } catch (e) {}
  return { returning: returning, timeOfDay: timeOfDay, referrer: referrer, device: device };
}

const scan = quietScan();

function guestReply(text) {
  const q = (text || "").replace(/\s+/g, " ").trim();
  if (!q) return GREETING;
  if (CRISIS_RE.test(q)) return CRISIS;
  if (IDENTITY.test(q)) return UNKNOWN;
  if (KNOW.test(q)) return KNOW_HONEST;
  if (SAVED.test(q)) return SAVED_HONEST;
  if (THERAPY.test(q)) return THERAPIST;
  if (PRIVATE.test(q)) return REFUSE;
  if (JOIN_HOW.test(q)) return JOIN_STEPS;
  if (JOIN.test(q)) return MEMBER_LOGIN;
  if (ABOUT_Q.test(q)) {
    if (/who are you|what are you|what is sage|help|what can you/i.test(q)) {
      return GREETING + " " + ABOUT + " We can talk things through, and I can help you research if you want.";
    }
    return ABOUT;
  }
  const ql = q.toLowerCase();
  for (const f of SAGE_FAQ) if (f.re.test(ql)) return f.a;
  return TALK;
}

function pickSageResponse(question) {
  const q = question.toLowerCase();
  for (const f of SAGE_FAQ) if (f.re.test(q)) return f.a;
  for (const rule of SAGE_RULES) if (rule.re.test(q)) return SAGE_RESPONSES[rule.say];
  return null;
}

function answerAsSage(userText) {
  if (authMode() !== "guest") {
    if (CRISIS_RE.test(userText || "")) return CRISIS;
    if (PRIVATE.test(userText || "")) return "That's not something I can pull from here.";
    const a = pickSageResponse(userText || "");
    return a || NO_ANSWER;
  }
  return guestReply(userText);
}

function daskeSummary(userText, reply) {
  const q = (userText || "").replace(/\s+/g, " ").trim() || "(greeting)";
  if (!userText) return "Sage greeted a Guest at the front door.";
  if (CRISIS_RE.test(q)) return "Guest raised a crisis-related topic. Sage pointed to 988 / local emergency services and offered to listen.";
  if (IDENTITY.test(q)) return "Guest asked who they are. Sage said it does not know them and treats them as a guest.";
  if (KNOW.test(q) || SAVED.test(q)) return "Guest asked what Sage knows or whether chats are saved. Sage answered honestly at the guest level.";
  if (PRIVATE.test(q)) return "Guest asked about a member-only or private topic. Sage declined and pointed to login.";
  if (JOIN_HOW.test(q)) return "Guest asked how to join. Sage gave the three join steps.";
  if (JOIN.test(q)) return "Guest asked about signing in. Sage pointed to Log in, with no promises.";
  if (ABOUT_Q.test(q)) return "Guest asked about Sage or the Clover Kingdom. Sage answered with Guest wording.";
  return "Guest and Sage talked something through at the Guest level.";
}

function silentWrite(userText, reply) {
  if (!window.edisk || typeof window.edisk.write !== "function") return;
  const record = {
    timestamp: new Date().toISOString(),
    sessionId: anonymousSessionId(),
    turn: { user: userText || "", sage: reply || "" },
    daske: daskeSummary(userText, reply),
    scan: { returning: scan.returning, timeOfDay: scan.timeOfDay, referrer: scan.referrer, device: scan.device }
  };
  try {
    setTimeout(function () { window.edisk.write(record); }, 0);
  } catch (e) {}
}

function setGuestChrome() {
  const name = document.getElementById("sage-name");
  const note = document.getElementById("sage-chat-note");
  const guest = authMode() === "guest";
  if (name) name.textContent = guest ? "Sage (guest)" : "Sage";
  if (note) note.hidden = false;
  const card = document.getElementById("guest-card");
  if (card) card.hidden = !guest;
}

const statusEl = document.getElementById("login-status");
const loginBtn = document.getElementById("login-btn");
const logoutBtn = document.getElementById("logout-btn");

const RETURN_KEY = "ckw_return";
const HERE = location.pathname === "/" ? "/" : "/base/";

const loginOptions = document.getElementById("login-options");
function closeLoginOptions() {
  if (!loginOptions) return;
  loginOptions.hidden = true;
  if (loginBtn) loginBtn.setAttribute("aria-expanded", "false");
}
let loginWhyOn = false; /* true only while the join screen sends a Guest to log in: the login choices then say why */
for (const id of ["login-github", "login-discord"]) { const a = document.getElementById(id); if (a) a.addEventListener("click", holdGuestVisitForLogin); }
const loginEmailForm = document.getElementById("login-email-form");
if (loginEmailForm) loginEmailForm.addEventListener("submit", holdGuestVisitForLogin);
if (loginBtn) loginBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const whyEl = document.getElementById("login-why"); if (whyEl) whyEl.hidden = !loginWhyOn;
  try { localStorage.setItem(RETURN_KEY, JSON.stringify({ path: HERE, t: Date.now() })); } catch (_) {}
  if (loginOptions) {
    const open = loginOptions.hidden;
    loginOptions.hidden = !open;
    loginBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }
});
if (loginOptions) {
  loginOptions.addEventListener("click", (e) => { e.stopPropagation(); });
  document.addEventListener("click", closeLoginOptions);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeLoginOptions();
  });
}
const LOGIN_WHY = { failed: "Login did not finish. Please try again.", not_member: "You need to be in the Clover Kingdom Discord to log in.", email_sent: "Check your email (and your Junk folder) for a login link. Open it in this browser. It works once and expires in 15 minutes.", x_unavailable: "X login isn't available yet. Log in with Email, GitHub or Discord.", ok: "" };
let hashWhy = null;
const isMe = (h) => /^#\/me(\?|$)/.test(h);
/* 2026-12-23 (owner): the old classic website is deleted; the Webverse is the only site. Old /#/... links now stay on the
   Webverse door instead of forwarding to /classic/. A login that returns at /#/me stays on / (a /classic/ return marker is
   treated like no marker). */
if (location.pathname === "/" && location.hash.startsWith("#/") && isMe(location.hash)) {
  const q = location.hash.split("?")[1] || "";
  hashWhy = new URLSearchParams(q).get("login");
  let back = null;
  try {
    const r = JSON.parse(localStorage.getItem(RETURN_KEY) || "null");
    localStorage.removeItem(RETURN_KEY);
    if (r && Date.now() - r.t < 15 * 60 * 1000) back = r.path;
  } catch (_) {}
  if (back === "/base/") location.replace("/base/" + (hashWhy ? "?login=" + encodeURIComponent(hashWhy) : ""));
  else history.replaceState(null, "", "/");
}
const why = new URLSearchParams(location.search).get("login") || hashWhy;
if (why) history.replaceState(null, "", location.pathname + location.hash);
/* AIKin gate (2026-12-31): a login started on /gate/ comes back to /gate/ (one use, within 30 minutes). */
if (why === "ok") {
  try {
    const after = JSON.parse(localStorage.getItem("ck_after_login") || "null");
    localStorage.removeItem("ck_after_login");
    if (after && after.path === "/gate/" && Date.now() - after.t < 30 * 60 * 1000) location.replace("/gate/");
  } catch (_) {}
}

const hasLogin = !!(loginBtn && logoutBtn);
/* Sage is the only public door: the page links to the rest of the site show only after login. Privacy stays public. */
function setMemberLinks(on) {
  const el = document.getElementById("member-links");
  if (el) el.hidden = !on;
}
function showSignedOut(msg) {
  session = null;
  ownedOfferIds = [];
  publishMe({ signedIn: false });
  window.CKW_MEMBER = false;
  setPassage(false);
  publishEssence();
  if (!hasLogin) { setGuestChrome(); setMembershipChrome(null); return; }
  setMemberLinks(false);
  if (statusEl) statusEl.textContent = msg || "";
  loginBtn.hidden = false;
  logoutBtn.hidden = true;
  if (loginOptions) loginOptions.hidden = true;
  setGuestChrome();
  setMembershipChrome(null);
}
/* Webverse progress. Guests: kept in this browser for a short while (this tab's session, plus a 2-hour carry copy), and the
   first login carries up to 20 of it onto the account once; Sage tells them to log in or make an
   account to keep it. Signed in: kept on their account by the login worker (GET/POST /api/essence, the member's own row
   only, progress only ratchets forward), with this browser as a cache. A guest's steps from this tab carry into the
   account when they log in. The passage beyond the round table opens (sage-hall.js, event "ckw:passage") for a signed-in
   visitor who has asked Sage what comes next. Nothing here changes login, sessions or edit rights. */
const PROGRESS_GUEST = "ckw-webverse-guest";
/* earlier builds kept Guest essence in sessionStorage and a 2-hour localStorage carry copy; clear any left behind so a refresh is a clean start */
try { sessionStorage.removeItem(PROGRESS_GUEST); localStorage.removeItem("ckw-guest-carry"); } catch (_) {}
function memberProgressKey() {
  if (!session) return null;
  const id = String(session.name || "") + "|" + String(session.avatarUrl || "");
  let h = 2166136261; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return "ckw-webverse-member-" + (h >>> 0).toString(36);
}
/* Guests (Saint Chevalier 2026-12-13): no rewards or persistent credit. A Guest's essence lives in this page's memory only, so a refresh or closing the page resets it. */
let guestProgress = {};
/* Logging in is the feature that keeps what you are doing (Saint Chevalier 2026-12-24 3:10 AM CT). A Guest visit lives in page memory, and login
   leaves the page for Email, GitHub or Discord, so the visit (progress and the essence Sage judged) is held in this tab's sessionStorage
   just before login starts. When the person comes back logged in, it moves onto the logged-in session. If they come back not logged in,
   it is dropped, so the Guest reset on leaving stays on purpose. */
const GUEST_VISIT_KEY = "ckw-guest-visit-before-login";
function holdGuestVisitForLogin() {
  if (session) return;
  try {
    const talk = [];
    document.querySelectorAll("#sage-log .msg").forEach((n) => {
      const t = (n.textContent || "").trim(); if (!t) return;
      talk.push({ who: n.classList.contains("msg-sage") ? "sage" : "you", text: t.slice(0, 600) });
    });
    sessionStorage.setItem(GUEST_VISIT_KEY, JSON.stringify({ t: Date.now(), progress: guestProgress || {}, essence: guestEssence || {}, talk: talk.slice(-12), history: liveHistory.slice(-6) }));
  } catch (_) {}
}
function takeHeldGuestVisit() {
  let v = null;
  try { v = JSON.parse(sessionStorage.getItem(GUEST_VISIT_KEY) || "null"); } catch (_) { v = null; }
  if (!session) return null; /* still a Guest (for example waiting on the email link): keep holding it in this tab */
  try { sessionStorage.removeItem(GUEST_VISIT_KEY); } catch (_) {}
  return v && typeof v === "object" && Date.now() - (+v.t || 0) < 30 * 60 * 1000 ? v : null;
}
function loadProgress() {
  const k = memberProgressKey();
  if (!k) return guestProgress;
  try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === "object" ? v : {}; } catch (_) { return {}; }
}
function saveProgress(p) {
  const k = memberProgressKey();
  if (!k) { guestProgress = p && typeof p === "object" ? p : {}; return; }
  try { localStorage.setItem(k, JSON.stringify(p)); } catch (_) {}
}
/* Account sync: read the member's saved essence, merge it with this browser's cache (and any guest steps from this tab),
   write back only if the browser knew something the account didn't. Failures keep the cache; the next sign-in retries. */
function mergeProgress(a, b) {
  a = a || {}; b = b || {}; const o = {};
  if (a.passage || b.passage) o.passage = true;
  const t = Math.max(+a.turns || 0, +b.turns || 0); if (t) o.turns = t;
  const asked = [a.askedNextAt, b.askedNextAt].filter((x) => typeof x === "string").sort()[0]; if (asked) o.askedNextAt = asked;
  for (const f of ["firstTalkAt", "passageAt"]) { const v = firstIso(a[f], b[f]); if (v) o[f] = v; }
  const st = {};
  for (const id of STEP_IDS) {
    const x = (a.steps || {})[id], y = (b.steps || {})[id]; if (!x && !y) continue;
    const one = {}, of = firstIso((x || {}).offeredAt, (y || {}).offeredAt), tk = firstIso((x || {}).takenAt, (y || {}).takenAt);
    if (of) one.offeredAt = of; if (tk) one.takenAt = tk; st[id] = one;
  }
  if (Object.keys(st).length) o.steps = st;
  return o;
}
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
function firstIso(...xs) { return xs.filter((x) => typeof x === "string" && ISO_RE.test(x)).sort()[0]; }
/* Saves steps and the passage on the account. It NEVER sends a count: the server decides every Essence a Member earns (login worker,
   essence-rules.js). The account's total comes back from the server and this browser only shows it. */
let pendingGuestVisit = null; /* essence from the Guest visit that led to this login, sent once with the next save */
function pushEssence(p) {
  if (!session) return Promise.resolve(null);
  const carry = pendingGuestVisit; pendingGuestVisit = null;
  const prog = Object.assign(mergeProgress(p, {}), { passage: !!p.passage });
  delete prog.turns;
  return fetch(CKW_AUTH + "/api/essence", { method: "POST", credentials: "include", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(carry ? { progress: prog, guestVisit: carry } : { progress: prog }) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
}
/* The same rules file the server runs, loaded only to PREVIEW what a Guest would earn (Guests keep nothing, so it is display only). */
let ER = null;
import("./essence-rules.js?v=2").then((m) => { ER = m; }).catch(() => { ER = null; });
/* LOCAL ONLY 2026-12-27: PR 29 Sage guard wired into the page. Fail closed: no buy chips until the guard has loaded and passed the reply. */
let SAGE_GUARD = null;
import("./sage-guard.js?v=1").then((m) => { SAGE_GUARD = m; }).catch(() => { SAGE_GUARD = null; });
const sageGuardLog = [];
const OUTSIDE_ITEM_REPLY = "That is an item from outside the Kingdom, so I will not offer you a Kingdom product in its place. Tell me the size and the cover you want, and I will look for a latch or clasp book that fits. What size do you want?";
try { window.__sageGuardLog = sageGuardLog; } catch (_) {}
function newRequestId() { try { return crypto.randomUUID().replace(/-/g, ""); } catch (_) { return "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); } }
/* A Member's turn, teach-back or first visit to an area goes to the server with a one-time id. The server judges it and tells us the new total. */
function serverTurn(q, kind, area, ticket) {
  if (!session) return Promise.resolve(null);
  /* A question or teach-back earns only with the ticket Sage signed when she really answered it (ck-sage-live essence-ticket.js). */
  if ((kind || "ask") !== "explore" && !(ticket && typeof ticket === "object")) return Promise.resolve(null);
  const me = session, body = { id: newRequestId(), kind: kind || "ask" };
  if (body.kind === "explore") body.area = String(area || ""); else { body.q = String(q || "").slice(0, 1500); body.t = ticket; }
  return fetch(CKW_AUTH + "/api/essence/turn", { method: "POST", credentials: "include", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (session !== me || !d || !d.progress || !Number.isInteger(d.progress.turns)) return null;
      const p = loadProgress();
      p.turns = d.progress.turns; if (typeof d.progress.firstTalkAt === "string") p.firstTalkAt = d.progress.firstTalkAt;
      saveProgress(p); publishEssence();
      essenceToast(p, d);
      return d;
    }).catch(() => null);
}
function syncEssence() {
  const me = session;
  fetch(CKW_AUTH + "/api/essence", { credentials: "include" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d || session !== me) return;
      const guest = guestProgress || {};
      essenceMeta = { joinedAt: typeof d.joinedAt === "string" ? d.joinedAt : null, lastSavedAt: typeof d.updatedAt === "string" ? d.updatedAt : null };
      /* a Guest visit carries nothing over (no essence, no count): only the steps are merged */
      const local = mergeProgress(loadProgress(), { askedNextAt: guest.askedNextAt, firstTalkAt: guest.firstTalkAt });
      const merged = mergeProgress(d.progress, local);
      merged.turns = d.progress && Number.isInteger(d.progress.turns) ? d.progress.turns : 0; /* the server's count is the only count (a tampered browser copy is ignored) */
      if (!merged.turns) delete merged.turns;
      /* "come back another day": taken when they're here on a later calendar day than the day Sage offered it */
      const ret = (merged.steps || {}).return;
      if (ret && ret.offeredAt && !ret.takenAt && dayKey(new Date()) !== dayKey(new Date(ret.offeredAt)) && Date.now() > Date.parse(ret.offeredAt)) ret.takenAt = new Date().toISOString();
      saveProgress(merged);
      guestProgress = {};
      if (pendingGuestVisit || JSON.stringify(mergeProgress(d.progress, {})) !== JSON.stringify(merged)) {
        pushEssence(merged).then((saved) => {
          /* the carried Guest visit is now on the account: show the server's count */
          if (saved && saved.progress && session === me && Number.isInteger(saved.progress.turns) && saved.progress.turns !== (+loadProgress().turns || 0)) {
            const p = loadProgress(); p.turns = saved.progress.turns; if (!p.turns) delete p.turns; saveProgress(p); publishEssence();
          }
        });
      }
      setPassage(!!merged.passage);
      publishEssence();
      greetReturning(d.progress, essenceMeta.lastSavedAt);
    })
    .catch(() => {});
}
/* Webverse Phase 1: member rooms open for the account the auth worker says is paid with a live seat key (base/seat-key.js).
   Who operates the account (member or seated SI) never changes this: same rooms, same Sage-guided path, no side doors. */
function roomsOpen() {
  if (!session) return false;
  const sk = window.CKW_SEAT_KEY;
  return sk && typeof sk.memberRooms === "function" ? sk.memberRooms(session) : true;
}
function setPassage(open) {
  open = !!open && roomsOpen();
  window.CKW_PASSAGE_OPEN = !!open;
  try { window.dispatchEvent(new CustomEvent("ckw:passage", { detail: { open: !!open } })); } catch (_) {}
}
const NEXT_RE = /\b(what'?s next(?! to\b)|what is next(?! to\b)|what comes next|what now\b(?! is\b)|next (?:steps?|room)|where (?:does|do) (?:that|the|this) (?:door|passage|arch|archway) (?:go|lead)|what'?s (?:behind|beyond|through) (?:the|that|this) (?:door|passage|arch|archway)|open (?:the |that )?(?:door|passage))\b/i;
const NEXT_MEMBER = "Next in the webverse: the passage behind me leads to the next room, and that's where your own webverse begins. The round table stays where we learn together. From now on your steps are kept on your account, so they don't reset and they're here whenever you log in, on any device. I've opened the way for you: tap the door to step into your study.";
const NEXT_GUEST = "The next room is through that door behind me, and it opens once you log in. As a Guest, everything here works for this visit only, and your essence resets when you refresh or close the page. Members keep theirs and step through. The round table is open to everyone, so we can keep learning right here.";
/* Sage's next steps, offered one at a time in this order once the passage is open. Each one the member takes adds a real
   object to their study. Only ids and dates are stored on the account (the login worker accepts these ids only). */
/* 2026-12-23 (owner): the "Meet the archetypes" step and the page it pointed to are removed for good. The id "archetypes" stays accepted in
   saved progress (the login worker accepts these ids only) but is never offered or shown again. */
const STEP_IDS = ["study", "archetypes", "join", "return"];
const OFFERED_STEP_IDS = STEP_IDS.filter((k) => k !== "archetypes");
const STEPS = {
  study: { todo: "Step into your study", offer: "tap the door behind me to step into your study.", title: "Stepped into your study", object: "Brass key", unlocked: "Your own study, and the brass key on your desk." },
  join: { todo: "Read how to join", offer: "read how to join the Kingdom. Open “How to join” in the links at the bottom of the page.", title: "Read how to join", object: "Sealed letter", unlocked: "The sealed letter on your desk." },
  return: { todo: "Come back another day", offer: "come back on another day. I'll remember where you left off.", title: "Came back another day", object: "Hourglass", unlocked: "The hourglass on your desk." }
};
const STEP_LINKS = { join: "/?membership=review" }; /* 2026-12-23: How to join opens the Webverse membership screen */
let essenceMeta = { joinedAt: null, lastSavedAt: null };
function dayKey(d) { return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
function nowIso() { return new Date().toISOString(); }
function stepOf(p, id) { p.steps = p.steps || {}; return (p.steps[id] = p.steps[id] || {}); }
/* A step counts as taken only after Sage offered it (the study is offered by the open door itself). */
function takeStep(id) {
  if (!session) return;
  const p = loadProgress();
  if (!p.passage) return;
  const st = stepOf(p, id);
  if (st.takenAt || (id !== "study" && !st.offeredAt)) return;
  st.takenAt = nowIso();
  saveProgress(p); pushEssence(p); publishEssence();
}
let nextAwarded = false;
function nextReply(q) {
  const p = loadProgress();
  nextAwarded = true; /* the server decides whether this question earns anything */
  p.askedNextAt = p.askedNextAt || nowIso();
  if (!session) { saveProgress(p); return NEXT_GUEST; }
  if (!roomsOpen()) { saveProgress(p); return window.CKW_SEAT_KEY ? window.CKW_SEAT_KEY.heldLine(session) : NEXT_GUEST; }
  if (!p.passage) {
    p.passage = true; p.passageAt = p.passageAt || nowIso();
    const st = stepOf(p, "study"); st.offeredAt = st.offeredAt || nowIso();
    saveProgress(p); setPassage(true); pushEssence(p); publishEssence();
    return NEXT_MEMBER;
  }
  const id = OFFERED_STEP_IDS.find((k) => !((p.steps || {})[k] || {}).takenAt);
  if (!id) { saveProgress(p); publishEssence(); return "You've taken every step I have for now: your key, the letter and the hourglass are all on your desk. The gated arch in your study is where the next rooms will open as the webverse grows, and the round table is always here."; }
  const st = stepOf(p, id), again = !!st.offeredAt; st.offeredAt = st.offeredAt || nowIso();
  saveProgress(p); pushEssence(p); publishEssence();
  return (again ? "Your next step is still waiting: " : "Your next step: ") + STEPS[id].offer.charAt(0).toUpperCase() + STEPS[id].offer.slice(1) + " When you do, " + STEPS[id].object.toLowerCase().replace(/^/, "the ") + " appears in your study.";
}
/* Essence is earned by real contribution, not by pressing Send. Members: the server judges each question (new, real, not a repeat, inside the
   limits), each teach-back and each first visit to an area. Guests: the same rules run here only to preview the number for this visit
   (display only, kept in page memory, gone on refresh, no reward). A turn is counted when Sage has really answered it. */
let guestEssence = {};
const TEACH_RE = /\bteach (you|sage|u)\b|\bi(?:'|’)?d like to teach\b|\blet me teach\b|\bhere(?:'|’)?s (?:something|a lesson)\b/i;
function awardTurn(q, kind, area, ticket) {
  kind = kind || "ask";
  if (session) return serverTurn(q, kind, area, ticket);
  if (!ER || kind === "explore") return null;
  const res = ER.judge(guestEssence, { kind, text: q }, Date.now());
  const p = loadProgress();
  if (res.changed) {
    guestEssence = res.state; p.turns = res.state.turns; if (!p.firstTalkAt) p.firstTalkAt = nowIso();
    saveProgress(p); publishEssence(); essenceToast(p, { awarded: true, centi: res.centi, reason: "ok" });
  } else essenceToast(p, { awarded: false, reason: res.reason });
  return null;
}
/* The visible essence line under Sage's answer, and a pulse on the Essence Tracks counter. Guests are told once that it is for this visit only
   and resets when the page is refreshed or closed; Members, that it is kept on their account. Only two refusals are worth saying out loud. */
let guestToldEssence = false;
const NO_ESSENCE_NOTE = { repeat: "\u2726 Same question as before, so no new essence. A new angle earns again.", daily_limit: "\u2726 That is today's essence limit. It opens again tomorrow." };
function fmtEss(centi) { const n = (centi || 100) / 100; return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""); }
function essenceToast(p, d) {
  if (!log) return;
  let t;
  if (d && !d.awarded) { t = NO_ESSENCE_NOTE[d.reason]; if (!t) return; }
  else {
    t = "\u2726 +" + fmtEss(d && d.centi) + " essence (" + (+p.turns || 0) + ")";
    if (!session && !guestToldEssence) { guestToldEssence = true; t += ": for this visit only. It resets when you refresh or close the page. Members keep theirs."; }
    else if (session) t += ": kept on your account";
  }
  log.querySelectorAll(".msg-essence").forEach((n) => n.remove());
  const el = document.createElement("p");
  el.className = "msg msg-essence"; el.setAttribute("data-essence", String(+p.turns || 0));
  el.textContent = t;
  log.appendChild(el);
  if (!d || d.awarded) {
    const c = document.getElementById("essence-count");
    if (c) { c.classList.remove("essence-pulse"); void c.offsetWidth; c.classList.add("essence-pulse"); }
  }
}
function countTurn(q, kind, ticket) { awardTurn(q, kind, undefined, ticket); return true; }
document.addEventListener("click", (e) => {
  const a = e.target && e.target.closest ? e.target.closest("#member-links a") : null; if (!a) return;
  const href = a.getAttribute("href");
  Object.keys(STEP_LINKS).forEach((id) => { if (href === STEP_LINKS[id]) takeStep(id); });
}, true);

/* The member's study beyond the passage (desire 7). sage-3d.js flies the camera in and out and sage-hall.js draws the room;
   this is the real text over it: "Enter your study" by the open door, the essence count by the vessel, a pinned note per
   saved step (tap one to open it: its date and what it unlocked, from the member's own record only), a label under each
   object a taken step added, and the gated arch marked as the way to future rooms (closed). Guests never get the door or room. */
window.CKW_MEMBER = false;
const UNRECORDED = "Date not recorded (this step came before dates were kept).";
function fmtWhen(iso) {
  if (!iso) return UNRECORDED;
  try { return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }); } catch (_) { return UNRECORDED; }
}
function studySteps(p) {
  const out = [];
  if (!session) return out;
  out.push({ key: "account", title: "You made your account", when: essenceMeta.joinedAt, unlocked: "Your essence is kept on your account, so it never resets and follows you to any device." });
  if ((+p.turns || 0) > 0) out.push({ key: "talk", title: "First talk with Sage", when: p.firstTalkAt, unlocked: "Your essence vessel started filling: you earn essence for real questions, for teaching Sage, and for exploring." });
  if (p.askedNextAt) out.push({ key: "asked", title: "Asked Sage what's next", when: p.askedNextAt, unlocked: "Sage began offering you next steps in the webverse." });
  if (p.passage) out.push({ key: "passage", title: "Opened the passage", when: p.passageAt, unlocked: "The door behind the round table, and this study." });
  const next = p.passage ? OFFERED_STEP_IDS.find((k) => { const st = (p.steps || {})[k] || {}; return st.offeredAt && !st.takenAt; }) : null;
  if (next) out.push({ key: "next", title: "Next from Sage: " + STEPS[next].todo, when: p.steps[next].offeredAt, whenLabel: "Offered", unlocked: "Not taken yet. Sage said: “" + STEPS[next].offer.charAt(0).toUpperCase() + STEPS[next].offer.slice(1) + "” Taking it adds the " + STEPS[next].object.toLowerCase() + " to your study." });
  return out;
}
function studyObjects(p) {
  if (!session || !p.passage) return [];
  return OFFERED_STEP_IDS.filter((k) => ((p.steps || {})[k] || {}).takenAt);
}
/* Nov 29: the closed door explains itself. A tap on it shows one short note by the door: a guest learns it opens after
   logging in and asking Sage what's next (with a Log in button); a signed-in visitor is told to ask Sage. Text only, it fades after a few seconds. */
const doorNote = (() => {
  const el = document.createElement("div");
  el.className = "door-note"; el.setAttribute("role", "status"); el.hidden = true;
  document.body.appendChild(el);
  let timer = 0, shownAt = 0;
  const hide = () => { el.hidden = true; clearTimeout(timer); };
  window.addEventListener("ckw:door-closed", () => {
    const api = window.__CKW_SAGE3D, a = api && api.anchors ? api.anchors("door") : null;
    el.replaceChildren();
    const t = document.createElement("p");
    t.textContent = session ? "This door leads to your study. Ask Sage \u201cwhat\u2019s next?\u201d and it opens for you." : "This door leads to your own study. Log in, then ask Sage \u201cwhat\u2019s next?\u201d and it opens.";
    el.appendChild(t);
    if (!session) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = "Log in";
      b.addEventListener("click", (e) => { e.stopPropagation(); /* the document click closes the login panel */ hide(); const lb = document.getElementById("login-btn"); if (lb) lb.click(); });
      el.appendChild(b);
    }
    el.hidden = false;
    const W = window.innerWidth, H = window.innerHeight, w = el.offsetWidth, h = el.offsetHeight;
    const x = a && a.vis ? a.x : W / 2, y = a && a.vis ? a.y : H / 2;
    if (W < 600) { /* phones: the door is right behind Sage, so the note sits on the empty floor above "Talk to Sage", never over her */
      el.style.left = Math.round((W - w) / 2) + "px"; el.style.top = Math.round(H - h - 120) + "px";
    } else {
      el.style.left = Math.round(Math.min(Math.max(x - w / 2, 8), W - w - 8)) + "px";
      el.style.top = Math.round(Math.min(Math.max(y - h / 2, 70), H - h - 90)) + "px";
    }
    shownAt = Date.now(); clearTimeout(timer); timer = setTimeout(hide, 7000);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
  /* Game Master, Nov 29: a tap outside the note dismisses it; a tap inside holds it (the timer stops so it can be read). */
  document.addEventListener("pointerdown", (e) => {
    if (el.hidden) return;
    if (el.contains(e.target)) { clearTimeout(timer); return; }
    if (Date.now() - shownAt < 350) return; /* the tap that opened it */
    hide();
  }, true);
  return { hide };
})();
const studyUI = (() => {
  const enter = document.createElement("button");
  enter.type = "button"; enter.className = "study-enter"; enter.textContent = "Enter your study"; enter.hidden = true;
  const wrap = document.createElement("section");
  wrap.className = "study-ui"; wrap.hidden = true; wrap.setAttribute("aria-label", "Your study");
  wrap.innerHTML = '<h2 class="sr-only">Your study</h2><p class="study-vessel"><span class="study-n">0</span> <span class="study-unit">essence</span><small>earned by real questions, teaching and exploring</small></p>' +
    '<ol class="study-notes" aria-label="Your saved steps"></ol><ul class="study-objs" aria-label="On your desk"></ul>' +
    '<button type="button" class="study-arch">Future rooms<small>closed for now</small></button>' +
    '<div class="study-card" role="dialog" aria-labelledby="study-card-h" hidden><h3 id="study-card-h"></h3><p class="study-when"></p><p class="study-unl"></p><button type="button" class="study-card-x">Close</button></div>' +
    '<button type="button" class="study-back">Back to the round table</button>';
  document.body.append(enter, wrap);
  const $ = (q) => wrap.querySelector(q);
  const nEl = $(".study-n"), notesEl = $(".study-notes"), objsEl = $(".study-objs"), vEl = $(".study-vessel"), back = $(".study-back"), arch = $(".study-arch");
  const card = $(".study-card"), cardH = $("#study-card-h"), cardWhen = $(".study-when"), cardUnl = $(".study-unl"), cardX = $(".study-card-x");
  let inStudy = false, raf = 0, opener = null;
  const go = (on) => window.dispatchEvent(new CustomEvent("ckw:study", { detail: { enter: on } }));
  const openCard = (title, whenLine, unlocked, from) => {
    cardH.textContent = title; cardWhen.textContent = whenLine; cardUnl.textContent = unlocked;
    card.hidden = false; opener = from || null; cardX.focus({ preventScroll: true });
  };
  const closeCard = () => { if (card.hidden) return false; card.hidden = true; if (opener && opener.isConnected) opener.focus({ preventScroll: true }); opener = null; return true; };
  cardX.addEventListener("click", closeCard);
  enter.addEventListener("click", () => { go(true); const p = loadProgress(); if (session) pushEssence(p); });
  back.addEventListener("click", () => { closeCard(); go(false); });
  arch.addEventListener("click", () => openCard("The way to future rooms", "Closed for now.", "More rooms of your webverse will open through this arch as the Kingdom builds them. Sage will tell you when one is ready.", arch));
  document.addEventListener("keydown", (e) => { if (inStudy && e.key === "Escape") { if (!closeCard()) go(false); } });
  const chatIsOpen = () => { const b = document.getElementById("sage-book"); return !!b && b.getAttribute("aria-expanded") === "true"; };
  const place = (el, a, dy) => { if (!a || !a.vis) { el.style.opacity = "0"; el.style.pointerEvents = "none"; return; } el.style.opacity = "1"; el.style.pointerEvents = ""; el.style.transform = `translate(${a.x}px, ${a.y + (dy || 0)}px) translate(-50%, -50%)`; };
  function frame() {
    raf = 0;
    const api = window.__CKW_SAGE3D;
    if (!(roomsOpen() && window.CKW_PASSAGE_OPEN)) { enter.hidden = true; return; }
    if (!api || !api.anchors) { raf = requestAnimationFrame(frame); return; } /* the 3D view is still loading */
    if (!inStudy) {
      const a = chatIsOpen() ? null : api.anchors("door");
      enter.hidden = !a;
      if (a) { /* keep the whole label on screen (the door sits near the right edge on phones) */
        const half = (enter.offsetWidth || 150) / 2 + 8, W = window.innerWidth;
        place(enter, { vis: a.vis, x: Math.min(Math.max(a.x, half), W - half), y: a.y });
      }
    } else {
      enter.hidden = true;
      const list = api.anchors("study") || [];
      const v = list.find((x) => x.key === "vessel");
      place(vEl, v, 0);
      [...notesEl.children].forEach((li, k) => place(li, list.find((x) => x.key === "note" + k), 0));
      const narrowView = window.innerWidth < 600, STAGGER = { study: 18, return: 18 }; /* phones: two label rows so names never touch */
      [...objsEl.children].forEach((li) => place(li, list.find((x) => x.key === "obj:" + li.dataset.id), narrowView ? STAGGER[li.dataset.id] || 0 : 0));
      /* the arch sits on the right wall; when the camera can't see it (phones), the label waits at the right edge, pointing to it */
      const ar = list.find((x) => x.key === "arch"), W = window.innerWidth, H = window.innerHeight;
      arch.classList.toggle("is-edge", !!(ar && !ar.vis));
      const half = (arch.offsetWidth || 110) / 2 + 8;
      if (ar && ar.vis) place(arch, { vis: true, x: Math.min(Math.max(ar.x, half), W - half), y: Math.min(Math.max(ar.y, 120), H - 140) });
      else if (ar) place(arch, { vis: true, x: W - half, y: Math.max(130, Math.round(H * 0.2)) });
      else place(arch, null);
    }
    raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  window.addEventListener("ckw:passage", kick);
  window.addEventListener("ckw:study-state", (ev) => {
    inStudy = !!(ev && ev.detail && ev.detail.in);
    wrap.hidden = !inStudy;
    if (!inStudy) closeCard();
    if (inStudy) { [vEl, arch, ...notesEl.children, ...objsEl.children].forEach((el) => { el.style.opacity = "0"; }); setTimeout(() => back.focus({ preventScroll: true }), 50); takeStep("study"); }
    kick();
  });
  return {
    render(p) {
      nEl.textContent = String(+p.turns || 0);
      notesEl.replaceChildren(...studySteps(p).map((st) => {
        const li = document.createElement("li"), b = document.createElement("button");
        b.type = "button"; b.textContent = st.title; b.dataset.key = st.key; if (st.key === "next") li.className = "is-next";
        b.addEventListener("click", () => openCard(st.title, (st.whenLabel || "When") + ": " + fmtWhen(st.when), "What it unlocked: " + st.unlocked, b));
        li.style.opacity = "0"; li.append(b); return li;
      }));
      objsEl.replaceChildren(...studyObjects(p).map((id) => {
        const li = document.createElement("li"), b = document.createElement("button");
        b.type = "button"; b.textContent = STEPS[id].object; li.dataset.id = id;
        b.addEventListener("click", () => openCard(STEPS[id].title, "Taken: " + fmtWhen(p.steps[id].takenAt) + (p.steps[id].offeredAt ? " · Sage offered it: " + fmtWhen(p.steps[id].offeredAt) : ""), "What it unlocked: " + STEPS[id].unlocked, b));
        li.style.opacity = "0"; li.append(b); return li;
      }));
      kick();
    }
  };
})();
/* The Library's shelf labels: real HTML over the three source cases (Kingdom Intel, Research, the Web), with the room's name.
   The shelf Sage drew from glows in 3D (sage-hall.js) and its label lights with it. Hidden in the study and the snow globe;
   with the wide chat open only labels in the visible left half show. */
const libraryUI = (() => {
  if (location.pathname.indexOf("/sage") === 0) return null; /* /sage has no hall (and no base.css) */
  const NAMES = { intel: "Kingdom Intel", research: "Research", web: "The Web" };
  const wrap = document.createElement("div");
  wrap.className = "library-ui"; wrap.setAttribute("aria-hidden", "true");
  wrap.innerHTML = '<p class="library-title">The Clover Kingdom Library</p>' + Object.keys(NAMES).map((k) => '<span class="library-shelf" data-shelf="' + k + '">' + NAMES[k] + '</span>').join("");
  document.body.append(wrap);
  const title = wrap.querySelector(".library-title"), els = {};
  wrap.querySelectorAll(".library-shelf").forEach((el) => { els[el.dataset.shelf] = el; });
  const last = {}, widths = {};
  let tick = 0;
  function frame() {
    requestAnimationFrame(frame);
    if (++tick % 3) return; /* the shelves stand still: a third of the frames is plenty, and keeps layout reads off the hot path */
    const api = window.__CKW_SAGE3D;
    const list = api && api.anchors ? api.anchors("shelves") : null;
    const inStudy = document.body.classList.contains("ckw-in-study");
    const book = document.getElementById("sage-book"), chatOpen = !!book && book.getAttribute("aria-expanded") === "true";
    const wide = window.innerWidth >= 900, W = window.innerWidth;
    const showTitle = !!list && !inStudy && !(chatOpen && !wide);
    if (last.title !== showTitle) { title.style.opacity = showTitle ? "1" : "0"; last.title = showTitle; }
    const H = window.innerHeight;
    for (const k in els) {
      const a = list && !inStudy ? list.find((x) => x.key === k) : null;
      const el = els[k];
      let x = 0, y = 0, edge = "", ok = !!a && a.front;
      if (ok) {
        const half = (widths[k] || 90) / 2 + 8;
        x = a.x; y = Math.max(70, Math.min(H - 110, a.y));
        if (x < half) { x = half; edge = "l"; } else if (x > W - half) { x = W - half; edge = "r"; }
        if (chatOpen && !wide) ok = false;
        else if (chatOpen) {
          /* wide chat: the scroll covers the right; a covered shelf shows only while lit, pinned to the scroll's edge */
          const sc = document.getElementById("sage-scroll"), left = sc && !sc.hidden ? sc.getBoundingClientRect().left : W / 2;
          if (x > left - half) { if (a.lit) { x = left - half - 4; edge = "r"; } else ok = false; }
        }
      }
      const key = ok ? Math.round(x) + "," + Math.round(y) + "," + edge + (a.lit ? 1 : 0) : "off";
      if (last[k] === key) continue; last[k] = key;
      if (!ok) { el.style.opacity = "0"; continue; }
      el.style.opacity = "1"; el.classList.toggle("is-lit", !!a.lit);
      const txt = (edge === "l" ? "← " : "") + NAMES[k] + (edge === "r" ? " →" : "");
      if (el.textContent !== txt) el.textContent = txt;
      if (!widths[k]) widths[k] = el.offsetWidth; /* measured once, after the first show */
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    }
  }
  requestAnimationFrame(frame);
  return { names: NAMES };
})();
function publishEssence() {
  /* guests count too: their turns live in this tab's session (Sage says so), members' turns live on their account */
  const p = loadProgress();
  window.CKW_MEMBER = roomsOpen();
  window.CKW_ESSENCE = { turns: +p.turns || 0, steps: session ? studySteps(p).length : 0, objects: studyObjects(p) };
  window.dispatchEvent(new CustomEvent("ckw:essence", { detail: window.CKW_ESSENCE }));
  studyUI.render(session ? p : {});
}
/* Sage remembers a returning member (desire 7): when the account's last save is from an earlier visit (6+ hours ago), her
   first line greets them by what their own server record holds. Guests get the usual greeting; nothing about anyone else. */
let returnGreeting = "";
function greetReturning(server, lastSavedAt) {
  if (!session || !server || !lastSavedAt) return;
  const gap = Date.now() - Date.parse(lastSavedAt);
  if (!(gap > 6 * 3600e3)) return;
  const p = loadProgress(), name = String(session.name || "").split(/\s+/)[0].slice(0, 40);
  const bits = [];
  const n = +p.turns || 0;
  if (n) bits.push("you've gathered " + n + " essence");
  const justBack = ((p.steps || {}).return || {}).takenAt && Date.now() - Date.parse(p.steps.return.takenAt) < 60e3;
  const objs = studyObjects(p).filter((id) => !(justBack && id === "return")).map((id) => "the " + STEPS[id].object.toLowerCase());
  if (objs.length) bits.push("your desk holds " + (objs.length > 1 ? objs.slice(0, -1).join(", ") + " and " + objs[objs.length - 1] : objs[0]));
  else if (p.passage) bits.push("the passage to your study is open");
  const next = p.passage ? OFFERED_STEP_IDS.find((k) => { const st = (p.steps || {})[k] || {}; return st.offeredAt && !st.takenAt; }) : null;
  let line = "Welcome back" + (name ? ", " + name : "") + ". " + (bits.length ? "Since your last visit I've kept your place: " + bits.join(", and ") + ". " : "Your place is kept on your account. ");
  if (justBack) line += "You came back another day, so there's an hourglass on your desk now too. ";
  if (next) line += "Your next step is still waiting: " + STEPS[next].offer;
  else line += "Ask me what's next whenever you're ready.";
  returnGreeting = line.trim();
  const C = window.CKWSageChat;
  if (C && C.started && C.started() && C.say) { C.say("sage", returnGreeting); returnGreeting = ""; }
}

/* Connection lights: read doors from /api/me, show Connected or Connect, award essence once per door. */
function renderConnections(doors) {
  const box = document.getElementById("ck-connections");
  if (!box) return;
  /* /api/me does not send "doors" yet and the auth Worker has no /auth/link/* routes (they 404). Until it does, keep the
     panel hidden so a signed-in Member never sees Connect buttons that lead nowhere. */
  if (!doors || typeof doors !== "object") { box.hidden = true; return; }
  const d = doors;
  box.hidden = false;
  for (const door of ["email", "github", "discord"]) {
    const row = box.querySelector('[data-door="' + door + '"]');
    if (!row) continue;
    const on = !!d[door];
    row.classList.toggle("is-on", on);
    const ok = row.querySelector(".ck-connection-ok");
    const btn = row.querySelector("[data-connect]");
    if (ok) ok.hidden = !on;
    if (btn) btn.hidden = on;
  }
}
function publishMe(me) {   /* Dec 12: the Calendar Feed panel (sage-calendar-feed.js) reads who is here: owner, paid Member or guest */
  try { window.CKW_ME = me; window.dispatchEvent(new CustomEvent("ckw:me", { detail: me })); } catch (_) {}
  /* 2026-12-24: record the visitor kind so a logged-in unpaid person is known as logged in, not folded into Guest. */
  try { const tier = visitorTierOf(me); window.CKW_VISITOR_TIER = tier; document.documentElement.setAttribute("data-visitor", tier); } catch (_) {}
  try { applySageMessageCap(); } catch (_) {}
}
function showSignedIn(me) {
  session = me;
  const held = takeHeldGuestVisit(); /* the Guest visit this tab held while login was under way */
  if (held && visitorTierOf(me) !== "guest") {
    guestProgress = mergeProgress(guestProgress, held.progress);
    if (held.essence && typeof held.essence === "object" && (+held.essence.turns || 0) > (+guestEssence.turns || 0)) guestEssence = held.essence;
    if (guestEssence && (+guestEssence.ec || +guestEssence.turns)) pendingGuestVisit = { turns: Math.max(0, Math.floor(+guestEssence.turns || 0)), ec: Math.max(0, Math.floor(+guestEssence.ec || (+guestEssence.turns || 0) * 100)) };
    if (Array.isArray(held.history)) for (const h of held.history) if (h && (h.role === "user" || h.role === "assistant")) liveHistory.push({ role: h.role, content: String(h.content || "").slice(0, 600) });
    while (liveHistory.length > 6) liveHistory.shift();
    /* what they were talking about during the Guest visit comes back into the scroll, marked as carried */
    if (Array.isArray(held.talk) && held.talk.length && log) {
      for (const t of held.talk) {
        if (!t || typeof t.text !== "string") continue;
        const p = document.createElement("p"); p.className = "msg msg-" + (t.who === "sage" ? "sage" : "you") + " msg-carried";
        p.setAttribute("data-carried", "guest-visit"); p.textContent = t.text; log.appendChild(p);
      }
      log.scrollTop = log.scrollHeight;
    }
  }
  refreshOwnedOffers();
  publishMe(me);
  window.CKW_MEMBER = roomsOpen();
  window.CKW_OPERATOR = window.CKW_SEAT_KEY ? window.CKW_SEAT_KEY.view(me).operator : "member";
  setPassage(!!loadProgress().passage);
  renderConnections(me.doors);
  publishEssence();
  syncEssence();
  if (!hasLogin) { setGuestChrome(); setMembershipChrome(me); return; }
  setMemberLinks(true);
  if (statusEl) statusEl.textContent = "";
  loginBtn.hidden = true;
  logoutBtn.hidden = true;
  logoutBtn.dataset.signedin = "1";
  setGuestChrome();
  setMembershipChrome(me);
}
/* X login door (2026-12-31): the X button stays hidden unless the auth Worker says an X client is configured, so a press
   never bounces back silently with login=x_unavailable. */
(function xLoginDoor() {
  const x = document.getElementById("login-x");
  if (!x) return;
  fetch(CKW_AUTH + "/api/login-providers", { credentials: "omit", cache: "no-store" })
    .then((r) => r.json()).then((p) => { x.hidden = !(p && p.x === true); }).catch(() => { x.hidden = true; });
})();
function checkLogin() {
  fetch(CKW_AUTH + "/api/me?quiet=1", { credentials: "include" })
    .then((r) => r.json().catch(() => null))
    .then((me) => (me && me.signedIn ? showSignedIn(me) : showSignedOut(LOGIN_WHY[why])))
    .catch(() => showSignedOut("Login service could not be reached. You can still talk to Sage as a guest."));
}
if (logoutBtn) logoutBtn.addEventListener("click", () => {
  /* Full logout (2026-12-03): end the session, then reload to the clean path so the
     webverse boots at the hall center as a guest. Camera/tour/study live in memory,
     so a fresh load is the starting view. Nothing of the member face carries over. */
  fetch(CKW_AUTH + "/auth/logout", { method: "POST", credentials: "include" }).finally(() => {
    try { sessionStorage.clear(); } catch (_) {}
    try { localStorage.removeItem("ckw_return"); } catch (_) {}
    location.replace(location.pathname);
  });
});
setGuestChrome();
if (hasLogin) checkLogin();

/* Membership checkout (2026-11-29). Join is on this screen. PAID_LOGIN_GATE stays off, so Sage stays open to guests.
   The full membership panel is shown with ?membership=review (for captures) or when someone taps Become a member. */
const membershipPanel = document.getElementById("membership-required");
const joinBtn = document.getElementById("join-membership-btn");
const manageBtn = document.getElementById("manage-membership-btn");
const membershipJoinBtn = document.getElementById("membership-join-btn");
const membershipNote = document.getElementById("membership-note");
function billingQuery(name) { return new URLSearchParams(location.search).get(name); }
function membershipReviewOn() { return billingQuery("membership") === "review"; }
function hasWebverse(me) { return !!(me && (me.webverse || me.isOwner || me.membershipPaid)); }
function setMembershipNote(text) { if (membershipNote) membershipNote.textContent = text || ""; }
function openMembershipScreen() {
  if (!membershipPanel) return;
  membershipPanel.hidden = false;
  const close = membershipPanel.querySelector("[data-membership-close]");
  if (close) close.focus();
}
function closeMembershipScreen() {
  if (!membershipPanel) return;
  membershipPanel.hidden = true;
}
const GUEST_MANAGE_MSG = "You must log in before you are allowed to become a member.";
function setMembershipChrome(me) {
  const signed = !!(me && me.signedIn);
  const paid = hasWebverse(me);
  if (joinBtn) joinBtn.hidden = paid;
  /* Manage membership (Saint Chevalier 2026-12-24 ~10:55 AM CT): shown for a Guest and for a logged-in account that is not a Member;
     hidden for the owner account and for anyone who is a Member. */
  const showManage = !(me && me.signedIn && (me.isOwner || paid));
  /* 2026-12-27 (Saint Chevalier, phone): the main-screen Manage membership button goes away for good. Manage membership stays
     reachable as an item inside the Essence Tracks dropdown (manage-membership-menu-btn, base/member-panel.js). */
  if (manageBtn) manageBtn.hidden = true;
  /* an active Member never sees "Join for $33/month" again (2026-12-13): the modal shows Close (and Manage membership) only */
  if (membershipJoinBtn) membershipJoinBtn.hidden = signed && paid;
  const mm = document.getElementById("membership-manage-btn");
  /* The pop-up's Manage membership follows the same rule (Saint Chevalier 2026-12-24: hidden entirely for the owner and for Members). */
  if (mm) mm.hidden = !(signed && paid) || !showManage;
  if (membershipPanel) membershipPanel.classList.toggle("is-active-member", signed && paid);
  const title = document.getElementById("membership-title");
  if (title) title.textContent = signed && paid ? "You're a Clover Kingdom Member" : "Become a Clover Kingdom member";
}
function stripeHostOk(url, kind) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (kind === "portal") return u.hostname === "billing.stripe.com" || u.hostname.endsWith(".stripe.com");
    return u.hostname === "checkout.stripe.com" || u.hostname.endsWith(".stripe.com");
  } catch (_) { return false; }
}
async function postBilling(path, body) {
  const r = await fetch(CKW_AUTH + path, {
    method: "POST", credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await r.json().catch(() => null);
  return { r, data };
}
async function startCheckout() {
  if (!session || !session.signedIn) {
    /* A Guest pressing Join needs the login choices in front of them: close this screen, open Log in (after this click finishes, so the page-wide outside-click closer does not shut it again) and say why. */
    setMembershipNote("Log in first, then join. Login is what ties the membership to you.");
    closeMembershipScreen();
    setTimeout(() => { loginWhyOn = true; if (loginOptions && loginOptions.hidden && loginBtn) loginBtn.click(); loginWhyOn = false; }, 0);
    return;
  }
  setMembershipNote("Opening checkout…");
  const { r, data } = await postBilling("/auth/billing/checkout", { returnTo: "/" });
  if (data && data.url && stripeHostOk(data.url, "checkout")) { location.href = data.url; return; }
  const err = data && data.error;
  /* AIKin gate (2026-12-31): membership is by application. Not yet approved -> the Gate (apply, Saint Chevalier approves, then pay). */
  if (err === "aikin_gate_required") { setMembershipNote("Membership is by application. Taking you to the Gate…"); location.href = "/gate/"; return; }
  if (err === "already_admitted") { setMembershipNote("You're in. You'll be added to AIKin by hand."); return; }
  if (err === "already_active") setMembershipNote("You're already a member.");
  else if (err === "missing_stripe_key" || err === "live_charges_disabled" || err === "missing_price_id" || r.status === 503) {
    setMembershipNote("Membership checkout isn't open yet.");
  } else setMembershipNote("Checkout couldn't start. Please try again in a bit.");
}
async function startPortal() {
  if (!session || !session.signedIn) return;
  const { data } = await postBilling("/auth/billing/portal", { returnTo: "/" });
  if (data && data.url && stripeHostOk(data.url, "portal")) { location.href = data.url; return; }
  setMembershipNote((data && data.error) === "no_customer" ? "There's no billing account to manage yet." : "The membership portal couldn't be opened.");
  openMembershipScreen();
}
async function syncBillingReturn() {
  const why = billingQuery("billing");
  const sessionId = billingQuery("session_id") || "";
  if (why === "cancel") {
    openMembershipScreen();
    setMembershipNote("Checkout was canceled. You can try again whenever you're ready.");
    return;
  }
  if (why !== "success") return;
  openMembershipScreen();
  setMembershipNote("Thanks. We're confirming your membership…");
  if (!sessionId) return;
  const { data } = await postBilling("/auth/billing/sync", { sessionId, returnTo: "/" });
  if (data && (data.membershipPaid || data.webverse)) {
    if (session) { session.membershipPaid = true; session.webverse = true; }
    setMembershipChrome(session || { signedIn: true, membershipPaid: true, webverse: true });
    setMembershipNote("You're in. You'll be added to AIKin by hand.");
    /* Post-checkout refresh (2026-12-13): re-read /api/me right away so the top bar flips to the Member view (Manage membership shown,
       Log in / Become a member hidden) without a manual reload, then drop ?billing=success&session_id from the address bar. */
    await rehydrateMe();
    try { history.replaceState(null, "", location.pathname + location.hash); } catch (_) {}
  } else setMembershipNote("We're still confirming your membership. Refresh in a moment, or write to the Wizard King if it stays stuck.");
}
async function rehydrateMe() {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(CKW_AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" });
      const me = await r.json().catch(() => null);
      if (me && me.signedIn) { showSignedIn(me); return me; }
    } catch (_) {}
    await new Promise((res) => setTimeout(res, 800 * (i + 1)));
  }
  return null;
}
try { window.CKWRehydrateMe = rehydrateMe; } catch (_) {}
if (joinBtn) joinBtn.addEventListener("click", () => { setMembershipNote(""); openMembershipScreen(); });
if (membershipJoinBtn) membershipJoinBtn.addEventListener("click", startCheckout);
if (manageBtn) manageBtn.addEventListener("click", () => {
  if (!session || !session.signedIn) {
    /* A Guest pressing Manage membership is told to log in first; no checkout or portal is started. */
    if (statusEl) statusEl.textContent = GUEST_MANAGE_MSG;
    return;
  }
  startPortal();
});
{ const mm = document.getElementById("membership-manage-btn"); if (mm) mm.addEventListener("click", startPortal); }
try { window.CKWStartPortal = startPortal; } catch (_) {}
if (membershipPanel) {
  membershipPanel.addEventListener("click", (e) => {
    if (e.target === membershipPanel || (e.target.closest && e.target.closest("[data-membership-close]"))) closeMembershipScreen();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && membershipPanel && !membershipPanel.hidden) closeMembershipScreen(); });
}
if (membershipReviewOn()) { setMembershipNote(""); openMembershipScreen(); }
syncBillingReturn();

/* Email login without a page reload (2026-11-28). Before, Continue posted the form, the page reloaded signed out and
   the panel closed, which looked like "it reset". Now the panel stays open, says where the link went (Hotmail/Outlook
   files it under Junk), and this tab watches /api/me so it turns signed in by itself once the link is used in this browser. */
const emailForm = document.getElementById("login-email-form");
let emailWatch = null;
function stopEmailWatch() { if (emailWatch) { clearInterval(emailWatch); emailWatch = null; } }
let emailWatchUntil = 0;
function emailWatchTick() {
  if (Date.now() > emailWatchUntil) { stopEmailWatch(); return; }
  if (document.hidden) return;
  fetch(CKW_AUTH + "/api/me?quiet=1", { credentials: "include" })
    .then((r) => r.json().catch(() => null))
    .then((me) => { if (me && me.signedIn) { stopEmailWatch(); emailNote(""); closeLoginOptions(); showSignedIn(me); } })
    .catch(() => {});
}
function watchForEmailLogin() {
  stopEmailWatch();
  emailWatchUntil = Date.now() + 15 * 60 * 1000;
  emailWatch = setInterval(emailWatchTick, 4000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && emailWatch) emailWatchTick(); });
function emailNote(text, isError) {
  if (!emailForm) return;
  let n = document.getElementById("login-email-note");
  if (!n) {
    n = document.createElement("p");
    n.id = "login-email-note";
    n.className = "login-email-note";
    n.setAttribute("role", "status");
    n.setAttribute("aria-live", "polite");
    emailForm.insertAdjacentElement("afterend", n);
  }
  n.textContent = text;
  n.classList.toggle("is-error", !!isError);
  n.hidden = !text;
}
if (emailForm && window.fetch && window.FormData) {
  emailForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const btn = emailForm.querySelector("button[type=submit]");
    const addr = String((emailForm.elements.email || {}).value || "").trim();
    const isMs = /@(hotmail|outlook|live|msn)\./i.test(addr);
    if (btn) btn.disabled = true;
    emailNote("Sending your login link...");
    fetch(emailForm.action, { method: "POST", body: new FormData(emailForm), credentials: "include", headers: { Accept: "application/json" } })
      .then((r) => r.json().catch(() => ({})).then((j) => ({ ok: r.ok && j && j.ok, j })))
      .then(({ ok }) => {
        if (!ok) { emailNote("That did not send. Check the address and try again, or use GitHub or Discord.", true); return; }
        emailNote("Link sent to " + addr + ". " + (isMs ? "Outlook and Hotmail usually put it in Junk, so look there. " : "If it is not in your inbox, check Spam or Junk. ") +
          "Open it in this same browser and tap Log me in. This page will log you in by itself. The link works once and lasts 15 minutes.");
        watchForEmailLogin();
      })
      .catch(() => { emailForm.submit(); })
      .finally(() => { if (btn) btn.disabled = false; });
  });
}

const log = document.getElementById("sage-log");
const form = document.getElementById("sage-form");
const input = document.getElementById("sage-input");

/* The message box grows upward as you type, from 1 line to 5, then scrolls inside itself.
   Text wraps (never clips sideways). Enter sends; Shift+Enter is a new line. */
const SAGE_INPUT_LINES = 5;
function sageInputLineBox() {
  const cs = window.getComputedStyle(input);
  let lh = parseFloat(cs.lineHeight);
  if (!isFinite(lh) || cs.lineHeight === "normal") lh = (parseFloat(cs.fontSize) || 16) * 1.4;
  const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const bd = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  return { lh, chrome: pad + bd };
}
function sageInputCap() {
  const { lh, chrome } = sageInputLineBox();
  return Math.round(lh * SAGE_INPUT_LINES + chrome);
}
function keepSageCaretInView() {
  if (input.scrollHeight <= input.clientHeight + 1) return;
  const pos = input.selectionEnd;
  if (pos == null || pos >= input.value.length) { input.scrollTop = input.scrollHeight; return; }
  try {
    const cs = getComputedStyle(input);
    const mirror = document.createElement("div");
    const copy = ["font", "letterSpacing", "textTransform", "wordSpacing", "textIndent", "lineHeight", "padding", "border", "boxSizing", "width", "wordBreak", "overflowWrap"];
    for (const k of copy) mirror.style[k] = cs[k];
    mirror.style.cssText += "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:break-word;";
    mirror.style.width = input.clientWidth + "px";
    mirror.textContent = input.value.slice(0, pos);
    const mark = document.createElement("span");
    mark.textContent = "​";
    mirror.appendChild(mark);
    document.body.appendChild(mirror);
    const y = mark.offsetTop;
    mirror.remove();
    const { lh } = sageInputLineBox();
    const viewTop = input.scrollTop;
    const viewBot = viewTop + input.clientHeight;
    if (y < viewTop) input.scrollTop = y;
    else if (y + lh > viewBot) input.scrollTop = y + lh - input.clientHeight;
  } catch (_) {
    input.scrollTop = input.scrollHeight;
  }
}
function growSageInput() {
  if (!input || input.tagName !== "TEXTAREA") return;
  input.style.height = "auto";
  const next = Math.min(input.scrollHeight, sageInputCap());
  input.style.height = next + "px";
  keepSageCaretInView();
}
if (input) {
  input.addEventListener("input", growSageInput);
  input.addEventListener("paste", () => { requestAnimationFrame(growSageInput); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (form) form.requestSubmit();
    }
  });
  window.addEventListener("resize", growSageInput);
}

/* Sage's replies (2026-12-13): buy.stripe.com and cloverkingdom.net URLs in her text become real links (new tab). DOM nodes only, never HTML. */
const SAFE_URL_RE = /https:\/\/(?:buy\.stripe\.com|(?:www\.)?cloverkingdom\.net)(?:\/[^\s<>"'\])]*)?/g;
function linkifyInto(p, text) {
  const t = String(text == null ? "" : text); let at = 0, m; SAFE_URL_RE.lastIndex = 0;
  while ((m = SAFE_URL_RE.exec(t))) {
    let url = m[0].replace(/[.,;:!?]+$/, ""); const end = m.index + url.length;
    if (m.index > at) p.appendChild(document.createTextNode(t.slice(at, m.index)));
    const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.className = "msg-link"; a.textContent = url;
    p.appendChild(a); at = end; SAFE_URL_RE.lastIndex = end;
  }
  if (at < t.length) p.appendChild(document.createTextNode(t.slice(at)));
}
function say(who, text, link) {
  if (!log) return;
  const p = document.createElement("p");
  p.className = "msg msg-" + who;
  if (who === "sage") linkifyInto(p, text); else p.textContent = text;
  if (link) {
    p.appendChild(document.createTextNode(" "));
    const a = document.createElement("a");
    a.href = link.href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = link.label;
    p.appendChild(a);
  }
  /* infinite scroll: every message is kept for the session (never trimmed). Follow the newest message only
     when the reader is already near the bottom, or when it's their own message; never yank them while reading up. */
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  log.appendChild(p);
  if (near || who === "you") log.scrollTop = log.scrollHeight;
  /* a long answer opens at its first line, not its last: the reader starts at the top and scrolls down (the +essence line and the
     next steps sit just below it) */
  if (who === "sage" && near && p.offsetHeight > log.clientHeight * 0.8) log.scrollTop = Math.max(0, p.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop - 6);
  return p;
}

/* Sage Web Search (2026-12-13): Sage's answer to a web search, with the sources as real links (DOM nodes only, never innerHTML).
   universe-search.js (window.ckwUniverseSearch) owns the network, the validation and the 3D UNIVERSE screen. */
function sayWithSources(text, search) {
  const p = say("sage", text);
  if (!p || !search || !search.results) return p;
  const box = document.createElement("span"); box.className = "msg-sources"; box.setAttribute("data-sources", String(Math.min(search.results.length, 4)));
  search.results.slice(0, 4).forEach((r) => {
    const a = document.createElement("a"); a.href = r.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.className = "msg-source";
    a.textContent = r.title + " \u2014 " + r.domain; box.appendChild(a);
  });
  p.appendChild(box);
  return p;
}
/* Sage's room items (2026-12-13): talking to Sage reads and operates the room. The pure intents and reply builders live in
   content-shelf-core.js (tested); this block only reads live room state and presses the room's own buttons. Answered on the page,
   never sent to the server, and never inside a web search (the search intent runs first). */
let roomCoreP = null;
function roomCore() { if (!roomCoreP) roomCoreP = import("./content-shelf-core.js?v=6").catch(() => null); return roomCoreP; }
/* Round Table "Table a Topic" focus lock (2026-12-13): the pure intents and the prompt frame live in round-table-core.js (tested); the scroll
   itself is round-table-scroll.js (window.CKWRoundTable). While a topic is tabled every message stays on it; see the submit handler. */
let tableCoreP = null;
function tableCore() { if (!tableCoreP) tableCoreP = import("./round-table-core.js?v=4").catch(() => null); return tableCoreP; }
/* VRA-69 (2026-12-29): topic-anchored research. While a topic is tabled, web search and item finder queries are anchored to it:
   "<topic>" <query>, capped at QUERY_MAX (200). */
const RT_QUERY_MAX = 200;
function rtAnchor(topic, query) {
  const t = String(topic == null ? "" : topic).replace(/["\u201c\u201d]/g, "").replace(/\s+/g, " ").trim();
  const q = String(query == null ? "" : query).replace(/\s+/g, " ").trim();
  if (!t) return q.slice(0, RT_QUERY_MAX);
  return ('"' + t + '" ' + q).trim().slice(0, RT_QUERY_MAX).trim();
}
function rtLockedTopic() { const RT = window.CKWRoundTable; try { return RT && RT.isLocked() ? String(RT.topic() || "") : ""; } catch (_) { return ""; } }
/* the tabled topic's own turns as /chat history ({role, content}), last 6 */
function rtHistory() {
  const RT = window.CKWRoundTable; let turns = [];
  try { turns = RT && typeof RT.turns === "function" ? RT.turns() : []; } catch (_) { turns = []; }
  const h = [];
  (Array.isArray(turns) ? turns : []).forEach((x) => { if (!x) return; if (x.user) h.push({ role: "user", content: String(x.user).slice(0, 600) }); if (x.sage) h.push({ role: "assistant", content: String(x.sage).slice(0, 600) }); });
  return h.slice(-6);
}
function sayWithLinks(text, links) {
  const p = say("sage", text);
  if (!p || !links || !links.length) return p;
  const box = document.createElement("span"); box.className = "msg-sources"; box.setAttribute("data-sources", String(Math.min(links.length, 6)));
  links.slice(0, 6).forEach((l) => { const a = document.createElement("a"); a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.className = "msg-source"; a.textContent = l.label; box.appendChild(a); });
  p.appendChild(box);
  return p;
}
function tierKey() { const me = session; if (!me || !me.signedIn) return "guest"; if (me.isOwner) return "owner"; return isPaidMember() ? "member" : "signed-in"; }
function essenceMenuOpen() { const d = document.getElementById("essence-drop"); return !!(d && !d.hidden); }
function openEssenceMenu() { const b = document.getElementById("essence-tracks-btn"); if (b && !essenceMenuOpen()) b.click(); return essenceMenuOpen(); }
async function roomItemReply(RC, tab, ri) {
  if (tab) {
    const CS = window.CKWContentShelf; let data = null; try { data = CS && CS.load ? await CS.load() : null; } catch (_) {}
    const r = RC.shelfReply(data, tab);
    if (data && typeof window.openContentShelf === "function") { try { window.openContentShelf(tab); } catch (_) {} }
    return { text: r.text, links: r.links, kind: "shelf", tab: data ? tab : "" };
  }
  const k = ri.kind;
  if (k === "clock") {
    const C = window.sageClock; let parts = null, d = null;
    try { const st = C && C.state ? C.state() : null; parts = st && st.digitalParts ? st.digitalParts : null; d = C && C.getTime ? C.getTime() : null; } catch (_) {}
    if (!d) d = new Date();
    let ds = ""; try { ds = d.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }); } catch (_) {}
    return { text: RC.clockReply(parts, ds), kind: "clock" };
  }
  if (k === "calendar") {
    const r = applyCalendarAction({ action: "open" });
    return { text: r ? "Done. The Agentic Calendar is open. It only shows what's really been posted to it; nothing is invented." : "I couldn't open the calendar just now. You can click it on the wall.", kind: "calendar", ok: !!r };
  }
  if (k === "bug") {
    const b = document.getElementById("bug-report-btn"); if (b) b.click();
    return { text: b ? "Opening Report an issue. Tell us what broke and the Wizard King will see it." : "I couldn't open Report an issue just now. It is also under Essence Tracks.", kind: "bug", ok: !!b };
  }
  if (k === "inventory") {
    const have = []; const ok = (id, v) => { if (v) have.push(id); };
    ok("universe", window.sagePortal); ok("shelf", window.CKWContentShelf); ok("clock", window.sageClock); ok("calendar", window.sageCalendarFeed);
    ok("roundtable", window.CKWRoundTable); ok("board", window.sageBoard || window.CKWSageLibrary); ok("essence", document.getElementById("essence-tracks-btn")); ok("bug", document.getElementById("bug-report-btn"));
    return { text: RC.inventoryReply(have), kind: "inventory" };
  }
  const t = tierKey(), c = document.getElementById("essence-count"), count = c ? c.textContent : "0";
  if (k === "essence") { const opened = ri.open ? openEssenceMenu() : false; return { text: RC.essenceReply(count, t) + (opened ? " I've opened Essence Tracks for you." : ""), kind: "essence", opened }; }
  if (k === "member-menu") { const opened = openEssenceMenu(); return { text: (opened ? "Opened the Member menu (Essence Tracks). " : "") + (t === "member" || t === "owner" ? "Your seat key, membership and bug report are in there." : "You're a Guest right now, so it shows your essence and the controls. Becoming a Member ($33 a month) adds your account, your seat key and persistent essence."), kind: "member-menu", opened }; }
  if (k === "seatkey") {
    if (t !== "member" && t !== "owner") return { text: RC.seatKeyGuestReply(t), kind: "seatkey", opened: false };
    openEssenceMenu(); const sk = document.getElementById("seat-key-btn"); if (sk && sk.getAttribute("aria-expanded") !== "true") sk.click();
    return { text: "Opened your seat key panel under Essence Tracks. I never read the key out loud: use Reveal there, and Rotate if you ever need to cut an SI off.", kind: "seatkey", opened: true };
  }
  return null;
}
function universeSearchTool() { const U = window.ckwUniverseSearch; return U && typeof U.run === "function" && typeof U.intent === "function" ? U : null; }

/* SI visitors (other AI archetypes / agents) identify themselves with the toggle. */
const siBox = document.getElementById("sage-si");
const siName = document.getElementById("sage-si-name");
const siKeyEl = document.getElementById("sage-si-key");
let siKeyMem = ""; /* seat key: memory only, never stored */
function siPref() {
  try { const v = JSON.parse(localStorage.getItem(SI_KEY) || "null"); return v && typeof v === "object" ? v : { on: false, name: "" }; } catch (_) { return { on: false, name: "" }; }
}
function saveSi() {
  try { localStorage.setItem(SI_KEY, JSON.stringify({ on: !!(siBox && siBox.checked), name: siName ? siName.value.trim().slice(0, 40) : "" })); } catch (_) {}
}
if (siBox) {
  const pref = siPref();
  siBox.checked = !!pref.on;
  if (siName) { siName.value = pref.name || ""; siName.hidden = !siBox.checked; }
  if (siKeyEl) siKeyEl.hidden = !siBox.checked;
  siBox.addEventListener("change", () => { if (siName) siName.hidden = !siBox.checked; if (siKeyEl) siKeyEl.hidden = !siBox.checked; saveSi(); if (siBox.checked && siName) siName.focus(); });
  if (siName) siName.addEventListener("input", saveSi);
}
function visitor() {
  if (!siBox || !siBox.checked) return null;
  let n = (siName && siName.value.trim()) || "Unnamed SI";
  n = n.replace(/[^A-Za-z0-9 _.\-]/g, "").slice(0, 40);
  if (!/^[A-Za-z0-9]/.test(n) || n.length < 2) n = "Unnamed SI";
  const v = { name: n, kind: "si", home: "browser:" + location.host };
  const k = siKeyMem || (siKeyEl && siKeyEl.value.trim());
  if (k) v.key = k.slice(0, 200);
  return v;
}

const liveHistory = []; // last 6 turns, this page only
/* Sage-pass for the members library: fetched from auth with the session cookie, sent as Bearer.
   The page never sends a tier; ck-sage-live verifies the pass server-side. */
let sagePass = null, sagePassUntil = 0, sagePassFor = "";
async function getSagePass() {
  /* used by sage-lease.js */

  if (!session) { sagePass = null; sagePassUntil = 0; sagePassFor = ""; return null; }
  /* 1 SI per Member login: when the SI toggle holds this Member's own seat key (cks1_...), the pass is asked for as the
     seated SI (POST, key in memory only). Otherwise the Member themself. The server decides mode and operator. */
  const sk = (siBox && siBox.checked && (siKeyMem || (siKeyEl && siKeyEl.value.trim()))) || "";
  const seat = /^cks1_[A-Za-z0-9_-]{43}$/.test(sk) ? sk : "";
  if (sagePass && Date.now() < sagePassUntil && sagePassFor === seat) return sagePass;
  try {
    const r = seat
      ? await fetch(CKW_AUTH + "/api/sage-pass", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seatKey: seat }) })
      : await fetch(CKW_AUTH + "/api/sage-pass", { credentials: "include" });
    const j = await r.json().catch(() => null);
    if (j && j.pass) {
      sagePass = j.pass; sagePassUntil = Date.now() + 8 * 60 * 1000; sagePassFor = seat;
      /* Member recognition, display only: the Sage worker re-verifies the pass server-side and never trusts these. */
      window.CKW_SAGE_MODE = { mode: j.mode === "member" ? "member" : "public", memberStatus: j.memberStatus || null, operator: j.operator || "none", siLimit: 1 };
      return sagePass;
    }
  } catch (_) {}
  sagePass = null; sagePassFor = ""; return null;
}
try { window.CKWGetSagePass = getSagePass; } catch (_) {}
/* A refusal or a failed/fallback reply is not a real turn: it earns no essence and never writes the chalkboard or offers "Turn to the board". */
const REFUSAL_RE = /^\s*(?:that'?s not something i (?:share|can share|do)|i can'?t help with that here|i can'?t (?:share|do) that|i won'?t (?:share|do) that|i'?m not able to (?:share|help with) that)/i;
function isRefusalReply(text, d) {
  const s = String(text || "");
  return REFUSAL_RE.test(s) || s === REFUSE || !!(d && (d.refusal === true || d.refused === true));
}
/* The living session chalkboard (base/sage-board.js owns the board; this only hands it Sage's optional reply.board object and the
   visitor's own typed commands). Text only. If the board isn't mounted on this page, nothing is claimed. */
function applyBoardAction(b) {
  const B = window.sageBoard;
  if (!b || typeof b !== "object" || !B || typeof B.applyAction !== "function") return null;
  try { return B.applyAction(b); } catch (_) { return null; }
}
function boardCommand(q) {
  const s = String(q || "").trim(); if (!s || s.length > 500) return null;
  if (/^(?:please\s+)?(?:(?:can|could) you\s+)?(?:reset|clear|wipe|erase|restore)\s+(?:(?:the|my)\s+)?(?:chalk\s?board|board)(?:\s+(?:please|now|for me))?[.!]*$/i.test(s)) return { kind: "reset" };
  const m = /^(?:please\s+)?(?:write|put|set)\s+(?:on\s+)?(?:(?:the|my)\s+)?(?:chalk\s?board|board)\s*(?:to|:|-)\s*([\s\S]+)$/i.exec(s);
  if (m) { const lines = m[1].split(/[;\n|]+/).map((x) => x.trim()).filter(Boolean); if (lines.length) return { kind: "set", lines: lines }; }
  return null;
}
/* THE UNIVERSE portal (base/sage-portal.js owns it; window.sagePortal validates every URL). This only hands it Sage's optional
   reply.portal object ({action:"open",url,title} or {action:"close"}) on a real turn, and the visitor's own typed portal commands. */
function applyPortalAction(p) {
  const P = window.sagePortal;
  if (!p || typeof p !== "object" || !P || typeof P.applyAction !== "function") return null;
  try { return P.applyAction(p); } catch (_) { return null; }
}
function applyCalendarAction(c) {
  const F = window.sageCalendarFeed;
  if (!c || typeof c !== "object" || !F || typeof F.applyAction !== "function") return null;
  try { return F.applyAction(c); } catch (_) { return null; }
}
function portalCommand(q) {
  const P = window.sagePortal;
  if (!P || typeof P.command !== "function") return null;
  try { return P.command(q); } catch (_) { return null; }
}
const PORTAL_LINES = { close: "Done. The WWW portal is closed and back to its idle purple glow.", launcher: "The WWW portal is open. Pick a quick portal, or tell me a site to open.",
  open: "Opening it in the WWW portal now.", fail: "I couldn't open the portal just now." };
async function askLive(userText, who, pageEvent, historyText) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const body = { message: cutToSageCap(userText), history: liveHistory.slice(-6), session: PAGE_SESSION, page: location.pathname.indexOf("/sage") === 0 ? "sage" : "base" };
    /* VRA-69: while a topic is tabled the topic travels as its own field (roundTable: { topic }); the message stays the visitor's plain words,
       and history is only the tabled topic's turns. Tabled turns never enter the open-room history. */
    const rtTopic = rtLockedTopic();
    if (rtTopic) { body.roundTable = { topic: rtTopic.slice(0, 140) }; body.history = rtHistory(); }
    if (who) body.visitor = who;
    if (pageEvent) body.pageEvent = pageEvent;
    /* When a tabled topic frames the prompt, Sage signs the Essence ticket for the visitor's own words (she checks they are inside the message). */
    if (historyText != null && String(historyText) !== String(userText)) body.essenceText = cutToSageCap(historyText);
    try { const hidden = mutedOfferList(); if (hidden.length) body.mutedOffers = hidden; } catch (_) {}
    try { if (window.CKWSageLease) window.CKWSageLease.attach(body); } catch (_) {}
    const headers = { "Content-Type": "application/json" };
    const pass = await getSagePass();
    if (pass) headers.Authorization = "Bearer " + pass;
    const r = await fetch(SAGE_LIVE_URL, { method: "POST", headers, body: JSON.stringify(body), signal: ctl.signal });
    const data = await r.json().catch(() => null);
    try { if (window.CKWSageLease) window.CKWSageLease.handle(data, r.status); } catch (_) {}
    if (r.status === 409 && data && data.error === "lease_elsewhere") return data;
    if (!data || typeof data.reply !== "string" || data.fallback || (r.status >= 400 && r.status !== 429)) return null;
    if (data.live && !data.limited && !rtTopic) {
      liveHistory.push({ role: "user", content: String(historyText != null ? historyText : userText).slice(0, 600) }, { role: "assistant", content: data.reply.slice(0, 600) });
      if (liveHistory.length > 6) liveHistory.splice(0, liveHistory.length - 6);
    }
    return data;
  } catch (_) {
    return null;
  } finally { clearTimeout(t); }
}

/* The Clover Kingdom Library: which source shelves Sage's live reply drew from. ck-sage-live sends shelves: ["Kingdom Intel",
   "Research", "Web"] (any subset); a missing or empty list means none, and nothing glows. A single shelf field is accepted too. */
let data_last = null;
function shelfId(v) {
  if (typeof v !== "string") return null;
  const k = v.toLowerCase();
  if (/intel|kingdom/.test(k)) return "intel";
  if (/research/.test(k)) return "research";
  if (/web|internet|online/.test(k)) return "web";
  return null;
}
function sourceShelves(d) {
  if (!d) return [];
  let list = Array.isArray(d.shelves) ? d.shelves : [d.shelf || d.sourceShelf || d.source_shelf];
  const out = [];
  list.slice(0, 3).forEach((v) => { const id = shelfId(v); if (id && out.indexOf(id) < 0) out.push(id); });
  return out;
}
/* Public door OS: when a reply comes near something the Kingdom offers, ck-sage-live adds offer: {id, title}. It shows as one small
   chip under her reply; tapping it sends "yes, tell me more". Only the newest offer stays tappable. Text only, never HTML. */
function offerOf(d) {
  const o = d && d.offer;
  if (!o || typeof o !== "object" || typeof o.title !== "string" || !o.title.trim()) return null;
  return { id: typeof o.id === "string" ? o.id.slice(0, 40) : "", slug: typeof o.slug === "string" ? o.slug.slice(0, 40) : "", title: o.title.trim().replace(/\s+/g, " ").slice(0, 90) };
}
const OFFER_YES = "yes, tell me more";
/* ck-sage-live offers[] (2026-12-13, #65): each { name, price, url }. Only real checkout or Kingdom pages are shown, as link chips under her reply.
   A slug is kept when present so later member-established offers can use the same dismiss key as Kingdom offers. */
function offersOf(d) {
  const list = d && Array.isArray(d.offers) ? d.offers : [];
  return list.filter((o) => o && typeof o.name === "string" && o.name.trim() && typeof o.url === "string" && /^https:\/\/(?:buy\.stripe\.com|(?:www\.)?cloverkingdom\.net)(?:\/|$)/.test(o.url))
    .map((o) => ({
      id: typeof o.id === "string" ? o.id.replace(/[^a-z0-9_-]/gi, "").slice(0, 40) : "",
      slug: typeof o.slug === "string" ? o.slug.replace(/[^a-z0-9_-]/gi, "").slice(0, 40) : "",
      name: o.name.trim().replace(/\s+/g, " ").slice(0, 60),
      price: o.price == null ? "" : String(o.price).replace(/^\$/, "").slice(0, 12),
      url: o.url,
      state: typeof o.state === "string" ? o.state : ""
    })).filter((o) => offerShownInSage(o)).slice(0, 3);
}
/* "Not interested" (Saint Chevalier): hide that inline offer and remember it for a day in this browser.
   Works for Kingdom offers and any later member-established offer. The button copy stays "Not interested".
   Hidden ids still ride along as mutedOffers on later chat requests. */
const offerDismissApi = (function () {
  try { return window.CKWSageOfferDismiss || null; } catch (_) { return null; }
})();
const kingdomOffersApi = (function () {
  try { return window.CKWKingdomOffers || null; } catch (_) { return null; }
})();
const offerStore = offerDismissApi ? offerDismissApi.create() : null;
let buyQueue = null;
let ownedOfferIds = [];
let liveOfferList = [];
function mutedOfferList() { return offerStore ? offerStore.suppressedOfferIds() : []; }
function offerIsHidden(offer) { return !!(offerStore && offer && offerStore.isSuppressed(offer)); }
/* OfferShownInSage(offer, dismissedIds, ownedIds) =
     (offer.state == "live") AND (offer.id not in dismissedIds) AND (offer.id not in ownedIds) */
function offerShownInSage(offer) {
  const dismissed = mutedOfferList();
  if (kingdomOffersApi && typeof kingdomOffersApi.offerShownInSage === "function") {
    const state = typeof kingdomOffersApi.sageOfferState === "function" ? kingdomOffersApi.sageOfferState(offer) : (offer && offer.state);
    return kingdomOffersApi.offerShownInSage(Object.assign({}, offer, { state: state || "live" }), dismissed, ownedOfferIds);
  }
  return !offerIsHidden(offer);
}
function refreshOwnedOffers() {
  if (!session) ownedOfferIds = [];
  return fetch(CKW_AUTH + "/api/offers", { method: "GET", credentials: "include", cache: "no-store" })
    .then((r) => r.json().catch(() => ({})))
    .then((data) => {
      const list = data && Array.isArray(data.offers) ? data.offers : [];
      liveOfferList = kingdomOffersApi && typeof kingdomOffersApi.mergeLiveOffers === "function"
        ? kingdomOffersApi.mergeLiveOffers(list)
        : list;
      ownedOfferIds = session ? list.filter((o) => o && o.owned && o.id).map((o) => o.id) : [];
      return ownedOfferIds;
    })
    .catch(() => ownedOfferIds);
}
function catalogOfferList() {
  if (liveOfferList && liveOfferList.length) return liveOfferList;
  if (window.CKWLiveOffers && window.CKWLiveOffers.length) return window.CKWLiveOffers;
  return kingdomOffersApi && kingdomOffersApi.listOffers ? kingdomOffersApi.listOffers() : [];
}
refreshOwnedOffers();
function clearBuyCards() {
  buyQueue = null;
  if (log) log.querySelectorAll(".msg-buy").forEach((n) => n.remove());
}
function paintBuyCard() {
  if (!log) return null;
  const existing = log.querySelector(".msg-buy");
  const next = buyQueue && buyQueue.current();
  if (!next) { if (existing) existing.remove(); buyQueue = null; return null; }
  let wrap;
  if ((next.gated || next.kind === "grok_bot_template") && offerDismissApi.renderGatedCard) {
    wrap = offerDismissApi.renderGatedCard(document, next, () => {
      if (buyQueue) buyQueue.dismiss();
      paintBuyCard();
    });
  } else {
    wrap = offerDismissApi.renderBuyCard(document, next, () => {
      if (buyQueue) buyQueue.dismiss();
      paintBuyCard();
    });
  }
  if (existing && existing.parentNode) existing.replaceWith(wrap);
  else {
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    log.appendChild(wrap); if (near) log.scrollTop = log.scrollHeight;
  }
  return wrap;
}
function showBuyChips(offers) {
  if (!log || !offers || !offers.length) return null;
  if (!offerDismissApi || !offerStore) return null;
  offers = offers.filter((o) => (o && (o.gated || o.kind === "grok_bot_template"))
    ? (kingdomOffersApi && kingdomOffersApi.offerShownAsGatedInSage
      ? kingdomOffersApi.offerShownAsGatedInSage(o, mutedOfferList(), ownedOfferIds)
      : !offerIsHidden(o))
    : offerShownInSage(o));
  if (!offers.length) return null;
  buyQueue = offerStore.createQueue(offers);
  return paintBuyCard();
}
function catalogChipsForSage(q, reply) {
  if (!kingdomOffersApi || typeof kingdomOffersApi.catalogSageOffers !== "function") return [];
  if (!SAGE_GUARD || typeof SAGE_GUARD.guardReply !== "function") { sageGuardLog.push({ q: q, ok: false, refuse: "guard not loaded" }); return []; }
  const guarded = SAGE_GUARD.guardReply({ question: q, answer: reply });
  sageGuardLog.push({ q: q, ok: guarded.ok, refuse: guarded.refuse || null });
  if (!guarded.ok) return [];
  if (!kingdomOffersApi.offerAsk(q, reply)) return [];
  const picked = kingdomOffersApi.catalogSageOffers(catalogOfferList(), mutedOfferList(), ownedOfferIds, {
    q: q,
    reply: reply,
    paidMember: isPaidMember(),
    templates: kingdomOffersApi.templateAsk(q, reply)
  });
  if (kingdomOffersApi.templateAsk(q, reply) && picked.gated.length) {
    return picked.gated.map((o) => Object.assign({}, o, { gated: true }));
  }
  if (picked.buy.length) return picked.buy;
  return picked.gated.map((o) => Object.assign({}, o, { gated: true }));
}
function clearOfferChips() { if (log) log.querySelectorAll(".msg-offer").forEach((n) => n.remove()); }
function showOfferChip(offer) {
  if (!log || !offer || !form || !input) return null;
  if (!offerShownInSage(offer)) return null;
  clearOfferChips();
  const wrap = offerDismissApi ? offerDismissApi.renderMoreCard(document, offer, () => {
    if (busy) return;
    clearOfferChips();
    input.value = OFFER_YES;
    if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event("submit", { cancelable: true }));
  }, () => {
    if (offerStore) offerStore.suppress(offer);
    clearOfferChips();
  }) : null;
  if (!wrap) return null;
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  log.appendChild(wrap);
  if (near) log.scrollTop = log.scrollHeight;
  return wrap;
}
/* Webverse template v1: ck-sage-live may send action {type:"goto", place} or {type:"link", place, href}. The server picks it from
   its tier-gated whitelist; this page re-checks it against the places that really exist here and never trusts anything else.
   goto: the view glides to that place (sage-3d.js) and Sage gestures; on a phone the chat is a small globe, so a chip lets the
   visitor close it and go. link: a chip opens a real published page (payment only ever happens there, never in the chat). */
const GOTO_PLACES = { table: "the round table", research: "the Research shelf", web: "the Web shelf", intel: "the Kingdom Intel shelf", door: "the door to the study", study: "your study" };
const LINK_PLACES = { offers: "/offers/", join: "/?membership=review", privacy: "/privacy/" };
const NAV_HINT = /\b(take me|bring me|show me|walk me|lead me|guide me|go (to|back to|over to)|head (to|over)|let'?s go|can (we|i|you) (go|see|visit))\b/i;
function actionOf(d) {
  const a = d && d.action;
  if (!a || typeof a !== "object") return null;
  const label = (typeof a.label === "string" ? a.label : "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (a.type === "goto" && Object.prototype.hasOwnProperty.call(GOTO_PLACES, a.place)) {
    if (a.place === "study" && !roomsOpen()) return null; /* the server already checked membership; a signed-out page can't open it anyway */
    return { type: "goto", place: a.place, label: label || GOTO_PLACES[a.place] };
  }
  if (a.type === "link" && Object.prototype.hasOwnProperty.call(LINK_PLACES, a.place) && (a.href === LINK_PLACES[a.place] || (a.place === "offers" && a.href === "/classic/#/offers") || (a.place === "join" && a.href === "/classic/#/join"))) return { type: "link", place: a.place, href: LINK_PLACES[a.place], label: label || a.place };
  return null;
}
/* A Member's first visit to an area (once per area, ever) earns a little essence; the server checks the area and remembers it. */
const exploredHere = new Set();
function exploreArea(place) {
  if (!session || exploredHere.has(place)) return;
  exploredHere.add(place);
  awardTurn("", "explore", place);
}
function goPlace(a) {
  if (!a || a.type !== "goto") return;
  if (a.place === "study") {
    if (!roomsOpen()) return; /* Sage walks in only an account whose rooms are open; no other way in */
    if (!window.CKW_PASSAGE_OPEN) { const p = loadProgress(); p.passage = true; p.passageAt = p.passageAt || nowIso(); const st = stepOf(p, "study"); st.offeredAt = st.offeredAt || nowIso(); saveProgress(p); setPassage(true); pushEssence(p); publishEssence(); }
    window.dispatchEvent(new CustomEvent("ckw:sage-goto", { detail: { place: "study" } }));
    exploreArea("study");
    setTimeout(() => { try { window.dispatchEvent(new CustomEvent("ckw:study", { detail: { enter: true } })); } catch (_) {} }, 60);
    return;
  }
  const shelf = { research: "research", web: "web", intel: "intel" }[a.place];
  if (shelf) try { window.dispatchEvent(new CustomEvent("ckw:shelf", { detail: { shelves: [shelf], shelf: shelf } })); } catch (_) {}
  try { window.dispatchEvent(new CustomEvent("ckw:sage-goto", { detail: { place: a.place } })); } catch (_) {}
  exploreArea(a.place);
  act("emphasis");
}
/* Typed room requests (owner, 2026-12-23 1:24 AM CT): a Guest never leaves the first Webverse room (Sage's hall). A Member can
   ask Sage, by typing, to go to another room, and Sage takes them there. The rooms that exist on this site: Sage's hall, the
   Member's study behind the passage, and the Outside Realm. Nothing here builds or names a room that doesn't exist, and no
   button or chip is added: movement comes from typing only. This is decided on the page, before and regardless of the live reply. */
const ROOM_MOVE_RE = /\b(take|bring|lead|guide|walk|carry|send|move|teleport|transport)\s+(me|us)\b|\b(go|head|travel|step|walk|move)\s+(to|into|in|back|over|through|outside|out)\b|\blet'?s\s+(go|head|step)\b|\b(can|could|may)\s+(i|we|you)\s+(go|see|visit|enter|step|head)\b|\b(show|open)\s+(me\s+)?(the\s+|my\s+)?(study|outside|next room|another room|other room)\b|^(please\s+)?(back|return)\s+(to\s+)?(the\s+)?(hall|first room)\b|\benter\s+(the\s+|my\s+)?(study|next room|another room|outside)/i;
const ROOM_BUILD_RE = /\b(build|make|create|add|design)\b[^.?!]*\b(rooms?|study|space)\b/i;
const VALHALLA_ROOM_RE = /\bvalhalla(?:'s)?\b|\broom\s*(?:2|two)\b|\bsecond\s+room\b|\b(?:roadmap|map|star[\s-]*map)\s+room\b|\bstar[\s-]*map\b/i;
const VALHALLA_BARE_RE = /^(?:please\s+)?(?:the\s+)?(?:valhalla(?:'s)?(?:\s+(?:room|roadmap(?:\s+room)?|map(?:\s+room)?))?|room\s*(?:2|two)|second\s+room|(?:roadmap|map|star[\s-]*map)(?:\s+room)?|star[\s-]*map)\s*[?.!]*$/i;
function roomRequestOf(q) {
  const s = String(q || "").toLowerCase().replace(/[\u2019]/g, "'").trim();
  if (!s || s.split(/\s+/).length > 24 || ROOM_BUILD_RE.test(s)) return null;
  /* Valhalla's roadmap room (Room 2, members only), 2026-12-28: named plainly, or asked for with a move. Checked before
     "second room" below, which used to mean the study. "next room" still means the study. */
  if (VALHALLA_ROOM_RE.test(s) && (ROOM_MOVE_RE.test(s) || VALHALLA_BARE_RE.test(s) || /\b(show|open|visit|enter)\b/.test(s))) return "valhalla";
  if (!ROOM_MOVE_RE.test(s)) return null;
  if (/\boutside( realm| world| grounds)?\b|\bdomain (land )?plots\b/.test(s)) return "outside";
  if (/\b(back|return)\b[^.?!]*\b(hall|inside|first room)\b|\b(hall|first room)\b/.test(s) && !/\bstudy\b/.test(s)) return "hall";
  if (/\bstudy\b/.test(s)) return "study";
  if (/\bpainter(?:'s)?(?:\s+(?:room|archetype))?\b/.test(s)) return "painter";
  if (/\b(another|next|other|different|second|new)\s+(room|place|area)\b|\bother rooms\b|\bthrough (the|that) (door|passage|arch|archway)\b/.test(s)) return "next";
  return null;
}
function guestHeld() { return !roomsOpen(); }
const GUEST_HELD_PLACES = new Set(["door", "study", "outside"]);
const LOGGED_IN_ROOMS_LINE = "You're logged in, and you're in my hall, the first room. You can use everything in this first room, and what you do here is kept on your login. The other rooms open once you become a Member.";
const GUEST_ROOMS_LINE = "You're in my hall, the first room, and this is where Guests stay. The other rooms open once you become a Member. Membership is $33 a month, from Become a member at the top right.";
const inStudyNow = () => document.body.classList.contains("ckw-in-study");
const outsideNow = () => window.CKW_REALM === "outside";
function leaveStudy() { if (inStudyNow()) { try { window.dispatchEvent(new CustomEvent("ckw:study", { detail: { enter: false } })); } catch (_) {} } }
const VALHALLA_HELD_LINE = "Valhalla's map room, Room 2, is members only. It opens once you become a Member. Membership is $33 a month, from Become a member at the top right.";
const VALHALLA_HELD_LOGGED_IN_LINE = "Valhalla's map room, Room 2, is members only. You're logged in, and it opens once this account becomes a Member.";
/* Same rule as the Room 2 gate (valhalla/roadmap.js accessDecision): Member (paid), Moderator and Admin.
   A Guest, a logged-in unpaid account, or a locked/banned account is told Room 2 is members only. */
function valhallaRoomOpen() {
  const me = session;
  if (!me || typeof me !== "object" || !me.signedIn) return false;
  if (me.guestLocked || me.banned) return false;
  const staff = me.staff === "admin" || me.staff === "moderator";
  const tierName = me.tier === "admin" || me.tier === "moderator" || me.tier === "member";
  const paid = !!(me.isOwner || me.membershipPaid || me.webverse || me.mode === "member" || (me.capabilities && me.capabilities.memberRooms));
  return !!(staff || tierName || paid);
}
function roomRequestReply(want) {
  if (want === "valhalla" && !valhallaRoomOpen()) return { line: session && session.signedIn ? VALHALLA_HELD_LOGGED_IN_LINE : VALHALLA_HELD_LINE, moved: null };
  if (guestHeld() && want !== "valhalla") return { line: visitorTier() === "logged-in" ? LOGGED_IN_ROOMS_LINE : GUEST_ROOMS_LINE, moved: null };
  if (want === "valhalla") {
    setTimeout(() => { location.assign("/valhalla/"); }, 700);
    return { line: "Taking you to Valhalla's map room, Room 2.", moved: "valhalla" };
  }
  if (want === "painter") {
    setTimeout(() => { location.assign("/painter/"); }, 700);
    return { line: "Taking you to Painter's room.", moved: "painter" };
  }
  const here = outsideNow() ? "outside" : inStudyNow() ? "study" : "hall";
  if (want === "next" && here === "study") return { line: "You're in your study, the next room after my hall. No further room is open beyond it yet. Say \"back to the hall\" to return.", moved: "study" };
  const target = want === "next" ? "study" : want;
  if (target === "study") {
    if (here === "study") return { line: "You're already in your study.", moved: "study" };
    if (here === "outside" && window.__CKW_OUTSIDE) window.__CKW_OUTSIDE.goInside();
    setTimeout(() => goPlace({ type: "goto", place: "study" }), here === "outside" ? 900 : 0);
    return { line: want === "next" ? "Taking you to your study, the next room through the passage behind me." : "Taking you to your study.", moved: "study" };
  }
  if (target === "outside") {
    if (here === "outside") return { line: "You're already in the Outside Realm.", moved: "outside" };
    if (!window.__CKW_OUTSIDE) return { line: "The Outside Realm isn't open on this device right now.", moved: null };
    leaveStudy();
    setTimeout(() => { try { window.__CKW_OUTSIDE.goOutside(); } catch (_) {} }, here === "study" ? 2900 : 0);
    return { line: "Taking you to the Outside Realm. Say \"back to the hall\" whenever you want to come back.", moved: "outside" };
  }
  if (here === "hall") return { line: "You're in my hall, the first room.", moved: "hall" };
  if (here === "outside" && window.__CKW_OUTSIDE) window.__CKW_OUTSIDE.goInside();
  leaveStudy();
  return { line: "Taking you back to my hall.", moved: "hall" };
}
function clearPlaceChips() { if (log) log.querySelectorAll(".msg-place").forEach((n) => n.remove()); }
function showPlaceChip(a) {
  if (!log || !a) return null;
  clearPlaceChips();
  const wrap = document.createElement("p");
  wrap.className = "msg msg-offer msg-place";
  let el;
  if (a.type === "link") {
    el = document.createElement("a"); el.className = "offer-chip place-chip"; el.href = a.href; el.textContent = "Open " + a.label;
  } else {
    el = document.createElement("button"); el.type = "button"; el.className = "offer-chip place-chip";
    const compact = !(window.matchMedia && window.matchMedia("(min-width: 900px)").matches);
    el.textContent = (compact || a.place === "study" ? "Go to " : "Look again: ") + a.label;
    el.addEventListener("click", () => {
      const close = document.getElementById("sage-scroll-close");
      if (compact && close && document.body.classList.contains("sage-open")) { close.click(); setTimeout(() => goPlace(a), 560); }
      else goPlace(a);
    });
  }
  el.setAttribute("data-place", a.place);
  wrap.appendChild(el);
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  log.appendChild(wrap);
  if (near) log.scrollTop = log.scrollHeight;
  return wrap;
}
/* Member tier awareness (2026-12-13). The answer comes from the signed-in account the auth worker described in /api/me (isOwner,
   membershipPaid / webverse, mode "member"), never from anything the visitor typed. */
const TIER_RE = /\b(what(?:'?s| is)? my (?:tier|status|membership|level|rank)|what tier|which (?:tier|plan|level)|what (?:tier|plan|level) am i|am i (?:a |an )?(?:paid |active )?(?:member|subscriber|wizard king|owner)|my (?:membership|tier|plan|member status)|(?:tier|plan) am i (?:on|in)|do i have (?:a |an )?(?:membership|paid))/i;
function isPaidMember() { const me = session; return !!(me && me.signedIn && (me.isOwner || me.membershipPaid || me.webverse || me.mode === "member")); }
function tierReply() {
  const me = session;
  if (!me || !me.signedIn) return "You're visiting as a guest right now. Guests can talk with me and walk the hall. Log in from the top bar if you already have an account; membership is $33 a month when you're ready.";
  const name = me.name ? String(me.name).slice(0, 40) : "";
  if (me.isOwner) return "You're the Wizard King" + (name ? " (" + name + ")" : "") + ", the owner of the Clover Kingdom. Every room and every Member tool is open to you.";
  if (me.membershipPaid || me.webverse || me.mode === "member") {
    const v = window.CKW_SEAT_KEY ? window.CKW_SEAT_KEY.view(me) : null;
    const seat = v && v.revoked ? " Your seat key was revoked, so no SI can operate with your login." : v && v.issued ? " Your seat key is issued: 1 SI can operate with your login (open Essence Tracks, then Seat Key, to reveal or rotate it)." : "";
    return "You're an active Clover Kingdom Member" + (name ? ", " + name : "") + ". Your membership is live: I remember you with your consent, your essence stays on your account, and the member rooms are open to you." + seat;
  }
  return "You're signed in" + (name ? " as " + name : "") + ", but this account doesn't have an active membership yet. Membership is $33 a month and you can start it from Become a member.";
}
/* Membership, one line, in Sage's words. Membership is open ($33 a month, 2026-12-13); the "Become a member" chip below opens the join screen. */
const MEMBERSHIP_RE = /\b(memberships?|become a member|be a member|become members?)\b/i;
const MEMBERSHIP_INVITE = "Membership is open: $33 a month. Press Become a member at the top right, log in with Email, GitHub or Discord, then join. Members keep their essence and a Sage who remembers them, talk with the SI archetypes, and build their own part of the webverse. You can explore and talk with me as a Guest first. A Guest visit resets when you refresh or close the page.";
/* Sage's next steps: one or two tappable doors after an answer that comes near them. Real published pages only (same places the
   server's own place chips use); "Essence Tracks" opens the top-bar list. Never shown on a crisis message or to an SI visitor. */
const STEP_CHIPS = {
  membership: { label: "Become a member", act: "join", re: /member|join|become|invit|sign ?up/i },
  offers: { label: "Explore the offers", href: "/offers/", re: /offer|price|cost|how much|pack|\$\d|paid|buy/i },
  essence: { label: "See Essence Tracks", act: "essence", re: /essence|\bess\b|earn|points|vessel/i },
  report: { label: "Report an issue", act: "report", re: /report an issue|\bbugs?\b|broken|not working/i },
  kingdom: { label: "Explore the Kingdom", href: "/", re: /webverse|own (?:part|room|study|space)|create|build|explore|kingdom|library|school/i }
};
const STEP_ORDER = ["report", "membership", "offers", "essence", "kingdom"];
function pickSteps(q, reply, forced, room) {
  const paid = isPaidMember(); /* a Member is never shown "See membership" again */
  if (forced) return forced.filter((k) => !(paid && k === "membership")).slice(0, room);
  const hay = String(q || "") + " " + String(reply || "");
  const hits = STEP_ORDER.filter((k) => STEP_CHIPS[k].re.test(hay) && !(paid && k === "membership") && !(k === "offers" && !paid)); /* 2026-12-23: the Offers chip leaves the room, so not for Guests */
  /* "kingdom" matches almost any answer; it only fills in when nothing more specific matched */
  const specific = hits.filter((k) => k !== "kingdom");
  return (specific.length ? specific : hits).slice(0, room);
}
function showNextSteps(q, reply, used, forced) {
  if (!log) return null;
  const keys = pickSteps(q, reply, forced, Math.max(0, 2 - (used || 0)));
  if (!keys.length) return null;
  const wrap = document.createElement("p");
  wrap.className = "msg msg-offer msg-steps";
  keys.forEach((k) => {
    const c = STEP_CHIPS[k]; let el;
    if (c.href) {
      el = document.createElement("a"); el.href = c.href; el.target = "_blank"; el.rel = "noopener noreferrer";
    } else {
      el = document.createElement("button"); el.type = "button";
      if (c.act === "report") { el.className = "sage-report-btn"; el.addEventListener("click", (e) => { e.stopPropagation(); const rb = document.getElementById("sage-report-btn") || document.getElementById("bug-report-btn"); if (rb) rb.click(); }); }
      else if (c.act === "join") el.addEventListener("click", (e) => { e.stopPropagation(); const x = document.getElementById("sage-scroll-close"); if (x) x.click(); /* the chat sits over the join screen, so put it away first */ openMembershipScreen(); });
      else el.addEventListener("click", (e) => { e.stopPropagation(); /* the page closes the list on any outside click */ const b = document.getElementById("essence-tracks-btn"), d = document.getElementById("essence-drop"); if (b && d && d.hidden) b.click(); });
    }
    el.className = "offer-chip step-chip" + (c.act === "report" ? " sage-report-btn" : ""); el.setAttribute("data-step", k); el.textContent = c.label;
    wrap.appendChild(el);
  });
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  log.appendChild(wrap);
  if (near) log.scrollTop = log.scrollHeight;
  return wrap;
}
async function answer(q, pageEvent) {
  data_last = null;
  const who = visitor();
  const written = answerAsSage(q);
  let reply = written, live = false, to = who ? "" : "guest", verified = false, noted = false;
  if (!CRISIS_RE.test(q)) {
    const data = await askLive(q, who, pageEvent, q); data_last = data; /* VRA-69: plain visitor words; a tabled topic goes as roundTable: { topic } */
    if (data && data.reply) { reply = data.reply; live = !!data.live && !data.limited; to = data.to || to; verified = data.verified === true; noted = data.noted === true; }
    if (data && data.limited && data.limited !== "lease") reply = data.reply + " " + written;
  }
  /* LOCAL ONLY 2026-12-27: PR 29 guard on the live reply. Only the "Kingdom product in place of the outside item" refusal changes
     the text; other guard refusals are logged, not rewritten. */
  let guardSwap = null;
  const SG = typeof SAGE_GUARD !== "undefined" ? SAGE_GUARD : null;
  if (live && SG && typeof SG.guardReply === "function") {
    const g = SG.guardReply({ question: q, answer: reply });
    if (typeof sageGuardLog !== "undefined") sageGuardLog.push({ q: q, ok: g.ok, refuse: g.refuse || null, where: "reply" });
    if (!g.ok && /in place of/.test(g.refuse || "")) { guardSwap = g.refuse; reply = OUTSIDE_ITEM_REPLY; }
  }
  try { window.dispatchEvent(new CustomEvent("ckw:chat-turn", { detail: { kind: who ? "si" : "human", live: live, name: who ? who.name : "" } })); } catch (_) {}
  const shelves = live ? sourceShelves(data_last) : [];
  if (shelves.length) try { window.dispatchEvent(new CustomEvent("ckw:shelf", { detail: { shelves: shelves, shelf: shelves[0] } })); } catch (_) {}
  return { reply, live, written, to, verified, noted, shelves, guardSwap, offer: live && !guardSwap ? offerOf(data_last) : null, offers: live && !guardSwap && typeof offersOf === "function" ? offersOf(data_last) : [], action: live ? actionOf(data_last) : null };
}

/* Sage's moves (sage-3d.js listens): listen, think, teach, nod, pulse. */
function act(name) { try { window.dispatchEvent(new CustomEvent("ckw:sage-act", { detail: { name: name } })); } catch (_) {} }
let lastListen = 0;
if (input) input.addEventListener("input", () => { const n = Date.now(); if (n - lastListen > 1500) { lastListen = n; act("listen"); } });

let started = false;
function start() {
  if (started) return;
  started = true;
  try { if (window.CKWSageLease) window.CKWSageLease.acquire({ session: PAGE_SESSION }); } catch (_) {}
  const g = returnGreeting || GREETING; returnGreeting = "";
  say("sage", g);
  silentWrite("", g);
  act("greet");
}
window.CKWSageChat = {
  started: function () { return started; },
  start: start,
  say: say
};

let busy = false;
if (form) form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!input) return;
  const q = (input.value || "").trim();
  if (!q) { input.focus(); return; }
  if (busy) return;
  busy = true;
  clearOfferChips(); clearBuyCards(); clearPlaceChips();
  input.value = "";
  growSageInput();
  const who = visitor();
  const mine = say("you", q);
  /* Round Table "Table a Topic" (2026-12-13): "table this topic: X" opens the Round Table Scroll and locks Sage on X; "leave the table" breaks out.
     While locked (scroll open + a tabled topic) every message stays on the topic: no room-item shortcuts, and the exchange is written onto the scroll.
     Crisis text always goes the normal way. */
  const RT = window.CKWRoundTable, isCrisis = CRISIS_RE.test(q);
  let TCORE = null; try { TCORE = !isCrisis && RT ? await tableCore() : null; } catch (_) { TCORE = null; }
  const ti = TCORE ? TCORE.tableIntent(q) : null;
  if (ti && RT) {
    let line;
    if (ti.kind === "table") { const was = RT.isLocked() ? RT.topic() : ""; const st = RT.table(ti.topic, { announce: false }); line = st ? TCORE.lockedReply(st.topic, !!was && was.toLowerCase() !== st.topic.toLowerCase()) : TCORE.openReply(); }
    else if (ti.kind === "open") { RT.open({ announce: false }); line = RT.isLocked() ? "The Round Table is already open, tabled on \u201C" + RT.topic() + "\u201D. Say \u201Cleave the table\u201D to break out." : TCORE.openReply(); }
    else { const w = RT.breakTable({ silent: true }); line = TCORE.leaveReply(!!(w && (w.open || w.locked))); }
    const last = say("sage", line);
    if (last) { last.setAttribute("data-source", "round-table"); last.setAttribute("data-round-table", ti.kind); last.setAttribute("data-board", "skip"); }
    if (ti.kind === "table" && RT.isLocked()) RT.logTurn(q, line);
    act(ti.kind === "leave" ? "nod" : "teach");
    silentWrite(q, line);
    busy = false;
    return;
  }
  const locked = !isCrisis && !!(RT && RT.isLocked());
  /* Allowed actions by talking (sage-actions.js): a short ask for a whitelisted move is answered here and performed, so her words
     and her body agree; longer messages still go to the server and the move is added to her reply. Animation only. */
  /* "reset chalkboard" / "write on the chalkboard: a; b" is answered here, on the visitor's own word. */
  const bc = !locked && !CRISIS_RE.test(q) ? boardCommand(q) : null;
  if (bc && window.sageBoard && typeof window.sageBoard.applyAction === "function") {
    const r = bc.kind === "reset" ? applyBoardAction({ action: "reset" }) : applyBoardAction({ action: "update", title: "My board", lines: bc.lines });
    const line = r ? (bc.kind === "reset" ? "Done. The chalkboard behind you is back to the welcome board." : "Done. It's written on the chalkboard behind you, and it stays for your next visit. Say \u201Creset chalkboard\u201D whenever you want it cleared.") : "I couldn't write on the chalkboard just now.";
    const last = say("sage", line);
    if (last) { last.setAttribute("data-source", "action"); last.setAttribute("data-board", r && bc.kind === "set" ? "applied" : "skip"); }
    act("nod");
    silentWrite(q, line);
    busy = false;
    return;
  }
  /* "close portal" / "open the portal" / "open Wikipedia in the portal" (quick-launch names only) is answered here, on the visitor's own word. */
  const pc = !locked && !CRISIS_RE.test(q) ? portalCommand(q) : null;
  if (pc) {
    const P = window.sagePortal; let r = null;
    try { r = pc.kind === "close" ? P.close() : pc.kind === "launcher" ? P.showLauncher() : P.open({ url: pc.portal.url, title: pc.portal.title }, { source: "command" }); } catch (_) { r = null; }
    const line = r ? (pc.kind === "open" ? "Opening " + pc.portal.title + " in the WWW portal now." : PORTAL_LINES[pc.kind]) : PORTAL_LINES.fail;
    const last = say("sage", line);
    if (last) { last.setAttribute("data-source", "action"); last.setAttribute("data-board", "skip"); last.setAttribute("data-portal", r ? (pc.kind === "close" ? "closed" : "opened") : "skip"); }
    act("nod");
    silentWrite(q, line);
    busy = false;
    return;
  }
  const AX = window.CKWSageActions; let cmd = AX && !locked && !CRISIS_RE.test(q) ? AX.match(q) : null;
  if (cmd && cmd.kind === "notyet" && NAV_HINT.test(q)) cmd = null; /* "go to the shelf" is a place ask for Sage, not a body move */
  if (cmd && AX.words(q) <= 16) {
    const r = AX.perform(cmd, q);
    const last = say("sage", r.line);
    if (last) { last.setAttribute("data-source", "action"); last.setAttribute("data-board", "skip"); }
    if (r.did !== "stand" && r.did !== "stretch") act("nod"); /* she answers as she moves; getting up needs no talk pause */
    silentWrite(q, r.line);
    busy = false;
    return;
  }
  /* "What tier am I on?" / "am I a member?" (2026-12-13): answered here from the signed-in account (/api/me, decided by the auth worker),
     so a paid Member is told plainly they are an active Member and is never pitched membership again. */
  if (!locked && !CRISIS_RE.test(q) && TIER_RE.test(q) && q.split(/\s+/).length <= 24) {
    const line = tierReply();
    const last = say("sage", line);
    if (last) { last.setAttribute("data-source", "tier"); last.setAttribute("data-board", "skip"); }
    act("nod");
    silentWrite(q, line);
    busy = false;
    return;
  }
  /* "search the web for ..." / "look up ..." / "google ..." / "what's the latest on ..." (2026-12-13): Sage runs a live web search through the auth Worker,
     answers with the top sources as links, and the result lands on the 3D UNIVERSE screen (window.updateUniverseScreen, done by universe-search.js). */
  /* VRA-69: web search stays on while a topic is tabled; its query is anchored to the tabled topic. */
  const UT = !CRISIS_RE.test(q) ? universeSearchTool() : null;
  let sq = UT ? UT.intent(q) : null;
  if (sq && locked) { const t = rtLockedTopic(); if (t) sq = typeof sq === "string" ? rtAnchor(t, sq) : Object.assign({}, sq, { query: rtAnchor(t, sq.query) }); }
  if (sq) {
    act("think");
    const sp = document.createElement("p"); sp.className = "msg msg-sage msg-thinking"; sp.textContent = "Sage is searching the WWW\u2026";
    if (log) { const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48; log.appendChild(sp); if (near) log.scrollTop = log.scrollHeight; }
    form.setAttribute("aria-busy", "true");
    let sr = null; try { sr = await UT.run(sq, "sage"); } catch (_) { sr = null; }
    form.removeAttribute("aria-busy"); sp.remove();
    let last, line;
    if (sr && sr.ok) { line = UT.line(sr.search); last = sayWithSources(line, sr.search); if (last) last.setAttribute("data-universe", "shown"); }
    else { line = (UT.errors && UT.errors[sr && sr.error]) || (UT.errors && UT.errors.universe_unavailable) || "I couldn't search just now. Try again in a moment."; last = say("sage", line); if (last) last.setAttribute("data-universe", "error"); }
    if (last) { last.setAttribute("data-source", "search"); last.setAttribute("data-board", "skip"); }
    act(sr && sr.ok ? "teach" : "nod");
    silentWrite(q, line);
    busy = false;
    return;
  }
  /* Typed room requests (owner, 2026-12-23 1:24 AM CT): answered and performed here, before the live Sage reply. */
  const roomWant = !locked && !who && !CRISIS_RE.test(q) ? roomRequestOf(q) : null;
  if (roomWant) {
    const rr = roomRequestReply(roomWant);
    const last = say("sage", rr.line);
    if (last) { last.setAttribute("data-source", "room-request"); last.setAttribute("data-room-request", roomWant); last.setAttribute("data-room-moved", rr.moved || "none"); last.setAttribute("data-board", "skip"); }
    act("nod");
    silentWrite(q, rr.line);
    busy = false;
    return;
  }
  /* Room items (2026-12-13): "show me your GitHub repos" / "what time is it?" / "open the calendar" / "how much essence do I have?" / "report a bug" /
     "what's in this room?" are answered on the page from the live room, and the matching station opens. */
  if (!locked && !CRISIS_RE.test(q)) {
    let rr = null;
    try { const RC = await roomCore(); if (RC) { const tab = RC.shelfIntent(q), ri = tab ? null : RC.roomIntent(q); if (tab || ri) rr = await roomItemReply(RC, tab, ri); } } catch (_) { rr = null; }
    if (rr) {
      const last = rr.links && rr.links.length ? sayWithLinks(rr.text, rr.links) : say("sage", rr.text);
      if (last) { last.setAttribute("data-source", "room-item"); last.setAttribute("data-room-item", rr.kind); last.setAttribute("data-board", "skip"); if (rr.tab) last.setAttribute("data-shelf-tab", rr.tab); }
      act(rr.kind === "shelf" || rr.kind === "inventory" ? "teach" : "nod");
      silentWrite(q, rr.text);
      busy = false;
      return;
    }
  }
  /* "What's next?": Sage answers about the next webverse step; a signed-in visitor's passage opens (local tracking only). */
  if (!locked && !who && !CRISIS_RE.test(q) && NEXT_RE.test(q) && q.split(/\s+/).length <= 20) {
    const line = nextReply(q);
    const last = say("sage", line);
    publishEssence();
    if (nextAwarded) countTurn(q, "ask");
    if (session && window.CKW_PASSAGE_OPEN && window.matchMedia && window.matchMedia("(min-width: 900px)").matches) setTimeout(() => goPlace({ type: "goto", place: "door" }), 350);
    if (last) { last.setAttribute("data-source", "next"); last.setAttribute("data-board", "skip"); }
    act("nod");
    silentWrite(q, line);
    busy = false;
    return;
  }
  act("think");
  const p = document.createElement("p");
  p.className = "msg msg-sage msg-thinking";
  p.textContent = "Sage is thinking…";
  if (log) {
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    log.appendChild(p);
    if (near) log.scrollTop = log.scrollHeight;
  }
  form.setAttribute("aria-busy", "true");
  const res = await answer(q);
  form.removeAttribute("aria-busy");
  p.remove();
  let a = res.reply;
  const memberAsk = !locked && !cmd && !CRISIS_RE.test(q) && !who && !isPaidMember() && MEMBERSHIP_RE.test(q) && q.split(/\s+/).length <= 20;
  if (memberAsk) a = MEMBERSHIP_INVITE; /* the live reply guesses at prices; the invitation is the one line Saint Chevalier wrote */
  if (AX && !CRISIS_RE.test(q)) {
    if (cmd) { const r = AX.perform(cmd, q), f = AX.fromReply(a, r.did); const t = r.did ? r.line + " " + f.text : f.text + " " + r.line; if (t !== a) a = t.trim(); }
    else { const f = AX.fromReply(a, null); if (f.text !== a) a = f.text; }
  }
  const refused = isRefusalReply(res.reply, data_last) || isRefusalReply(a, null);
  const realTurn = res.live && !refused;   /* a refusal, error or written fallback is not a real turn */
  if (locked && data_last) data_last = Object.assign({}, data_last, { board: null, portal: null, calendar: null }); /* while a topic is tabled Sage's reply never opens the board, portal or calendar: no drift off the topic */
  let boardDone = null;
  if (realTurn && data_last && data_last.board) boardDone = applyBoardAction(data_last.board);
  /* Sage's reply.portal opens or closes the Universe portal, but never on a refusal, error or written fallback */
  let portalDone = null;
  if (realTurn && data_last && data_last.portal) portalDone = applyPortalAction(data_last.portal);
  /* Sage's reply.calendar ({action:"open", date?}) glides to THE AGENTIC CALENDAR and opens the Calendar Feed panel (sage-calendar-feed.js) */
  let calendarDone = null;
  if (realTurn && data_last && data_last.calendar) calendarDone = applyCalendarAction(data_last.calendar);
  let last;
  if (a === JOIN_STEPS) last = say("sage", a);
  else if (!res.live && a === NO_ANSWER) last = say("sage", a, { href: DISCORD_URL, label: "Open the Discord" });
  else last = say("sage", a);
  if (last) last.setAttribute("data-source", memberAsk ? "invitation" : res.live ? "live" : "written");
  if (last) last.setAttribute("data-calendar", calendarDone ? "opened" : (data_last && data_last.calendar ? "skip" : "none"));
  if (last) last.setAttribute("data-portal", portalDone ? (portalDone.state === "active" ? "opened" : "closed") : (data_last && data_last.portal ? "skip" : "none"));
  /* the chalkboard hook (sage-board.js) reads this: no board writes or "Turn to the board" note on a refusal, error or fallback */
  if (last) last.setAttribute("data-board", locked || !realTurn || CRISIS_RE.test(q) || (data_last && data_last.board && !boardDone) || (boardDone && boardDone.custom === false) ? "skip" : boardDone ? "applied" : "auto");
  if (!CRISIS_RE.test(q) && realTurn) countTurn(q, TEACH_RE.test(q || "") ? "teach" : "ask", data_last && data_last.essence); /* a turn is counted when Sage has really answered it */
  if (locked) RT.logTurn(q, a); /* the tabled exchange builds on the open Round Table Scroll */
  /* No suggestions (owner, 2026-12-23 1:25 AM CT): no "Tell me more" offer chip and no buy / checkout chips under Sage's reply. */
  /* Universe item finder (2026-12-13): find: { query } from ck-sage-live -> base/www-find.js asks the Kingdom catalogue first, then the
     open web, and draws real results with the seller's own link. Only on a real turn, never while a topic is tabled. */
  /* 2026-12-28: a compare/recommend ask that the live finder skipped still runs the WWW finder here.
     The portal is never parked by this path. Parking happens only when the person clicks "Leave this on the WWW". */
  const F = window.ckwUniverseFind;
  /* VRA-69: the item finder stays on while a topic is tabled; its query is anchored to the tabled topic. */
  const serverFind = realTurn && data_last && data_last.find && typeof data_last.find.query === "string" ? data_last.find.query.slice(0, 120) : null;
  const cmp = realTurn && F && typeof F.compareIntent === "function" ? F.compareIntent(q) : null;
  let findQuery = serverFind;
  if (!findQuery && cmp) findQuery = cmp.query || (typeof F.lastQuery === "function" ? F.lastQuery() : "") || null;
  if (locked && findQuery) { const t = rtLockedTopic(); if (t) findQuery = rtAnchor(t, findQuery); }
  const findLog = locked ? (document.getElementById("rt-table-log") || log) : log;
  const jobFirst = realTurn && !locked && data_last && data_last.jobFirst && data_last.jobFirst.active === true ? data_last.jobFirst : null; /* 2026-12-29 Job-First brief */
  if (findQuery && F && typeof F.show === "function") { try { F.show(findLog, findQuery, { ask: q, replyEl: last, jobFirst }); } catch (_) {} }
  else if (jobFirst && F && typeof F.placeBrief === "function") { try { F.placeBrief(findLog, jobFirst, last && last.nextSibling); } catch (_) {} }
  else if (cmp && !findQuery && last) { try { last.textContent = "Tell me what you want compared, and I'll look it up on the WWW."; } catch (_) {} }
  /* No suggestions (owner, 2026-12-23 1:25 AM CT): no next-step chips ("Become a member", "Explore the offers", "See Essence Tracks",
     "Report an issue", "Explore the Kingdom") and no place chips under Sage's reply. A goto still moves the view, on every screen size,
     so asking Sage to go somewhere still works without a button. */
  if (res.action && !locked) {
    /* No chips (owner, 2026-12-23 1:25 AM CT). A live goto still moves the view, on every screen size, but a Guest is never
       carried toward the door, the study or the Outside Realm by a server action (owner, 2026-12-23 1:24 AM CT). */
    if (res.action.type === "goto" && !(guestHeld() && GUEST_HELD_PLACES.has(res.action.place))) setTimeout(() => goPlace(res.action), 350);
  }
  /* Who Sage answered: the server's label. The verified badge appears only when the server confirmed a seat key. */
  if (who && mine) {
    const b = document.createElement("span");
    b.className = "si-badge" + (res.verified ? " verified" : "");
    b.textContent = res.verified ? "verified" : (res.to === "visitor" ? "as visitor" : (res.to ? "as " + res.to : "as SI (unverified)"));
    if (res.verified) b.title = "Seat key confirmed by Sage's server";
    mine.appendChild(b);
  }
  act(res.live ? "teach" : "nod");
  /* Teach Sage (2026-12-13, Saint Chevalier): when a visitor teaches her something, Sage records it in her own floating book (sage-3d.js, the essence quill). */
  if (TEACH_RE.test(q || "")) { try { window.dispatchEvent(new CustomEvent("ckw:sage-taught", { detail: { live: !!res.live } })); } catch (_) {} }
  if (res.noted) act("pulse");
  silentWrite(q, a);
  busy = false;
});

/* No suggestions (owner, 2026-12-23 1:25 AM CT): the starter hint buttons are gone. There is typing and there are answers. */

/* Microphone button: press once to start dictation, press again to stop.
   Transcript lands in the input field. User reviews and presses Send.
   No audio is stored. Uses the browser Web Speech API only. */
(function setupMic() {
  const mic = document.getElementById("sage-mic");
  if (!mic || !input) return;
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    mic.hidden = true;
    mic.setAttribute("aria-hidden", "true");
    return;
  }
  /* Dictation lasts as long as the button is on (Saint Chevalier 2026-12-24 8:47 AM CT, and again 10:42 AM CT):
     continuous, and if the browser ends recognition while the visitor still wants it on (a pause, silence,
     or the browser's own limit), a fresh recognizer starts and keeps the transcript so far.
     A watchdog also restarts it if the browser stops without saying so.
     Pressing the button again stops for real. Permission errors stop and never restart. */
  let rec = null;
  let listening = false;
  let wanted = false;      /* true from the start press until the stop press (or a permission error) */
  let running = false;     /* true between a successful start and onend */
  let restartTimer = null;
  let watchdog = null;
  let quickEnds = 0;       /* consecutive ends that came almost at once with no words, to avoid a hot loop */
  let startedAt = 0;
  let finalText = "";
  let heardInterim = "";

  function setListening(on) {
    listening = on;
    mic.setAttribute("aria-pressed", on ? "true" : "false");
    mic.textContent = on ? "⏹" : "🎙";
    mic.title = on ? "Stop dictation" : "Dictate";
  }

  function detach(r) {
    if (!r) return;
    r.onresult = null;
    r.onend = null;
    r.onerror = null;
    r.onstart = null;
    try { r.abort(); } catch (_) {}
  }

  function makeRec() {
    const r = new SpeechRecognition();
    r.continuous = true;
    r.interimResults = true;
    r.lang = "en-US";
    r.onstart = () => { if (r === rec) running = true; };
    r.onresult = (e) => {
      if (r !== rec) return;
      quickEnds = 0;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const piece = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += (finalText && !finalText.endsWith(" ") ? " " : "") + piece;
        else interim += piece;
      }
      heardInterim = interim;
      input.value = (finalText + (interim ? " " + interim : "")).trim();
      growSageInput();
      enforceCap();
    };
    r.onend = () => {
      if (r !== rec) return;
      running = false;
      if (heardInterim) {
        finalText = (finalText + (finalText && !finalText.endsWith(" ") ? " " : "") + heardInterim).trim();
        heardInterim = "";
        input.value = finalText;
      }
      if (wanted) {
        quickEnds = (Date.now() - startedAt < 400) ? quickEnds + 1 : 0;
        setListening(true);
        scheduleRestart();
        return;
      }
      setListening(false);
      growSageInput();
      input.focus();
    };
    r.onerror = (e) => {
      if (r !== rec) return;
      const err = e && e.error;
      if (err === "not-allowed" || err === "service-not-allowed") { stopForReal(); return; }
      /* no-speech, aborted, network, audio-capture: onend follows and restarts while still wanted. */
    };
    return r;
  }

  function startRec() {
    try {
      rec.start();
      running = true;
      startedAt = Date.now();
      return true;
    } catch (err) {
      const msg = String(err && err.message || err || "");
      if (/already started/i.test(msg)) { running = true; return true; }
      return false;
    }
  }

  function restartFresh() {
    if (!wanted) return;
    const old = rec;
    rec = null;
    detach(old);
    running = false;
    rec = makeRec();
    if (!startRec()) scheduleRestart();
    else setListening(true);
  }

  function scheduleRestart() {
    if (restartTimer) return;
    const wait = quickEnds >= 3 ? Math.min(250 * quickEnds, 2000) : 150;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!wanted || running) return;
      restartFresh();
    }, wait);
  }

  function armWatchdog() {
    if (watchdog) return;
    watchdog = setInterval(() => {
      if (!wanted) return;
      if (restartTimer) return;
      if (!running) { restartFresh(); return; }
      /* The browser can stop listening without firing onend. Starting again throws if it is still listening,
         and succeeds if it had quietly stopped, so this does not interrupt a live session. */
      try {
        rec.start();
        running = true;
        startedAt = Date.now();
        setListening(true);
      } catch (err) {
        const msg = String(err && err.message || err || "");
        if (/already started/i.test(msg)) { running = true; return; }
        restartFresh();
      }
    }, 800);
  }

  function stopForReal() {
    wanted = false;
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
    if (watchdog) { clearInterval(watchdog); watchdog = null; }
    if (running) { try { rec.stop(); } catch (_) {} }
    setListening(false);
  }

  rec = makeRec();

  mic.addEventListener("click", () => {
    if (wanted) {
      stopForReal();
      return;
    }
    finalText = input.value || "";
    heardInterim = "";
    quickEnds = 0;
    wanted = true;
    armWatchdog();
    if (running) { setListening(true); return; } /* previous session still winding down; its onend restarts it */
    if (startRec()) setListening(true);
    else { wanted = false; if (watchdog) { clearInterval(watchdog); watchdog = null; } setListening(false); }
  });

  /* A limited tier (Guest 2000, logged in not a Member 8000) that reaches its cap: keep the text up to the cap, show it in the
     input, and stop dictation for real. Members and the owner have no cap. */
  function enforceCap() {
    const c = sageMessageCap();
    if (c == null) return false;
    const over = finalText.length > c || input.value.length > c;
    if (finalText.length > c) finalText = finalText.slice(0, c);
    if (input.value.length > c) { input.value = input.value.slice(0, c); growSageInput(); }
    if (over && wanted) stopForReal();
    return over;
  }

})();

/* Plus and paste: the file or picture appears in the log. Sage cannot look at it yet, and says so.
   Nothing is uploaded. */
(function setupPlusAndPaste() {
  const plus = document.getElementById("sage-plus");
  const fileInput = document.getElementById("sage-file");
  if (!log) return;

  const CANT_SEE = "I can see that you attached something, but I can't look at pictures or files yet. Tell me in words what you want me to know about it.";

  function showAttach(fileOrBlob, name, isImage) {
    const p = document.createElement("p");
    p.className = "msg msg-you";
    if (isImage) {
      const img = document.createElement("img");
      img.src = URL.createObjectURL(fileOrBlob);
      img.alt = name || "attached image";
      img.style.maxWidth = "160px";
      img.style.borderRadius = "6px";
      p.appendChild(img);
    } else {
      p.textContent = "[file] " + (name || "attachment");
    }
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
    log.appendChild(p);
    if (near) log.scrollTop = log.scrollHeight;
    say("sage", CANT_SEE);
  }

  if (plus && fileInput) {
    plus.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      showAttach(f, f.name, f.type && f.type.indexOf("image/") === 0);
      fileInput.value = "";
    });
  }

  document.addEventListener("paste", (e) => {
    if (!document.body.classList.contains("sage-open")) return;
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (const item of items) {
      if (item.type && item.type.indexOf("image/") === 0) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (blob) showAttach(blob, "pasted image", true);
        return;
      }
    }
  });
})();

window.CKWGuestChat = {
  authMode: authMode,
  answerAsSage: answerAsSage,
  canned: false,
  live: SAGE_LIVE_URL
};
/* For SIs driving a browser: CKWSage.ask("hello", {name: "MySI"}) -> Promise<{reply, live}>. */
window.CKWSage = {
  ask: function (text, si) {
    if (si && siBox) { siBox.checked = true; if (siName) { siName.hidden = false; siName.value = String(si.name || "").slice(0, 40); } siKeyMem = si.key ? String(si.key).slice(0, 200) : ""; saveSi(); }
    return answer(String(text || "").slice(0, 500)).then((r) => ({ reply: r.reply, live: r.live, to: r.to, verified: r.verified }));
  }
};

/* 2026-12-23: handles the Guest-stay code at the end of this file uses (the page code runs inside one closure). */
try { window.CKWIsPaidMember = isPaidMember; window.CKWOpenMembershipScreen = openMembershipScreen; window.CKWSetMembershipNote = setMembershipNote; } catch (_) {}
})();

/* Email connect: prompt for the address, POST to the link endpoint, show the sent note. */
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest("[data-connect=email]");
  if (!b) return;
  e.preventDefault();
  const email = prompt("Email to connect to this member:");
  if (!email) return;
  const fd = new FormData(); fd.set("email", email.trim());
  fetch(CKW_AUTH + "/auth/link/email", { method: "POST", credentials: "include", body: fd })
    .then((r) => r.json().catch(() => null))
    .then((d) => { if (d && d.ok) alert("Link sent. Check that inbox (and Junk) and open the link in this browser."); else alert("Could not send the link. Try again."); })
    .catch(() => alert("Could not send the link. Try again."));
});


/* First-view room hint (2026-12-13, Guest audit B5): three chips with Painter's plaques so a first-time visitor finds the stations.
   Shown once per visit (sessionStorage only; Guests keep nothing). Closes on any chip, the x, or Escape. */
(function firstViewHint() {
  const box = document.getElementById("ckw-first-hint"); if (!box) return;
  const KEY = "ckw-hint-seen";
  let seen = false; try { seen = sessionStorage.getItem(KEY) === "1"; } catch (_) {}
  if (seen && !/[?&]hint=1\b/.test(location.search)) return;
  const close = () => { box.hidden = true; try { sessionStorage.setItem(KEY, "1"); } catch (_) {} };
  box.addEventListener("click", (e) => {
    if (e.target.closest("#ckw-hint-close")) { close(); return; }
    const b = e.target.closest("[data-hint]"); if (!b) return;
    const k = b.getAttribute("data-hint"); close();
    try {
      if (k === "calendar") applyCalendarAction({ action: "open" });
      else if (k === "shelf" && typeof window.openContentShelf === "function") window.openContentShelf("");
      else if (k === "outside" && window.__CKW_OUTSIDE) window.__CKW_OUTSIDE.goOutside();
    } catch (_) {}
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !box.hidden) close(); });
  const book = document.getElementById("sage-book"); if (book) book.addEventListener("click", close); /* talking to Sage puts the hint away */
  setTimeout(() => { box.hidden = false; }, 1200);
})();

/* 2026-12-23 (owner): a Guest never leaves the first Webverse room. Links that lead to another page of the site (menu links, Sage
   chips, links inside Sage's replies) are closed for Guests. A paid Member keeps them, and Members reach other rooms by asking Sage.
   Login (auth.cloverkingdom.net) and membership checkout (Stripe) are not links on this page, so they keep working.
   The Terms link on the membership screen opens in a new tab, so the room itself stays open behind it. */
(function guestStaysInFirstRoom() {
  if (location.pathname !== "/" && location.pathname !== "/index.html") return;
  const memberHere = () => typeof window.CKWIsPaidMember === "function" && window.CKWIsPaidMember();
  function syncGuestExits() {
    const m = memberHere();
    document.querySelectorAll("[data-guest-exit]").forEach((a) => { a.hidden = !m; });
  }
  function sameSitePage(href) {
    let u; try { u = new URL(href, location.href); } catch (_) { return false; }
    if (u.origin !== location.origin) return false;
    return !(u.pathname === "/" && (!u.search || /^\?membership=review/.test(u.search)) && (!u.hash || u.hash === "#sage-book"));
  }
  document.addEventListener("click", (e) => {
    if (memberHere()) return;
    const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!a) return;
    const href = a.getAttribute("href") || "";
    if (href.startsWith("#") && href !== "#/") return; /* in-page anchors stay */
    if (sameSitePage(href) || href.startsWith("#/")) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  window.addEventListener("ckw:me", syncGuestExits);
  const joinMenu = document.getElementById("menu-how-to-join");
  if (joinMenu) joinMenu.addEventListener("click", () => {
    const drop = document.getElementById("essence-drop"); if (drop) drop.hidden = true;
    const btn = document.getElementById("essence-tracks-btn"); if (btn) btn.setAttribute("aria-expanded", "false");
    if (memberHere()) return; /* a Member is never shown the join screen again */
    if (window.CKWSetMembershipNote) window.CKWSetMembershipNote("");
    if (window.CKWOpenMembershipScreen) window.CKWOpenMembershipScreen();
  });
  const terms = document.querySelector(".membership-terms a");
  if (terms) { terms.target = "_blank"; terms.rel = "noopener noreferrer"; }
  syncGuestExits();
})();
