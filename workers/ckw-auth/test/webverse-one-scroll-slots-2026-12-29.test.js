// Webverse 1-Scroll + login slots (local draft 2026-12-29). Mocks only: no network, no deploy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { LOGIN_PROVIDERS, providerAllowed, providerOfKey, applySlotSwap, readSlots } from "../account-slots.js";
import { envFor } from "./support/auth-db.js";

const SITE = "https://cloverkingdom.net";
const mig = readFileSync(new URL("../migrations/0035_webverse_slots_and_si_scrolls.sql", import.meta.url), "utf8");
const OWN = /webverse_account_slots|webverse_retired_doors|webverse_email_links|si_scrolls|member_aliases/;

function hybrid(fake) {
  const db = new DatabaseSync(":memory:");
  db.exec(mig);
  db.exec("CREATE TABLE IF NOT EXISTS member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS members_shadow (discord_id TEXT PRIMARY KEY)");
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (/^\s*CREATE /i.test(sql) && OWN.test(sql)) { db.exec(sql); return { bind() { return this; }, async run() { return { meta: { changes: 0 } }; }, async first() { return null; }, async all() { return { results: [] }; } }; }
        if (!OWN.test(sql) || /FROM members WHERE/.test(sql)) return target.prepare(sql);
        let binds = [];
        const st = {
          bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
          async first() { return db.prepare(sql).get(...binds) || null; },
          async all() { return { results: db.prepare(sql).all(...binds) }; },
          async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; },
        };
        return st;
      };
    },
  });
}
function addMember(env, id) {
  env.DB.members.set(id, { discord_id: id, display_name: "Member", blocked: 0, session_epoch: 0, is_si: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
}
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
function call(env, method, path, { tok, body, origin = SITE, ct = "application/json", cookie } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  const cookies = [];
  if (tok) cookies.push("__Host-ckw_session=" + tok);
  if (cookie) cookies.push(cookie);
  if (cookies.length) headers.Cookie = cookies.join("; ");
  if (body !== undefined && ct) headers["Content-Type"] = ct;
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)), redirect: "manual" }), env);
}
async function world() {
  const env = envFor();
  env.DB = hybrid(env.DB);
  addMember(env, "em:alice");
  addMember(env, "gh:bob");
  await session(env, "em:alice", "tok-alice");
  await session(env, "gh:bob", "tok-bob");
  return env;
}

test("4 providers only: Email, GitHub, Discord, X allowed; Google and Apple refused", async () => {
  assert.deepEqual([...LOGIN_PROVIDERS], ["email", "github", "discord", "x"]);
  for (const p of ["email", "github", "discord", "x", "X"]) assert.equal(providerAllowed(p), true, p);
  for (const p of ["google", "apple", "facebook", ""]) assert.equal(providerAllowed(p), false, p);
  assert.equal(providerOfKey("em:abc"), "email");
  assert.equal(providerOfKey("gh:1"), "github");
  assert.equal(providerOfKey("x:9"), "x");
  assert.equal(providerOfKey("123456"), "discord");
  const env = await world();
  for (const path of ["/auth/google", "/auth/apple", "/auth/google/callback", "/auth/apple/callback", "/auth/link/google", "/auth/link/apple"]) {
    const r = await call(env, "GET", path);
    assert.equal(r.status, 404, path);
    assert.equal((await r.json()).error, "provider_not_allowed", path);
  }
  for (const provider of ["google", "apple"]) {
    const r = await call(env, "POST", "/api/account/slots/swap", { tok: "tok-alice", body: { provider } });
    assert.equal(r.status, 400, provider);
    assert.equal((await r.json()).error, "provider_not_allowed");
  }
  const ok = await call(env, "POST", "/api/account/slots/swap", { tok: "tok-alice", body: { provider: "x" } });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).url, "https://auth.cloverkingdom.net/auth/link/x");
});

test("X login without OAuth client env redirects cleanly and existing doors still answer", async () => {
  const env = await world();
  const r = await call(env, "GET", "/auth/x");
  assert.equal(r.status, 302);
  assert.match(r.headers.get("Location"), /login=x_unavailable/);
  const gh = await call(env, "GET", "/auth/github");
  assert.equal(gh.status, 302);
  const dc = await call(env, "GET", "/auth/login");
  assert.equal(dc.status, 302);
  assert.match(dc.headers.get("Location"), /discord\.com/);
  env.X_CLIENT_ID = "x-client-test";
  const x = await call(env, "GET", "/auth/x");
  assert.equal(x.status, 302);
  const loc = new URL(x.headers.get("Location"));
  assert.equal(loc.origin + loc.pathname, "https://x.com/i/oauth2/authorize");
  assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
  const link = await call(env, "GET", "/auth/link/x", { tok: "tok-alice" });
  assert.equal(link.status, 302);
  assert.match(link.headers.get("Location"), /x\.com/);
});

test("slots: signed-in member sees 4 slots; own door is linked; signed out is 401", async () => {
  const env = await world();
  const r = await call(env, "GET", "/api/account/slots", { tok: "tok-alice" });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(j.providers, ["email", "github", "discord", "x"]);
  assert.equal(j.maxPerProvider, 1);
  assert.equal(j.slots.email.linked, true);
  assert.equal(j.slots.github.linked, false);
  assert.equal(j.slots.x.linked, false);
  const me = await (await call(env, "GET", "/api/me?quiet=1", { tok: "tok-alice" })).json();
  assert.equal(me.signedIn, true);
  assert.deepEqual(Object.keys(me.doors).sort(), ["discord", "email", "github", "x"]);
  assert.equal(typeof me.scrollAccount, "string");
  assert.equal((await call(env, "GET", "/api/account/slots")).status, 401);
  const out = await call(env, "GET", "/auth/link/github");
  assert.match(out.headers.get("Location"), /slot=signed_out/);
});

test("swap one slot: max 1 per technology, old login unlinked, root account and Scrolls kept", async () => {
  const env = await world();
  // Alice stashes a Sage Scroll and a Painter Scroll on her root account.
  assert.equal((await call(env, "POST", "/api/si-scrolls/sage", { tok: "tok-alice", body: { messages: [{ who: "you", text: "hello sage" }, { who: "sage", text: "hello" }] } })).status, 200);
  assert.equal((await call(env, "POST", "/api/si-scrolls/painter", { tok: "tok-alice", body: { messages: [{ who: "you", text: "paint" }] } })).status, 200);

  // Link GitHub gh:111 into Alice's empty GitHub slot.
  let out = await applySlotSwap(env, "em:alice", "github", "gh:111", "octo");
  assert.equal(out.ok, true);
  assert.equal(out.previousUnlinked, false);
  // Swap GitHub slot to gh:222.
  out = await applySlotSwap(env, "em:alice", "github", "gh:222", "new-octo");
  assert.equal(out.ok, true);
  assert.equal(out.previousUnlinked, true);
  const slots = await readSlots(env, "em:alice");
  assert.equal(slots.github.slotKey, "gh:222");
  assert.equal(slots.github.label, "new-octo");
  assert.equal(slots.email.slotKey, "em:alice");
  const db = env.DB.sql;
  const ghRows = db.prepare("SELECT slot_key FROM webverse_account_slots WHERE root_key = ? AND provider = 'github'").all("em:alice");
  assert.equal(ghRows.length, 1, "never more than 1 GitHub per account");
  const retired = db.prepare("SELECT replacement_key, root_key FROM webverse_retired_doors WHERE door_key = ?").get("gh:111");
  assert.equal(retired.root_key, "em:alice");
  assert.equal(retired.replacement_key, "unlinked:gh:111");
  assert.equal(db.prepare("SELECT member_key FROM member_aliases WHERE alias_key = ?").get("gh:111"), undefined, "old GitHub unlinked");
  assert.equal(db.prepare("SELECT member_key FROM member_aliases WHERE alias_key = ?").get("gh:222").member_key, "em:alice");

  // Root session unchanged, Scrolls still there.
  const sage = await (await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-alice" })).json();
  assert.deepEqual(sage.messages.map((m) => m.text), ["hello sage", "hello"]);
  const painter = await (await call(env, "GET", "/api/si-scrolls/painter", { tok: "tok-alice" })).json();
  assert.equal(painter.messages.length, 1);
  const me = await (await call(env, "GET", "/api/me?quiet=1", { tok: "tok-alice" })).json();
  assert.equal(me.signedIn, true);
  assert.equal(me.slots.github.linked, true);
  assert.equal(me.slots.github.label, "new-octo");

  // Swap the Email slot (the root's own door) to a new email: root key stays, old email door retired.
  out = await applySlotSwap(env, "em:alice", "email", "em:newalice", null);
  assert.equal(out.ok, true);
  assert.equal(out.previousUnlinked, true);
  assert.equal(db.prepare("SELECT replacement_key FROM webverse_retired_doors WHERE door_key = 'em:alice'").get().replacement_key, "unlinked:em:alice");
  const after = await (await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-alice" })).json();
  assert.equal(after.messages.length, 2, "Scrolls stay on the root account after swapping its own door");

  // A login that belongs to another account cannot be taken.
  out = await applySlotSwap(env, "em:alice", "github", "gh:bob", null);
  assert.equal(out.ok, false);
  assert.equal(out.status, 409);
  assert.equal(out.error, "slot_taken");
  // Provider mismatch refused.
  out = await applySlotSwap(env, "em:alice", "discord", "x:5", null);
  assert.equal(out.error, "provider_mismatch");
  out = await applySlotSwap(env, "em:alice", "google", "g:1", null);
  assert.equal(out.error, "provider_not_allowed");
});

test("1 Scroll per SI archetype: saved on the login, separate per archetype, travels with the account", async () => {
  const env = await world();
  assert.equal((await call(env, "GET", "/api/si-scrolls/sage")).status, 401);
  let r = await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-alice" });
  assert.deepEqual((await r.json()).messages, []);
  // Room 1 writes Sage's Scroll.
  await call(env, "POST", "/api/si-scrolls/sage", { tok: "tok-alice", body: { messages: [{ who: "sage", text: "Welcome" }, { who: "you", text: "room one" }] } });
  await call(env, "POST", "/api/si-scrolls/dragon", { tok: "tok-alice", body: { messages: [{ who: "you", text: "dragon talk" }] } });
  // Room 2 (same account, later visit) reads the same single Sage Scroll.
  const again = await (await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-alice" })).json();
  assert.equal(again.archetype, "sage");
  assert.deepEqual(again.messages.map((m) => m.text), ["Welcome", "room one"]);
  const list = await (await call(env, "GET", "/api/si-scrolls", { tok: "tok-alice" })).json();
  assert.deepEqual(list.scrolls.map((s) => s.archetype), ["dragon", "sage"], "exactly 1 Scroll per archetype");
  const rows = env.DB.sql.prepare("SELECT COUNT(*) AS n FROM si_scrolls WHERE root_key = 'em:alice' AND archetype = 'sage'").get();
  assert.equal(rows.n, 1);
  // Another account never sees Alice's Scroll.
  const bob = await (await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-bob" })).json();
  assert.deepEqual(bob.messages, []);
  // Saving again replaces the same Scroll (no second thread).
  await call(env, "POST", "/api/si-scrolls/sage", { tok: "tok-alice", body: { messages: [{ who: "you", text: "room two" }] } });
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM si_scrolls WHERE root_key = 'em:alice' AND archetype = 'sage'").get().n, 1);
  assert.equal((await call(env, "GET", "/api/si-scrolls/Bad_Name", { tok: "tok-alice" })).status, 400);
  // Writes need the site origin.
  assert.equal((await call(env, "POST", "/api/si-scrolls/sage", { tok: "tok-alice", origin: "https://evil.example", body: { messages: [] } })).status, 403);
});

test("refresh clears only the active archetype Scroll chat window, and only after confirm", async () => {
  const env = await world();
  await call(env, "POST", "/api/si-scrolls/sage", { tok: "tok-alice", body: { messages: [{ who: "you", text: "keep?" }] } });
  await call(env, "POST", "/api/si-scrolls/valhalla", { tok: "tok-alice", body: { messages: [{ who: "you", text: "roadmap" }] } });
  await call(env, "POST", "/api/si-scrolls/sage", { tok: "tok-bob", body: { messages: [{ who: "you", text: "bob sage" }] } });
  let r = await call(env, "POST", "/api/si-scrolls/sage/refresh", { tok: "tok-alice", body: {} });
  assert.equal(r.status, 400);
  assert.equal((await (await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-alice" })).json()).messages.length, 1, "no confirm, no clear");
  r = await call(env, "POST", "/api/si-scrolls/sage/refresh", { body: { confirm: true } });
  assert.equal(r.status, 401);
  r = await call(env, "POST", "/api/si-scrolls/sage/refresh", { tok: "tok-alice", body: { confirm: true } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual(j.messages, []);
  assert.equal(j.archetypeReset, false);
  const sage = await (await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-alice" })).json();
  assert.deepEqual(sage.messages, []);
  assert.ok(sage.clearedAt);
  assert.equal((await (await call(env, "GET", "/api/si-scrolls/valhalla", { tok: "tok-alice" })).json()).messages.length, 1, "other archetype untouched");
  assert.equal((await (await call(env, "GET", "/api/si-scrolls/sage", { tok: "tok-bob" })).json()).messages.length, 1, "other member untouched");
});
