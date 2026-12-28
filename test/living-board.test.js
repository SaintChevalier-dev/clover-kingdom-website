"use strict";
/* Public playtest fixes + the living session chalkboard (Saint Chevalier 2026-12-12). base.js is an IIFE, so its constants are pulled out of the
   source and run here; the board's pure helpers (sage-board-text.js) are imported and tested for real. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const base = read("base/base.js");
const grab = (name) => { const m = new RegExp("const " + name + " = (\\/.*\\/[a-z]*);").exec(base); assert.ok(m, name + " not found"); return eval(m[1]); };
const grabStr = (name) => { const m = new RegExp("const " + name + " = (\"(?:[^\"\\\\]|\\\\.)*\");").exec(base); assert.ok(m, name + " not found"); return eval(m[1]); };
const text = () => import(join(root, "base/sage-board-text.js"));
const fakeStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), raw: m }; };

test("NEXT_RE no longer hijacks real questions about the hall", () => {
  const re = grab("NEXT_RE");
  ["what can we do here?", "What can we do here", "what's on the walls?", "what can we do together?", "what can I do in the webverse", "what else can we do",
    "what's next to the board?", "what is next to the portal", "what is the universe portal for?", "How do I join?"].forEach((q) => assert.equal(re.test(q), false, q));
  ["what's next?", "what is next", "what comes next", "what now", "next steps", "next room", "where does that door lead", "what's behind the door", "open the door"]
    .forEach((q) => assert.equal(re.test(q), true, q));
});

test("guest copy says what really happens: a Guest visit resets on refresh or close, nothing carries over (Saint Chevalier 2026-12-13)", () => {
  const guest = grabStr("NEXT_GUEST");
  assert.match(guest, /resets when you refresh or close the page/);
  assert.doesNotMatch(guest, /up to 20|carries over/);
  assert.doesNotMatch(base, /kept in this browser for now|carries over once/);
  assert.doesNotMatch(base, /localStorage\.setItem\(GUEST_CARRY/);
  assert.doesNotMatch(base, /sessionStorage\.setItem\(PROGRESS_GUEST/);
  assert.match(base, /let guestProgress = \{\};/);
  assert.doesNotMatch(base, /Math\.min\(Math\.max\(0, turns \| 0\), 20\)|carryNotice/); /* no carry at all now: the server closed it */
});

test("refusals and errors earn no essence, no next-step chips and no board note", () => {
  const re = grab("REFUSAL_RE");
  ["That's not something I share.", "Thats not something I share", "I can't help with that here.", "I can't share that.", "I won't share that"].forEach((s) => assert.ok(re.test(s), s));
  ["The Clover Kingdom is a school.", "Members can log in.", "You can open Google in the portal."].forEach((s) => assert.ok(!re.test(s), s));
  assert.match(base, /const realTurn = res\.live && !refused;/);
  assert.match(base, /if \(!CRISIS_RE\.test\(q\) && realTurn\) countTurn\(q, TEACH_RE\.test\(q \|\| ""\) \? "teach" : "ask", data_last && data_last\.essence\);/);
  assert.match(base, /!realTurn \|\| CRISIS_RE\.test\(q\)[^;]*"skip"/);
  assert.doesNotMatch(base, /showNextSteps\(q, [al]/, "no next-step suggestion chips under Sage's reply (owner 2026-12-23)");
  /* the canned "what's next" and body-move lines never write the board either */
  assert.match(base, /"data-source", "next"\); last\.setAttribute\("data-board", "skip"\)/);
  assert.match(base, /"data-source", "action"\); last\.setAttribute\("data-board", "skip"\)/);
});

test("board hook plan: skip marks and the visitor's own board are respected", async () => {
  const { boardHookPlan } = await text();
  assert.equal(boardHookPlan("skip", false, false), "none");
  assert.equal(boardHookPlan("skip", true, false), "none");
  assert.equal(boardHookPlan("applied", false, true), "note");
  assert.equal(boardHookPlan("auto", false, false), "none");   /* no auto key lines: the note only when Sage wrote the board */
  assert.equal(boardHookPlan(null, false, false), "none");
  assert.equal(boardHookPlan("auto", false, true), "none");   /* auto key lines never overwrite a saved session board */
  assert.equal(boardHookPlan("auto", true, true), "say");      /* an explicit drawing from Sage still draws */
  const b = read("base/sage-board.js");
  assert.match(b, /boardHookPlan\(p\.getAttribute\("data-board"\), had, api\.hasSession\(\)\)/);
});

test("session board contract: update is cleaned and clamped, reset is recognised, junk is dropped", async () => {
  const { cleanBoardAction, SESSION_MAX_LINES, SESSION_MAX_LINE } = await text();
  const u = cleanBoardAction({ action: "update", title: "T".repeat(80), lines: Array.from({ length: 12 }, (_, i) => "line " + i + " " + "x".repeat(200)) });
  assert.equal(u.action, "update");
  assert.ok(u.title.length <= 40);
  assert.equal(u.lines.length, SESSION_MAX_LINES);
  assert.ok(u.lines.every((l) => l.length <= SESSION_MAX_LINE));
  assert.deepEqual(cleanBoardAction({ action: "reset", title: "ignored" }), { action: "reset" });
  assert.deepEqual(cleanBoardAction({ action: "RESET" }), { action: "reset" });
  [null, undefined, "update", 5, [], {}, { action: "explode" }, { action: "update" }, { action: "update", title: "", lines: ["", "  "] }].forEach((x) => assert.equal(cleanBoardAction(x), null, JSON.stringify(x)));
  assert.deepEqual(cleanBoardAction({ action: "update", title: "Today", lines: "one line" }), { action: "update", title: "Today", lines: ["one line"] });
});

test("session board persists, restores, resets and expires (ckw-session-board-v1)", async () => {
  const { SESSION_KEY, loadSessionBoard, saveSessionBoard, clearSessionBoard, SESSION_TTL_MS } = await text();
  assert.equal(SESSION_KEY, "ckw-session-board-v1");
  const s = fakeStore();
  assert.equal(loadSessionBoard(s), null);
  const saved = saveSessionBoard(s, { title: "My priorities", lines: ["Find a room for my SI", "Try the portal"] }, 1000);
  assert.deepEqual(saved, { title: "My priorities", lines: ["Find a room for my SI", "Try the portal"] });
  assert.ok(s.raw.has("ckw-session-board-v1"));
  assert.deepEqual(loadSessionBoard(s, 2000), saved);                     /* a returning visitor sees their own board */
  saveSessionBoard(s, { title: "Next", lines: ["only this"] }, 3000);       /* update replaces, it does not pile up */
  assert.deepEqual(loadSessionBoard(s, 4000), { title: "Next", lines: ["only this"] });
  assert.equal(saveSessionBoard(s, { title: "", lines: [] }), null);        /* an empty update never wipes a board by accident */
  assert.deepEqual(loadSessionBoard(s, 4000), { title: "Next", lines: ["only this"] });
  clearSessionBoard(s);
  assert.equal(loadSessionBoard(s), null);
  saveSessionBoard(s, { title: "Old", lines: ["a"] }, 0);
  assert.equal(loadSessionBoard(s, SESSION_TTL_MS + 1), null);              /* stale boards fall away */
  assert.equal(s.raw.has("ckw-session-board-v1"), false);
  s.setItem("ckw-session-board-v1", "{not json"); assert.equal(loadSessionBoard(s), null);
  s.setItem("ckw-session-board-v1", JSON.stringify({ v: 2, title: "x", lines: ["y"], at: Date.now() })); assert.equal(loadSessionBoard(s), null);
  assert.equal(loadSessionBoard(null), null);
});

test("visitor commands: reset/clear the chalkboard, or write on it", async () => {
  const { parseBoardCommand } = await text();
  ["reset chalkboard", "Clear the board", "please reset the chalkboard", "can you clear my chalkboard", "wipe the board.", "erase chalkboard now"]
    .forEach((q) => assert.deepEqual(parseBoardCommand(q), { kind: "reset" }, q));
  const w = parseBoardCommand("write on the chalkboard: buy a lamp; call Sam | ship the portal");
  assert.deepEqual(w, { kind: "set", title: "My board", lines: ["buy a lamp", "call Sam", "ship the portal"] });
  assert.equal(parseBoardCommand("set the board to: " + Array.from({ length: 10 }, (_, i) => "item" + i).join("; ")).lines.length, 6);
  ["what is on the chalkboard?", "tell me about the board", "how do I clear my history", "the board reset my day", "reset"].forEach((q) => assert.equal(parseBoardCommand(q), null, q));
  /* base.js carries the same two patterns (it cannot import) */
  assert.match(base, /function boardCommand\(q\)/);
  assert.match(base, /\(\?:reset\|clear\|wipe\|erase\|restore\)/);
});

test("sage-board.js exposes set/reset/get/applyAction, restores on load, and listens for ckw:board-action", () => {
  const b = read("base/sage-board.js");
  ["set", "reset", "get", "applyAction", "hasSession"].forEach((k) => assert.match(b, new RegExp("const api = \\{[^}]*\\b" + k + "\\b")));
  assert.match(b, /const saved = loadSessionBoard\(store\); if \(saved\) write\(saved, \{ instant: true \}\); else write\(DEFAULT\)/);
  assert.match(b, /"ckw:board-action"/);
  assert.match(b, /sage-board-text\.js\?v=4/);
  assert.match(b, /"sage-board-reset"/);
  assert.doesNotMatch(b, /innerHTML|insertAdjacentHTML|eval\(|new Function/);
  const t = read("base/sage-board-text.js");
  assert.match(t, /SESSION_KEY = "ckw-session-board-v1"/);
});

test("base.js hands reply.board to the board only for a real turn, and says nothing it did not do", () => {
  assert.match(base, /if \(realTurn && data_last && data_last\.board\) boardDone = applyBoardAction\(data_last\.board\)/);
  assert.match(base, /B\.applyAction\(b\)/);
  assert.match(base, /I couldn't write on the chalkboard just now/);
});

test("index.html: a quiet Reset board button, fresh date, cache versions moved together", () => {
  const idx = read("index.html");
  assert.match(idx, /<button type="button" id="sage-board-reset" hidden[^>]*>Reset board<\/button>/);
  assert.doesNotMatch(idx, /Last edited/);   /* Saint Chevalier 2026-12-12 (t4279u): the bottom-left "Last edited" line is gone */
  assert.match(idx, /base\.js\?v=(6[2-9]|7[0-9]|8[0-9])/);
  assert.match(read("base/sage-hall.js"), /sage-board\.js\?v=(5|6)/);
});

test("shared/knight.js (Library matcher) lives in GCKI, not in this repo", () => {
  const { existsSync } = require("node:fs");
  assert.equal(existsSync(join(root, "shared/knight.js")), false);
});
