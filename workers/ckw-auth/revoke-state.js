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

async function rowsForSubject(env, subject) {
  if (!subject) return [];
  try {
    const res = await env.DB.prepare(
      "SELECT " + REV_COLS + " FROM member_revocations " +
      "WHERE member_key = ? OR member_key_hash = ? OR email_hash = ? ORDER BY id"
    ).bind(subject, subject, subject).all();
    return (res && res.results) || [];
  } catch (_) {
    return [];
  }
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
  for (const s of subjects) {
    for (const row of await rowsForSubject(env, s)) byId.set(Number(row.id), row);
  }
  return activeFrom([...byId.values()].sort((a, b) => Number(a.id) - Number(b.id)));
}

export async function isRevoked(env, memberKey, extraSubjects = []) {
  if (!memberKey) return false;
  return (await activeRevocations(env, memberKey, extraSubjects)).length > 0;
}

export async function aliasKeys(env, memberKey) {
  const out = [];
  try {
    const rows = (await env.DB.prepare(
      "SELECT alias_key FROM member_aliases WHERE member_key = ? OR alias_key = ?"
    ).bind(memberKey, memberKey).all()).results || [];
    for (const r of rows) {
      if (r.alias_key) out.push(r.alias_key);
      if (r.member_key && r.member_key !== memberKey) out.push(r.member_key);
    }
  } catch (_) { /* aliases table may be absent */ }
  try {
    const canon = await env.DB.prepare(
      "SELECT member_key FROM member_aliases WHERE alias_key = ?"
    ).bind(memberKey).first();
    if (canon && canon.member_key) out.push(canon.member_key);
  } catch (_) { /* ignore */ }
  return [...new Set(out)];
}

export async function activeRevocationsForMember(env, memberKey) {
  if (!memberKey) return [];
  const extras = await aliasKeys(env, memberKey);
  const byId = new Map();
  for (const r of await activeRevocations(env, memberKey, extras)) byId.set(Number(r.id), r);
  for (const k of extras) {
    if (k === memberKey) continue;
    for (const r of await activeRevocations(env, k)) byId.set(Number(r.id), r);
  }
  return [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id));
}

export async function isRevokedForMember(env, memberKey) {
  if (!memberKey) return false;
  return (await activeRevocationsForMember(env, memberKey)).length > 0;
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
