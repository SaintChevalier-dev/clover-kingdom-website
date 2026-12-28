// Knight amber: in the refund/dispute path the member came from the charge METADATA first. When the metadata named
// an owner key but the customer belonged to someone else, the owner-skip branch wrote that customer onto the owner's
// billing row and canceled it; if the customer was mapped to a non-owner, the unique index threw and the webhook
// answered 500, so the non-owner was never revoked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleWebhook, upsertBilling, membershipRow } from "../billing.js";
import { revokeMember } from "../revoke.js";
import { isRevokedForMember } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const OWNER_GITHUB = "gh:223178989";
function seed(env, id) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0 }); }
async function paid(env, key, cus, sub) {
  seed(env, key);
  await upsertBilling(env, { member_key: key, stripe_customer_id: cus, stripe_subscription_id: sub, status: "active", price_id: "price_test_33" });
}
const charge = (over = {}) => ({
  id: "ch_x", object: "charge", amount: 3300, amount_refunded: 3300, refunded: true, currency: "usd",
  customer: "cus_x", payment_intent: "pi_x", livemode: false, metadata: {}, ...over,
});
const dispute = (over = {}) => ({ id: "du_x", object: "dispute", amount: 3300, charge: "ch_x", livemode: false, metadata: {}, ...over });
function stripeMock(charges = {}) {
  const calls = [];
  const request = async (_e, method, path) => {
    calls.push(method + " " + path);
    if (method === "GET" && path.startsWith("/v1/charges/")) return { data: charges[decodeURIComponent(path.split("/").pop())] || {} };
    if (path.startsWith("/v1/subscriptions/")) return { data: { id: path.split("/").pop(), status: method === "DELETE" ? "canceled" : "active", items: { data: [{ price: { id: "price_test_33" } }] } } };
    return { data: {} };
  };
  return { request, calls };
}
let evn = 0;
async function hook(env, type, object, request) {
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_ro_" + (++evn), type, livemode: false, data: { object } });
  return handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, {});
}
const quiet = async (fn) => { const c = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = c; } };
const mismatchRows = (env) => env.DB.audit.filter((a) => a.action === "billing_refund_member_mismatch_review");

for (const kind of ["refund", "dispute"]) {
  test(`${kind} conflict: metadata names an owner, customer maps to a non-owner -> the non-owner is revoked, owner row untouched`, async () => {
    const env = envFor();
    await paid(env, "victim", "cus_victim", "sub_victim");
    await paid(env, OWNER, "cus_owner", "sub_owner");
    const ch = charge({ customer: "cus_victim", metadata: { member_key: OWNER } });
    const st = stripeMock({ ch_x: ch });
    const out = await quiet(() => kind === "refund"
      ? hook(env, "charge.refunded", ch, st.request)
      : hook(env, "charge.dispute.created", dispute(), st.request));
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.equal(await isRevokedForMember(env, "victim"), true, "non-owner revoked");
    assert.equal(await isRevokedForMember(env, OWNER), false, "owner not revoked");
    const ob = await membershipRow(env, OWNER);
    assert.equal(ob.stripe_customer_id, "cus_owner", "owner billing customer unchanged");
    assert.equal(ob.status, "active", "owner billing not canceled");
    assert.equal(mismatchRows(env).length, 1, "mismatch logged for owner review");
  });
}

test("refund conflict on an already-revoked non-owner: no 500, owner untouched", async () => {
  const env = envFor();
  await paid(env, "victim2", "cus_victim2", "sub_victim2");
  await paid(env, OWNER_GITHUB, "cus_ownerg", "sub_ownerg");
  const st = stripeMock();
  await quiet(() => revokeMember(env, "victim2", { reason: "owner:earlier", byKey: OWNER, request: st.request }));
  const before = env.DB.revocations.filter((r) => r.action === "revoke").length;
  const ch = charge({ customer: "cus_victim2", metadata: { member_key: OWNER_GITHUB } });
  const out = await quiet(() => hook(env, "charge.refunded", ch, st.request));
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(await isRevokedForMember(env, "victim2"), true);
  const added = env.DB.revocations.filter((r) => r.action === "revoke").slice(before);
  assert.ok(added.length <= 1, "at most one new Stripe revoke row");
  assert.ok(added.every((r) => /^stripe:/.test(r.reason)), "a new row, if any, is the Stripe refund record");
  assert.equal((await membershipRow(env, OWNER_GITHUB)).stripe_customer_id, "cus_ownerg");
});

test("true owner skip: customer maps to the owner -> skip, no billing write", async () => {
  const env = envFor();
  await paid(env, OWNER, "cus_owner", "sub_owner");
  const ch = charge({ customer: "cus_owner", metadata: { member_key: OWNER } });
  const out = await quiet(() => hook(env, "charge.refunded", ch, stripeMock().request));
  assert.equal(out.result.skipped, "owner_exempt");
  assert.equal((await membershipRow(env, OWNER)).status, "active");
  assert.equal(env.DB.revocations.length, 0);
});

test("true owner skip: customer unmapped, metadata names an owner -> skip, no billing row created", async () => {
  const env = envFor();
  seed(env, OWNER_GITHUB);
  const ch = charge({ customer: "cus_nobody", metadata: { member_key: OWNER_GITHUB } });
  const out = await quiet(() => hook(env, "charge.refunded", ch, stripeMock().request));
  assert.equal(out.result.skipped, "owner_exempt");
  assert.equal(await membershipRow(env, OWNER_GITHUB), null, "no owner billing row written");
  assert.equal(env.DB.revocations.length, 0);
});

test("reverse mismatch: metadata names a non-owner, customer maps to the owner -> owner skip, the non-owner is not revoked", async () => {
  const env = envFor();
  await paid(env, OWNER, "cus_owner", "sub_owner");
  seed(env, "other");
  const ch = charge({ customer: "cus_owner", metadata: { member_key: "other" } });
  const out = await quiet(() => hook(env, "charge.refunded", ch, stripeMock().request));
  assert.equal(out.result.skipped, "owner_exempt");
  assert.equal(await isRevokedForMember(env, "other"), false);
  assert.equal(mismatchRows(env).length, 1);
});
