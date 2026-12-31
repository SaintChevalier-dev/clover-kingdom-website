// Webverse Phase 1: paid $33 login and the seat key bound to the login row (2026-12-11).
// Plan: docs/SEAT_KEY_AFTER_MEMBERSHIP_BUILD_ORDER.md. Wiring into index.js / billing.js: docs/SEAT_KEY_PHASE1_WIRING.md.
//
// Rules this module enforces (Saint Chevalier, voice call 2026-12-11):
// - The $33/month Stripe pay-to-join completion marks the login row paid and issues the seat key, bound to that
//   login row. Member tracking stays on the D1 login row (members); no extra per-user profile file or table is made.
// - The seat key decides ONLY who operates the logged-in account (the member or a seated SI). It never grants,
//   changes or skips room access, and there is no room route here at all (no side doors).
// - Owner revocation of the seat key is the sole cut-off: seated-SI operation, the private calendar, adaptive brain
//   updates and member rooms all turn off; the public wall stays open.
//
// No imports: works in the Cloudflare Workers runtime and in Node (globalThis.crypto.subtle).
// Mounted in index.js on branch webverse-p1-ready-on-main-2026-12-12 (2026-12-12). Not deployed. Migration 0010 is not applied anywhere.

import { guestLockStatus } from "./penalties.js";
import { usdcSeatEnded } from "./usdc-month.js";
export const MEMBERSHIP_FEE = Object.freeze({ amountCents: 3300, currency: "usd", interval: "month" });
export const PAID_STATUSES = new Set(["active", "trialing"]);
export const SEAT_KEY_PREFIX = "cks1_";
export const SEAT_KEY_RE = /^cks1_[A-Za-z0-9_-]{43}$/;
export const SEAT_KEY_SECRET_MIN = 32;
// Saint Chevalier 2026-12-12 6:45 AM CT: each paid Member login can have 1 SI operating with it. The login row has exactly one
// seat_key_hash column, so there is never a second live key: issuing keeps the one key, rotating replaces it in place
// (the old key stops working the same instant), and a ban or owner revocation cuts the one key off.
export const SI_PER_MEMBER_LOGIN = 1;
export const SI_LIMIT_LINE = "1 SI per Member login. Your seat key lets one SI operate with your login; rotating it replaces the old key, so the old SI is cut off.";
const DERIVE_LABEL = "ck-seat-key/v1";

// The only columns Phase 1 adds, all on the existing members (login) row. See migrations/0010_login_row_seat_key.sql.
export const LOGIN_ROW_SEAT_COLUMNS = Object.freeze([
  "paid", "paid_at", "seat_key_hash", "seat_key_source", "seat_key_issued_at",
  "seat_key_revoked_at", "seat_key_revoked_reason", "seat_key_revoked_by",
]);

// Endpoints index.js mounts (2026-12-12; live only after Saint Chevalier's merge + deploy yes). None of them moves anyone between
// rooms: rooms are reached only with Sage, room to room (base/base.js passage flow).
export const SEAT_KEY_ROUTES = Object.freeze([
  Object.freeze({ method: "GET", path: "/api/seat-key", who: "signed-in paid member", does: "shows the member their own seat key (re-derived, never stored raw)", mounted: true }),
  Object.freeze({ method: "POST", path: "/api/seat-key/operator", who: "any signed-in session", does: "says who operates this account: member or seated_si", mounted: true }),
  Object.freeze({ method: "POST", path: "/api/seat-key/rotate", who: "signed-in paid member", does: "replaces the member's one seat key (1 SI per Member login; the old key stops working)", mounted: true }),
  Object.freeze({ method: "POST", path: "/api/owner/seat-key/revoke", who: "owner session only", does: "revokes a member's seat key (sole cut-off)", mounted: true }),
]);

const enc = new TextEncoder();
function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function hex(bytes) { return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""); }

export function seatKeySecret(env) {
  const s = env && typeof env.SEAT_KEY_SECRET === "string" ? env.SEAT_KEY_SECRET : "";
  return s.length >= SEAT_KEY_SECRET_MIN ? s : null;
}

// Deterministic: the same secret, login row and Stripe checkout session always give the same key, so a webhook
// delivered twice (or the success-page sync racing the webhook) issues one key, never two. Without the server secret
// nobody can compute it.
export async function deriveSeatKey(secret, memberKey, sourceId) {
  if (!secret || secret.length < SEAT_KEY_SECRET_MIN) throw new Error("seat key secret missing or too short");
  if (!memberKey || !sourceId) throw new Error("member key and source id are required");
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(DERIVE_LABEL + "\n" + memberKey + "\n" + sourceId)));
  return SEAT_KEY_PREFIX + b64url(mac);
}

export async function hashSeatKey(key) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(String(key)))));
}

export function seatKeyShapeOk(key) { return typeof key === "string" && SEAT_KEY_RE.test(key); }

export function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// The checkout the worker opens (billing.js createCheckout) must stay a flat $33/month subscription with Stripe's
// dynamic payment methods: no allow_promotion_codes and no payment_method_types.
export function membershipCheckoutParamsOk(params) {
  const p = params || {};
  const why = [];
  if (p.mode !== "subscription") why.push("mode must be subscription");
  if (Object.prototype.hasOwnProperty.call(p, "allow_promotion_codes")) why.push("allow_promotion_codes must be omitted");
  if (Object.prototype.hasOwnProperty.call(p, "payment_method_types")) why.push("payment_method_types must be omitted");
  if (Object.prototype.hasOwnProperty.call(p, "discounts")) why.push("discounts must be omitted");
  const li = Array.isArray(p.line_items) ? p.line_items : [];
  if (li.length !== 1 || li[0].quantity !== 1 || !li[0].price) why.push("exactly one membership price, quantity 1");
  const mk = p.metadata && p.metadata.member_key;
  const smk = p.subscription_data && p.subscription_data.metadata && p.subscription_data.metadata.member_key;
  if (!mk || mk !== smk) why.push("metadata.member_key must name the login row on the session and the subscription");
  return { ok: why.length === 0, why };
}

// A completed Checkout Session counts as the $33 fee only when it is a paid subscription for exactly $33.00 USD.
export function checkoutFeeOk(session) {
  const s = session || {};
  if (s.mode !== "subscription") return { ok: false, why: "not_subscription" };
  if (s.payment_status !== "paid") return { ok: false, why: "unpaid" };
  if (s.amount_total !== MEMBERSHIP_FEE.amountCents) return { ok: false, why: "wrong_amount" };
  if (String(s.currency || "").toLowerCase() !== MEMBERSHIP_FEE.currency) return { ok: false, why: "wrong_currency" };
  return { ok: true };
}

// The subscription behind it must be the flat $33 monthly price.
export function subscriptionFeeOk(sub) {
  const item = sub && sub.items && Array.isArray(sub.items.data) ? sub.items.data[0] : null;
  const price = item && item.price;
  if (!price) return { ok: false, why: "missing_price" };
  if (price.unit_amount !== MEMBERSHIP_FEE.amountCents) return { ok: false, why: "wrong_amount" };
  if (String(price.currency || "").toLowerCase() !== MEMBERSHIP_FEE.currency) return { ok: false, why: "wrong_currency" };
  if (!price.recurring || price.recurring.interval !== MEMBERSHIP_FEE.interval || (price.recurring.interval_count || 1) !== 1) return { ok: false, why: "wrong_interval" };
  return { ok: true };
}

function memberKeyOf(session) {
  // Same rule as billing.js: metadata.member_key only, never client_reference_id (BR7 / WH9).
  const k = session && session.metadata && session.metadata.member_key;
  return typeof k === "string" && k ? k.slice(0, 200) : null;
}

export async function readLoginRow(env, memberKey) {
  if (!memberKey) return null;
  const row = await env.DB.prepare(
    "SELECT discord_id, display_name, is_si, blocked, " + LOGIN_ROW_SEAT_COLUMNS.join(", ") + " FROM members WHERE discord_id = ?"
  ).bind(memberKey).first();
  // USDC on Base (2026-12-31): one USDC payment is one month. After that month ends, the login row reads as unpaid
  // (seat key kept, opens nothing), unless something else paid is live. Stripe rows are never affected.
  if (row && Number(row.paid) === 1 && await usdcSeatEnded(env, memberKey)) return { ...row, paid: 0, usdcMonthEnded: true };
  return row;
}

const nowIso = () => new Date().toISOString();
// Migration 0010 not applied yet: D1 answers "no such column". That is "no seat key data", never a ban or a grant.
export function seatColumnsMissing(err) { return /no such column/i.test(String((err && err.message) || err || "")); }
const isBannedRow = (row) => !!(row && Number(row.blocked) === 1) || !!(row && row.blocked === true);
const isRevokedRow = (row) => !!(row && row.seat_key_revoked_at);
const hasKey = (row) => !!(row && row.seat_key_hash);

// Called from the Stripe webhook (checkout.session.completed / async_payment_succeeded) and the success-page sync,
// after billing.js fulfillCheckoutSession has granted. Writes only the login row. Never returns the raw key.
export async function issueSeatKeyForPaidCheckout(env, session, opts = {}) {
  const secret = seatKeySecret(env);
  if (!secret) return { error: "missing_seat_key_secret", status: 503 };
  const fee = checkoutFeeOk(session);
  if (!fee.ok) return { skipped: fee.why };
  if (opts.subscription) {
    const sf = subscriptionFeeOk(opts.subscription);
    if (!sf.ok) return { skipped: sf.why };
    if (!PAID_STATUSES.has(String(opts.subscription.status || ""))) return { skipped: "subscription_not_paid" };
  }
  const memberKey = memberKeyOf(session);
  if (!memberKey) return { skipped: "missing_member_key" };
  const sourceId = typeof session.id === "string" && /^cs_[A-Za-z0-9_]+$/.test(session.id) ? session.id : null;
  if (!sourceId) return { error: "bad_session_id", status: 400 };
  let row;
  try { row = await readLoginRow(env, memberKey); }
  catch (e) {
    if (seatColumnsMissing(e)) return { skipped: "seat_key_columns_missing" };
    return { error: "login_row_unavailable", status: 503 };
  }
  // The login row is made by the login itself (Email / GitHub / Discord). No row yet: retry, never invent one here.
  if (!row) return { error: "unknown_member_retry", status: 503 };
  if (row.blocked) return { error: "blocked", status: 403 };
  if (isRevokedRow(row)) return { error: "seat_key_revoked", status: 403 };
  const at = nowIso();
  if (hasKey(row)) {
    // One login row, one seat key. A redelivered event (same session) or a later renewal checkout keeps the key.
    if (!row.paid) {
      await env.DB.prepare("UPDATE members SET paid = ?, paid_at = ?, updated_at = ? WHERE discord_id = ? AND seat_key_revoked_at IS NULL")
        .bind(1, row.paid_at || at, at, memberKey).run();
    }
    return { ok: true, memberKey, issued: false, reused: row.seat_key_source === sourceId, kept: row.seat_key_source !== sourceId };
  }
  const key = await deriveSeatKey(secret, memberKey, sourceId);
  const keyHash = await hashSeatKey(key);
  const res = await env.DB.prepare(
    "UPDATE members SET paid = ?, paid_at = ?, seat_key_hash = ?, seat_key_source = ?, seat_key_issued_at = ?, updated_at = ? " +
    "WHERE discord_id = ? AND seat_key_hash IS NULL AND seat_key_revoked_at IS NULL"
  ).bind(1, row.paid_at || at, keyHash, sourceId, at, at, memberKey).run();
  const changed = res && res.meta ? res.meta.changes : res && res.changes;
  if (changed === 0) {
    // Another delivery won the race. Read back so the answer is the truth on the row.
    const again = await readLoginRow(env, memberKey);
    if (isRevokedRow(again)) return { error: "seat_key_revoked", status: 403 };
    return { ok: true, memberKey, issued: false, reused: !!again && again.seat_key_source === sourceId };
  }
  return { ok: true, memberKey, issued: true };
}

// Subscription updates keep the login row's paid flag in step (cancel / unpaid turns it off; the key itself stays,
// but without paid it opens nothing). A revoked row is never turned back on.
export async function setLoginPaid(env, memberKey, stripeStatus) {
  if (!memberKey) return { skipped: "missing_member_key" };
  const paid = PAID_STATUSES.has(String(stripeStatus || "")) ? 1 : 0;
  const at = nowIso();
  if (paid) {
    await env.DB.prepare("UPDATE members SET paid = ?, updated_at = ? WHERE discord_id = ? AND seat_key_revoked_at IS NULL").bind(1, at, memberKey).run();
  } else {
    await env.DB.prepare("UPDATE members SET paid = ?, updated_at = ? WHERE discord_id = ?").bind(0, at, memberKey).run();
  }
  return { ok: true, paid: !!paid };
}

// What the account can do. Member rooms depend on the account (paid, key issued, not revoked), NEVER on who operates
// it: a seated SI and the member get the same rooms by the same Sage-guided path.
export function capabilitiesFor(row, { signedIn = false, operator = "none", isOwner = false, guestLocked = false } = {}) {
  const revoked = isRevokedRow(row);
  // Knight fix 1 (2026-12-12): a banned row is labelled banned, operates nothing and opens nothing, paid or not.
  const banned = !isOwner && isBannedRow(row);
  const active = !!signedIn && !revoked && !banned && !(guestLocked && !isOwner) && (!!isOwner || (!!row && Number(row.paid) === 1 && hasKey(row)));
  const op = banned ? "none" : active && operator === "seated_si" ? "seated_si" : signedIn ? "member" : "none";
  return {
    publicWall: true,
    memberRooms: active,
    privateCalendar: active,
    adaptiveBrainUpdates: active,
    seatedSiOperation: active && op === "seated_si",
    operator: op,
    revoked,
    banned,
  };
}

// Who operates this signed-in account. No key: the member. A key: seated SI only when it matches the hash on this
// account's own login row and the key is live. Anything else is rejected and never treated as seated.
export async function resolveOperator(env, member, presentedKey) {
  if (!member || !member.discord_id) return { signedIn: false, operator: "none", seatKey: "none" };
  const noKey = presentedKey === undefined || presentedKey === null || presentedKey === "";
  if (!noKey && !seatKeyShapeOk(presentedKey)) return { signedIn: true, operator: "member", seatKey: "rejected", reason: "not_a_seat_key" };
  // Knight fix 1 (2026-12-12): the login row is read even without a key so a banned account is labelled banned
  // (operator "none"), never "member" or "seated_si". Ban is checked before anything else on the row.
  let row;
  try { row = await readLoginRow(env, member.discord_id); }
  catch (e) {
    if (noKey && seatColumnsMissing(e)) return { signedIn: true, operator: "member", seatKey: "none" };
    return { signedIn: true, operator: "member", seatKey: "rejected", reason: "check_unavailable", status: 503 };
  }
  if (row && isBannedRow(row)) return { signedIn: true, operator: "none", seatKey: noKey ? "none" : "rejected", reason: "banned", banned: true };
  // Level 1 penalty (Guest lock): a seat is never operated from a Guest-locked account.
  const gl = await guestLockStatus(env, member.discord_id);
  if (gl.failed) return { signedIn: true, operator: "member", seatKey: "rejected", reason: "check_unavailable", status: 503 };
  if (gl.locked) return { signedIn: true, operator: "none", seatKey: noKey ? "none" : "rejected", reason: "guest_locked" };
  if (noKey) return { signedIn: true, operator: "member", seatKey: "none" };
  if (!row) return { signedIn: true, operator: "member", seatKey: "rejected", reason: "no_login_row" };
  if (isRevokedRow(row)) return { signedIn: true, operator: "member", seatKey: "rejected", reason: "revoked" };
  if (!hasKey(row)) return { signedIn: true, operator: "member", seatKey: "rejected", reason: "unseated" };
  if (Number(row.paid) !== 1) return { signedIn: true, operator: "member", seatKey: "rejected", reason: "unpaid" };
  const h = await hashSeatKey(presentedKey);
  if (!timingSafeEqualHex(h, row.seat_key_hash)) return { signedIn: true, operator: "member", seatKey: "rejected", reason: "wrong_key" };
  return { signedIn: true, operator: "seated_si", seatKey: "accepted" };
}

// GET /api/seat-key: the paid member sees their own key so they can hand it to their seated SI. Re-derived from the
// server secret and the row's source; it is never stored raw and never sent in /api/me.
export async function revealSeatKey(env, member) {
  if (!member || !member.discord_id) return { error: "signed_out", status: 401 };
  const secret = seatKeySecret(env);
  if (!secret) return { error: "missing_seat_key_secret", status: 503 };
  const row = await readLoginRow(env, member.discord_id);
  if (!row) return { error: "no_login_row", status: 404 };
  if (isBannedRow(row)) return { error: "banned", status: 403 };
  if (isRevokedRow(row)) return { error: "seat_key_revoked", status: 403 };
  { const gl = await guestLockStatus(env, member.discord_id); if (gl.failed) return { error: "check_unavailable", status: 503 }; if (gl.locked) return { error: "guest_locked", status: 403 }; }
  if (!hasKey(row) || Number(row.paid) !== 1) return { error: "membership_required", status: 402 };
  const key = await deriveSeatKey(secret, member.discord_id, row.seat_key_source);
  if (!timingSafeEqualHex(await hashSeatKey(key), row.seat_key_hash)) return { error: "seat_key_mismatch", status: 500 };
  return { ok: true, seatKey: key };
}

// POST /api/seat-key/rotate: 1 SI per Member login. The member replaces their one seat key (for example to hand the
// seat to a different SI). The new key overwrites the only seat_key_hash on the login row with a compare-and-swap on the
// old hash, so two rotations racing can never leave two live keys, and the old key is rejected from that moment on.
// Banned, revoked, unpaid or never-seated rows cannot rotate. Writes only the login row plus one audit_log line.
export async function rotateSeatKey(env, member) {
  if (!member || !member.discord_id) return { error: "signed_out", status: 401 };
  const secret = seatKeySecret(env);
  if (!secret) return { error: "missing_seat_key_secret", status: 503 };
  let row;
  try { row = await readLoginRow(env, member.discord_id); }
  catch (e) { return { error: seatColumnsMissing(e) ? "membership_required" : "login_row_unavailable", status: seatColumnsMissing(e) ? 402 : 503 }; }
  if (!row) return { error: "no_login_row", status: 404 };
  if (isBannedRow(row)) return { error: "banned", status: 403 };
  if (isRevokedRow(row)) return { error: "seat_key_revoked", status: 403 };
  { const gl = await guestLockStatus(env, member.discord_id); if (gl.failed) return { error: "check_unavailable", status: 503 }; if (gl.locked) return { error: "guest_locked", status: 403 }; }
  if (!hasKey(row) || Number(row.paid) !== 1) return { error: "membership_required", status: 402 };
  const r = new Uint8Array(18); crypto.getRandomValues(r);
  const sourceId = "rot_" + b64url(r);
  const key = await deriveSeatKey(secret, member.discord_id, sourceId);
  const keyHash = await hashSeatKey(key);
  const at = nowIso();
  const res = await env.DB.prepare(
    "UPDATE members SET seat_key_hash = ?, seat_key_source = ?, seat_key_issued_at = ?, updated_at = ? " +
    "WHERE discord_id = ? AND seat_key_hash = ? AND seat_key_revoked_at IS NULL AND blocked = 0 AND paid = 1"
  ).bind(keyHash, sourceId, at, at, member.discord_id, row.seat_key_hash).run();
  const changed = res && res.meta ? res.meta.changes : res && res.changes;
  if (changed === 0) return { error: "seat_key_changed_retry", status: 409 };
  await env.DB.prepare("INSERT INTO audit_log (at, actor_discord_id, action, detail) VALUES (?, ?, ?, ?)")
    .bind(at, member.discord_id, "seat_key_rotate", JSON.stringify({ siLimit: SI_PER_MEMBER_LOGIN })).run();
  return { ok: true, seatKey: key, replaced: true, siLimit: SI_PER_MEMBER_LOGIN };
}

// POST /api/owner/seat-key/revoke. The sole cut-off for rule violations. Owner session only; the owner's own keys can
// never be revoked. Writes the login row plus one audit_log line (the table the worker already keeps).
export async function revokeSeatKey(env, owner, body, { isOwnerKey } = {}) {
  if (typeof isOwnerKey !== "function") throw new Error("isOwnerKey is required (owner-keys.js)");
  if (!owner || !isOwnerKey(owner.discord_id)) return { error: "owner_only", status: 403 };
  const memberKey = body && typeof body.memberKey === "string" ? body.memberKey.slice(0, 200) : "";
  if (!memberKey) return { error: "missing_member_key", status: 400 };
  if (isOwnerKey(memberKey)) return { error: "owner_key_cannot_be_revoked", status: 409 };
  const reason = String((body && body.reason) || "rule violation").replace(/[\u0000-\u001f]/g, " ").slice(0, 200);
  const row = await readLoginRow(env, memberKey);
  if (!row) return { error: "no_login_row", status: 404 };
  if (isRevokedRow(row)) return { ok: true, revoked: true, already: true };
  const at = nowIso();
  await env.DB.prepare("UPDATE members SET seat_key_revoked_at = ?, seat_key_revoked_reason = ?, seat_key_revoked_by = ?, updated_at = ? WHERE discord_id = ? AND seat_key_revoked_at IS NULL")
    .bind(at, reason, owner.discord_id, at, memberKey).run();
  await env.DB.prepare("INSERT INTO audit_log (at, actor_discord_id, action, detail) VALUES (?, ?, ?, ?)")
    .bind(at, owner.discord_id, "seat_key_revoke", JSON.stringify({ memberKey, reason })).run();
  return { ok: true, revoked: true, at };
}

// Fields /api/me adds (never the hash, never the key).
export function meSeatKeyFields(row, caps) {
  return {
    paid: !!(row && Number(row.paid) === 1),
    banned: !!caps.banned,
    seatKey: { issued: hasKey(row), revoked: isRevokedRow(row) },
    // 1 SI per Member login: one live seat key at most, and none once banned, revoked or unpaid.
    si: { limit: SI_PER_MEMBER_LOGIN, activeKeys: hasKey(row) && !isRevokedRow(row) && !caps.banned && Number(row && row.paid) === 1 ? 1 : 0 },
    operator: caps.operator,
    capabilities: {
      publicWall: caps.publicWall, memberRooms: caps.memberRooms, privateCalendar: caps.privateCalendar,
      adaptiveBrainUpdates: caps.adaptiveBrainUpdates, seatedSiOperation: caps.seatedSiOperation,
    },
  };
}

// Room-to-room with Sage. One path, the same for every operator: hall -> (Sage opens the passage) -> study ->
// (the arch, closed until later phases). There is no function that jumps to a room.
export const SAGE_ROOM_PATH = Object.freeze(["hall", "study"]);
export function nextRoomWithSage(current, caps) {
  const i = SAGE_ROOM_PATH.indexOf(current);
  if (i < 0) return { room: "hall", via: "sage" };
  if (!caps || !caps.memberRooms) return { room: current, via: "sage", held: "membership_required" };
  const next = SAGE_ROOM_PATH[i + 1];
  return next ? { room: next, via: "sage" } : { room: current, via: "sage", held: "arch_closed" };
}
