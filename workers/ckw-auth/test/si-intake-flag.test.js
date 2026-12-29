// SI intake and flag list (staged 2026-12-29): validation, trust policy, flag decision, owner gate,
// and email payload building with Resend mocked. Real SQLite behind a D1-shaped adapter. No live D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import * as I from "../intake.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";
import POLICY from "../intake-trust-policy.json" with { type: "json" };

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";
const IP = "203.0.113.77";

function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } }; return st; } };
}

function makeEnv(extra = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
  ].join(";\n"));
  db.exec(mig("0007_member_revocations.sql"));
  db.exec(mig("0008_revocation_targets_and_cancel_retry.sql"));
  db.exec(mig("0038_si_intake.sql"));
  const env = {
    DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, INTAKE_IP_SALT: "test-intake-salt-not-real",
    AUTH_LIMITER: { async limit() { return { success: true }; } },
    RESEND_API_KEY: "re_test_not_real",
    OWNER_NOTIFY_EMAIL: "owner-notify@example.test",
    ...extra,
  };
  return { db, env };
}

const T0 = "2026-12-29T12:00:00.000Z";
function addMember(db, key, name, createdAt) {
  db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)").run(key, name, T0, createdAt || T0, T0);
}
async function addSession(db, key) {
  const tok = "tok-" + key.replace(/\W/g, "") + "-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), key, T0, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}

const good = {
  name: "River",
  found_via: "site",
  want: "I want to learn the Kingdom",
  message: "Hello, I found the site and would like to talk.",
  follow_ups: [{ id: "anything_else", question: "Is there anything else the Wizard King should know?", answer: "Just saying hello." }],
};

const call = (env, method, path, { tok, body, ip = IP, headers = {} } = {}) => worker.fetch(new Request(AUTH + path, {
  method,
  headers: { Origin: SITE, "CF-Connecting-IP": ip, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}), ...headers },
  body: body !== undefined ? JSON.stringify(body) : undefined,
}), env);

test("validation: name, found_via, want, message and follow-up answers are required; bad handles are refused", () => {
  assert.equal(I.validateIntake(null).error, "bad_json");
  assert.equal(I.validateIntake({ ...good, name: "A" }).error, "name_required");
  assert.equal(I.validateIntake({ ...good, found_via: "twitter" }).error, "found_via_required");
  assert.equal(I.validateIntake({ ...good, want: "no" }).error, "want_required");
  assert.equal(I.validateIntake({ ...good, message: "short" }).error, "message_required");
  assert.equal(I.validateIntake({ ...good, x_handle: "bad handle!" }).error, "bad_x_handle");
  assert.equal(I.validateIntake(good, { requireFollowUp: true }).ok, true);
  assert.equal(I.validateIntake({ ...good, follow_ups: [] }, { requireFollowUp: true }).error, "follow_up_required");
  const cleaned = I.validateIntake({ ...good, x_handle: "@River_One", name: "  River  " });
  assert.equal(cleaned.xHandle, "river_one");
  assert.equal(cleaned.name, "River");
});

test("trust policy: tiers follow who the person is, and the score is the named weights added up", () => {
  const stranger = I.scoreTrust({ foundVia: "x_post", xHandle: null, returning: false, answeredFollowUp: true }, POLICY);
  assert.equal(stranger.tier, "stranger");
  assert.equal(stranger.score, POLICY.tiers.stranger.weight + POLICY.found_via_weight.x_post + POLICY.follow_up_weight);
  assert.equal(stranger.flagged, false);

  const returning = I.scoreTrust({ foundVia: "site", returning: true, answeredFollowUp: false }, POLICY);
  assert.equal(returning.tier, "returning_visitor");

  const referred = I.scoreTrust({ foundVia: "referral", xHandle: "ally", answeredFollowUp: true }, POLICY);
  assert.equal(referred.tier, "referred");
  assert.equal(referred.score, POLICY.tiers.referred.weight + POLICY.found_via_weight.referral + POLICY.x_handle_weight + POLICY.follow_up_weight);

  const young = I.scoreTrust({ memberKey: "gh:1", memberDays: 12, foundVia: "site", answeredFollowUp: true }, POLICY);
  assert.equal(young.tier, "member_under_30_days");

  const older = I.scoreTrust({ memberKey: "gh:1", memberDays: 30, foundVia: "site" }, POLICY);
  assert.equal(older.tier, "member_30_days_or_more");
  assert.equal(older.flagged, true);

  const known = I.scoreTrust({ memberKey: "gh:circle", memberDays: 2, foundVia: "other" }, { ...POLICY, known_circle: { member_ids: ["gh:circle"], x_handles: [] } });
  assert.equal(known.tier, "known_circle");
  assert.equal(known.flagged, true);
});

test("flag decision: always-flag tiers and the score line both flag; a changed weight can unflag a stranger", () => {
  const member = I.scoreTrust({ memberKey: "em:m", memberDays: 40, foundVia: "other" }, POLICY);
  assert.equal(member.flagged, true);
  const quiet = I.scoreTrust({ foundVia: "other" }, POLICY);
  assert.equal(quiet.flagged, false);
  const raised = I.scoreTrust({ foundVia: "referral", xHandle: "pat", answeredFollowUp: true }, POLICY);
  assert.equal(raised.flagged, raised.score >= POLICY.flag_at_or_above);
  const custom = { ...POLICY, flag_at_or_above: 5, always_flag_tiers: [] };
  assert.equal(I.scoreTrust({ foundVia: "other" }, custom).flagged, true);
});

test("SI follow-up uses rules, not a model, and a future hook stays unused", async () => {
  const asked = await I.askSiFollowUp({ name: "River", found_via: "x_post", want: "Join", message: "Hi from a post, I want to visit." }, { SI_INTAKE_MODEL: "later" });
  assert.equal(asked.source, "rules");
  assert.ok(asked.questions.length >= 1 && asked.questions.length <= 2);
  assert.match(asked.questions[0].question, /X post/);
});

test("POST /api/intake stores a guest note, hashes the IP, and does not flag a quiet stranger", async () => {
  const { db, env } = makeEnv();
  const calls = [];
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200 }; };
  try {
    const follow = await call(env, "POST", "/api/intake/follow-up", { body: { ...good, follow_ups: undefined } });
    assert.equal(follow.status, 200);
    const q = await follow.json();
    assert.equal(q.ok, true);
    assert.ok(q.questions.length >= 1);
    const r = await call(env, "POST", "/api/intake", { body: good });
    assert.equal(r.status, 201);
    const row = db.prepare("SELECT * FROM si_intakes").get();
    assert.equal(row.name, "River");
    assert.equal(row.trust_tier, "stranger");
    assert.equal(row.flagged, 0);
    assert.equal(row.member_key, null);
    assert.match(row.ip_hash, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(JSON.stringify(row), /203\.0\.113\.77/);
    assert.equal(calls.length, 0, "no email for an unflagged stranger");
  } finally { globalThis.fetch = orig; }
});

test("signed-in member id and days are attached from the session, not from the form", async () => {
  const { db, env } = makeEnv();
  const created = new Date(Date.now() - 40 * 86400e3).toISOString();
  addMember(db, "gh:42", "Oak", created);
  const tok = await addSession(db, "gh:42");
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts) => { calls.push({ url: String(url), body: JSON.parse(opts.body) }); return { ok: true, status: 200 }; };
  try {
    const r = await call(env, "POST", "/api/intake", { tok, body: { ...good, member_key: "spoof", member_days: 999 } });
    assert.equal(r.status, 201);
    const row = db.prepare("SELECT * FROM si_intakes").get();
    assert.equal(row.member_key, "gh:42");
    assert.ok(row.member_days >= 39);
    assert.equal(row.member_name, "Oak");
    assert.equal(row.trust_tier, "member_30_days_or_more");
    assert.equal(row.flagged, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.resend.com/emails");
    assert.equal(calls[0].body.to[0], "owner-notify@example.test");
    assert.match(calls[0].body.subject, /^Talk to this person: River /);
    assert.match(calls[0].body.text, /You need to talk to this person/);
    assert.match(calls[0].body.text, /intake\/admin/);
    assert.doesNotMatch(JSON.stringify(calls[0].body), /re_test_not_real/);
  } finally { globalThis.fetch = orig; }
});

test("owner gate: guests and members cannot read or mark intakes; the owner can", async () => {
  const { db, env } = makeEnv();
  addMember(db, "gh:9", "Member");
  addMember(db, OWNER_DISCORD_ID, "Wizard King");
  const memberTok = await addSession(db, "gh:9");
  const ownerTok = await addSession(db, OWNER_DISCORD_ID);
  await I.submitIntake(env, { member: null, ip: IP, body: good, now: T0, fetchImpl: async () => ({ ok: true, status: 200 }) });
  assert.equal((await call(env, "GET", "/api/owner/intakes")).status, 401);
  assert.equal((await call(env, "GET", "/api/owner/intakes", { tok: memberTok })).status, 403);
  const listed = await call(env, "GET", "/api/owner/intakes", { tok: ownerTok });
  assert.equal(listed.status, 200);
  const body = await listed.json();
  assert.equal(body.ok, true);
  assert.equal(body.intakes.length, 1);
  assert.equal(body.intakes[0].ip_hash, undefined);
  const denied = await call(env, "POST", "/api/owner/intakes/handled", { tok: memberTok, body: { id: body.intakes[0].id } });
  assert.equal(denied.status, 403);
  const marked = await call(env, "POST", "/api/owner/intakes/handled", { tok: ownerTok, body: { id: body.intakes[0].id } });
  assert.equal(marked.status, 200);
  assert.equal(db.prepare("SELECT handled FROM si_intakes").get().handled, 1);
});

test("email payload building uses OWNER_NOTIFY_EMAIL and never hardcodes an inbox; Resend stays mocked", async () => {
  const one = I.buildOwnerEmail({
    to: "owner-notify@example.test",
    siteOrigin: SITE,
    intakes: [{ name: "River", found_via: "referral", message: "Please talk.", want: "A talk", trust_tier: "referred", trust_score: 54, reasons: ["Trust tier: referred (weight 38)"], x_handle: "river" }],
  });
  assert.equal(one.to[0], "owner-notify@example.test");
  assert.equal(one.subject, "Talk to this person: River (referred)");
  assert.match(one.text, /How they found the Kingdom: a referral/);
  assert.match(one.text, /Trust tier: referred/);
  assert.match(one.text, /Please talk/);
  assert.match(one.text, /https:\/\/cloverkingdom.net\/intake\/admin\//);
  const missing = I.buildOwnerEmail({ to: "", intakes: [{ name: "River" }] });
  assert.equal(missing.error, "email_payload_incomplete");
  const sends = [];
  const sent = await I.sendOwnerEmail({ RESEND_API_KEY: "re_test_not_real", OWNER_NOTIFY_EMAIL: "owner-notify@example.test" }, one, async (url, opts) => {
    sends.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
    return { ok: true, status: 200 };
  });
  assert.equal(sent.ok, true);
  assert.equal(sends[0].url, "https://api.resend.com/emails");
  const skipped = await I.sendOwnerEmail({ RESEND_API_KEY: "re_test_not_real" }, one, async () => ({ ok: true }));
  assert.equal(skipped.skipped, true);
});

test("flag emails are batched: a second flag inside the window waits, then one digest can go out", async () => {
  const { env } = makeEnv();
  const sends = [];
  const fetchImpl = async (url, opts) => { sends.push(JSON.parse(opts.body)); return { ok: true, status: 200 }; };
  const referred = { ...good, name: "Pat", found_via: "referral", x_handle: "pat", follow_ups: [{ id: "who_referred", question: "Who referred you to the Kingdom?", answer: "A friend named Oak." }] };
  const first = await I.submitIntake(env, { member: null, ip: "203.0.113.1", body: referred, now: "2026-12-29T12:00:00.000Z", fetchImpl });
  assert.equal(first.ok, true);
  assert.equal(sends.length, 1);
  const second = await I.submitIntake(env, { member: null, ip: "203.0.113.2", body: { ...referred, name: "Kim" }, now: "2026-12-29T12:03:00.000Z", fetchImpl });
  assert.equal(second.ok, true);
  assert.equal(sends.length, 1, "second flag waits inside the batch window");
  const flushed = await I.flushOwnerNotices(env, { now: "2026-12-29T12:11:00.000Z", fetchImpl });
  assert.equal(flushed.sent, 1);
  assert.equal(sends.length, 2);
  assert.match(sends[1].subject, /Talk to these people|Talk to this person/);
});

test("honeypot, bad origin, and missing table fail closed or stay quiet", async () => {
  const { db, env } = makeEnv();
  const honey = await call(env, "POST", "/api/intake", { body: { ...good, company_website: "https://spam.test" } });
  assert.equal(honey.status, 201);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM si_intakes").get().n, 0);
  assert.equal((await call(env, "POST", "/api/intake", { body: good, headers: { Origin: "https://evil.example" } })).status, 403);
  const bare = makeEnv();
  bare.db.exec("DROP TABLE si_intakes");
  const down = await call(bare.env, "POST", "/api/intake", { body: good });
  assert.equal(down.status, 503);
});
