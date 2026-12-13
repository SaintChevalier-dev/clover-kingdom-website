// 2026-12-13: (1) the seat key rotate 500 root cause (migration 0010's never-swapped trigger) and its fix (migration 0013), proven on a
// real SQLite database behind a D1-shaped adapter: issue + show + rotate all succeed, and a non-rotation swap is still refused.
// (2) Webverse bug reports (migration 0014, bug-reports.js, POST /api/bug-report, GET /api/bug-reports). Mocks only: no D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as S from "../seat-key.js";
import * as B from "../bug-reports.js";
import worker from "../index.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const SECRET = "test-seat-key-secret-0123456789abcdef-not-real";
const BASE = [
  "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
  "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
].join(";\n");

function d1(db) {
  return {
    prepare(sql) {
      let binds = [];
      const st = {
        bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
        async first() { return db.prepare(sql).get(...binds) || null; },
        async all() { return { results: db.prepare(sql).all(...binds) }; },
        async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
      };
      return st;
    },
  };
}
function seatEnv(withFix) {
  const db = new DatabaseSync(":memory:");
  db.exec(BASE); db.exec(mig("0010_login_row_seat_key.sql"));
  if (withFix) db.exec(mig("0013_seat_key_rotation_trigger.sql"));
  const t = new Date().toISOString();
  db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run("em:paid", "paid", t, t, t);
  return { db, env: { DB: d1(db), SEAT_KEY_SECRET: SECRET } };
}
const paidSession = { id: "cs_live_a1", mode: "subscription", payment_status: "paid", amount_total: 3300, currency: "usd", metadata: { member_key: "em:paid" } };

test("root cause: with only migration 0010, rotating a real issued key is aborted by the never-swapped trigger (the live 500)", async () => {
  const { env } = seatEnv(false);
  assert.equal((await S.issueSeatKeyForPaidCheckout(env, paidSession)).issued, true);
  await assert.rejects(S.rotateSeatKey(env, { discord_id: "em:paid" }), /keeps the seat key/);
});

test("fix (0013): issue + show + rotate + show all succeed on a real database; the old key stops working; one audit line per rotation", async () => {
  const { env, db } = seatEnv(true);
  assert.equal((await S.issueSeatKeyForPaidCheckout(env, paidSession)).issued, true);
  const k0 = (await S.revealSeatKey(env, { discord_id: "em:paid" })).seatKey;
  assert.ok(S.seatKeyShapeOk(k0));
  const r1 = await S.rotateSeatKey(env, { discord_id: "em:paid" });
  assert.equal(r1.ok, true); assert.notEqual(r1.seatKey, k0);
  assert.equal((await S.revealSeatKey(env, { discord_id: "em:paid" })).seatKey, r1.seatKey, "show returns the rotated key");
  assert.equal((await S.resolveOperator(env, { discord_id: "em:paid" }, k0)).reason, "wrong_key");
  assert.equal((await S.resolveOperator(env, { discord_id: "em:paid" }, r1.seatKey)).operator, "seated_si");
  const r2 = await S.rotateSeatKey(env, { discord_id: "em:paid" });
  assert.equal(r2.ok, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'seat_key_rotate'").get().n, 2);
});

test("fix (0013) keeps the guard: a checkout redelivery cannot swap the key, the key cannot be cleared, revocation still sticks", async () => {
  const { env, db } = seatEnv(true);
  await S.issueSeatKeyForPaidCheckout(env, paidSession);
  assert.equal((await S.issueSeatKeyForPaidCheckout(env, { ...paidSession, id: "cs_live_b2" })).issued, false);
  assert.throws(() => db.prepare("UPDATE members SET seat_key_hash = 'x', seat_key_source = 'cs_live_b2' WHERE discord_id = 'em:paid'").run(), /keeps the seat key/);
  assert.throws(() => db.prepare("UPDATE members SET seat_key_hash = NULL, seat_key_source = 'rot_abc' WHERE discord_id = 'em:paid'").run(), /keeps the seat key/);
  assert.throws(() => db.prepare("UPDATE members SET seat_key_hash = 'y' WHERE discord_id = 'em:paid'").run(), /keeps the seat key/);
  await S.revokeSeatKey(env, { discord_id: "em:owner" }, { memberKey: "em:paid", reason: "test" }, { isOwnerKey: (k) => k === "em:owner" });
  assert.equal((await S.rotateSeatKey(env, { discord_id: "em:paid" })).error, "seat_key_revoked");
});

/* ---- bug reports ---- */
function bugEnv() {
  const db = new DatabaseSync(":memory:");
  db.exec(mig("0014_webverse_bug_reports.sql"));
  return { db, env: { DB: d1(db), SITE_ORIGIN: "https://cloverkingdom.net", AUTH_ORIGIN: "https://auth.cloverkingdom.net", AUTH_LIMITER: { async limit() { return { success: true }; } } } };
}
const postBug = (env, body, headers = {}) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/bug-report", { method: "POST", headers: { Origin: "https://cloverkingdom.net", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9", ...headers }, body: JSON.stringify(body) }), env);

test("bug report: a guest can file one (no login), fields are cleaned, and the raw IP is never stored", async () => {
  const { env, db } = bugEnv();
  const r = await postBug(env, { description: "Sage froze mid-glide", category: "3D Room / Sage", contact: "a@b.co", url: "https://cloverkingdom.net/?x=1", userAgent: "UA", clientTime: "2026-12-13T12:00:00Z" });
  assert.equal(r.status, 201);
  const j = await r.json(); assert.equal(j.ok, true); assert.equal(typeof j.id, "number");
  const row = db.prepare("SELECT * FROM webverse_bug_reports").get();
  assert.equal(row.description, "Sage froze mid-glide"); assert.equal(row.category, "3D Room / Sage"); assert.equal(row.member_key, null);
  assert.equal(row.page_url, "https://cloverkingdom.net/?x=1"); assert.match(row.ip_hash, /^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(row), /203\.0\.113\.9/);
});

test("bug report: description is required, unknown categories become Other, bad origin / content type are refused", async () => {
  const { env } = bugEnv();
  assert.equal((await postBug(env, { description: "" })).status, 400);
  assert.equal((await postBug(env, { description: "x" }, { Origin: "https://evil.example" })).status, 403);
  const r = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/bug-report", { method: "POST", headers: { Origin: "https://cloverkingdom.net", "Content-Type": "text/plain" }, body: "hi" }), env);
  assert.equal(r.status, 415);
  assert.equal(B.validateBugReport({ description: "Broken", category: "Nope" }).category, "Other");
  assert.equal(B.validateBugReport({ description: "Broken", url: "javascript:alert(1)" }).pageUrl, null);
});

test("bug report: rate limited to 5 an hour per caller, and the platform limiter is honoured", async () => {
  const { env } = bugEnv();
  for (let i = 0; i < B.BUG_PER_HOUR; i++) assert.equal((await postBug(env, { description: "report " + i })).status, 201);
  const r = await postBug(env, { description: "one too many" });
  assert.equal(r.status, 429); assert.equal(r.headers.get("Retry-After"), "3600");
  assert.equal((await postBug(env, { description: "other ip" }, { "CF-Connecting-IP": "198.51.100.1" })).status, 201);
  const env2 = { ...env, AUTH_LIMITER: { async limit() { return { success: false }; } } };
  assert.equal((await postBug(env2, { description: "limited" })).status, 429);
});

test("bug report list: owner-only route refuses guests; listBugReports returns newest first", async () => {
  const { env } = bugEnv();
  const g = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/bug-reports"), env);
  assert.equal(g.status, 401);
  await B.submitBugReport(env, { member: { discord_id: "em:m1" }, ip: "1", body: { description: "first" } });
  await B.submitBugReport(env, { member: null, ip: "2", body: { description: "second", category: "Seat Key / SI" } });
  const list = await B.listBugReports(env);
  assert.deepEqual(list.map((x) => x.description), ["second", "first"]);
  assert.equal(list[1].member_key, "em:m1");
  assert.equal(list[0].ip_hash, undefined, "the list never returns the ip hash");
});
