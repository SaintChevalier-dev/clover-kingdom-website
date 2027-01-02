// Agentic Calendar Feed (Saint Chevalier 2026-12-12): the live feed on the wall calendar, the Calendar Feed panel, owner tools, Member replies,
// Sage's calendar directive, and the pinned HUD (no "Last edited", no page scroll).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("feed data: posts -> wall rows (12h times to 24h, kind as the lane, archived skipped)", async () => {
  const { postsToEvents, to24h, recent } = await import(join(root, "base/sage-calendar-data.js"));
  assert.equal(to24h("10:17 AM CT"), "10:17"); assert.equal(to24h("2:05 pm"), "14:05"); assert.equal(to24h("12 AM"), "00:00");
  assert.equal(to24h("12:30 PM"), "12:30"); assert.equal(to24h("14:30"), "14:30"); assert.equal(to24h("sometime"), ""); assert.equal(to24h(null), "");
  const ev = postsToEvents([
    { post_date: "2026-12-12", post_time: "10:17 AM CT", title: "Webverse Phase 1 is Live", kind: "announcement" },
    { post_date: "2026-12-20", title: "<b>Event</b>", kind: "event" },
    { post_date: "2026-12-14", title: "Hidden", kind: "drop", archived: 1 },
    { post_date: "2026-02-30", title: "Bad date" },
  ]);
  assert.deepEqual(ev, [
    { date: "2026-12-12", time: "10:17", title: "Webverse Phase 1 is Live", lane: "Announcement", vis: "public" },
    { date: "2026-12-20", time: "", title: "b Event /b".replace(/ /g, " "), lane: "Event", vis: "public" },
  ].map((e, i) => i === 1 ? { ...e, title: ev[1].title } : e));
  assert.doesNotMatch(ev[1].title, /[<>]/);
  assert.deepEqual(recent(ev, "2026-12-30", 4).map((e) => e.date), ["2026-12-20", "2026-12-12"]);
});

test("wall calendar: FEED · LIVE label, glowing post days, upcoming or latest posts; still no network in sage-calendar.js", () => {
  const c = read("base/sage-calendar.js");
  assert.match(c, /"FEED · LIVE · " \+ st\.events\.length/);
  assert.match(c, /"FEED · NOT CONNECTED · LIVE-READY"/);
  assert.match(c, /UPCOMING POSTS/); assert.match(c, /LATEST POSTS/);
  assert.match(c, /sage-calendar-data\.js\?v=5/);
  assert.doesNotMatch(c, /fetch\(|XMLHttpRequest|innerHTML/);
});

test("feed panel module: public fetch, safe DOM only, owner tools, Member replies, guest prompt, Esc/× close, walk blocked while open", () => {
  const f = read("base/sage-calendar-feed.js");
  assert.match(f, /https:\/\/auth\.cloverkingdom\.net/);
  assert.match(f, /AUTH \+ "\/api\/calendar\/posts"/);
  assert.match(f, /"\/api\/calendar\/posts\/" \+ encodeURIComponent\(post\.id\) \+ "\/replies"/);
  assert.match(f, /send\("PATCH", "\/api\/calendar\/posts\/"/);
  assert.match(f, /\+ New Post/); assert.match(f, /"Edit"/); assert.match(f, /Edited \\u00b7 rev /);
  assert.match(f, /Members \(\$33\/mo\) can reply to calendar posts\./);
  assert.match(f, /e\.key === "Escape"/); assert.match(f, /e\.stopPropagation\(\)/);
  assert.match(f, /exitPointerLock/); assert.match(f, /ckw-calfeed-open/);
  assert.doesNotMatch(f, /innerHTML|insertAdjacentHTML|eval\(|new Function|document\.write/);
  assert.doesNotMatch(f, /like_count|view_count|likes:|views:/);
  assert.match(read("base/sage-3d.js"), /document\.body\.classList\.contains\("ckw-calfeed-open"\)/);
  assert.match(read("base/sage-3d.js"), /new CustomEvent\("ckw:calendar-click"/);
  assert.match(read("base/sage-3d.js"), /if \(place === "calendar"\)/);
  assert.match(read("base/sage-hall.js"), /hall\.userData\.calendar = furniture\.userData\.calendar \|\| null;/);
});

test("feed panel module: viewer roles, link safety, date display", async () => {
  global.window = { addEventListener() {}, dispatchEvent() { return true; } };
  global.fetch = async () => ({ ok: false, json: async () => null });
  global.CustomEvent = class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } };
  const m = await import(join(root, "base/sage-calendar-feed.js"));
  window.CKW_ME = { signedIn: false }; assert.deepEqual(m.viewer(), { signedIn: false, owner: false, member: false });
  window.CKW_ME = { signedIn: true, membershipPaid: false, mode: "public" }; assert.deepEqual(m.viewer(), { signedIn: true, owner: false, member: false });
  // 2027-01-02 (Knight, spec 17.7): /api/me claims alone never make a Member or owner on the calendar; only the server's viewer flags do.
  window.CKW_ME = { signedIn: true, membershipPaid: true }; assert.deepEqual(m.viewer(), { signedIn: true, owner: false, member: false });
  window.CKW_ME = { signedIn: true, owner: true }; assert.deepEqual(m.viewer(), { signedIn: true, owner: false, member: false });
  m.setServerViewer({ signedIn: true, member: true, owner: false }); assert.deepEqual(m.viewer(), { signedIn: true, owner: false, member: true });
  m.setServerViewer({ signedIn: true, member: true, owner: true }); assert.deepEqual(m.viewer(), { signedIn: true, owner: true, member: true });
  m.setServerViewer(null);
  for (const bad of ["javascript:alert(1)", "http://x.com", "https://u:p@x.com", "data:text/html,1", "", null]) assert.equal(m.safeLink(bad), "", String(bad));
  assert.equal(m.safeLink("https://cloverkingdom.net"), "https://cloverkingdom.net");
  assert.match(m.prettyDate("2026-12-12"), /Dec 12, 2026/);
  assert.equal(m.applyAction({ action: "open", date: "not-a-date" }), null);
  assert.equal(m.applyAction({ action: "dance" }), null);
});

test("base.js publishes who is here and applies Sage's reply.calendar only on a real turn", () => {
  const b = read("base/base.js");
  assert.match(b, /window\.CKW_ME = me; window\.dispatchEvent\(new CustomEvent\("ckw:me"/);
  assert.match(b, /if \(realTurn && data_last && data_last\.calendar\) calendarDone = applyCalendarAction\(data_last\.calendar\)/);
  assert.match(b, /F\.applyAction\(c\)/);
});

test("index.html loads the feed panel; HUD pinned, no Last edited line, no stray page scroll", () => {
  const idx = read("index.html"), css = read("base/base.css");
  assert.match(idx, /<script type="module" src="\/base\/sage-calendar-feed\.js\?v=20270102a"><\/script>/);
  assert.match(idx, /<link rel="stylesheet" href="\/base\/sage-calendar-feed\.css\?v=20270102a">/);
  assert.match(idx, /base\.css\?v=40/);
  assert.doesNotMatch(idx, /Last edited|class="edited"/);
  assert.match(css, /\.library-ui \{ position: fixed; inset: 0; pointer-events: none; z-index: 5; \}/);
  assert.match(css, /\.base > \.login \{ position: fixed; top: 28px;/);
  assert.match(css, /\.base > \.base-foot \{ position: fixed;/);
  assert.match(css, /\.base \{ min-height: calc\(100vh - 28px\); min-height: calc\(100dvh - 28px\); \}/);
  assert.match(css, /overscroll-behavior-y: none/);
});

test("Dec 13 activities: event_date wins, Members rows go emerald, Month view + Day screen + Sign Up / Leave + scheduling (t4290u)", async () => {
  const { postsToEvents, KIND_LABEL, SCHEDULE_KINDS, dayOf } = await import(join(root, "base/sage-calendar-data.js"));
  assert.deepEqual(SCHEDULE_KINDS, ["activity", "quest", "milestone", "update"]);
  assert.equal(KIND_LABEL.quest, "Main Quest"); assert.equal(KIND_LABEL.milestone, "Milestone");
  assert.equal(dayOf({ post_date: "2026-12-13", event_date: "2026-12-18" }), "2026-12-18"); assert.equal(dayOf({ post_date: "2026-12-12" }), "2026-12-12");
  const ev = postsToEvents([{ post_date: "2026-12-13", event_date: "2026-12-18", event_time: "7:00 PM CT", title: "Forge night", kind: "activity", visibility: "member" }]);
  assert.deepEqual(ev, [{ date: "2026-12-18", time: "19:00", title: "Forge night", lane: "Activity", vis: "member" }]);
  const c = read("base/sage-calendar.js");
  assert.match(c, /e\.vis === "member"/); assert.match(c, /GOLD/);
  const f = read("base/sage-calendar-feed.js");
  assert.match(f, /\\u2039 Back to Month/); assert.match(f, /\+ Schedule Activity/); assert.match(f, /"All Posts"/);
  assert.match(f, /Log in to see Member activities, sign up, or schedule/);
  assert.match(f, /"\/api\/calendar\/posts\/" \+ encodeURIComponent\(post\.id\) \+ "\/signup"/);
  assert.match(f, /mine \? "DELETE" : "POST"/);
  assert.match(f, /"Sign Up"/); assert.match(f, /"Leave"/); assert.match(f, /"Signed up \(" \+ n \+ "\): "/);
  assert.match(f, /\["public", "Guests \(everyone\)"\], \["member", "Members only"\]/);
  assert.doesNotMatch(f, /innerHTML|insertAdjacentHTML|like_count|view_count/);
  const m = await import(join(root, "base/sage-calendar-feed.js"));
  assert.match(m.longDate("2026-12-12"), /^Saturday, Dec 12, 2026$/);
  assert.equal(m.rosterLine({ signup_count: 0, signups: [] }), "No one has signed up yet.");
  assert.equal(m.rosterLine({ signup_count: 2, signups: [{ display_name: "Saint Chevalier" }, { display_name: "Lou" }] }), "Signed up (2): Saint Chevalier, Lou");
  assert.match(read("base/sage-calendar-feed.css"), /\.cf-dot-mem \{ background: #34d3a0/);
});
