"use strict";
/* Sage arms down while speaking or using an item (Saint Chevalier 2026-12-13 1:49 PM); idle floating keeps arms crossed exactly as before. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const s3 = readFileSync(join(root, "base", "sage-3d.js"), "utf8"), idx = readFileSync(join(root, "index.html"), "utf8");

test("idle float pose is unchanged: same crossed-arm tunables, hover, legs together", () => {
  assert.match(s3, /const FLOAT_POSE = \{ thighIn: 0\.16, thighBack: 0\.06, shinIn: 0\.10, shinBackL: 0\.30, shinBackR: 0\.42, upperOut: 0\.0, upperFwd: 0\.42, foreAcross: 1\.0, foreUp: -0\.14, foreFwd: 0\.12 \};/);
  assert.match(s3, /const FLOAT_LIFT = 0\.20, FLOAT_BOB = 0\.025;/);
});

test("arms lower while she answers (busy) or speaks (D.talk) or uses an item (shelve), eased both ways", () => {
  assert.match(s3, /const speaking = !!\(busy \|\| \(D\.talk && D\.clock < D\.talkUntil\)\);/);
  assert.match(s3, /const item = D\.mode === "shelve";/);
  assert.match(s3, /ARMS\.p \+= Math\.max\(-dt \* 1\.25, Math\.min\(dt \* 1\.4, want - ARMS\.p\)\);/);
  assert.match(s3, /directorBody\(dt\); floatLift\(dt\); armsDownStep\(dt\);/);
  assert.match(s3, /const aw = ARMS_DOWN_ON \? ARMS\.w : 0/);
  assert.match(s3, /const ARMS_DOWN_ON = flags\.arms !== "crossed";/);
});

test("lowered arms hang down at her sides, and speaking adds small hand gestures and head nods / tilts", () => {
  assert.match(s3, /const ARMS_DOWN = \{ upperOut: 0\.13, upperFwd: 0\.05, foreOut: 0\.05, foreFwd: 0\.24 \};/);
  assert.match(s3, /mix\(FLOAT_POSE\.foreUp \+ 0\.03 \* sway2, -1\)/, "forearm points down when lowered");
  assert.match(s3, /const g1 = sp \*/);
  assert.match(s3, /ARMS\.speak > 0\.01 && !reduce\.matches/);
});

test("cache-bust: sage-3d.js v114 or later", () => {
  assert.match(idx, /sage-3d\.js\?v=(11[4-9]|1[2-9]\d)"/);
});
