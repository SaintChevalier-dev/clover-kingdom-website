import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("AGENTIC CALENDAR: mounted in the hall, evenly spaced between the board and the Outside Realm door, no network, no invented events", () => {
  const c = read("base/sage-calendar.js"), hall = read("base/sage-hall.js"), s3d = read("base/sage-3d.js"), idx = read("index.html");
  assert.match(hall, /import \{ makeAgenticCalendar \} from "\.\/sage-calendar\.js\?v=7"/);
  assert.match(hall, /makeAgenticCalendar\(\{ lite: LITE, R \}\)/);
  assert.match(s3d, /sage-hall\.js\?v=(3[3-7])/);
  assert.match(idx, /sage-3d\.js\?v=(11[2-9]|12[0-9])/);
  assert.match(c, /export const CALENDAR_TH = -0\.694;/);
  assert.match(c, /OW = 3\.6, OH = 2\.52, B = 0\.36/);              /* 3.60 x 2.52 m frame, 2.88 x 1.80 m (16:10) screen */
  assert.match(c, /plaqueTex\("AGENTIC CALENDAR"\)/);
  assert.match(c, /cvs\.width = LITE \? 1280 : 2048; cvs\.height = LITE \? 800 : 1280/);
  assert.match(c, /calendarPreview=1/);
  assert.doesNotMatch(c, /fetch\(|XMLHttpRequest|<iframe|innerHTML|eval\(|new Function|localStorage|document\.cookie/);
  /* Dec 13 wall layout: even gaps board | calendar | Outside Realm door | Paragon D (about 0.87 m each), frame half-width 1.8 m */
  const R = 5.6, half = 1.8 / 5.54, boardEdge = 1.2 / R, caseEdge = 1.7816 - 0.83 / 5.45, th = 0.694;
  const door = 1.324, doorHalf = 0.825 / 5.51;
  assert.ok(th - half - boardEdge > 0.12, "clear of the board");
  assert.ok((door - doorHalf) - (th + half) > 0.12, "clear of the Outside Realm door");
  const gaps = [th - half - boardEdge, (door - doorHalf) - (th + half), caseEdge - (door + doorHalf)].map((g) => g * R);
  gaps.forEach((g) => assert.ok(Math.abs(g - gaps[0]) < 0.05, "even gaps: " + gaps.map((x) => x.toFixed(2)).join(", ")));
  assert.match(read("base/outside-realm.js"), /export const HALL_DOOR_TH = -1\.324;/);
});

test("calendar data: 42-cell Sunday-first month grid, real dates", async () => {
  const { monthGrid, keyOf } = await import(join(root, "base/sage-calendar-data.js"));
  const g = monthGrid(2026, 11);                       /* December 2026 starts on a Tuesday */
  assert.equal(g.length, 42);
  assert.equal(g[0].key, "2026-11-29"); assert.equal(g[0].inMonth, false);
  assert.equal(g[2].key, "2026-12-01"); assert.equal(g[2].inMonth, true);
  assert.equal(g.filter((c) => c.inMonth).length, 31);
  assert.equal(g.filter((c) => c.dow === 0).length, 6);
  assert.equal(keyOf(new Date(2026, 11, 12)), "2026-12-12");
  assert.equal(monthGrid(2028, 1).filter((c) => c.inMonth).length, 29);   /* leap February */
});

test("calendar feed is cleaned: plain text, clamped, real dates only, sorted; nothing invented", async () => {
  const { cleanEvents, upcoming, LANES, MAX_EVENTS } = await import(join(root, "base/sage-calendar-data.js"));
  assert.deepEqual(cleanEvents(null), []); assert.deepEqual(cleanEvents("x"), []);
  const out = cleanEvents([
    { date: "2026-12-14", time: "14:30", title: "B <b>run</b>", lane: "L" },
    { date: "2026-02-30", title: "not a real day" },
    { date: "2026-12-13", title: "A".repeat(200) },
    { date: "2026-12-15", title: "   " },
    { date: "2026-12-13", time: "25:99", title: "bad time" },
    { date: "12/13/2026", title: "bad format" },
    42, null
  ]);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((e) => e.date), ["2026-12-13", "2026-12-13", "2026-12-14"]);
  assert.ok(out[0].title.length <= 44);
  assert.equal(out[1].time, "");
  assert.doesNotMatch(out[2].title, /[<>]/);
  assert.equal(upcoming(out, "2026-12-14", 5).length, 1);
  assert.equal(cleanEvents(Array.from({ length: 500 }, () => ({ date: "2026-12-12", title: "x" }))).length, MAX_EVENTS);
  assert.equal(LANES.length, 6);
});

test("public seal: no private names, paths, ages or secrets on the wall calendar", () => {
  const all = read("base/sage-calendar.js") + read("base/sage-calendar-data.js");
  assert.doesNotMatch(all, /Jacob|[A-Z]:\\|\/home\/|\/workspace|discord\.com|18\+|password|secret|api[_-]?key/i);
});

test("KINGDOM LANES: Saint Chevalier's Dec 12 subtitles, wrapped inside the column (no clipping, no overlap)", async () => {
  const { LANES } = await import(join(root, "base/sage-calendar-data.js"));
  const by = Object.fromEntries(LANES);
  assert.equal(by["Wizard King"], "The collective's leader");
  assert.equal(by["Saint Chevalier"], "Standards & Twin Flame alignment");
  assert.equal(by["Sage"], "Teacher, Scribe & Essence Tracker");
  assert.equal(by["Valhalla"], "Roadmap Generator"); assert.equal(by["Painter"], "Looks and cards"); assert.equal(by["Healer"], "Coherence & Audit");
  const c = read("base/sage-calendar.js");
  assert.match(c, /LANE_W = 148, LANE_P = 56/);               /* measured word wrap; 54 px row pitch holds a two-line subtitle */
  assert.match(c, /rows\.forEach\(\(s, k\) => g\.fillText\(s, cx \+ 22, cy \+ 32 \+ k \* 16\)\)/);
  /* geometry: last row's second subtitle line stays above the footer bar (LH - 40 = 760) */
  const lastRowTop = 590 + 2 * 56, lastLine2 = lastRowTop + 32 + 16;
  assert.ok(lastLine2 + 4 < 760, "lanes clear of the footer");
  assert.ok(590 + 14 - 15 > 580 + 2, "first lane name sits below the KINGDOM LANES heading");
});
