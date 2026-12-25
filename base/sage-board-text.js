/* Pure text helpers for the Writing Wall (no DOM, no three.js), so node tests can import them. */
export const MAX_LINES = 6, MAX_TITLE = 40, MAX_LINE = 150;
export function clamp(s, n) { s = String(s == null ? "" : s).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "\u2026" : s; }
export function cleanInput(input) {
  let title = "", lines = [];
  if (Array.isArray(input)) lines = input;
  else if (typeof input === "string") lines = [input];
  else if (input && typeof input === "object") { title = input.title; lines = Array.isArray(input.lines) ? input.lines : input.lines ? [input.lines] : []; }
  return { title: clamp(title, MAX_TITLE), lines: lines.map((l) => clamp(l, MAX_LINE)).filter(Boolean).slice(0, MAX_LINES) };
}

/* ---------- the chat hook: key lines out of an answer ---------- */
const SKIP_RE = /(\$|\u20ac|\u00a3|\bUSD\b|\bprice|\bpricing\b|\bper (month|year)\b|https?:|www\.|@|\.com\b|\.net\b|\b988\b|hotline|crisis|emergency|suicid|self-harm)/i;
const GREET_RE = /^(hello|hi|hey|welcome( back)?|greetings|good (morning|evening|afternoon)|thank|thanks)\b/i;
function titleFor(q) {
  q = String(q || "").toLowerCase();
  if (/member|join|sign ?up|subscri|offer/.test(q)) return "Becoming a Member";
  if (/essence/.test(q)) return "About Essence";
  if (/archetype|knight|healer|painter|trainer|seat|\bsi\b/.test(q)) return "The Archetypes";
  if (/webverse|world|build|create|your own/.test(q)) return "Your Own Webverse";
  if (/log ?in|account|sign ?in/.test(q)) return "Logging In";
  if (/discord/.test(q)) return "The Discord";
  if (/who are you|your name|sage/.test(q)) return "Who is Sage";
  return "From Sage";
}
function shorten(s, n) {
  s = s.replace(/[*_`#>]+/g, "").replace(/^(well|so|yes|sure|okay|ok|absolutely|of course)[,!.]?\s+/i, "").replace(/\s+/g, " ").trim();
  if (s.length > n) {
    const cut = s.slice(0, n), m = Math.max(cut.lastIndexOf(", "), cut.lastIndexOf("; "), cut.lastIndexOf(" \u2014 "), cut.lastIndexOf(" - "));
    s = m >= 28 ? cut.slice(0, m) : cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : n) + "\u2026";
  }
  s = s.replace(/[,;:]+$/, "").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export function keyLines(reply, question) {
  const text = String(reply || "").replace(/\s+/g, " ").trim();
  if (text.length < 24 || SKIP_RE.test(String(question || ""))) return null;
  const sents = (text.match(/[^.!?]+[.!?]*/g) || []).map((s) => s.trim()).filter((s) => s.length >= 14 && !/\?$/.test(s) && !SKIP_RE.test(s) && !GREET_RE.test(s));
  if (!sents.length) return null;
  const want = /\b(you can|membership|member|essence|archetype|webverse|explore|talk|ask|build|create|invite|door|shelves|study)\b/i;
  const picked = [sents[0]];
  sents.slice(1).filter((s) => want.test(s)).concat(sents.slice(1)).forEach((s) => { if (picked.length < 3 && picked.indexOf(s) < 0) picked.push(s); });
  const lines = picked.map((s) => shorten(s, 78)).filter((s) => s.length >= 8);
  return lines.length ? { title: titleFor(question), lines } : null;
}


/* ---------- drawing specs (Sage's reply can carry a ```board JSON block) ----------
   Coordinates are percents of the drawing area below the title: x 0-100 across, y 0-100 down. Everything is validated and clamped here;
   the page never trusts a spec. Types: box, circle, line, arrow, path, text, label, image (same-origin png/jpg/webp only).
   Or a parts breakdown: { kind: "parts", title, center: "Label" | {label, shape: "box"|"circle", note}, parts: [{label, note}] } (up to 6 parts). */
export const MAX_ITEMS = 40, MAX_PARTS = 6;
const TYPES = ["box", "circle", "line", "arrow", "path", "text", "label", "image"];
export const COLORS = ["white", "yellow", "blue", "pink", "green"];
const num = (v, lo, hi, d) => { v = typeof v === "string" && v.trim() !== "" ? Number(v) : v; return typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const idOf = (v) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,24}$/.test(v) ? v : "");
const colorOf = (v) => (COLORS.indexOf(v) >= 0 ? v : "white");
export function safeImageSrc(s) { return typeof s === "string" && /^\/(?!\/)[A-Za-z0-9_\-./]{1,120}\.(png|jpe?g|webp)$/i.test(s) && s.indexOf("..") < 0 ? s : ""; }
function pt(v) { return Array.isArray(v) && v.length >= 2 ? [num(v[0], -5, 105, 50), num(v[1], -5, 105, 50)] : null; }
function cleanItem(it) {
  if (!it || typeof it !== "object") return null;
  const type = String(it.type || "").toLowerCase(); if (TYPES.indexOf(type) < 0) return null;
  const o = { type, id: idOf(it.id), color: colorOf(it.color) };
  const text = clamp(it.text != null ? it.text : it.label, 48);
  if (type === "box") { Object.assign(o, { x: num(it.x, -5, 105, 10), y: num(it.y, -5, 105, 10), w: num(it.w, 2, 100, 20), h: num(it.h, 2, 100, 20), text }); }
  else if (type === "circle") { Object.assign(o, { x: num(it.x, -5, 105, 50), y: num(it.y, -5, 105, 50), r: num(it.r, 1, 50, 10), text }); }
  else if (type === "line" || type === "arrow") {
    Object.assign(o, { from: idOf(it.from), to: idOf(it.to), x1: num(it.x1, -5, 105, 10), y1: num(it.y1, -5, 105, 10), x2: num(it.x2, -5, 105, 40), y2: num(it.y2, -5, 105, 40) });
    if (!o.from !== !o.to) return null;
  } else if (type === "path") {
    const pts = (Array.isArray(it.points) ? it.points : []).map(pt).filter(Boolean).slice(0, 24); if (pts.length < 2) return null;
    Object.assign(o, { points: pts, closed: it.closed === true });
  } else if (type === "text" || type === "label") {
    if (!text) return null;
    const size = ["s", "m", "l"].indexOf(it.size) >= 0 ? it.size : "m", align = ["left", "center", "right"].indexOf(it.align) >= 0 ? it.align : "center";
    Object.assign(o, { x: num(it.x, -5, 105, 50), y: num(it.y, -5, 105, 50), w: num(it.w, 5, 100, 40), text, size, align });
    if (type === "label") { o.toId = idOf(it.toId || it.target); o.to = pt(it.to); if (!o.toId && !o.to) return null; }
  } else if (type === "image") {
    const src = safeImageSrc(it.src); if (!src) return null;
    Object.assign(o, { x: num(it.x, -5, 105, 30), y: num(it.y, -5, 105, 20), w: num(it.w, 3, 100, 30), h: num(it.h, 3, 100, 40), src });
  }
  return o;
}
export function cleanSpec(spec) {
  if (!spec || typeof spec !== "object") return null;
  const title = clamp(spec.title, MAX_TITLE);
  const isParts = spec.kind === "parts" || (spec.center && Array.isArray(spec.parts));
  if (isParts) {
    const c = typeof spec.center === "string" ? { label: spec.center } : (spec.center && typeof spec.center === "object" ? spec.center : null);
    const label = c ? clamp(c.label || c.text, 26) : ""; if (!label) return null;
    const parts = (Array.isArray(spec.parts) ? spec.parts : []).map((p) => (typeof p === "string" ? { label: p } : p)).filter((p) => p && typeof p === "object")
      .map((p) => ({ label: clamp(p.label || p.text || p.name, 28), note: clamp(p.note || p.detail || "", 34) })).filter((p) => p.label).slice(0, MAX_PARTS);
    if (!parts.length) return null;
    return { kind: "parts", title, lines: [], center: { label, note: clamp(c.note || "", 40), shape: c.shape === "circle" ? "circle" : "box" }, parts };
  }
  const items = (Array.isArray(spec.items) ? spec.items : []).slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean);
  if (!items.length) return null;
  return { kind: "draw", title, lines: [], items };
}
/* Pull a fenced ```board JSON block out of a reply. Returns { spec (raw parsed JSON or null), text (the reply without the block), had } */
export function parseBoardBlock(reply) {
  const s = String(reply == null ? "" : reply), re = /```\s*board[^\n`]*\n?([\s\S]*?)(```|$)/i, m = re.exec(s);
  if (!m) return { spec: null, text: s, had: false };
  let spec = null; try { spec = JSON.parse(m[1].trim()); } catch (_) { spec = null; }
  return { spec, text: (s.slice(0, m.index).trimEnd() + "\n" + s.slice(m.index + m[0].length).trimStart()).trim(), had: true };
}


/* ---------- the living session chalkboard (Saint Chevalier 2026-12-12) ----------
   Contract with ck-sage-live: a chat reply may carry an optional  board  object:
     { action: "update", title: string, lines: string[] }   write this title + up to 6 short lines, and keep it for this visitor
     { action: "reset" }                                    clear the visitor's board and restore the welcome board
   The page never trusts it: cleanBoardAction() clamps everything. The saved board lives only in this browser (localStorage
   "ckw-session-board-v1"), as plain text, and is restored on the next visit. Nothing here is sent anywhere. */
export const SESSION_KEY = "ckw-session-board-v1";
export const SESSION_MAX_LINES = 6, SESSION_MAX_LINE = 42, SESSION_TTL_MS = 30 * 24 * 3600e3;
export function cleanSessionBoard(input) {
  const m = cleanInput(input);
  const lines = m.lines.map((l) => clamp(l, SESSION_MAX_LINE)).filter(Boolean).slice(0, SESSION_MAX_LINES);
  if (!m.title && !lines.length) return null;
  return { title: m.title, lines };
}
export function cleanBoardAction(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const a = String(b.action || "").toLowerCase();
  if (a === "reset" || a === "clear") return { action: "reset" };
  if (a === "update" || a === "set" || a === "write") { const m = cleanSessionBoard({ title: b.title, lines: b.lines }); return m ? { action: "update", title: m.title, lines: m.lines } : null; }
  return null;
}
export function loadSessionBoard(store, now) {
  try {
    const v = JSON.parse((store && store.getItem(SESSION_KEY)) || "null");
    if (!v || typeof v !== "object" || v.v !== 1) return null;
    if ((now == null ? Date.now() : now) - (+v.at || 0) > SESSION_TTL_MS) { try { store.removeItem(SESSION_KEY); } catch (_) {} return null; }
    return cleanSessionBoard({ title: v.title, lines: v.lines });
  } catch (_) { return null; }
}
export function saveSessionBoard(store, board, now) {
  const m = cleanSessionBoard(board); if (!m || !store) return null;
  try { store.setItem(SESSION_KEY, JSON.stringify({ v: 1, title: m.title, lines: m.lines, at: now == null ? Date.now() : now })); } catch (_) { return null; }
  return m;
}
export function clearSessionBoard(store) { try { if (store) store.removeItem(SESSION_KEY); } catch (_) {} }
/* What the visitor can type to the chalkboard directly (answered on this page, no server needed):
     "reset chalkboard" / "clear the board"  ->  { kind: "reset" }
     "write on the chalkboard: buy a lamp; call Sam"  ->  { kind: "set", title: "My board", lines: [...] } */
export function parseBoardCommand(q) {
  const s = String(q == null ? "" : q).trim();
  if (!s || s.length > 500) return null;
  if (/^(?:please\s+)?(?:(?:can|could) you\s+)?(?:reset|clear|wipe|erase|restore)\s+(?:(?:the|my)\s+)?(?:chalk\s?board|board)(?:\s+(?:please|now|for me))?[.!]*$/i.test(s)) return { kind: "reset" };
  const m = /^(?:please\s+)?(?:write|put|set)\s+(?:on\s+)?(?:(?:the|my)\s+)?(?:chalk\s?board|board)\s*(?:to|:|-)\s*(.+)$/is.exec(s);
  if (m) { const lines = m[1].split(/[;\n|]+/).map((x) => x.trim()).filter(Boolean); const b = cleanSessionBoard({ title: "My board", lines }); if (b) return { kind: "set", title: b.title, lines: b.lines }; }
  return null;
}
/* What the chat hook does with a new Sage message. mark is the page's own data-board tag on the message:
     "skip" (refusal, error, or a local line) -> nothing, no "Turn to the board" note
     "applied" (a board action was just applied) -> only the note, never rewrite the board
   otherwise a ```board block always draws; plain key lines are written only when the visitor has no board of their own. */
export function boardHookPlan(mark, hadBlock, hasSessionBoard) {
  if (mark === "skip") return "none";
  if (mark === "applied") return "note";
  if (hadBlock) return "say";
  /* Saint Chevalier 2026-12-13 ~5:30 PM CT: no "Sage has written on the board behind you." after every reply. Plain key lines are no longer
     auto-written; the note only follows a board Sage actually wrote (a board action, or her own board drawing). */
  return "none";
}
