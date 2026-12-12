// Membership revoke / unrevoke, shared by the owner (conduct) and by Stripe refund and dispute events.
// Access ends immediately. Stripe cancel runs in test mode; the live cancel path is coded
// but stays inert until STRIPE_LIVE_CHARGES=1 (go-live). Reversible by the owner, one revocation at a time.
//
// Revoke does NOT touch members.blocked (that column belongs to bans). It ends the member's sessions,
// and every login door, sage-pass check and session lookup re-reads the revocation log.

import { billingAcrossGroup, chargesAllowed, membershipRow, stripeMode, stripeRequest, stripeSecret, upsertBilling } from "./billing.js";
import { isOwnerKey } from "./owner-keys.js";
import { revokeSeatKey, seatColumnsMissing } from "./seat-key.js";
import {
  activeRevocations, activeRevocationsForMember, aliasKeys, appendRevocation, cleanReason, emailHashSubject,
  isRevokedForMember, memberKeyHash, resolveMemberByHash,
} from "./revoke-state.js";

function now() { return new Date().toISOString(); }

async function endSessions(env, memberKey, t) {
  try {
    await env.DB.prepare(
      "UPDATE members SET session_epoch = session_epoch + 1, updated_at = ? WHERE discord_id = ?"
    ).bind(t, memberKey).run();
  } catch (_) { /* still try sessions */ }
  try {
    await env.DB.prepare(
      "UPDATE sessions SET revoked_at = ? WHERE discord_id = ? AND revoked_at IS NULL"
    ).bind(t, memberKey).run();
  } catch (_) { /* ignore */ }
}

export async function cancelSubscriptionForRevoke(env, subscriptionId, request = stripeRequest) {
  if (!subscriptionId) return { skipped: "no_subscription" };
  const mode = stripeMode(stripeSecret(env));
  if (!mode) return { skipped: "missing_stripe_key" };
  if (mode === "live" && !chargesAllowed(env)) {
    return { skipped: "live_inert", subscriptionId };
  }
  if (mode !== "test" && !chargesAllowed(env)) {
    return { skipped: "charges_disabled" };
  }
  const got = await request(env, "DELETE", "/v1/subscriptions/" + encodeURIComponent(subscriptionId));
  // 404 means the subscription is already gone on Stripe's side: that is the state we wanted.
  if (got.error && got.status === 404) return { ok: true, canceled: true, alreadyGone: true, subscriptionId, mode };
  if (got.error) return { error: got.error, status: got.status || 502, subscriptionId };
  return { ok: true, canceled: true, subscriptionId, mode };
}

// A cancel that failed or was inert (before go-live) is kept as a pending marker on the revoke row.
function cancelIsPending(stripe) {
  return !!(stripe && (stripe.error || (stripe.skipped && stripe.skipped !== "no_subscription")));
}

// BR14: a second paid subscription for a member who is already active. Cancels the NEWER subscription on Stripe
// (same cancel as revoke: 404 = already gone, inert before go-live) and records it with a pending marker so the
// retry below finishes the job. The member's original subscription stays tracked. No refund is issued here;
// the log line is for the owner. Returns { recorded, pending, stripe }.
export async function cancelDuplicateSubscription(env, { memberKey, keptId, dupId, customer }, request = stripeRequest) {
  let stripe;
  try {
    stripe = await cancelSubscriptionForRevoke(env, dupId, request);
  } catch (_) {
    stripe = { error: "cancel_threw", status: 502, subscriptionId: dupId };
  }
  const pending = cancelIsPending(stripe);
  const t = now();
  let recorded = true;
  try {
    await env.DB.prepare(
      "INSERT INTO stripe_duplicate_subs (stripe_subscription_id, member_key, kept_subscription_id, stripe_customer_id, at, stripe_cancel_pending, stripe_cancel_error, canceled_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(stripe_subscription_id) DO UPDATE SET " +
      "stripe_cancel_pending = excluded.stripe_cancel_pending, stripe_cancel_error = excluded.stripe_cancel_error, canceled_at = excluded.canceled_at"
    ).bind(dupId, memberKey, keptId, customer || null, t, pending ? 1 : 0,
      pending ? String(stripe.error || stripe.skipped || "pending").slice(0, 120) : null, pending ? null : t).run();
  } catch (err) {
    recorded = false;
    console.error("[billing][duplicate-sub] could not record the duplicate (migration 0009 not applied?): " + String((err && err.message) || err).slice(0, 160));
  }
  return { recorded, pending, stripe };
}

// Pending duplicate cancels (stripe_duplicate_subs). Never cancels the subscription the member is tracked on.
async function retryPendingDuplicateCancels(env, request, limit) {
  let rows = [];
  try {
    rows = ((await env.DB.prepare(
      "SELECT stripe_subscription_id, member_key, kept_subscription_id FROM stripe_duplicate_subs WHERE stripe_cancel_pending = 1 ORDER BY at LIMIT " + Number(limit)
    ).bind().all()).results) || [];
  } catch (_) { return { retried: 0, done: 0, still: 0 }; }
  let done = 0, still = 0;
  for (const r of rows) {
    // F1: a pending revoked_member cancel (E3) must not run once the owner has undone the revocation.
    // Check the revocation log across the linked group first. Read failed: keep it pending, do not cancel (fail closed
    // for the cancel, the member keeps their subscription until a later retry can tell). Undone: skip the cancel and
    // resolve the row with a reason in the retry marker (no delete; the row itself stays).
    if (r.kept_subscription_id === "revoked_member") {
      const list = await activeRevocationsForMember(env, r.member_key);
      if (list.failed) { still++; continue; }
      if (list.length === 0) {
        try {
          await env.DB.prepare("UPDATE stripe_duplicate_subs SET stripe_cancel_pending = ?, stripe_cancel_error = ?, canceled_at = ? WHERE stripe_subscription_id = ?")
            .bind(0, "skipped: revocation undone", null, r.stripe_subscription_id).run();
        } catch (_) { /* leave the marker as it was */ }
        console.error("[billing][revoked-member-sub] pending cancel skipped: the revocation was undone. subscription=" + String(r.stripe_subscription_id).slice(0, 60));
        done++;
        continue;
      }
    }
    // G1: the subscription this member keeps may be tracked under a linked key. Look across the linked group, and if
    // that read fails keep the cancel pending (never cancel a subscription that might be the one being paid for).
    const grp = await billingAcrossGroup(env, r.member_key);
    if (grp.failed) { still++; continue; }
    const tracked = grp.row;
    let result;
    if (tracked && tracked.stripe_subscription_id === r.stripe_subscription_id && r.kept_subscription_id !== "revoked_member") result = { ok: true, tracked: true };
    else result = await cancelSubscriptionForRevoke(env, r.stripe_subscription_id, request);
    const ok = !!(result && result.ok);
    try {
      await env.DB.prepare("UPDATE stripe_duplicate_subs SET stripe_cancel_pending = ?, stripe_cancel_error = ?, canceled_at = ? WHERE stripe_subscription_id = ?")
        .bind(ok ? 0 : 1, ok ? null : String(result.error || result.skipped || "pending").slice(0, 120), ok ? now() : null, r.stripe_subscription_id).run();
    } catch (_) { /* leave the marker as it was */ }
    if (ok) done++; else still++;
  }
  return { retried: rows.length, done, still };
}

// Retry pending Stripe cancels. Called at the start of each webhook and each owner revoke/unrevoke call.
// A revocation that has since been undone is not canceled on Stripe; its marker is just cleared.
export async function retryPendingCancels(env, request = stripeRequest, limit = 10) {
  let dups = { retried: 0, done: 0, still: 0 };
  try { dups = await retryPendingDuplicateCancels(env, request, limit); } catch (_) { /* never blocks */ }
  let rows = [];
  try {
    rows = ((await env.DB.prepare(
      "SELECT id, member_key, stripe_subscription_id FROM member_revocations " +
      "WHERE action = 'revoke' AND stripe_cancel_pending = 1 ORDER BY id LIMIT " + Number(limit)
    ).bind().all()).results) || [];
  } catch (_) { return { retried: dups.retried, done: dups.done, still: dups.still }; }
  let done = 0, still = 0;
  for (const r of rows) {
    let result;
    const list = await activeRevocationsForMember(env, r.member_key);
    if (list.failed) { still++; continue; } // do not cancel, do not clear the marker, try again later
    const active = list.some((a) => Number(a.id) === Number(r.id));
    if (!active) result = { ok: true, undone: true };
    else result = await cancelSubscriptionForRevoke(env, r.stripe_subscription_id, request);
    const ok = !!(result && (result.ok || result.skipped === "no_subscription"));
    try {
      await env.DB.prepare("UPDATE member_revocations SET stripe_cancel_pending = ?, stripe_cancel_error = ? WHERE id = ?")
        .bind(ok ? 0 : 1, ok ? null : String(result.error || result.skipped || "pending").slice(0, 120), r.id).run();
    } catch (_) { /* leave the marker as it was */ }
    if (ok) done++; else still++;
  }
  return { retried: rows.length + dups.retried, done: done + dups.done, still: still + dups.still };
}

async function subjectsFor(env, memberKey) {
  const extras = await aliasKeys(env, memberKey);
  const email = emailHashSubject(memberKey);
  const fromAliases = extras.filter((k) => typeof k === "string" && k.startsWith("em:"));
  return { extras, emailHash: email || fromAliases[0] || null };
}

// The one revoke path. Used by the owner (conduct) and by Stripe refund/dispute handling.
// Ends sessions, cancels the Stripe subscription (or marks the cancel pending), sets billing to canceled,
// and appends a revocation row. Membership stays revoked locally even when the Stripe cancel fails.
export async function revokeMember(env, memberKey, { reason, byKey, request = stripeRequest, dedupeReason = false } = {}) {
  const t = now();
  if (dedupeReason) {
    const existing = await activeRevocationsForMember(env, memberKey);
    if (existing.failed) {
      // C4: the log could not be read, so a duplicate cannot be ruled out. Refuse with a retryable 503 instead
      // of appending a possible duplicate revoke row. Nothing is written.
      return { error: "revocation_check_unavailable", status: 503 };
    }
    const dup = existing.find((r) => r.reason === reason);
    if (dup) return { ok: true, duplicate: true, revocationId: Number(dup.id), revoked: true };
  }
  const keyHash = await memberKeyHash(memberKey);
  const { emailHash } = await subjectsFor(env, memberKey);
  await endSessions(env, memberKey, t);
  let stripe = { skipped: "no_subscription" };
  let row = null;
  try { row = await membershipRow(env, memberKey); } catch (_) { row = null; }
  if (row && row.stripe_subscription_id) {
    try {
      stripe = await cancelSubscriptionForRevoke(env, row.stripe_subscription_id, request);
    } catch (_) {
      stripe = { error: "cancel_threw", status: 502, subscriptionId: row.stripe_subscription_id };
    }
  }
  try {
    await upsertBilling(env, {
      member_key: memberKey,
      stripe_customer_id: row && row.stripe_customer_id,
      stripe_subscription_id: row && row.stripe_subscription_id,
      status: "canceled",
      price_id: row && row.price_id,
      current_period_end: row && row.current_period_end,
    });
  } catch (_) { /* billing table may be absent; access is still off */ }
  const pending = cancelIsPending(stripe);
  const ins = await appendRevocation(env, {
    member_key: memberKey,
    member_key_hash: keyHash,
    email_hash: emailHash,
    action: "revoke",
    reason,
    at: t,
    by_member_key: byKey,
    stripe_subscription_id: row && row.stripe_subscription_id,
    stripe_cancel_pending: pending,
    stripe_cancel_error: pending ? String(stripe.error || stripe.skipped || "pending").slice(0, 120) : null,
  });
  return { ok: true, memberKeyHash: keyHash, revoked: true, at: t, stripe, stripeCancelPending: pending, revocationId: ins.id };
}

export async function ownerRevoke(env, owner, body, request = stripeRequest) {
  const hash = typeof body.memberKeyHash === "string" ? body.memberKeyHash.trim() : "";
  if (!hash) return { error: "missing_member_hash", status: 400 };
  const reason = cleanReason(body.reason);
  if (reason == null || !reason) return { error: "missing_reason", status: 400 };
  const member = await resolveMemberByHash(env, hash);
  if (!member || !member.discord_id) return { error: "not_found", status: 404 };
  const memberKey = member.discord_id;
  if (memberKey === owner.discord_id) return { error: "cannot_revoke_owner", status: 400 };
  // Knight: refuse every owner key (Discord, email, GitHub), not only the session's own key, before any write,
  // retry or Stripe call. Otherwise the owner could lock out one of their other doors and cancel its billing.
  if (isOwnerKey(memberKey)) return { error: "owner_key_cannot_be_revoked", status: 409 };
  try { await retryPendingCancels(env, request); } catch (_) { /* never blocks a revoke */ }
  const out = await revokeMember(env, memberKey, { reason, byKey: owner.discord_id, request });
  // body.revokeSeatKey === true: the same owner action also burns the seat key (permanent, see below).
  if (out && !out.error && body.revokeSeatKey === true) out.seatKey = await revokeSeatKeyWithMembership(env, owner, memberKey, reason);
  return out;
}

// Knight fix 2 (2026-12-12): one owner action can cut both. Every membership revoke already rejects the session,
// sage-pass and every login door (revocationGate), and index.js sessionMember now also rejects a revoked seat key, so
// either revocation alone ends paid access. With revokeSeatKey: true the conduct revoke also writes the seat key
// revocation in the same call. Seat-key revocation is permanent on the login row (migration 0010 trigger), so it is
// opt-in here: a plain conduct revoke stays reversible by ownerUnrevoke (move1 rule), a burned seat key never comes
// back. Refund/dispute revokes never touch the key.
async function revokeSeatKeyWithMembership(env, owner, memberKey, reason) {
  try {
    return await revokeSeatKey(env, owner, { memberKey, reason }, { isOwnerKey });
  } catch (e) {
    if (seatColumnsMissing(e)) return { skipped: "seat_key_columns_missing" };
    console.error("[revoke][seat-key] seat key revoke failed after membership revoke");
    return { error: "seat_key_revoke_failed" };
  }
}

// Undo ONE revocation: body.revocationId names it; with no id the most recent active one is undone.
// Any other active revocation (an earlier conduct revoke, a refund or dispute revoke) stays in force.
export async function ownerUnrevoke(env, owner, body, request = stripeRequest) {
  const hash = typeof body.memberKeyHash === "string" ? body.memberKeyHash.trim() : "";
  if (!hash) return { error: "missing_member_hash", status: 400 };
  const reason = cleanReason(body.reason, "unrevoked");
  if (reason == null) return { error: "bad_reason", status: 400 };
  const member = await resolveMemberByHash(env, hash);
  if (!member || !member.discord_id) return { error: "not_found", status: 404 };
  const memberKey = member.discord_id;
  const active = await activeRevocationsForMember(env, memberKey);
  if (active.failed) return { error: "revocation_log_unavailable", status: 503 };
  if (!active.length) return { error: "not_revoked", status: 409 };
  let target = active[active.length - 1];
  if (body.revocationId !== undefined && body.revocationId !== null) {
    const want = Number(body.revocationId);
    target = Number.isInteger(want) ? active.find((r) => Number(r.id) === want) : null;
    if (!target) return { error: "revocation_not_active", status: 404, activeRevocationIds: active.map((r) => Number(r.id)) };
  }
  const t = now();
  const keyHash = await memberKeyHash(memberKey);
  const { emailHash } = await subjectsFor(env, memberKey);
  const ins = await appendRevocation(env, {
    member_key: memberKey,
    member_key_hash: keyHash,
    email_hash: emailHash,
    action: "unrevoke",
    reason,
    at: t,
    by_member_key: owner.discord_id,
    target_id: Number(target.id),
  });
  // F1: retry pending cancels only AFTER the unrevoke row is written, so a pending cancel for a revocation that
  // was just undone is seen as undone and skipped (it used to run before the insert and canceled anyway).
  try { await retryPendingCancels(env, request); } catch (_) { /* ignore */ }
  const remaining = active.filter((r) => Number(r.id) !== Number(target.id));
  return {
    ok: true, memberKeyHash: keyHash, revoked: remaining.length > 0, at: t,
    undoneRevocationId: Number(target.id), unrevokeId: ins.id,
    remainingRevocationIds: remaining.map((r) => Number(r.id)),
  };
}

export { activeRevocations, isRevokedForMember, memberKeyHash, resolveMemberByHash };
