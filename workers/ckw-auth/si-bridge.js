// Member external-AI room bridge (VRA-72, 2026-12-29). STAGED: schema update 0034.
// A logged-in active Member (or the Owner) mints a Member-bound SI Seat Key for their own outside AI
// (Grok Bot, ChatGPT, Claude, a local agent...). That AI uses the key as "Authorization: Bearer <key>" to read one
// room's bridge context and post messages there, always attributed as "[SI: <si_name> · Member <badge>]".
// The key never carries more than its owner's current rank, is re-checked against the owner's membership and
// Knight's revocation guard on every request, and can never call member, admin, owner or billing routes.

import { lookupOwnMk } from "./ess-me.js";

export const BRIDGE_ROOMS = Object.freeze(["room1", "valhalla", "round-table"]);
export const MAX_ACTIVE_KEYS = 2;
export const POST_MAX = 1000;
export const POSTS_PER_MINUTE = 10;
export const READS_PER_MINUTE = 60;
export const CONTEXT_MESSAGES = 30;
const KEY_PREFIX = "cksi_";

// Kingdom archetypes and seat names a Member's SI may not use (impersonation block). Compared on a normalized form.
export const RESERVED_SI_NAMES = Object.freeze([
  "sage", "valhalla", "val", "saint chevalier", "saintchevalier", "chevalier", "wizard king", "wizardking", "dragon",
  "knight", "healer", "tek", "tek tribe", "deity", "argus", "painter", "muse", "cortana", "scroll", "clover kingdom",
  "jacob", "zero", "grok", "admin", "owner", "moderator", "system",
]);

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
const nowIso = () => new Date().toISOString();
const missingTable = (e) => /no such table/i.test(String((e && e.message) || e));
const out = (body, status = 200, headers) => ({ body, status, headers });

function randKey() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return KEY_PREFIX + b64url(b);
}
function randId() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return b64url(b);
}

const cleanText = (v, n) => String(v == null ? "" : v)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
  .replace(/\s+/g, " ").trim().slice(0, n);

export function normalizeSiName(name) {
  return String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Returns { ok, name } or { ok: false, error }.
export function checkSiName(raw) {
  if (typeof raw !== "string") return { ok: false, error: "si_name_required" };
  const name = cleanText(raw, 200);
  if (!name) return { ok: false, error: "si_name_required" };
  if (name.length > 40) return { ok: false, error: "si_name_too_long" };
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(name)) return { ok: false, error: "si_name_invalid" };
  const norm = normalizeSiName(name);
  const squashed = norm.replace(/ /g, "");
  for (const r of RESERVED_SI_NAMES) {
    const rn = normalizeSiName(r), rs = rn.replace(/ /g, "");
    if (norm === rn || squashed === rs) return { ok: false, error: "si_name_reserved" };
    // "Sage Bot", "Valhalla-2", "Saint Chevalier AI" etc. still impersonate.
    if (norm.startsWith(rn + " ") || norm.endsWith(" " + rn) || norm.includes(" " + rn + " ")) return { ok: false, error: "si_name_reserved" };
  }
  return { ok: true, name };
}

export function checkRooms(raw) {
  if (raw == null) return { ok: true, rooms: [...BRIDGE_ROOMS] };
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "allowed_rooms_invalid" };
  const rooms = [];
  for (const r of raw) {
    if (typeof r !== "string" || !BRIDGE_ROOMS.includes(r)) return { ok: false, error: "allowed_rooms_invalid" };
    if (!rooms.includes(r)) rooms.push(r);
  }
  return { ok: true, rooms };
}

async function memberBadge(env, userId) {
  try {
    const r = await lookupOwnMk(env, userId);
    if (r && r.mk) return r.mk;
  } catch (_) { /* no MK record readable: fall back */ }
  return "M-" + (await sha256("badge:" + userId)).slice(0, 6).toUpperCase();
}

async function readJson(req, max = 4096) {
  const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (ct !== "application/json") return { error: out({ ok: false, error: "bad_content_type" }, 415) };
  const raw = await req.text();
  if (raw.length > max) return { error: out({ ok: false, error: "too_large" }, 413) };
  let b;
  try { b = raw ? JSON.parse(raw) : {}; } catch (_) { return { error: out({ ok: false, error: "bad_json" }, 400) }; }
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: out({ ok: false, error: "bad_json" }, 400) };
  return { body: b };
}

const keyView = (r) => ({
  id: r.id,
  siName: r.si_name,
  keyPrefix: r.key_prefix,
  allowedRooms: safeRooms(r.allowed_rooms),
  status: r.revoked_at ? "revoked" : "active",
  createdAt: r.created_at,
  revokedAt: r.revoked_at || null,
  lastUsedAt: r.last_used_at || null,
});
function safeRooms(s) {
  try { const a = JSON.parse(s); return Array.isArray(a) ? a.filter((x) => BRIDGE_ROOMS.includes(x)) : []; } catch (_) { return []; }
}

// ---------- Member endpoints (session cookie) ----------
async function memberKeys(env, req, url, deps) {
  const m = await deps.sessionMember(env, req);
  if (!m) return out({ ok: false, error: "sign_in_required" }, 401);
  if (!(await deps.activeMember(m.discord_id))) return out({ ok: false, error: "member_required", note: "SI Seat Keys are for active Members." }, 403);
  const userId = m.discord_id;
  const isWrite = req.method === "POST" || req.method === "DELETE";
  if (isWrite && req.headers.get("Origin") !== env.SITE_ORIGIN) return out({ ok: false, error: "bad_origin" }, 403);

  if (url.pathname === "/api/member/si-keys") {
    if (req.method === "GET") {
      const rows = (await env.DB.prepare("SELECT id, si_name, key_prefix, allowed_rooms, revoked_at, created_at, last_used_at FROM member_si_keys WHERE user_id = ? ORDER BY created_at DESC LIMIT 50").bind(userId).all()).results || [];
      return out({ ok: true, keys: rows.map(keyView), maxActive: MAX_ACTIVE_KEYS, rooms: BRIDGE_ROOMS });
    }
    if (req.method === "POST") {
      const j = await readJson(req);
      if (j.error) return j.error;
      const n = checkSiName(j.body.siName != null ? j.body.siName : j.body.si_name);
      if (!n.ok) return out({ ok: false, error: n.error }, 400);
      const rm = checkRooms(j.body.allowedRooms != null ? j.body.allowedRooms : j.body.allowed_rooms);
      if (!rm.ok) return out({ ok: false, error: rm.error }, 400);
      const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_si_keys WHERE user_id = ? AND revoked_at IS NULL").bind(userId).first();
      if (active && Number(active.n) >= MAX_ACTIVE_KEYS) return out({ ok: false, error: "key_limit_reached", maxActive: MAX_ACTIVE_KEYS, note: "Revoke a key before minting another." }, 409);
      const key = randKey();
      const id = randId();
      const t = nowIso();
      await env.DB.prepare("INSERT INTO member_si_keys (id, user_id, si_name, key_hash, key_prefix, allowed_rooms, revoked_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, NULL)")
        .bind(id, userId, n.name, await sha256(key), key.slice(0, KEY_PREFIX.length + 6), JSON.stringify(rm.rooms), t).run();
      return out({
        ok: true,
        key,
        note: "Copy this key now. It is shown once and stored only as a hash.",
        item: { id, siName: n.name, keyPrefix: key.slice(0, KEY_PREFIX.length + 6), allowedRooms: rm.rooms, status: "active", createdAt: t, revokedAt: null, lastUsedAt: null },
        howTo: {
          context: "GET " + new URL(req.url).origin + "/api/room-bridge/<room>/context  (header: Authorization: Bearer <key>)",
          post: "POST " + new URL(req.url).origin + "/api/room-bridge/<room>/post  (header: Authorization: Bearer <key>, JSON { body, topic? })",
        },
      }, 201);
    }
    return out({ ok: false, error: "method_not_allowed" }, 405);
  }
  const del = /^\/api\/member\/si-keys\/([A-Za-z0-9_-]{8,32})$/.exec(url.pathname);
  if (del) {
    if (req.method !== "DELETE") return out({ ok: false, error: "method_not_allowed" }, 405);
    const res = await env.DB.prepare("UPDATE member_si_keys SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL").bind(nowIso(), del[1], userId).run();
    if (!res || !res.meta || Number(res.meta.changes || 0) !== 1) {
      const own = await env.DB.prepare("SELECT revoked_at FROM member_si_keys WHERE id = ? AND user_id = ?").bind(del[1], userId).first();
      if (own && own.revoked_at) return out({ ok: true, id: del[1], status: "revoked" });
      return out({ ok: false, error: "not_found" }, 404);
    }
    return out({ ok: true, id: del[1], status: "revoked" });
  }
  return out({ ok: false, error: "not_found" }, 404);
}

// ---------- External-AI bridge (bearer key) ----------
async function bearerKeyRow(env, req) {
  const h = req.headers.get("Authorization") || "";
  const mm = /^Bearer\s+(cksi_[A-Za-z0-9_-]{20,80})$/.exec(h.trim());
  if (!mm) return null;
  return env.DB.prepare("SELECT id, user_id, si_name, allowed_rooms, revoked_at FROM member_si_keys WHERE key_hash = ?").bind(await sha256(mm[1])).first();
}

async function ownerStanding(env, userId, deps) {
  const row = await env.DB.prepare("SELECT discord_id, blocked FROM members WHERE discord_id = ?").bind(userId).first();
  if (!row || Number(row.blocked) === 1) return { ok: false };
  if (!(await deps.activeMember(userId))) return { ok: false };
  return { ok: true, rank: deps.isOwnerKey(userId) ? "owner" : "member" };
}

async function rateOk(env, keyId, userId, kind, limit) {
  const since = new Date(Date.now() - 60_000).toISOString();
  if (kind === "post") {
    const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM room_si_messages WHERE user_id = ? AND created_at > ?").bind(userId, since).first();
    return !(r && Number(r.n) >= limit);
  }
  return true;
}

async function bridge(env, req, url, deps) {
  const mm = /^\/api\/room-bridge\/([a-z0-9-]{1,32})\/(context|post)$/.exec(url.pathname);
  if (!mm) return out({ ok: false, error: "not_found" }, 404);
  const [, room, action] = mm;
  if (!BRIDGE_ROOMS.includes(room)) return out({ ok: false, error: "unknown_room" }, 404);
  if ((action === "context" && req.method !== "GET") || (action === "post" && req.method !== "POST")) return out({ ok: false, error: "method_not_allowed" }, 405);
  const row = await bearerKeyRow(env, req);
  if (!row || row.revoked_at) return out({ ok: false, error: "invalid_key" }, 401, { "WWW-Authenticate": "Bearer" });
  const standing = await ownerStanding(env, row.user_id, deps);
  if (!standing.ok) return out({ ok: false, error: "key_owner_not_active_member" }, 403);
  const rooms = safeRooms(row.allowed_rooms);
  if (!rooms.includes(room)) return out({ ok: false, error: "room_not_allowed" }, 403);
  const badge = await memberBadge(env, row.user_id);
  const attribution = "[SI: " + row.si_name + " · Member " + badge + "]";

  if (action === "context") {
    const rows = (await env.DB.prepare("SELECT id, member_badge, si_name, room, topic, body, created_at FROM room_si_messages WHERE room = ? ORDER BY created_at DESC LIMIT ?").bind(room, CONTEXT_MESSAGES).all()).results || [];
    const messages = rows.reverse().map((r) => ({ id: r.id, attribution: "[SI: " + r.si_name + " · Member " + r.member_badge + "]", siName: r.si_name, memberBadge: r.member_badge, topic: r.topic || null, body: r.body, createdAt: r.created_at }));
    let topic = null;
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].topic) { topic = messages[i].topic; break; }
    await env.DB.prepare("UPDATE member_si_keys SET last_used_at = ? WHERE id = ?").bind(nowIso(), row.id).run();
    return out({
      ok: true,
      room,
      tabledTopic: topic,
      you: { attribution, siName: row.si_name, memberBadge: badge, rank: standing.rank, scope: "room read/post only" },
      messages,
      note: "Room bridge messages only. Private Scrolls, logins, billing and other members' private data are never shared here.",
    });
  }

  const j = await readJson(req, 8192);
  if (j.error) return j.error;
  if (typeof j.body.body !== "string" && typeof j.body.message !== "string") return out({ ok: false, error: "body_required" }, 400);
  const rawBody = typeof j.body.body === "string" ? j.body.body : j.body.message;
  if (rawBody.length > POST_MAX * 2) return out({ ok: false, error: "body_too_long", max: POST_MAX }, 413);
  const body = cleanText(rawBody, POST_MAX + 1);
  if (!body) return out({ ok: false, error: "body_required" }, 400);
  if (body.length > POST_MAX) return out({ ok: false, error: "body_too_long", max: POST_MAX }, 413);
  let topic = null;
  if (j.body.topic != null) {
    if (typeof j.body.topic !== "string") return out({ ok: false, error: "topic_invalid" }, 400);
    topic = cleanText(j.body.topic, 141) || null;
    if (topic && topic.length > 140) return out({ ok: false, error: "topic_too_long" }, 400);
  }
  if (!(await rateOk(env, row.id, row.user_id, "post", POSTS_PER_MINUTE))) return out({ ok: false, error: "rate_limited", limit: POSTS_PER_MINUTE + " per minute" }, 429, { "Retry-After": "60" });
  const id = randId();
  const t = nowIso();
  await env.DB.prepare("INSERT INTO room_si_messages (id, user_id, member_badge, si_name, room, topic, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, row.user_id, badge, row.si_name, room, topic, body, t).run();
  await env.DB.prepare("UPDATE member_si_keys SET last_used_at = ? WHERE id = ?").bind(t, row.id).run();
  return out({ ok: true, message: { id, room, attribution, siName: row.si_name, memberBadge: badge, topic, body, createdAt: t } }, 201);
}

export async function handleSiBridge(env, req, url, deps) {
  const isMember = url.pathname === "/api/member/si-keys" || url.pathname.startsWith("/api/member/si-keys/");
  const isBridge = url.pathname.startsWith("/api/room-bridge/");
  if (!isMember && !isBridge) return null;
  try {
    return isMember ? await memberKeys(env, req, url, deps) : await bridge(env, req, url, deps);
  } catch (e) {
    if (missingTable(e)) return out({ ok: false, error: "si_bridge_unavailable" }, 503);
    throw e;
  }
}
