// Knight H1: a non-owner email alias linked to an owner key logged in through the email door, got a session on the
// owner key, and /api/me returned isOwner=true (privilege escalation).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { canonicalFor, checkLinkAllowed } from "../index.js";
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

test("H1: a non-owner alias linked to an owner key keeps its session on its own door key", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:notowner");
  link(env, "em:notowner", OWNER);
  const out = await canonicalFor(env, "em:notowner", { blocked: 0, session_epoch: 0 });
  assert.equal(out.denied, undefined);
  assert.equal(out.sessionId, "em:notowner", "session is not moved onto the owner key");
});

test("H1: the reverse link (owner key stored as alias of a non-owner canonical) also does not hand over the owner key", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:notowner2");
  link(env, OWNER, "em:notowner2");
  const out = await canonicalFor(env, "em:notowner2", { blocked: 0, session_epoch: 0 });
  assert.notEqual(out.sessionId, OWNER);
});

test("H1: the session a non-owner alias gets has no owner rights on /api/me, library-access, owner routes or sage-pass", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:notowner3");
  link(env, "em:notowner3", OWNER);
  const c = await canonicalFor(env, "em:notowner3", { blocked: 0, session_epoch: 0 });
  const tok = await giveSession(env, c.sessionId, "tok-h1");
  const me = await (await worker.fetch(reqWith(tok, "/api/me"), env)).json();
  assert.equal(me.signedIn, true);
  assert.equal(me.isOwner, false);
  assert.notEqual(me.libraryTier, "members", "no member tier via owner");
  const lib = await (await worker.fetch(reqWith(tok, "/api/library-access"), env)).json();
  assert.equal(lib.owner, false);
  const own = await worker.fetch(reqWith(tok, "/api/owner/membership/revoke", "POST"), env);
  assert.equal(own.status, 403);
  const minted = await (await worker.fetch(reqWith(tok, "/api/sage-pass"), env)).json();
  if (minted.pass) {
    const v = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/sage-pass/verify", { method: "POST", headers: { Authorization: "Bearer " + minted.pass } }), env);
    const vj = await v.json();
    assert.notEqual(vj.owner, true);
  }
});

test("H1: an owner door key still maps to another owner key and keeps owner rights", async () => {
  const env = envFor();
  seed(env, OWNER_EMAIL); seed(env, OWNER);
  link(env, OWNER_EMAIL, OWNER);
  const c = await canonicalFor(env, OWNER_EMAIL, { blocked: 0, session_epoch: 0 });
  assert.equal(c.sessionId, OWNER);
  const tok = await giveSession(env, c.sessionId, "tok-owner-h1");
  const me = await (await worker.fetch(reqWith(tok, "/api/me"), env)).json();
  assert.equal(me.isOwner, true);
});

test("H1: a non-owner alias of a non-owner canonical still maps to the canonical member", async () => {
  const env = envFor();
  seed(env, "plain"); seed(env, "em:plainalias");
  link(env, "em:plainalias", "plain");
  const c = await canonicalFor(env, "em:plainalias", { blocked: 0, session_epoch: 0 });
  assert.equal(c.sessionId, "plain");
});

test("H1: G2 still holds: a blocked alias linked to the owner does not lock out the owner, and the alias stays blocked", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:blockedalias", { blocked: 1 });
  link(env, "em:blockedalias", OWNER);
  const tok = await giveSession(env, OWNER, "tok-owner-g2");
  assert.equal((await worker.fetch(reqWith(tok, "/api/me"), env)).status, 200);
  const ta = await giveSession(env, "em:blockedalias", "tok-alias-g2");
  assert.equal((await worker.fetch(reqWith(ta, "/api/me"), env)).status, 401);
});

test("H1: checkLinkAllowed refuses linking a non-owner key to an owner key, either way round", async () => {
  const env = envFor();
  assert.deepEqual(checkLinkAllowed("em:x", OWNER), { ok: false, status: 409, error: "owner_link_refused" });
  assert.deepEqual(checkLinkAllowed( OWNER, "em:x"), { ok: false, status: 409, error: "owner_link_refused" });
  assert.deepEqual(checkLinkAllowed( OWNER_EMAIL, OWNER), { ok: true }, "two owner keys may be linked");
  assert.deepEqual(checkLinkAllowed("em:y", "plain"), { ok: true }, "two non-owner keys may be linked");
});
