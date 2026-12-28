// Knight ambers after H1 (all present at 4425fb4):
//  1. an owner door key linked as an alias to a non-owner main lost its owner rights,
//  2. a non-owner alias linked to an owner key got members tier from the owner's billing,
//  3. revoking an alias linked to the owner also refused the owner's own login.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { canonicalFor } from "../index.js";
import { createCheckout } from "../billing.js";
import { revokeMember } from "../revoke.js";
import { envFor } from "./support/auth-db.js";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function seed(env, id, over = {}) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0, ...over }); }
function link(env, alias, canon) { env.DB.aliases.push({ alias_key: alias, member_key: canon }); }
async function giveSession(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const reqWith = (tok, path, method = "GET") => new Request("https://auth.cloverkingdom.net" + path, { method, headers: { Cookie: "__Host-ckw_session=" + tok, Origin: "https://cloverkingdom.net", "Content-Type": "application/json" }, body: method === "POST" ? "{}" : undefined });
const OWNER = "gh:223178989";
const OWNER_EMAIL = "em:P5JDpfDYudLT3VwMQmM5ViotuE8P9lFAOWBugth7sV0";
const OWNER_DISCORD = "284731104999768067";
const PRICE = "price_test_33";
function bill(env, id, sub, status = "active") {
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id.replace(/\W/g, ""), stripe_subscription_id: sub, status, price_id: PRICE, current_period_end: null });
}
async function sageOwner(env, tok) {
  const minted = await (await worker.fetch(reqWith(tok, "/api/sage-pass"), env)).json();
  if (!minted.pass) return { minted: minted, verify: null };
  const v = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/sage-pass/verify", { method: "POST", headers: { Authorization: "Bearer " + minted.pass } }), env);
  return { status: v.status, verify: await v.json() };
}

// ---------- Amber 1 ----------
test("Amber 1: an owner door key linked as an alias to a non-owner main keeps its session on the owner key", async () => {
  const env = envFor();
  seed(env, OWNER_EMAIL); seed(env, "plainmain");
  link(env, OWNER_EMAIL, "plainmain");
  const c = await canonicalFor(env, OWNER_EMAIL, { blocked: 0, session_epoch: 0 });
  assert.equal(c.sessionId, OWNER_EMAIL);
  const tok = await giveSession(env, c.sessionId, "tok-a1");
  const me = await (await worker.fetch(reqWith(tok, "/api/me"), env)).json();
  assert.equal(me.isOwner, true);
  const own = await worker.fetch(reqWith(tok, "/api/owner/membership/revoke", "POST"), env);
  assert.notEqual(own.status, 403);
});

test("Amber 1: owner-to-owner links still map; non-owner to non-owner still maps", async () => {
  const env = envFor();
  seed(env, OWNER_EMAIL); seed(env, OWNER);
  link(env, OWNER_EMAIL, OWNER);
  assert.equal((await canonicalFor(env, OWNER_EMAIL, { blocked: 0, session_epoch: 0 })).sessionId, OWNER);
  seed(env, "p1"); seed(env, "em:p1a");
  link(env, "em:p1a", "p1");
  assert.equal((await canonicalFor(env, "em:p1a", { blocked: 0, session_epoch: 0 })).sessionId, "p1");
});

// ---------- Amber 2 ----------
test("Amber 2: a non-owner alias linked to an owner key gets no members tier from the owner's paid billing", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:aliaspaid");
  bill(env, OWNER, "sub_owner");
  link(env, "em:aliaspaid", OWNER);
  const tok = await giveSession(env, "em:aliaspaid", "tok-a2");
  const lib = await (await worker.fetch(reqWith(tok, "/api/library-access"), env)).json();
  assert.equal(lib.owner, false);
  assert.equal(lib.libraryTier, "public");
  const me = await (await worker.fetch(reqWith(tok, "/api/me"), env)).json();
  assert.equal(me.membershipPaid, false);
  assert.notEqual(me.libraryTier, "members");
  const sp = await sageOwner(env, tok);
  if (sp.verify) assert.notEqual(sp.verify.libraryTier, "members");
});

test("Amber 2: the other way, an owner key gets no paid status from a non-owner alias's billing, but keeps owner tier", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:aliaspaid2");
  bill(env, "em:aliaspaid2", "sub_alias2");
  link(env, "em:aliaspaid2", OWNER);
  const tok = await giveSession(env, OWNER, "tok-a2b");
  const me = await (await worker.fetch(reqWith(tok, "/api/me"), env)).json();
  assert.equal(me.isOwner, true);
  assert.equal(me.membershipPaid, false);
  assert.equal(me.libraryTier, "members");
});

test("Amber 2: non-owner links still share billing for access (F4 unchanged)", async () => {
  const env = envFor();
  seed(env, "m3"); seed(env, "em:a3");
  bill(env, "m3", "sub_m3");
  link(env, "em:a3", "m3");
  const tok = await giveSession(env, "em:a3", "tok-a3");
  const lib = await (await worker.fetch(reqWith(tok, "/api/library-access"), env)).json();
  assert.equal(lib.libraryTier, "members");
});

test("Amber 2: the money checks still see the whole mixed group (alias cannot open a second checkout)", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:aliasmoney");
  bill(env, OWNER, "sub_ownerm");
  link(env, "em:aliasmoney", OWNER);
  const out = await createCheckout(env, { discord_id: "em:aliasmoney" }, {}, async () => ({ data: { id: "cs", url: "u" } }));
  assert.equal(out.status, 409);
  assert.equal(out.error, "already_active");
});

// ---------- Amber 3 ----------
async function revokedAliasSetup() {
  const env = envFor();
  seed(env, OWNER_DISCORD); seed(env, OWNER_EMAIL); seed(env, OWNER); seed(env, "em:revalias");
  link(env, "em:revalias", OWNER_DISCORD);
  const cap = console.error; console.error = () => {};
  try { await revokeMember(env, "em:revalias", { reason: "owner:test", byKey: OWNER_DISCORD, request: async () => ({ data: {} }) }); } finally { console.error = cap; }
  return env;
}

test("Amber 3: revoking an alias linked to the owner does not refuse the owner's sessions (all owner doors)", async () => {
  const env = await revokedAliasSetup();
  for (const k of [OWNER_DISCORD, OWNER_EMAIL, OWNER]) {
    const tok = await giveSession(env, k, "tok-" + k);
    const me = await worker.fetch(reqWith(tok, "/api/me"), env);
    assert.equal(me.status, 200, "owner key " + k);
    const sp = await sageOwner(env, tok);
    if (sp.verify) assert.equal(sp.status, 200, "sage-pass owner key " + k);
  }
});

test("Amber 3: the revoked alias itself stays revoked", async () => {
  const env = await revokedAliasSetup();
  const tok = await giveSession(env, "em:revalias", "tok-revalias");
  assert.equal((await worker.fetch(reqWith(tok, "/api/me"), env)).status, 401);
});

test("Amber 3: a revocation on the owner key itself still applies", async () => {
  const env = envFor();
  seed(env, OWNER_DISCORD);
  const cap = console.error; console.error = () => {};
  try { await revokeMember(env, OWNER_DISCORD, { reason: "owner:self", byKey: OWNER_DISCORD, request: async () => ({ data: {} }) }); } finally { console.error = cap; }
  const tok = await giveSession(env, OWNER_DISCORD, "tok-selfrev");
  assert.equal((await worker.fetch(reqWith(tok, "/api/me"), env)).status, 401);
});

test("Amber 3: a non-owner alias still follows a revocation on a linked owner key", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:follow");
  link(env, "em:follow", OWNER);
  const cap = console.error; console.error = () => {};
  try { await revokeMember(env, OWNER, { reason: "owner:test", byKey: OWNER, request: async () => ({ data: {} }) }); } finally { console.error = cap; }
  const tok = await giveSession(env, "em:follow", "tok-follow");
  assert.equal((await worker.fetch(reqWith(tok, "/api/me"), env)).status, 401);
});
