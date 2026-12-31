// 2026-12-31: Solana USDC option on the Join screen and the room-agnostic helper base/solana-pay-client.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { safeSolanaPayUrl, mountSolanaPay, confirmSolanaCheckout } from "../base/solana-pay-client.js";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");

test("Join screen offers Pay with USDC (Solana) next to the card Join button", () => {
  const html = read("index.html");
  assert.match(html, /id="membership-join-btn">Join for \$33\/month/);
  assert.match(html, /id="solana-pay-join"/);
  assert.match(html, /<script type="module" src="\/base\/solana-pay-join\.js\?v=1"><\/script>/);
  assert.match(read("base/solana-pay-client.js"), /Pay with USDC \(Solana\)/);
  assert.match(read("base/solana-pay-client.js"), /I've paid/);
});

test("helper never uses innerHTML and needs only a container", () => {
  const src = read("base/solana-pay-client.js");
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.match(src, /export function mountSolanaPay\(container, options = \{\}\)/);
  assert.doesNotMatch(src, /getElementById/);
  assert.throws(() => mountSolanaPay(null), /container_required/);
});

test("only well-formed solana: links are shown", () => {
  const ok = "solana:4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?amount=33&reference=4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
  assert.equal(safeSolanaPayUrl(ok), ok);
  for (const bad of ["javascript:alert(1)", "https://example.com", "solana:abc?", "solana:4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?a= b", 42, null]) assert.equal(safeSolanaPayUrl(bad), null);
});

test("confirm refuses a malformed reference before any request", async () => {
  let called = false;
  const r = await confirmSolanaCheckout("<script>", { fetchImpl: async () => { called = true; } });
  assert.equal(r.status, 400);
  assert.equal(called, false);
});

test("site CSP is unchanged and allows no inline script", () => {
  const html = read("index.html");
  assert.match(html, /script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
  assert.doesNotMatch(read("base/solana-pay-join.js"), /innerHTML/);
});

test("public module docs name no personal names, private repos or internal paths", () => {
  const doc = read("docs/SOLANA_PAY_MODULE.md");
  assert.doesNotMatch(doc, /jacob|chevalier|gcki|\/workspace|\/home\/|[A-Z]:\\/i);
  assert.match(doc, /the Vault \(DRAGON's room\)/);
  assert.match(doc, /never holds keys, never signs, and never marks a payment paid/);
});
