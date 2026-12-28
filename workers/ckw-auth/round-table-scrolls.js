// Round Table Scrolls (2026-12-13). A paid Member's tabled topics, saved to D1 so they survive reloads across devices.
//   GET    /api/round-table/scrolls        the signed-in Member's 10 most recent scrolls, newest first
//   POST   /api/round-table/scrolls        { id?, topic, turns, status } create (no id) or update (own id only)
//   DELETE /api/round-table/scrolls/:id    remove one of the Member's own scrolls
// Table: migrations/0016_round_table_scrolls.sql. member_id always comes from the session (index.js passes the login row), never the body.
// No imports: Workers runtime and Node (globalThis.crypto).

export const SCROLL_TOPIC_MAX = 140;
export const SCROLL_TURNS_MAX = 50;
export const SCROLL_TURNS_BYTES = 32768;
export const SCROLL_USER_MAX = 600;
export const SCROLL_SAGE_MAX = 900;
export const SCROLL_LIST_LIMIT = 10;
export const SCROLL_KEEP_MAX = 50;          /* oldest beyond this are pruned on create */
export const SCROLL_CREATES_PER_HOUR = 20;  /* new scrolls per Member per hour */
export const SCROLL_BODY_MAX = 40960;       /* request body bytes (32 KB of turns plus the envelope) */
export const SCROLL_ROUTE = /^\/api\/round-table\/scrolls\/(rts_[A-Za-z0-9_-]{16,40})$/;
const ID_RE = /^rts_[A-Za-z0-9_-]{16,40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/* plain text: control and bidi characters out, whitespace collapsed (newlines kept in turns), trimmed, capped */
function cleanLine(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}
function cleanTurnText(v, max) {
  return String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, max);
}
function newId() {
  const b = crypto.getRandomValues(new Uint8Array(18));
  return "rts_" + btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/* Strict: a bad shape is refused (400), never silently fixed, except text being trimmed to its caps. */
export function validateScroll(body, now) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b) return { error: "bad_json" };
  const allowed = new Set(["id", "topic", "turns", "status"]);
  for (const k of Object.keys(b)) if (!allowed.has(k)) return { error: "unknown_field" };
  let id = null;
  if (b.id !== undefined && b.id !== null) {
    if (typeof b.id !== "string" || !ID_RE.test(b.id)) return { error: "bad_id" };
    id = b.id;
  }
  if (typeof b.topic !== "string") return { error: "topic_required" };
  if (b.topic.length > SCROLL_TOPIC_MAX * 2) return { error: "topic_too_long" };
  const topic = cleanLine(b.topic, SCROLL_TOPIC_MAX + 1);
  if (!topic) return { error: "topic_required" };
  if (topic.length > SCROLL_TOPIC_MAX) return { error: "topic_too_long" };
  const status = b.status === undefined ? "open" : b.status;
  if (status !== "open" && status !== "closed") return { error: "bad_status" };
  const rawTurns = b.turns === undefined ? [] : b.turns;
  if (!Array.isArray(rawTurns)) return { error: "bad_turns" };
  if (rawTurns.length > SCROLL_TURNS_MAX) return { error: "too_many_turns" };
  const turns = [];
  for (const t of rawTurns) {
    if (!t || typeof t !== "object" || Array.isArray(t)) return { error: "bad_turns" };
    if (typeof t.user !== "string" || typeof t.sage !== "string") return { error: "bad_turns" };
    const user = cleanTurnText(t.user, SCROLL_USER_MAX), sage = cleanTurnText(t.sage, SCROLL_SAGE_MAX);
    if (!user && !sage) return { error: "bad_turns" };
    const ts = typeof t.ts === "string" && ISO_RE.test(t.ts) ? t.ts : now;
    turns.push({ user, sage, ts });
  }
  const turnsJson = JSON.stringify(turns);
  if (new TextEncoder().encode(turnsJson).length > SCROLL_TURNS_BYTES) return { error: "turns_too_large" };
  return { ok: true, id, topic, status, turns, turnsJson };
}

function out(row) {
  let turns = [];
  try { const t = JSON.parse(row.turns_json || "[]"); if (Array.isArray(t)) turns = t; } catch (_) { turns = []; }
  return { id: row.id, topic: row.topic, turns, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at };
}

export async function listScrolls(env, memberId) {
  if (!memberId) return { error: "signed_out", status: 401 };
  try {
    const r = await env.DB.prepare(
      "SELECT id, topic, turns_json, status, created_at, updated_at FROM round_table_scrolls WHERE member_id = ? ORDER BY updated_at DESC, created_at DESC LIMIT ?"
    ).bind(memberId, SCROLL_LIST_LIMIT).all();
    return { ok: true, scrolls: ((r && r.results) || []).map(out) };
  } catch (_) { return { error: "scrolls_unavailable", status: 503 }; }
}

export async function saveScroll(env, memberId, body, nowIso) {
  if (!memberId) return { error: "signed_out", status: 401 };
  const at = nowIso || new Date().toISOString();
  const v = validateScroll(body, at);
  if (v.error) return { error: v.error, status: v.error === "turns_too_large" || v.error === "too_many_turns" ? 413 : 400 };
  try {
    if (v.id) {
      /* update: only a row this Member owns; an unknown or someone else's id is "not found", never created or overwritten */
      const r = await env.DB.prepare(
        "UPDATE round_table_scrolls SET topic = ?, turns_json = ?, status = ?, updated_at = ? WHERE id = ? AND member_id = ?"
      ).bind(v.topic, v.turnsJson, v.status, at, v.id, memberId).run();
      if (!r || !r.meta || Number(r.meta.changes) < 1) return { error: "not_found", status: 404 };
      const row = await env.DB.prepare("SELECT id, topic, turns_json, status, created_at, updated_at FROM round_table_scrolls WHERE id = ? AND member_id = ?").bind(v.id, memberId).first();
      return { ok: true, created: false, scroll: out(row) };
    }
    const since = new Date(Date.parse(at) - 3600e3).toISOString();
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM round_table_scrolls WHERE member_id = ? AND created_at >= ?").bind(memberId, since).first();
    if (Number((c && c.n) || 0) >= SCROLL_CREATES_PER_HOUR) return { error: "rate_limited", status: 429, retryAfter: 600 };
    const id = newId();
    await env.DB.prepare(
      "INSERT INTO round_table_scrolls (id, member_id, topic, turns_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, memberId, v.topic, v.turnsJson, v.status, at, at).run();
    /* keep at most SCROLL_KEEP_MAX per Member: the oldest go */
    await env.DB.prepare(
      "DELETE FROM round_table_scrolls WHERE member_id = ? AND id NOT IN (SELECT id FROM round_table_scrolls WHERE member_id = ? ORDER BY updated_at DESC, created_at DESC LIMIT ?)"
    ).bind(memberId, memberId, SCROLL_KEEP_MAX).run();
    return { ok: true, created: true, scroll: { id, topic: v.topic, turns: v.turns, status: v.status, createdAt: at, updatedAt: at } };
  } catch (_) { return { error: "scrolls_unavailable", status: 503 }; }
}

export async function deleteScroll(env, memberId, id) {
  if (!memberId) return { error: "signed_out", status: 401 };
  if (typeof id !== "string" || !ID_RE.test(id)) return { error: "bad_id", status: 400 };
  try {
    const r = await env.DB.prepare("DELETE FROM round_table_scrolls WHERE id = ? AND member_id = ?").bind(id, memberId).run();
    if (!r || !r.meta || Number(r.meta.changes) < 1) return { error: "not_found", status: 404 };
    return { ok: true, deleted: id };
  } catch (_) { return { error: "scrolls_unavailable", status: 503 }; }
}
