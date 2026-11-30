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

async function latestForSubject(env, subject) {
  if (!subject) return null;
  try {
    return await env.DB.prepare(
      "SELECT member_key, member_key_hash, email_hash, action, reason, at, by_member_key FROM member_revocations " +
      "WHERE member_key = ? OR member_key_hash = ? OR email_hash = ? ORDER BY id DESC LIMIT 1"
    ).bind(subject, subject, subject).first();
  } catch (_) {
    return null;
  }
}

export async function latestRevocation(env, memberKey, extraSubjects = []) {
  const subjects = [memberKey, ...extraSubjects].filter(Boolean);
  const email = emailHashSubject(memberKey);
  if (email && !subjects.includes(email)) subjects.push(email);
  let best = null;
  for (const s of subjects) {
    const row = await latestForSubject(env, s);
    if (!row) continue;
    if (!best || String(row.at || "") > String(best.at || "")) best = row;
  }
  return best;
}

export async function isRevoked(env, memberKey, extraSubjects = []) {
  if (!memberKey) return false;
  const row = await latestRevocation(env, memberKey, extraSubjects);
  return !!(row && row.action === "revoke");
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

export async function isRevokedForMember(env, memberKey) {
  if (!memberKey) return false;
  const extras = await aliasKeys(env, memberKey);
  if (await isRevoked(env, memberKey, extras)) return true;
  for (const k of extras) {
    if (k !== memberKey && await isRevoked(env, k)) return true;
  }
  return false;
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
  await env.DB.prepare(
    "INSERT INTO member_revocations (member_key, member_key_hash, email_hash, action, reason, at, by_member_key) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    fields.member_key,
    fields.member_key_hash,
    fields.email_hash || null,
    fields.action,
    fields.reason || null,
    fields.at,
    fields.by_member_key
  ).run();
}
