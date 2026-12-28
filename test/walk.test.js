"use strict";
/* Static wiring checks for walking (base/walk.js). The behaviour check is .github/scripts/walk-smoke.js (headless Chrome). */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const root = join(__dirname, "..");
const front = readFileSync(join(root, "index.html"), "utf8");
const walk = readFileSync(join(root, "base", "walk.js"), "utf8");
const sage3d = readFileSync(join(root, "base", "sage-3d.js"), "utf8");
const css = readFileSync(join(root, "base", "walk.css"), "utf8");

test("front door loads walk.js and walk.css, and not the retired local-move.js", () => {
  assert.match(front, /<script type="module" src="\/base\/walk\.js\?v=\d+"><\/script>/);
  assert.match(front, /<link rel="stylesheet" href="\/base\/walk\.css\?v=\d+">/);
  assert.doesNotMatch(front, /<script[^>]*local-move\.js/);
});

test("the page keeps Log in and Essence Tracks; the Last edited line is gone (Saint Chevalier 2026-12-12)", () => {
  assert.match(front, /id="login-btn"/);
  assert.match(front, /id="essence-tracks-btn"/);
  assert.doesNotMatch(front, /Last edited/);
});

test("sage-3d exposes the walk hook and draws through it once per frame", () => {
  assert.match(sage3d, /walkHook: \(fn\)/);
  assert.match(sage3d, /if \(WALK_PRE\) \{ try \{ WALK_PRE\(camera, dt \|\| 0\)/);
  assert.match(sage3d, /window\.CKW_WALK_LOOK/);
});

test("walk.js is CSP-safe: same-origin module, no inline script, no eval, no network", () => {
  assert.match(walk, /^\/\* Walking in the Webverse/);
  assert.doesNotMatch(walk, /\beval\(|new Function|fetch\(|XMLHttpRequest|innerHTML/);
  assert.match(walk, /import \* as THREE from "\.\/vendor\/three\.module\.min\.js"/);
});

test("walk.js keeps a gentle pace and stays inside the hall", () => {
  const speed = Number((walk.match(/const SPEED = ([\d.]+)/) || [])[1]);
  assert.ok(speed > 0 && speed <= 2, "speed is a stroll (<= 2 m/s)");
  assert.match(walk, /const WALL_R = 5\.6/);
});

test("walk.css respects reduced motion and never blocks the page", () => {
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(css, /ckw-walk-hint/); /* movement hint removed 2026-12-11 */
  assert.match(css, /\.ckw-walk-ring[^}]*pointer-events: none/);
});
