/* ESSENCE LOCK-DOWN, page side (2026-12-13, Saint Chevalier t4514u). The server decides every Member credit (workers/ckw-auth/test/essence-lockdown-2026-12-13.test.js);
   this file checks the page can no longer send or invent a count, the Guest carry is gone, and the page's copy of the rules is the server's. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const base = read("base/base.js");

test("the page's essence rules and config are byte for byte the login worker's (one config file, no drift)", () => {
  assert.equal(read("base/essence-config.js"), read("workers/ckw-auth/essence-config.js"));
  assert.equal(read("base/essence-rules.js"), read("workers/ckw-auth/essence-rules.js"));
});

test("the page never sends a count: saves drop turns, there is no carry, no connection-door award, and the server's total is the only total", () => {
  assert.match(base, /function pushEssence\(p\) \{[\s\S]*?delete prog\.turns;/);
  assert.doesNotMatch(base, /pushEssence\([^)]*,\s*true\)/);
  assert.doesNotMatch(base, /awardConnectionEssence|\/api\/essence\/carry|carryGuest|carryNotice|guestCarryTurns/);
  assert.doesNotMatch(base, /function takeTurn/);
  assert.match(base, /merged\.turns = d\.progress && Number\.isInteger\(d\.progress\.turns\) \? d\.progress\.turns : 0;/);
  /* a turn goes to the server with a one-time id and the question; an explore goes with an area, never a number */
  assert.match(base, /const me = session, body = \{ id: newRequestId\(\), kind: kind \|\| "ask" \};/);
  assert.match(base, /if \(body\.kind === "explore"\) body\.area = String\(area \|\| ""\); else \{ body\.q = String\(q \|\| ""\)\.slice\(0, 1500\); body\.t = ticket; \}/);
  /* Sage-signed credits: a question or teach-back without Sage's ticket never reaches the server */
  assert.match(base, /if \(\(kind \|\| "ask"\) !== "explore" && !\(ticket && typeof ticket === "object"\)\) return Promise\.resolve\(null\);/);
  assert.doesNotMatch(base, /turns: *(\+?p\.turns|n\b)[^;]*api\/essence/);
});

test("Guest preview runs the very same rules: real questions show +1, junk and repeats show nothing, nothing is stored", async () => {
  const { judge } = await import("../base/essence-rules.js");
  const { ESSENCE_CONFIG } = await import("../base/essence-config.js");
  let s = {}, t = Date.parse("2026-12-13T20:00:00Z"), paid = 0;
  for (const q of ["aaaaaaaa", "ok", "How does the Round Table decide which topic gets tabled first?", "How does the Round Table decide which topic gets tabled first?!", "Which archetype would help me write a short story about my grandfather?"]) {
    const r = judge(s, { kind: "ask", text: q }, t); if (r.changed) { s = r.state; paid++; } t += ESSENCE_CONFIG.minGapMs + 1000;
  }
  assert.equal(paid, 2); assert.equal(s.turns, 2);
  assert.match(base, /if \(!ER \|\| kind === "explore"\) return null;/);
  assert.match(base, /let guestEssence = \{\};/);
  assert.doesNotMatch(base, /localStorage\.setItem\(GUEST|sessionStorage\.setItem\(PROGRESS_GUEST/);
});

test("the config holds every value in one place and they are the proposed defaults Saint Chevalier must approve", async () => {
  const { ESSENCE_CONFIG: C } = await import("../base/essence-config.js");
  assert.deepEqual([C.ask.value, C.teach.value, C.teach.perDay, C.explore.value, C.dailyCap, C.minGapMs, C.burst.max, C.burst.windowMs, C.nearDuplicate], [100, 200, 5, 100, 4000, 8000, 8, 600000, 0.6]);
  assert.deepEqual(C.topicDecay, [{ after: 5, pct: 50 }, { after: 8, pct: 25 }, { after: 12, pct: 10 }]);
  assert.equal(Object.isFrozen(C), true);
});

test("the board line 'Earn essence as you talk and explore' is still true (essence comes from real questions, teaching and exploring)", () => {
  assert.match(read("base/sage-board.js"), /Earn essence as you talk and explore\./);
  assert.match(base, /earned by real questions, teaching and exploring/);
  assert.doesNotMatch(base, /one for each turn you/);
});

test("explore areas in the config are real places Sage can send a Member to", async () => {
  const { ESSENCE_CONFIG: C } = await import("../base/essence-config.js");
  const m = base.match(/const GOTO_PLACES = \{([^}]*)\}/); assert.ok(m);
  for (const a of C.explore.areas) assert.match(m[1], new RegExp("\\b" + a + ":"), a);
});
