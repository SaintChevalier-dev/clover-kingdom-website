/* ESSENCE RULES ENGINE (pure, no network, no storage). The login worker (ckw-auth) runs this for every Member credit and is the only
   place a Member's Essence is decided. This file is copied byte for byte to /base/essence-rules.js, where the page runs it only to
   preview what a Guest would earn (display only, in memory, reset on refresh). Numbers come from ./essence-config.js.
   Nothing here stores or returns the words a person typed: a question becomes a small sketch of hashes, used to spot repeats. */
import { ESSENCE_CONFIG as C } from "./essence-config.js";

const STOP = new Set(("a an and are as at be but by can do does for from had has have how i if in is it its me my of on or our so that the their them then there these they this to up us was we were what when where which who why will with you your about into just not also than too very would could should please tell").split(" "));

export function normalize(text) {
  let s = String(text == null ? "" : text);
  try { s = s.normalize("NFKC"); } catch (_) {}
  return s.toLowerCase().replace(/https?:\/\/\S+/g, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, C.ask.lookChars);
}
function hash32(w) { let h = 2166136261; for (let i = 0; i < w.length; i++) { h ^= w.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

/* Words, content words (no filler) and a bottom-k sketch of the content words' hashes. */
export function analyze(text) {
  const norm = normalize(text);
  const words = norm.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || [];
  const distinct = new Set(words);
  const content = [...new Set(words.filter((w) => w.length > 2 && !STOP.has(w)))];
  const sketch = [...new Set(content.map(hash32))].sort((a, b) => a - b).slice(0, C.remember.sketchSize);
  const letters = (norm.match(/\p{L}/gu) || []).length;
  let top = 0; const freq = new Map();
  for (const w of words) { const n = (freq.get(w) || 0) + 1; freq.set(w, n); if (n > top) top = n; }
  return { norm, chars: norm.length, words: words.length, distinct: distinct.size, content: content.length, sketch, letterShare: norm.length ? letters / norm.length : 0, repeatShare: words.length ? top / words.length : 1, longest: words.reduce((m, w) => Math.max(m, w.length), 0) };
}
export function similarity(a, b) {
  if (!a.length || !b.length) return 0;
  const sb = new Set(b); let inter = 0; for (const h of a) if (sb.has(h)) inter++;
  return inter / (a.length + b.length - inter);
}
const TOPICS = C.topics.map(([k, re]) => [k, new RegExp(re, "i")]);
export function topicOf(text) { const s = normalize(text); for (const [k, re] of TOPICS) if (re.test(s)) return k; return "general"; }
export function topicPct(n, lifted) {
  if (lifted) return 100;
  let pct = 100; for (const d of C.topicDecay) if (n >= d.after) pct = d.pct;
  return pct;
}
/* A question that is real enough to earn anything. Returns a reason string when it is not. */
export function whyNotReal(a, kind) {
  const k = kind === "teach" ? C.teach : C.ask;
  if (a.chars < Math.max(C.ask.minChars, k.minChars || 0) || a.words < Math.max(C.ask.minWords, k.minWords || 0)) return "too_short";
  if (a.distinct < C.ask.minDistinct || a.content < C.ask.minContent) return "low_quality";
  if (a.letterShare < 0.6 || a.repeatShare > C.ask.maxRepeatShare || a.longest > C.ask.maxWordLen) return "low_quality";
  return null;
}
export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
export const ecOf = (p) => { const e = Number(p && p.ec); return Number.isFinite(e) && e >= 0 ? Math.floor(e) : (Math.max(0, Math.floor(Number(p && p.turns) || 0)) * C.unit); };

/* judge: pure. state = the Member's stored essence progress (server-owned fields included). input = { kind: "ask"|"teach"|"explore",
   id, text, area, produced }. Returns { awarded, centi, reason, state, changed }. state is only changed (and must only be saved) when awarded. */
export function judge(state, input, nowMs) {
  const p = Object.assign({}, state || {});
  const out = (reason) => ({ awarded: false, centi: 0, reason, state: p, changed: false });
  const kind = input && input.kind;
  if (kind !== "ask" && kind !== "teach" && kind !== "explore") return out("bad_kind");
  const id = input.id;
  const ids = Array.isArray(p.ids) ? p.ids : [];
  if (typeof id === "string" && ids.includes(id)) return out("duplicate");
  const day = dayOf(nowMs);
  const sameDay = p.turnDay === day;
  const dayEc = sameDay ? (Number(p.dayEc) || 0) : 0;
  const dayCount = sameDay ? (Number(p.turnDayCount) || 0) : 0;
  const topics = sameDay && p.topics && typeof p.topics === "object" ? Object.assign({}, p.topics) : {};
  const teachCount = sameDay ? (Number(p.teachDay) || 0) : 0;
  let centi = 0, topic = null, sketch = null;
  if (kind === "explore") {
    const area = String(input.area || "");
    const areas = Array.isArray(p.areas) ? p.areas : [];
    if (!C.explore.areas.includes(area)) return out("bad_area");
    if (areas.includes(area)) return out("already_explored");
    centi = C.explore.value; p.areas = areas.concat(area);
  } else {
    const a = analyze(input.text);
    const bad = whyNotReal(a, kind);
    if (bad) return out(bad);
    for (const prev of (Array.isArray(p.fp) ? p.fp : [])) if (Array.isArray(prev) && similarity(a.sketch, prev) >= C.nearDuplicate) return out("repeat");
    const last = p.lastTurnAt ? Date.parse(p.lastTurnAt) : 0;
    if (last && nowMs - last < C.minGapMs) return out("too_fast");
    const recent = (Array.isArray(p.recent) ? p.recent : []).filter((t) => Number.isFinite(t) && nowMs - t * 1000 < C.burst.windowMs);
    if (recent.length >= C.burst.max) return out("burst");
    if (kind === "teach") {
      if (teachCount >= C.teach.perDay) return out("teach_limit");
      centi = C.teach.value;
    } else {
      topic = topicOf(input.text);
      centi = Math.floor(C.ask.value * topicPct(Number(topics[topic]) || 0, C.producedLiftsDecay && !!input.produced) / 100);
      topics[topic] = (Number(topics[topic]) || 0) + 1;
    }
    sketch = a.sketch;
    p.recent = recent.concat(Math.floor(nowMs / 1000)).slice(-C.burst.max);
    p.fp = [sketch].concat(Array.isArray(p.fp) ? p.fp : []).slice(0, C.remember.sketches);
    p.lastTurnAt = new Date(nowMs).toISOString();
  }
  if (dayEc >= C.dailyCap) return out("daily_limit");
  centi = Math.min(centi, C.dailyCap - dayEc);
  if (centi <= 0) return out("daily_limit");
  const ec = ecOf(state) + centi;
  p.ec = ec; p.turns = Math.floor(ec / C.unit);
  p.turnDay = day; p.turnDayCount = dayCount + 1; p.dayEc = dayEc + centi; p.topics = topics; p.teachDay = kind === "teach" ? teachCount + 1 : teachCount;
  if (typeof id === "string") p.ids = [id].concat(ids).slice(0, C.remember.ids);
  return { awarded: true, centi, reason: "ok", topic, state: p, changed: true };
}
