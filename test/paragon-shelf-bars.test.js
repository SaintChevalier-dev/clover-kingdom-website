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

test("Dec 24 2026: a reading older than 30 minutes (or days) is still shown; no 30-minute rule", async () => {
  const { capacityFrom, barsFor } = await cap();
  assert.deepEqual(barsFor("d", capacityFrom(snap("2026-12-23T08:00:00Z"), NOW)).map((b) => b.text), ["C 70.5%", "D 58.1%"]);
  assert.deepEqual(barsFor("e", capacityFrom(snap("2026-12-20T08:00:00Z"), NOW)).map((b) => b.text), ["E 33.8%"]);
  const noTs = snap(); delete noTs.readAt;
  assert.deepEqual(barsFor("e", capacityFrom(noTs, NOW)).map((b) => b.text), ["E 33.8%"]);
});

test("a missing reading shows nothing yet; only real Paragon volume readings count", async () => {
  const { capacityFrom, barsFor } = await cap();
  assert.deepEqual(barsFor("e", capacityFrom(null, NOW)), []);
  const noC = snap(); noC.volumes = noC.volumes.filter((x) => x.disk !== "C");
  assert.deepEqual(barsFor("d", capacityFrom(noC, NOW)).map((b) => b.disk), ["D"]);
  const fake = snap(); fake.volumes = [{ disk: "C", source: "sandbox", totalBytes: 100, usedBytes: 50 }, { disk: "D", percent: 12 },
    { disk: "E", source: "paragon-volume", totalBytes: 0, usedBytes: 0 }];
  const v = capacityFrom(fake, NOW);
  assert.deepEqual(barsFor("d", v), []); assert.deepEqual(barsFor("e", v), []);
});

test("gas station sign: failed, empty, refused or partial re-reads keep the bars; a newer valid reading moves them; an older one does not", async () => {
  const { capacityFrom, mergeLastReading, barsFor } = await cap();
  const shown = capacityFrom(snap("2026-12-23T09:01:23Z"), NOW);
  const texts = (v) => [barsFor("d", v).map((b) => b.text), barsFor("e", v).map((b) => b.text)];
  const before = [["C 70.5%", "D 58.1%"], ["E 33.8%"]];
  assert.deepEqual(texts(shown), before);
  for (const bad of [null, {}, { readAt: null, volumes: [] }, { readAt: null, volumes: [], visible: false },
    { volumes: [{ disk: "E", source: "sandbox", totalBytes: 10, usedBytes: 9 }] }]) {
    assert.deepEqual(texts(mergeLastReading(shown, capacityFrom(bad, NOW))), before);
  }
  /* partial: only E arrives, C and D stay */
  const onlyE = { readAt: "2026-12-24T08:00:00Z", volumes: [{ disk: "E", source: "paragon-volume", totalBytes: 1000, usedBytes: 500 }] };
  assert.deepEqual(texts(mergeLastReading(shown, capacityFrom(onlyE, NOW))), [["C 70.5%", "D 58.1%"], ["E 50%"]]);
  /* newer valid reading moves the bars */
  const newer = snap("2026-12-24T08:00:00Z"); newer.volumes[2].usedBytes = 500081623040;
  assert.deepEqual(texts(mergeLastReading(shown, capacityFrom(newer, NOW)))[1], ["E 50%"]);
  /* an older valid reading does not move them back */
  const older = snap("2026-12-22T08:00:00Z"); older.volumes[2].usedBytes = 900000000000;
  assert.deepEqual(texts(mergeLastReading(shown, capacityFrom(older, NOW))), before);
});

test("shelves keep the last bars: setCapacity merges, and failed or refused re-reads do not clear them", () => {
  const sh = readFileSync(join(__dirname, "../base/sage-shelves.js"), "utf8");
  assert.match(sh, /mergeLastReading\(api\._capacity, capacityFrom\(payload, now\)\)/);
  assert.doesNotMatch(sh, /setCapacity\(null\)/);
  assert.doesNotMatch(sh, /MAX_AGE_MS|isFresh/);
  const dc = readFileSync(join(__dirname, "../base/disk-capacity.js"), "utf8");
  assert.doesNotMatch(dc, /MAX_AGE_MS|isFresh/);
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

test("Dec 24 2026: no bottom-left pop-up; the owner update ability stays on the server", () => {
  const js = readFileSync(join(__dirname, "../base/paragon-shelf-owner.js"), "utf8");
  const idx = readFileSync(join(__dirname, "../index.html"), "utf8");
  assert.doesNotMatch(idx, /paragon-shelf-owner\.js/);
  assert.doesNotMatch(js, /createElement|appendChild|position:fixed|addEventListener|fetch\(/);
  assert.doesNotMatch(idx, /What is the Clover Kingdom\?|How do I join\?|Teach Sage something/);
  const sh = readFileSync(join(__dirname, "../base/sage-shelves.js"), "utf8");
  assert.doesNotMatch(sh, /paragon-shelf-owner/);
  /* server route kept */
  assert.match(js, /\/api\/owner\/paragon-capacity\/refresh/);
  assert.doesNotMatch(js, /prompt\(/);
  assert.doesNotMatch(js, /Guest|public/);
  const w = readFileSync(join(__dirname, "../workers/ckw-auth/index.js"), "utf8");
  assert.match(w, /POST \/api\/owner\/paragon-capacity\/refresh/);
  const pc = readFileSync(join(__dirname, "../workers/ckw-auth/paragon-capacity.js"), "utf8");
  assert.match(pc, /if \(!deps\.isOwnerKey\(g\.m\.discord_id\)\) return deps\.json\(env, \{ ok: false, error: "forbidden" \}, 403\);/);
});
