"use strict";
/* Member text color codes (2026-12-22): guest default, presets, custom hex, contrast guard, Reset,
   Sage system lines stay separate, CSP stays style-src 'self' with no inline style strings. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("profile control has presets, custom hex, preview, contrast status, and Reset", () => {
  const idx = read("index.html");
  assert.match(idx, /id="member-text-color"/);
  assert.match(idx, /id="ck-mtc-presets"/);
  assert.match(idx, /id="ck-mtc-hex"/);
  assert.match(idx, /id="ck-mtc-preview"/);
  assert.match(idx, /id="ck-mtc-reset"/);
  assert.match(idx, /member-text-color\.js\?v=1/);
  assert.doesNotMatch(idx, /style="/);
  assert.match(idx, /style-src 'self'/);
  assert.match(idx, /script-src 'self'/);
});

test("guest default remains: color control starts hidden and guests never persist a color", () => {
  const idx = read("index.html");
  assert.match(idx, /id="member-text-color" hidden/);
  const panel = read("base/member-panel.js");
  assert.match(panel, /box\.hidden = !membered\(\)/);
  assert.match(panel, /function membered\(\) \{ return !!\(me && me\.signedIn && paid\(me\)\); \}/);
  const base = read("base/base.js");
  assert.match(base, /session && session\.signedIn \? C\.publicTextColor\(session\.textColor\)/);
});

test("client hex + WCAG contrast guard matches the dark message plate", async () => {
  const C = require("../base/member-text-color.js");
  assert.equal(C.MESSAGE_SURFACE, "#2b2516");
  assert.equal(C.CONTRAST_MIN, 4.5);
  assert.equal(C.normalizeHex("#ffe3a0"), "#FFE3A0");
  assert.equal(C.normalizeHex("#fff"), null);
  assert.equal(C.normalizeHex("#FFE3A0; background:url(x)"), null);
  assert.equal(C.validateColorInput("#1A1208").error, "contrast_too_low");
  for (const p of C.PRESETS) assert.equal(C.validateColorInput(p.hex).ok, true, p.id);
  const ratio = C.contrastRatio("#FFE3A0", C.MESSAGE_SURFACE);
  assert.ok(ratio >= 4.5);
});

test("Reset is wired and Sage system lines never take a member color", () => {
  const panel = read("base/member-panel.js");
  assert.match(panel, /saveTextColor\(true\)/);
  assert.match(panel, /reset: true/);
  const base = read("base/base.js");
  assert.match(base, /if \(who === "you"\)/);
  assert.match(base, /Sage system lines stay on stylesheet colors/);
  assert.doesNotMatch(base, /who === "sage"[\s\S]{0,80}CKWMemberTextColor/);
  const css = read("base/sage-book.css");
  assert.match(css, /\.msg-you\.ckw-member-text/);
  assert.doesNotMatch(css, /\.msg-sage\.ckw-member-text/);
});

test("calendar feed paints another member's saved text_color and never writes innerHTML", () => {
  const feed = read("base/sage-calendar-feed.js");
  assert.match(feed, /r\.text_color/);
  assert.match(feed, /post\.text_color/);
  assert.doesNotMatch(feed, /innerHTML/);
  const core = read("base/member-text-color.js");
  assert.match(core, /element\.style\.color/);
  assert.doesNotMatch(read("index.html"), /<script>[^<]/);
});
