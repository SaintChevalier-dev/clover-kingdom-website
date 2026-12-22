"use strict";
/* The Outside Realm (2026-12-13): door out of the hall, floor-bound indoors, Morrowind-style levitation outside, Domain Land Plots + click panel. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const core = () => import(join(root, "base/outside-realm-core.js"));
const realmJs = read("base/outside-realm.js"), walk = read("base/walk.js"), idx = read("index.html"), s3d = read("base/sage-3d.js");

test("index loads the realm after walk.js, with its stylesheet, and cache-busts moved", () => {
  assert.ok(idx.indexOf("/base/outside-realm.js?v=") > idx.indexOf("/base/walk.js?v=7"));
  assert.match(idx, /outside-realm\.css\?v=1/); assert.match(idx, /walk\.css\?v=4/); assert.match(idx, /sage-3d\.js\?v=1[1-9][0-9]/);
  assert.match(walk, /outside-realm-core\.js\?v=2/); assert.match(realmJs, /outside-realm-core\.js\?v=2/);
});

test("door / exit transition: a door on the hall wall goes out, the keep door and Back to the hall come back, behind a fade", () => {
  assert.match(realmJs, /export const HALL_DOOR_TH = -1\.324;/);
  assert.match(realmJs, /THE OUTSIDE REALM/);
  assert.match(realmJs, /function goOutside\(\)/); assert.match(realmJs, /function goInside\(\)/);
  assert.match(realmJs, /walk\.setRealm\(REALM_OUTSIDE, \{ solid: solidOut, groundY: O\.y, home: OUT_HOME \}, OUT_HOME\)/);
  assert.match(realmJs, /walk\.setRealm\(REALM_HALL, null,/);
  assert.match(realmJs, /fade\.classList\.add\("on"\)/);
  assert.match(realmJs, /back\.addEventListener\("click", goInside\)/);
  assert.match(realmJs, /camera\.far = FAR_OUT; camera\.updateProjectionMatrix\(\);/);
  assert.match(realmJs, /camera\.far = saved\.far;/);
  /* the hall's own taps stand down outside */
  assert.match(s3d, /if \(window\.CKW_REALM === "outside"\) \{ dragged = false; return; \}/);
  assert.match(s3d, /if \(window\.CKW_REALM === "outside"\) return false;/);
  assert.match(s3d, /scene: \(\) => scene,/);
});

test("nearDoor: walking into the door counts, standing across the room does not", async () => {
  const { nearDoor } = await core();
  const foot = { x: 5 * Math.sin(-1.41), z: 5 * Math.cos(-1.41) };
  assert.equal(nearDoor(foot.x + 0.2, foot.z, foot, 0.75), true);
  assert.equal(nearDoor(0, 3, foot, 0.75), false);
});

test("indoors the visitor is floor-bound: jump / rise do nothing in the hall", async () => {
  const { levStep, newLevState, canLevitate, REALM_HALL } = await core();
  assert.equal(canLevitate(REALM_HALL), false);
  const s = newLevState();
  for (let i = 0; i < 60; i++) levStep(s, { jump: true, up: true }, 1 / 60, REALM_HALL);
  assert.equal(s.alt, 0); assert.equal(s.lev, false);
  assert.match(walk, /if \(!canLevitate\(S\.realm\) \|\| api\.walkBlocked\(\)\) return;/);
});

test("outside, a jump engages levitation: rise while held, hover with a slow drift, sink on command, land softly", async () => {
  const { levStep, newLevState, REALM_OUTSIDE, LEV } = await core();
  const s = newLevState(), dt = 1 / 60;
  levStep(s, { jump: true }, dt, REALM_OUTSIDE);
  assert.equal(s.lev, true); assert.ok(s.alt > 0);
  for (let i = 0; i < 180; i++) levStep(s, { up: true }, dt, REALM_OUTSIDE);
  const high = s.alt; assert.ok(high > 4, "climbs while held: " + high);
  for (let i = 0; i < 120; i++) levStep(s, {}, dt, REALM_OUTSIDE);
  assert.ok(s.lev && s.alt > high - 1 && s.alt < high + 1.5, "hovers, barely drifting: " + s.alt);
  let minVy = 0, last = s.alt;
  for (let i = 0; i < 2400 && s.lev; i++) { levStep(s, { down: true }, dt, REALM_OUTSIDE); if (s.lev && s.alt < 0.3) minVy = Math.min(minVy, (s.alt - last) / dt); last = s.alt; }
  assert.equal(s.lev, false); assert.equal(s.alt, 0); assert.equal(s.landed, 1);
  assert.ok(minVy > -LEV.SINK * 0.5, "slow near the ground (soft landing): " + minVy);
  const t = newLevState(); levStep(t, { jump: true }, dt, REALM_OUTSIDE); for (let i = 0; i < 3000; i++) levStep(t, { up: true }, dt, REALM_OUTSIDE);
  assert.equal(t.alt, LEV.MAX_ALT);
});

test("walk.js: Space jumps, C / Q sink, phones get Rise / Sink outside only, and the eye follows the levitation height", () => {
  assert.match(walk, /k === " " \|\| k === "c" \|\| k === "q"/);
  assert.match(walk, /S\.y = \(S\.realmOpt && S\.realmOpt\.groundY \|\| 0\) \+ LEV\.EYE \+ S\.lev\.alt;/);
  assert.match(walk, /"(\\u25B2|▲) Rise"/); assert.match(walk, /"(\\u25BC|▼) Sink"/);
  assert.match(read("base/walk.css"), /body\.ckw-outside \.ckw-lev \{ display: flex; \}/);
  assert.match(walk, /setRealm: \(name, opt, at\) =>/);
});

test("domain plots: static allowlist JSON, validated, nothing invented (unassigned unless on file)", async () => {
  const { validatePlots } = await core();
  const data = JSON.parse(read("base/domain-plots.json"));
  const plots = validatePlots(data);
  assert.equal(plots.length, data.plots.length);
  assert.ok(plots.some((p) => p.domain === "cloverkingdom.net" && p.state === "active"));
  for (const p of plots) { assert.ok(["active", "rented", "idle"].includes(p.state)); assert.equal(typeof p.assignee, "string"); }
  assert.ok(plots.every((p) => p.assignee === "unassigned"), "no assignee is on file yet");
  const bad = validatePlots({ plots: [{ domain: "javascript:alert(1)" }, { domain: "ok.com", state: "weird", url: "http://ok.com" }, { domain: "OK.com" }, { domain: "x.org", state: "active", url: "javascript:x" }] });
  assert.deepEqual(bad.map((p) => [p.domain, p.state, p.url]), [["ok.com", "idle", null], ["x.org", "active", null]]);
  assert.equal(validatePlots(null).length, 0);
  assert.match(realmJs, /fetch\("\/base\/domain-plots\.json\?v=[123]"/);
});

test("plot layout and click panel: every plot gets a spot off the avenue; the panel shows state + assigned SI honestly", async () => {
  const { plotLayout, plotPanelModel, PLOT_SIZE } = await core();
  const pos = plotLayout(29);
  assert.equal(pos.length, 29);
  for (const p of pos) assert.ok(Math.abs(p.x) - PLOT_SIZE / 2 > 3, "clear of the 6 m avenue");
  const keys = new Set(pos.map((p) => p.x + "," + p.z)); assert.equal(keys.size, 29);
  const m = plotPanelModel({ domain: "cloverkingdom.net", state: "active", assignee: "unassigned", url: "https://cloverkingdom.net/", note: "" });
  assert.equal(m.state, "Active build"); assert.equal(m.assignee, "Unassigned"); assert.match(m.assigneeNote, /No SI or builder is assigned/);
  assert.equal(plotPanelModel({ domain: "a.io", state: "rented", assignee: "Sage" }).state, "Rented build-rights");
  assert.equal(plotPanelModel({ domain: "a.io", state: "idle", assignee: "unassigned" }).state, "Idle");
  /* the panel writes text only (no innerHTML) and is a labelled dialog */
  assert.doesNotMatch(realmJs, /innerHTML/);
  assert.match(realmJs, /panel\.setAttribute\("role", "dialog"\)/);
  assert.match(realmJs, /if \(o\) openPanel\(o\.userData\.plot\);/);
  /* no red warning boxes: the realm stylesheet has no red */
  assert.doesNotMatch(read("base/outside-realm.css"), /#(f00|ff0000|c00|d33|e53|dc2626|ef4444)\b|\bred\b/i);
});

test("guest containment 2026-12-22: goOutside keeps a guest in the hall, says 'Log in to step outside.' (throttled), members unaffected", () => {
  const fn = realmJs.slice(realmJs.indexOf("function goOutside()"), realmJs.indexOf("function goInside()"));
  /* the guard is the first thing goOutside does, before any realm switch */
  assert.match(fn, /function goOutside\(\) \{\s*if \(window\.CKW_MEMBER !== true\) \{/);
  assert.ok(fn.indexOf("window.CKW_MEMBER !== true") < fn.indexOf("swap(() => {"));
  assert.match(fn, /say\("Log in to step outside\."\);/);
  /* throttled: not re-shown on every 150 ms door tick */
  assert.match(fn, /now - guestNoteAt > 3500/);
  assert.match(fn, /guestNoteAt = now;/);
  /* both paths (walk into the door, click the door) go through goOutside */
  assert.match(realmJs, /else if \(armed && s\.moved && !api\.walkBlocked\(\)\) goOutside\(\);/);
  assert.match(realmJs, /if \(h\) \{ e\.stopImmediatePropagation\(\); goOutside\(\); \}/);
  /* members: the old checks and the trip outside are unchanged, and coming back is untouched */
  assert.match(fn, /if \(realm === REALM_OUTSIDE \|\| busy \|\| api\.walkBlocked\(\)\) return;/);
  assert.match(fn, /walk\.setRealm\(REALM_OUTSIDE, \{ solid: solidOut, groundY: O\.y, home: OUT_HOME \}, OUT_HOME\)/);
  const back = realmJs.slice(realmJs.indexOf("function goInside()"), realmJs.indexOf('back.addEventListener("click", goInside)'));
  assert.doesNotMatch(back, /CKW_MEMBER/);
  /* the member flag comes from base.js roomsOpen() */
  assert.match(read("base/base.js"), /window\.CKW_MEMBER = roomsOpen\(\);/);
  /* cache-bust so browsers load the guarded file */
  assert.match(idx, /outside-realm\.js\?v=5/);
});
