// 2026-12-22 draft: GET /api/ess/me (ess-me.js, migration 0025 ess_accounts). Read-only Essence Tracks numbers for the
// signed-in member's own row. ess_accounts runs on real SQLite (migration 0025 as written) behind a D1-shaped adapter;
// sessions, billing and revocations stay on the shared fake D1. Mocks only: no D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { tierFor } from "../ess-me.js";
import { envFor } from "./support/auth-db.js";

const SITE = "https://cloverkingdom.net";
const MIG = readFileSync(new URL("../migrations/0025_ess_accounts.sql", import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function hybrid(fake, { applyMigration = true } = {}) {
  const db = new DatabaseSync(":memory:");
  if (applyMigration) { db.exec(MIG); db.exec(MIG); } // re-runnable
  const writes = [];
  const proxy = new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop === "essWrites") return writes;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/ess_accounts/.test(sql)) return target.prepare(sql);
        if (/^\s*(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE)/i.test(sql)) writes.push(sql);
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
  return proxy;
}
function newEnv(over = {}, opts = {}) { const env = envFor({ PAID_LOGIN_GATE: "on", ...over }); env.DB = hybrid(env.DB, opts); return env; }
function addMember(env, id, { paid = false } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: "Member " + id, blocked: 0, session_epoch: 0, is_si: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
const req = (env, method, path, { tok, body } = {}) => {
  const headers = { Origin: origin };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};
let origin = SITE;
function putRow(env, key, held, seat, tier, mk = null) {
  env.DB.sql.prepare("INSERT INTO ess_accounts (member_key, mk, held_ess, seat_essence, tier, ledger_generated, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(key, mk, held, seat, tier, "2026-12-22 09:00:00 CT", "2026-12-22T15:00:00Z");
}
async function world(opts = {}) {
  const env = newEnv({}, opts);
  addMember(env, "em:alice", { paid: true }); addMember(env, "gh:bob", { paid: true }); addMember(env, "em:free");
  return { env, a: await session(env, "em:alice", "tok-a"), b: await session(env, "gh:bob", "tok-b"), free: await session(env, "em:free", "tok-free") };
}
const ME = "/api/ess/me";

test("guest (no session) gets 401 and no numbers", async () => {
  const { env } = await world();
  const r = await req(env, "GET", ME);
  assert.equal(r.status, 401);
  const j = await r.json();
  assert.equal(j.signedIn, false);
  assert.equal("held_ess" in j, false);
});

test("signed-in member with no row gets the defaults 0 / 0 / Seed", async () => {
  const { env, a } = await world();
  const r = await req(env, "GET", ME, { tok: a });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("Cache-Control") || "", /no-store/);
  const j = await r.json();
  assert.deepEqual({ held_ess: j.held_ess, seat_essence: j.seat_essence, tier: j.tier, hasRow: j.hasRow }, { held_ess: 0, seat_essence: 0, tier: "Seed", hasRow: false });
});

test("migration 0025 not applied yet: still the defaults, not an error", async () => {
  const { env, a } = await world({ applyMigration: false });
  const r = await req(env, "GET", ME, { tok: a });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.held_ess, 0); assert.equal(j.seat_essence, 0); assert.equal(j.tier, "Seed");
});

test("a member sees only their own row; held ESS and seat Essence stay separate", async () => {
  const { env, a, b } = await world();
  putRow(env, "em:alice", 3, 120, "Leaf", "MK0001");
  putRow(env, "gh:bob", 0, 7, "Seed", "MK0002");
  const ja = await (await req(env, "GET", ME, { tok: a })).json();
  assert.equal(ja.held_ess, 3); assert.equal(ja.seat_essence, 120); assert.equal(ja.power, 120); assert.equal(ja.tier, "Leaf"); assert.equal(ja.hasRow, true);
  const jb = await (await req(env, "GET", ME, { tok: b })).json();
  assert.equal(jb.held_ess, 0); assert.equal(jb.seat_essence, 7); assert.equal(jb.tier, "Seed");
  // No id in the request can point at another member.
  const jc = await (await req(env, "GET", ME + "?member_key=em:alice&mk=MK0001&member=em:alice", { tok: b })).json();
  assert.equal(jc.held_ess, 0); assert.equal(jc.seat_essence, 7);
  const text = JSON.stringify(ja) + JSON.stringify(jb);
  assert.equal(/turns|chat/i.test(text), false, "chat-turn count is not part of this answer");
  assert.equal(/MK000|em:|gh:/.test(text), false, "no ids are echoed");
});

test("writes are refused: POST / PUT / PATCH / DELETE answer 405 and nothing changes", async () => {
  const { env, a } = await world();
  putRow(env, "em:alice", 1, 5, "Seed");
  for (const m of ["POST", "PUT", "PATCH", "DELETE"]) {
    const r = await req(env, m, ME, { tok: a, body: m === "DELETE" ? undefined : { held_ess: 999 } });
    assert.equal(r.status, 405, m);
  }
  const row = env.DB.sql.prepare("SELECT held_ess, seat_essence FROM ess_accounts WHERE member_key = ?").get("em:alice");
  assert.equal(row.held_ess, 1); assert.equal(row.seat_essence, 5);
  await req(env, "GET", ME, { tok: a });
  assert.deepEqual(env.DB.essWrites, []);
});

test("unpaid login is refused when the paid login gate is on (402), same as other member reads", async () => {
  const { env, free } = await world();
  const r = await req(env, "GET", ME, { tok: free });
  assert.equal(r.status, 402);
});

test("draft tier boundaries", () => {
  assert.equal(tierFor(0), "Seed"); assert.equal(tierFor(9), "Seed"); assert.equal(tierFor(10), "Sprout");
  assert.equal(tierFor(99), "Sprout"); assert.equal(tierFor(100), "Leaf"); assert.equal(tierFor(500), "Clover");
  assert.equal(tierFor(1500), "Four-Leaf");
});

test("migration 0025 is additive and enforces etype", async () => {
  const { env } = await world();
  assert.throws(() => env.DB.sql.prepare("INSERT INTO ess_accounts (member_key, etype, updated_at) VALUES ('x', 'guest', 'now')").run());
  env.DB.sql.prepare("INSERT INTO ess_accounts (member_key, updated_at) VALUES ('y', 'now')").run();
  const row = env.DB.sql.prepare("SELECT held_ess, seat_essence, tier, etype FROM ess_accounts WHERE member_key = 'y'").get();
  assert.deepEqual({ ...row }, { held_ess: 0, seat_essence: 0, tier: "Seed", etype: "member" });
});
