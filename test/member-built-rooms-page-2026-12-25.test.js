"use strict";
// 2026-12-25: /member-rooms/ page. Guest lock sends non-Members back to /, the page sends member_required back to /,
// and the rules doc covers the Owner's December 23 asks.
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const html = readFileSync(join(root, "member-rooms", "index.html"), "utf8");
const js = readFileSync(join(root, "member-rooms", "member-rooms.js"), "utf8");
const doc = readFileSync(join(root, "docs", "member-built-rooms-rules.md"), "utf8");

test("member rooms page loads the Guest first-room lock before anything else", () => {
  assert.match(html, /<script src="\/base\/guest-stay\.js\?v=1"><\/script>/);
  assert.ok(html.indexOf("guest-stay.js") < html.indexOf("member-rooms.js"));
  assert.match(html, /noindex/);
});

test("member rooms page sends a member_required answer back to the first room", () => {
  assert.match(js, /member_required/);
  assert.match(js, /location\.replace\("\/"\)/);
  assert.match(js, /\/api\/member-rooms/);
});

test("member rooms page makes no outside paid call and has no bypass control", () => {
  const urls = js.match(/https?:\/\/[^"'\s]+/g) || [];
  for (const u of urls) assert.ok(u.startsWith("https://auth.cloverkingdom.net"), u);
  assert.doesNotMatch(html + js, /bypass|override|unlimited/i);
});

test("rules doc covers do's and don'ts, caps, saving, invites, and the audit standard", () => {
  for (const re of [/will build/i, /will not build/i, /per Member/i, /month/i, /storage/i, /pre-funded/i, /member_rooms\b/, /private/, /invite/, /Member-visitable|members/, /Room 1/, /loophole for the top/]) assert.match(doc, re);
});

test("privacy seal: no personal name, private lab domain, dead domain or secret in the new files", () => {
  const files = ["member-rooms/index.html", "member-rooms/member-rooms.js", "member-rooms/member-rooms.css", "docs/member-built-rooms-rules.md", "workers/ckw-auth/member-rooms.js", "workers/ckw-auth/migrations/0030_member_built_rooms.sql"];
  for (const f of files) {
    assert.ok(existsSync(join(root, f)), f);
    const src = readFileSync(join(root, f), "utf8");
    assert.doesNotMatch(src, /jacob|chevalierlabs|scrollasi|sk_live|sk_test|whsec_/i, f);
  }
});
