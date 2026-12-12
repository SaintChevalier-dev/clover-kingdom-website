// Knight amber items A1 (loud revoke-miss logs) and A3 (revocation log DB errors fail closed; 0008-missing fallback).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isOwnerKey } from "../index.js";
import { handleWebhook, upsertBilling } from "../billing.js";
import { ownerRevoke, ownerUnrevoke, retryPendingCancels, revokeMember } from "../revoke.js";
import { isRevokedForMember, memberKeyHash } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const MEMBER = "gh:777001";
const noop = async () => ({ data: {} });

function captureErrors() {
  const lines = [];
  const orig = console.error;
  console.error = (...a) => lines.push(a.map(String).join(" "));
  return { lines, restore: () => { console.error = orig; } };
}

function seed(env, id = MEMBER) {
  env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 1 });
}

let n = 0;
async function hook(env, type, object, request) {
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_amber_" + (++n), type, livemode: false, data: { object } });
  const out = await handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, { isOwner: isOwnerKey });
  return { out, eventId: "evt_amber_" + n };
}

const dispute = (over = {}) => ({ id: "dp_amber", object: "dispute", amount: 3300, charge: "ch_amber", livemode: false, metadata: {}, ...over });

test("A3: 0008 not applied (no target_id) still sees revocations, logs a migration warning, and honours legacy unrevoke", async () => {
  const env = envFor();
  seed(env);
  await revokeMember(env, MEMBER, { reason: "conduct", byKey: OWNER, request: noop });
  env.DB.revocationMode = "no_target_id";
  const cap = captureErrors();
  try {
    assert.equal(await isRevokedForMember(env, MEMBER), true, "revoked member still reads as revoked without 0008");
    assert.ok(cap.lines.some((l) => l.includes("[revoke][migration]") && l.includes("0008")));
    env.DB.revocations.push({ id: 99, member_key: MEMBER, member_key_hash: await memberKeyHash(MEMBER), email_hash: null, action: "unrevoke", target_id: null });
    assert.equal(await isRevokedForMember(env, MEMBER), false, "legacy unrevoke clears it");
  } finally { cap.restore(); }
});

test("A3: a real database error on the revocation log fails closed and logs loudly", async () => {
  const env = envFor();
  seed(env);
  env.DB.revocationMode = "error";
  const cap = captureErrors();
  try {
    assert.equal(await isRevokedForMember(env, MEMBER), true, "unreadable log means treated as revoked");
    assert.ok(cap.lines.some((l) => l.includes("[revoke][db-error]")));
    const u = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: await memberKeyHash(MEMBER) }, noop);
    assert.equal(u.error, "revocation_log_unavailable");
    assert.equal(u.status, 503);
  } finally { cap.restore(); }
});

test("A3: missing table (0007 not applied) means nobody is revoked, with a migration log", async () => {
  const env = envFor();
  seed(env);
  env.DB.revocationMode = "no_table";
  const cap = captureErrors();
  try {
    assert.equal(await isRevokedForMember(env, MEMBER), false);
    assert.ok(cap.lines.some((l) => l.includes("[revoke][migration]") && l.includes("0007")));
  } finally { cap.restore(); }
});

test("A1: dispute misses keep 200 but log [billing][revoke-miss] with the event id and reason", async () => {
  const env = envFor();
  seed(env);
  await upsertBilling(env, { member_key: MEMBER, stripe_customer_id: "cus_known", status: "active" });
  const cases = [
    { label: "charge_not_found", obj: dispute({ charge: "ch_gone" }), request: async (_e, m, p) => (p.includes("/v1/charges/") ? { error: "stripe_error", status: 404 } : { data: {} }), skipped: "charge_not_found" },
    { label: "missing_charge", obj: dispute({ charge: null }), request: noop, skipped: "missing_charge" },
    { label: "charge_without_customer", obj: dispute({ charge: "ch_nc" }), request: async (_e, m, p) => (p.includes("/v1/charges/") ? { data: { id: "ch_nc", customer: null } } : { data: {} }), skipped: "missing_member_key" },
    { label: "unmapped_customer", obj: dispute({ charge: "ch_um" }), request: async (_e, m, p) => (p.includes("/v1/charges/") ? { data: { id: "ch_um", customer: "cus_stranger" } } : { data: {} }), skipped: "missing_member_key" },
  ];
  for (const c of cases) {
    const cap = captureErrors();
    try {
      const { out, eventId } = await hook(env, "charge.dispute.created", c.obj, c.request);
      assert.equal(out.ok, true, c.label);
      assert.equal(out.result.skipped, c.skipped, c.label);
      const line = cap.lines.find((l) => l.includes("[billing][revoke-miss]"));
      assert.ok(line, c.label + " logged");
      assert.ok(line.includes("reason=" + c.label), line);
      assert.ok(line.includes("event=" + eventId), line);
    } finally { cap.restore(); }
  }
});

test("A1: a partial refund and a successful revoke do not log a revoke-miss", async () => {
  const env = envFor();
  seed(env);
  await upsertBilling(env, { member_key: MEMBER, stripe_customer_id: "cus_known", stripe_subscription_id: "sub_k", status: "active" });
  const cap = captureErrors();
  try {
    await hook(env, "charge.refunded", { id: "ch_p", object: "charge", amount: 3300, amount_refunded: 500, refunded: false, customer: "cus_known" }, noop);
    await hook(env, "charge.refunded", { id: "ch_f", object: "charge", amount: 3300, amount_refunded: 3300, refunded: true, customer: "cus_known" }, noop);
    assert.equal(cap.lines.filter((l) => l.includes("[billing][revoke-miss]")).length, 0);
  } finally { cap.restore(); }
});
