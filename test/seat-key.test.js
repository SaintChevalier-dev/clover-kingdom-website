"use strict";
/* Webverse Phase 1: paid $33 login, seat key bound to the login row, operator-only gate, revocation as sole cut-off,
   no side doors. Runs the real migration 0010 on a real SQLite database (node:sqlite) behind a D1-shaped adapter.
   Mocks only: never talks to Stripe, D1 or Cloudflare. */
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");

const root = join(__dirname, "..");
const workerDir = join(root, "workers", "ckw-auth");
const migration = readFileSync(join(workerDir, "migrations", "0010_login_row_seat_key.sql"), "utf8");
const seatSrc = readFileSync(join(workerDir, "seat-key.js"), "utf8");
const client = require(join(root, "base", "seat-key.js"));
const front = readFileSync(join(root, "index.html"), "utf8");
const baseJs = readFileSync(join(root, "base", "base.js"), "utf8");

const SECRET = "test-seat-key-secret-0123456789abcdef-not-real";
const OWNER = "284731104999768067";
const isOwnerKey = (k) => k === OWNER || k === "em:owner" || k === "gh:owner";
let SK;
async function mod() { return (SK = SK || await import(join(workerDir, "seat-key.js"))); }

// Base login schema as the worker's preview schema has it (members + audit_log), then migration 0010.
const BASE_SCHEMA = [
  "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
].join(";\n");

function makeEnv() {
  const db = new DatabaseSync(":memory:");
  db.exec(BASE_SCHEMA);
  db.exec(migration);
  const D1 = {
    prepare(sql) {
      let binds = [];
      const st = {
        bind(...a) { binds = a; return st; },
        async first() { return db.prepare(sql).get(...binds) || null; },
        async all() { return { results: db.prepare(sql).all(...binds) }; },
        async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; },
      };
      return st;
    },
  };
  const env = { DB: D1, SEAT_KEY_SECRET: SECRET };
  const login = (id, name = "member") => {
    const t = new Date().toISOString();
    db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, name, t, t, t);
  };
  const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
  return { db, env, login, tables };
}
const paidSession = (memberKey, id = "cs_test_a1", extra = {}) => ({
  id, mode: "subscription", payment_status: "paid", amount_total: 3300, currency: "usd", metadata: { member_key: memberKey }, ...extra,
});
const monthlySub = (extra = {}) => ({ id: "sub_1", status: "active", items: { data: [{ price: { id: "price_x", unit_amount: 3300, currency: "usd", recurring: { interval: "month", interval_count: 1 } } }] }, ...extra });

async function paidMember(id = "em:alice") {
  const S = await mod();
  const h = makeEnv(); h.login(id);
  const out = await S.issueSeatKeyForPaidCheckout(h.env, paidSession(id), { subscription: monthlySub() });
  assert.equal(out.ok, true);
  const key = (await S.revealSeatKey(h.env, { discord_id: id })).seatKey;
  return { ...h, S, id, key };
}

/* ---- paid login gate and login-row-only tracking ---- */

test("migration 0010 only adds columns to the members login row: no new per-user table", async () => {
  const S = await mod();
  const h = makeEnv();
  assert.deepEqual(h.tables().filter((t) => t !== "sqlite_sequence"), ["audit_log", "members"]);
  const cols = h.db.prepare("PRAGMA table_info(members)").all().map((c) => c.name);
  for (const c of S.LOGIN_ROW_SEAT_COLUMNS) assert.ok(cols.includes(c), "members has " + c);
  assert.doesNotMatch(migration, /CREATE TABLE/i);
  assert.doesNotMatch(seatSrc, /\bimport\b.*node:fs|writeFile|R2|KV|put\(/, "no file, R2 or KV writes");
});

test("a new login is unpaid and has no seat key; guests and unpaid logins get no member rooms", async () => {
  const S = await mod();
  const h = makeEnv(); h.login("em:bob");
  const row = await S.readLoginRow(h.env, "em:bob");
  assert.equal(row.paid, 0); assert.equal(row.seat_key_hash, null);
  assert.equal(S.capabilitiesFor(null, { signedIn: false }).memberRooms, false);
  const unpaid = S.capabilitiesFor(row, { signedIn: true });
  assert.equal(unpaid.memberRooms, false); assert.equal(unpaid.privateCalendar, false); assert.equal(unpaid.publicWall, true);
  assert.deepEqual(S.nextRoomWithSage("hall", unpaid), { room: "hall", via: "sage", held: "membership_required" });
});

test("$33 paid checkout marks the login row paid and issues one seat key on that row (hash only, raw key never stored)", async () => {
  const { S, env, db, id, key, tables } = await paidMember("em:carol");
  const row = await S.readLoginRow(env, id);
  assert.equal(row.paid, 1); assert.ok(row.paid_at); assert.ok(row.seat_key_issued_at);
  assert.equal(row.seat_key_source, "cs_test_a1");
  assert.ok(S.seatKeyShapeOk(key));
  assert.equal(row.seat_key_hash, await S.hashSeatKey(key));
  const dump = JSON.stringify(db.prepare("SELECT * FROM members").all()) + JSON.stringify(db.prepare("SELECT * FROM audit_log").all());
  assert.ok(!dump.includes(key), "raw seat key is nowhere in the database");
  assert.deepEqual(tables().filter((t) => t !== "sqlite_sequence"), ["audit_log", "members"]);
  const caps = S.capabilitiesFor(row, { signedIn: true });
  assert.equal(caps.memberRooms, true); assert.equal(caps.privateCalendar, true); assert.equal(caps.adaptiveBrainUpdates, true);
  assert.deepEqual(S.nextRoomWithSage("hall", caps), { room: "study", via: "sage" });
});

test("issuance is deterministic and idempotent: a redelivered webhook or a later checkout keeps the same key", async () => {
  const { S, env, id, key } = await paidMember("em:dan");
  const again = await S.issueSeatKeyForPaidCheckout(env, paidSession(id));
  assert.equal(again.ok, true); assert.equal(again.issued, false); assert.equal(again.reused, true);
  const renew = await S.issueSeatKeyForPaidCheckout(env, paidSession(id, "cs_test_b2"));
  assert.equal(renew.issued, false); assert.equal(renew.kept, true);
  assert.equal((await S.revealSeatKey(env, { discord_id: id })).seatKey, key);
  assert.equal(await S.deriveSeatKey(SECRET, id, "cs_test_a1"), key);
  assert.notEqual(await S.deriveSeatKey(SECRET + "x", id, "cs_test_a1"), key, "the server secret is needed");
  assert.notEqual(await S.deriveSeatKey(SECRET, "em:other", "cs_test_a1"), key, "bound to the login row");
});

test("only a paid $33.00 USD monthly subscription issues a key; anything else issues nothing", async () => {
  const S = await mod();
  const h = makeEnv(); h.login("em:eve");
  const cases = [
    [paidSession("em:eve", "cs_1", { payment_status: "unpaid" }), "unpaid"],
    [paidSession("em:eve", "cs_2", { amount_total: 0 }), "wrong_amount"],
    [paidSession("em:eve", "cs_3", { amount_total: 2900 }), "wrong_amount"],
    [paidSession("em:eve", "cs_4", { currency: "eur" }), "wrong_currency"],
    [paidSession("em:eve", "cs_5", { mode: "payment" }), "not_subscription"],
    [paidSession("em:eve", "cs_6", { metadata: {}, client_reference_id: "em:eve" }), "missing_member_key"],
  ];
  for (const [s, why] of cases) assert.equal((await S.issueSeatKeyForPaidCheckout(h.env, s)).skipped, why);
  assert.equal((await S.issueSeatKeyForPaidCheckout(h.env, paidSession("em:eve", "cs_7"), { subscription: monthlySub({ items: { data: [{ price: { unit_amount: 3300, currency: "usd", recurring: { interval: "year" } } }] } }) })).skipped, "wrong_interval");
  assert.equal((await S.issueSeatKeyForPaidCheckout(h.env, paidSession("em:eve", "cs_8"), { subscription: monthlySub({ status: "incomplete" }) })).skipped, "subscription_not_paid");
  assert.equal((await S.issueSeatKeyForPaidCheckout(h.env, paidSession("em:nobody", "cs_9"))).status, 503, "no login row: retry, never invent one");
  assert.equal((await S.issueSeatKeyForPaidCheckout({ DB: h.env.DB }, paidSession("em:eve", "cs_10"))).error, "missing_seat_key_secret");
  const row = await S.readLoginRow(h.env, "em:eve");
  assert.equal(row.paid, 0); assert.equal(row.seat_key_hash, null);
});

test("the checkout contract stays flat $33/month: no allow_promotion_codes, no payment_method_types", async () => {
  const S = await mod();
  const good = { mode: "subscription", line_items: [{ price: "price_x", quantity: 1 }], metadata: { member_key: "em:a" }, subscription_data: { metadata: { member_key: "em:a" } } };
  assert.equal(S.membershipCheckoutParamsOk(good).ok, true);
  assert.equal(S.membershipCheckoutParamsOk({ ...good, allow_promotion_codes: true }).ok, false);
  assert.equal(S.membershipCheckoutParamsOk({ ...good, payment_method_types: ["card"] }).ok, false);
  assert.equal(S.membershipCheckoutParamsOk({ ...good, mode: "payment" }).ok, false);
  assert.deepEqual(S.MEMBERSHIP_FEE, { amountCents: 3300, currency: "usd", interval: "month" });
});

test("a canceled subscription turns the paid flag off and with it member rooms", async () => {
  const { S, env, id } = await paidMember("em:fay");
  await S.setLoginPaid(env, id, "canceled");
  const row = await S.readLoginRow(env, id);
  assert.equal(row.paid, 0);
  assert.equal(S.capabilitiesFor(row, { signedIn: true }).memberRooms, false);
  assert.equal((await S.revealSeatKey(env, { discord_id: id })).status, 402);
});

/* ---- seat key decides only who operates the account ---- */

test("seat key identifies the operator only: member and seated SI get identical rooms and the same Sage path", async () => {
  const { S, env, id, key } = await paidMember("em:gus");
  const row = await S.readLoginRow(env, id);
  const asMember = await S.resolveOperator(env, { discord_id: id }, undefined);
  const asSi = await S.resolveOperator(env, { discord_id: id }, key);
  assert.equal(asMember.operator, "member"); assert.equal(asSi.operator, "seated_si"); assert.equal(asSi.seatKey, "accepted");
  const m = S.capabilitiesFor(row, { signedIn: true, operator: asMember.operator });
  const s = S.capabilitiesFor(row, { signedIn: true, operator: asSi.operator });
  const { operator: _a, seatedSiOperation: _b, ...mRest } = m;
  const { operator: _c, seatedSiOperation: _d, ...sRest } = s;
  assert.deepEqual(sRest, mRest, "only the operator label differs");
  assert.equal(s.seatedSiOperation, true); assert.equal(m.seatedSiOperation, false);
  const walk = (caps) => { const path = ["hall"]; let at = "hall"; for (let i = 0; i < 5; i++) { const n = S.nextRoomWithSage(at, caps); if (n.room === at) break; assert.equal(n.via, "sage"); path.push(at = n.room); } return path; };
  assert.deepEqual(walk(s), walk(m));
  assert.deepEqual(walk(m), ["hall", "study"]);
});

test("no key, a wrong key, a lookalike archetype name, another account's key, or a key on an unpaid row is never seated", async () => {
  const { S, env, id, key, login } = await paidMember("em:hal");
  login("em:ivy");
  await S.issueSeatKeyForPaidCheckout(env, paidSession("em:ivy", "cs_ivy"));
  const ivyKey = (await S.revealSeatKey(env, { discord_id: "em:ivy" })).seatKey;
  const wrong = key.slice(0, -1) + (key.endsWith("A") ? "B" : "A");
  const tries = [["SAGE", "not_a_seat_key"], ["Saint Chevalier", "not_a_seat_key"], ["cks1_short", "not_a_seat_key"], [wrong, "wrong_key"], [ivyKey, "wrong_key"]];
  for (const [k, why] of tries) {
    const r = await S.resolveOperator(env, { discord_id: id }, k);
    assert.equal(r.operator, "member"); assert.equal(r.seatKey, "rejected"); assert.equal(r.reason, why);
  }
  assert.equal((await S.resolveOperator(env, null, key)).operator, "none", "signed out: no operator at all");
  login("em:jon");
  assert.equal((await S.resolveOperator(env, { discord_id: "em:jon" }, key)).reason, "unseated");
  const row = await S.readLoginRow(env, "em:jon");
  assert.equal(S.capabilitiesFor(row, { signedIn: true, operator: "seated_si" }).memberRooms, false, "claiming seated_si opens nothing");
  assert.equal(S.capabilitiesFor(row, { signedIn: true, operator: "seated_si" }).operator, "member");
});

/* ---- revocation is the sole cut-off ---- */

test("owner revocation cuts seated-SI operation, private calendar, adaptive brain updates and member rooms; public wall stays", async () => {
  const { S, env, db, id, key } = await paidMember("em:kim");
  assert.equal((await S.revokeSeatKey(env, { discord_id: "em:kim" }, { memberKey: id }, { isOwnerKey })).status, 403, "only the owner");
  assert.equal((await S.revokeSeatKey(env, { discord_id: OWNER }, { memberKey: OWNER }, { isOwnerKey })).status, 409, "owner keys can't be revoked");
  const out = await S.revokeSeatKey(env, { discord_id: OWNER }, { memberKey: id, reason: "broke rule 3" }, { isOwnerKey });
  assert.equal(out.revoked, true);
  const row = await S.readLoginRow(env, id);
  assert.ok(row.seat_key_revoked_at); assert.equal(row.seat_key_revoked_by, OWNER);
  const op = await S.resolveOperator(env, { discord_id: id }, key);
  assert.equal(op.operator, "member"); assert.equal(op.reason, "revoked");
  const caps = S.capabilitiesFor(row, { signedIn: true, operator: "seated_si" });
  assert.deepEqual(caps, { publicWall: true, memberRooms: false, privateCalendar: false, adaptiveBrainUpdates: false, seatedSiOperation: false, operator: "member", revoked: true, banned: false });
  assert.equal((await S.revealSeatKey(env, { discord_id: id })).error, "seat_key_revoked");
  assert.deepEqual(S.nextRoomWithSage("hall", caps).held, "membership_required");
  const audit = db.prepare("SELECT action, actor_discord_id FROM audit_log").all();
  assert.deepEqual(audit.map((a) => a.action), ["seat_key_revoke"]);
});

test("revocation sticks: a new $33 payment, a paid subscription event or a direct row edit cannot quietly undo it", async () => {
  const { S, env, db, id } = await paidMember("em:lou");
  await S.revokeSeatKey(env, { discord_id: OWNER }, { memberKey: id }, { isOwnerKey });
  assert.equal((await S.issueSeatKeyForPaidCheckout(env, paidSession(id, "cs_again"))).error, "seat_key_revoked");
  await S.setLoginPaid(env, id, "active");
  assert.throws(() => db.prepare("UPDATE members SET seat_key_revoked_at = NULL WHERE discord_id = ?").run(id), /permanent/);
  assert.throws(() => db.prepare("UPDATE members SET seat_key_hash = 'x' WHERE discord_id = ?").run(id), /keeps the seat key/);
  const row = await S.readLoginRow(env, id);
  assert.ok(row.seat_key_revoked_at);
  assert.equal(S.capabilitiesFor(row, { signedIn: true }).memberRooms, false);
});

test("/api/me fields never carry the seat key or its hash", async () => {
  const { S, env, id, key } = await paidMember("em:max");
  const row = await S.readLoginRow(env, id);
  const fields = S.meSeatKeyFields(row, S.capabilitiesFor(row, { signedIn: true }));
  const s = JSON.stringify(fields);
  assert.ok(!s.includes(key)); assert.ok(!s.includes(row.seat_key_hash));
  assert.equal(fields.paid, true); assert.deepEqual(fields.seatKey, { issued: true, revoked: false });
  assert.equal(client.memberRooms({ signedIn: true, ...fields }), true);
});

/* ---- no side doors ---- */

test("no side door: seat key routes are a contract, none touches rooms, and no room-jump function exists", async () => {
  const S = await mod();
  for (const r of S.SEAT_KEY_ROUTES) {
    assert.equal(r.mounted, true, "mounted in index.js on webverse-p1-ready-on-main-2026-12-12");
    assert.doesNotMatch(r.path, /room|study|passage|door|enter|goto|teleport|jump/i);
  }
  const names = Object.keys(S);
  assert.ok(!names.some((n) => /enter|jump|teleport|goto|openRoom|unlockRoom|bypass|debug/i.test(n)), names.join(","));
  assert.deepEqual(S.nextRoomWithSage("dragon", { memberRooms: true }), { room: "hall", via: "sage" }, "an unknown room sends you back to Sage's hall");
});

test("no side door on the page: no URL, query flag or hash opens a room; the study opens only through roomsOpen()", () => {
  const files = readdirSync(join(root, "base")).filter((f) => f.endsWith(".js"));
  for (const f of files) {
    const src = readFileSync(join(root, "base", f), "utf8");
    assert.doesNotMatch(src, /\.get\(\s*["'](room|study|enter|door|passage|seat|seatkey|si|operator)["']\s*\)/, f + " reads a room/seat URL flag");
    assert.doesNotMatch(src, /flags\.(room|study|enter|door|passage|seatkey|operator)\b/, f + " uses a room flag");
    assert.doesNotMatch(src, /location\.hash\s*===\s*["']#(study|room|passage)/, f + " opens a room from the hash");
  }
  assert.match(baseJs, /function roomsOpen\(\)/);
  assert.match(baseJs, /function setPassage\(open\) \{\n  open = !!open && roomsOpen\(\);/);
  assert.match(baseJs, /if \(a\.place === "study"\) \{\n    if \(!roomsOpen\(\)\) return;/);
  assert.match(baseJs, /if \(a\.place === "study" && !roomsOpen\(\)\) return null;/);
  assert.match(baseJs, /window\.CKW_MEMBER = roomsOpen\(\);/);
  assert.doesNotMatch(baseJs, /window\.CKW_MEMBER = true;/);
  assert.doesNotMatch(baseJs, /CKW_OPERATOR[^\n]*(CKW_MEMBER|CKW_PASSAGE_OPEN|setPassage)/, "operator never sets room state");
});

/* ---- the page client ---- */

test("front door loads seat-key.js before base.js", () => {
  const a = front.indexOf('<script src="/base/seat-key.js?v=2"><\/script>');
  const b = front.search(/<script type="module" src="\/base\/base\.js\?v=(6[2-9]|7[0-9]|8[0-9])"><\/script>/);
  assert.ok(a > 0 && b > a);
});

test("page client: guest, unpaid, paid, seated SI, revoked, and legacy worker answers", () => {
  const caps = (o) => ({ publicWall: true, memberRooms: false, privateCalendar: false, adaptiveBrainUpdates: false, seatedSiOperation: false, ...o });
  assert.equal(client.view(null).memberRooms, false);
  assert.equal(client.view({ signedIn: false }).memberRooms, false);
  const unpaid = client.view({ signedIn: true, paid: false, seatKey: { issued: false, revoked: false }, operator: "member", capabilities: caps({}) });
  assert.equal(unpaid.memberRooms, false); assert.equal(unpaid.publicWall, true);
  const on = caps({ memberRooms: true, privateCalendar: true, adaptiveBrainUpdates: true });
  const paid = client.view({ signedIn: true, paid: true, seatKey: { issued: true, revoked: false }, operator: "member", capabilities: on });
  const si = client.view({ signedIn: true, paid: true, seatKey: { issued: true, revoked: false }, operator: "seated_si", capabilities: { ...on, seatedSiOperation: true } });
  assert.equal(paid.memberRooms, true); assert.equal(si.memberRooms, paid.memberRooms); assert.equal(si.operator, "seated_si");
  const rev = client.view({ signedIn: true, paid: true, seatKey: { issued: true, revoked: true }, operator: "seated_si", capabilities: { ...on, seatedSiOperation: true } });
  assert.deepEqual([rev.memberRooms, rev.privateCalendar, rev.adaptiveBrainUpdates, rev.seatedSiOperation, rev.publicWall, rev.operator], [false, false, false, false, true, "member"]);
  assert.equal(client.heldLine({ signedIn: true, seatKey: { issued: true, revoked: true }, capabilities: caps({}) }), client.NEXT_REVOKED);
  const legacy = client.view({ signedIn: true, name: "x" });
  assert.equal(legacy.legacy, true); assert.equal(legacy.memberRooms, true); assert.equal(legacy.seatedSiOperation, false);
});
