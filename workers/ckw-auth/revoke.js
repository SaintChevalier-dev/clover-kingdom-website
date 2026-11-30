// Owner-only membership revoke / unrevoke.
// Access ends immediately. Stripe cancel runs in test mode; the live cancel path is coded
// but stays inert until STRIPE_LIVE_CHARGES=1 (go-live). Reversible by the owner.

import { chargesAllowed, membershipRow, stripeMode, stripeRequest, stripeSecret, upsertBilling } from "./billing.js";
import {
  aliasKeys, appendRevocation, cleanReason, emailHashSubject, isRevokedForMember,
  memberKeyHash, resolveMemberByHash,
} from "./revoke-state.js";

function now() { return new Date().toISOString(); }

async function endSessions(env, memberKey, t) {
  try {
    await env.DB.prepare(
      "UPDATE members SET blocked = 1, session_epoch = session_epoch + 1, updated_at = ? WHERE discord_id = ?"
    ).bind(t, memberKey).run();
  } catch (_) { /* still try sessions */ }
  try {
    await env.DB.prepare(
      "UPDATE sessions SET revoked_at = ? WHERE discord_id = ? AND revoked_at IS NULL"
    ).bind(t, memberKey).run();
  } catch (_) { /* ignore */ }
}

async function clearBlock(env, memberKey, t) {
  try {
    await env.DB.prepare(
      "UPDATE members SET blocked = 0, updated_at = ? WHERE discord_id = ?"
    ).bind(t, memberKey).run();
  } catch (_) { /* ignore */ }
}

export async function cancelSubscriptionForRevoke(env, subscriptionId, request = stripeRequest) {
  if (!subscriptionId) return { skipped: "no_subscription" };
  const mode = stripeMode(stripeSecret(env));
  if (mode === "live" && !chargesAllowed(env)) {
    return { skipped: "live_inert", subscriptionId };
  }
  if (mode !== "test" && !chargesAllowed(env)) {
    return { skipped: "charges_disabled" };
  }
  if (!mode) return { skipped: "missing_stripe_key" };
  const got = await request(env, "DELETE", "/v1/subscriptions/" + encodeURIComponent(subscriptionId));
  if (got.error) return { error: got.error, status: got.status || 502, subscriptionId };
  return { ok: true, canceled: true, subscriptionId, mode };
}

async function subjectsFor(env, memberKey) {
  const extras = await aliasKeys(env, memberKey);
  const email = emailHashSubject(memberKey);
  const fromAliases = extras.filter((k) => typeof k === "string" && k.startsWith("em:"));
  return { extras, emailHash: email || fromAliases[0] || null };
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
  const t = now();
  const keyHash = await memberKeyHash(memberKey);
  const { emailHash } = await subjectsFor(env, memberKey);
  await endSessions(env, memberKey, t);
  let stripe = { skipped: "no_subscription" };
  let row = null;
  try { row = await membershipRow(env, memberKey); } catch (_) { row = null; }
  if (row && row.stripe_subscription_id) {
    stripe = await cancelSubscriptionForRevoke(env, row.stripe_subscription_id, request);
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
  await appendRevocation(env, {
    member_key: memberKey,
    member_key_hash: keyHash,
    email_hash: emailHash,
    action: "revoke",
    reason,
    at: t,
    by_member_key: owner.discord_id,
  });
  return { ok: true, memberKeyHash: keyHash, revoked: true, at: t, stripe };
}

export async function ownerUnrevoke(env, owner, body) {
  const hash = typeof body.memberKeyHash === "string" ? body.memberKeyHash.trim() : "";
  if (!hash) return { error: "missing_member_hash", status: 400 };
  const reason = cleanReason(body.reason, "unrevoked");
  if (reason == null) return { error: "bad_reason", status: 400 };
  let member = await resolveMemberByHash(env, hash);
  if (!member || !member.discord_id) return { error: "not_found", status: 404 };
  const memberKey = member.discord_id;
  if (!(await isRevokedForMember(env, memberKey))) return { error: "not_revoked", status: 409 };
  const t = now();
  const keyHash = await memberKeyHash(memberKey);
  const { emailHash } = await subjectsFor(env, memberKey);
  await clearBlock(env, memberKey, t);
  await appendRevocation(env, {
    member_key: memberKey,
    member_key_hash: keyHash,
    email_hash: emailHash,
    action: "unrevoke",
    reason,
    at: t,
    by_member_key: owner.discord_id,
  });
  return { ok: true, memberKeyHash: keyHash, revoked: false, at: t };
}

export { isRevokedForMember, memberKeyHash, resolveMemberByHash };
