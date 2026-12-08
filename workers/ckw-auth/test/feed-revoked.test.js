// Members-only feed: quest cards of members with an active revocation are hidden; an unrevoke shows them again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { feed } from "../index.js";
import { ownerRevoke, ownerUnrevoke, revokeMember } from "../revoke.js";
import { memberKeyHash } from "../revoke-state.js";
import { envFor } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const A = "gh:1001";
const B = "gh:1002";
const C = "em:hash-of-email-c";

function setup() {
  const env = envFor();
  for (const [id, name] of [[A, "Ada"], [B, "Bo"], [C, "Cy"]]) {
    env.DB.members.set(id, { discord_id: id, display_name: name, blocked: 0, session_epoch: 1 });
  }
  env.DB.quests.push(
    { id: "q1", discord_id: A, title: "Ada card 1", note: null, status: "active", bot_name: null, archived: 0, updated_at: "2026-12-08T10:00:00Z" },
    { id: "q2", discord_id: B, title: "Bo card", note: null, status: "active", bot_name: null, archived: 0, updated_at: "2026-12-08T11:00:00Z" },
    { id: "q3", discord_id: C, title: "Cy card", note: null, status: "waiting", bot_name: null, archived: 0, updated_at: "2026-12-08T09:00:00Z" },
    { id: "q4", discord_id: A, title: "Ada card 2", note: null, status: "active", bot_name: null, archived: 0, updated_at: "2026-12-08T08:00:00Z" },
  );
  return env;
}
const titles = async (env) => (await feed(env, { discord_id: B })).memberItems.map((q) => q.title);
const noop = async () => ({ data: {} });

test("feed shows all member quests when nobody is revoked", async () => {
  const env = setup();
  assert.deepEqual(await titles(env), ["Bo card", "Ada card 1", "Cy card", "Ada card 2"]);
});

test("owner revoke hides that member's quest cards; unrevoke shows them again", async () => {
  const env = setup();
  const hash = await memberKeyHash(A);
  const r = await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "harassment" }, noop);
  assert.equal(r.revoked, true);
  assert.deepEqual(await titles(env), ["Bo card", "Cy card"], "Ada's cards are hidden");

  const u = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash }, noop);
  assert.equal(u.revoked, false);
  assert.deepEqual(await titles(env), ["Bo card", "Ada card 1", "Cy card", "Ada card 2"], "Ada's cards are back");
});

test("a Stripe refund/dispute revoke also hides the member's cards, and stays hidden while another revocation is active", async () => {
  const env = setup();
  const hash = await memberKeyHash(C);
  const conduct = await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "spam" }, noop);
  await revokeMember(env, C, { reason: "stripe:charge.dispute.created:ch_9", byKey: "system:stripe", request: noop, dedupeReason: true });
  assert.deepEqual(await titles(env), ["Bo card", "Ada card 1", "Ada card 2"]);

  // Undo only the dispute revocation: the conduct revocation still hides Cy's card.
  const disputeId = env.DB.revocations.find((r) => r.action === "revoke" && r.by_member_key === "system:stripe").id;
  const partial = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, revocationId: disputeId }, noop);
  assert.equal(partial.revoked, true);
  assert.deepEqual(await titles(env), ["Bo card", "Ada card 1", "Ada card 2"]);

  await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, revocationId: conduct.revocationId }, noop);
  assert.deepEqual(await titles(env), ["Bo card", "Ada card 1", "Cy card", "Ada card 2"]);
});

test("a revocation recorded under an alias door key hides the canonical member's cards", async () => {
  const env = setup();
  env.DB.aliases.push({ alias_key: "em:alias-of-a", member_key: A });
  await revokeMember(env, "em:alias-of-a", { reason: "x", byKey: OWNER, request: noop });
  assert.deepEqual(await titles(env), ["Bo card", "Cy card"]);
});

test("banned members stay hidden as before (no regression)", async () => {
  const env = setup();
  env.DB.members.get(B).blocked = 1;
  assert.deepEqual(await titles(env), ["Ada card 1", "Cy card", "Ada card 2"]);
});
