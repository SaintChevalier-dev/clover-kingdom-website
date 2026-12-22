"use strict";
/* Front-door loading screen (2026-12-22): reuse the settled crimson five-heart-leaf seal, spin it
   inside a red energy aura, show Loading dots, freeze motion when requested, and hide when ready. */
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("loading veil reuses the settled crimson seal and keeps the hide hooks", () => {
  const idx = read("index.html");
  assert.equal(existsSync(join(root, "images/logo-crimson-seal.svg")), true);
  assert.equal(existsSync(join(root, "images/logo-crimson-seal.png")), true);
  assert.match(read("images/logo-crimson-seal.svg"), /aria-label="Clover Kingdom"/);
  assert.match(idx, /id="ckw-yard-label"/);
  assert.match(idx, /id="ckw-load-fill"/);
  assert.match(idx, /class="ckw-yard-label ckw-loading"/);
  assert.match(idx, /id="ckw-yard"[\s\S]*?<\/div>\s*<div class="ckw-yard-label ckw-loading" id="ckw-yard-label"/);
  assert.match(idx, /<img src="\/images\/logo-crimson-seal\.svg" alt="" width="208" height="208">/);
  assert.doesNotMatch(idx, /ckw-load-crest[\s\S]*crest\.svg/);
  assert.match(idx, /Loading<span class="ckw-load-dots"/);
  assert.match(idx, /id="ckw-load-skip"/);
  assert.doesNotMatch(idx, /Sage is coming to the round table/);
  assert.doesNotMatch(idx, /ckw-load-bar/);
  assert.doesNotMatch(idx, /<style[\s>]/);
  assert.match(idx, /style-src 'self'/);
  assert.match(idx, /script-src 'self'/);
  assert.match(idx, /img-src 'self'/);
  assert.doesNotMatch(idx, /unsafe-inline|unsafe-eval/);
  assert.match(idx, /\/base\/base\.css\?v=41/);
  assert.match(idx, /\/base\/ckw-load\.js\?v=1/);
  assert.match(idx, /\/base\/sage-3d\.js\?v=122/);
});

test("loading CSS spins the seal, pulses a red aura, cycles Loading dots, and freezes under reduced motion", () => {
  const css = read("base/base.css");
  assert.match(css, /\.ckw-load-crest img \{[^}]*animation: ckwCloverSpin 2\.8s linear infinite/);
  assert.match(css, /@keyframes ckwCloverSpin \{ to \{ transform: rotate\(360deg\); \} \}/);
  assert.match(css, /@keyframes ckwAuraPulse/);
  assert.match(css, /\.ckw-load-crest::before \{[^}]*animation: ckwAuraPulse 2\.2s ease-in-out infinite/);
  assert.match(css, /@keyframes ckwLoadDots/);
  assert.match(css, /\.ckw-load-dots::after \{ content: "\.\.\.";/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.ckw-yard-label\.ckw-loading \{ animation: none; \}\s*\.ckw-load-crest img \{ animation: none; \}\s*\.ckw-load-crest::before, \.ckw-load-crest::after \{ animation: none; opacity: \.88; transform: none; \}\s*\.ckw-load-dots::after \{ animation: none; content: "\.\.\."; \}/);
  assert.doesNotMatch(css, /ckwLoadSweep/);
  assert.doesNotMatch(css, /#fff6dc 0%, #f0d48a 36%/);
});

test("veil still hides as soon as Sage is ready, on fallback, skip, and the 25s safety timeout", () => {
  const s3d = read("base/sage-3d.js");
  const skip = read("base/ckw-load.js");
  assert.match(s3d, /const label = document\.getElementById\("ckw-yard-label"\);/);
  assert.match(s3d, /if \(label\) \{ label\.hidden = true; label\.setAttribute\("aria-busy", "false"\); \}/);
  assert.match(s3d, /setTimeout\(\(\) => \{ if \(label && !label\.hidden\) \{ label\.hidden = true;/);
  assert.match(s3d, /25000/);
  assert.doesNotMatch(s3d, /setTimeout\([^)]*label\.hidden[^)]*,\s*[1-9]\d{0,3}\)/);
  assert.match(skip, /getElementById\("ckw-load-skip"\)/);
  assert.match(skip, /label\.hidden = true/);
  assert.match(skip, /25000/);
  assert.doesNotMatch(skip, /eval\(|innerHTML|fetch\(/);
});
