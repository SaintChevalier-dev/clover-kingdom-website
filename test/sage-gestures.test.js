"use strict";
/* Essence gestures (2026-12-13): Universe screen gesture + gold trail, shelf reach in time with the book, Teach Sage records in her book. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const s3 = readFileSync(join(root, "base", "sage-3d.js"), "utf8"), base = readFileSync(join(root, "base", "base.js"), "utf8"), idx = readFileSync(join(root, "index.html"), "utf8");

test("universe: a new search (pulse) or a portal opening starts the gesture; she turns to the screen and raises an open hand", () => {
  assert.match(s3, /window\.addEventListener\("ckw:universe-search", \(ev\) => \{ const d = ev && ev\.detail; if \(d && d\.search && d\.pulse\) universeGesture\("search"\); \}\);/);
  assert.match(s3, /if \(st && st !== "idle" && portalWas === "idle"\) universeGesture\("portal"\);/);
  assert.match(s3, /turnTo\(Math\.atan2\(tgt\.x - sage\.position\.x, tgt\.z - sage\.position\.z\), dt, 2\.2\)/);
  assert.match(s3, /universe gesture: the right arm comes up and forward/);
});

test("universe: a gold additive essence trail flows from her right hand to the screen and fades", () => {
  assert.match(s3, /ESS\.line = new THREE\.Line\(geo, new THREE\.LineBasicMaterial\(\{ color: 0xffd27a/);
  assert.match(s3, /const hand = RH\.getWorldPosition\(_ev\[1\]\);/);
  assert.match(s3, /if \(t >= UNI_T\.end\) \{ UNI\.t = -1; UNI\.w = 0; essenceHide\(\); \}/);
});

test("shelf: a deliberate reach toward the case, weighted by the phase that slides the book out and glows it", () => {
  assert.match(s3, /else if \(J\.ph === "pull" \|\| J\.ph === "bring" \|\| J\.ph === "hold"\) rr = 1;/);
  assert.match(s3, /shelf consult: a deliberate reach toward the case/);
  assert.match(s3, /REACH\.w \+= \(rr - REACH\.w\) \* Math\.min\(1, dt \* 4\);/);
});

test("Teach Sage: a teaching message fires ckw:sage-taught and she records it in her book (note + quill)", () => {
  assert.match(base, /dispatchEvent\(new CustomEvent\("ckw:sage-taught"/);
  assert.match(s3, /window\.addEventListener\("ckw:sage-taught"/);
  assert.match(s3, /D\.noteUntil = Math\.max\(D\.noteUntil \|\| 0, D\.clock \+ 7\)/);
  const re = /\bteach (you|sage|u)\b|\bi(?:'|\u2019)?d like to teach\b|\blet me teach\b|\bhere(?:'|\u2019)?s (?:something|a lesson)\b/i;
  assert.ok(re.test("I'd like to teach you something."));
  assert.ok(!re.test("What is the Clover Kingdom?"));
});

test("idle arms crossed unchanged; cache-busts moved (sage-3d v115, base.js v63)", () => {
  assert.match(s3, /foreAcross: 1\.0, foreUp: -0\.14, foreFwd: 0\.12 \};/);
  assert.match(idx, /sage-3d\.js\?v=(11[5-9]|1[2-9]\d)"/);
  assert.match(idx, /base\.js\?v=(6[3-9]|[7-9]\d)"/);
});
