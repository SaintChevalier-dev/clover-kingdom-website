/* AGENTIC CALENDAR data helpers (pure: no DOM, no three.js, no network), so node can test them.
   The public wall calendar shows the real month from the visitor's own clock. It invents NO events: until a live feed is connected
   (window.sageCalendar.setEvents(list) or a "ckw:calendar" event) the schedule panel says so plainly. Everything a feed hands in is
   cleaned here first: fixed field names, plain text only, length clamps, real dates only. */
export const MONTHS = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
export const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const DAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MAX_EVENTS = 200;

/* The public lanes: names and jobs only, no status claims. Wizard King, Saint Chevalier and Sage carry their Dec 12 wording. */
export const LANES = Object.freeze([
  ["Wizard King", "The collective's leader"],
  ["Saint Chevalier", "Standards & Twin Flame alignment"],
  ["Sage", "Teacher, Scribe & Essence Tracker"],
  ["Valhalla", "Roadmap Generator"],
  ["Painter", "Looks and cards"],
  ["Healer", "Coherence & Audit"]
]);

export const pad2 = (n) => String(n).padStart(2, "0");
export const dateKey = (y, m, d) => y + "-" + pad2(m + 1) + "-" + pad2(d);
export const keyOf = (dt) => dateKey(dt.getFullYear(), dt.getMonth(), dt.getDate());

/* 6 weeks x 7 days, Sunday first, always 42 cells so the wall display never changes shape. m is 0-11. */
export function monthGrid(y, m) {
  const first = new Date(y, m, 1), lead = first.getDay(), cells = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(y, m, 1 - lead + i);
    cells.push({ y: dt.getFullYear(), m: dt.getMonth(), d: dt.getDate(), inMonth: dt.getMonth() === m, key: keyOf(dt), dow: dt.getDay() });
  }
  return cells;
}

const plain = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/* Accepts [{date:"2026-12-14", time:"09:30"?, title, lane?}]; returns only the clean, real-dated ones, sorted. */
export function cleanEvents(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const e of list) {
    if (out.length >= MAX_EVENTS) break;
    if (!e || typeof e !== "object") continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(e.date || ""));
    if (!m) continue;
    const y = +m[1], mo = +m[2] - 1, d = +m[3], dt = new Date(y, mo, d);
    if (y < 2000 || y > 2100 || dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) continue;
    const title = plain(e.title, 44);
    if (!title) continue;
    const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(e.time || ""));
    out.push({ date: m[0], time: tm ? tm[0] : "", title, lane: plain(e.lane, 22), vis: e.vis === "member" ? "member" : "public" });
  }
  out.sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : a.date + a.time > b.date + b.time ? 1 : 0));
  return out;
}

/* the next n events on or after todayKey */
export const upcoming = (events, todayKey, n) => events.filter((e) => e.date >= todayKey).slice(0, n);
export const eventDays = (events) => { const s = new Set(); events.forEach((e) => s.add(e.date)); return s; };

/* LOCAL REVIEW ONLY (?calendarPreview=1): clearly labelled sample rows relative to today, never shown on the live site by default. */
export function previewEvents(now) {
  const k = (n) => keyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  return [
    { date: k(0), time: "09:00", title: "Sample run A", lane: "Sample lane" },
    { date: k(2), time: "14:30", title: "Sample run B", lane: "Sample lane" },
    { date: k(5), title: "Sample milestone C", lane: "Sample lane" }
  ];
}

/* LIVE FEED (Dec 12): posts from auth.cloverkingdom.net /api/calendar/posts -> wall rows. "10:17 AM CT" / "14:30" -> "10:17" / "14:30";
   the kind becomes the lane label. Still goes through cleanEvents (plain text, clamps, real dates). */
export const KIND_LABEL = Object.freeze({ activity: "Activity", quest: "Main Quest", milestone: "Milestone", update: "Update", announcement: "Announcement", event: "Event", drop: "Drop" });
/* Dec 13 (t4290u): the kinds the owner picks from when scheduling; the older three stay readable on old posts */
export const SCHEDULE_KINDS = Object.freeze(["activity", "quest", "milestone", "update"]);
/* the day an activity sits on: event_date (migration 0012), else the day it was posted */
export const dayOf = (p) => (p && (p.event_date || p.post_date)) || "";
export function to24h(s) {
  const t = String(s == null ? "" : s).trim();
  let m = /^([01]?\d|2[0-3]):([0-5]\d)(?!\s*[ap]\.?m)/i.exec(t);
  if (m) return pad2(+m[1]) + ":" + m[2];
  m = /^(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\.?/i.exec(t);
  if (!m) return "";
  let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12;
  return pad2(h) + ":" + (m[2] || "00");
}
export function postsToEvents(posts) {
  if (!Array.isArray(posts)) return [];
  return cleanEvents(posts.filter((p) => p && typeof p === "object" && !p.archived).map((p) => ({ date: dayOf(p), time: to24h(p.event_time || p.post_time), title: p.title, lane: KIND_LABEL[p.kind] || "Post", vis: p.visibility === "member" ? "member" : "public" })));
}
/* the n most recent events before todayKey, newest first (the wall shows these when nothing is upcoming) */
export const recent = (events, todayKey, n) => events.filter((e) => e.date < todayKey).slice(-n).reverse();
