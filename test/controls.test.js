"use strict";
/* Controls amendment (Saint Chevalier, 2026-12-11): the WASD movement pop-up is gone; Essence Tracks gets a view-only Controls list;
   the 1x-4x movement speed slider stays. Static wiring checks. */
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const root = join(__dirname, "..");
const read = (...p) => readFileSync(join(root, ...p), "utf8");
const front = read("index.html");
const walk = read("base", "walk.js");
const walkCss = read("base", "walk.css");
const drop = read("base", "essence-drop.js");
const baseCss = read("base", "base.css");

const dropStart = front.indexOf('id="essence-drop"');
const dropHtml = front.slice(dropStart, front.indexOf("</nav>", dropStart));

test("(a) no WASD movement pop-up / hint markup, styles, timer or script remains", () => {
  assert.doesNotMatch(walk, /ckw-walk-hint|hintDone|\bhint\b/);
  assert.doesNotMatch(walk, /to walk\. Drag to look|Tap the floor to go there|Click the floor to go there/);
  assert.doesNotMatch(walkCss, /ckw-walk-hint/);
  assert.doesNotMatch(front, /ckw-walk-hint|to walk\. Drag to look/);
  for (const f of readdirSync(join(root, "base")).filter((n) => n.endsWith(".js"))) {
    assert.doesNotMatch(read("base", f), /ckw-walk-hint/, f + " must not build the movement hint");
  }
  /* the phone thumb stick and the tap ring are controls, not instructions: they stay */
  assert.match(walk, /ckw-walk-joy/);
});

test("(b) a view-only Controls button and control scheme live inside the Essence Tracks menu", () => {
  assert.ok(dropStart > 0);
  assert.match(dropHtml, /<button class="[^"]*ck-controls-btn" id="controls-btn" type="button" aria-expanded="false" aria-controls="controls-view">Controls<\/button>/);
  const viewStart = dropHtml.indexOf('id="controls-view"');
  assert.ok(viewStart > dropHtml.indexOf('id="controls-btn"'), "Controls view follows the Controls button inside the menu");
  const view = dropHtml.slice(viewStart, dropHtml.indexOf("How to join", viewStart));
  assert.match(view, /hidden/);
  assert.match(view, /view only/);
  for (const label of ["W / Up arrow", "S / Down arrow", "A / D", "Left / Right arrows", "Drag on the room", "Click the floor", "M", "R / Home", "Thumb stick (bottom left)", "Clover glyph button"]) {
    assert.ok(view.includes("<dt>" + label + "</dt>"), "lists " + label);
  }
  /* view-only: nothing editable or rebindable inside the Controls view */
  assert.doesNotMatch(view, /<(input|select|textarea)\b|contenteditable/i);
  /* every listed key is really wired in walk.js */
  assert.match(walk, /const MOVE_KEYS = \["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"\]/);
  assert.match(walk, /k === "r" \|\| k === "home"/);
  assert.match(walk, /k === "m"/);
  assert.doesNotMatch(view, /<dt>[^<]*\bE\b[^<]*<\/dt>/, "E is not a wired control, so it is not listed");
  /* toggle wiring, safe DOM only */
  assert.match(drop, /getElementById\("controls-btn"\)/);
  assert.match(drop, /getElementById\("controls-view"\)/);
  assert.match(drop, /controlsView\.hidden = !show/);
  assert.doesNotMatch(drop, /innerHTML/);
  assert.match(baseCss, /\.ck-controls\[hidden\] \{ display: none; \}/);
});

test("(c) the 1x-4x movement speed slider is still present and intact", () => {
  assert.match(dropHtml, /<div class="ck-speed" id="move-speed">/);
  assert.match(dropHtml, /<input class="ck-speed-range" id="move-speed-range" type="range" min="1" max="4" step="1" value="1" aria-valuetext="1x">/);
  assert.match(dropHtml, /<div class="ck-speed-ticks" aria-hidden="true"><span>1x<\/span><span>2x<\/span><span>3x<\/span><span>4x<\/span><\/div>/);
  assert.ok(dropHtml.indexOf('id="move-speed"') < dropHtml.indexOf('id="controls-btn"'), "slider stays at the top, above Controls");
  assert.match(drop, /localStorage\.setItem\(SPEED_KEY/);
  assert.match(drop, /ckw:movespeed/);
  assert.match(walk, /window\.CKW_MOVE_SPEED/);
  assert.match(baseCss, /\.ck-speed-range/);
});

test("asset versions are bumped so browsers load the amended files", () => {
  assert.match(front, /\/base\/base\.css\?v=39/);
  assert.match(front, /\/base\/walk\.css\?v=[3-9]/);
  assert.match(front, /\/base\/walk\.js\?v=([6-9]|1[0-9])/);
  assert.match(front, /\/base\/essence-drop\.js\?v=26/);
});
