// SAGE-SIGNED ESSENCE CREDITS (2026-12-13, Saint Chevalier pt4517u "finish everything"): ckw-auth credits a question or teach-back only with a
// ticket ck-sage-live signed for that text (valid HMAC, fresh, matching text, never used before). Each test is one cheat or one edge.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";
import * as S from "../seat-key.js";
import { envFor } from "./support/auth-db.js";
import { signTicket, verifyTicket, ticketText } from "../essence-ticket.js";

const SECRET = "test-seat-key-secret-0123456789abcdef";
const KEY = "test-essence-ticket-key-0123456789abcdef0123";
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function member(env, id) {
  const src = "cs_test_" + id.replace(/[^A-Za-z0-9]/g, "");
  const key = await S.deriveSeatKey(SECRET, id, src);
  env.DB.members.set(id, { discord_id: id, display_name: "Paid " + id, blocked: 0, session_epoch: 0, is_si: 0, paid: 1, paid_at: "2026-12-12T00:00:00Z",
    seat_key_hash: await S.hashSeatKey(key), seat_key_source: src, seat_key_issued_at: "2026-12-12T00:00:00Z", seat_key_revoked_at: null });
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
  const tok = "tok-" + id, h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
const post = (env, tok, body) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/essence/turn", { method: "POST", headers: { Cookie: "__Host-ckw_session=" + tok, Origin: SITE, "Content-Type": "application/json" }, body: JSON.stringify(body) }), env).then((r) => r.json());
const turns = (env, id) => { const r = env.DB.essence.get(id); return r ? (JSON.parse(r.progress_json).turns || 0) : 0; };
const Q = "How does the Round Table decide which topic gets tabled first?";
const Q2 = "Which archetype would help me write a short story about my grandfather?";
async function setup(over = {}) { const env = envFor({ SEAT_KEY_SECRET: SECRET, PAID_LOGIN_GATE: "on", ESSENCE_TICKET_KEY: KEY, ...over }); const a = await member(env, "gh:9101"); const b = await member(env, "gh:9102"); return { env, a, b }; }

test("ST-01 a real Sage-signed question earns; the client id and kind are ignored", async () => {
  const { env, a } = await setup();
  const r = await post(env, a, { id: "client-chosen-id-1", kind: "teach", q: Q, t: await signTicket(KEY, Q) });
  assert.equal(r.awarded, true); assert.equal(r.kind, "ask"); assert.equal(r.centi, 100);
  assert.equal(turns(env, "gh:9101"), 1);
});
test("ST-02 forged unsigned turns (the old page body, or no ticket at all) earn nothing", async () => {
  const { env, a } = await setup();
  for (let i = 0; i < 5; i++) assert.equal((await post(env, a, { id: "forged-unsigned-" + i, q: Q + " " + i })).reason, "unsigned");
  assert.equal((await post(env, a, { id: "forged-unsigned-x", q: Q, t: "yes" })).reason, "unsigned");
  assert.equal(turns(env, "gh:9101"), 0);
});
test("ST-03 a ticket signed with the wrong key, or edited after signing, earns nothing", async () => {
  const { env, a } = await setup();
  const wrong = await signTicket("some-other-key-0123456789abcdef0123456789", Q);
  assert.equal((await post(env, a, { q: Q, t: wrong })).reason, "bad_ticket");
  const good = await signTicket(KEY, Q);
  assert.equal((await post(env, a, { q: Q, t: { ...good, k: "teach" } })).reason, "bad_ticket");
  assert.equal((await post(env, a, { q: Q, t: { ...good, ts: good.ts + 1 } })).reason, "bad_ticket");
  assert.equal((await post(env, a, { q: Q, t: { ...good, id: "0".repeat(32) } })).reason, "bad_ticket");
  assert.equal(turns(env, "gh:9101"), 0);
});
test("ST-04 a ticket for one question cannot pay for different text", async () => {
  const { env, a } = await setup();
  assert.equal((await post(env, a, { q: Q2, t: await signTicket(KEY, Q) })).reason, "ticket_mismatch");
  assert.equal(turns(env, "gh:9101"), 0);
});
test("ST-05 stale (older than 5 minutes) and future-dated tickets earn nothing", async () => {
  const { env, a } = await setup();
  assert.equal((await post(env, a, { q: Q, t: await signTicket(KEY, Q, Date.now() - 6 * 60e3) })).reason, "stale_ticket");
  assert.equal((await post(env, a, { q: Q, t: await signTicket(KEY, Q, Date.now() + 5 * 60e3) })).reason, "stale_ticket");
  assert.equal(turns(env, "gh:9101"), 0);
});
test("ST-06 single use: the same ticket cannot be redeemed twice, not even by another Member", async () => {
  const { env, a, b } = await setup();
  const t = await signTicket(KEY, Q);
  assert.equal((await post(env, a, { q: Q, t })).awarded, true);
  assert.equal((await post(env, a, { q: Q, t })).awarded, false);
  assert.equal((await post(env, b, { q: Q, t })).reason, "duplicate");
  assert.equal(turns(env, "gh:9102"), 0);
});
test("ST-07 Sage decides teach-back: a teach ticket earns 2, a client 'teach' on an ask ticket stays 1", async () => {
  const { env, a } = await setup();
  const T = "Let me teach you something about sourdough: the starter needs flour and water every day, kept warm, and it rises because wild yeast eats the sugars.";
  const r = await post(env, a, { kind: "ask", q: T, t: await signTicket(KEY, T) });
  assert.equal(r.awarded, true); assert.equal(r.kind, "teach"); assert.equal(r.centi, 200);
});
test("ST-08 fail closed: no ESSENCE_TICKET_KEY on the worker or no ticket table means nothing is credited", async () => {
  const s1 = await setup({ ESSENCE_TICKET_KEY: undefined });
  assert.equal((await post(s1.env, s1.a, { q: Q, t: await signTicket(KEY, Q) })).reason, "unsigned");
  const s2 = await setup(); s2.env.DB.ticketsMode = "no_table";
  assert.equal((await post(s2.env, s2.a, { q: Q, t: await signTicket(KEY, Q) })).awarded, false);
  assert.equal(turns(s2.env, "gh:9101"), 0);
});
test("ST-09 exploring an area needs no Sage ticket (once per area, ever)", async () => {
  const { env, a } = await setup();
  assert.equal((await post(env, a, { id: "explore-0001-ab", kind: "explore", area: "research" })).awarded, true);
  assert.equal((await post(env, a, { id: "explore-0002-ab", kind: "explore", area: "research" })).awarded, false);
});
test("ST-10 ticket text survives the page/Sage cleaning differences (case, spacing, punctuation, control chars)", async () => {
  assert.equal(ticketText("  How DOES\u0007 the  table work?? "), ticketText("how does the table work"));
  const t = await signTicket(KEY, "How does the table decide, exactly?");
  assert.equal((await verifyTicket(KEY, t, "how does the table decide exactly")).ok, true);
  assert.equal(t.sig.length, 64); assert.equal(t.id.length, 32);
});
test("ST-11 the ticket module is byte-identical to the copy ck-sage-live signs with (when the GCKI checkout is present)", async () => {
  const fs = await import("node:fs");
  const here = new URL("../essence-ticket.js", import.meta.url);
  const there = "/workspace/webverse-golive-2026-12-12/GCKI/workers/ck-sage-live/essence-ticket.js";
  if (!fs.existsSync(there)) return;
  assert.equal(fs.readFileSync(here, "utf8"), fs.readFileSync(there, "utf8"));
});
