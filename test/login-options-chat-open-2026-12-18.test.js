"use strict";
/* Login fix (2026-12-18, Saint Chevalier: "the login button isn't working so lets fix that already").
   While Sage's chat scroll is open, sage-book.css hides main (visibility: hidden). The Log in button is in the top bar and stays
   visible, but the Email / GitHub / Discord panel (#login-options) lives inside main > #login, so it opened invisibly.
   The fix shows the open panel and lifts #login above the scroll, the same way open dialogs were fixed on 2026-12-13. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("the login options panel sits inside main > #login, which is why the open chat hid it", () => {
  const idx = read("index.html");
  const main = idx.slice(idx.indexOf("<main"), idx.indexOf("</main>"));
  assert.match(main, /<section class="login" id="login"/);
  assert.match(main, /id="login-options"/);
  assert.match(idx, /id="login-btn"[^>]*aria-controls="login-options"/);
  assert.match(read("base/sage-book.css"), /body\.sage-open main \{ visibility: hidden; \}/);
});

test("an open login options panel stays visible above the chat scroll while Sage's chat hides main", () => {
  const css = read("base/member-panel.css");
  assert.match(css, /body\.sage-open #login-options:not\(\[hidden\]\),\s*body\.sage-open #login-options:not\(\[hidden\]\) \* \{ visibility: visible; \}/);
  assert.match(css, /body\.sage-open main > #login:has\(> #login-options:not\(\[hidden\]\)\) \{ z-index: 60; \}/);
  // the scroll is z 29 and the top bar z 30: the lifted login box must sit above both
  assert.match(read("base/sage-book.css"), /z-index: 29/);
  assert.match(read("base/base.css"), /\.ck-topbar \{[^}]*z-index: 30/);
});

test("a closed login panel stays hidden, and the cache version moved", () => {
  assert.match(read("base/login-options.css"), /\.login-options\[hidden\] \{ display: none; \}/);
  assert.match(read("index.html"), /member-panel\.css\?v=5/);
});

test("the login choices still point at the three existing auth doors", () => {
  const idx = read("index.html");
  assert.match(idx, /id="login-email-form" action="https:\/\/auth\.cloverkingdom\.net\/auth\/email" method="post"/);
  assert.match(idx, /id="login-github" href="https:\/\/auth\.cloverkingdom\.net\/auth\/github"/);
  assert.match(idx, /id="login-discord" href="https:\/\/auth\.cloverkingdom\.net\/auth\/login"/);
});
