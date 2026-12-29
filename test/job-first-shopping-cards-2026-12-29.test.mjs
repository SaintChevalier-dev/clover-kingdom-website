import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("safety badge: ✓ passed, ○ unverified/caution/unavailable, ✕ warning/blocked", async () => {
  globalThis.window = {};
  const m = await import("../base/www-shopping.js?jobfirst=1");
  assert.equal(m.safetyClass({ ok: true, verdict: "passed" }), "ok");
  assert.equal(m.safetyClass({ ok: true, verdict: "caution" }), "unknown");
  assert.equal(m.safetyClass({ ok: true, verdict: "unverified" }), "unknown");
  assert.equal(m.safetyClass({ ok: false, error: "unavailable" }), "unknown");
  assert.equal(m.safetyClass(null), "unknown");
  assert.equal(m.safetyClass({ ok: true, verdict: "warning" }), "unsafe");
  assert.equal(m.safetyClass({ ok: true, verdict: "blocked" }), "unsafe");
  assert.equal(m.safetyBadge({ ok: true, verdict: "passed" }).mark, "\u2713");
  assert.equal(m.safetyBadge({ ok: false }).mark, "\u25cb");
  assert.equal(m.safetyBadge({ ok: true, verdict: "blocked" }).mark, "\u2715");
});

test("verbose safety paragraph is replaced by the badge with details tucked away", () => {
  const s = rd("base/www-shopping.js");
  assert.match(s, /www-safety-badge/);
  assert.match(s, /details", "www-safety-details"/);
  assert.doesNotMatch(s, /verdictLines\(v\)\.forEach\(\(l\) => panel\.appendChild/);
  assert.doesNotMatch(s, /innerHTML/);
});

test("streamlined actions: guest open seller; member Buy with Sage + Open seller + More menu", () => {
  const s = rd("base/www-shopping.js");
  assert.match(s, /export async function streamlineCard/);
  assert.match(s, /"Open seller"/);
  assert.match(s, /"www-more"/);
  assert.match(s, /data-viewer/);
  assert.match(s, /find-kingdom-track/);
  assert.match(rd("base/sage-book.css"), /\.www-safety-badge\[data-safety="unsafe"\]/);
});

test("Job-First brief renders from jobFirst with DOM builders only", () => {
  const f = rd("base/www-find.js");
  assert.match(f, /export function jobFirstBriefEl/);
  assert.match(f, /opts && opts\.jobFirst/);
  assert.doesNotMatch(f, /innerHTML/);
  const b = rd("base/base.js");
  assert.match(b, /data_last\.jobFirst/);
  assert.match(b, /jobFirst \}/);
});

test("scroll stash saves structured WWW cards and Job-First briefs, restore redraws them", () => {
  const o = rd("base/one-scroll.js");
  assert.match(o, /structureOf\(n\)/);
  assert.match(o, /STRUCT_MARK/);
  assert.match(o, /drawStruct\(parsed/);
  assert.match(o, /legacyUnmash/);
  const draw = o.slice(o.indexOf("function drawBrief"), o.indexOf("function legacyUnmash"));
  assert.ok(draw.length > 100);
  assert.doesNotMatch(draw, /innerHTML|insertAdjacentHTML/);
  assert.match(o, /httpsOnly/);
});

test("cache-busting versions bumped for modified files", () => {
  const idx = rd("index.html");
  assert.match(idx, /sage-book\.css\?v=28/);
  assert.match(idx, /one-scroll\.js\?v=2/);
  assert.match(idx, /www-find\.js\?v=7/);
  assert.match(idx, /base\.js\?v=87/);
});

