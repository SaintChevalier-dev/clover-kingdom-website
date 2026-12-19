"use strict";
/* Cave command room: room data, Sage travel from the homeroom, and the idle workstation panel. */
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const core = () => import(join(root, "base/cave-command-core.js"));

test("room data: four idle seats, a homeroom platform entry, and empty model slots", async () => {
  const C = await core();
  assert.equal(C.ROOM_ID, "cave");
  assert.equal(C.ROOM_NAME, "Cave command room");
  assert.equal(C.WORKSTATIONS.length, 4);
  const ids = C.WORKSTATIONS.map((s) => s.id);
  assert.equal(new Set(ids).size, 4);
  for (const s of C.WORKSTATIONS) {
    assert.equal(typeof s.id, "string");
    assert.equal(typeof s.seatName, "string");
    assert.equal(s.status, "idle");
    assert.equal(typeof s.screenText, "string");
    assert.ok(s.screenText.length > 0);
  }
  assert.deepEqual(C.roomList().map((r) => r.id), ["hall", "cave"]);
  assert.equal(C.roomList()[1].entry, "platform");
  assert.equal(C.roomList()[1].name, "Cave command room");
  assert.ok(C.HALL_ENTRY_TH > 1.2 && C.HALL_ENTRY_TH < 1.7);
  assert.equal(C.ASSET_SLOTS.length >= 4, true);
  for (const slot of C.ASSET_SLOTS) {
    assert.match(slot, /^base\/assets\/cave\/[a-z0-9-]+\.glb$/);
    assert.equal(existsSync(join(root, slot)), false, slot + " stays empty for the artist seat");
  }
  const js = read("base/cave-command.js");
  assert.match(js, /base\/assets\/cave\/rock-wall\.glb/);
  assert.match(js, /MonitorWall/);
  assert.match(js, /CommandDesk/);
  assert.match(js, /CaveCommandEntry/);
});

test("Sage travel: the homeroom platform is the entry, and the room list names the cave", async () => {
  const { sageTravel, roomFromRealm, nearEntry, hallEntryFoot } = await core();
  assert.equal(roomFromRealm(undefined), "hall");
  assert.equal(roomFromRealm("outside"), "outside");
  const go = sageTravel("hall", "take me to the cave command room");
  assert.equal(go.via, "sage");
  assert.equal(go.room, "cave");
  assert.equal(go.entry, "platform");
  assert.equal(go.move, true);
  assert.match(go.line, /platform/);
  assert.equal(sageTravel("hall", "go to the cave").room, "cave");
  assert.equal(sageTravel("hall", "show me the command room").move, true);
  const back = sageTravel("cave", "take me back to the homeroom");
  assert.deepEqual({ room: back.room, via: back.via, move: back.move, entry: back.entry }, { room: "hall", via: "sage", move: true, entry: "platform" });
  const list = sageTravel("hall", "room list");
  assert.equal(list.list, true);
  assert.equal(list.move, false);
  assert.deepEqual(list.rooms.map((r) => r.id), ["hall", "cave"]);
  assert.match(list.line, /Cave command room/);
  assert.equal(sageTravel("cave", "take me to the cave command room").held, "already_there");
  assert.equal(sageTravel("cave", "take me to the cave command room").move, false);
  assert.equal(sageTravel("outside", "take me to the cave command room").held, "from_homeroom");
  assert.equal(sageTravel("outside", "take me to the cave command room").move, false);
  assert.equal(sageTravel("hall", "go to the study"), null);
  assert.equal(sageTravel("hall", "what time is it"), null);
  assert.equal(sageTravel("hall", ""), null);
  const foot = hallEntryFoot(4.2);
  assert.equal(nearEntry(foot.x, foot.z, foot, 0.9), true);
  assert.equal(nearEntry(0, 0, foot, 0.9), false);
});

test("workstation panel: idle status, Assign task disabled, not connected", async () => {
  const { workstationPanel, WORKSTATIONS } = await core();
  for (const s of WORKSTATIONS) {
    const m = workstationPanel(s);
    assert.equal(m.id, s.id);
    assert.equal(m.seatName, s.seatName);
    assert.equal(m.status, "idle");
    assert.equal(m.screenText, s.screenText);
    assert.equal(m.assignLabel, "Assign task");
    assert.equal(m.assignDisabled, true);
    assert.equal(m.assignNote, "Not connected yet");
    assert.equal(m.connected, false);
  }
  const forced = workstationPanel({ id: "seat-sage", seatName: "Other", status: "running", screenText: "working", connected: true });
  assert.equal(forced.status, "idle");
  assert.equal(forced.seatName, "Sage");
  assert.equal(forced.assignDisabled, true);
  assert.equal(forced.connected, false);
  assert.equal(forced.screenText, "idle");
  forced.status = "running";
  assert.equal(WORKSTATIONS[0].status, "idle");
  assert.equal(workstationPanel(null), null);
  assert.equal(workstationPanel({ id: "" }), null);
});

test("the cave floor keeps a walker inside the rock", async () => {
  const { clampCave, CAVE_ORIGIN, CAVE_HALF } = await core();
  const inside = clampCave(CAVE_ORIGIN.x + 1, CAVE_ORIGIN.z - 1);
  assert.deepEqual(inside, [CAVE_ORIGIN.x + 1, CAVE_ORIGIN.z - 1]);
  const out = clampCave(CAVE_ORIGIN.x + 40, CAVE_ORIGIN.z - 40);
  assert.equal(out[0], CAVE_ORIGIN.x + CAVE_HALF.x);
  assert.equal(out[1], CAVE_ORIGIN.z - CAVE_HALF.z);
});

test("page wiring: homeroom script, Sage travel event, idle panel, no network", () => {
  const idx = read("index.html"), js = read("base/cave-command.js"), css = read("base/cave-command.css"), base = read("base/base.js"), walk = read("base/walk.js");
  assert.match(idx, /cave-command\.css\?v=1/);
  assert.match(idx, /cave-command\.js\?v=1/);
  assert.ok(idx.indexOf("/base/cave-command.js?v=") > idx.indexOf("/base/walk.js?v="));
  assert.match(base, /cave-command-core\.js\?v=1/);
  assert.match(base, /ckw:cave-travel/);
  assert.match(base, /CC\.sageTravel\(CC\.roomFromRealm\(window\.CKW_REALM\), q\)/);
  assert.match(js, /ckw:cave-travel/);
  assert.match(js, /workstationPanel/);
  assert.match(js, /pAssign\.disabled = m\.assignDisabled !== false/);
  assert.match(js, /Assign task|m\.assignLabel/);
  assert.match(js, /openPanel\(id\)/);
  assert.match(js, /walk\.setRealm\("cave"/);
  assert.match(js, /HALL_ENTRY_TH/);
  assert.match(walk, /const custom = !outside && name !== REALM_HALL && !!\(opt && typeof opt\.solid === "function"\)/);
  assert.doesNotMatch(js, /fetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource/);
  assert.doesNotMatch(read("base/cave-command-core.js"), /fetch\s*\(|XMLHttpRequest|WebSocket/);
  assert.doesNotMatch(js, /innerHTML/);
  assert.doesNotMatch(css, /#(f00|ff0000|c00|d33|e53|dc2626|ef4444)\b|\bred\b/i);
  assert.match(css, /max-width: 600px/);
  assert.match(js, /addEventListener\("click"/);
});
