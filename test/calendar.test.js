"use strict";
/* Kingdom Calendar (base/sage-calendar.js): wiring, guest-safety and the pure date helpers. The rendering check is a headless-browser pass (see the PR notes). */
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("the hall mounts the calendar beside the board, and the page loads its stylesheet", () => {
  const hall = read("base/sage-hall.js"), s3d = read("base/sage-3d.js"), idx = read("index.html");
  assert.match(hall, /import \{ makeCalendar \} from "\.\/sage-calendar\.js\?v=\d+"/);
  assert.match(hall, /makeCalendar\(\{ lite: LITE, R \}\)/);
  assert.match(hall, /hall\.userData\.calendar = /);
  assert.match(s3d, /cal\.hits/);
  assert.match(idx, /href="\/base\/sage-calendar\.css\?v=\d+"/);
  assert.ok(existsSync(join(root, "base/sage-calendar-grid.js")));
});

test("the calendar is CSP-safe and guest-safe: no network, no innerHTML, no storage, no external hosts", () => {
  for (const f of ["base/sage-calendar.js", "base/sage-calendar-grid.js"]) {
    const t = read(f);
    assert.doesNotMatch(t, /https?:\/\//, f);
    assert.doesNotMatch(t, /innerHTML|insertAdjacentHTML|eval\(|new Function|fetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie/, f);
  }
  const css = read("base/sage-calendar.css");
  assert.doesNotMatch(css, /url\(|@import|https?:/);
  const m = read("base/sage-calendar.js");
  assert.match(m, /KINGDOM CALENDAR/);
  assert.match(m, /behind paid-member login/);
  assert.match(m, /window\.sageCalendar = api/);
});

test("it hangs on the wall clear of the Writing Wall and the Paragon cases", async () => {
  const th = Number((read("base/sage-calendar.js").match(/export const CAL_TH = ([\d.]+)/) || [])[1]);
  assert.ok(th > 0);
  const R = 5.55, half = 0.98 / 2 + 0.09;                     /* calendar half width incl. frame */
  const boardHalf = (2.3 + 0.22 + 0.1) / 2;                   /* Writing Wall frame + ledge half width (sage-board.js) */
  const arcToBoard = (2 * Math.PI - th) * R;                  /* wall distance, calendar centre to the board's centre line */
  assert.ok(arcToBoard - half - boardHalf > 0.5, "at least half a metre between the calendar frame and the board ledge, got " + (arcToBoard - half - boardHalf).toFixed(2));
  const paragonD = 4.5;                                       /* sage-shelves.js: D: case th = PI + 1.36, W 1.42 */
  const dEnd = paragonD + (1.42 / 2 + 0.07) / 5.45;
  assert.ok((th - dEnd) * R - half > 2, "well clear of the Paragon D: case");
  const lo = th - half / R;                                   /* lies between the D: case and the board on the wall circle */
  assert.ok(lo > dEnd && th + half / R < 2 * Math.PI - boardHalf / R);
});

test("month grids: always six weeks, Sunday first, today flagged once", async () => {
  const { monthGrid, addMonths, dayKey, MONTHS, DOW } = await import(join(root, "base/sage-calendar-grid.js"));
  assert.equal(DOW[0], "Sun"); assert.equal(MONTHS.length, 12);
  const dec = monthGrid(2026, 11, new Date(2026, 11, 11));
  assert.equal(dec.cells.length, 42); assert.equal(dec.name, "December");
  assert.equal(dec.cells[2].day, 1); assert.equal(dec.cells[2].inMonth, true);      /* Tue Dec 1 2026 */
  assert.equal(dec.cells[0].inMonth, false); assert.equal(dec.cells[0].day, 29);    /* Sun Nov 29 */
  assert.equal(dec.cells.filter((c) => c.inMonth).length, 31);
  assert.deepEqual(dec.cells.filter((c) => c.today).map((c) => c.key), ["2026-12-11"]);
  assert.equal(dec.cells.filter((c) => c.today)[0].day, 11);
  const feb = monthGrid(2028, 1, new Date(2026, 11, 11));                           /* leap year */
  assert.equal(feb.cells.filter((c) => c.inMonth).length, 29); assert.equal(feb.cells.filter((c) => c.today).length, 0);
  assert.deepEqual(addMonths(2026, 11, 1), { year: 2027, month: 0 });
  assert.deepEqual(addMonths(2026, 0, -1), { year: 2025, month: 11 });
  assert.deepEqual(addMonths(1970, 0, -5), { year: 1970, month: 0 });
  assert.equal(dayKey(new Date(2026, 0, 5)), "2026-01-05");
});
