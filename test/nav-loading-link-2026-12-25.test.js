"use strict";
// 2026-12-25: the /loading/ music loading screen is wired into the main navigation.
// Top-bar menu on / (same data-guest-exit pattern as My Cave and Valhalla, so a Guest still stays in the first room)
// and the shared room bar on My Cave, Visit-a-cave, the Grand Exchange, Member rooms and Valhalla.
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (f) => readFileSync(join(root, f), "utf8");

test("top-bar menu links to /loading/ with the existing member-only menu-link pattern", () => {
  const html = read("index.html");
  const line = '<a class="ck-topbar-drop-item" data-guest-exit href="/loading/" hidden>Loading</a>';
  assert.ok(html.includes(line), "Loading menu link");
  assert.equal(html.split('href="/loading/"').length - 1, 1, "exactly one /loading/ link in the menu");
  // Sits inside the Essence Tracks drop-down, next to the other room links.
  const drop = html.slice(html.indexOf('id="essence-drop"'), html.indexOf('id="ck-connections"'));
  assert.ok(drop.includes(line));
  assert.ok(existsSync(join(root, "loading", "index.html")), "loading page exists");
});

test("Guest first-room lock still hides every data-guest-exit link, including Loading", () => {
  const base = read("base/base.js");
  assert.match(base, /querySelectorAll\("\[data-guest-exit\]"\)\.forEach\(\(a\) => \{ a\.hidden = !m; \}\)/);
});

test("shared room bar links to /loading/ after Valhalla", () => {
  const bar = read("my-cave/room-bar.js");
  assert.match(bar, /bar\.appendChild\(link\("\/loading\/", "Loading", "ckw-room-loading"\)\);/);
  assert.ok(bar.indexOf('"/valhalla/"') < bar.indexOf('"/loading/"'));
  for (const page of ["my-cave/index.html", "visit-a-cave/index.html", "grand-exchange/index.html", "member-rooms/index.html", "valhalla/index.html"]) {
    assert.match(read(page), /room-bar\.js/, page);
  }
});

test("public seal: the new Loading links carry no personal name, private domain, Scroll reference or secret", () => {
  const banned = /jacob|chevalierlabs|scroll/i;
  const added = [
    ...read("index.html").split("\n").filter((l) => l.includes('href="/loading/"')),
    ...read("my-cave/room-bar.js").split("\n").filter((l) => l.includes('"/loading/"')),
  ];
  assert.equal(added.length, 2);
  for (const l of added) assert.doesNotMatch(l, banned, l);
  assert.doesNotMatch(read("loading/index.html"), banned);
});
