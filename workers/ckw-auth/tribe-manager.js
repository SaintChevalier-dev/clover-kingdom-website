// Tribe Manager, Member Inbox and in-game SI claim -> approve (local draft 2026-12-29). Schema: migrations/0036.
//
// Flow:
//   1. An SI agent signs in with POST /api/si/login (Kingdom SI archetype login; the reply now also carries
//      siAgentToken, the same session token as the HttpOnly cookie, so a server-side agent can send it back as
//      "Authorization: Bearer <siAgentToken>"). A Member SI Seat Key from 0034 (Bearer cksi_...) also works, but it can
//      only claim the member who minted it.
//   2. The SI calls POST /api/tribe/si-claims { targetMember, siName?, siArchetype?, note? }. This stores a pending
//      claim and drops an unread si_claim_request message into the target human member's Member Inbox.
//   3. The signed-in human sees it in the in-game Tribe Manager (GET /api/tribe/inbox) and approves or declines.
//      Approve binds the SI to that member (tribe_si_links) so the SI may use Sage as that member.
//   4. The member can revoke a bound SI at any time. The SI checks GET /api/tribe/si-claims/mine.
//
// Creator-only boundary: a binding lets the SI act as the member inside the member's own account. It never lets the
// SI (or the member) change another SI archetype's code, and it never grants staff, billing or owner powers.
// Rows are never deleted: claims and links change status (declined / revoked).

import { rootFor } from "./account-slots.js";
import { siAccountFor } from "./ranks.js";
import { sha256 as bridgeSha256 } from "./si-bridge.js";
import { lookupOwnMk, normMk } from "./ess-me.js";

export const NOTE_MAX = 280;
export const INBOX_LIMIT = 100;
export const CLAIMS_PER_HOUR = 20;
const ID_RE = /^[A-Za-z0-9_-]{8,32}$/;

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const nowIso = () => new Date().toISOString();
const out = (body, status = 200, headers) => ({ body, status, headers });
function randId() { return b64url(crypto.getRandomValues(new Uint8Array(12))); }
const cleanText = (v, n) => String(v == null ? "" : v)
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
  .replace(/\s+/g, " ").trim().slice(0, n);

export const SCHEMA = Object.freeze([
  "CREATE TABLE IF NOT EXISTS tribe_si_claims (id TEXT PRIMARY KEY, si_id TEXT NOT NULL, si_kind TEXT NOT NULL CHECK (si_kind IN ('si_account', 'member_si_key')), si_name TEXT NOT NULL CHECK (length(si_name) BETWEEN 1 AND 40), si_archetype TEXT, target_root TEXT NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'revoked')), created_at TEXT NOT NULL, decided_at TEXT)",
  "CREATE INDEX IF NOT EXISTS tribe_si_claims_target ON tribe_si_claims(target_root, status, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS tribe_si_claims_si ON tribe_si_claims(si_id, created_at DESC)",
  "CREATE UNIQUE INDEX IF NOT EXISTS tribe_si_claims_one_pending ON tribe_si_claims(si_id, target_root) WHERE status = 'pending'",
  "CREATE TABLE IF NOT EXISTS tribe_member_inbox (id TEXT PRIMARY KEY, member_root TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('si_claim_request', 'si_claim_approved', 'si_claim_declined', 'si_link_revoked')), claim_id TEXT, link_id TEXT, title TEXT NOT NULL, body TEXT NOT NULL, read_at TEXT, created_at TEXT NOT NULL)",
  "CREATE INDEX IF NOT EXISTS tribe_member_inbox_member ON tribe_member_inbox(member_root, created_at DESC)",
  "CREATE TABLE IF NOT EXISTS tribe_si_links (id TEXT PRIMARY KEY, member_root TEXT NOT NULL, si_id TEXT NOT NULL, si_kind TEXT NOT NULL CHECK (si_kind IN ('si_account', 'member_si_key')), si_name TEXT NOT NULL, si_archetype TEXT, claim_id TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')), created_at TEXT NOT NULL, revoked_at TEXT)",
  "CREATE INDEX IF NOT EXISTS tribe_si_links_member ON tribe_si_links(member_root, status)",
  "CREATE INDEX IF NOT EXISTS tribe_si_links_si ON tribe_si_links(si_id, status)",
  "CREATE UNIQUE INDEX IF NOT EXISTS tribe_si_links_one_active ON tribe_si_links(member_root, si_id) WHERE status = 'active'",
]);
const ensured = new WeakSet();
async function ensure(env) {
  if (ensured.has(env.DB)) return;
  for (const sql of SCHEMA) await env.DB.prepare(sql).run();
  ensured.add(env.DB);
}

async function all(env, sql, binds = []) { return (await env.DB.prepare(sql).bind(...binds).all()).results || []; }
async function first(env, sql, binds = []) { return env.DB.prepare(sql).bind(...binds).first(); }
async function run(env, sql, binds = []) { return env.DB.prepare(sql).bind(...binds).run(); }
const changes = (r) => Number((r && r.meta && r.meta.changes) || 0);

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

async function rootOf(env, key) {
  try { return await rootFor(env, key); } catch (_) { return key; }
}

async function memberRow(env, key) {
  try { return await first(env, "SELECT discord_id, display_name, is_si, blocked FROM members WHERE discord_id = ?", [key]); }
  catch (_) { return null; }
}

async function isSiAccount(env, m) {
  if (!m) return false;
  if (Number(m.is_si) === 1) return true;
  try { return !!(await siAccountFor(env, m.discord_id)); } catch (_) { return false; }
}

async function badgeOf(env, root) {
  try { const r = await lookupOwnMk(env, root); if (r && r.mk) return r.mk; } catch (_) {}
  return "M-" + (await sha256("badge:" + root)).slice(0, 6).toUpperCase();
}

// ---------- who is calling ----------
// Session from the cookie, or from "Authorization: Bearer <session token>" (the siAgentToken from SI login).
async function callerSession(env, req, deps) {
  const h = (req.headers.get("Authorization") || "").trim();
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,120})$/.exec(h);
  if (m && !m[1].startsWith("cksi_")) {
    const headers = new Headers();
    headers.set("Cookie", "__Host-ckw_session=" + m[1]);
    return deps.sessionMember(env, new Request(req.url, { headers }));
  }
  return deps.sessionMember(env, req);
}

// Returns { si } for an authenticated SI agent, or { error }.
async function siCaller(env, req, deps) {
  const h = (req.headers.get("Authorization") || "").trim();
  const k = /^Bearer\s+(cksi_[A-Za-z0-9_-]{20,80})$/.exec(h);
  if (k) {
    let row;
    try { row = await first(env, "SELECT id, user_id, si_name, revoked_at FROM member_si_keys WHERE key_hash = ?", [await bridgeSha256(k[1])]); }
    catch (_) { return { error: out({ ok: false, error: "invalid_key" }, 401, { "WWW-Authenticate": "Bearer" }) }; }
    if (!row || row.revoked_at) return { error: out({ ok: false, error: "invalid_key" }, 401, { "WWW-Authenticate": "Bearer" }) };
    const owner = await memberRow(env, row.user_id);
    if (!owner || Number(owner.blocked) === 1) return { error: out({ ok: false, error: "key_owner_not_active_member" }, 403) };
    return { si: { siId: "key:" + row.id, kind: "member_si_key", name: row.si_name, archetype: null, ownerRoot: await rootOf(env, row.user_id), keyId: row.id } };
  }
  const m = await callerSession(env, req, deps);
  if (!m) return { error: out({ ok: false, error: "si_login_required", note: "Sign in with POST /api/si/login, then send the session cookie or Authorization: Bearer <siAgentToken>." }, 401) };
  if (!(await isSiAccount(env, m))) return { error: out({ ok: false, error: "si_login_required", note: "Only a signed-in SI agent can send or check SI claims." }, 403) };
  let acct = null;
  try { acct = await siAccountFor(env, m.discord_id); } catch (_) { acct = null; }
  const slug = acct && acct.slug ? String(acct.slug) : "member-" + (await sha256("si:" + m.discord_id)).slice(0, 10);
  return { si: { siId: "acct:" + slug, kind: "si_account", name: String((acct && acct.display_name) || m.display_name || slug).slice(0, 40), archetype: acct && acct.slug ? String(acct.slug) : null, ownerRoot: null } };
}

// Signed-in human member (never an SI account). Returns { root, m } or { error }.
async function humanCaller(env, req, deps) {
  const m = await deps.sessionMember(env, req);
  if (!m) return { error: out({ ok: false, signedIn: false, error: "sign_in_required" }, 401) };
  if (await isSiAccount(env, m)) return { error: out({ ok: false, error: "human_member_required", note: "The Tribe Manager inbox belongs to the human member." }, 403) };
  return { root: await rootOf(env, m.discord_id), m };
}

function originOkForSi(env, req) {
  const o = req.headers.get("Origin");
  return !o || o === env.SITE_ORIGIN || o === env.AUTH_ORIGIN;
}

// ---------- target member lookup ----------
async function resolveTarget(env, raw) {
  if (typeof raw !== "string") return { error: "target_required" };
  const t = cleanText(raw, 200);
  if (!t) return { error: "target_required" };
  let key = null;
  if (t.includes("@")) {
    const email = t.toLowerCase();
    if (!/^[^\s@]{1,120}@[^\s@]{1,120}\.[^\s@]{2,40}$/.test(email)) return { error: "target_not_found" };
    key = "em:" + (await sha256(email));
    // The email door may be linked into another root account's Email slot.
    try { const s = await first(env, "SELECT root_key FROM webverse_account_slots WHERE slot_key = ?", [key]); if (s && s.root_key) key = String(s.root_key); } catch (_) {}
  } else if (normMk(t)) {
    const mk = normMk(t);
    for (const sql of ["SELECT member_key FROM ess_mk_map WHERE mk = ?", "SELECT member_key FROM ess_accounts WHERE mk = ?"]) {
      try { const r = await first(env, sql, [mk]); if (r && r.member_key) { key = String(r.member_key); break; } } catch (_) {}
    }
    if (!key) return { error: "target_not_found" };
  } else {
    const direct = await memberRow(env, t);
    if (direct) key = t;
    else {
      try { const s = await first(env, "SELECT root_key FROM webverse_account_slots WHERE slot_key = ?", [t]); if (s && s.root_key) key = String(s.root_key); } catch (_) {}
    }
    if (!key) {
      const rows = await all(env, "SELECT discord_id, is_si FROM members WHERE lower(display_name) = lower(?) AND blocked = 0 LIMIT 5", [t]).catch(() => []);
      const humans = rows.filter((r) => Number(r.is_si) !== 1);
      const roots = new Set();
      for (const r of humans) roots.add(await rootOf(env, r.discord_id));
      if (roots.size > 1) return { error: "target_ambiguous" };
      if (roots.size === 1) key = [...roots][0];
    }
    if (!key) return { error: "target_not_found" };
  }
  const root = await rootOf(env, key);
  const row = (await memberRow(env, root)) || (await memberRow(env, key));
  if (!row || Number(row.blocked) === 1) return { error: "target_not_found" };
  if (await isSiAccount(env, row)) return { error: "target_not_found" };
  return { root, label: String(row.display_name || "Member").slice(0, 64) };
}

// ---------- views ----------
const claimView = (r) => ({
  id: r.id, siName: r.si_name, siArchetype: r.si_archetype || null, siKind: r.si_kind, status: r.status,
  note: r.note || null, createdAt: r.created_at, decidedAt: r.decided_at || null,
});
const linkView = (r, sage) => ({
  id: r.id, siName: r.si_name, siArchetype: r.si_archetype || null, siKind: r.si_kind, status: r.status,
  sageAsMember: r.status === "active" && sage !== false, claimId: r.claim_id || null, linkedAt: r.created_at, revokedAt: r.revoked_at || null,
});
const msgView = (r, claim) => ({
  id: r.id, kind: r.kind, claimId: r.claim_id || null, linkId: r.link_id || null, title: r.title, body: r.body,
  read: !!r.read_at, readAt: r.read_at || null, createdAt: r.created_at,
  claimStatus: claim ? claim.status : null,
  actions: claim && claim.status === "pending" && r.kind === "si_claim_request" ? ["approve", "decline"] : [],
});

async function inboxMessage(env, root, kind, { claimId = null, linkId = null, title, body }) {
  const id = randId();
  await run(env, "INSERT INTO tribe_member_inbox (id, member_root, kind, claim_id, link_id, title, body, read_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)",
    [id, root, kind, claimId, linkId, title, body, nowIso()]);
  return id;
}

async function activeLink(env, siId, root) {
  return first(env, "SELECT * FROM tribe_si_links WHERE si_id = ? AND member_root = ? AND status = 'active'", [siId, root]);
}

// ---------- SI: create claim ----------
async function createClaim(env, req, deps) {
  if (req.method !== "POST") return out({ ok: false, error: "method_not_allowed" }, 405);
  if (!originOkForSi(env, req)) return out({ ok: false, error: "bad_origin" }, 403);
  const c = await siCaller(env, req, deps);
  if (c.error) return c.error;
  const si = c.si;
  const j = await readJson(req);
  if (j.error) return j.error;
  const b = j.body;
  const target = await resolveTarget(env, b.targetMember != null ? b.targetMember : (b.target_member != null ? b.target_member : b.target));
  if (target.error) return out({ ok: false, error: target.error }, target.error === "target_ambiguous" ? 409 : target.error === "target_required" ? 400 : 404);
  if (si.kind === "member_si_key" && si.ownerRoot !== target.root) {
    return out({ ok: false, error: "seat_key_bound_to_other_member", note: "A Member SI Seat Key can only claim the member who minted it." }, 403);
  }
  let siName = si.name;
  if (b.siName != null || b.si_name != null) {
    const n = cleanText(b.siName != null ? b.siName : b.si_name, 41);
    if (!n || n.length > 40 || !/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(n)) return out({ ok: false, error: "si_name_invalid" }, 400);
    siName = n;
  }
  let archetype = si.archetype;
  if (b.siArchetype != null || b.si_archetype != null) {
    const a = cleanText(b.siArchetype != null ? b.siArchetype : b.si_archetype, 41).toLowerCase();
    if (a && !/^[a-z][a-z0-9-]{0,40}$/.test(a)) return out({ ok: false, error: "si_archetype_invalid" }, 400);
    archetype = a || archetype;
  }
  let note = null;
  if (b.note != null) {
    if (typeof b.note !== "string") return out({ ok: false, error: "note_invalid" }, 400);
    note = cleanText(b.note, NOTE_MAX + 1) || null;
    if (note && note.length > NOTE_MAX) return out({ ok: false, error: "note_too_long", max: NOTE_MAX }, 400);
  }
  if (await activeLink(env, si.siId, target.root)) return out({ ok: false, error: "already_linked", note: "This SI is already bound to that member." }, 409);
  const pending = await first(env, "SELECT * FROM tribe_si_claims WHERE si_id = ? AND target_root = ? AND status = 'pending'", [si.siId, target.root]);
  if (pending) return out({ ok: false, error: "claim_already_pending", claim: claimView(pending) }, 409);
  const since = new Date(Date.now() - 3600e3).toISOString();
  const recent = await first(env, "SELECT COUNT(*) AS n FROM tribe_si_claims WHERE si_id = ? AND created_at > ?", [si.siId, since]);
  if (recent && Number(recent.n) >= CLAIMS_PER_HOUR) return out({ ok: false, error: "rate_limited" }, 429, { "Retry-After": "3600" });

  const id = randId();
  const t = nowIso();
  try {
    await run(env, "INSERT INTO tribe_si_claims (id, si_id, si_kind, si_name, si_archetype, target_root, note, status, created_at, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)",
      [id, si.siId, si.kind, siName, archetype || null, target.root, note, t]);
  } catch (e) {
    if (/unique/i.test(String((e && e.message) || e))) return out({ ok: false, error: "claim_already_pending" }, 409);
    throw e;
  }
  const inboxId = await inboxMessage(env, target.root, "si_claim_request", {
    claimId: id,
    title: siName + " wants to join your tribe",
    body: siName + (archetype ? " (" + archetype + ")" : "") + " asked to be bound to you as your SI. Approve to let it use Sage as you, or decline." + (note ? " Note: " + note : ""),
  });
  const row = await first(env, "SELECT * FROM tribe_si_claims WHERE id = ?", [id]);
  return out({ ok: true, claim: claimView(row), inboxMessageId: inboxId, target: { name: target.label }, check: "GET /api/tribe/si-claims/mine" }, 201);
}

// ---------- SI: my claims + binding ----------
async function myClaims(env, req, deps) {
  if (req.method !== "GET") return out({ ok: false, error: "method_not_allowed" }, 405);
  const c = await siCaller(env, req, deps);
  if (c.error) return c.error;
  const si = c.si;
  const claims = await all(env, "SELECT * FROM tribe_si_claims WHERE si_id = ? ORDER BY created_at DESC LIMIT 50", [si.siId]);
  const links = await all(env, "SELECT * FROM tribe_si_links WHERE si_id = ? ORDER BY created_at DESC LIMIT 50", [si.siId]);
  const bindings = [];
  for (const l of links.filter((x) => x.status === "active")) {
    const sage = await sageStanding(env, l.member_root, deps);
    bindings.push({ linkId: l.id, memberBadge: await badgeOf(env, l.member_root), memberName: sage.name, status: "active", sageAsMember: sage.ok, memberMode: sage.ok ? "member" : "public", linkedAt: l.created_at });
  }
  return out({
    ok: true,
    si: { name: si.name, archetype: si.archetype, kind: si.kind },
    claims: claims.map(claimView),
    bindings,
    bound: bindings.length > 0,
    sageAsMember: bindings.some((b) => b.sageAsMember),
    boundary: "A binding lets this SI use Sage as the bound member. Only an SI archetype's creator can change its code.",
  });
}

async function sageStanding(env, root, deps) {
  const row = await memberRow(env, root);
  const name = row ? String(row.display_name || "Member").slice(0, 64) : "Member";
  if (!row || Number(row.blocked) === 1) return { ok: false, name };
  try { return { ok: (await deps.activeMember(root)) === true, name }; } catch (_) { return { ok: false, name }; }
}

// ---------- human: inbox ----------
async function inbox(env, req, deps) {
  if (req.method !== "GET") return out({ ok: false, error: "method_not_allowed" }, 405);
  const h = await humanCaller(env, req, deps);
  if (h.error) return h.error;
  const msgs = await all(env, "SELECT * FROM tribe_member_inbox WHERE member_root = ? ORDER BY created_at DESC, rowid DESC LIMIT ?", [h.root, INBOX_LIMIT]);
  const claims = await all(env, "SELECT * FROM tribe_si_claims WHERE target_root = ? ORDER BY created_at DESC LIMIT 100", [h.root]);
  const byId = new Map(claims.map((c) => [c.id, c]));
  const links = await all(env, "SELECT * FROM tribe_si_links WHERE member_root = ? ORDER BY created_at DESC LIMIT 50", [h.root]);
  const unread = await first(env, "SELECT COUNT(*) AS n FROM tribe_member_inbox WHERE member_root = ? AND read_at IS NULL", [h.root]);
  const sage = await sageStanding(env, h.root, deps);
  return out({
    ok: true,
    unreadCount: Number((unread && unread.n) || 0),
    messages: msgs.map((m) => msgView(m, m.claim_id ? byId.get(m.claim_id) : null)),
    pendingClaims: claims.filter((c) => c.status === "pending").map(claimView),
    claims: claims.map(claimView),
    linkedSis: links.filter((l) => l.status === "active").map((l) => linkView(l, sage.ok)),
    linkHistory: links.filter((l) => l.status !== "active").map((l) => linkView(l, false)),
  });
}

async function markRead(env, req, id, deps) {
  if (req.method !== "POST") return out({ ok: false, error: "method_not_allowed" }, 405);
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return out({ ok: false, error: "bad_origin" }, 403);
  const h = await humanCaller(env, req, deps);
  if (h.error) return h.error;
  const row = await first(env, "SELECT id, read_at FROM tribe_member_inbox WHERE id = ? AND member_root = ?", [id, h.root]);
  if (!row) return out({ ok: false, error: "not_found" }, 404);
  if (!row.read_at) await run(env, "UPDATE tribe_member_inbox SET read_at = ? WHERE id = ? AND member_root = ?", [nowIso(), id, h.root]);
  const unread = await first(env, "SELECT COUNT(*) AS n FROM tribe_member_inbox WHERE member_root = ? AND read_at IS NULL", [h.root]);
  return out({ ok: true, id, read: true, unreadCount: Number((unread && unread.n) || 0) });
}

// ---------- human: approve / decline ----------
async function decide(env, req, id, approve, deps) {
  if (req.method !== "POST") return out({ ok: false, error: "method_not_allowed" }, 405);
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return out({ ok: false, error: "bad_origin" }, 403);
  const h = await humanCaller(env, req, deps);
  if (h.error) return h.error;
  const claim = await first(env, "SELECT * FROM tribe_si_claims WHERE id = ?", [id]);
  // Someone else's claim answers exactly like a missing one.
  if (!claim || claim.target_root !== h.root) return out({ ok: false, error: "not_found" }, 404);
  if (claim.status !== "pending") return out({ ok: false, error: "claim_not_pending", status: claim.status }, 409);
  const t = nowIso();
  const next = approve ? "approved" : "declined";
  const upd = await run(env, "UPDATE tribe_si_claims SET status = ?, decided_at = ? WHERE id = ? AND target_root = ? AND status = 'pending'", [next, t, id, h.root]);
  if (changes(upd) !== 1) return out({ ok: false, error: "claim_not_pending" }, 409);
  await run(env, "UPDATE tribe_member_inbox SET read_at = COALESCE(read_at, ?) WHERE claim_id = ? AND member_root = ? AND kind = 'si_claim_request'", [t, id, h.root]);
  if (!approve) {
    await inboxMessage(env, h.root, "si_claim_declined", { claimId: id, title: "You declined " + claim.si_name, body: claim.si_name + "'s request to join your tribe was declined. It is not bound to you." });
    await run(env, "UPDATE tribe_member_inbox SET read_at = ? WHERE member_root = ? AND kind = 'si_claim_declined' AND claim_id = ?", [t, h.root, id]);
    return out({ ok: true, claim: claimView(await first(env, "SELECT * FROM tribe_si_claims WHERE id = ?", [id])) });
  }
  let link = await activeLink(env, claim.si_id, h.root);
  if (!link) {
    const linkId = randId();
    try {
      await run(env, "INSERT INTO tribe_si_links (id, member_root, si_id, si_kind, si_name, si_archetype, claim_id, status, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, NULL)",
        [linkId, h.root, claim.si_id, claim.si_kind, claim.si_name, claim.si_archetype || null, id, t]);
    } catch (e) { if (!/unique/i.test(String((e && e.message) || e))) throw e; }
    link = await activeLink(env, claim.si_id, h.root);
  }
  await inboxMessage(env, h.root, "si_claim_approved", { claimId: id, linkId: link ? link.id : null, title: claim.si_name + " joined your tribe", body: "You approved " + claim.si_name + ". It is bound to you and can use Sage as you. You can revoke it any time in My Tribe." });
  const sage = await sageStanding(env, h.root, deps);
  return out({ ok: true, claim: claimView(await first(env, "SELECT * FROM tribe_si_claims WHERE id = ?", [id])), link: link ? linkView(link, sage.ok) : null });
}

// ---------- human: revoke ----------
async function revokeLink(env, req, id, deps) {
  if (req.method !== "POST") return out({ ok: false, error: "method_not_allowed" }, 405);
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return out({ ok: false, error: "bad_origin" }, 403);
  const h = await humanCaller(env, req, deps);
  if (h.error) return h.error;
  const link = await first(env, "SELECT * FROM tribe_si_links WHERE id = ? AND member_root = ?", [id, h.root]);
  if (!link) return out({ ok: false, error: "not_found" }, 404);
  if (link.status === "revoked") return out({ ok: true, link: linkView(link, false) });
  const t = nowIso();
  await run(env, "UPDATE tribe_si_links SET status = 'revoked', revoked_at = ? WHERE id = ? AND member_root = ? AND status = 'active'", [t, id, h.root]);
  if (link.claim_id) await run(env, "UPDATE tribe_si_claims SET status = 'revoked', decided_at = ? WHERE id = ? AND status = 'approved'", [t, link.claim_id]);
  await inboxMessage(env, h.root, "si_link_revoked", { claimId: link.claim_id || null, linkId: id, title: "You revoked " + link.si_name, body: link.si_name + " is no longer bound to you and can no longer use Sage as you." });
  const after = await first(env, "SELECT * FROM tribe_si_links WHERE id = ?", [id]);
  return out({ ok: true, link: linkView(after, false) });
}

export function isTribeRoute(pathname) { return pathname === "/api/tribe" || pathname.startsWith("/api/tribe/"); }

export async function handleTribe(env, req, url, deps) {
  if (!isTribeRoute(url.pathname)) return null;
  if (req.method === "OPTIONS") return out({}, 204);
  await ensure(env);
  const p = url.pathname;
  if (p === "/api/tribe/si-claims") return createClaim(env, req, deps);
  if (p === "/api/tribe/si-claims/mine") return myClaims(env, req, deps);
  if (p === "/api/tribe/inbox") return inbox(env, req, deps);
  let m = /^\/api\/tribe\/inbox\/([^/]+)\/read$/.exec(p);
  if (m) return ID_RE.test(m[1]) ? markRead(env, req, m[1], deps) : out({ ok: false, error: "not_found" }, 404);
  m = /^\/api\/tribe\/si-claims\/([^/]+)\/(approve|decline)$/.exec(p);
  if (m) return ID_RE.test(m[1]) ? decide(env, req, m[1], m[2] === "approve", deps) : out({ ok: false, error: "not_found" }, 404);
  m = /^\/api\/tribe\/si-links\/([^/]+)\/revoke$/.exec(p);
  if (m) return ID_RE.test(m[1]) ? revokeLink(env, req, m[1], deps) : out({ ok: false, error: "not_found" }, 404);
  return out({ ok: false, error: "not_found" }, 404);
}
