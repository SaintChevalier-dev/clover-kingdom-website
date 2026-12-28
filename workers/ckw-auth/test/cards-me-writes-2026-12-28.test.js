// 2026-12-28 local draft: member add / edit / remove for their own Item and Place Kingdom cards.
// Owner typed "do both" at 2:13 AM CT: member add/edit card controls locally first, then push live.
// Real SQLite with migration 0032 behind a D1-shaped adapter; sessions and billing on the shared fake D1. Mocks only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { validateCardWrite, validCardId } from "../cards-me.js";
import { envFor } from "./support/auth-db.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const SITE = "https://cloverkingdom.net";

function hybrid(fake, { cards = true } = {}) {
  const db = new DatabaseSync(":memory:");
  if (cards) db.exec(mig("0032_member_kingdom_cards.sql"));
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/member_kingdom_cards/.test(sql)) return target.prepare(sql);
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
function addMember(env, id, { paid = true, blocked = 0 } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: "Member " + id, blocked, session_epoch: 0, is_si: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
function call(env, method, path, { tok, body, origin = SITE, ct = "application/json" } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined && ct) headers["Content-Type"] = ct;
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : (typeof body === "string" ? body : JSON.stringify(body)) }), env);
}
async function world(opts = {}) {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  env.DB = hybrid(env.DB, opts);
  addMember(env, "em:alice");
  addMember(env, "gh:bob");
  addMember(env, "em:alias");
  addMember(env, "em:unpaid", { paid: false });
  addMember(env, "em:banned", { blocked: 1 });
  return { env, a: await session(env, "em:alice", "tok-a"), b: await session(env, "gh:bob", "tok-b"),
    al: await session(env, "em:alias", "tok-al"), u: await session(env, "em:unpaid", "tok-u"), ban: await session(env, "em:banned", "tok-ban") };
}
const rows = (env) => env.DB.sql.prepare("SELECT member_key, card_id, card_type, name, place_category, readiness, quantity FROM member_kingdom_cards ORDER BY card_id").all();
const list = async (env, tok) => (await call(env, "GET", "/api/cards/me", { tok })).json();
const noPrivate = (obj) => {
  const s = JSON.stringify(obj);
  assert.doesNotMatch(s, /em:|gh:|member_key|discord|cus_|sub_|tok-/);
};

test("add: a paid member adds an Item card and two Place cards (Real Life and Ethereal), and the list shows them", async () => {
  const { env, a } = await world();
  let r = await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "  MOCK Journal ", nickname: "MJ", subtype: "knowledge", quantity: 2, readiness: 50, note: "MOCK notes" } });
  assert.equal(r.status, 201);
  let j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.card.card_type, "item");
  assert.equal(j.card.name, "MOCK Journal");
  assert.equal(j.card.place_category, null);
  assert.equal(j.card.quantity, 2);
  assert.match(j.card.card_id, /^card-/);
  noPrivate(j);

  r = await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "place", name: "MOCK Scroll Lite", place_category: "ethereal", readiness: 80, card_id: "mock-scroll-lite" } });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).card.place_category, "ethereal");
  r = await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "Place", name: "MOCK Library hall", place_category: "Real_Life" } });
  assert.equal(r.status, 201);

  const l = await list(env, a);
  assert.deepEqual(l.counts, { total: 3, items: 1, places: 2 });
  assert.deepEqual(rows(env).map((x) => x.member_key), ["em:alice", "em:alice", "em:alice"]);
});

test("add: People, person, archetype, character, spell and other card types are refused with 400 and nothing is stored", async () => {
  const { env, a } = await world();
  for (const t of ["people", "person", "archetype", "character", "spell", "reality", "", "ITEM place"]) {
    const r = await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: t, name: "MOCK " + t } });
    assert.equal(r.status, 400, t);
    assert.equal((await r.json()).error, "card_type_not_tracked", t);
  }
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: { name: "No type" } })).status, 400);
  assert.equal(rows(env).length, 0);
});

test("add: invalid name, readiness, quantity and place category are refused with 400", async () => {
  const { env, a } = await world();
  const bad = [
    [{ card_type: "item", name: "" }, "name_required"],
    [{ card_type: "item", name: "   " }, "name_required"],
    [{ card_type: "item" }, "name_required"],
    [{ card_type: "item", name: "x".repeat(161) }, "name_too_long"],
    [{ card_type: "item", name: "A", readiness: 101 }, "bad_readiness"],
    [{ card_type: "item", name: "A", readiness: -1 }, "bad_readiness"],
    [{ card_type: "item", name: "A", readiness: 50.5 }, "bad_readiness"],
    [{ card_type: "item", name: "A", readiness: "high" }, "bad_readiness"],
    [{ card_type: "item", name: "A", quantity: 0 }, "bad_quantity"],
    [{ card_type: "item", name: "A", quantity: -3 }, "bad_quantity"],
    [{ card_type: "item", name: "A", quantity: 1.5 }, "bad_quantity"],
    [{ card_type: "place", name: "P" }, "place_category_required"],
    [{ card_type: "place", name: "P", place_category: "virtual" }, "bad_place_category"],
    [{ card_type: "item", name: "A", place_category: "ethereal" }, "place_category_only_for_place"],
    [{ card_type: "item", name: "A", note: "n".repeat(401) }, "note_too_long"],
    [{ card_type: "item", name: "A", card_id: "../x" }, "bad_card_id"],
  ];
  for (const [body, err] of bad) {
    const r = await call(env, "POST", "/api/cards/me", { tok: a, body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal((await r.json()).error, err, JSON.stringify(body));
  }
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: "{not json" })).status, 400);
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: [1] })).status, 400);
  assert.equal(rows(env).length, 0);
  // readiness 0 and 100 are valid
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "Zero", readiness: 0 } })).status, 201);
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "Full", readiness: "100" } })).status, 201);
});

test("add: the same card id twice for one member is 409", async () => {
  const { env, a } = await world();
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "A", card_id: "dup" } })).status, 201);
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "B", card_id: "dup" } })).status, 409);
  assert.equal(rows(env).length, 1);
});

test("edit: a member edits their own card; switching Place to Item clears the place category", async () => {
  const { env, a } = await world();
  await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "place", name: "MOCK Place", place_category: "real_life", card_id: "p1", status: "Accessible" } });
  let r = await call(env, "PATCH", "/api/cards/me/p1", { tok: a, body: { name: "MOCK Place renamed", readiness: 90, place_category: "ethereal", nickname: "" } });
  assert.equal(r.status, 200);
  let j = await r.json();
  assert.deepEqual([j.card.name, j.card.readiness, j.card.place_category, j.card.status], ["MOCK Place renamed", 90, "ethereal", "Accessible"]);
  noPrivate(j);
  r = await call(env, "PATCH", "/api/cards/me/p1", { tok: a, body: { card_type: "item", quantity: 3 } });
  assert.equal(r.status, 200);
  j = await r.json();
  assert.deepEqual([j.card.card_type, j.card.place_category, j.card.quantity], ["item", null, 3]);
  // invalid edits change nothing
  for (const [body, err] of [[{ card_type: "people" }, "card_type_not_tracked"], [{ name: " " }, "name_required"], [{ readiness: 200 }, "bad_readiness"], [{ quantity: 0 }, "bad_quantity"], [{}, "nothing_to_change"], [{ card_type: "place" }, "place_category_required"]]) {
    r = await call(env, "PATCH", "/api/cards/me/p1", { tok: a, body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal((await r.json()).error, err);
  }
  const row = rows(env)[0];
  assert.deepEqual([row.name, row.card_type, row.quantity], ["MOCK Place renamed", "item", 3]);
});

test("remove: a member removes their own card", async () => {
  const { env, a } = await world();
  await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "MOCK Gone", card_id: "gone" } });
  const r = await call(env, "DELETE", "/api/cards/me/gone", { tok: a });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, removed: "gone" });
  assert.equal(rows(env).length, 0);
  assert.equal((await call(env, "DELETE", "/api/cards/me/gone", { tok: a })).status, 404);
});

test("ownership: member B cannot edit or delete member A's card, and A's card is unchanged", async () => {
  const { env, a, b } = await world();
  await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "MOCK Alice card", card_id: "alice-1" } });
  let r = await call(env, "PATCH", "/api/cards/me/alice-1", { tok: b, body: { name: "Hijacked" } });
  assert.equal(r.status, 404);
  r = await call(env, "DELETE", "/api/cards/me/alice-1", { tok: b });
  assert.equal(r.status, 404);
  assert.deepEqual(rows(env).map((x) => [x.member_key, x.name]), [["em:alice", "MOCK Alice card"]]);
  assert.equal((await list(env, b)).cards.length, 0);
  // same card id under B is B's own row, separate from A's
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: b, body: { card_type: "item", name: "MOCK Bob card", card_id: "alice-1" } })).status, 201);
  await call(env, "PATCH", "/api/cards/me/alice-1", { tok: b, body: { name: "MOCK Bob edited" } });
  assert.deepEqual(rows(env).map((x) => [x.member_key, x.name]), [["em:alice", "MOCK Alice card"], ["gh:bob", "MOCK Bob edited"]]);
});

test("linked login keys: a card tracked under a linked key can be edited and removed", async () => {
  const { env, a } = await world();
  env.DB.aliases.push({ member_key: "em:alice", alias_key: "em:alias" });
  env.DB.sql.prepare("INSERT INTO member_kingdom_cards (id, member_key, card_id, card_type, name, track_status, created_at) VALUES ('x1', 'em:alias', 'linked-1', 'item', 'MOCK Linked', 'tracked', 't')").run();
  const l = await list(env, a);
  assert.ok(l.cards.some((c) => c.card_id === "linked-1"), "linked card is visible");
  assert.equal((await call(env, "PATCH", "/api/cards/me/linked-1", { tok: a, body: { name: "MOCK Linked edited" } })).status, 200);
  assert.equal((await call(env, "DELETE", "/api/cards/me/linked-1", { tok: a })).status, 200);
});

test("guests get 401; unpaid and banned logins are refused like the read; writes need the site Origin and JSON", async () => {
  const { env, a, u, ban } = await world();
  const body = { card_type: "item", name: "MOCK" };
  for (const [m, p] of [["POST", "/api/cards/me"], ["PATCH", "/api/cards/me/x"], ["DELETE", "/api/cards/me/x"]]) {
    let r = await call(env, m, p, { body: m === "DELETE" ? undefined : body });
    assert.equal(r.status, 401, m);
    assert.equal((await r.json()).signedIn, false);
    const readStatus = (await call(env, "GET", "/api/cards/me", { tok: u })).status;
    r = await call(env, m, p, { tok: u, body: m === "DELETE" ? undefined : body });
    assert.equal(r.status, readStatus, m + " unpaid");
    assert.ok(r.status === 402 || r.status === 403);
    r = await call(env, m, p, { tok: ban, body: m === "DELETE" ? undefined : body });
    assert.ok(r.status === 401 || r.status === 402 || r.status === 403, m + " banned got " + r.status);
    r = await call(env, m, p, { tok: a, body: m === "DELETE" ? undefined : body, origin: "https://evil.example" });
    assert.equal(r.status, 403, m + " bad origin");
    r = await call(env, m, p, { tok: a, body: m === "DELETE" ? undefined : body, origin: null });
    assert.equal(r.status, 403, m + " no origin");
  }
  assert.equal((await call(env, "POST", "/api/cards/me", { tok: a, body: "card_type=item", ct: "application/x-www-form-urlencoded" })).status, 415);
  assert.equal((await call(env, "PUT", "/api/cards/me", { tok: a, body })).status, 405);
  assert.equal((await call(env, "GET", "/api/cards/me/x", { tok: a })).status, 405);
  assert.equal((await call(env, "DELETE", "/api/cards/me/..%2F", { tok: a })).status, 404);
  assert.equal(rows(env).length, 0);
});

test("missing table (0032 not applied): writes answer 503 cards_table_not_ready", async () => {
  const { env, a } = await world({ cards: false });
  const r = await call(env, "POST", "/api/cards/me", { tok: a, body: { card_type: "item", name: "MOCK" } });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).error, "cards_table_not_ready");
});

test("validators: card ids and write validation", () => {
  assert.equal(validCardId("card-abc_1.2:3"), "card-abc_1.2:3");
  assert.equal(validCardId("a/b"), null);
  assert.equal(validCardId(""), null);
  assert.equal(validateCardWrite({ card_type: "person", name: "x" }).error, "card_type_not_tracked");
  assert.equal(validateCardWrite({ card_type: "item", name: " x ", readiness: "" }).values.readiness, null);
});
