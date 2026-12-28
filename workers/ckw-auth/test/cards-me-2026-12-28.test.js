// 2026-12-28 local draft: GET /api/cards/me returns the signed-in member's own tracked Kingdom cards, Item and Place only.
// member_kingdom_cards (0032) runs on real SQLite, migration as written, behind a D1-shaped adapter; sessions, billing
// and aliases stay on the shared fake D1. Mocks only: no D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import worker from "../index.js";
import { normCardType, publicCard } from "../cards-me.js";
import { envFor } from "./support/auth-db.js";

const require = createRequire(import.meta.url);
const D = require("../../../dragon/dragon.js");
const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");

function hybrid(fake, { cards = true } = {}) {
  const db = new DatabaseSync(":memory:");
  if (cards) db.exec(mig("0032_member_kingdom_cards.sql"));
  const writes = [];
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop === "cardWrites") return writes;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/member_kingdom_cards/.test(sql)) return target.prepare(sql);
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
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const req = (env, method, path, { tok } = {}) => {
  const headers = { Origin: "https://cloverkingdom.net" };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers }), env);
};
let n = 0;
function card(env, key, type, name, extra = {}) {
  env.DB.sql.prepare("INSERT INTO member_kingdom_cards (id, member_key, card_id, card_type, name, nickname, card_subtype, place_category, status, readiness, note, quantity, edition, acquired_at, track_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 't')")
    .run("c" + (++n), key, extra.card_id || ("card-" + n), type, name, extra.nickname ?? null, extra.subtype ?? null, extra.place_category ?? null,
      extra.status ?? null, extra.readiness ?? null, extra.note ?? null, extra.quantity ?? null, extra.edition ?? null, extra.acquired_at ?? null, extra.track_status ?? "tracked");
}
// Put a row of another card type in past the CHECK, to prove the read filters it out even if one were ever stored.
function uncheckedCard(env, key, type, name) {
  env.DB.sql.exec("PRAGMA ignore_check_constraints = ON");
  card(env, key, type, name);
  env.DB.sql.exec("PRAGMA ignore_check_constraints = OFF");
}
async function world(opts = {}) {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  env.DB = hybrid(env.DB, opts);
  for (const id of ["em:alice", "gh:bob", "em:alias", "em:carol"]) addMember(env, id);
  return { env, a: await session(env, "em:alice", "tok-a"), b: await session(env, "gh:bob", "tok-b"),
    al: await session(env, "em:alias", "tok-al"), c: await session(env, "em:carol", "tok-c") };
}
const ME = "/api/cards/me";
const get = async (env, tok, path = ME) => (await req(env, "GET", path, { tok })).json();

test("migration 0032 stores only item and place cards, and place_category only on places", async () => {
  const { env } = await world();
  card(env, "em:alice", "item", "Item ok");
  card(env, "em:alice", "place", "Place ok", { place_category: "ethereal" });
  for (const t of ["person", "people", "archetype", "character", "spell", "reality"]) {
    assert.throws(() => card(env, "em:alice", t, "Not allowed " + t), /CHECK/, t);
  }
  assert.throws(() => card(env, "em:alice", "item", "Item with place category", { place_category: "real_life" }), /CHECK/);
  assert.throws(() => card(env, "em:alice", "place", "Bad readiness", { readiness: 140 }), /CHECK/);
});

test("a member gets their own Item and Place cards with the smart card fields; other types are filtered out", async () => {
  const { env, a } = await world();
  card(env, "em:alice", "item", "MOCK Astera Journal", { subtype: "knowledge", status: "unknown", readiness: 60, note: "MOCK item note", quantity: 2, edition: "MOCK first", acquired_at: "2026-12-20T10:00:00Z" });
  card(env, "em:alice", "place", "MOCK Scroll Lite", { nickname: "MOCK SL", subtype: "Digital Space", place_category: "ethereal", status: "Accessible", readiness: 80, note: "MOCK lore" });
  card(env, "em:alice", "place", "MOCK Library", { subtype: "Public Building", place_category: "real_life", status: "Accessible", readiness: 100 });
  uncheckedCard(env, "em:alice", "person", "MOCK Person card");
  uncheckedCard(env, "em:alice", "archetype", "MOCK Archetype card");
  uncheckedCard(env, "em:alice", "spell", "MOCK Spell card");
  const j = await get(env, a);
  assert.equal(j.signedIn, true);
  assert.equal(j.scope, "item_and_place");
  assert.deepEqual(j.counts, { total: 3, items: 1, places: 2 });
  assert.deepEqual(j.cards.map((c) => [c.card_type, c.name]), [["item", "MOCK Astera Journal"], ["place", "MOCK Library"], ["place", "MOCK Scroll Lite"]]);
  assert.deepEqual(Object.keys(j.cards[0]).sort(), ["acquired_at", "card_id", "card_type", "edition", "name", "nickname", "note", "place_category", "quantity", "readiness", "status", "subtype", "track_status"]);
  const sl = j.cards.find((c) => c.name === "MOCK Scroll Lite");
  assert.deepEqual([sl.nickname, sl.subtype, sl.place_category, sl.status, sl.readiness, sl.note], ["MOCK SL", "Digital Space", "ethereal", "Accessible", 80, "MOCK lore"]);
  assert.equal(j.cards[0].quantity, 2);
  assert.doesNotMatch(JSON.stringify(j), /Person card|Archetype card|Spell card|em:alice|member_key/);
  assert.deepEqual(env.DB.cardWrites, [], "read-only");
});

test("privacy: members never see each other's cards, and a request id cannot name another member", async () => {
  const { env, a, b } = await world();
  card(env, "em:alice", "item", "Alice item");
  card(env, "gh:bob", "place", "Bob place", { place_category: "real_life" });
  const ja = await get(env, a), jb = await get(env, b);
  assert.deepEqual(ja.cards.map((c) => c.name), ["Alice item"]);
  assert.deepEqual(jb.cards.map((c) => c.name), ["Bob place"]);
  const peek = await get(env, b, ME + "?member_key=em:alice&member=em:alice");
  assert.deepEqual(peek.cards.map((c) => c.name), ["Bob place"]);
});

test("a linked login key sees the cards tracked under either linked key, once each", async () => {
  const { env, al } = await world();
  env.DB.aliases.push({ member_key: "em:alice", alias_key: "em:alias" });
  card(env, "em:alice", "item", "Linked item", { card_id: "same-item" });
  card(env, "em:alias", "item", "Linked item", { card_id: "same-item" });
  card(env, "em:alias", "place", "Alias place", { place_category: "ethereal" });
  const j = await get(env, al);
  assert.deepEqual(j.cards.map((c) => c.name).sort(), ["Alias place", "Linked item"]);
  assert.deepEqual(j.counts, { total: 2, items: 1, places: 1 });
});

test("no tracked cards answers cards: []; a missing member_kingdom_cards table answers cards: [] too", async () => {
  const w1 = await world();
  const j1 = await get(w1.env, w1.c);
  assert.deepEqual(j1.cards, []);
  assert.deepEqual(j1.counts, { total: 0, items: 0, places: 0 });
  assert.equal(j1.tableReady, true);
  const w2 = await world({ cards: false });
  const r2 = await req(w2.env, "GET", ME, { tok: w2.a });
  assert.equal(r2.status, 200);
  const j2 = await r2.json();
  assert.equal(j2.tableReady, false);
  assert.deepEqual(j2.cards, []);
});

test("guest gets 401 and no cards; unsupported methods get 405", async () => {
  const { env, a } = await world();
  const r = await req(env, "GET", ME);
  assert.equal(r.status, 401);
  const j = await r.json();
  assert.equal(j.signedIn, false);
  assert.equal("cards" in j, false);
  assert.equal((await req(env, "PUT", ME, { tok: a })).status, 405);
});

test("card type helpers keep only item and place", () => {
  assert.equal(normCardType(" Item "), "item");
  assert.equal(normCardType("PLACE"), "place");
  for (const t of ["person", "people", "archetype", "character", "spell", "", null, 3]) assert.equal(normCardType(t), null, String(t));
  assert.equal(publicCard({ card_type: "person", name: "x" }), null);
  assert.equal(publicCard({ card_type: "item", name: "x", place_category: "ethereal" }).place_category, null);
});

test("end to end: Dragon's room Kingdom Cards panel reads the real GET /api/cards/me answer", async () => {
  const { env, a, c } = await world();
  card(env, "em:alice", "item", "MOCK Item", { quantity: 1 });
  card(env, "em:alice", "place", "MOCK Place", { place_category: "ethereal", readiness: 50 });
  uncheckedCard(env, "em:alice", "person", "MOCK Person");
  const va = D.kingdomCards(await get(env, a));
  assert.equal(va.read, true);
  assert.deepEqual([va.total, va.items, va.places], [2, 1, 1]);
  assert.deepEqual(va.cards.map((x) => [x.typeLabel, x.name]), [["Item", "MOCK Item"], ["Place", "MOCK Place"]]);
  assert.equal(va.cards[1].placeCategory, "Ethereal");
  assert.equal(va.cards[1].readiness, "50%");
  const vc = D.kingdomCards(await get(env, c));
  assert.equal(vc.read, true);
  assert.equal(vc.message, "No Item or Place cards tracked yet.");
  const guest = await (await req(env, "GET", ME)).json();
  const vg = D.kingdomCards(guest);
  assert.equal(vg.read, false);
  assert.equal(vg.total, null);
});
