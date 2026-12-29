"use strict";
/* Regression: returning from Valhalla's roadmap room to the Webverse hall must keep
   the Sage Scroll fixed to the viewport (right half on wide screens, full height),
   not collapsed into the centred 640px column with its input clipped below the fold.
   Root cause: base/one-scroll.css loaded after sage-book.css and set
   .sage-scroll { position: relative }, overriding position: fixed. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

function rules(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

test("1-Scroll stylesheet does not override the Scroll's fixed positioning", () => {
  const css = rules(read("base/one-scroll.css"));
  assert.doesNotMatch(css, /\.sage-scroll\s*\{[^}]*position\s*:\s*relative/);
  assert.doesNotMatch(css, /\.sage-scroll\s*\{[^}]*position\s*:/);
  assert.match(rules(read("base/sage-book.css")), /\.sage-scroll\s*\{[^}]*position\s*:\s*fixed/);
});

test("open Scroll stays pinned to the right half and the viewport bottom on wide screens", () => {
  const css = rules(read("base/sage-book.css"));
  assert.match(css, /body\.sage-open #sage-scroll\s*\{[^}]*right:\s*0[^}]*bottom:\s*0[^}]*width:\s*50%/);
});

test("one-scroll.css still loads after sage-book.css, so it must not reset position", () => {
  for (const page of ["index.html", "sage/index.html", "lobby/index.html"]) {
    const html = read(page);
    const book = html.indexOf("/base/sage-book.css");
    const one = html.indexOf("/base/one-scroll.css");
    assert.ok(book >= 0 && one > book, page + " loads one-scroll.css after sage-book.css");
  }
  const refresh = rules(read("base/one-scroll.css"));
  assert.match(refresh, /\.si-scroll-refresh\s*\{[^}]*position\s*:\s*absolute/);
});

test("Tribe Manager styles do not reposition the Sage Scroll", () => {
  const css = rules(read("base/tribe-manager.css"));
  assert.doesNotMatch(css, /sage-scroll/);
});
