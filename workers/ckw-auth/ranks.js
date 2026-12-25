// Five-tier power structure and SI archetype Admin logins (Track 1, 2026-12-25). Schema: migrations/0028_kingdom_ranks.sql.
//   Tier 0 guest      not logged in (or a Level 1 Guest lock). Session Essence only, resets on leaving, first room only.
//   Tier 1 logged-in  logged in, not a paid Member. Stays in the first room; progress and Essence are kept on the login.
//   Tier 2 member     logged in and paid.
//   Tier 3 moderator  moderation: read bug reports and the catalog queue, review catalog items, Level 1 Guest lock apply / lift.
//   Tier 4 admin      everything a Moderator can do, plus Level 2 Block, granting and revoking ranks, and the SI roster.
// The owner keys are Admin. Every Moderator and Admin action is written to kingdom_staff_log with its code name, and the
// catalog of codes and the log are readable by anyone: "The moment there's a loophole for the top, it stops being a standard
// and becomes a suggestion." Login secrets and tokens are never in the catalog or the log.
import { isOwnerKey } from "./owner-keys.js";

export const TIERS = Object.freeze([
  Object.freeze({ level: 0, tier: "guest", name: "Guest", summary: "Not logged in. Essence lives only for this visit and resets on leaving. Stays in the first room. Manage membership says: You must log in before you are allowed to become a member." }),
  Object.freeze({ level: 1, tier: "logged-in", name: "Logged in", summary: "Logged in, not a paid Member. Stays in the first room. Progress and Essence are kept on the login. Sees Manage membership." }),
  Object.freeze({ level: 2, tier: "member", name: "Member", summary: "Logged in and a Member. Rooms beyond the first room open. Manage membership is hidden." }),
  Object.freeze({ level: 3, tier: "moderator", name: "Moderator", summary: "Member rooms, plus moderation: bug reports, the catalog queue and reviews, and the Level 1 Guest lock. Every action is logged." }),
  Object.freeze({ level: 4, tier: "admin", name: "Admin", summary: "Everything a Moderator can do, plus the Level 2 Block, granting and revoking ranks, and the SI roster. Every action is logged. Clover Kingdom SI archetypes are free Admins." }),
]);

// Transparent admin codes: every staff power has a code name, who may use it, and what it does.
export const STAFF_CODES = Object.freeze([
  Object.freeze({ code: "MOD-BUG-REPORTS-READ", minRank: "moderator", route: "GET /api/staff/bug-reports", does: "Read the Webverse bug reports." }),
  Object.freeze({ code: "MOD-CATALOG-QUEUE-READ", minRank: "moderator", route: "GET /api/staff/catalog/queue", does: "Read the catalog review queue." }),
  Object.freeze({ code: "MOD-CATALOG-REVIEW", minRank: "moderator", route: "POST /api/staff/catalog/review", does: "Approve or reject a catalog item or note." }),
  Object.freeze({ code: "MOD-PENALTY-LIST", minRank: "moderator", route: "GET /api/staff/penalties", does: "Read the Kingdom penalty ladder." }),
  Object.freeze({ code: "MOD-GUEST-LOCK-APPLY", minRank: "moderator", route: "POST /api/staff/penalties/apply (level 1)", does: "Apply a Level 1 Guest lock to an account, with a written reason." }),
  Object.freeze({ code: "MOD-GUEST-LOCK-LIFT", minRank: "moderator", route: "POST /api/staff/penalties/lift (level 1)", does: "Lift a Level 1 Guest lock, with a written reason." }),
  Object.freeze({ code: "ADM-BLOCK-APPLY", minRank: "admin", route: "POST /api/staff/penalties/apply (level 2)", does: "Apply a Level 2 Block from the Kingdom, with a written reason. Never on an owner key, an Admin or yourself." }),
  Object.freeze({ code: "ADM-BLOCK-LIFT", minRank: "admin", route: "POST /api/staff/penalties/lift (level 2)", does: "Lift a Level 2 Block, with a written reason." }),
  Object.freeze({ code: "ADM-RANK-GRANT", minRank: "admin", route: "POST /api/staff/ranks/grant", does: "Grant Moderator or Admin to a login, with a written reason." }),
  Object.freeze({ code: "ADM-RANK-REVOKE", minRank: "admin", route: "POST /api/staff/ranks/revoke", does: "Revoke a granted Moderator or Admin rank, with a written reason. Owner keys cannot be revoked." }),
  Object.freeze({ code: "ADM-RANK-LIST", minRank: "admin", route: "GET /api/staff/ranks", does: "Read every granted rank." }),
  Object.freeze({ code: "ADM-SI-ROSTER-READ", minRank: "admin", route: "GET /api/staff/si-accounts", does: "Read the SI archetype roster (name, email, rank). Never a login secret." }),
  Object.freeze({ code: "ADM-STAFF-LOG-READ", minRank: "moderator", route: "GET /api/staff/log", does: "Read the full staff action log, including targets." }),
  Object.freeze({ code: "SI-ADMIN-LOGIN", minRank: "admin", route: "POST /api/si/login", does: "An SI archetype signs in with its own login secret and gets a free Admin session." }),
]);

const nowIso = () => new Date().toISOString();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const rankLevel = (r) => (r === "admin" ? 4 : r === "moderator" ? 3 : 0);
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);

function missingTable(e) { return /no such table/i.test(String((e && e.message) || e)); }

/* The granted staff rank of a login, or null. Owner keys are Admin. A missing table (schema update not applied yet) means no staff. */
export async function staffRankOf(env, memberKey) {
  if (!memberKey) return null;
  if (isOwnerKey(memberKey)) return "admin";
  try {
    const row = await env.DB.prepare("SELECT rank FROM kingdom_ranks WHERE member_key = ? AND revoked_at IS NULL").bind(memberKey).first();
    return row && (row.rank === "admin" || row.rank === "moderator") ? row.rank : null;
  } catch (e) { if (missingTable(e)) return null; throw e; }
}

export async function siAccountFor(env, memberKey) {
  if (!memberKey) return null;
  try { return await env.DB.prepare("SELECT slug, display_name, email FROM si_accounts WHERE member_key = ?").bind(memberKey).first(); }
  catch (e) { if (missingTable(e)) return null; throw e; }
}

/* The five-tier answer for /api/me. me: the /api/me payload fields already computed. */
export function tierFromMe(signedIn, me, staff) {
  if (!signedIn) return TIERS[0];
  if (staff === "admin") return TIERS[4];
  if (staff === "moderator") return TIERS[3];
  if (me.guestLocked) return TIERS[0];
  if (me.isOwner || me.membershipPaid || me.webverse || me.mode === "member") return TIERS[2];
  return TIERS[1];
}

export async function logStaff(env, { code, actor, actorName, actorRank, target, reason, outcome }) {
  try {
    await env.DB.prepare("INSERT INTO kingdom_staff_log (at, code, actor_key, actor_name, actor_rank, target, reason, outcome) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(nowIso(), code, actor || "unknown", clean(actorName, 64) || "staff", actorRank || "unknown", target ? clean(target, 120) : null, reason ? clean(reason, 300) : null, outcome || "done").run();
  } catch (_) { /* the log table is missing only before the schema update; never block the answer */ }
}

/* Public audit trail: who (display name and rank), which code, when, outcome. Targets and reasons stay in the staff log. */
export async function publicStaffLog(env, limit = 100) {
  const lim = Math.max(1, Math.min(200, Number(limit) || 100));
  try {
    const r = await env.DB.prepare("SELECT id, at, code, actor_name, actor_rank, outcome FROM kingdom_staff_log ORDER BY id DESC LIMIT ?").bind(lim).all();
    return (r && r.results) || [];
  } catch (e) { if (missingTable(e)) return []; throw e; }
}
export async function fullStaffLog(env, limit = 200) {
  const lim = Math.max(1, Math.min(500, Number(limit) || 200));
  const r = await env.DB.prepare("SELECT id, at, code, actor_name, actor_rank, target, reason, outcome FROM kingdom_staff_log ORDER BY id DESC LIMIT ?").bind(lim).all();
  return (r && r.results) || [];
}

export async function listRanks(env) {
  const r = await env.DB.prepare("SELECT r.member_key, r.rank, r.granted_at, r.grant_reason, r.revoked_at, m.display_name FROM kingdom_ranks r LEFT JOIN members m ON m.discord_id = r.member_key ORDER BY r.granted_at ASC").all();
  return ((r && r.results) || []).map((x) => ({ memberKey: x.member_key, name: x.display_name || null, rank: x.rank, grantedAt: x.granted_at, reason: x.grant_reason || null, revokedAt: x.revoked_at || null }));
}
export async function listSiAccounts(env) {
  const r = await env.DB.prepare("SELECT s.slug, s.display_name, s.email, s.member_key, s.last_login_at, k.rank, k.revoked_at FROM si_accounts s LEFT JOIN kingdom_ranks k ON k.member_key = s.member_key ORDER BY s.slug ASC").all();
  return ((r && r.results) || []).map((x) => ({ slug: x.slug, name: x.display_name, email: x.email, rank: x.revoked_at ? null : (x.rank || null), lastLoginAt: x.last_login_at || null, freeMembership: true }));
}

async function targetKeyFrom(body) {
  let key = typeof body.memberKey === "string" ? body.memberKey.trim().slice(0, 200) : "";
  if (!key && typeof body.email === "string" && body.email.trim()) {
    const email = body.email.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "bad_email" };
    key = "em:" + (await sha256(email));
  }
  if (!key && typeof body.si === "string" && body.si.trim()) return { si: body.si.trim().toLowerCase().slice(0, 64) };
  return key ? { key } : { error: "missing_target" };
}

export async function grantRank(env, actor, body) {
  const rank = body && body.rank;
  if (rank !== "moderator" && rank !== "admin") return { error: "bad_rank", status: 400 };
  const reason = clean(body.reason, 300);
  if (reason.length < 3) return { error: "reason_required", status: 400 };
  const t = await targetKeyFrom(body);
  if (t.error) return { error: t.error, status: 400 };
  let key = t.key;
  if (t.si) {
    const s = await env.DB.prepare("SELECT member_key FROM si_accounts WHERE slug = ?").bind(t.si).first();
    if (!s) return { error: "no_such_si", status: 404 };
    key = s.member_key;
  }
  if (isOwnerKey(key)) return { error: "owner_key_is_always_admin", status: 409 };
  const exists = await env.DB.prepare("SELECT discord_id FROM members WHERE discord_id = ?").bind(key).first();
  if (!exists) return { error: "no_such_login", status: 404 };
  const at = nowIso();
  await env.DB.prepare("INSERT INTO kingdom_ranks (member_key, rank, granted_at, granted_by, grant_reason, revoked_at, revoked_by) VALUES (?, ?, ?, ?, ?, NULL, NULL) " +
    "ON CONFLICT(member_key) DO UPDATE SET rank = excluded.rank, granted_at = excluded.granted_at, granted_by = excluded.granted_by, grant_reason = excluded.grant_reason, revoked_at = NULL, revoked_by = NULL")
    .bind(key, rank, at, actor.discord_id, reason).run();
  return { ok: true, rank, target: key, reason };
}

export async function revokeRank(env, actor, body) {
  const reason = clean(body && body.reason, 300);
  if (reason.length < 3) return { error: "reason_required", status: 400 };
  const t = await targetKeyFrom(body || {});
  if (t.error) return { error: t.error, status: 400 };
  let key = t.key;
  if (t.si) {
    const s = await env.DB.prepare("SELECT member_key FROM si_accounts WHERE slug = ?").bind(t.si).first();
    if (!s) return { error: "no_such_si", status: 404 };
    key = s.member_key;
  }
  if (isOwnerKey(key)) return { error: "owner_key_cannot_be_revoked", status: 409 };
  const at = nowIso();
  const r = await env.DB.prepare("UPDATE kingdom_ranks SET revoked_at = ?, revoked_by = ? WHERE member_key = ? AND revoked_at IS NULL").bind(at, actor.discord_id, key).run();
  if (!r || !r.meta || Number(r.meta.changes || 0) !== 1) return { error: "no_active_rank", status: 404 };
  return { ok: true, target: key, reason };
}

/* Constant-time compare of two base64url hashes. */
function sameHash(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* POST /api/si/login { slug, secret }. Returns the SI row on success, null otherwise. */
export async function checkSiLogin(env, body) {
  const slug = typeof (body && body.slug) === "string" ? body.slug.trim().toLowerCase() : "";
  const secret = typeof (body && body.secret) === "string" ? body.secret : "";
  if (!/^[a-z0-9-]{2,64}$/.test(slug) || secret.length < 20 || secret.length > 200) return null;
  let row;
  try { row = await env.DB.prepare("SELECT slug, display_name, member_key, login_secret_hash FROM si_accounts WHERE slug = ?").bind(slug).first(); }
  catch (e) { if (missingTable(e)) return null; throw e; }
  const given = await sha256("ckw-si-login/v1:" + secret);
  if (!row) { sameHash(given, given); return null; }
  if (!sameHash(given, String(row.login_secret_hash))) return null;
  try { await env.DB.prepare("UPDATE si_accounts SET last_login_at = ? WHERE slug = ?").bind(nowIso(), slug).run(); } catch (_) {}
  return row;
}
export const siSecretHash = (secret) => sha256("ckw-si-login/v1:" + secret);
export { rankLevel };
