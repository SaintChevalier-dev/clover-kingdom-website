import { isOwnerKey } from "./owner-keys.js";
// Current membership-revoke state. No Stripe calls here (avoids a cycle with billing.js).
// Rows are appended, never deleted. Lookup is by member key, key hash, or email hash.

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function memberKeyHash(id) {
  if (!id || typeof id !== "string") return "";
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id)));
}

export function emailHashSubject(memberKey) {
  if (typeof memberKey !== "string") return null;
  return memberKey.startsWith("em:") ? memberKey : null;
}

export function cleanReason(value, fallback = "") {
  if (value == null) return fallback;
  if (typeof value !== "string") return null;
  const s = value.replace(/\s+/g, " ").trim();
  if (s.length > 500) return null;
  return s;
}

const REV_COLS = "id, member_key, member_key_hash, email_hash, action, reason, at, by_member_key, target_id";
const REV_COLS_LEGACY = "id, member_key, member_key_hash, email_hash, action, reason, at, by_member_key, NULL AS target_id";

function dbErrText(err) {
  let s = String((err && err.message) || err || "");
  if (err && err.cause) s += " " + String(err.cause.message || err.cause);
  return s;
}

function revocationQuery(cols) {
  return "SELECT " + cols + " FROM member_revocations WHERE member_key = ? OR member_key_hash = ? OR email_hash = ? ORDER BY id";
}

// Reads the revocation log for one subject. Never throws.
//  - 0008 not applied yet (no target_id column): fall back to the 0007 columns, every unrevoke treated as
//    legacy (it clears earlier revokes for the same member). Revocations still count.
//  - 0007 not applied (no table at all): nothing can have been revoked by this log; returns no rows.
//  - Any other database error: flagged. isRevokedForMember then treats the member as revoked (fail closed).
// Once per isolate: the "0008 missing" and "table missing" migration warnings are logged once, not on every check.
const warned = new Set();
function warnOnce(key, msg) {
  if (warned.has(key)) return;
  warned.add(key);
  console.error(msg);
}

async function rowsForSubject(env, subject) {
  if (!subject) return { rows: [] };
  try {
    const res = await env.DB.prepare(revocationQuery(REV_COLS)).bind(subject, subject, subject).all();
    return { rows: (res && res.results) || [] };
  } catch (err) {
    const msg = dbErrText(err);
    if (/no such column/i.test(msg) && /target_id/i.test(msg)) {
      try {
        const res = await env.DB.prepare(revocationQuery(REV_COLS_LEGACY)).bind(subject, subject, subject).all();
        warnOnce("0008", "[revoke][migration] member_revocations has no target_id: migration 0008 is not applied. Using 0007 columns; apply 0008 before deploy.");
        return { rows: (res && res.results) || [] };
      } catch (err2) {
        return dbFailure(err2, env);
      }
    }
    return dbFailure(err, env);
  }
}

// Live mode for the revocation checks: STRIPE_LIVE_CHARGES=1 (the go-live switch). Read here directly so this
// module stays free of a billing.js import (billing.js imports this module).
export function liveRevocationMode(env) {
  return String((env && env.STRIPE_LIVE_CHARGES) || "") === "1";
}

// C3: a missing revocation table is a failed check (503) when any of these is set:
//   STRIPE_LIVE_CHARGES=1   live charges on
//   PAID_LOGIN_GATE=on      strict paid login on (the site can be live with live charges still off)
//   REVOKE_TABLE_REQUIRED=1 explicit switch: the revocation table must exist
// With none of them set (pre-go-live), a missing table still means no revocations can exist.
export function revocationTableRequired(env) {
  const e = env || {};
  return liveRevocationMode(e)
    || String(e.PAID_LOGIN_GATE || "off").toLowerCase() === "on"
    || String(e.REVOKE_TABLE_REQUIRED || "") === "1";
}

function dbFailure(err, env) {
  const msg = dbErrText(err);
  if (/no such table/i.test(msg) && /member_revocations/i.test(msg)) {
    if (revocationTableRequired(env)) {
      // B4/C3: once live (charges, paid gate, or REVOKE_TABLE_REQUIRED) the table must exist. Missing means the check cannot be trusted: fail closed.
      console.error("[revoke][migration] member_revocations table is missing while the revocation table is required (STRIPE_LIVE_CHARGES=1, PAID_LOGIN_GATE=on or REVOKE_TABLE_REQUIRED=1); failing closed (503, try again).");
      return { rows: [], failed: true, reason: "revocation_table_missing" };
    }
    warnOnce("0007", "[revoke][migration] member_revocations table is missing (0007 not applied); before go-live this means no revocations can exist.");
    return { rows: [] };
  }
  console.error("[revoke][db-error] revocation log unreadable; failing closed (no access granted). error=" + msg.slice(0, 200));
  return { rows: [], failed: true, reason: "revocation_log_unreadable" };
}

// A revoke row is active until an unrevoke row targets it by id. Rows are append-only, so a later
// revoke never hides an earlier one, and an unrevoke undoes only the revocation it names.
// Legacy unrevoke rows (no target_id, written before 0008) clear every earlier revoke for the same member key.
export function activeFrom(rows) {
  const revokes = rows.filter((r) => r.action === "revoke");
  const unrevokes = rows.filter((r) => r.action === "unrevoke");
  return revokes.filter((r) => !unrevokes.some((u) =>
    (u.target_id != null && Number(u.target_id) === Number(r.id)) ||
    (u.target_id == null && u.member_key === r.member_key && Number(u.id) > Number(r.id))));
}

export async function activeRevocations(env, memberKey, extraSubjects = []) {
  const subjects = [memberKey, ...extraSubjects].filter(Boolean);
  const email = emailHashSubject(memberKey);
  if (email && !subjects.includes(email)) subjects.push(email);
  const byId = new Map();
  let failed = false;
  for (const s of subjects) {
    const got = await rowsForSubject(env, s);
    if (got.failed) failed = true;
    for (const row of got.rows) byId.set(Number(row.id), row);
  }
  const rows = activeFrom([...byId.values()].sort((a, b) => Number(a.id) - Number(b.id)));
  rows.failed = failed;
  return rows;
}

export async function isRevoked(env, memberKey, extraSubjects = []) {
  if (!memberKey) return false;
  return (await activeRevocations(env, memberKey, extraSubjects)).length > 0;
}

// Returns { keys, failed }. A missing member_aliases table means there are no aliases (not a failure).
// Any other database error sets failed (B3), so the caller follows the failed-check path.
export async function aliasKeysResult(env, memberKey) {
  const out = [];
  let failed = false;
  const note = (err) => {
    const msg = dbErrText(err);
    if (/no such table/i.test(msg) && /member_aliases/i.test(msg)) return;
    failed = true;
    console.error("[revoke][db-error] alias lookup failed; failing closed (no access granted). error=" + msg.slice(0, 200));
  };
  try {
    const rows = (await env.DB.prepare(
      "SELECT member_key, alias_key FROM member_aliases WHERE member_key = ? OR alias_key = ?"
    ).bind(memberKey, memberKey).all()).results || [];
    for (const r of rows) {
      if (r.alias_key) out.push(r.alias_key);
      if (r.member_key && r.member_key !== memberKey) out.push(r.member_key);
    }
  } catch (err) { note(err); }
  try {
    const canon = await env.DB.prepare(
      "SELECT member_key FROM member_aliases WHERE alias_key = ?"
    ).bind(memberKey).first();
    if (canon && canon.member_key) out.push(canon.member_key);
  } catch (err) { note(err); }
  return { keys: [...new Set(out)], failed };
}

// Every key linked to this one: aliases, the canonical key, and the canonical key's other aliases (two hops,
// which covers the star shape of member_aliases). Used by the ban check (SL6). failed = a read error other than
// "member_aliases table missing", so callers fail closed instead of reading "no links".
export async function aliasGroupResult(env, memberKey) {
  const first = await aliasKeysResult(env, memberKey);
  let failed = first.failed;
  const all = new Set(first.keys);
  for (const k of first.keys) {
    const r = await aliasKeysResult(env, k);
    if (r.failed) failed = true;
    for (const x of r.keys) all.add(x);
  }
  all.delete(memberKey);
  return { keys: [...all], failed };
}

export async function aliasKeys(env, memberKey) {
  return (await aliasKeysResult(env, memberKey)).keys;
}

// Returns the active revocation rows. If the log could not be read, returns [] with .failed = true.
export async function activeRevocationsForMember(env, memberKey) {
  if (!memberKey) return [];
  const al = await aliasKeysResult(env, memberKey);
  const extras = al.keys;
  const byId = new Map();
  let failed = !!al.failed;
  const a = await activeRevocations(env, memberKey, extras);
  if (a.failed) failed = true;
  for (const r of a) byId.set(Number(r.id), r);
  for (const k of extras) {
    if (k === memberKey) continue;
    const b = await activeRevocations(env, k);
    if (b.failed) failed = true;
    for (const r of b) byId.set(Number(r.id), r);
  }
  const out = [...byId.values()].sort((x, y) => Number(x.id) - Number(y.id));
  out.failed = failed;
  return out;
}

// Three-state check:
//   { revoked: true }  an active revocation exists
//   { failed: true }   the revocation log (or the alias list) could not be read: callers must not grant access,
//                      but must not call the member revoked either (webhooks retry, sessions are kept)
export async function revocationStatus(env, memberKey) {
  if (!memberKey) return { revoked: false, failed: false };
  // Amber 3: a real owner key ignores revocations inherited from OTHER keys in its linked group (same idea as the
  // G2 ban exemption). A revocation recorded on the owner key itself still applies. Non-owner keys still follow
  // every linked revocation, including one on an owner key.
  if (isOwnerKey(memberKey)) {
    const own = await activeRevocations(env, memberKey);
    return { revoked: own.length > 0, failed: !!own.failed && own.length === 0 };
  }
  const active = await activeRevocationsForMember(env, memberKey);
  return { revoked: active.length > 0, failed: !!active.failed && active.length === 0 };
}

// Fails closed: if the revocation log cannot be read, the member is treated as revoked for access purposes.
export async function isRevokedForMember(env, memberKey) {
  if (!memberKey) return false;
  const s = await revocationStatus(env, memberKey);
  return s.revoked || s.failed;
}

export async function resolveMemberByHash(env, hash) {
  if (!hash || typeof hash !== "string" || hash.length > 128) return null;
  try {
    const rev = await env.DB.prepare(
      "SELECT member_key FROM member_revocations WHERE member_key_hash = ? ORDER BY id DESC LIMIT 1"
    ).bind(hash).first();
    if (rev && rev.member_key) {
      const m = await env.DB.prepare(
        "SELECT discord_id, display_name, blocked, session_epoch FROM members WHERE discord_id = ?"
      ).bind(rev.member_key).first();
      if (m) return m;
    }
  } catch (_) { /* table may be absent */ }
  try {
    const rows = (await env.DB.prepare(
      "SELECT discord_id, display_name, blocked, session_epoch FROM members LIMIT 5000"
    ).all()).results || [];
    for (const row of rows) {
      if (row && row.discord_id && await memberKeyHash(row.discord_id) === hash) return row;
    }
  } catch (_) { /* ignore */ }
  return null;
}

export async function appendRevocation(env, fields) {
  const res = await env.DB.prepare(
    "INSERT INTO member_revocations (member_key, member_key_hash, email_hash, action, reason, at, by_member_key, target_id, stripe_subscription_id, stripe_cancel_pending, stripe_cancel_error) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    fields.member_key,
    fields.member_key_hash,
    fields.email_hash || null,
    fields.action,
    fields.reason || null,
    fields.at,
    fields.by_member_key,
    fields.target_id == null ? null : fields.target_id,
    fields.stripe_subscription_id || null,
    fields.stripe_cancel_pending ? 1 : 0,
    fields.stripe_cancel_error || null
  ).run();
  return { id: res && res.meta && res.meta.last_row_id != null ? Number(res.meta.last_row_id) : null };
}
