"use strict";
/* Dec 23 2026 3:06 AM CT: percents leave the placards and go on bars. Left shelf (combined C and D bookshelf) has separate
   C and D bars, right shelf has the E bar. Green when low, sliding to red when full. Owner-only update control. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { readFileSync } = require("node:fs");

const cap = () => import(join(__dirname, "../base/disk-capacity.js"));
const NOW = Date.parse("2026-12-23T09:01:23Z");
const snap = (readAt = "2026-12-23T09:01:23Z") => ({ readAt, volumes: [
  { disk: "C", source: "paragon-volume", totalBytes: 358856368128, usedBytes: 252861849600 },
  { disk: "D", source: "paragon-volume", totalBytes: 1999607693312, usedBytes: 1161402613760 },
  { disk: "E", source: "paragon-volume", totalBytes: 1000163246080, usedBytes: 337691803648 },
] });

test("left shelf bars are C and D separately (C 70.5%, D 58.1%), right shelf bar is E 33.8%, no combined percent", async () => {
  const { capacityFrom, barsFor } = await cap();
  const v = capacityFrom(snap(), NOW);
  const left = barsFor("d", v), right = barsFor("e", v);
  assert.deepEqual(left.map((b) => b.text), ["C 70.5%", "D 58.1%"]);
  assert.deepEqual(right.map((b) => b.text), ["E 33.8%"]);
  assert.ok(!left.some((b) => /C&D|C & D/.test(b.text)));
  assert.equal(Math.round(left[0].fill * 1000) / 10, 70.5);
});

test("bars hide for a stale, missing or failed reading", async () => {
  const { capacityFrom, barsFor } = await cap();
  assert.deepEqual(barsFor("d", capacityFrom(snap("2026-12-23T08:00:00Z"), NOW)), []);
  assert.deepEqual(barsFor("e", capacityFrom(null, NOW)), []);
  const noC = snap(); noC.volumes = noC.volumes.filter((x) => x.disk !== "C");
  assert.deepEqual(barsFor("d", capacityFrom(noC, NOW)).map((b) => b.disk), ["D"]);
});

test("bar colour: continuous green (low) to red (full), lower is better", async () => {
  const { barHue } = await cap();
  assert.equal(barHue(0), 125);
  assert.equal(barHue(100), 0);
  assert.equal(barHue(50), 62.5);
  let prev = barHue(0);
  for (let p = 5; p <= 100; p += 5) { const h = barHue(p); assert.ok(h < prev); prev = h; }
});

test("placards carry letters only: left 'C & D', right 'E'; shelves draw bars, not placard percents", async () => {
  const { placardText } = await cap();
  assert.equal(placardText("d", "D"), "C & D");
  assert.equal(placardText("e", "E"), "E");
  const sh = readFileSync(join(__dirname, "../base/sage-shelves.js"), "utf8");
  assert.match(sh, /barsFor\(caseId, view\)/);
  assert.match(sh, /makeBars\(root, def\.W, def\.id\)/);
  assert.doesNotMatch(sh, /tagLabel\(|tagColors\(|combinedCD\(/);
  assert.match(sh, /export const PARAGON_DISKS = \["D", "E"\];/);
  assert.match(sh, /const SHOW_C = false;/);
});

test("owner update control: only shown for the owner, posts to the owner-only Worker route, never sends typed percentages", () => {
  const js = readFileSync(join(__dirname, "../base/paragon-shelf-owner.js"), "utf8");
  const idx = readFileSync(join(__dirname, "../index.html"), "utf8");
  assert.match(idx, /paragon-shelf-owner\.js\?v=1/);
  assert.match(js, /me\.isOwner === true/);
  assert.match(js, /\/api\/owner\/paragon-capacity\/refresh/);
  assert.match(js, /body: "\{\}"/);
  assert.doesNotMatch(js, /prompt\(/);
  assert.doesNotMatch(js, /Guest|public/);
  const w = readFileSync(join(__dirname, "../workers/ckw-auth/index.js"), "utf8");
  assert.match(w, /POST \/api\/owner\/paragon-capacity\/refresh/);
  const pc = readFileSync(join(__dirname, "../workers/ckw-auth/paragon-capacity.js"), "utf8");
  assert.match(pc, /if \(!deps\.isOwnerKey\(g\.m\.discord_id\)\) return deps\.json\(env, \{ ok: false, error: "forbidden" \}, 403\);/);
});
