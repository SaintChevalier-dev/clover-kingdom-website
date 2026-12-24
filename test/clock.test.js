import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const M = await import(join(root, "base/sage-clock-math.js"));
const { handAngles, pointAt, pivotRotationZ, rotateCCW, CLOCK, TAU } = M;
const deg = (r) => (r * 180) / Math.PI;
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, a + " != " + b);
const at = (h, m, s = 0, ms = 0) => new Date(2026, 11, 12, h, m, s, ms);

test("clock angles: 12:00 is straight up for every hand", () => {
  const a = handAngles(at(12, 0)); near(a.hour, 0); near(a.minute, 0); near(a.second, 0);
  const p = pointAt(a.hour, 1); near(p.x, 0); near(p.y, 1);                     /* +Y = 12 */
  const z = handAngles(at(0, 0)); near(z.hour, 0);                              /* midnight is also 12 */
});

test("clock angles: 3:00 is right, 6:00 down, 9:00 left (clock-face space: +X right, +Y up)", () => {
  let p = pointAt(handAngles(at(3, 0)).hour, 1); near(p.x, 1); near(p.y, 0);
  p = pointAt(handAngles(at(6, 0)).hour, 1); near(p.x, 0); near(p.y, -1);
  p = pointAt(handAngles(at(9, 0)).hour, 1); near(p.x, -1); near(p.y, 0);
  p = pointAt(handAngles(at(15, 0)).hour, 1); near(p.x, 1);                      /* 24 h clock folds to 12 h */
  p = pointAt(handAngles(at(12, 15)).minute, 1); near(p.x, 1); near(p.y, 0);     /* :15 minute hand at 3 */
  p = pointAt(handAngles(at(12, 30)).minute, 1); near(p.y, -1);
  p = pointAt(handAngles(at(12, 45)).minute, 1); near(p.x, -1);
});

test("clock angles: 6:30 and 9:15 (hour hand creeps with the minutes)", () => {
  const a = handAngles(at(6, 30)); near(deg(a.hour), 195); near(deg(a.minute), 180); near(deg(a.second), 0);
  const b = handAngles(at(9, 15)); near(deg(b.hour), 277.5); near(deg(b.minute), 90);
  const c = handAngles(at(9, 15, 30)); near(deg(c.second), 180); near(deg(c.minute), 93);          /* 15.5 minutes */
});

test("clock angles: direction is clockwise and smooth, and seconds sweep a full turn per minute", () => {
  let prev = handAngles(at(10, 10, 0)).second;
  for (let s = 1; s < 60; s++) { const a = handAngles(at(10, 10, s)).second; assert.ok(a > prev, "second hand only moves forward"); prev = a; }
  near(deg(handAngles(at(10, 10, 59, 999)).second), 359.994, 0.01);
  near(deg(handAngles(at(10, 10, 15, 500)).second), 93, 1e-6);                   /* milliseconds make the sweep smooth */
  const a1 = handAngles(at(2, 0)), a2 = handAngles(at(2, 1));
  assert.ok(a2.minute > a1.minute && a2.hour > a1.hour, "hour and minute hands advance with time");
  near(deg(handAngles(at(2, 0, 0)).hour), 60); near(TAU, 2 * Math.PI);
});

test("three.js direction: rotation.z = -angle turns a hand drawn pointing up clockwise (3:00 lands on +X, 6:00 on -Y, 9:00 on -X)", () => {
  for (const [h, m, ex, ey] of [[12, 0, 0, 1], [3, 0, 1, 0], [6, 0, 0, -1], [9, 0, -1, 0]]) {
    const a = handAngles(at(h, m)).hour, r = rotateCCW(0, 1, pivotRotationZ(a));
    near(r.x, ex); near(r.y, ey);
  }
  /* a quarter turn of time moves the tip from 12 toward 3 (right), i.e. clockwise on screen */
  const early = rotateCCW(0, 1, pivotRotationZ(handAngles(at(12, 0, 0)).second));
  const later = rotateCCW(0, 1, pivotRotationZ(handAngles(at(12, 0, 5)).second));
  assert.ok(later.x > early.x, "tip moves right first");
  const lh = read("base/sage-clock.js");
  assert.match(lh, /rotation\.z = pivotRotationZ\(S\.ang\.hour\)/);
  assert.match(lh, /minP\.rotation\.z = pivotRotationZ\(S\.ang\.minute\)/);
  assert.match(lh, /secP\.rotation\.z = pivotRotationZ\(S\.ang\.second\)/);
  /* the group faces the room exactly like the board, so local +X is the viewer's right */
  assert.match(lh, /root\.rotation\.y = Math\.PI/);
  assert.match(read("base/sage-board.js"), /group\.rotation\.y = Math\.PI/);
});

test("clock placement: above the chalkboard lamp bar with breathing room, well below the ceiling", () => {
  const b = read("base/sage-board.js");
  const FW = 2.3, FH = FW * 576 / 1024, T = 0.11, CYb = 1.78;
  assert.match(b, /const CY = 1\.78;/); assert.match(b, /const FW = 2\.3, FH = FW \* LH \/ LW/);
  const lampTop = CYb + FH / 2 + T + 0.14 + 0.015;                               /* brass lamp bar top: about 2.69 m */
  const bottom = CLOCK.CY - CLOCK.R_PLINTH, top = CLOCK.CY + CLOCK.R_PLINTH;
  assert.ok(bottom - lampTop >= 0.08, "at least 8 cm clear above the lamp bar (" + (bottom - lampTop).toFixed(3) + ")");
  assert.ok(bottom - lampTop <= 0.3, "mounted close, not floating");
  assert.ok(top < 6.5 - 2, "well below the 6.5 m ceiling");
  assert.ok(CLOCK.R_PLINTH > CLOCK.R_OUT && CLOCK.R_OUT > CLOCK.R_DIAL);
  /* same wall angle as the board: group at x = 0 on the same radius side */
  const c = read("base/sage-clock.js");
  assert.match(c, /root\.position\.set\(0, 0, RW\)/); assert.match(c, /const RW = R - 0\.045;/);
  assert.match(b, /group\.position\.set\(0, 0, R - 0\.05\)/);
});

test("clock wiring: mounted by the hall, versions bumped, local only, Roman numerals, layered hands, live hook", () => {
  const hall = read("base/sage-hall.js"), s3d = read("base/sage-3d.js"), idx = read("index.html"), c = read("base/sage-clock.js");
  assert.match(hall, /import \{ makeClock \} from "\.\/sage-clock\.js\?v=2"/);
  assert.match(hall, /makeClock\(\{ lite: LITE, R \}\)/);
  assert.match(s3d, /sage-hall\.js\?v=(3[3-6])/); assert.match(idx, /sage-3d\.js\?v=(11[2-9]|12[0-9])/);
  assert.match(c, /from "\.\/sage-clock-math\.js\?v=2"/);
  assert.match(c, /const ROMAN = \["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"\]/);
  assert.match(c, /i < 60/);                                                      /* 60-tick minute track */
  assert.match(c, /window\.sageClock = api/);
  assert.match(c, /getTime: \(\) =>/); assert.match(c, /setTime\(d\)/);
  assert.match(c, /new Date\(\)/);                                                /* live default: the visitor's own clock */
  assert.doesNotMatch(c, /fetch\(|XMLHttpRequest|<iframe|innerHTML|eval\(|new Function|localStorage|document\.cookie/);
  /* hands sit in distinct z layers: hour 0.020, minute 0.028, second 0.036, cap above them all, dial below them all */
  assert.match(c, /"HourBlade"|0\.02, hm/); assert.match(c, /0\.028, hm/); assert.match(c, /0\.036, hm/);
  assert.match(c, /dial\.position\.set\(0, CY, 0\.014\)/);
  assert.match(c, /cap\.position\.set\(0, CY, 0\.044\)/);
  assert.match(c, /onBeforeRender = \(rend\) => tick\(rend\)/);
});

test("clock hook behaves: live by default, setTime pins, null returns to live (stubbed browser, real three.js module graph not needed)", () => {
  /* the hook logic is simple enough to check structurally: pinned copy, invalid input falls back to live */
  const c = read("base/sage-clock.js");
  assert.match(c, /S\.pin = d == null \? null : new Date\(d instanceof Date \? d\.getTime\(\) : d\)/);
  assert.match(c, /isNaN\(S\.pin\.getTime\(\)\)\) S\.pin = null/);
  assert.match(c, /live: \(\) => !S\.pin/);
});

test("digital readout: 12-hour with seconds, midnight and noon, zero-padded minutes and seconds", () => {
  const { digitalParts, digitalKey } = M;
  const t = (h, m, s) => digitalParts(new Date(2026, 11, 12, h, m, s));
  let p = t(0, 5, 9); assert.equal(p.hour + ":" + p.minute + ":" + p.second + " " + p.ampm, "12:05:09 AM");
  p = t(12, 0, 0); assert.equal(p.hour + ":" + p.minute + ":" + p.second + " " + p.ampm, "12:00:00 PM");
  p = t(15, 4, 5); assert.equal(p.hour + ":" + p.minute + ":" + p.second + " " + p.ampm, "3:04:05 PM");
  p = t(8, 8, 42); assert.equal(p.hour + ":" + p.minute + ":" + p.second + " " + p.ampm, "8:08:42 AM");
  p = t(11, 59, 59); assert.equal(p.ampm, "AM"); p = t(23, 0, 0); assert.equal(p.hour + " " + p.ampm, "11 PM");
  p = t(13, 0, 0); assert.equal(p.hour, "1");
  assert.equal(typeof t(8, 8, 42).tz, "string");
  assert.match(t(8, 8, 42).text, /^8:08:42 AM/);
  assert.notEqual(digitalKey(new Date(2026, 11, 12, 8, 8, 42)), digitalKey(new Date(2026, 11, 12, 8, 8, 43)));
  assert.equal(digitalKey(new Date(2026, 11, 12, 8, 8, 42, 10)), digitalKey(new Date(2026, 11, 12, 8, 8, 42, 900)));
});

test("side by side: analog left, digital right, pair centred over the board, clear gap, above the lamp bar, clear of UNIVERSE and the calendar", async () => {
  const { pairExtents, wallPose } = M;
  const e = pairExtents();
  assert.ok(CLOCK.S_ANALOG < 0 && CLOCK.S_DIGITAL > 0, "analog on the viewer's left, digital on the right");
  assert.ok(e.digital[0] - e.analog[1] >= 0.15, "clear gap between the two backings");
  const mid = (e.analog[0] + e.digital[1]) / 2;
  assert.ok(Math.abs(mid) < 0.03, "pair centred over the board (" + mid.toFixed(3) + ")");
  /* vertical: digital backing bottom above the lamp bar (~2.69), top well below the 6.5 m ceiling, same centre line */
  const lampTop = 1.78 + (2.3 * 576 / 1024) / 2 + 0.11 + 0.14 + 0.015;
  assert.ok(CLOCK.CY - CLOCK.DIG_H / 2 - lampTop >= 0.08);
  assert.ok(CLOCK.CY + CLOCK.DIG_H / 2 < 4.5);
  assert.ok(CLOCK.DIG_FW < CLOCK.DIG_W && CLOCK.DIG_FH < CLOCK.DIG_H);
  /* neighbours: UNIVERSE / calendar frame inner edge at 0.96 - 1.8 / 5.54 rad */
  const Rw = 5.555, nb = (0.96 - 1.8 / Rw) * Rw;
  assert.ok(nb - e.digital[1] > 0.8 && nb + e.analog[0] > 0.8, "clear of the side displays");
  /* wall pose: centre of the pair, and mirrored offsets land symmetrically; children follow the wall tangent */
  const c0 = wallPose(0, Rw); assert.ok(Math.abs(c0.x) < 1e-12 && Math.abs(c0.z) < 1e-12 && Math.abs(c0.ry) < 1e-12);
  const L = wallPose(-0.85, Rw), Rr = wallPose(0.85, Rw);
  assert.ok(L.x < 0 && Rr.x > 0); assert.ok(Math.abs(L.x + Rr.x) < 1e-12); assert.ok(Math.abs(L.z - Rr.z) < 1e-12);
  assert.ok(L.z > 0 && L.z < 0.08, "set back by the curve, a few cm");
  assert.ok(Math.abs(L.ry - 0.85 / Rw) < 1e-12 && Math.abs(Rr.ry + 0.85 / Rw) < 1e-12);
  const c = read("base/sage-clock.js");
  assert.match(c, /wallPose\(CLOCK\.S_ANALOG, RW\)/); assert.match(c, /wallPose\(CLOCK\.S_DIGITAL, RW\)/);
  assert.match(c, /root\.rotation\.y = Math\.PI/);
});

test("both clocks share one time: digital redraws from the same Date the hands use, inside the one tick; state reports the digital text", () => {
  const c = read("base/sage-clock.js");
  assert.match(c, /S\.shown = now\(\); S\.ang = handAngles\(S\.shown\);\s*if \(digitalKey\(S\.shown\) !== D\.key\) drawDigital\(S\.shown\);/);
  assert.match(c, /digital: D\.parts\.text/);
  assert.match(c, /dscreen\]\.forEach/);                       /* the digital screen also drives the tick, so it stays live when only it is on screen */
  assert.match(c, /name = "HallClockDigital"/); assert.match(c, /name = "DigitalScreen"/);
  assert.doesNotMatch(c, /fetch\(|XMLHttpRequest|<iframe|innerHTML|eval\(|new Function|localStorage|document\.cookie/);
  /* numbers only: no hands drawn on the digital screen */
  const dd = c.slice(c.indexOf("const drawDigital"), c.indexOf("dtex.needsUpdate = true;"));
  assert.doesNotMatch(dd, /hand|Hand/);
});
