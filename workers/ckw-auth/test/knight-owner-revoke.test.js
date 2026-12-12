// Knight: the owner revoke route refused only the owner Discord id, so revoking the owner's GitHub or email key
// returned 200, locked that door out and canceled its billing. And the refund/dispute owner skip should cover all
// three owner keys even when the caller passes no isOwner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleWebhook, upsertBilling } from "../billing.js";
import { ownerRevoke } from "../revoke.js";
import { isRevokedForMember, memberKeyHash } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const OWNER_DISCORD = "284731104999768067";
const OWNER_EMAIL = "em:P5JDpfDYudLT3VwMQmM5ViotuE8P9lFAOWBugth7sV0";
const OWNER_GITHUB = "gh:223178989";
function seed(env, id) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0 }); }
async function paid(env, key, cus, sub) {
  seed(env, key);
  await upsertBilling(env, { member_key: key, stripe_customer_id: cus, stripe_subscription_id: sub, status: "active", price_id: "price_test_33" });
}
function stripeSpy() {
  const calls = [];
  const request = async (_e, method, path) => {
    calls.push(method + " " + path);
    if (method === "GET" && path.startsWith("/v1/subscriptions/")) return { data: { id: path.split("/").pop(), status: "active", items: { data: [{ price: { id: "price_test_33" } }] } } };
    return { data: {} };
  };
  return { request, calls };
}

for (const [label, key] of [["GitHub", OWNER_GITHUB], ["email", OWNER_EMAIL], ["Discord", OWNER_DISCORD]]) {
  test(`owner revoke refuses the owner's ${label} key and writes nothing`, async () => {
    const env = envFor();
    await paid(env, key, "cus_" + label, "sub_" + label);
    const st = stripeSpy();
    const cap = console.error; console.error = () => {};
    let out;
    try { out = await ownerRevoke(env, { discord_id: OWNER_DISCORD }, { memberKeyHash: await memberKeyHash(key), reason: "test" }, st.request); }
    finally { console.error = cap; }
    assert.equal(out.status, key === OWNER_DISCORD ? 400 : 409);
    if (key !== OWNER_DISCORD) assert.equal(out.error, "owner_key_cannot_be_revoked");
    assert.equal(env.DB.revocations.length, 0, "no revocation row");
    assert.equal(st.calls.length, 0, "no Stripe call");
    assert.equal(await isRevokedForMember(env, key), false);
  });
}

test("owner revoke still works for a normal member", async () => {
  const env = envFor();
  await paid(env, "plain", "cus_plain", "sub_plain");
  const st = stripeSpy();
  const cap = console.error; console.error = () => {};
  let out;
  try { out = await ownerRevoke(env, { discord_id: OWNER_DISCORD }, { memberKeyHash: await memberKeyHash("plain"), reason: "rules" }, st.request); }
  finally { console.error = cap; }
  assert.ok(!out.error, JSON.stringify(out));
  assert.equal(await isRevokedForMember(env, "plain"), true);
});

let evn = 0;
async function hook(env, type, object, request, opts) {
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_or_" + (++evn), type, livemode: false, data: { object } });
  return handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, opts);
}

for (const [label, key] of [["GitHub", OWNER_GITHUB], ["email", OWNER_EMAIL], ["Discord", OWNER_DISCORD]]) {
  test(`refund owner skip covers the owner's ${label} key even with no isOwner passed`, async () => {
    const env = envFor();
    const cus = "cus_r_" + label;
    await paid(env, key, cus, "sub_r_" + label);
    const st = stripeSpy();
    const cap = console.error; console.error = () => {};
    let out;
    try {
      out = await hook(env, "charge.refunded", { id: "ch_r", object: "charge", amount: 3300, amount_refunded: 3300, refunded: true, customer: cus, livemode: false, metadata: {} }, st.request, {});
    } finally { console.error = cap; }
    assert.equal(out.ok, true);
    assert.equal(out.result.skipped, "owner_exempt");
    assert.equal(env.DB.revocations.length, 0);
  });
}
