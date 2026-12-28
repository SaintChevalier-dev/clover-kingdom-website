"use strict";
/* Dec 23 2026 2:49 AM CT: left Paragon shelf = C and D combined ("C&D"), right shelf = E alone, two shelves only. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { readFileSync } = require("node:fs");

const cap = () => import(join(__dirname, "../base/disk-capacity.js"));
const NOW = Date.parse("2026-12-22T16:21:03Z");
const snap = (readAt = "2026-12-22T16:21:03Z") => ({ readAt, volumes: [
  { disk: "C", source: "paragon-volume", totalBytes: 358844517581, usedBytes: 250611341722 },
  { disk: "D", source: "paragon-volume", totalBytes: 1999522024653, usedBytes: 1157708434637 },
  { disk: "E", source: "paragon-volume", totalBytes: 1000190509056, usedBytes: 337691803648 },
] });

test("C&D combined percent is by capacity: (usedC + usedD) / (totalC + totalD)", async () => {
  const { capacityFrom, combinedCD, tagLabel } = await cap();
  const v = capacityFrom(snap(), NOW);
  const cd = combinedCD(v);
  const expect = Math.round(((250611341722 + 1157708434637) / (358844517581 + 1999522024653)) * 1000) / 10;
  assert.equal(cd.available, true);
  assert.equal(cd.percent, expect);
  assert.equal(tagLabel("C&D", cd), "C&D " + expect + "%");
  /* individual readings are kept */
  assert.equal(v.disks.C.available, true); assert.equal(v.disks.D.available, true); assert.equal(v.disks.E.percent, 33.8);
  assert.equal(tagLabel("E", v.disks.E), "E 33.8%");
});

test("C&D is not an average of percents (a small C does not weigh the same as a large D)", async () => {
  const { capacityFrom, combinedCD } = await cap();
  const v = capacityFrom({ readAt: snap().readAt, volumes: [
    { disk: "C", source: "paragon-volume", totalBytes: 100, usedBytes: 90 },
    { disk: "D", source: "paragon-volume", totalBytes: 900, usedBytes: 90 }] }, NOW);
  assert.equal(combinedCD(v).percent, 18);
});

test("C&D stays plain when C or D is missing; an old reading still counts (Dec 24 2026); E is independent", async () => {
  const { capacityFrom, combinedCD, tagLabel } = await cap();
  const noC = snap(); noC.volumes = noC.volumes.filter((x) => x.disk !== "C");
  assert.equal(tagLabel("C&D", combinedCD(capacityFrom(noC, NOW))), "C&D");
  assert.equal(tagLabel("C&D", combinedCD(capacityFrom(null, NOW))), "C&D");
  const old = capacityFrom(snap("2026-12-22T15:00:00Z"), NOW);
  assert.equal(combinedCD(old).available, true);
  assert.equal(old.disks.E.available, true);
});

test("shelves: left tag reads C&D, right tag E, two Paragon shelves, third C shelf cannot be turned on", () => {
  const sh = readFileSync(join(__dirname, "../base/sage-shelves.js"), "utf8");
  assert.match(sh, /export const PARAGON_DISKS = \["D", "E"\];/);
  assert.match(sh, /placardText\(def\.id, def\.label\)/); /* Dec 23 3:06 AM CT: placards carry letters only ("C & D") */
  assert.match(sh, /const SHOW_C = false;/);
  assert.doesNotMatch(sh, /cdisk=1\\\\b\/\.test/);
  assert.match(sh, /barsFor\(caseId, view\)/); /* Dec 23 3:06 AM CT: percents moved to bars, C and D separate */
  assert.match(sh, /disk-capacity\.js\?v=(2|3)/);
});
