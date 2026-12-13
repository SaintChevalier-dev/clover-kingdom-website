/* ROUND TABLE SCROLL (2026-12-13): "Table a Topic" focus lock. A visitor tables a topic and Sage stays locked on it with them, with the
   Round Table Scroll open beside the chat, until they break from the table (button, Escape, closing the scroll, "leave the table", or
   closing the chat). The scroll never covers the chat box: on wide screens it docks on the left half, on a phone it sits inline at the top
   of the chat. Opens from anywhere in the room: sage-3d.js fires "ckw:round-table-click" when the 3D round table is tapped (no walking up).
     window.openRoundTable(topic?)
     window.CKWRoundTable = { open(opts), table(topic, opts), breakTable(opts), logTurn(user, sage), isOpen(), isLocked(), topic(), frame(text), state() }
   Everything shown is set with textContent. The topic passes sanitizeTopic() (max 140 chars) in round-table-core.js before it is shown or sent. */
import { sanitizeTopic, frameMessage, lockedReply, openReply, BADGE_OPEN, BADGE_LOCKED, NOTICE_LEFT, TOPIC_MAX } from "./round-table-core.js?v=1";

const LOG_MAX = 60;
const S = { open: false, locked: false, topic: "", log: [] };
let ui = null, observing = false;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function state() { return { open: S.open, locked: S.locked, topic: S.topic, turns: S.log.filter((x) => x.k === "turn").length, badge: S.locked ? BADGE_LOCKED : BADGE_OPEN }; }
function emit() { try { window.dispatchEvent(new CustomEvent("ckw:round-table", { detail: state() })); } catch (_) {} }
function narrow() { try { return !!(window.matchMedia && window.matchMedia("(max-width: 899px)").matches); } catch (_) { return false; } }
function chatSay(text) {
  try { const C = window.CKWSageChat; const p = C && C.say ? C.say("sage", text) : null; if (p && p.setAttribute) { p.setAttribute("data-source", "round-table"); p.setAttribute("data-board", "skip"); } return p; } catch (_) { return null; }
}

function build() {
  if (ui) return ui;
  const root = el("aside", "rts"); root.id = "round-table-scroll"; root.hidden = true; root.setAttribute("aria-label", "Round Table Scroll");
  root.appendChild(el("div", "rts-rod"));
  const head = el("div", "rts-head");
  const badge = el("p", "rts-badge", BADGE_OPEN); badge.id = "rts-badge"; badge.setAttribute("role", "status"); head.appendChild(badge);
  const x = el("button", "rts-x", "\u00d7"); x.type = "button"; x.id = "rts-close"; x.setAttribute("aria-label", "Close the Round Table Scroll and break from the table (Escape)"); head.appendChild(x);
  root.appendChild(head);
  const title = el("h2", "rts-title", "The Round Table Scroll"); title.id = "rts-title"; root.appendChild(title);
  const form = el("form", "rts-form"); form.id = "rts-topic-form"; form.setAttribute("autocomplete", "off");
  const lab = el("label", "rts-sr", "Topic to table"); lab.setAttribute("for", "rts-topic"); form.appendChild(lab);
  const inp = el("input", "rts-input"); inp.id = "rts-topic"; inp.type = "text"; inp.maxLength = TOPIC_MAX; inp.setAttribute("placeholder", "Name a topic to table\u2026"); form.appendChild(inp);
  const go = el("button", "rts-go", "Table this topic"); go.type = "submit"; go.id = "rts-table-btn"; form.appendChild(go);
  root.appendChild(form);
  const shown = el("p", "rts-topic", ""); shown.id = "rts-topic-shown"; shown.hidden = true; root.appendChild(shown);
  const hint = el("p", "rts-hint", ""); hint.id = "rts-hint"; hint.setAttribute("role", "status"); hint.hidden = true; root.appendChild(hint);
  const log = el("ol", "rts-log"); log.id = "rts-log"; log.setAttribute("role", "log"); log.setAttribute("aria-label", "Tabled exchanges"); root.appendChild(log);
  const brk = el("button", "rts-break", "Break from table"); brk.type = "button"; brk.id = "rts-break"; brk.hidden = true; root.appendChild(brk);
  root.appendChild(el("div", "rts-rod"));
  ui = { root, badge, form, inp, go, shown, hint, log, brk, x };
  form.addEventListener("submit", (e) => { if (e && e.preventDefault) e.preventDefault(); const t = sanitizeTopic(inp.value); if (!t) { note("Name a topic first, then press Table this topic."); return; } table(t, { announce: true }); });
  brk.addEventListener("click", () => breakTable());
  x.addEventListener("click", () => breakTable());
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
  u.go.textContent = S.locked ? "Change topic" : "Table this topic";
  u.log.textContent = "";
  S.log.forEach((e) => u.log.appendChild(entryNode(e)));
  u.log.scrollTop = u.log.scrollHeight;
  if (document.body) { document.body.classList.toggle("rt-open", S.open); document.body.classList.toggle("rt-locked", S.locked); }
}
function entryNode(e) {
  if (e.k === "topic") return el("li", "rts-divider", (e.first ? "Tabled: " : "Topic changed: ") + e.topic);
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
  if (o.topic) return table(o.topic, o);
  render(); emit();
  if (!wasOpen && o.announce) chatSay(openReply());
  if (!S.locked && u.inp && u.inp.focus) u.inp.focus();
  return state();
}

function table(topic, opts) {
  const o = opts || {}; const t = sanitizeTopic(topic);
  if (!t) { if (!S.open) open(); note("Name a topic first, then press Table this topic."); return null; }
  const u = build();
  if (!S.open) { ensureChat(); dock(); u.root.hidden = false; S.open = true; watch(); }
  const switched = S.locked && S.topic.toLowerCase() !== t.toLowerCase();
  const same = S.locked && !switched;
  S.locked = true; S.topic = t; note("");
  if (!same) S.log.push({ k: "topic", topic: t, first: !switched && !S.log.length });
  if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
  u.inp.value = "";
  render(); emit();
  if (o.announce) chatSay(lockedReply(t, switched));
  focusChat();
  return state();
}

/* the exchange is written onto the scroll while a topic is tabled */
function logTurn(you, sage) {
  if (!S.open || !S.locked) return false;
  S.log.push({ k: "turn", you: String(you == null ? "" : you).slice(0, 600), sage: String(sage == null ? "" : sage).slice(0, 900) });
  if (S.log.length > LOG_MAX) S.log.splice(0, S.log.length - LOG_MAX);
  render(); emit();
  return true;
}

/* opts: { silent? }  silent = no room notice (the chat path says its own line) */
function breakTable(opts) {
  const o = opts || {};
  const was = { open: S.open, locked: S.locked, topic: S.topic };
  if (!S.open && !S.locked) return was;
  S.open = false; S.locked = false; S.topic = ""; S.log = [];
  if (ui) { ui.root.hidden = true; ui.inp.value = ""; }
  note(""); render(); emit();
  if (was.locked && !o.silent) chatSay(NOTICE_LEFT);
  focusChat();
  return was;
}

function frame(text) { return S.open && S.locked ? frameMessage(S.topic, text) : null; }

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
try { window.matchMedia && window.matchMedia("(max-width: 899px)").addEventListener("change", () => { if (S.open) dock(); }); } catch (_) {}

window.openRoundTable = (topic) => open(topic ? { topic: topic, announce: true } : { announce: true });
window.CKWRoundTable = { open, table, breakTable, logTurn, frame, isOpen: () => S.open, isLocked: () => S.open && S.locked, topic: () => S.topic, state };
export { open, table, breakTable, logTurn, frame, state };
