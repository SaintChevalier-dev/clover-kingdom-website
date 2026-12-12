// Refund and dispute handling (Knight R1-R4). Mocks only: no Stripe calls, no live D1, no real keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnerKey } from "../index.js";
import { handleWebhook, upsertBilling, membershipRow, isFullRefund, createCheckout } from "../billing.js";
import { ownerRevoke, ownerUnrevoke, retryPendingCancels, revokeMember } from "../revoke.js";
import { activeRevocationsForMember, isRevokedForMember, memberKeyHash } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const MEMBER = "gh:555001";
const CUS = "cus_member1";
const SUB = "sub_member1";

function seedMember(env, id) {
  env.DB.members.set(id, { discord_id: id, display_name: "Member", blocked: 0, session_epoch: 1 });
  env.DB.sessions.set("s-" + id, { id_hash: "s-" + id, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 1 });
}
async function seedPaid(env, key = MEMBER, cus = CUS, sub = SUB) {
  seedMember(env, key);
  await upsertBilling(env, { member_key: key, stripe_customer_id: cus, stripe_subscription_id: sub, status: "active", price_id: "price_test_33" });
}

// Real Stripe shapes. A Dispute has a charge id string and no customer / member metadata.
const dispute = (over = {}) => ({
  id: "du_1TestDispute", object: "dispute", amount: 3300, currency: "usd", charge: "ch_1TestCharge",
  payment_intent: null, reason: "fraudulent", status: "needs_response", livemode: false, metadata: {},
  evidence_details: { due_by: 1900000000, has_evidence: false, past_due: false, submission_count: 0 }, ...over,
});
// The Charge a refund event carries, and the one GET /v1/charges/{id} returns. Our member key is not on it.
const charge = (over = {}) => ({
  id: "ch_1TestCharge", object: "charge", amount: 3300, amount_refunded: 0, refunded: false, currency: "usd",
  customer: CUS, payment_intent: "pi_1Test", livemode: false, metadata: {}, ...over,
});
const activeSub = (key = MEMBER) => ({
  id: SUB, status: "active", customer: CUS, metadata: { member_key: key }, items: { data: [{ price: { id: "price_test_33" } }] },
});

let evn = 0;
async function hook(env, type, object, request, opts = { isOwner: isOwnerKey }) {
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_" + (++evn), type, livemode: false, data: { object } });
  return handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, opts);
}
function stripeMock({ charges = {}, cancel = "ok" } = {}) {
  const calls = [];
  const request = async (_env, method, path) => {
    calls.push(method + " " + path);
    if (method === "GET" && path.startsWith("/v1/charges/")) {
      const c = charges[decodeURIComponent(path.split("/").pop())];
      return c === "404" ? { error: "stripe_error", status: 404, data: {} } : c === "500" ? { error: "stripe_error", status: 500, data: {} } : { data: c || {} };
    }
    if (method === "GET" && path.startsWith("/v1/subscriptions/")) return { data: activeSub() };
    if (method === "DELETE" && path.startsWith("/v1/subscriptions/")) {
      if (cancel === "ok") return { data: { id: SUB, status: "canceled" } };
      if (cancel === "gone") return { error: "stripe_error", status: 404, data: {} };
      return { error: "stripe_error", status: 500, data: {} };
    }
    return { data: {} };
  };
  return { request, calls };
}

test("isFullRefund: only a full refund counts", () => {
  assert.equal(isFullRefund(charge({ refunded: true, amount_refunded: 3300 })), true);
  assert.equal(isFullRefund(charge({ refunded: false, amount_refunded: 3300 })), true);
  assert.equal(isFullRefund(charge({ refunded: false, amount_refunded: 1000 })), false);
  assert.equal(isFullRefund(charge({ amount: 0, amount_refunded: 0 })), false);
  assert.equal(isFullRefund(null), false);
});

test("R1: a real dispute (charge id only, no customer) revokes via the charge lookup", async () => {
  const env = envFor();
  await seedPaid(env);
  const { request, calls } = stripeMock({ charges: { ch_1TestCharge: charge() } });
  const out = await hook(env, "charge.dispute.created", dispute(), request);
  assert.equal(out.ok, true);
  assert.ok(calls.includes("GET /v1/charges/ch_1TestCharge"), "retrieves the charge");
  assert.ok(calls.includes("DELETE /v1/subscriptions/" + SUB), "cancels the subscription");
  assert.equal(await isRevokedForMember(env, MEMBER), true);
  assert.equal((await membershipRow(env, MEMBER)).status, "canceled");
  const row = env.DB.revocations.find((r) => r.action === "revoke");
  assert.equal(row.by_member_key, "system:stripe");
  assert.match(row.reason, /^stripe:charge\.dispute\.created:ch_1TestCharge/);
  assert.ok([...env.DB.sessions.values()].every((s) => s.revoked_at), "sessions ended");
});

test("R1: a failed charge lookup is retried by Stripe (503, event not recorded), then succeeds", async () => {
  const env = envFor();
  await seedPaid(env);
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_retry_1", type: "charge.dispute.created", livemode: false, data: { object: dispute() } });
  const header = await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t);
  const down = stripeMock({ charges: { ch_1TestCharge: "500" } });
  const first = await handleWebhook(env, payload, header, down.request, t, { isOwner: isOwnerKey });
  assert.equal(first.ok, false);
  assert.equal(first.status, 503);
  assert.equal(await isRevokedForMember(env, MEMBER), false, "nothing revoked on a failed lookup");
  assert.equal(env.DB.events.has("evt_retry_1"), false, "event not recorded, so Stripe can retry");
  const up = stripeMock({ charges: { ch_1TestCharge: charge() } });
  const second = await handleWebhook(env, payload, header, up.request, t, { isOwner: isOwnerKey });
  assert.equal(second.ok, true);
  assert.equal(await isRevokedForMember(env, MEMBER), true);
});

test("R1: charge not found, charge with no customer, and unknown customer are skipped safely", async () => {
  const env = envFor();
  await seedPaid(env);
  let out = await hook(env, "charge.dispute.created", dispute({ charge: "ch_gone" }), stripeMock({ charges: { ch_gone: "404" } }).request);
  assert.equal(out.ok, true);
  assert.equal(out.result.skipped, "charge_not_found");
  out = await hook(env, "charge.dispute.created", dispute({ charge: "ch_nocus" }), stripeMock({ charges: { ch_nocus: charge({ id: "ch_nocus", customer: null }) } }).request);
  assert.equal(out.result.skipped, "missing_member_key");
  out = await hook(env, "charge.dispute.created", dispute({ charge: "ch_other" }), stripeMock({ charges: { ch_other: charge({ id: "ch_other", customer: "cus_stranger" }) } }).request);
  assert.equal(out.result.skipped, "missing_member_key");
  assert.equal(await isRevokedForMember(env, MEMBER), false);
  out = await hook(env, "charge.dispute.created", dispute({ charge: null }), stripeMock().request);
  assert.equal(out.result.skipped, "missing_charge");
});

test("R1: a database failure while mapping the customer is retryable, not a silent skip", async () => {
  const env = envFor();
  await seedPaid(env);
  env.DB.failBillingLookup = true;
  const out = await hook(env, "charge.dispute.created", dispute(), stripeMock({ charges: { ch_1TestCharge: charge() } }).request);
  assert.equal(out.ok, false);
  assert.equal(out.status, 503);
});

test("R2: a full refund writes a revocation, cancels the subscription, and later events cannot re-grant", async () => {
  const env = envFor();
  await seedPaid(env);
  const { request, calls } = stripeMock();
  const out = await hook(env, "charge.refunded", charge({ amount_refunded: 3300, refunded: true }), request);
  assert.equal(out.ok, true);
  assert.ok(calls.includes("DELETE /v1/subscriptions/" + SUB));
  assert.equal(await isRevokedForMember(env, MEMBER), true);
  assert.equal(env.DB.revocations.filter((r) => r.action === "revoke").length, 1);

  // Stripe still reports the subscription active (the cancel is async from the member's view): must not grant.
  const upd = await hook(env, "customer.subscription.updated", activeSub(), request);
  assert.equal(upd.ok, true);
  assert.equal(upd.result.error, "revoked");
  assert.equal((await membershipRow(env, MEMBER)).status, "canceled");
  const inv = await hook(env, "invoice.paid", { id: "in_1", customer: CUS, parent: { subscription_details: { subscription: SUB } } }, request);
  assert.equal(inv.result.error, "revoked");
  assert.equal((await membershipRow(env, MEMBER)).status, "canceled");
  const created = await hook(env, "customer.subscription.created", activeSub(), request);
  assert.equal(created.result.error, "revoked");
  const co = await createCheckout(env, { discord_id: MEMBER });
  assert.equal(co.error, "revoked");
});

test("R2: amount_refunded >= amount revokes even without the refunded flag", async () => {
  const env = envFor();
  await seedPaid(env);
  const out = await hook(env, "charge.refunded", charge({ amount_refunded: 3300, refunded: false }), stripeMock().request);
  assert.equal(out.ok, true);
  assert.equal(await isRevokedForMember(env, MEMBER), true);
});

test("R2: a partial refund does not revoke or cancel anything", async () => {
  const env = envFor();
  await seedPaid(env);
  const { request, calls } = stripeMock();
  const out = await hook(env, "charge.refunded", charge({ amount_refunded: 1000, refunded: false }), request);
  assert.equal(out.ok, true);
  assert.equal(out.result.skipped, "partial_refund");
  assert.equal(await isRevokedForMember(env, MEMBER), false);
  assert.equal((await membershipRow(env, MEMBER)).status, "active");
  assert.equal(env.DB.revocations.length, 0);
  assert.equal(calls.length, 0);
});

test("R2: the owner's own test refund never revokes the owner", async () => {
  const env = envFor();
  await seedPaid(env, OWNER, "cus_owner", "sub_owner");
  const { request, calls } = stripeMock();
  const out = await hook(env, "charge.refunded", charge({ customer: "cus_owner", amount_refunded: 3300, refunded: true }), request);
  assert.equal(out.ok, true);
  assert.equal(out.result.skipped, "owner_exempt");
  assert.equal(await isRevokedForMember(env, OWNER), false);
  assert.equal(env.DB.revocations.length, 0);
  assert.equal(calls.length, 0);
});

test("R2: a refund and a dispute on the same charge do not stack duplicate rows per reason, and a repeat event is ignored", async () => {
  const env = envFor();
  await seedPaid(env);
  const { request } = stripeMock({ charges: { ch_1TestCharge: charge() } });
  const refund = charge({ amount_refunded: 3300, refunded: true });
  await hook(env, "charge.refunded", refund, request);
  const again = await revokeMember(env, MEMBER, { reason: "stripe:charge.refunded:ch_1TestCharge", byKey: "system:stripe", request, dedupeReason: true });
  assert.equal(again.duplicate, true);
  await hook(env, "charge.dispute.created", dispute(), request);
  const rows = env.DB.revocations.filter((r) => r.action === "revoke");
  assert.equal(rows.length, 2, "one refund row and one dispute row");
});

test("R3: unrevoke undoes only the revocation it targets and keeps the others (and any prior ban)", async () => {
  const env = envFor();
  await seedPaid(env);
  env.DB.members.get(MEMBER).blocked = 1; // an earlier ban by other means
  const { request } = stripeMock({ charges: { ch_1TestCharge: charge() } });
  const hash = await memberKeyHash(MEMBER);
  const conduct = await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "harassment" }, request);
  await hook(env, "charge.dispute.created", dispute(), request);
  const active = await activeRevocationsForMember(env, MEMBER);
  assert.equal(active.length, 2);
  const disputeId = Number(active.find((r) => r.by_member_key === "system:stripe").id);

  const bad = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, revocationId: 9999 }, request);
  assert.equal(bad.error, "revocation_not_active");
  assert.equal(bad.status, 404);

  const a = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, revocationId: disputeId, reason: "dispute resolved" }, request);
  assert.equal(a.ok, true);
  assert.equal(a.undoneRevocationId, disputeId);
  assert.equal(a.revoked, true, "the conduct revoke is still in force");
  assert.deepEqual(a.remainingRevocationIds, [conduct.revocationId]);
  assert.equal(await isRevokedForMember(env, MEMBER), true);
  assert.equal(env.DB.members.get(MEMBER).blocked, 1, "an earlier ban is never cleared by unrevoke");

  const b = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "appeal accepted" }, request);
  assert.equal(b.undoneRevocationId, conduct.revocationId);
  assert.equal(b.revoked, false);
  assert.equal(await isRevokedForMember(env, MEMBER), false);
  assert.equal(env.DB.members.get(MEMBER).blocked, 1, "still banned by the earlier ban");
  assert.equal(env.DB.revocations.filter((r) => r.action === "revoke").length, 2, "revoke rows are kept");
  const none = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash }, request);
  assert.equal(none.error, "not_revoked");
});

test("R3: an unrevoke with no id undoes the most recent revocation only", async () => {
  const env = envFor();
  await seedPaid(env);
  const { request } = stripeMock();
  const hash = await memberKeyHash(MEMBER);
  const first = await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "spam" }, request);
  const second = await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "spam again" }, request);
  const out = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash }, request);
  assert.equal(out.undoneRevocationId, second.revocationId);
  assert.deepEqual(out.remainingRevocationIds, [first.revocationId]);
  assert.equal(await isRevokedForMember(env, MEMBER), true);
});

test("R4: a failed Stripe cancel keeps the member revoked, is marked pending, and is retried on the next webhook", async () => {
  const env = envFor();
  await seedPaid(env);
  const failing = stripeMock({ cancel: "fail" });
  const out = await hook(env, "charge.refunded", charge({ amount_refunded: 3300, refunded: true }), failing.request);
  assert.equal(out.ok, true);
  assert.equal(out.result.stripeCancelPending, true);
  assert.equal(await isRevokedForMember(env, MEMBER), true, "revoked locally even though Stripe failed");
  const row = env.DB.revocations.find((r) => r.action === "revoke");
  assert.equal(row.stripe_cancel_pending, 1);
  assert.equal(row.stripe_subscription_id, SUB);

  // The next webhook (any type) retries, still failing: marker stays.
  await hook(env, "ping.unhandled", { id: "x" }, failing.request);
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 1);
  assert.ok(failing.calls.filter((c) => c.startsWith("DELETE")).length >= 2);

  // Stripe recovers: the next webhook retries and clears the marker.
  const ok = stripeMock({ cancel: "ok" });
  await hook(env, "ping.unhandled", { id: "y" }, ok.request);
  assert.ok(ok.calls.includes("DELETE /v1/subscriptions/" + SUB));
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 0);
  assert.equal(await isRevokedForMember(env, MEMBER), true);
});

test("R4: a pending cancel on a subscription Stripe already removed (404) is treated as done", async () => {
  const env = envFor();
  await seedPaid(env);
  await revokeMember(env, MEMBER, { reason: "x", byKey: OWNER, request: stripeMock({ cancel: "fail" }).request });
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 1);
  const r = await retryPendingCancels(env, stripeMock({ cancel: "gone" }).request);
  assert.equal(r.done, 1);
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 0);
});

test("R4: a revocation undone before the retry is not canceled on Stripe", async () => {
  const env = envFor();
  await seedPaid(env);
  const hash = await memberKeyHash(MEMBER);
  await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "oops" }, stripeMock({ cancel: "fail" }).request);
  await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash }, stripeMock({ cancel: "fail" }).request);
  const later = stripeMock({ cancel: "ok" });
  await retryPendingCancels(env, later.request);
  assert.equal(later.calls.filter((c) => c.startsWith("DELETE")).length, 0);
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 0);
});

test("R4: before go-live (live key, charges off) the cancel stays pending and goes through once live charges are on", async () => {
  const env = envFor({ STRIPE_SECRET_KEY_TEST: "", STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_LIVE_CHARGES: "0" });
  await seedPaid(env);
  const mock = stripeMock({ cancel: "ok" });
  const out = await revokeMember(env, MEMBER, { reason: "x", byKey: OWNER, request: mock.request });
  assert.equal(out.stripeCancelPending, true);
  assert.equal(mock.calls.length, 0, "no Stripe call while live is inert");
  await retryPendingCancels(env, mock.request);
  assert.equal(mock.calls.length, 0);
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 1);
  env.STRIPE_LIVE_CHARGES = "1";
  await retryPendingCancels(env, mock.request);
  assert.deepEqual(mock.calls, ["DELETE /v1/subscriptions/" + SUB]);
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 0);
});

test("a member with no subscription revokes with no pending cancel", async () => {
  const env = envFor();
  seedMember(env, MEMBER);
  const out = await revokeMember(env, MEMBER, { reason: "x", byKey: OWNER, request: stripeMock().request });
  assert.equal(out.stripeCancelPending, false);
  assert.equal(env.DB.revocations[0].stripe_cancel_pending, 0);
});
