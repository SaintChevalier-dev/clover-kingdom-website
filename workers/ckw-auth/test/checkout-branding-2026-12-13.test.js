// Checkout says "Clover Kingdom" (2026-12-13): the Membership Checkout Session sends branding_settings.display_name; price and
// everything else unchanged; if Stripe refuses the branding parameter the session still opens without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../billing.js", import.meta.url), "utf8");
test("the Membership session carries branding_settings.display_name = Clover Kingdom, and no promotion codes", () => {
  assert.match(src, /export const CHECKOUT_DISPLAY_NAME = "Clover Kingdom";/);
  assert.match(src, /branding_settings: \{ display_name: CHECKOUT_DISPLAY_NAME \},/);
  assert.doesNotMatch(src, /allow_promotion_codes:\s*true/);
});
test("a Stripe refusal that names branding retries once without it; any other error is returned as before", () => {
  assert.match(src, /if \(se && \/branding\/i\.test\(String\(se\.param \|\| ""\) \+ " " \+ String\(se\.message \|\| ""\)\)\) \{\s*delete params\.branding_settings;\s*got = await request\(env, "POST", "\/v1\/checkout\/sessions", params\);/);
});
