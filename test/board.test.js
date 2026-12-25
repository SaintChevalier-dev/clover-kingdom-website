"use strict";
/* Writing Wall (base/sage-board.js): wiring checks plus the pure text helpers. The rendering check is a headless-browser pass (see the PR notes). */
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("the hall mounts the board, and the cache versions moved together", () => {
  const hall = read("base/sage-hall.js"), s3d = read("base/sage-3d.js"), idx = read("index.html");
  assert.match(hall, /import \{ makeBoard \} from "\.\/sage-board\.js\?v=\d+"/);
  assert.match(hall, /makeBoard\(\{ lite: LITE, R \}\)/);
  assert.match(s3d, /sage-hall\.js\?v=(3[3-7])/);
  assert.match(idx, /sage-3d\.js\?v=(11[2-9]|12[0-9])/);
});

test("the board is on the wall behind the spawn camera, self-hosted font, no CSP loosening", () => {
  const b = read("base/sage-board.js"), idx = read("index.html");
  assert.match(b, /group\.position\.set\(0, 0, R - 0\.05\); group\.rotation\.y = Math\.PI/);
  assert.ok(existsSync(join(root, "base/assets/fonts/caveat-600-latin.woff2")));
  assert.ok(existsSync(join(root, "base/assets/fonts/Caveat-OFL.txt")));
  assert.match(b, /url\("\/base\/assets\/fonts\/|FONT_URL = "\/base\/assets\/fonts\//);
  assert.doesNotMatch(b, /https?:\/\//);
  assert.doesNotMatch(b, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  assert.match(idx, /script-src 'self'(?: https:\/\/static\.cloudflareinsights\.com)?; style-src 'self'/);
  assert.doesNotMatch(idx, /unsafe-inline|unsafe-eval/);
});

test("exposes write, clear, say, skip, show, state on window.sageBoard", () => {
  const b = read("base/sage-board.js");
  ["write", "draw", "parts", "clear", "skip", "state", "say", "show", "back", "toggle"].forEach((k) => assert.match(b, new RegExp("const api = \\{[^}]*\\b" + k + "\\b")));
  assert.match(b, /window\.sageBoard = api/);
  assert.match(b, /"ckw:board"/);
});

test("text helpers: title + 2-3 key lines, no greeting, no prices, no links, capped", async () => {
  const { keyLines, cleanInput, MAX_LINES } = await import(join(root, "base/sage-board-text.js"));
  const k = keyLines("Hello Saint Chevalier! You can become a member, talk with the archetypes, and shape your own part of the webverse. Membership costs $27 a month. Essence grows each time you talk, and it stays with you when you log in. Read more at https://example.com/x.", "How do I become a member?");
  assert.equal(k.title, "Becoming a Member");
  assert.ok(k.lines.length >= 2 && k.lines.length <= 3);
  assert.ok(k.lines.every((l) => l.length <= 80 && !/Jacob|\$|https?:/.test(l)), JSON.stringify(k));
  assert.equal(keyLines("ok", "hi"), null);
  assert.equal(keyLines("If you are in crisis call 988 right now, please do.", "I need help"), null);
  const c = cleanInput({ title: "x".repeat(100), lines: Array.from({ length: 20 }, (_, i) => "line " + i) });
  assert.ok(c.title.length <= 40 && c.lines.length === MAX_LINES);
  assert.deepEqual(cleanInput(["a", "", "b"]).lines, ["a", "b"]);
  assert.equal(cleanInput("one line").lines[0], "one line");
});

test("default welcome has a title and 3 short lines, no names or prices", () => {
  const b = read("base/sage-board.js");
  const m = b.match(/const DEFAULT = (\{[\s\S]*?\});\n/);
  const d = eval("(" + m[1] + ")");
  assert.equal(d.title, "Welcome to the Clover Kingdom");
  assert.equal(d.lines.length, 3);
  assert.ok(d.lines.every((l) => l.length < 60 && !/\$|Jacob/.test(l)));
});

test("drawing specs: ```board block parsed, validated, clamped; unsafe images and unknown types dropped", async () => {
  const { parseBoardBlock, cleanSpec, safeImageSrc, MAX_ITEMS, MAX_PARTS } = await import(join(root, "base/sage-board-text.js"));
  const reply = "Here is how it fits.\n```board\n" + JSON.stringify({ title: "Bike", kind: "parts", center: "Bicycle", parts: ["Frame", { label: "Wheel", note: "rolls" }, "a", "b", "c", "d", "e", "f"] }) + "\n```\nAsk about any part.";
  const b = parseBoardBlock(reply);
  assert.ok(b.had && !/```|kind/.test(b.text) && /Here is how it fits/.test(b.text) && /Ask about any part/.test(b.text));
  const m = cleanSpec(b.spec);
  assert.equal(m.kind, "parts"); assert.equal(m.parts.length, MAX_PARTS); assert.equal(m.center.label, "Bicycle");
  assert.equal(parseBoardBlock("no block here").had, false);
  assert.equal(cleanSpec(parseBoardBlock("```board\n{not json\n```").spec), null);
  const d = cleanSpec({ items: [
    { type: "box", id: "a", x: 999, y: -999, w: 20, h: 20, text: "A" }, { type: "arrow", from: "a", to: "b" }, { type: "arrow", from: "a" },
    { type: "image", src: "//evil.example/x.png" }, { type: "image", src: "https://evil.example/x.png" }, { type: "image", src: "/base/assets/ref/x.png" },
    { type: "script", text: "x" }, { type: "text", text: "<img src=x onerror=alert(1)>", x: 5, y: 5 }, { type: "path", points: [[1, 1]] } ] });
  assert.equal(d.items.filter((i) => i.type === "image").length, 1);
  assert.ok(d.items.every((i) => ["box", "arrow", "image", "text"].includes(i.type)));
  assert.equal(d.items[0].x, 105); assert.equal(d.items[0].y, -5);
  assert.equal(d.items.filter((i) => i.type === "arrow").length, 1);
  assert.equal(safeImageSrc("/a/../b.png"), ""); assert.equal(safeImageSrc("/a/b.svg"), "");
  assert.equal(cleanSpec({ items: Array.from({ length: 100 }, () => ({ type: "text", text: "x" })) }).items.length, MAX_ITEMS);
  assert.equal(cleanSpec({}), null);
});

test("chat hook hides the board block and offers the turn-to-board note without touching base.js", () => {
  const b = read("base/sage-board.js");
  assert.match(b, /Sage has written on the board behind you/);
  assert.match(b, /Turn to the board/); assert.match(b, /Turn back/);
  assert.match(b, /getElementById\("sage-log"\)/);
  assert.doesNotMatch(b, /innerHTML/);
});

test("THE WWW portal: obsidian 16:10 frame between the board and GITHUB · CLOUD, idle purple, preview flag, no network", () => {
  const u = read("base/sage-universe.js"), hall = read("base/sage-hall.js"), s3d = read("base/sage-3d.js");
  assert.match(hall, /import \{ makeUniversePortal \} from "\.\/sage-universe\.js\?v=5"/);
  assert.match(hall, /makeUniversePortal\(\{ lite: LITE, R \}\)/);
  assert.match(s3d, /sage-hall\.js\?v=(3[3-7])/);
  assert.match(u, /export const UNIVERSE_TH = 0\.96;/);
  assert.match(u, /BLOCK = 0\.36, COLS = 10, ROWS = 7/);   /* 8 x 5 opening = 2.88 x 1.80 m = 16:10; frame 3.60 x 2.52 m */
  assert.match(u, /plaqueTex\("WWW"\)/);
  assert.match(u, /universePreview=1/);
  assert.doesNotMatch(u, /fetch\(|XMLHttpRequest|<iframe|innerHTML|eval\(|new Function/);
  /* breathing room on the R = 5.6 wall: board edge 0.21 rad, GITHUB · CLOUD edge 1.70 rad, portal frame half-width 1.8 m */
  const R = 5.6, half = 1.8 / R, boardEdge = 1.2 / R, caseEdge = 1.94 - 1.32 / R;
  assert.ok(0.96 - half - boardEdge > 0.3 && caseEdge - (0.96 + half) > 0.3, "portal too close to the board or the case");
  assert.match(u, /bend\(/);                       /* screen, halo and plaque follow the wall curve (no clipping at the edges) */
  assert.match(u, /cardCanvas\.width = LITE \? 1280 : 2048/);
});
