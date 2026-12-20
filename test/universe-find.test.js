import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("universe finder (2026-12-13): base.js hands find.query to universe-find.js only on a real, untabled turn", () => {
  const base = rd("base/base.js");
  assert.match(base, /if \(!locked && realTurn && data_last && data_last\.find && typeof data_last\.find\.query === "string" && window\.ckwUniverseFind\)/);
  assert.match(base, /if \(!\(data_last && data_last\.find\) && !locked && !CRISIS_RE\.test\(q\) && !who && !refused\) showNextSteps\(/, "no offers step chip beside a find");
  const html = rd("index.html");
  assert.match(html, /base\/universe-find\.js\?v=2/); assert.match(html, /base\.js\?v=(69|7[0-9])/); assert.match(html, /sage-book\.css\?v=(22|23|24|25)/);
});
test("universe finder: real links only, seller's own link, Kingdom never the merchant, Guests keep nothing", () => {
  const f = rd("base/universe-find.js");
  assert.match(f, /Delivery, shipping and returns are between you and the seller's site; the Kingdom isn't part of that order\./);
  assert.match(f, /"Buy direct at " \+ link\.domain/);
  assert.match(f, /rel = "noopener noreferrer nofollow ugc"/);
  assert.match(f, /Add to the Kingdom catalogue/); assert.match(f, /I own this/); assert.match(f, /Write XP intel/);
  assert.match(f, /mods check it before anyone else sees it/);
  assert.match(f, /cloverkingdom\\\.net\|stripe\\\.com/, "community links can never be a Kingdom checkout");
  assert.doesNotMatch(f, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  assert.doesNotMatch(f, /innerHTML/);
  assert.doesNotMatch(f, /\bPublic\b/);
  assert.doesNotMatch(f, /\b(always|never|guaranteed?)\b.*\b(cheapest|best price)\b/i);
});
test("universe finder: helpers", async () => {
  globalThis.window = {}; globalThis.document = {};
  const m = await import("../base/universe-find.js");
  assert.equal(m.countLine(1), "1 person has owned or used this"); assert.equal(m.countLine(3), "3 people have owned or used this");
  assert.equal(m.safeLink("https://www.bowflex.com/x").domain, "bowflex.com");
  for (const bad of ["http://x.com/a", "javascript:alert(1)", "https://buy.stripe.com/a", "https://cloverkingdom.net/a", "https://u:p@x.com/"]) assert.equal(m.safeLink(bad), null, bad);
});
