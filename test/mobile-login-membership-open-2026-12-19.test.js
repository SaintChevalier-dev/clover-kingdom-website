"use strict";
/* Mobile login fix (2026-12-19). On phones the open Become a member screen (#membership-required, fixed inset 0, z 40)
   covers the Log in button in the top bar (z 30). On screens 700px and wider the screen is capped at 640px and centered
   by base.css, so Log in stays clear. The fix lifts the top bar and the login choices box to z 61 while the screen is open. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("the membership screen is a full-viewport overlay above the top bar", () => {
  const base = read("base/base.css");
  assert.match(base, /\.membership-required \{[^}]*position: fixed; inset: 0; z-index: 40/);
  assert.match(base, /\.ck-topbar \{[^}]*z-index: 30/);
  assert.match(base, /\.base > :not\(\.login\):not\(\.base-foot\) \{[^}]*max-width: 640px/);
});

test("while the membership screen is open, the top bar and login choices sit above it", () => {
  const css = read("base/member-panel.css");
  assert.match(css, /body:has\(#membership-required:not\(\[hidden\]\)\) \.ck-topbar \{ z-index: 61; \}/);
  assert.match(css, /body:has\(#membership-required:not\(\[hidden\]\)\) \.base > \.login \{ z-index: 61 !important; \}/);
  const idx = read("index.html");
  assert.match(idx, /id="membership-required"[^>]*hidden/);
  assert.match(idx, /member-panel\.css\?v=5/);
});
