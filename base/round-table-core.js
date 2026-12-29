/* ROUND TABLE "Table a Topic" focus lock (2026-12-13): pure helpers, no DOM, no three.js (shared by round-table-scroll.js, base.js and the tests).
   - sanitizeTopic(s)        -> a clean topic, max 140 chars: control / zero-width / bidi characters, brackets, quotes and seat keys removed
   - tableIntent(q)          -> { kind: "table", topic } | { kind: "open" } | { kind: "leave" } | null   (what the visitor said to Sage)
   - lockFrame(topic)        -> the frame line sent ahead of every locked message
   - frameMessage(t, text)   -> the outgoing prompt for ck-sage-live while a topic is tabled (never longer than the server's 500-char cap)
   - the reply builders (plain text). */

export const TOPIC_MAX = 140;
export const MESSAGE_CAP = 500;
export const BADGE_OPEN = "ROUND TABLE \u00b7 OPEN";
export const BADGE_LOCKED = "TABLED \u00b7 SAGE LOCKED ON TOPIC";
export const NOTICE_LEFT = "Left the Round Table \u2014 Sage is unlocked for open room chat.";
/* VRA-69 (2026-12-29): the locked bar's X clears the topic but keeps the bar open, so the wording says so (NOTICE_LEFT stays for closing the table). */
export const NOTICE_CLEARED = "Topic cleared. Table a new one, or tap \u00d7 to close.";

/* control chars, zero-width and bidi overrides: never reach the prompt or the scroll */
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;

export function sanitizeTopic(s) {
  let t = String(s == null ? "" : s).replace(INVISIBLE, " ");
  t = t.replace(/cks1_[A-Za-z0-9_-]{16,}/g, "(key removed)").replace(/\b(?:Bearer|sk_(?:live|test)|ghp)_?[A-Za-z0-9._-]{12,}/g, "(key removed)");
  t = t.replace(/[\u201c\u201d\u201e\u00ab\u00bb"`]/g, "'").replace(/[\[\]{}<>\\|]/g, " ");
  t = t.replace(/\s+/g, " ").trim();
  t = t.replace(/^[\s.:;,!?\-\u2013\u2014]+/, "").replace(/[\s.:;,!?\-\u2013\u2014]+$/, "");
  t = t.replace(/ROUND TABLE LOCKED TOPIC:?/gi, " ").replace(/\s+/g, " ").trim();
  if (t.length > TOPIC_MAX) { const cut = t.slice(0, TOPIC_MAX); const sp = cut.lastIndexOf(" "); t = (sp >= 100 && t[TOPIC_MAX] !== " " ? cut.slice(0, sp) : cut).trim(); }
  return t;
}

const FILL = String.raw`(?:(?:hey|hi|hello|ok|okay|so|and|now|alright|sage)[ ,]+)*(?:(?:please|pls)[ ,]+)?(?:(?:can|could|would|will) you[ ,]+)?(?:please[ ,]+)?(?:(?:i(?:'d| would)? (?:like|want|wanna|need) to|i'?m going to|let me|let us|we should|we need to|we can|we could)[ ,]+)?`;
const TAIL = String.raw`(?:[ ,]+(?:please|pls|now|sage|for me|thanks|thank you))*\s*[.!]*`;
const norm = (q) => String(q == null ? "" : q).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
const words = (q) => (q ? q.split(" ").length : 0);

const LEAVE_RES = [
  new RegExp("^" + FILL + String.raw`(?:let'?s )?un-?\s?table(?: (?:this|it|that|the topic|this topic|the table|the round table))?` + TAIL + "$", "i"),
  new RegExp("^" + FILL + String.raw`(?:let'?s )?(?:leave|exit|quit|break (?:away )?(?:from|out of)|break|step away from|get up from|walk away from|get away from|clear|close|end|stop|adjourn|dismiss|drop|release|lift|finish|wrap up)(?: me| us)?(?: (?:from|with))? (?:the |this |our |my )?(?:round ?table(?: scroll)?|table|tabled (?:topic|discussion|conversation)|table topic)` + TAIL + "$", "i"),
  new RegExp("^" + FILL + String.raw`(?:we(?:'re| are)|i(?:'m| am)) (?:done|finished) (?:with )?(?:the |this |our )?(?:round ?table|tabled topic|table)` + TAIL + "$", "i")
];
const OPEN_RE = new RegExp("^" + FILL + String.raw`(?:open|show|bring up|pull up|go to|start|unroll|unfurl|take me to|use|sit (?:me )?(?:at|down at)|let'?s (?:sit at|open|go to))(?: me)? (?:the |our |your |a )?(?:round ?table(?: scroll)?|round table's scroll)` + TAIL + "$", "i");
const TOPIC_LEAD = /^(?:the (?:topic|subject|question|issue) (?:of|about|on)\s+|(?:topic|subject)\s*[:\-]\s*|about\s+|on\s+|for\s+|regarding\s+|:\s*|-\s*)/i;
const TABLE_RES = [
  /* "table this topic: X" / "table this topic X" */
  new RegExp("^" + FILL + String.raw`(?:let'?s )?table (?:this|that|the|our) (?:topic|discussion|subject|conversation|question)\s*[:\-\u2013\u2014,]?\s*(.+)$`, "i"),
  /* "open the round table on/about/for X" */
  new RegExp("^" + FILL + String.raw`(?:open|start|begin|unroll|unfurl|set up|bring up|pull up)(?: up)? (?:the |our |a )?round ?table(?: scroll)? (?:on|about|for|with|to (?:discuss|talk about)|around|regarding)\s+(.+)$`, "i"),
  /* "bring X to the round table" / "take X to the table" / "put X on the round table" */
  new RegExp("^" + FILL + String.raw`(?:bring|take|put|place|carry|move) (.+?) (?:to|on|onto|at|before) (?:the |our )?(?:round ?table|table)(?: scroll)?` + TAIL + "$", "i"),
  /* "let's table X" / "table X" */
  new RegExp("^" + FILL + String.raw`(?:let'?s |lets )?table (.+)$`, "i")
];
const NOT_A_TOPIC = /^(?:of contents|manners|tennis|saw|cloth|top|legs?|setting|salt|for (?:two|one|four)|is |are |was |were |has |have |does |did |do |what |why |how |when |where |who |which |if |it |that is |this is )/i;

export function tableIntent(q) {
  const raw = norm(q); if (!raw || raw.length > 400 || words(raw) > 60) return null;
  if (words(raw) <= 14) {
    for (const re of LEAVE_RES) if (re.test(raw)) return { kind: "leave" };
    if (OPEN_RE.test(raw)) return { kind: "open" };
  }
  for (let i = 0; i < TABLE_RES.length; i++) {
    const m = TABLE_RES[i].exec(raw); if (!m) continue;
    let t = m[1];
    if (i === 3 && NOT_A_TOPIC.test(t)) continue;
    t = t.replace(/[ ,]+(?:please|pls|thanks|thank you|sage)\s*[.!]*$/i, "").replace(TOPIC_LEAD, "");
    t = sanitizeTopic(t);
    if (!t || t.length < 2) continue;
    return { kind: "table", topic: t };
  }
  return null;
}

export function lockFrame(topic) {
  const t = sanitizeTopic(topic);
  return '[ROUND TABLE LOCKED TOPIC: "' + t + '"] Stay strictly focused on discussing this tabled topic with the visitor until they leave the table.';
}

/* the exact text sent to ck-sage-live while locked: frame, then the visitor's words, all inside the server's 500-char cap.
   A visitor cannot forge or close the frame: any "[ROUND TABLE ...]" they type is removed. */
export function frameMessage(topic, userText, cap) {
  const max = cap > 0 ? cap : MESSAGE_CAP;
  const head = lockFrame(topic) + " Visitor says: ";
  const u = String(userText == null ? "" : userText).replace(INVISIBLE, " ").replace(/\[\s*ROUND TABLE[^\]]*\]?/gi, " ").replace(/\s+/g, " ").trim();
  return (head + u.slice(0, Math.max(0, max - head.length))).slice(0, max);
}

export function lockedReply(topic, switched) {
  /* VRA-67 (2026-12-28): one short line; the locked bar itself shows the topic and its X. */
  return (switched ? "Switched. " : "") + "Tabled: \u201C" + topic + "\u201D. Locked on it until you tap \u00d7.";
}
export function openReply() {
  return "The Round Table Scroll is open. Type a topic into the scroll and press Table this topic, or just tell me \u201Ctable <your topic>\u201D, and I'll lock onto it with you until you break from the table.";
}
export function leaveReply(wasOpen) {
  return wasOpen ? NOTICE_LEFT : "The Round Table isn't open right now, so there's nothing tabled. Say \u201Ctable <your topic>\u201D and I'll lock onto it with you.";
}
