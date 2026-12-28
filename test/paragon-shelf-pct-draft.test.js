"use strict";
/* Draft 2026-12-22: Paragon bookshelf disk percentages on the live D / E tags. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { readFileSync } = require("node:fs");

const cap = () => import(join(__dirname, "../base/disk-capacity.js"));
const NOW = Date.parse("2026-12-22T16:12:00Z");
const GB = 1024 ** 3;
const snap = (readAt = "2026-12-22T16:12:00Z") => ({ readAt, volumes: [
  { disk: "C", source: "paragon-volume", totalBytes: (233.4 + 100.8) * GB, usedBytes: 233.4 * GB },
  { disk: "D", source: "paragon-volume", totalBytes: (1078.2 + 784) * GB, usedBytes: 1078.2 * GB },
  { disk: "E", source: "paragon-volume", totalBytes: (314.5 + 617) * GB, usedBytes: 314.5 * GB },
] });

test("no payload, sandbox df and bare percents are not readings; the tag keeps its plain letter", async () => {
  const { unavailableCapacity, capacityFrom, tagLabel } = await cap();
  for (const v of [unavailableCapacity(), capacityFrom(null, NOW), capacityFrom({ readAt: snap().readAt, volumes: [
    { disk: "D", source: "sandbox", totalBytes: 100, usedBytes: 8 }, { disk: "E", percent: 42 }] }, NOW)]) {
    for (const l of ["D", "E"]) { assert.equal(v.disks[l].available, false); assert.equal(tagLabel(l, v.disks[l]), l); }
  }
});

test("the Dec 22 10:12 AM CT Paragon snapshot reads C 69.8%, D 57.9%, E 33.8% and labels the tags", async () => {
  const { capacityFrom, tagLabel } = await cap();
  const v = capacityFrom(snap(), NOW);
  assert.equal(v.disks.C.percent, 69.8);
  assert.equal(v.disks.D.percent, 57.9);
  assert.equal(v.disks.E.percent, 33.8);
  assert.equal(tagLabel("D", v.disks.D), "D 57.9%");
  assert.equal(tagLabel("E", v.disks.E), "E 33.8%");
});

test("Dec 24 2026: a reading older than 30 minutes, or one with no timestamp, is still the last reading and is shown", async () => {
  const { capacityFrom } = await cap();
  assert.equal(capacityFrom(snap("2026-12-22T15:00:00Z"), NOW).disks.D.available, true);
  assert.equal(capacityFrom(snap("2026-12-22T15:00:00Z"), NOW).disks.D.percent, 57.9);
  const noTs = snap(); delete noTs.readAt;
  assert.equal(capacityFrom(noTs, NOW).disks.D.available, true);
});

test("colour: lower is better; green low, yellow/amber mid, red from 80% (warning level)", async () => {
  const { usageHue, usageLevel, tagColors } = await cap();
  assert.ok(usageHue(10) > usageHue(40) && usageHue(40) > usageHue(60) && usageHue(60) > usageHue(75) && usageHue(75) > usageHue(80));
  assert.equal(usageHue(80), 0); assert.equal(usageHue(95), 0);
  assert.equal(usageLevel(33.8), "good"); assert.equal(usageLevel(57.9), "watch"); assert.equal(usageLevel(69.8), "watch"); assert.equal(usageLevel(80), "bad");
  assert.equal(tagColors({ available: false }), null);
});

test("shelves keep the live D / E layout and one PARAGON plaque, and wire the capacity feed", () => {
  const sh = readFileSync(join(__dirname, "../base/sage-shelves.js"), "utf8");
  assert.match(sh, /export const PARAGON_DISKS = \["D", "E"\];/);
  assert.match(sh, /plaqueTex\("PARAGON", 820\)/);
  assert.match(sh, /disk-capacity\.js\?v=(2|3)/);
  assert.match(sh, /setCapacity\(payload, now\)/);
  assert.doesNotMatch(sh, /HOMEROOM_SHELVES/);
});

test("follow-up: the page reads the Worker feed with the session cookie, and the C shelf option is off by default", () => {
  const dc = readFileSync(join(__dirname, "../base/disk-capacity.js"), "utf8");
  const sh = readFileSync(join(__dirname, "../base/sage-shelves.js"), "utf8");
  assert.match(dc, /export const FEED_URL = "https:\/\/auth\.cloverkingdom\.net\/api\/paragon-capacity";/);
  assert.match(sh, /credentials: "include"/);
  assert.match(sh, /export const PARAGON_SHOW_C = false;/);
  assert.match(sh, /\?cdisk=1 no longer turns it on/); /* Dec 23: the third C shelf is disabled outright */
  assert.match(sh, /const SHOW_C = false;/);
  assert.match(sh, /export const PARAGON_DISKS = \["D", "E"\];/);
  assert.equal(readFileSync(join(__dirname, "../tools/paragon-disk-capacity-post.ps1"), "utf8").includes("PARAGON_CAPACITY_KEY"), true);
  assert.doesNotMatch(readFileSync(join(__dirname, "../tools/paragon-disk-capacity-post.ps1"), "utf8"), /Register-ScheduledTask|schtasks/i);
});
