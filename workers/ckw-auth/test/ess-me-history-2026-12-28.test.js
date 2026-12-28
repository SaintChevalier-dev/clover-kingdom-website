// 2026-12-28 local draft: GET /api/ess/me returns the signed-in member's own itemized ESS history from ess_events (0027).
// ess_accounts (0025), ess_mk_map (0026) and ess_events (0027) run on real SQLite, migrations as written, behind a
// D1-shaped adapter; sessions, billing and aliases stay on the shared fake D1. Mocks only: no D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import worker from "../index.js";
import { safeNote, normMk } from "../ess-me.js";
import { envFor } from "./support/auth-db.js";

const require = createRequire(import.meta.url);
const D = require("../../../dragon/dragon.js");
const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const ESS_TABLES = /ess_accounts|ess_mk_map|ess_events/;

function hybrid(fake, { events = true, map = true } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(mig("0025_ess_accounts.sql"));
  if (map) db.exec(mig("0026_ess_mk_map.sql"));
  if (events) db.exec(mig("0027_ess_events.sql"));
  const writes = [];
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop === "essWrites") return writes;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!ESS_TABLES.test(sql)) return target.prepare(sql);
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
}
function addMember(env, id) {
  env.DB.members.set(id, { discord_id: id, display_name: "Member " + id, blocked: 0, session_epoch: 0, is_si: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
const req = (env, method, path, { tok } = {}) => {
  const headers = { Origin: "https://cloverkingdom.net" };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers }), env);
};
const sql = (env) => env.DB.sql;
function account(env, key, held, mk = null) {
  sql(env).prepare("INSERT INTO ess_accounts (member_key, mk, held_ess, seat_essence, tier, ledger_generated, updated_at) VALUES (?, ?, ?, 12, 'Sprout', '2026-12-27 09:00:00 CT', 't')").run(key, mk, held);
}
function mapMk(env, mk, key) {
  sql(env).prepare("INSERT INTO ess_mk_map (mk, member_key, recorded_by, recorded_ref, updated_at) VALUES (?, ?, 'op', 'record', 't')").run(mk, key);
}
let n = 0;
function sealed(env, mk, at, delta = 1, note = null, door = "sme-pack") {
  sql(env).prepare("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, mk, door, ledger_event_id, ess_delta, note) VALUES (?, ?, 'ledger', 'seal_recorded', 'sealed', 'ESS', ?, ?, ?, ?, ?)")
    .run("seal" + (++n), at, mk, door, "ESS-0000" + n, delta, note);
}
function pendingSale(env, at, mk = null) {
  sql(env).prepare("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, mk, door, livemode, stripe_event_id, stripe_ref, ess_delta, note) VALUES (?, ?, 'stripe_webhook', 'sale_observed', 'pending_seal', 'ESS', ?, 'book', 1, ?, ?, 0, 'one-time door')")
    .run("pend" + (++n), at, mk, "evt_private" + n, "cs_live_private" + n);
}
function activity(env, mk, at) {
  sql(env).prepare("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, mk, cke_delta) VALUES (?, ?, 'activity', 'playtest', 'logged', 'CKE', ?, 5)").run("cke" + (++n), at, mk);
}
async function world(opts = {}) {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  env.DB = hybrid(env.DB, opts);
  for (const id of ["em:alice", "gh:bob", "em:alias", "em:carol"]) addMember(env, id);
  return { env, a: await session(env, "em:alice", "tok-a"), b: await session(env, "gh:bob", "tok-b"),
    al: await session(env, "em:alias", "tok-al"), c: await session(env, "em:carol", "tok-c") };
}
const ME = "/api/ess/me";
const get = async (env, tok, path = ME) => (await req(env, "GET", path, { tok })).json();

test("a member with several ESS events gets their own entries, oldest first, member-facing fields only", async () => {
  const { env, a } = await world();
  account(env, "em:alice", 2, "MK0001");
  sealed(env, "MK0001", "2026-12-22T10:00:00Z", 1, "sealed outside sale");
  sealed(env, "MK-0001", "2026-12-24T10:00:00Z", 1, null, "book");
  sealed(env, "MK#0001", "2026-12-26T10:00:00Z", -1, "sealed redeem");
  sealed(env, "MK0001", "2026-12-27T10:00:00Z", 1, "cs_live_abc123 should not show");
  pendingSale(env, "2026-12-23T10:00:00Z", "MK0001");
  activity(env, "MK0001", "2026-12-23T11:00:00Z");
  const j = await get(env, a);
  assert.equal(j.held_ess, 2);
  assert.equal(j.entries.length, 5, "four sealed rows plus the member's own pending sale; CKE activity left out");
  assert.deepEqual(j.entries.map((e) => e.recorded_at), ["2026-12-22T10:00:00Z", "2026-12-23T10:00:00Z", "2026-12-24T10:00:00Z", "2026-12-26T10:00:00Z", "2026-12-27T10:00:00Z"]);
  assert.deepEqual(Object.keys(j.entries[0]).sort(), ["ess_delta", "note", "recorded_at", "source", "status"]);
  assert.deepEqual(j.entries[0], { source: "Sealed ESS recorded from the Kingdom ledger: SME Pack", ess_delta: 1, recorded_at: "2026-12-22T10:00:00Z", status: "sealed", note: "sealed outside sale" });
  assert.equal(j.entries[1].source, "Sale recorded, waiting for the seal: Book");
  assert.equal(j.entries[1].ess_delta, 0);
  assert.equal(j.entries[1].status, "pending_seal");
  assert.equal(j.entries[3].ess_delta, -1);
  assert.equal(j.entries[4].note, null, "a note with a Stripe reference is not shown");
  const text = JSON.stringify(j);
  assert.doesNotMatch(text, /evt_private|cs_live|MK000|MK-0001|MK#|em:|gh:|ledger_event|ESS-0000/, "no Stripe ids, MK#, login keys or ledger ids");
  assert.deepEqual(env.DB.essWrites, [], "read-only");
});

test("privacy: members never see each other's events, unkeyed rows, or rows reached by a request id", async () => {
  const { env, a, b } = await world();
  account(env, "em:alice", 2, "MK0001");
  account(env, "gh:bob", 1, "MK0002");
  sealed(env, "MK0001", "2026-12-22T10:00:00Z", 1, "alice one");
  sealed(env, "MK0001", "2026-12-23T10:00:00Z", 1, "alice two");
  sealed(env, "MK0002", "2026-12-22T12:00:00Z", 1, "bob one");
  pendingSale(env, "2026-12-25T10:00:00Z", null); // Stripe hook writes no mk: belongs to nobody here
  const ja = await get(env, a), jb = await get(env, b);
  assert.deepEqual(ja.entries.map((e) => e.note), ["alice one", "alice two"]);
  assert.deepEqual(jb.entries.map((e) => e.note), ["bob one"]);
  const peek = await get(env, b, ME + "?member_key=em:alice&mk=MK0001");
  assert.deepEqual(peek.entries.map((e) => e.note), ["bob one"]);
});

test("a linked login key sees the same history through ess_mk_map; a member with no recorded MK# gets []", async () => {
  const { env, al, c } = await world();
  env.DB.aliases.push({ member_key: "em:alice", alias_key: "em:alias" });
  account(env, "em:alias", 1, null); // publish writes mk only on the mapped key, not on its aliases
  mapMk(env, "MK0001", "em:alice");
  sealed(env, "MK0001", "2026-12-22T10:00:00Z", 1, "linked");
  const j = await get(env, al);
  assert.deepEqual(j.entries.map((e) => e.note), ["linked"]);
  account(env, "em:carol", 0, null);
  sealed(env, "MK0009", "2026-12-22T10:00:00Z", 1, "someone");
  assert.deepEqual((await get(env, c)).entries, []);
});

test("records that point at two different MK#s fail closed with []", async () => {
  const { env, a } = await world();
  account(env, "em:alice", 1, "MK0001");
  mapMk(env, "MK0002", "em:alice");
  sealed(env, "MK0001", "2026-12-22T10:00:00Z");
  sealed(env, "MK0002", "2026-12-22T10:00:00Z");
  assert.deepEqual((await get(env, a)).entries, []);
});

test("0 events answers entries: []; missing ess_events or ess_mk_map tables answer entries: [] and keep the totals", async () => {
  const w1 = await world();
  account(w1.env, "em:alice", 0, "MK0001");
  const j1 = await get(w1.env, w1.a);
  assert.deepEqual(j1.entries, []);
  const w2 = await world({ events: false });
  account(w2.env, "em:alice", 3, "MK0001");
  const r2 = await req(w2.env, "GET", ME, { tok: w2.a });
  assert.equal(r2.status, 200);
  const j2 = await r2.json();
  assert.equal(j2.held_ess, 3);
  assert.deepEqual(j2.entries, []);
  const w3 = await world({ map: false });

  account(w3.env, "em:alice", 1, null);
  assert.deepEqual((await get(w3.env, w3.a)).entries, []);
});

test("guest gets 401 and no entries", async () => {
  const { env } = await world();
  const r = await req(env, "GET", ME);
  assert.equal(r.status, 401);
  const j = await r.json();
  assert.equal(j.signedIn, false);
  assert.equal("entries" in j, false);
});

test("note and MK# helpers", () => {
  assert.equal(normMk("MK#001"), "MK001");
  assert.equal(normMk("mk-7"), "MK7");
  assert.equal(normMk("em:alice"), null);
  assert.equal(safeNote("one-time door"), "one-time door");
  assert.equal(safeNote("mail me at a@b.c"), null);
  assert.equal(safeNote("see /tmp/proof"), null);
});

test("end to end: Dragon's room ESS bank renders the real readOwnEss answer (entries, empty, sum differs)", async () => {
  const { env, a, b, c } = await world();
  account(env, "em:alice", 2, "MK0001");
  sealed(env, "MK0001", "2026-12-22T10:00:00Z", 1, "sealed outside sale");
  sealed(env, "MK0001", "2026-12-24T10:00:00Z", 1, "sealed outside sale");
  const ja = await get(env, a);
  const va = D.essBreakdown(ja);
  assert.equal(va.total, "2");
  assert.equal(va.breakdown.available, true);
  assert.equal(va.breakdown.entries.length, 2);
  assert.equal(va.breakdown.entries[0].amountText, "+1");
  assert.equal(va.breakdown.check, "Entries add up to 2, which matches your total of 2.");

  account(env, "gh:bob", 0, "MK0002");
  const vb = D.essBreakdown(await get(env, b));
  assert.equal(vb.breakdown.available, true);
  assert.deepEqual(vb.breakdown.entries, []);
  assert.match(vb.breakdown.message, /no generation entries/);
  assert.match(vb.breakdown.check, /matches an empty list/);

  // Legacy held ESS from the ledger before events were logged for this MK#.
  account(env, "em:carol", 4, "MK0003");
  sealed(env, "MK0003", "2026-12-26T10:00:00Z", 1);
  const vc = D.essBreakdown(await get(env, c));
  assert.equal(vc.total, "4");
  assert.equal(vc.breakdown.check, "Entries add up to 1, which does not match your total of 4.");
});
