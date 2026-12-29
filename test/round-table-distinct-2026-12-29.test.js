"use strict";
/* VRA-69 (2026-12-29): distinct Round Table mode. Separate #rt-table-log in the chat pane while a topic is tabled, gold table styling,
   "At the table: <topic>…" placeholder, clear wording, roundTable: { topic } payload with only the tabled turns as history, and web search +
   item finder re-enabled and anchored to the tabled topic. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("VRA-69 distinct table log: #rt-table-log sits beside #sage-log, swaps into the same space while locked, header + moved exchanges", () => {
  const js = read("base/round-table-scroll.js"), css = read("base/round-table-scroll.css");
  assert.match(js, /t\.id = "rt-table-log"/);
  assert.match(js, /sageLog\.parentNode\.insertBefore\(t, sageLog\.nextSibling\)/, "same chat pane, right after the open chat log");
  assert.match(js, /"Tabled: \\u201C" \+ topic \+ "\\u201D"/);
  assert.match(js, /if \(n\.parentNode === sageLog\) \{ t\.appendChild\(n\); moved = true; \}/, "messages written while locked move into the table log");
  assert.match(css, /body\.rt-locked #sage-scroll > #sage-log \{ display: none !important; \}/);
  assert.match(css, /#rt-table-log\[hidden\] \{ display: none !important; \}/);
  assert.match(css, /body\.rt-locked #sage-scroll \{[^}]*box-shadow: 0 0 0 2px #c9a44c[^}]*0 0 0 5px/, "gold double border drawn with shadow, no layout change");
  assert.doesNotMatch(css, /body\.rt-locked[^{]*\{[^}]*\b(margin|padding|height):/, "no extra vertical rows while locked");
});

test("VRA-69 placeholder and clear wording", async () => {
  const js = read("base/round-table-scroll.js");
  assert.match(js, /S\.open && S\.locked \? "At the table: " \+ S\.topic \+ "\\u2026" : PLACEHOLDER_OPEN/);
  const core = await import(join(root, "base/round-table-core.js"));
  assert.equal(core.NOTICE_CLEARED, "Topic cleared. Table a new one, or tap \u00d7 to close.");
  assert.equal(core.NOTICE_LEFT, "Left the Round Table \u2014 Sage is unlocked for open room chat.");
  const clear = /function clearTopic\(\) \{[\s\S]*?\n\}/.exec(js)[0];
  assert.match(clear, /chatSay\(NOTICE_CLEARED\)/); assert.doesNotMatch(clear, /NOTICE_LEFT/);
  const brk = /function breakTable\(opts\) \{[\s\S]*?\n\}/.exec(js)[0];
  assert.match(brk, /chatSay\(NOTICE_LEFT\)/, "closing the table keeps NOTICE_LEFT");
});

test("VRA-69 payload: roundTable field, plain message, only tabled turns as history; research anchored", () => {
  const b = read("base/base.js");
  assert.match(b, /if \(rtTopic\) \{ body\.roundTable = \{ topic: rtTopic\.slice\(0, 140\) \}; body\.history = rtHistory\(\); \}/);
  assert.match(b, /message: cutToSageCap\(userText\)/);
  assert.doesNotMatch(b, /framed \|\| q/);
  assert.match(b, /const UT = !CRISIS_RE\.test\(q\) \? universeSearchTool\(\) : null;/, "web search stays on while tabled");
  assert.match(b, /if \(sq && locked\) \{ const t = rtLockedTopic\(\)/);
  assert.match(b, /if \(locked && findQuery\) \{ const t = rtLockedTopic\(\); if \(t\) findQuery = rtAnchor\(t, findQuery\); \}/);
  assert.match(read("base/www-find.js"), /const q = txt\(query, 200\);/);
  const idx = read("index.html");
  assert.match(idx, /base\.js\?v=86/); assert.match(idx, /round-table-scroll\.js\?v=5/); assert.match(idx, /round-table-scroll\.css\?v=4/);
  assert.match(read("lobby/index.html"), /base\.js\?v=81/); assert.match(read("sage/index.html"), /base\.js\?v=81/);
});

test("VRA-69 rtAnchor: \"<topic>\" <query>, quotes stripped from topic, capped at 200", () => {
  const b = read("base/base.js");
  const src = /const RT_QUERY_MAX = 200;\nfunction rtAnchor\(topic, query\) \{[\s\S]*?\n\}\n/.exec(b)[0];
  const rtAnchor = new Function(src + "\nreturn rtAnchor;")();
  assert.equal(rtAnchor("solar panels", "best battery"), '"solar panels" best battery');
  assert.equal(rtAnchor('say "hi"', "q"), '"say hi" q');
  const big = rtAnchor("t".repeat(140), "q".repeat(200));
  assert.equal(big.length, 200); assert.ok(big.startsWith('"' + "t".repeat(140) + '" '));
});

test("VRA-69 turns(): only the current tabled topic's turns, empty when not locked", () => {
  const js = read("base/round-table-scroll.js");
  assert.match(js, /function turns\(\) \{ return S\.open && S\.locked \? S\.turns\.map/);
  assert.match(js, /logTurn, frame, turns,/);
});
