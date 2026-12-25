// 2026-12-22 draft: Essence ledger publish (ess-publish.js, migrations 0025 ess_accounts + 0026 ess_mk_map; build order step 4).
// ess_accounts and ess_mk_map run on real SQLite with the migrations as written; sessions, billing, aliases and audit use the
// shared fake D1. Mocks only: no D1, no network, no live ledger. Every ledger row below marked TEST-ONLY is a test fixture
// made with the real ledger tool (ess.js) in a scratch folder; none of it is a real Kingdom event.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { computeLedger, parseLedger, normMk } from "../ess-publish.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";
import { envFor } from "./support/auth-db.js";

const SITE = "https://cloverkingdom.net";
const MIG25 = readFileSync(new URL("../migrations/0025_ess_accounts.sql", import.meta.url), "utf8");
const MIG26 = readFileSync(new URL("../migrations/0026_ess_mk_map.sql", import.meta.url), "utf8");
const LIVE_LEDGER = readFileSync(new URL("./fixtures/ess-ledger.live-copy-2026-12-22.jsonl", import.meta.url), "utf8");
const FIXTURE = readFileSync(new URL("./fixtures/ess-ledger.TEST-ONLY-fixture.jsonl", import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function hybrid(fake) {
  const db = new DatabaseSync(":memory:");
  db.exec(MIG25); db.exec(MIG25); db.exec(MIG26); db.exec(MIG26);
  const run = (sql, binds) => { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; };
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop === "batch") return async (sts) => { db.exec("BEGIN"); try { const o = []; for (const s of sts) o.push(await s.run()); db.exec("COMMIT"); return o; } catch (e) { db.exec("ROLLBACK"); throw e; } };
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/ess_accounts|ess_mk_map/.test(sql)) return target.prepare(sql);
        let binds = [];
        const st = {
          bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
          async first() { return db.prepare(sql).get(...binds) || null; },
          async all() { return { results: db.prepare(sql).all(...binds) }; },
          async run() { return run(sql, binds); },
        };
        return st;
      };
    },
  });
}
function addMember(env, id, { paid = true } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: "Member " + id, blocked: 0, session_epoch: 0, is_si: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
const req = (env, method, path, { tok, body, origin = SITE } = {}) => {
  const headers = { Origin: origin };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};
async function world() {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  env.DB = hybrid(env.DB);
  addMember(env, OWNER_DISCORD_ID); addMember(env, "em:alice"); addMember(env, "gh:alice2"); addMember(env, "gh:bob");
  return { env, owner: await session(env, OWNER_DISCORD_ID, "tok-owner"), a: await session(env, "em:alice", "tok-a"), a2: await session(env, "gh:alice2", "tok-a2"), b: await session(env, "gh:bob", "tok-b") };
}
const PUB = "/api/owner/ess/publish", MAP = "/api/owner/ess/mk-map", ME = "/api/ess/me";
const accounts = (env) => env.DB.sql.prepare("SELECT member_key, mk, held_ess, seat_essence, tier FROM ess_accounts ORDER BY member_key").all().map((r) => ({ ...r }));
const me = async (env, tok) => { const j = await (await req(env, "GET", ME, { tok })).json(); return [j.held_ess, j.seat_essence, j.tier]; };
async function mapAll(env, owner) {
  for (const [mk, member_key] of [["MK0001", "em:alice"], ["MK0002", "gh:bob"]]) {
    const r = await req(env, "POST", MAP, { tok: owner, body: { mk, member_key, ref: "TEST-ONLY mapping" } });
    assert.equal(r.status, 200);
  }
}
const rowsOf = (text) => parseLedger(text).rows;
const line = (o) => JSON.stringify(o);

test("fixtures are labeled: live ledger copy is empty (supply 0); fixture rows say TEST-ONLY", () => {
  assert.equal(LIVE_LEDGER.trim(), "");
  const rows = rowsOf(FIXTURE);
  assert.ok(rows.length > 0);
  for (const r of rows) assert.match(String(r.what) + String(r.proof), /TEST-ONLY/);
});

test("supply 0 ledger: after publish every account is 0 / 0 / Seed, and every member sees 0", async () => {
  const { env, owner, a, b } = await world();
  await mapAll(env, owner);
  env.DB.sql.prepare("INSERT INTO ess_accounts (member_key, mk, held_ess, seat_essence, tier, updated_at) VALUES ('gh:bob', 'MK0002', 4, 50, 'Sprout', 'x')").run();
  const r = await req(env, "POST", PUB, { tok: owner, body: { ledger: LIVE_LEDGER, generated: "live copy" } });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.written, true); assert.equal(j.supply, 0); assert.equal(j.rowsWritten, 0); assert.equal(j.rowsZeroed, 1);
  for (const row of accounts(env)) { assert.equal(row.held_ess, 0); assert.equal(row.seat_essence, 0); assert.equal(row.tier, "Seed"); }
  assert.deepEqual(await me(env, a), [0, 0, "Seed"]);
  assert.deepEqual(await me(env, b), [0, 0, "Seed"]);
  assert.deepEqual(await me(env, owner), [0, 0, "Seed"]);
});

test("operator only: guest 401, member 403, bad origin 403, other methods 405, nothing written", async () => {
  const { env, a, owner } = await world();
  assert.equal((await req(env, "POST", PUB, { body: { ledger: FIXTURE } })).status, 401);
  assert.equal((await req(env, "POST", PUB, { tok: a, body: { ledger: FIXTURE } })).status, 403);
  assert.equal((await req(env, "POST", MAP, { tok: a, body: { mk: "MK0001", member_key: "em:alice" } })).status, 403);
  assert.equal((await req(env, "POST", MAP, { body: { mk: "MK0001", member_key: "em:alice" } })).status, 401);
  assert.equal((await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE }, origin: "https://evil.example" })).status, 403);
  assert.equal((await req(env, "GET", PUB, { tok: owner })).status, 405);
  assert.equal((await req(env, "GET", MAP, { tok: owner })).status, 405);
  assert.deepEqual(accounts(env), []);
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM ess_mk_map").get().n, 0);
});

test("MK# map starts empty; with the TEST-ONLY fixture and no map, members stay 0 and the MK#s are reported unmapped", async () => {
  const { env, owner, a, b } = await world();
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM ess_mk_map").get().n, 0);
  const j = await (await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE } })).json();
  assert.equal(j.written, true);
  assert.deepEqual(j.mapped, []);
  assert.deepEqual(j.unmappedMembers.map((x) => x.mk).sort(), ["MK0001", "MK0002", "MK0003"]);
  assert.deepEqual(accounts(env), []);
  assert.deepEqual(await me(env, a), [0, 0, "Seed"]);
  assert.deepEqual(await me(env, b), [0, 0, "Seed"]);
});

test("TEST-ONLY fixture with a map: only sealed money-path events count; activity, pending, rubric, revenue count 0", async () => {
  const { env, owner, a, a2, b } = await world();
  await mapAll(env, owner);
  env.DB.aliases.push({ member_key: "em:alice", alias_key: "gh:alice2" });
  const j = await (await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE, generated: "TEST-ONLY" } })).json();
  assert.equal(j.ok, true, JSON.stringify(j.problems));
  const by = Object.fromEntries(j.entities.map((e) => [e.etype + "|" + e.who, e]));
  // MK0001: sealed outside sale-closed (+1) and sealed product-shipped (+1); pending unblock-sale 0.
  assert.equal(by["member|MK0001"].held_ess, 2);
  // MK0002: sealed sale then sealed redeem for service = 0 held; rubric Full 10 approved minus sealed drain 3 = 7.
  assert.equal(by["member|MK0002"].held_ess, 0); assert.equal(by["member|MK0002"].seat_essence, 7);
  // MK0003: sealed activity, sealed token-burn, pending sale: 0.
  assert.equal(by["member|MK0003"].held_ess, 0); assert.equal(by["member|MK0003"].seat_essence, 0);
  assert.equal(j.supply, 3); assert.equal(j.redeemed, 1); assert.equal(j.heldSum, 2);
  assert.deepEqual(j.unmappedMembers.map((x) => x.mk), ["MK0003"]);
  assert.deepEqual(await me(env, a), [2, 0, "Seed"]);
  assert.deepEqual(await me(env, a2), [2, 0, "Seed"], "linked GitHub login of the same person sees the same numbers");
  assert.deepEqual(await me(env, b), [0, 7, "Seed"]);
  const rows = accounts(env);
  assert.deepEqual(rows.map((r) => r.member_key), ["em:alice", "gh:alice2", "gh:bob"]);
});

test("idempotent: publishing the same ledger three times leaves the same rows", async () => {
  const { env, owner } = await world();
  await mapAll(env, owner);
  await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE } });
  const first = accounts(env);
  await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE } });
  const again = await (await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE } })).json();
  assert.deepEqual(accounts(env), first);
  assert.equal(again.rowsZeroed, 0);
});

test("dry run writes nothing", async () => {
  const { env, owner } = await world();
  await mapAll(env, owner);
  const j = await (await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE, dryRun: true } })).json();
  assert.equal(j.dryRun, true); assert.equal(j.written, false); assert.equal(j.mapped.length, 2);
  assert.deepEqual(accounts(env), []);
});

test("removing a map link zeroes that login on the next publish", async () => {
  const { env, owner, a } = await world();
  await mapAll(env, owner);
  await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE } });
  assert.deepEqual(await me(env, a), [2, 0, "Seed"]);
  assert.equal((await req(env, "POST", MAP, { tok: owner, body: { mk: "MK-0001", member_key: null } })).status, 200);
  await req(env, "POST", PUB, { tok: owner, body: { ledger: FIXTURE } });
  assert.deepEqual(await me(env, a), [0, 0, "Seed"]);
});

test("map validation: bad MK#, one login key per MK#, MK-0007 spelling normalizes", async () => {
  const { env, owner } = await world();
  assert.equal((await req(env, "POST", MAP, { tok: owner, body: { mk: "alice", member_key: "em:alice" } })).status, 400);
  assert.equal((await req(env, "POST", MAP, { tok: owner, body: { mk: "MK0001", member_key: "" } })).status, 400);
  assert.equal((await req(env, "POST", MAP, { tok: owner, body: { mk: "MK-0001", member_key: "em:alice" } })).status, 200);
  assert.equal(env.DB.sql.prepare("SELECT mk FROM ess_mk_map").get().mk, "MK0001");
  assert.equal((await req(env, "POST", MAP, { tok: owner, body: { mk: "MK0002", member_key: "em:alice" } })).status, 409);
  assert.equal(normMk("mk-0012"), "MK0012");
});

test("fail closed: a sealed money-path row without Saint Chevalier, a sale without its revenue row, or broken JSON writes nothing", async () => {
  const { env, owner } = await world();
  await mapAll(env, owner);
  const base = { rev: 1, etype: "member", who: "MK0001", event: "money-path", kind: "product-shipped", proof: "TEST-ONLY/x", status: "sealed" };
  for (const ledger of [
    FIXTURE + line({ ...base, id: "ESS-09001", approved_by: "DRAGON", approval_ref: "TEST-ONLY" }) + "\n",
    FIXTURE + line({ ...base, id: "ESS-09002", kind: "sale-closed", approved_by: "Jacob", approval_ref: "TEST-ONLY" }) + "\n",
    FIXTURE + "{not json\n",
  ]) {
    const r = await req(env, "POST", PUB, { tok: owner, body: { ledger } });
    assert.ok(r.status === 422 || r.status === 400, "status " + r.status);
    assert.notEqual((await r.json()).written, true);
    assert.deepEqual(accounts(env), []);
  }
  assert.equal((await req(env, "POST", PUB, { tok: owner, body: {} })).status, 400);
});

test("counting rules on labeled TEST-ONLY rows: owner buyer, unknown kind, pending, declined, activity = 0", () => {
  const mk = (o) => ({ rev: 1, etype: "member", who: "MK0009", proof: "TEST-ONLY/p", what: "TEST-ONLY", approved_by: "Jacob", approval_ref: "TEST-ONLY", ...o });
  const rows = [
    mk({ id: "T1", event: "money-path", kind: "equivalent", status: "sealed" }),
    mk({ id: "T2", event: "money-path", kind: "unblock-sale", status: "sealed" }),
    mk({ id: "T3", event: "money-path", kind: "product-shipped", status: "sealed", buyer: "owner" }),
    mk({ id: "T4", event: "money-path", kind: "product-shipped", status: "pending", approved_by: undefined }),
    mk({ id: "T5", event: "money-path", kind: "product-shipped", status: "declined", approved_by: undefined }),
    mk({ id: "T6", event: "activity", status: "sealed" }),
    mk({ id: "T7", event: "token-burn", status: "sealed" }),
    mk({ id: "T8", status: "approved", points: 10, code: "SVC-COM" }),
  ];
  const c = computeLedger(rows);
  assert.equal(c.ok, true, JSON.stringify(c.problems));
  assert.equal(c.supply, 2);
  const e = c.entities.find((x) => x.who === "MK0009");
  assert.equal(e.held_ess, 2); assert.equal(e.seat_essence, 10); assert.equal(e.tier, "Sprout");
});

test("a later rev replaces an earlier one: a sale sealed then moved off sealed is not counted twice or at all", () => {
  const s = { etype: "member", who: "MK0009", event: "money-path", kind: "product-shipped", proof: "TEST-ONLY/p", what: "TEST-ONLY" };
  const c = computeLedger([{ ...s, id: "T1", rev: 1, status: "pending" }, { ...s, id: "T1", rev: 2, status: "sealed", approved_by: "Jacob", approval_ref: "TEST-ONLY" }]);
  assert.equal(c.supply, 1);
});

test("members still cannot write ess_accounts through /api/ess/me", async () => {
  const { env, a } = await world();
  for (const m of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal((await req(env, m, ME, { tok: a, body: {} })).status, 405);
});
