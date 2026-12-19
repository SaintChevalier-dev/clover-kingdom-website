import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("owner catalogue review (2026-12-13): owner-only, one-click approve/reject, quiet pending badge, no markup, no Discord", () => {
  const html = rd("owner/catalogue/index.html"), js = rd("owner/catalogue/catalogue.js");
  assert.match(html, /noindex, nofollow/); assert.match(html, /connect-src (?:https:\/\/cloudflareinsights\.com )?https:\/\/auth\.cloverkingdom\.net/); assert.match(html, /catalogue\.js\?v=2/);
  assert.match(js, /me\.isOwner === true\) build\(\); else neutral/); assert.match(js, /Nothing to see here\./);
  assert.match(js, /\/api\/catalog\/queue\?status=/); assert.match(js, /"\/api\/catalog\/review", \{ kind: kind, id: id, action: action/);
  assert.match(js, /id: "pending-badge"/);
  assert.match(js, /\/api\/catalog\/kits\/queue/); assert.match(js, /"\/api\/catalog\/kit"/); assert.match(js, /"\/api\/catalog\/kit\/item"/); assert.match(js, /"\/api\/catalog\/kit\/delete"/);
  assert.match(js, /Kits and room-conversion packs/); assert.match(js, /Create kit/); assert.match(js, /Attach/);
  assert.doesNotMatch(js, /innerHTML|discord\.com\/api|webhook/i);
  assert.ok(!fs.readFileSync(new URL("../owner/penalties/penalties.js", import.meta.url), "utf8").includes("catalog"), "penalty panel untouched");
});
test("buy-for-you UI: hidden unless the auth Worker says live; guided checkout on the seller's site; fee stub; disclaimer", () => {
  const f = rd("base/universe-find.js");
  assert.match(f, /if \(!st \|\| st\.live !== true\) return; \/\* switched off: no button at all \*\//);
  assert.match(f, /Fee checkout isn't live yet, so nothing is charged\./);
  assert.match(f, /the Kingdom never sees them/);
  assert.match(f, /Guests can use this for items up to \$500/);
  assert.doesNotMatch(f, /address|zip code|card number/i.source ? /name = "(address|card|zip)"/ : /x/);
  assert.match(rd("index.html"), /universe-find\.js\?v=2/);
});
