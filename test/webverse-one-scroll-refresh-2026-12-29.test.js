"use strict";
/* Webverse 1 Scroll per SI archetype, circular refresh, 4 login providers (local draft 2026-12-29). */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("login panel offers Email, GitHub, Discord and X, and never Google or Apple", () => {
  const idx = read("index.html");
  const panel = idx.slice(idx.indexOf('id="login-options"'), idx.indexOf('id="membership-required"'));
  assert.match(panel, /id="login-email"/);
  assert.match(panel, /id="login-github" href="https:\/\/auth\.cloverkingdom\.net\/auth\/github"/);
  assert.match(panel, /id="login-discord" href="https:\/\/auth\.cloverkingdom\.net\/auth\/login"/);
  assert.match(panel, /id="login-x" href="https:\/\/auth\.cloverkingdom\.net\/auth\/x"/);
  assert.doesNotMatch(panel, /google|apple/i);
});

test("every page with the Sage Scroll loads the 1-Scroll script and its styles", () => {
  for (const page of ["index.html", "sage/index.html", "lobby/index.html"]) {
    const html = read(page);
    assert.match(html, /id="sage-scroll"/, page);
    assert.match(html, /\/base\/one-scroll\.js/, page);
    assert.match(html, /\/base\/one-scroll\.css/, page);
  }
});

test("circular refresh icon and the exact confirmation text", () => {
  const js = read("base/one-scroll.js");
  assert.match(js, /si-scroll-refresh/);
  assert.match(js, /<svg viewBox="0 0 24 24"/);
  assert.match(js, /a ?8 8 0 1 1/, "circular arrow arc");
  assert.ok(js.includes('q.textContent = "Are you sure you want to refresh the scroll?";'));
  assert.ok(js.includes('note.textContent = "(All written intel has already been turned into ESS and is not lost)";'));
  assert.match(js, /no\.addEventListener\("click", function \(\) \{ back\.remove\(\); \}\);/, "Cancel leaves the Scroll untouched");
  assert.match(js, /\/refresh"/);
  assert.match(js, /confirm: true/);
  const css = read("base/one-scroll.css");
  assert.match(css, /\.si-scroll-refresh \{[^}]*border-radius: 50%/);
});

test("login slots UI: 4 technologies, Swap on a linked slot, no Google or Apple", () => {
  const js = read("base/one-scroll.js");
  assert.match(js, /var PROVIDERS = \["email", "github", "discord", "x"\];/);
  assert.match(js, /swap\.textContent = "Swap"/);
  assert.match(js, /\/api\/account\/slots\/swap/);
  assert.doesNotMatch(js, /google|apple/i);
});

test("new public files carry no personal name and no private domain", () => {
  for (const f of ["base/one-scroll.js", "base/one-scroll.css"]) {
    assert.doesNotMatch(read(f), /jacob|chevalierlabs/i, f);
  }
  const changed = ["index.html", "sage/index.html", "lobby/index.html"];
  for (const f of changed) assert.doesNotMatch(read(f), /chevalierlabs\.io/i, f);
  void readdirSync;
});
