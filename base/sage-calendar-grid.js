/* Pure date helpers for the hall calendar (no DOM, no three.js), so node tests can import them.
   A month is always six weeks of seven days, Sunday first, so the wall face and the panel keep one steady shape.
   Dates come from the visitor's own clock; nothing here reads or stores anything about a person. */
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MIN_YEAR = 1970, MAX_YEAR = 2100;

/* month is 0-11. Moves by delta months and clamps to the years the calendar shows. */
export function addMonths(year, month, delta) {
  let n = year * 12 + month + (Number(delta) || 0);
  const lo = MIN_YEAR * 12, hi = MAX_YEAR * 12 + 11;
  if (n < lo) n = lo; if (n > hi) n = hi;
  return { year: Math.floor(n / 12), month: n % 12 };
}

/* The date key "YYYY-MM-DD" for a Date in the visitor's local time. */
export function dayKey(d) {
  const p = (n) => (n < 10 ? "0" : "") + n;
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

/* The grid for one month: { name, year, month, cells[42] } where each cell is { day, inMonth, today, dow, key }. */
export function monthGrid(year, month, today) {
  const t = today instanceof Date ? today : new Date();
  const first = new Date(year, month, 1);
  const lead = first.getDay();
  const start = new Date(year, month, 1 - lead);
  const tk = dayKey(t), cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dayKey(d);
    cells.push({ day: d.getDate(), inMonth: d.getMonth() === month && d.getFullYear() === year, today: key === tk, dow: d.getDay(), key });
  }
  return { name: MONTHS[month], year, month, cells };
}
