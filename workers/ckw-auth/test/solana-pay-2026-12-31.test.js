// 2026-12-31: Solana USDC checkout (solana-pay.js, schema update 0038). Real SQLite behind a D1-shaped adapter.
// Solana JSON-RPC is stubbed: no network, no chain, no real funds. Test addresses are random public keys made at runtime.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { base58Encode, base58Decode, verifyPayment, solanaConfig, DEVNET_USDC_MINT, MAINNET_USDC_MINT } from "../solana-pay.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const pk = () => base58Encode(crypto.getRandomValues(new Uint8Array(32)));
const sig = () => base58Encode(crypto.getRandomValues(new Uint8Array(64)));

const WALLET = pk();
const OTHER_WALLET = pk();
const FAKE_MINT = pk();
const TOKEN_ACCT = pk();
const PAYER = pk();

function d1(db) {
  const mk = (sql, binds = []) => ({
    bind(...a) { return mk(sql, a.map((v) => (v === undefined ? null : v))); },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; },
    _run() { return db.prepare(sql).run(...binds); },
  });
  return {
    prepare: (sql) => mk(sql),
    async batch(stmts) {
      db.exec("BEGIN");
      try { const out = stmts.map((s) => s._run()); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}
function makeEnv(extra = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0018_kingdom_penalties.sql"]) db.exec(mig(f));
  db.exec(mig("0038_solana_usdc_checkouts.sql"));
  db.exec(mig("0038_solana_usdc_checkouts.sql")); // re-runnable
  return { db, env: { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "on",
    AUTH_LIMITER: { async limit() { return { success: true }; } },
    KINGDOM_WALLET_ADDRESS: WALLET, SOLANA_CLUSTER: "devnet", SOLANA_RPC_URL: "https://rpc.test.invalid", USDC_MINT: DEVNET_USDC_MINT, MEMBER_PRICE_USDC: "33", ...extra } };
}
async function addLogin(db, id, { paid = false } = {}) {
  const t = new Date().toISOString();
  db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, "Login " + id, t, t, t);
  if (paid) db.prepare("INSERT INTO member_billing (member_key, status, created_at, updated_at) VALUES (?, 'active', ?, ?)").run(id, t, t);
  const tok = "tok_" + id;
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), id, t, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = (env, method, path, { tok, body, origin = SITE } = {}) => {
  const headers = { Origin: origin, "CF-Connecting-IP": "203.0.113.9" };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};

// Stubbed RPC. chain: { sigs: [{signature, err, confirmationStatus}], txs: {signature: tx|null}, fail: bool }
let chain;
const realFetch = globalThis.fetch;
test.before(() => {
  globalThis.fetch = async (url, init) => {
    if (String(url) !== "https://rpc.test.invalid") throw new Error("unexpected network call: " + url);
    if (chain.fail) return new Response("nope", { status: 503 });
    const req = JSON.parse(init.body);
    chain.calls.push(req.method);
    let result;
    if (req.method === "getSignaturesForAddress") result = chain.sigs;
    else if (req.method === "getTransaction") result = chain.txs[req.params[0]] ?? null;
    else throw new Error("unexpected rpc " + req.method);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
});
test.after(() => { globalThis.fetch = realFetch; });
function resetChain() { chain = { sigs: [], txs: {}, fail: false, calls: [] }; }

function makeTx(reference, { mint = DEVNET_USDC_MINT, owner = WALLET, pre = "0", post = "33000000", err = null, includeRef = true, recipientPre = true } = {}) {
  const keys = [PAYER, TOKEN_ACCT, owner].concat(includeRef ? [reference] : []);
  return {
    slot: 1,
    meta: {
      err,
      preTokenBalances: recipientPre ? [{ accountIndex: 1, mint, owner, uiTokenAmount: { amount: pre, decimals: 6 } }] : [],
      postTokenBalances: [{ accountIndex: 1, mint, owner, uiTokenAmount: { amount: post, decimals: 6 } }],
    },
    transaction: { signatures: [], message: { accountKeys: keys.map((k) => ({ pubkey: k, signer: false, writable: true })) } },
  };
}
function putPayment(reference, opts = {}) {
  const s = sig();
  chain.sigs = [{ signature: s, err: null, confirmationStatus: "finalized" }];
  chain.txs[s] = makeTx(reference, opts);
  return s;
}
async function start(env, tok) {
  const r = await call(env, "POST", "/api/pay/solana/start", { tok, body: {} });
  return { status: r.status, data: await r.json() };
}
async function confirm(env, tok, reference) {
  const r = await call(env, "POST", "/api/pay/solana/confirm", { tok, body: { reference } });
  return { status: r.status, data: await r.json() };
}
const billing = (db, id) => db.prepare("SELECT status, price_id FROM member_billing WHERE member_key = ?").get(id) || null;
const sales = (db) => db.prepare("SELECT sold_at, amount_usdc, member_id FROM solana_sales_log ORDER BY id").all();

test("base58 round trip and config checks", () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  assert.deepEqual([...base58Decode(base58Encode(b))], [...b]);
  assert.equal(solanaConfig({ KINGDOM_WALLET_ADDRESS: "PLACEHOLDER_SET_KINGDOM_WALLET_PUBLIC_ADDRESS" }).error, "wallet_not_configured");
  assert.equal(solanaConfig({}).error, "wallet_not_configured");
  const c = solanaConfig({ KINGDOM_WALLET_ADDRESS: WALLET });
  assert.equal(c.cluster, "devnet");
  assert.equal(c.mint, DEVNET_USDC_MINT);
  assert.equal(c.priceUnits, 33000000n);
  assert.equal(solanaConfig({ KINGDOM_WALLET_ADDRESS: WALLET, SOLANA_CLUSTER: "devnet", USDC_MINT: MAINNET_USDC_MINT }).error, "mint_cluster_mismatch");
});

test("start needs a signed-in session and the site origin", async () => {
  resetChain();
  const { env } = makeEnv();
  assert.equal((await start(env, null)).status, 401);
  const tok = await addLogin(env.DB ? null : null, "x").catch(() => null);
  void tok;
  const r = await call(env, "POST", "/api/pay/solana/start", { body: {}, origin: "https://evil.example" });
  assert.equal(r.status, 403);
});

test("placeholder wallet keeps the rail closed", async () => {
  resetChain();
  const { db, env } = makeEnv({ KINGDOM_WALLET_ADDRESS: "PLACEHOLDER_SET_KINGDOM_WALLET_PUBLIC_ADDRESS" });
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  assert.equal(s.status, 503);
  assert.equal(s.data.error, "wallet_not_configured");
});

test("start returns a Solana Pay URL with a fresh one-time reference", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const a = await start(env, tok);
  const b = await start(env, tok);
  assert.equal(a.status, 200);
  assert.notEqual(a.data.reference, b.data.reference);
  const u = new URL(a.data.url.replace(/^solana:/, "https://x/"));
  assert.ok(a.data.url.startsWith("solana:" + WALLET + "?"));
  assert.equal(u.searchParams.get("amount"), "33");
  assert.equal(u.searchParams.get("spl-token"), DEVNET_USDC_MINT);
  assert.equal(u.searchParams.get("reference"), a.data.reference);
  assert.equal(base58Decode(a.data.reference).length, 32);
  const row = db.prepare("SELECT member_id, status FROM solana_checkouts WHERE reference = ?").get(a.data.reference);
  assert.equal(row.member_id, "m1");
  assert.equal(row.status, "pending");
});

test("already a Member: start refuses", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1", { paid: true });
  const s = await start(env, tok);
  assert.equal(s.status, 409);
  assert.equal(s.data.error, "already_active");
});

test("valid payment grants once; replay is idempotent", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  const signature = putPayment(s.data.reference);
  const c = await confirm(env, tok, s.data.reference);
  assert.equal(c.status, 200);
  assert.equal(c.data.paid, true);
  assert.equal(c.data.signature, signature);
  assert.equal(billing(db, "m1").status, "active");
  assert.equal(sales(db).length, 1);
  assert.equal(sales(db)[0].member_id, "m1");
  assert.equal(sales(db)[0].amount_usdc, "33");
  const again = await confirm(env, tok, s.data.reference);
  assert.equal(again.status, 200);
  assert.equal(again.data.paid, true);
  assert.equal(again.data.replay, true);
  assert.equal(sales(db).length, 1);
  const me = await call(env, "GET", "/api/me", { tok });
  const meData = await me.json();
  assert.equal(meData.membershipPaid, true);
});

test("payment into a newly created recipient token account grants", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  putPayment(s.data.reference, { recipientPre: false });
  assert.equal((await confirm(env, tok, s.data.reference)).data.paid, true);
});

for (const [name, opts, reason] of [
  ["wrong mint", { mint: FAKE_MINT }, "wrong_mint"],
  ["wrong recipient", { owner: OTHER_WALLET }, "wrong_recipient"],
  ["short amount", { post: "32999999" }, "short_amount"],
  ["failed transaction", { err: { InstructionError: [0, "x"] } }, "transaction_failed"],
  ["reference missing from transaction", { includeRef: false }, "reference_missing"],
]) {
  test(name + " refuses", async () => {
    resetChain();
    const { db, env } = makeEnv();
    const tok = await addLogin(db, "m1");
    const s = await start(env, tok);
    putPayment(s.data.reference, opts);
    const c = await confirm(env, tok, s.data.reference);
    assert.equal(c.data.paid, false);
    assert.equal(c.data.error, reason);
    assert.equal(billing(db, "m1"), null);
    assert.equal(sales(db).length, 0);
  });
}

test("unfinalized transaction refuses", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  const sg = putPayment(s.data.reference);
  chain.txs[sg] = null; // getTransaction at finalized commitment returns null until finalized
  const c = await confirm(env, tok, s.data.reference);
  assert.equal(c.data.paid, false);
  assert.equal(c.data.error, "not_finalized");
  assert.equal(billing(db, "m1"), null);
});

test("no payment yet stays pending", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  const c = await confirm(env, tok, s.data.reference);
  assert.equal(c.status, 202);
  assert.equal(c.data.paid, false);
  assert.equal(billing(db, "m1"), null);
});

test("expired checkout refuses even with a valid payment", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  db.prepare("UPDATE solana_checkouts SET expires_at = ? WHERE reference = ?").run(new Date(Date.now() - 1000).toISOString(), s.data.reference);
  putPayment(s.data.reference);
  const c = await confirm(env, tok, s.data.reference);
  assert.equal(c.status, 410);
  assert.equal(c.data.error, "checkout_expired");
  assert.equal(billing(db, "m1"), null);
});

test("reused signature refuses", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const a = await start(env, tok);
  const sg = putPayment(a.data.reference);
  assert.equal((await confirm(env, tok, a.data.reference)).data.paid, true);
  const tok2 = await addLogin(db, "m2");
  const b = await start(env, tok2);
  // Same paying transaction now shows up for m2's reference (e.g. both references attached).
  chain.sigs = [{ signature: sg, err: null, confirmationStatus: "finalized" }];
  chain.txs[sg] = makeTx(b.data.reference);
  const c = await confirm(env, tok2, b.data.reference);
  assert.equal(c.status, 409);
  assert.equal(c.data.error, "signature_already_used");
  assert.equal(billing(db, "m2"), null);
  assert.equal(sales(db).length, 1);
});

test("another member's reference refuses", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  putPayment(s.data.reference);
  const tok2 = await addLogin(db, "m2");
  const c = await confirm(env, tok2, s.data.reference);
  assert.equal(c.status, 404);
  assert.equal(billing(db, "m1"), null);
  assert.equal(billing(db, "m2"), null);
});

test("RPC failure fails closed", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  putPayment(s.data.reference);
  chain.fail = true;
  const c = await confirm(env, tok, s.data.reference);
  assert.equal(c.status, 503);
  assert.equal(c.data.error, "rpc_unavailable");
  assert.equal(billing(db, "m1"), null);
});

test("confirm requires a signed-in session", async () => {
  resetChain();
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "m1");
  const s = await start(env, tok);
  putPayment(s.data.reference);
  assert.equal((await confirm(env, null, s.data.reference)).status, 401);
  assert.equal(billing(db, "m1"), null);
});

test("verifyPayment counts only the recipient's USDC token account", () => {
  const ref = pk();
  const tx = makeTx(ref, { pre: "5000000", post: "38000000" });
  assert.equal(verifyPayment(tx, { reference: ref, mint: DEVNET_USDC_MINT, recipient: WALLET, priceUnits: 33000000n }).ok, true);
});
