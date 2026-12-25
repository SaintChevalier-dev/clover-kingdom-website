// ESSENCE LOCK-DOWN (2026-12-13, Saint Chevalier t4514u: "make sure that we got the whole ESSence game on lock"). One test per exploit, driven
// through the real worker with the in-memory D1 double. Every test states what a cheater tries and asserts the SAFE outcome, so it FAILS
// on the pre-fix worker (that is the "before" run, kept in the audit ledger) and PASSES on the fixed one (the "after" run).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";
import * as S from "../seat-key.js";
import { envFor } from "./support/auth-db.js";
import { signTicket } from "../essence-ticket.js";

const SECRET = "test-seat-key-secret-0123456789abcdef";
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const newEnv = (over = {}) => envFor({ SEAT_KEY_SECRET: SECRET, ESSENCE_TICKET_KEY: "test-essence-ticket-key-0123456789abcdef0123", ...over });
async function paidMember(env, id) {
  const src = "cs_test_" + id.replace(/[^A-Za-z0-9]/g, "");
  const key = await S.deriveSeatKey(SECRET, id, src);
  env.DB.members.set(id, { discord_id: id, display_name: "Paid " + id, blocked: 0, session_epoch: 0, is_si: 0, paid: 1, paid_at: "2026-12-12T00:00:00Z",
    seat_key_hash: await S.hashSeatKey(key), seat_key_source: src, seat_key_issued_at: "2026-12-12T00:00:00Z", seat_key_revoked_at: null });
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const get = (env, tok, path) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { headers: { Cookie: "__Host-ckw_session=" + tok, Origin: SITE } }), env);
const rawPost = (env, tok, path, body) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method: "POST", headers: { Cookie: "__Host-ckw_session=" + tok, Origin: SITE, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }), env);
/* Sage-signed credits: a page turn carries the ticket ck-sage-live signed for that text. Tests sign like Sage does unless they pass t themselves. */
const TICKET_KEY = "test-essence-ticket-key-0123456789abcdef0123";
const tid = (s) => { let h = 0n; for (const ch of String(s)) h = (h * 131n + BigInt(ch.codePointAt(0))) % (1n << 128n); return h.toString(16).padStart(32, "0").slice(-32); };
async function post(env, tok, path, body) {
  if (path === "/api/essence/turn" && body && typeof body.q === "string" && !("t" in body) && env.ESSENCE_TICKET_KEY) body = { ...body, t: await signTicket(env.ESSENCE_TICKET_KEY, body.q, Date.now(), tid(body.id || body.q)) };
  return rawPost(env, tok, path, body);
}
const realNow = Date.now;
let clock = null;
const at = (iso) => { clock = Date.parse(iso); Date.now = () => clock; };
const tick = (ms) => { clock += ms; };
const done = () => { Date.now = realNow; clock = null; };
const turns = (env, id) => { const r = env.DB.essence.get(id); return r ? (JSON.parse(r.progress_json).turns || 0) : 0; };
const ecOf = (env, id) => { const r = env.DB.essence.get(id); if (!r) return 0; const p = JSON.parse(r.progress_json); return p.ec !== undefined ? p.ec : (p.turns || 0) * 100; };
let uid = 0;
const nid = () => "req-" + (++uid).toString().padStart(6, "0") + "-abcdef";
const ask = (env, tok, q, extra = {}) => post(env, tok, "/api/essence/turn", { id: nid(), q, ...extra }).then((r) => r.json());
async function fresh(id = "gh:4001") { const env = newEnv({ PAID_LOGIN_GATE: "on" }); await paidMember(env, id); const tok = await session(env, id, "tok-" + id); return { env, tok, id }; }
const REAL = [
  "How does the Round Table decide which topic gets tabled first?",
  "Which archetype would help me write a short story about my grandfather?",
  "What happens to my saved scrolls if I cancel my membership next month?",
  "Can you explain how the calendar feed picks the events it shows me?",
  "Why does Sage remember some things between visits but not others?",
  "How would I build a small Cloudflare worker that stores my notes?",
  "Where do I report a broken link I found on the offers page?",
  "What is the difference between the research shelf and the intel shelf?",
  "Is there a way to export the conversation I had with Sage yesterday?",
  "Tell me how the seat key works when an SI operates my login for me",
];

test("EX-01 forged saves: looping POST /api/essence with a bigger turns number never raises a Member's essence", async () => {
  const { env, tok, id } = await fresh();
  for (let i = 0; i < 40; i++) await post(env, tok, "/api/essence", { progress: { turns: (turns(env, id) || 0) + 5, passage: true } });
  assert.equal(turns(env, id), 0, "40 forged saves must earn nothing");
  await post(env, tok, "/api/essence", { progress: { turns: 10000000 } });
  assert.equal(turns(env, id), 0);
});

test("EX-02 empty pings: POST /api/essence/turn with no question (the old page sent '{}') earns nothing, even spaced out", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  try { for (let i = 0; i < 30; i++) { await post(env, tok, "/api/essence/turn", {}); tick(4000); } } finally { done(); }
  assert.equal(turns(env, id), 0, "30 empty turns must earn nothing");
});

test("EX-03 raw message count: junk, filler and keyboard-mash messages earn nothing", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  try {
    for (const q of ["aaaaaaaa", "asdfasdfasdf", "hello hello hello hello", "??????????????????????", "1234567890123", "lol lol lol lol lol lol", "ok", "x".repeat(300), "a b c d e f g h i j", "thethethethethethethe"]) { const r = await ask(env, tok, q); assert.equal(r.awarded, false, q); tick(9000); }
  } finally { done(); }
  assert.equal(turns(env, id), 0);
});

test("EX-04 replay: sending the very same request (same id, same text) again earns nothing the second time", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  try {
    const body = { id: "replay-0001-abcdef", q: REAL[0] };
    const a = await (await post(env, tok, "/api/essence/turn", body)).json();
    tick(20000);
    const b = await (await post(env, tok, "/api/essence/turn", body)).json();
    assert.equal(a.awarded, true);
    assert.equal(b.awarded, false);
  } finally { done(); }
  assert.equal(turns(env, id), 1);
});

test("EX-05 near-duplicates: the same question reworded a little, ten times, earns once", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  try {
    const base = "How does the Round Table decide which topic gets tabled first";
    const variants = [base + "?", base + " ?", "Hey, " + base + "?", base.toUpperCase() + "?", base + " please?", base.replace("decide", "choose") + "?", "So " + base + "?", base + " exactly?", "Tell me: " + base + "?", base + "!!"];
    for (const q of variants) { await ask(env, tok, q); tick(9000); }
  } finally { done(); }
  assert.equal(turns(env, id), 1, "ten rewordings = one credit");
});

test("EX-06 scripted spam inside the rate limit: distinct questions every 3 seconds are held to the gap, the burst limit and the daily cap", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  let paid = 0;
  try {
    for (let i = 0; i < 100; i++) { const r = await ask(env, tok, "Question number " + i + " about " + ["the table", "the shelves", "my login", "the calendar", "the study", "the door"][i % 6] + " and why it " + ["opens", "closes", "changes", "moves", "sings", "waits"][(i * 5) % 6] + " for visitor " + (i * 7919)); if (r.awarded) paid++; tick(3000); }
  } finally { done(); }
  assert.ok(paid <= 8, "at most 8 paid questions in 10 minutes, got " + paid);
  assert.ok(turns(env, id) <= 8);
});

test("EX-07 daily cap: a patient script that stays under the burst limit still stops at the daily cap", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T00:05:00Z");
  try {
    for (let i = 0; i < 300; i++) { await ask(env, tok, "Distinct inquiry " + i + " regarding " + ["quartz", "lantern", "harbor", "violin", "orchard", "compass", "marble", "thistle"][i % 8] + " " + ["quartz", "lantern", "harbor", "violin", "orchard", "compass", "marble", "thistle"][(i * 3 + 1) % 8] + " number " + (i * 104729)); tick(80000); }
  } finally { done(); }
  assert.ok(ecOf(env, id) <= 4000, "never more than 40 essence in a day, got " + ecOf(env, id) / 100);
});

test("EX-08 race: eight parallel requests with eight different real questions credit at most one (the gap rule holds under concurrency)", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  try { await Promise.all(REAL.slice(0, 8).map((q) => post(env, tok, "/api/essence/turn", { id: nid(), q }))); } finally { done(); }
  assert.equal(turns(env, id), 1, "parallel requests must not each be credited");
});

test("EX-08b race: two requests that both read the same row cannot both be credited (second write loses and re-judges)", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  try {
    await post(env, tok, "/api/essence", { progress: { passage: true } });
    /* a second credit lands from another request between our read and our write */
    env.DB.essenceRace = () => { const row = env.DB.essence.get(id); const p = JSON.parse(row.progress_json); p.turns = 1; p.ec = 100; p.lastTurnAt = new Date(Date.now() - 500).toISOString(); p.turnDay = "2026-12-13"; p.turnDayCount = 1; p.dayEc = 100; row.progress_json = JSON.stringify(p); };
    const r = await ask(env, tok, REAL[3]);
    assert.equal(r.awarded, false, "the loser is turned away: " + JSON.stringify(r));
  } finally { done(); }
  assert.equal(turns(env, id), 1);
});

test("EX-09 race: a different request landing between this request's read and write is never overwritten (compare-and-swap, no lost update)", async () => {
  const { env, tok, id } = await fresh();
  await post(env, tok, "/api/essence", { progress: { askedNextAt: "2026-12-13T19:30:00Z" } });
  at("2026-12-13T20:00:00Z");
  try {
    /* just before the credit is written, another request saves the passage on the same row */
    env.DB.essenceRace = () => { const row = env.DB.essence.get(id); const p = JSON.parse(row.progress_json); p.passage = true; p.steps = { study: { takenAt: "2026-12-13T19:59:00Z" } }; row.progress_json = JSON.stringify(p); };
    const r = await ask(env, tok, REAL[0]);
    assert.equal(r.awarded, true, "the credit is retried, not dropped");
  } finally { done(); }
  const p = JSON.parse(env.DB.essence.get(id).progress_json);
  assert.equal(p.turns, 1); assert.equal(p.passage, true, "the concurrent save survived"); assert.equal(p.steps.study.takenAt, "2026-12-13T19:59:00Z");
});

test("EX-10 guest carry-over: a Member's first login can no longer be given free essence from a Guest visit", async () => {
  const { env, tok, id } = await fresh();
  const r = await (await post(env, tok, "/api/essence/carry", { turns: 20 })).json();
  assert.equal(r.carried, 0);
  assert.equal(turns(env, id), 0);
});

test("EX-11 many accounts: ten fresh Member accounts each get nothing from the carry door and nothing from empty pings", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  const toks = [];
  for (let i = 0; i < 10; i++) { const id = "gh:46" + String(i).padStart(2, "0"); await paidMember(env, id); toks.push(await session(env, id, "tok-" + id)); }
  at("2026-12-13T20:00:00Z");
  try { for (const tok of toks) { await post(env, tok, "/api/essence/carry", { turns: 20 }); await post(env, tok, "/api/essence/turn", {}); } } finally { done(); }
  const total = [...env.DB.essence.keys()].reduce((n, k) => n + turns(env, k), 0);
  assert.equal(total, 0);
});

test("EX-12 forged bookkeeping: a save that sends its own ec, ids, fp, topics, day counters or timestamps changes none of them", async () => {
  const { env, tok, id } = await fresh();
  at("2026-12-13T20:00:00Z");
  try { await ask(env, tok, REAL[0]); } finally { done(); }
  const before = env.DB.essence.get(id).progress_json;
  await post(env, tok, "/api/essence", { progress: { ec: 99999999, dayEc: 0, turnDayCount: 0, turnDay: "2020-01-01", lastTurnAt: "2020-01-01T00:00:00Z", ids: [], fp: [], topics: {}, recent: [], areas: [], teachDay: 0, carriedAt: "2020-01-01T00:00:00Z" } });
  assert.equal(env.DB.essence.get(id).progress_json, before, "stored essence is byte-identical");
});

test("EX-13 Guests: every Essence route answers 401 with no cookie and writes nothing", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  for (const [m, p] of [["GET", "/api/essence"], ["POST", "/api/essence"], ["POST", "/api/essence/turn"], ["POST", "/api/essence/carry"]]) {
    const r = await worker.fetch(new Request("https://auth.cloverkingdom.net" + p, { method: m, headers: { Origin: SITE, "Content-Type": "application/json" }, body: m === "POST" ? JSON.stringify({ id: nid(), q: REAL[0], turns: 99 }) : undefined }), env);
    assert.equal(r.status, 401, m + " " + p);
  }
  assert.equal(env.DB.essence.size, 0);
});

test("EX-14 another Member's row is unreachable: the credit lands on the session's own login only", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  await paidMember(env, "gh:4701"); await paidMember(env, "gh:4702");
  const a = await session(env, "gh:4701", "tok-a");
  at("2026-12-13T20:00:00Z");
  try { await post(env, a, "/api/essence/turn", { id: nid(), q: REAL[1], discord_id: "gh:4702", member: "gh:4702" }); } finally { done(); }
  assert.equal(turns(env, "gh:4701"), 1); assert.equal(turns(env, "gh:4702"), 0);
});

test("EX-15 a Member's response never carries the repeat-detection sketches or request ids", async () => {
  const { env, tok } = await fresh();
  at("2026-12-13T20:00:00Z");
  let r;
  try { r = await ask(env, tok, REAL[2]); } finally { done(); }
  const g = await (await get(env, tok, "/api/essence")).json();
  for (const body of [r, g]) { const s = JSON.stringify(body); assert.doesNotMatch(s, /"fp"|"ids"|"recent"|"topics"/); }
});

/* ---- the good path still pays, same for everyone ---- */

test("OK-01 real, different questions earn 1 essence each at the same rate for every Member, and the page gets the new total", async () => {
  const a = await fresh("gh:4801"), b = await fresh("gh:4802");
  at("2026-12-13T20:00:00Z");
  try { for (let i = 0; i < 3; i++) { const x = await ask(a.env, a.tok, REAL[i]); const y = await ask(b.env, b.tok, REAL[i]); assert.equal(x.awarded, true); assert.equal(y.awarded, true); assert.equal(x.progress.turns, i + 1); tick(9000); } } finally { done(); }
  assert.equal(ecOf(a.env, a.id), ecOf(b.env, b.id)); assert.equal(turns(a.env, a.id), 3);
});

test("OK-02 repeats on one subject earn less and less through the day, and a Member who produced something that day is not slowed", async () => {
  const slow = await fresh("gh:4803"), maker = await fresh("gh:4804");
  maker.env.DB.producedScroll = "gh:4804";
  const SUBJ = ["How much does a membership cost each month?", "Can I pause my subscription over the summer?", "When does the next billing date arrive after I join?", "Will a refund come back to the same card I paid with?", "Is there a coupon for new members this week?", "What happens to my seat key if payment fails?", "Does cancelling remove my saved essence right away?", "Can two people share one membership between them?", "Which payment methods does checkout accept today?", "How do I update the card on my membership?", "Do members get an invoice by email each month?", "Is the trial free before the first charge happens?", "Can I switch my membership to a yearly plan later?", "Why was my membership charge higher than I expected?"];
  const subj = (i) => SUBJ[i];
  at("2026-12-13T10:00:00Z");
  try { for (let i = 0; i < 14; i++) { await ask(slow.env, slow.tok, subj(i)); await ask(maker.env, maker.tok, subj(i)); tick(90000); } } finally { done(); }
  const s = ecOf(slow.env, slow.id), m = ecOf(maker.env, maker.id);
  assert.ok(s < 14 * 100, "decayed: " + s);
  assert.ok(s >= 5 * 100, "still earns something: " + s);
  assert.equal(m, 14 * 100, "no decay for someone who produced: " + m);
});

test("OK-03 teach-back pays double, a few a day; exploring pays once per area, ever", async () => {
  const { env, tok, id } = await fresh("gh:4805");
  at("2026-12-13T20:00:00Z");
  try {
    const t = await ask(env, tok, "Let me teach you something: the guayusa leaf is brewed like tea and was used by the Kichwa people before every hunt to stay alert", { kind: "teach" });
    assert.equal(t.awarded, true); assert.equal(t.centi, 200);
    const e1 = await post(env, tok, "/api/essence/turn", { id: nid(), kind: "explore", area: "research" }).then((r) => r.json());
    const e2 = await post(env, tok, "/api/essence/turn", { id: nid(), kind: "explore", area: "research" }).then((r) => r.json());
    const e3 = await post(env, tok, "/api/essence/turn", { id: nid(), kind: "explore", area: "vault-of-free-stuff" }).then((r) => r.json());
    assert.deepEqual([e1.awarded, e2.awarded, e3.awarded], [true, false, false]);
  } finally { done(); }
  assert.equal(ecOf(env, id), 300);
});

test("OK-04 an old page that still sends carry or empty turns is told no, politely, and nothing breaks", async () => {
  const { env, tok } = await fresh("gh:4806");
  const r = await post(env, tok, "/api/essence/turn", {});
  assert.equal(r.status, 200); const j = await r.json(); assert.deepEqual([j.ok, j.awarded], [true, false]);
});
