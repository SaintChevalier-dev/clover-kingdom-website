"use strict";
/* Homeroom C/D/E bars: a percent exists only for a live Paragon volume. The sandbox disk is not a reading. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");

const cap = () => import(join(__dirname, "../base/disk-capacity.js"));

test("no payload and a sandbox df stay unavailable, with no percent", async () => {
  const { unavailableCapacity, capacityFrom, barLabel, UNAVAILABLE_REASON } = await cap();
  const empty = unavailableCapacity();
  for (const letter of ["C", "D", "E"]) {
    assert.equal(empty.disks[letter].available, false);
    assert.equal(empty.disks[letter].percent, null);
    assert.equal(empty.disks[letter].reason, UNAVAILABLE_REASON);
    assert.equal(barLabel(empty.disks[letter]), letter + " unavailable");
    assert.doesNotMatch(barLabel(empty.disks[letter]), /%/);
  }
  assert.equal(empty.source, null);
  const sandbox = capacityFrom({ volumes: [
    { disk: "C", source: "sandbox", totalBytes: 50e9, usedBytes: 3.7e9, percent: 8 },
    { disk: "D", source: "local-df", totalBytes: 100, usedBytes: 8 },
    { disk: "E", percent: 42 },
  ] });
  for (const letter of ["C", "D", "E"]) {
    assert.equal(sandbox.disks[letter].available, false, letter);
    assert.equal(sandbox.disks[letter].percent, null, letter);
  }
  assert.equal(capacityFrom(null).source, null);
});

test("a live Paragon reading fills only the named disk and computes the percent", async () => {
  const { capacityFrom, acceptVolume, barLabel, shelfCaseId } = await cap();
  assert.equal(acceptVolume({ disk: "E", source: "paragon-volume", totalBytes: 1000, usedBytes: 250 }).percent, 25);
  assert.equal(acceptVolume({ disk: "C:", source: "paragon-volume", percent: 10, totalBytes: 0, usedBytes: 0 }), null);
  const view = capacityFrom({ volumes: [{ disk: "D", source: "paragon-volume", totalBytes: 2000, usedBytes: 500 }] });
  assert.equal(view.disks.D.available, true);
  assert.equal(view.disks.D.percent, 25);
  assert.equal(barLabel(view.disks.D), "D 25%");
  assert.equal(view.disks.C.available, false);
  assert.equal(view.disks.E.available, false);
  assert.equal(view.source, "paragon-volume");
  assert.equal(shelfCaseId("d"), "cd");
  assert.equal(shelfCaseId("c"), "cd");
  assert.equal(shelfCaseId("e"), "e");
  assert.equal(shelfCaseId("github"), "github");
});
