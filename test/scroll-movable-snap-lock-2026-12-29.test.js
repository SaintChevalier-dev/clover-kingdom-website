"use strict";
/* Regression: the open Scroll can be moved by its top roller / top bar on wide screens and
   snapped/locked back to its default right-half position (dock button, double-click, magnetic snap),
   without changing the default layout, the compact full-width layout, or the closed book drag. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const rules = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("every page with the Sage Scroll loads the movable-Scroll script after sage-book.js and one-scroll.js", () => {
  for (const page of ["index.html", "sage/index.html", "lobby/index.html"]) {
    const html = read(page);
    const book = html.indexOf("/base/sage-book.js");
    const one = html.indexOf("/base/one-scroll.js");
    const move = html.indexOf("/base/scroll-move.js");
    assert.ok(move > book && move > one, page + " loads scroll-move.js after sage-book.js and one-scroll.js");
  }
});

test("sage-book.js re-applies a moved Scroll position after it clears the inline style in focus mode", () => {
  const js = read("base/sage-book.js");
  assert.match(js, /scroll\.removeAttribute\("style"\);[^\n]*window\.CKWScrollMove\) window\.CKWScrollMove\.applySaved\(\);[^\n]*dock\(\)/);
  /* closed floating book drag is untouched */
  assert.match(js, /book\.addEventListener\("pointerdown"/);
  assert.match(js, /if \(isOpen\(\)\) return; \/\* docked as the scroll's seal/);
});

test("drag is wide-screen only, uses pointer events, ignores controls, and clamps inside the viewport", () => {
  const js = read("base/scroll-move.js");
  assert.ok(js.includes(`matchMedia("(min-width: 900px)")`), "wide breakpoint");
  assert.match(js, /scroll\.addEventListener\("pointerdown"/);
  assert.match(js, /scroll\.addEventListener\("pointermove"/);
  assert.match(js, /scroll\.addEventListener\("pointerup"/);
  assert.match(js, /closest\("button, a, input, textarea, select/);
  assert.match(js, /function clamp\(p, d\)/);
  assert.match(js, /vw\(\) - d\.width/);
  assert.match(js, /vh\(\) - d\.height/);
  assert.match(js, /function active\(\) \{ return WIDE\.matches && isOpen\(\); \}/);
});

test("snap-lock: dock button with the exact tooltip, double-click on the top bar, magnetic snap, sessionStorage only when moved", () => {
  const js = read("base/scroll-move.js");
  assert.match(js, /btn\.title = "Snap Scroll to default position"/);
  assert.match(js, /btn\.setAttribute\("aria-label", "Snap Scroll to default position"\)/);
  assert.match(js, /insertBefore\(btn, refresh\)/);
  assert.match(js, /scroll\.addEventListener\("dblclick"/);
  assert.match(js, /SNAP_PX = 36/);
  assert.match(js, /if \(nearDefault\(p, d\)\) \{ snapToDefault\(\); return; \}/);
  assert.match(js, /sessionStorage\.setItem\(POS_KEY/);
  assert.match(js, /sessionStorage\.removeItem\(POS_KEY\)/);
  assert.match(js, /\["left", "top", "right", "bottom", "width", "height", "transform"\]/);
  assert.match(js, /window\.addEventListener\("resize", onResize\)/);
});

test("styles: dock button sits beside refresh, compact screens hide it, and .sage-scroll position is never overridden", () => {
  const css = rules(read("base/one-scroll.css"));
  assert.match(css, /\.si-scroll-dock\s*\{[^}]*position\s*:\s*absolute[^}]*right:\s*84px/);
  assert.match(css, /\.si-scroll-refresh\s*\{[^}]*right:\s*46px/);
  assert.match(css, /@media \(max-width: 899px\) \{\s*\.si-scroll-dock \{ display: none; \}/);
  assert.doesNotMatch(css, /\.sage-scroll\s*\{[^}]*position\s*:/);
  const book = rules(read("base/sage-book.css"));
  assert.match(book, /body\.sage-open #sage-scroll\s*\{[^}]*right:\s*0[^}]*bottom:\s*0[^}]*width:\s*50%/);
  assert.match(book, /@media \(max-width: 899px\) \{\s*body\.sage-open #sage-scroll \{ left: 0; right: 0; width: 100%;/);
});
