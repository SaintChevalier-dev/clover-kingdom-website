/* ROUND TABLE SCROLL (2026-12-13): "Table a Topic" focus lock. A visitor tables a topic and Sage stays locked on it with them, with the
   Round Table Scroll open beside the chat, until they break from the table (button, Escape, closing the scroll, "leave the table", or
   closing the chat). The scroll never covers the chat box: on wide screens it docks on the left half, on a phone it sits inline at the top
   of the chat. Opens from anywhere in the room: sage-3d.js fires "ckw:round-table-click" when the 3D round table is tapped (no walking up).
     window.openRoundTable(topic?)
     window.CKWRoundTable = { open(opts), table(topic, opts), breakTable(opts), logTurn(user, sage), isOpen(), isLocked(), topic(), frame(text), state() }
   Everything shown is set with textContent. The topic passes sanitizeTopic() (max 140 chars) in round-table-core.js before it is shown or sent.
   MEMBER SCROLLS (2026-12-13, D1 migration 0016): a signed-in paid Member (window.CKW_ME from base.js /api/me, decided by the auth worker) sees a
   "Saved Scrolls" strip (GET auth.cloverkingdom.net/api/round-table/scrolls); tabling a topic or finishing a tabled turn saves it (POST, cookie
   on the auth domain, member id from the session only) and shows "Saved to your Member Scroll"; tapping a saved scroll resumes its topic and
   turns and re-locks Sage on it. Guests keep the local-only scroll with one quiet line inviting them to sign in. */
import { sanitizeTopic, frameMessage, lockedReply, openReply, BADGE_OPEN, BADGE_LOCKED, NOTICE_LEFT, NOTICE_CLEARED, TOPIC_MAX } from "./round-table-core.js?v=4";

const LOG_MAX = 60;
const AUTH = "https://auth.cloverkingdom.net";
const SCROLLS_URL = AUTH + "/api/round-table/scrolls";
const SAVE_TURNS_MAX = 50, SAVE_TURNS_BYTES = 30000;
export const SAVED_NOTE = "Saved to your Member Scroll";
export const GUEST_NOTE = "Sign in as a Member to save your tabled scrolls & Essence across devices.";
const S = { open: false, locked: false, topic: "", log: [], gen: 0, turns: [], saved: [], savedLoaded: false };
const idByGen = {};
let saveChain = Promise.resolve();
let ui = null, observing = false;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function state() { return { open: S.open, locked: S.locked, topic: S.topic, turns: S.log.filter((x) => x.k === "turn").length, badge: S.locked ? BADGE_LOCKED : BADGE_OPEN }; }
function emit() { try { window.dispatchEvent(new CustomEvent("ckw:round-table", { detail: state() })); } catch (_) {} }
function narrow() { try { return !!(window.matchMedia && window.matchMedia("(max-width: 899px)").matches); } catch (_) { return false; } }
/* VRA-69 (2026-12-29): distinct Round Table workspace. While a topic is tabled (body.rt-locked) the chat pane shows #rt-table-log in the
   exact space #sage-log had: a "Tabled: <topic>" header plus that tabled topic's exchanges. #sage-log is hidden, never emptied, so clearing
   the topic brings the open-room chat back untouched. Messages base.js writes into #sage-log while locked are moved here (observer below). */
const PLACEHOLDER_OPEN = "Ask Sage something";
let tableLog = null, tableGen = -1, watchingLog = false;
function sageLogEl() { return document.getElementById("sage-log"); }
function ensureTableLog() {
  if (tableLog && tableLog.parentNode) return tableLog;
  const sageLog = sageLogEl(); if (!sageLog || !sageLog.parentNode) return null;
  const t = document.createElement("div");
  t.className = (sageLog.className || "sage-log") + " rt-table-log"; t.id = "rt-table-log"; t.hidden = true;
  t.setAttribute("role", "log"); t.setAttribute("aria-live", "polite"); t.setAttribute("aria-label", "Round Table conversation"); t.setAttribute("tabindex", "0");
  sageLog.parentNode.insertBefore(t, sageLog.nextSibling);
  tableLog = t;
  return t;
}
function headerNode(topic) { const h = el("p", "rt-table-head", "Tabled: \u201C" + topic + "\u201D"); h.setAttribute("data-rt-head", "1"); return h; }
function turnNodes(you, sage) {
  const out = [];
  if (you) { const y = el("p", "msg msg-you", you); y.setAttribute("data-rt-turn", "you"); out.push(y); }
  if (sage) { const a = el("p", "msg msg-sage", sage); a.setAttribute("data-rt-turn", "sage"); out.push(a); }
  return out;
}
function syncTableLog() {
  const t = ensureTableLog(); if (!t) return;
  const locked = S.open && S.locked;
  t.hidden = !locked;
  if (!locked) { tableGen = -1; return; }
  if (tableGen !== S.gen) {
    tableGen = S.gen;
    t.textContent = "";
    t.appendChild(headerNode(S.topic));
    /* resumed Member scrolls and topics tabled again carry their earlier exchanges */
    S.log.forEach((e) => { if (e.k === "turn") turnNodes(e.you, e.sage).forEach((n) => t.appendChild(n)); });
  } else {
    const h = t.children[0];
    if (h && h.getAttribute && h.getAttribute("data-rt-head")) h.textContent = "Tabled: \u201C" + S.topic + "\u201D";
  }
  t.scrollTop = t.scrollHeight;
  watchSageLog();
}
function watchSageLog() {
  const sageLog = sageLogEl();
  if (watchingLog || !sageLog || typeof MutationObserver === "undefined") return;
  watchingLog = true;
  new MutationObserver((muts) => {
    if (!(S.open && S.locked)) return;
    const t = ensureTableLog(); if (!t) return;
    let moved = false;
    muts.forEach((m) => Array.prototype.forEach.call(m.addedNodes || [], (n) => { if (n.parentNode === sageLog) { t.appendChild(n); moved = true; } }));
    if (moved) t.scrollTop = t.scrollHeight;
  }).observe(sageLog, { childList: true });
}
function syncPlaceholder() {
  const inp = document.getElementById("sage-input"); if (!inp || !inp.setAttribute) return;
  inp.setAttribute("placeholder", S.open && S.locked ? "At the table: " + S.topic + "\u2026" : PLACEHOLDER_OPEN);
}

function chatSay(text) {
  try { const C = window.CKWSageChat; const p = C && C.say ? C.say("sage", text) : null; if (p && p.setAttribute) { p.setAttribute("data-source", "round-table"); p.setAttribute("data-board", "skip"); } return p; } catch (_) { return null; }
}

function build() {
  if (ui) return ui;
  const root = el("aside", "rts"); root.id = "round-table-scroll"; root.hidden = true; root.setAttribute("aria-label", "Round Table Scroll");
  root.appendChild(el("div", "rts-rod"));
  /* VRA-67 (2026-12-28): one compact row. Open = topic input + Table + X. Locked = lock + tabled topic + X (X erases the topic, the bar stays open for a new one). */
  const bar = el("div", "rts-bar"); bar.id = "rts-bar";
  const head = el("div", "rts-head");
  const badge = el("p", "rts-badge", BADGE_OPEN); badge.id = "rts-badge"; badge.setAttribute("role", "status"); head.appendChild(badge);
  const x = el("button", "rts-x", "\u00d7"); x.type = "button"; x.id = "rts-close"; x.setAttribute("aria-label", "Close the Round Table Scroll and break from the table (Escape)"); head.appendChild(x);
  bar.appendChild(head);
  const title = el("h2", "rts-title", "The Round Table Scroll"); title.id = "rts-title"; root.appendChild(title);
  const form = el("form", "rts-form"); form.id = "rts-topic-form"; form.setAttribute("autocomplete", "off");
  const lab = el("label", "rts-sr", "Topic to table"); lab.setAttribute("for", "rts-topic"); form.appendChild(lab);
  const inp = el("input", "rts-input"); inp.id = "rts-topic"; inp.type = "text"; inp.maxLength = TOPIC_MAX; inp.setAttribute("placeholder", "Topic\u2026"); inp.setAttribute("aria-label", "Topic to table"); form.appendChild(inp);
  const go = el("button", "rts-go", "Table"); go.setAttribute("aria-label", "Table this topic"); go.type = "submit"; go.id = "rts-table-btn"; form.appendChild(go);
  bar.appendChild(form);
  const lock = el("div", "rts-lock"); lock.id = "rts-lock"; lock.hidden = true;
  const lockIcon = el("span", "rts-lock-icon", "🔒"); lockIcon.setAttribute("aria-hidden", "true"); lock.appendChild(lockIcon);
  bar.appendChild(lock);
  const shown = el("p", "rts-topic", ""); shown.id = "rts-topic-shown"; shown.hidden = true; bar.appendChild(shown);
  bar.appendChild(x);
  root.appendChild(bar);
  const hint = el("p", "rts-hint", ""); hint.id = "rts-hint"; hint.setAttribute("role", "status"); hint.hidden = true; root.appendChild(hint);
  const log = el("ol", "rts-log"); log.id = "rts-log"; log.setAttribute("role", "log"); log.setAttribute("aria-label", "Tabled exchanges"); root.appendChild(log);
  const saved = el("div", "rts-saved"); saved.id = "rts-saved"; saved.hidden = true; saved.setAttribute("aria-label", "Saved Scrolls");
  saved.appendChild(el("p", "rts-saved-label", "Saved Scrolls"));
  const savedList = el("ul", "rts-saved-list"); savedList.id = "rts-saved-list"; saved.appendChild(savedList);
  root.appendChild(saved);
  const savedNote = el("p", "rts-saved-note", ""); savedNote.id = "rts-saved-note"; savedNote.setAttribute("role", "status"); savedNote.hidden = true; root.appendChild(savedNote);
  const guest = el("p", "rts-guest", GUEST_NOTE); guest.id = "rts-guest"; guest.hidden = true; root.appendChild(guest);
  const brk = el("button", "rts-break", "Break from table"); brk.type = "button"; brk.id = "rts-break"; brk.hidden = true; root.appendChild(brk);
  root.appendChild(el("div", "rts-rod"));
  ui = { root, bar, badge, form, inp, go, lock, shown, hint, log, brk, x, saved, savedList, savedNote, guest };
  form.addEventListener("submit", (e) => { if (e && e.preventDefault) e.preventDefault(); const t = sanitizeTopic(inp.value); if (!t) { try { inp.focus({ preventScroll: true }); } catch (_) {} return; } /* VRA-67: blank Table just refocuses the input, no hint text */ table(t, { announce: true }); });
  brk.addEventListener("click", () => breakTable());
  x.addEventListener("click", () => { if (S.locked) clearTopic(); else breakTable(); });
  return ui;
}

function note(t) { const u = build(); u.hint.textContent = t || ""; u.hint.hidden = !t; }

/* wide: docked on the left half beside the chat; phone: inline at the top of the chat column */
function dock() {
  const u = build(), chat = document.getElementById("sage-scroll"), logEl = document.getElementById("sage-log");
  const inline = narrow() && chat && logEl && logEl.parentNode === chat;
  if (inline) { u.root.classList.add("rts-inline"); u.root.classList.remove("rts-side"); if (u.root.parentNode !== chat) chat.insertBefore(u.root, logEl); }
  else { u.root.classList.add("rts-side"); u.root.classList.remove("rts-inline"); if (u.root.parentNode !== document.body) document.body.appendChild(u.root); }
}

function render() {
  const u = build();
  u.badge.textContent = S.locked ? BADGE_LOCKED : BADGE_OPEN;
  u.root.classList.toggle("is-locked", S.locked);
  u.shown.hidden = !S.locked; u.shown.textContent = S.locked ? "Topic: " + S.topic : "";
  u.brk.hidden = !S.locked;
  u.go.textContent = "Table";
  u.form.hidden = S.locked; u.lock.hidden = !S.locked;
  u.root.classList.toggle("is-open", !S.locked);
  u.x.setAttribute("aria-label", S.locked ? "Remove the tabled topic and table a different one" : "Close the Round Table");
  u.shown.setAttribute("title", S.locked ? S.topic : "");
  u.log.textContent = "";
  S.log.forEach((e) => u.log.appendChild(entryNode(e)));
  u.log.scrollTop = u.log.scrollHeight;
  if (document.body) { document.body.classList.toggle("rt-open", S.open); document.body.classList.toggle("rt-locked", S.locked); }
  syncTableLog();
  syncPlaceholder();
  renderMember();
}

/* ---- Member Scrolls (D1) ---- */
function isMember() { const me = window.CKW_ME; return !!(me && me.signedIn && (me.isOwner || me.membershipPaid || me.webverse || me.mode === "member")); }
function fetcher() { return typeof window.fetch === "function" ? window.fetch.bind(window) : null; }
function renderMember() {
  if (!ui) return;
  const member = isMember();
  ui.guest.hidden = member || !S.open;
  ui.saved.hidden = !member || !S.open || !S.saved.length;
  ui.savedList.textContent = "";
  if (!member) { ui.savedNote.hidden = true; return; }
  S.saved.slice(0, 10).forEach((sc) => {
    const li = el("li", "rts-saved-item");
    const b = el("button", "rts-saved-btn", sc.topic); b.type = "button"; b.setAttribute("data-scroll-id", sc.id);
    const n = Array.isArray(sc.turns) ? sc.turns.length : 0;
    b.setAttribute("title", "Resume “" + sc.topic + "” (" + n + (n === 1 ? " turn" : " turns") + ")");
    if (S.locked && idByGen[S.gen] === sc.id) b.classList.add("is-current");
    b.addEventListener("click", () => resume(sc.id));
    const d = el("button", "rts-saved-del", "×"); d.type = "button"; d.setAttribute("aria-label", "Remove saved scroll " + sc.topic);
    d.addEventListener("click", (e) => { if (e && e.stopPropagation) e.stopPropagation(); removeSaved(sc.id); });
    li.appendChild(b); li.appendChild(d); ui.savedList.appendChild(li);
  });
}
function flashSaved(text) {
  if (!ui) return;
  ui.savedNote.textContent = text; ui.savedNote.hidden = !text;
}
/* GET the Member's 10 most recent scrolls (newest first) */
function loadSaved() {
  const f = fetcher();
  if (!isMember() || !f) return Promise.resolve(S.saved);
  return f(SCROLLS_URL, { credentials: "include", cache: "no-store" })
    .then((r) => (r && r.ok ? r.json() : null))
    .then((j) => { if (j && Array.isArray(j.scrolls)) { S.saved = j.scrolls; S.savedLoaded = true; } renderMember(); emitSaved(); return S.saved; })
    .catch(() => S.saved);
}
function emitSaved() { try { window.dispatchEvent(new CustomEvent("ckw:round-table-saved", { detail: { count: S.saved.length } })); } catch (_) {} }
/* the newest turns that fit the server caps (50 turns, 32 KB) */
function capTurns(turns) {
  let t = turns.slice(-SAVE_TURNS_MAX);
  while (t.length && JSON.stringify(t).length > SAVE_TURNS_BYTES) t = t.slice(1);
  return t;
}
/* POST create-or-update. Saves run one after another; each scroll (gen) keeps its own server id. */
function save(status) {
  const f = fetcher();
  if (!isMember() || !f || !S.topic) return Promise.resolve(null);
  const snap = { gen: S.gen, topic: S.topic, turns: capTurns(S.turns), status: status === "closed" ? "closed" : "open" };
  saveChain = saveChain.then(() => {
    const body = { topic: snap.topic, turns: snap.turns, status: snap.status };
    if (idByGen[snap.gen]) body.id = idByGen[snap.gen];
    return f(SCROLLS_URL, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => (r && r.ok ? r.json() : null))
      .then((j) => {
        if (!j || !j.scroll || !j.scroll.id) { if (snap.gen === S.gen && S.open) flashSaved(""); return null; }
        idByGen[snap.gen] = j.scroll.id;
        S.saved = [j.scroll].concat(S.saved.filter((x) => x.id !== j.scroll.id)).slice(0, 10);
        if (snap.gen === S.gen && S.open && snap.status === "open") flashSaved(SAVED_NOTE);
        renderMember(); emitSaved();
        return j.scroll;
      })
      .catch(() => null);
  });
  return saveChain;
}
function removeSaved(id) {
  const f = fetcher();
  if (!isMember() || !f || !id) return Promise.resolve(false);
  return f(SCROLLS_URL + "/" + encodeURIComponent(id), { method: "DELETE", credentials: "include" })
    .then((r) => !!(r && r.ok))
    .then((ok) => {
      if (ok) { S.saved = S.saved.filter((x) => x.id !== id); Object.keys(idByGen).forEach((g) => { if (idByGen[g] === id) delete idByGen[g]; }); renderMember(); emitSaved(); }
      return ok;
    })
    .catch(() => false);
}
/* resume a saved scroll: its topic and logged turns go back onto the scroll and Sage is locked on it again */
function resume(id) {
  const sc = S.saved.find((x) => x.id === id);
  if (!sc) return null;
  const t = sanitizeTopic(sc.topic);
  if (!t) return null;
  const u = build();
  if (!S.open) { ensureChat(); dock(); u.root.hidden = false; S.open = true; watch(); }
  S.gen += 1; idByGen[S.gen] = sc.id;
  S.locked = true; S.topic = t; note("");
  S.turns = (Array.isArray(sc.turns) ? sc.turns : []).filter((x) => x && typeof x === "object").map((x) => ({ user: String(x.user || "").slice(0, 600), sage: String(x.sage || "").slice(0, 900), ts: String(x.ts || "") }));
  S.log = [{ k: "topic", topic: t, first: true, resumed: true }].concat(S.turns.map((x) => ({ k: "turn", you: x.user, sage: x.sage })));
  if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
  u.inp.value = "";
  flashSaved("Resumed from your Member Scroll");
  render(); emit();
  chatSay("Resumed your Member Scroll. Tabled: “" + t + "”" + (S.turns.length ? " (" + S.turns.length + (S.turns.length === 1 ? " turn" : " turns") + " so far)" : "") + ". I'm locked on it with you; say “leave the table” to break out.");
  focusChat();
  return state();
}
function entryNode(e) {
  if (e.k === "topic") return el("li", "rts-divider", (e.resumed ? "Resumed: " : e.first ? "Tabled: " : "Topic changed: ") + e.topic);
  const li = el("li", "rts-turn");
  li.appendChild(el("p", "rts-you", "You: " + e.you)); li.appendChild(el("p", "rts-sage", "Sage: " + e.sage));
  return li;
}

function ensureChat() {
  try { if (!document.body.classList.contains("sage-open") && window.CKWSageBook && window.CKWSageBook.open) window.CKWSageBook.open(); } catch (_) {}
}
function focusChat() { try { const i = document.getElementById("sage-input"); if (i && i.focus) i.focus({ preventScroll: true }); } catch (_) {} }

/* opts: { topic?, announce? }  announce = Sage says one line in the chat (used by the 3D click and the scroll's own button) */
function open(opts) {
  const o = opts || {}; const u = build();
  const wasOpen = S.open;
  ensureChat(); dock();
  u.root.hidden = false; S.open = true;
  watch();
  loadSaved();
  if (o.topic) return table(o.topic, o);
  render(); emit();
  /* VRA-67: opening the Round Table stays quiet; the compact bar is the whole interface, no instruction paragraph in the chat log. */
  if (!S.locked && u.inp && u.inp.focus) u.inp.focus();
  return state();
}

function table(topic, opts) {
  const o = opts || {}; const t = sanitizeTopic(topic);
  if (!t) { if (!S.open) open(); note("Name a topic first, then press Table this topic."); return null; }
  const u = build();
  if (!S.open) { ensureChat(); dock(); u.root.hidden = false; S.open = true; watch(); loadSaved(); }
  const switched = S.locked && S.topic.toLowerCase() !== t.toLowerCase();
  const same = S.locked && !switched;
  S.locked = true; S.topic = t; note("");
  if (!same) { S.log.push({ k: "topic", topic: t, first: !switched && !S.log.length }); S.gen += 1; S.turns = []; }
  if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
  u.inp.value = "";
  render(); emit();
  if (o.announce) chatSay(lockedReply(t, switched));
  if (!same) save("open");
  focusChat();
  return state();
}

/* the exchange is written onto the scroll while a topic is tabled */
function logTurn(you, sage) {
  if (!S.open || !S.locked) return false;
  const y = String(you == null ? "" : you).slice(0, 600), a = String(sage == null ? "" : sage).slice(0, 900);
  S.log.push({ k: "turn", you: y, sage: a });
  if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
  S.turns.push({ user: y, sage: a, ts: new Date().toISOString() });
  if (S.turns.length > SAVE_TURNS_MAX) S.turns.splice(0, S.turns.length - SAVE_TURNS_MAX);
  render(); emit();
  save("open");
  return true;
}

/* VRA-67: the locked bar's X erases the tabled topic but keeps the Round Table open, so a different topic can be tabled right away. */
function clearTopic() {
  if (!S.open || !S.locked) return breakTable({ silent: true });
  if (isMember() && idByGen[S.gen]) save("closed");
  S.locked = false; S.topic = ""; S.log = []; S.turns = []; S.gen += 1;
  if (ui) { ui.inp.value = ""; ui.savedNote.hidden = true; }
  note(""); render(); emit();
  chatSay(NOTICE_CLEARED);
  try { if (ui && ui.inp && ui.inp.focus) ui.inp.focus({ preventScroll: true }); } catch (_) {}
  return state();
}

/* opts: { silent? }  silent = no room notice (the chat path says its own line) */
function breakTable(opts) {
  const o = opts || {};
  const was = { open: S.open, locked: S.locked, topic: S.topic };
  if (!S.open && !S.locked) return was;
  if (was.locked && isMember() && idByGen[S.gen]) save("closed");
  S.open = false; S.locked = false; S.topic = ""; S.log = []; S.turns = []; S.gen += 1;
  if (ui) { ui.root.hidden = true; ui.inp.value = ""; ui.savedNote.hidden = true; }
  note(""); render(); emit();
  if (was.locked && !o.silent) chatSay(NOTICE_LEFT);
  focusChat();
  return was;
}

function frame(text) { return S.open && S.locked ? frameMessage(S.topic, text) : null; }
/* VRA-69: the tabled topic's own turns, for the /chat history while locked (never the open-room history). */
function turns() { return S.open && S.locked ? S.turns.map((x) => ({ user: x.user, sage: x.sage })) : []; }

/* leaving the chat (or its X) while a topic is tabled breaks the table: nothing stays locked behind a closed chat */
function watch() {
  if (observing || typeof MutationObserver === "undefined" || !document.body) return;
  observing = true;
  new MutationObserver(() => { if (S.open && !document.body.classList.contains("sage-open")) breakTable({ silent: true }); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
}

document.addEventListener("keydown", (e) => {
  if (!e || e.key !== "Escape" || !S.open || e.defaultPrevented) return;
  if (document.body.classList.contains("cs-open")) return; /* the content shelf modal owns this Escape */
  breakTable();
  if (e.preventDefault) e.preventDefault();
  if (e.stopPropagation) e.stopPropagation(); /* one Escape leaves the table; the chat stays open */
}, true);
window.addEventListener("ckw:round-table-click", () => { open({ announce: true }); });
window.addEventListener("ckw:me", () => { if (!isMember()) { S.saved = []; S.savedLoaded = false; } if (S.open) { renderMember(); loadSaved(); } });
try { window.matchMedia && window.matchMedia("(max-width: 899px)").addEventListener("change", () => { if (S.open) dock(); }); } catch (_) {}

window.openRoundTable = (topic) => open(topic ? { topic: topic, announce: true } : { announce: true });
window.CKWRoundTable = { open, table, clearTopic, breakTable, logTurn, frame, turns, isOpen: () => S.open, isLocked: () => S.open && S.locked, topic: () => S.topic, state,
  loadSaved, resume, removeSaved, saved: () => S.saved.slice(), scrollId: () => idByGen[S.gen] || null, whenSaved: () => saveChain };
export { open, table, breakTable, logTurn, frame, state, loadSaved, resume, removeSaved };
