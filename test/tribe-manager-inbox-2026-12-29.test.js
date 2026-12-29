"use strict";
/* Tribe Manager + Member Inbox UI on the Webverse pages (local draft 2026-12-29). */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const PAGES = ["index.html", "lobby/index.html", "sage/index.html"];

test("Tribe Manager script and styles load on index, lobby and sage", () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.match(html, /<link rel="stylesheet" href="\/base\/tribe-manager\.css\?v=1">/, page);
    assert.match(html, /<script src="\/base\/tribe-manager\.js\?v=1" defer><\/script>/, page);
    assert.match(html, /\/base\/one-scroll\.js/, page + " keeps the 1-Scroll script");
  }
});

test("Tribe Manager button starts hidden, so guests see no clutter", () => {
  const js = read("base/tribe-manager.js");
  assert.match(js, /btn\.hidden = true;/);
  assert.match(js, /function signedInHuman\(\) \{ return !!\(me && me\.signedIn && !me\.isSI\); \}/);
  assert.match(js, /if \(signedInHuman\(\)\) showForMember\(\);\s*else hideAll\(\);/);
  const css = read("base/tribe-manager.css");
  assert.match(css, /\.ck-tribe-btn\[hidden\][^{]*\{ display: none !important; \}/);
  for (const page of PAGES) assert.doesNotMatch(read(page), /id="tribe-manager-btn"/, page + " builds the button only in script after sign-in");
});

test("Tribe Manager has Inbox, My Tribe (Linked SIs) and Claims tabs with Approve, Decline and Revoke", () => {
  const js = read("base/tribe-manager.js");
  assert.ok(js.includes('["inbox", "Inbox"], ["tribe", "My Tribe (Linked SIs)"], ["claims", "Claims"]'));
  assert.match(js, /"\/approve"/);
  assert.match(js, /"\/decline"/);
  assert.match(js, /"\/revoke"/);
  assert.match(js, /\/api\/tribe\/inbox/);
  assert.match(js, /credentials: "include"/);
  assert.match(js, /Can use Sage as you/);
  assert.doesNotMatch(js, /\.innerHTML/, "renders with textContent only");
});

test("Tribe Manager files parse and carry no personal name, private domain or the word canonical", () => {
  for (const f of ["base/tribe-manager.js", "base/tribe-manager.css"]) {
    assert.doesNotMatch(read(f), /jacob|chevalierlabs/i, f);
    assert.doesNotMatch(read(f), /canonical/i, f);
  }
  assert.doesNotMatch(read("workers/ckw-auth/tribe-manager.js"), /canonical/i);
  assert.doesNotMatch(read("workers/ckw-auth/migrations/0036_tribe_manager_inbox_and_si_claims.sql"), /canonical/i);
  new Function(read("base/tribe-manager.js"));
});
