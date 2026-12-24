// 2026-12-19: kits and room-conversion packs (catalog.js, migration 0022). Real SQLite behind a D1-shaped adapter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as C from "../catalog.js";
import worker from "../index.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";
function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } }; return st; } };
}
function makeEnv() {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0010_login_row_seat_key.sql", "0013_seat_key_rotation_trigger.sql", "0015_universe_last_search.sql", "0017_catalog.sql", "0022_catalog_kits.sql"]) db.exec(mig(f));
  return { db, env: { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, AUTH_LIMITER: { async limit() { return { success: true }; } }, UNIVERSE_FIND_WEB: "off" } };
}
const T0 = new Date().toISOString();
function addMember(db, key, name = "Someone") { db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)").run(key, name, T0, T0, T0); }
async function addSession(db, key) {
  const tok = "tok-" + key.replace(/\W/g, "") + "-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), key, T0, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = (env, method, path, { tok, body, origin = SITE } = {}) => worker.fetch(new Request(AUTH + path, {
  method, headers: { Origin: origin, "CF-Connecting-IP": "203.0.113.9", ...(body ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}) },
  body: body ? JSON.stringify(body) : undefined }), env);
async function ownerTok(db) { addMember(db, OWNER_DISCORD_ID, "Wizard King"); return addSession(db, OWNER_DISCORD_ID); }
async function approvedItem(env, name, url) {
  const s = await C.submitCatalog(env, { tier: "guest", ip: "1.1.1.1", body: { name, url, why: "Solid for a room kit" } });
  await C.reviewCatalog(env, { body: { kind: "item", id: s.id, action: "approve" } });
  return s.id;
}

test("migration 0022: kits and ordered join table, re-runnable, status and quantity checks", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(mig("0017_catalog.sql")); db.exec(mig("0022_catalog_kits.sql")); db.exec(mig("0022_catalog_kits.sql"));
  const cols = db.prepare("PRAGMA table_info(catalog_kits)").all().map((c) => c.name);
  assert.deepEqual(cols, ["id", "slug", "title", "room_type", "ability", "status", "created_at", "updated_at", "created_by"]);
  const join = db.prepare("PRAGMA table_info(catalog_kit_items)").all().map((c) => c.name);
  assert.deepEqual(join, ["kit_id", "item_id", "sort_order", "quantity", "note"]);
  const idx = db.prepare("PRAGMA index_list(catalog_kits)").all().map((i) => i.name);
  assert.ok(idx.includes("idx_catalog_kits_status") && idx.includes("idx_catalog_kits_slug"));
  const t = new Date().toISOString();
  db.prepare("INSERT INTO catalog_kits (id, slug, title, room_type, ability, status, created_at, updated_at) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'studio-kit', 'Studio Kit', 'studio', 'A quiet recording corner', 'pending', ?, ?)").run(t, t);
  assert.throws(() => db.prepare("INSERT INTO catalog_kits (id, slug, title, room_type, status, created_at, updated_at) VALUES ('bbbbbbbbbbbbbbbbbbbbbbbb', 'studio-kit', 'Dup', 'studio', 'pending', ?, ?)").run(t, t), /UNIQUE/);
  assert.throws(() => db.prepare("INSERT INTO catalog_kits (id, slug, title, room_type, status, created_at, updated_at) VALUES ('cccccccccccccccccccccccc', 'bad', 'Bad', 'studio', 'live', ?, ?)").run(t, t), /CHECK/);
  db.prepare("INSERT INTO catalog_kit_items (kit_id, item_id, sort_order, quantity, note) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'dddddddddddddddddddddddd', 0, 2, 'desk')").run();
  assert.throws(() => db.prepare("INSERT INTO catalog_kit_items (kit_id, item_id, sort_order, quantity) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaa', 'eeeeeeeeeeeeeeeeeeeeeeee', 1, 0)").run(), /CHECK/);
});

test("validateKit / validateKitItem / slugFromTitle", () => {
  assert.equal(C.slugFromTitle("Studio Kit"), "studio-kit");
  assert.equal(C.validateKit(null).error, "bad_body");
  assert.equal(C.validateKit({ title: "x", room_type: "studio" }).error, "title_required");
  assert.equal(C.validateKit({ title: "Studio Kit", room_type: "s" }).error, "room_type_required");
  assert.equal(C.validateKit({ title: "Studio Kit", slug: "Studio Kit", room_type: "studio" }).error, "bad_slug");
  assert.equal(C.validateKit({ title: "Studio Kit", room_type: "studio", ability: "see https://spam.example" }).error, "not_allowed");
  assert.equal(C.validateKit({ title: "Studio Kit", room_type: "studio", status: "live" }).error, "bad_status");
  const ok = C.validateKit({ title: "Studio Kit", room_type: "studio", ability: "A quiet corner for recording" });
  assert.equal(ok.ok, true); assert.equal(ok.slug, "studio-kit"); assert.equal(ok.status, null);
  assert.equal(C.validateKitItem({ action: "attach", kit: "studio-kit", item: "nope" }).error, "bad_id");
  assert.equal(C.validateKitItem({ action: "merge", kit: "studio-kit", item: "aaaaaaaaaaaaaaaaaaaaaaaa" }).error, "bad_action");
  assert.equal(C.validateKitItem({ action: "attach", kit: "studio-kit", item: "aaaaaaaaaaaaaaaaaaaaaaaa", quantity: 0 }).error, "bad_quantity");
  const att = C.validateKitItem({ action: "attach", kit: "studio-kit", item: "aaaaaaaaaaaaaaaaaaaaaaaa", quantity: 2, note: "one for the desk" });
  assert.equal(att.ok, true); assert.equal(att.quantity, 2);
});

test("owner creates a kit, attaches approved items in order, public reads hide pending kits and pending items", async () => {
  const { env, db } = makeEnv();
  const tok = await ownerTok(db);
  const pending = await C.submitCatalog(env, { tier: "guest", ip: "1.1.1.1", body: { name: "Pending lamp", url: "https://lamps.example/a" } });
  const lamp = await approvedItem(env, "Desk lamp", "https://lamps.example/desk");
  const mic = await approvedItem(env, "USB microphone", "https://mics.example/usb");
  assert.equal((await call(env, "POST", "/api/catalog/kit", { body: { title: "Studio Kit", room_type: "studio" } })).status, 403, "guest cannot create");
  const created = await call(env, "POST", "/api/catalog/kit", { tok, body: { title: "Studio Kit", room_type: "studio", ability: "Turns a spare room into a recording studio" } });
  const cj = await created.json();
  assert.equal(created.status, 201); assert.equal(cj.ok, true); assert.equal(cj.slug, "studio-kit"); assert.equal(cj.kit_status, "pending"); assert.match(cj.id, /^[a-f0-9]{24}$/);
  assert.equal((await call(env, "POST", "/api/catalog/kit/item", { tok, body: { action: "attach", kit: cj.id, item: pending.id } })).status, 404, "pending item cannot join a kit");
  let a = await (await call(env, "POST", "/api/catalog/kit/item", { tok, body: { action: "attach", kit: "studio-kit", item: lamp, quantity: 1, note: "desk" } })).json();
  assert.equal(a.ok, true); assert.equal(a.sort_order, 0);
  a = await (await call(env, "POST", "/api/catalog/kit/item", { tok, body: { action: "attach", kit: cj.id, item: mic, quantity: 2 } })).json();
  assert.equal(a.sort_order, 1);
  let pub = await (await call(env, "GET", "/api/catalog/kits")).json();
  assert.deepEqual(pub.kits, [], "pending kit stays hidden");
  assert.equal((await call(env, "GET", "/api/catalog/kit?slug=studio-kit")).status, 404);
  const saved = await (await call(env, "POST", "/api/catalog/kit", { tok, body: { id: cj.id, title: "Studio Kit", slug: "studio-kit", room_type: "studio", ability: "Turns a spare room into a recording studio", status: "approved" } })).json();
  assert.equal(saved.created, false); assert.equal(saved.kit_status, "approved");
  pub = await (await call(env, "GET", "/api/catalog/kits")).json();
  assert.equal(pub.kits.length, 1); assert.equal(pub.kits[0].title, "Studio Kit"); assert.equal(pub.kits[0].room_type, "studio");
  assert.equal(pub.kits[0].items.length, 2); assert.equal(pub.kits[0].items[0].name, "Desk lamp"); assert.equal(pub.kits[0].items[0].quantity, 1);
  assert.equal(pub.kits[0].items[0].buy, "Buy direct at lamps.example"); assert.equal(pub.kits[0].items[1].name, "USB microphone");
  assert.equal(pub.kits[0].status, undefined, "public kit has no status field");
  const one = await (await call(env, "GET", "/api/catalog/kit?slug=studio-kit")).json();
  assert.equal(one.kit.items[1].quantity, 2);
  const items = await (await call(env, "GET", "/api/catalog/items")).json();
  assert.equal(items.items.length, 2); assert.ok(items.items.every((it) => it.community === true));
  assert.match(items.note, /Delivery, shipping and returns are between you and the seller/);
  const queue = await call(env, "GET", "/api/catalog/kits/queue");
  assert.equal(queue.status, 401);
  const oq = await (await call(env, "GET", "/api/catalog/kits/queue", { tok })).json();
  assert.equal(oq.kits.length, 1); assert.equal(oq.kits[0].status, "approved");
  const det = await (await call(env, "POST", "/api/catalog/kit/item", { tok, body: { action: "detach", kit: cj.id, item: lamp } })).json();
  assert.equal(det.detached, true);
  pub = await (await call(env, "GET", "/api/catalog/kit?slug=studio-kit")).json();
  assert.equal(pub.kit.items.length, 1); assert.equal(pub.kit.items[0].id, mic);
  const del = await (await call(env, "POST", "/api/catalog/kit/delete", { tok, body: { id: cj.id } })).json();
  assert.equal(del.deleted, true);
  assert.equal((await (await call(env, "GET", "/api/catalog/kits")).json()).kits.length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM catalog_kit_items").get().n, 0);
});

test("kit writes: owner only, origin check, slug clash, bad body; a Member cannot open the owner queue", async () => {
  const { env, db } = makeEnv();
  const tok = await ownerTok(db);
  addMember(db, "gh:1", "A Member"); const mt = await addSession(db, "gh:1");
  db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, created_at, updated_at) VALUES ('gh:1', 'cus_1', 'sub_1', 'active', 'price_x', ?, ?)").run(T0, T0);
  assert.equal((await call(env, "POST", "/api/catalog/kit", { tok, origin: "https://evil.example", body: { title: "Studio Kit", room_type: "studio" } })).status, 403);
  assert.equal((await call(env, "POST", "/api/catalog/kit", { tok: mt, body: { title: "Studio Kit", room_type: "studio" } })).status, 403);
  assert.equal((await call(env, "GET", "/api/catalog/kits/queue", { tok: mt })).status, 403);
  const first = await (await call(env, "POST", "/api/catalog/kit", { tok, body: { title: "Workshop Pack", slug: "workshop-pack", room_type: "workshop", status: "approved" } })).json();
  assert.equal(first.ok, true);
  const clash = await call(env, "POST", "/api/catalog/kit", { tok, body: { title: "Other", slug: "workshop-pack", room_type: "workshop" } });
  assert.equal(clash.status, 409); assert.equal((await clash.json()).error, "slug_taken");
  assert.equal((await call(env, "POST", "/api/catalog/kit", { tok, body: { title: "X", room_type: "studio" } })).status, 400);
  assert.equal((await call(env, "POST", "/api/catalog/kit/delete", { tok, body: { id: "not-an-id" } })).status, 400);
  const listed = await (await call(env, "GET", "/api/catalog/kits")).json();
  assert.equal(listed.kits[0].slug, "workshop-pack");
});
