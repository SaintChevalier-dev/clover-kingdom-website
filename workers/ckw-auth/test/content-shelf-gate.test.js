// Content shelf member gate: guests cannot read member repo names. The catalog is a secret, not a file.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";
import { contentShelfBody, parseMemberCatalog } from "../content-shelf-gate.js";
import { envFor } from "./support/auth-db.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const SITE = "https://cloverkingdom.net";
const FIXTURE = { name: "member-shelf-fixture", url: "https://github.com/SaintChevalier-dev/member-shelf-fixture", description: "A member shelf fixture." };
const SECRET = JSON.stringify([FIXTURE]);
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function login(env, id, tok, extra = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: "Person " + id, blocked: 0, session_epoch: 0, is_si: 0, paid: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null, ...extra });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
function paid(env, id) {
  login(env, id);
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
const get = (env, tok) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/content-shelf", {
  headers: tok ? { Cookie: "__Host-ckw_session=" + tok, Origin: SITE } : { Origin: SITE },
}), env);

test("parseMemberCatalog drops refused names, paths and a missing secret without quoting them", () => {
  assert.deepEqual(parseMemberCatalog(undefined), { ok: false, reason: "member_catalog_unconfigured", items: [] });
  assert.equal(parseMemberCatalog("not-json").reason, "member_catalog_invalid");
  const mixed = parseMemberCatalog(JSON.stringify([
    FIXTURE,
    { name: "GCKI", url: "https://github.com/SaintChevalier-dev/GCKI", description: "refused" },
    { name: "PCKI", url: "https://github.com/SaintChevalier-dev/PCKI", description: "refused" },
    { name: "notes", url: "https://github.com/SaintChevalier-dev/notes", description: "see D:\\Paragon\\notes" },
    { name: "elsewhere", url: "https://github.com/someone-else/repo", description: "no" },
  ]));
  assert.equal(mixed.ok, true);
  assert.deepEqual(mixed.items, [FIXTURE]);
  const onlyRefused = JSON.stringify(parseMemberCatalog(JSON.stringify([{ name: "GCKI", url: "https://github.com/SaintChevalier-dev/GCKI", description: "x" }])));
  assert.doesNotMatch(onlyRefused, /gcki/i);
  assert.match(onlyRefused, /member_catalog_invalid/);
});

test("contentShelfBody returns member items only for a member viewer", () => {
  const guest = contentShelfBody({ signedIn: false, member: false }, SECRET);
  assert.equal(guest.status, 401);
  assert.deepEqual(guest.body.items, []);
  assert.doesNotMatch(JSON.stringify(guest.body), /member-shelf-fixture/);
  const signedOutPaidFlag = contentShelfBody({ signedIn: true, member: false }, SECRET);
  assert.equal(signedOutPaidFlag.body.tier, "public");
  assert.deepEqual(signedOutPaidFlag.body.items, []);
  const noSecret = contentShelfBody({ signedIn: true, member: true }, undefined);
  assert.equal(noSecret.body.tier, "members");
  assert.equal(noSecret.body.memberCatalog, "unavailable");
  assert.equal(noSecret.body.reason, "member_catalog_unconfigured");
  assert.deepEqual(noSecret.body.items, []);
  const live = contentShelfBody({ signedIn: true, member: true }, SECRET);
  assert.equal(live.body.memberCatalog, "live");
  assert.deepEqual(live.body.items, [FIXTURE]);
});

test("GET /api/content-shelf: guest, unpaid login, and a member with no secret never receive the fixture", async () => {
  const env = envFor({ PAID_LOGIN_GATE: "on", MEMBER_CONTENT_REPOS: SECRET });
  const anon = await (await get(env)).json();
  assert.equal(anon.tier, "public");
  assert.deepEqual(anon.items, []);
  assert.doesNotMatch(JSON.stringify(anon), /member-shelf-fixture/);

  login(env, "gh:4101");
  const unpaid = await (await get(env, await session(env, "gh:4101", "tok-unpaid"))).json();
  assert.equal(unpaid.tier, "public");
  assert.deepEqual(unpaid.items, []);
  assert.doesNotMatch(JSON.stringify(unpaid), /member-shelf-fixture/);

  const bare = envFor({ PAID_LOGIN_GATE: "on" });
  paid(bare, "gh:4102");
  const missing = await (await get(bare, await session(bare, "gh:4102", "tok-paid-bare"))).json();
  assert.equal(missing.tier, "members");
  assert.equal(missing.memberCatalog, "unavailable");
  assert.deepEqual(missing.items, []);
  assert.equal(missing.reason, "member_catalog_unconfigured");
});

test("GET /api/content-shelf: a paid member and the owner receive the secret catalog; a refused catalog does not leak", async () => {
  const env = envFor({ PAID_LOGIN_GATE: "on", MEMBER_CONTENT_REPOS: SECRET });
  paid(env, "gh:4201");
  const member = await (await get(env, await session(env, "gh:4201", "tok-paid"))).json();
  assert.equal(member.tier, "members");
  assert.equal(member.memberCatalog, "live");
  assert.deepEqual(member.items, [FIXTURE]);

  const ownerEnv = envFor({ PAID_LOGIN_GATE: "on", MEMBER_CONTENT_REPOS: SECRET });
  login(ownerEnv, OWNER_DISCORD_ID, "owner");
  const owner = await (await get(ownerEnv, await session(ownerEnv, OWNER_DISCORD_ID, "tok-owner"))).json();
  assert.equal(owner.tier, "members");
  assert.deepEqual(owner.items, [FIXTURE]);

  const refused = envFor({ PAID_LOGIN_GATE: "on", MEMBER_CONTENT_REPOS: JSON.stringify([{ name: "GCKI", url: "https://github.com/SaintChevalier-dev/GCKI", description: "no" }]) });
  paid(refused, "gh:4202");
  const res = await get(refused, await session(refused, "gh:4202", "tok-refused"));
  const body = await res.json();
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(body.items, []);
  assert.doesNotMatch(JSON.stringify(body), /gcki/i);
});
