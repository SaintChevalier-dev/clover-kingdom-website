// 2026-12-22 draft: "Your Essence" block in the Essence Tracks member menu (build order 2026-12-19 step 5, member panel part).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const rd = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("member menu has the hidden Your Essence block with separate held ESS and seat Essence", () => {
  const idx = rd("index.html");
  assert.match(idx, /<div class="ck-seatkey ck-myess" id="my-essence"[^>]* hidden>/);
  assert.match(idx, /id="my-essence-held"/); assert.match(idx, /id="my-essence-seat"/); assert.match(idx, /id="my-essence-tier"/);
  assert.ok(idx.indexOf('id="my-essence"') > idx.indexOf('id="seat-key-panel"'));
});

test("member panel reads only GET /api/ess/me, for signed-in Members, text only, and hides on any non-200", () => {
  const js = rd("base/member-panel.js");
  assert.match(js, /fetch\(AUTH \+ "\/api\/ess\/me", \{ credentials: "include", cache: "no-store" \}\)/);
  assert.match(js, /renderMyEssence\(signed && paid\(me\)\)/);
  assert.match(js, /if \(r\.status !== 200\) throw new Error/);
  assert.doesNotMatch(js, /my-essence[\s\S]{0,400}innerHTML/);
  assert.doesNotMatch(js, /method:\s*"POST"[^}]*ess/);
});

test("the top-bar Essence Tracks count is not touched by the Your Essence block", () => {
  const js = rd("base/member-panel.js");
  const block = js.slice(js.indexOf("Your Essence (2026-12-22 draft"), js.indexOf("/* Owner-only door") > 0 ? undefined : undefined);
  assert.doesNotMatch(block.split("function wire()")[0], /essence-count/);
});
