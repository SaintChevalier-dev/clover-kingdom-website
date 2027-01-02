/* AGENTIC CALENDAR (Saint Chevalier 2026-12-12: "our own webverse into our social media ... posts exist in the calendar ... forever, we can
   even go back and fix posts"; 2026-12-13 t4290u: "each day in the calendar can be clicked on and it opens up its own screen per day to see
   all of the day's posted activities ... see who wants to schedule what and sign up for what").
   Reads auth.cloverkingdom.net/api/calendar/posts (with the login cookie: guests get Public activities, paid Members and the owner also get
   Members activities), lights the wall calendar (window.sageCalendar.setEvents), and owns the gold-and-obsidian Agentic Calendar panel:
   - Month view: the clickable month (prev / next / Today), gold dots for Public activities and emerald dots for Members activities,
     with an Upcoming list under it. "All Posts" switches to the feed (upcoming first, then earlier).
   - Day screen: "< Back to Month", the full date, every activity that day with Public / Members and kind badges, time, body, link,
     the sign-up roster ("Signed up (N): ...") with Sign Up / Leave, and replies. Members and the owner get "+ Schedule Activity"
     pre-filled with that day; the owner also picks Public or Members and the kind (Activity, Main Quest, Milestone, Update).
   - No likes, no views, no engagement counters. The sign-up roster is operational RSVP state.
   - Guests see a calm note: "Log in to see Member activities, sign up, or schedule". Unpaid logins see the Member offer.
   - All text is set with textContent (never parsed as HTML). Links are https only.
   window.sageCalendarFeed = { open(date?), close(), applyAction({action:"open", date?} | {action:"close"}), refresh(), posts(), state() }
   Events in: window "ckw:calendar-click" (sage-3d.js: the wall was tapped), "ckw:calendar-action" (same contract as Sage's reply.calendar), "ckw:me".
   While the panel is open, body.ckw-calfeed-open blocks walking (sage-3d walkBlocked) and pointer lock is released. */
import { MONTHS, DAYS, monthGrid, keyOf, postsToEvents, KIND_LABEL, SCHEDULE_KINDS, dayOf } from "./sage-calendar-data.js?v=5";

export const AUTH = "https://auth.cloverkingdom.net";
export const FEED_URL = AUTH + "/api/calendar/posts";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/* Member Agentic Calendar (2027-01-02): access / billing / quests come from the server; roadmap is the owner-only overlay (memory only:
   nothing private is written to browser storage). */
const S = { posts: [], loaded: false, loading: null, error: "", open: false, view: "month", day: null, ym: null, editing: null, toured: false, srv: null, loadedAs: "",
  access: "guest", billing: null, quests: 0, roadmap: [], overlay: true };
let ui = null, lastFocus = null;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function btn(cls, text, onClick, label) { const b = el("button", cls, text); b.type = "button"; if (label) b.setAttribute("aria-label", label); if (onClick) b.addEventListener("click", onClick); return b; }
/* Knight 2026-12-26 / spec 17.7 fix (2027-01-02): Member and owner come ONLY from the server's viewer.member / viewer.owner flags.
   /api/me fields (mode, webverse, membershipPaid, staff) never unlock Member controls: unpaid staff and free SI Admin logins get the
   same Guest calendar as everyone else. Before the feed answers, everyone is a Guest (fail closed). */
export function viewer() {
  const me = (typeof window !== "undefined" && window.CKW_ME) || { signedIn: false };
  const srv = S.srv || {};
  const owner = srv.owner === true;
  const member = owner || srv.member === true;
  return { signedIn: !!me.signedIn || !!srv.signedIn, owner, member };
}
/* test hook: what the server said about this viewer */
export function setServerViewer(v) { S.srv = v && typeof v === "object" ? v : null; return viewer(); }
/* refetch trigger only (login, logout, payment changed): never used for access */
const whoKey = () => { const me = (typeof window !== "undefined" && window.CKW_ME) || {}; const v = viewer(); return (me.signedIn ? 1 : 0) + "" + (me.membershipPaid ? 1 : 0) + (me.owner || me.isOwner ? 1 : 0) + (v.member ? 1 : 0) + (v.owner ? 1 : 0); };
export function prettyDate(key) {
  if (!DATE_RE.test(String(key || ""))) return "";
  const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
  try { return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }); } catch (_) { return key; }
}
/* the Day screen header: "Saturday, Dec 12, 2026" */
export function longDate(key) {
  if (!DATE_RE.test(String(key || ""))) return "";
  const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
  try { return d.toLocaleDateString("en-US", { weekday: "long" }) + ", " + d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); } catch (_) { return key; }
}
function prettyStamp(iso) {
  const t = Date.parse(iso); if (!t) return "";
  try { return new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch (_) { return ""; }
}
export function safeLink(u) { return typeof u === "string" && /^https:\/\/[^\s/]+\.[^\s]+$/i.test(u) && !/^https:\/\/[^/]*@/i.test(u) ? u : ""; }
/* "Signed up (3): Saint Chevalier, Lou, Member" (names only; an RSVP roster, not a metric) */
export function rosterLine(post) {
  const s = Array.isArray(post && post.signups) ? post.signups : [];
  const n = Number(post && post.signup_count) || s.length;
  if (!n) return "No one has signed up yet.";
  return "Signed up (" + n + "): " + s.map((x) => (x && x.display_name) || "Member").join(", ");
}

function pushWall() {
  let tries = 0;
  const go = () => {
    const C = window.sageCalendar;
    if (C && typeof C.setEvents === "function") { try { C.setEvents(postsToEvents(S.posts)); } catch (_) {} return; }
    if (++tries < 120) setTimeout(go, 1000);
  };
  go();
}
export async function load() {
  if (S.loading) return S.loading;
  S.loading = (async () => {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 8000) : 0;
    try {
      const r = await fetch(FEED_URL, { credentials: "include", signal: ctl ? ctl.signal : undefined });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || !j.ok || !Array.isArray(j.posts)) throw new Error("feed");
      S.posts = j.posts; S.srv = j.viewer && typeof j.viewer === "object" ? j.viewer : null; S.loaded = true; S.error = ""; S.loadedAs = whoKey();
      S.access = j.access === "owner" || j.access === "member" ? j.access : "guest"; S.billing = j.billing && typeof j.billing === "object" ? j.billing : null; S.quests = Number(j.quests) || 0;
      if (viewer().owner) loadRoadmap(); else S.roadmap = [];
      pushWall();
    } catch (_) {
      S.error = "The calendar feed could not be reached just now. Try again in a moment.";
    } finally { if (t) clearTimeout(t); S.loading = null; }
    if (S.open) render();
    try { window.dispatchEvent(new CustomEvent("ckw:calendar-feed", { detail: state() })); } catch (_) {}
    return S.posts;
  })();
  return S.loading;
}

export const ROADMAP_URL = AUTH + "/api/calendar/roadmap";
/* owner-only roadmap overlay (the server answers 403 to everyone else) */
async function loadRoadmap() {
  try {
    const r = await fetch(ROADMAP_URL, { credentials: "include" });
    const j = await r.json().catch(() => null);
    S.roadmap = r.ok && j && j.ok && Array.isArray(j.items) ? j.items.filter((i) => i && DATE_RE.test(String(i.date || ""))) : [];
  } catch (_) { S.roadmap = []; }
  if (S.open) render();
}
const roadmapOn = (key) => (viewer().owner && S.overlay ? S.roadmap.filter((i) => i.date === key) : []);
function roadmapCard(i) {
  const a = el("article", "cf-card cf-roadmap"); a.setAttribute("data-roadmap", String(i.id || ""));
  const meta = el("p", "cf-meta");
  meta.appendChild(el("span", "cf-badge cf-vis-owner", "Roadmap"));
  if (i.lane) meta.appendChild(el("span", "cf-badge cf-kind", i.lane));
  if (i.time) meta.appendChild(el("span", "cf-date", i.time));
  if (i.needs_jacob) meta.appendChild(el("span", "cf-badge cf-needs", "Needs you"));
  meta.appendChild(el("span", "cf-badge", i.status || "planned"));
  a.appendChild(meta);
  a.appendChild(el("h3", "cf-post-title", i.item));
  if (i.owner_seat) a.appendChild(el("p", "cf-by", "Owner seat: " + i.owner_seat));
  const link = safeLink(i.map_link);
  if (link) { const l = el("a", "cf-btn cf-link", "Open on the Master Map"); l.href = link; l.target = "_blank"; l.rel = "noopener noreferrer"; a.appendChild(l); }
  return a;
}
/* a locked quest (Guest projection from the server): label, date, dated updates, prerequisites, resources, tools. Nothing else exists. */
function lockedCard(post) {
  const a = el("article", "cf-card cf-kind-quest cf-locked"); a.setAttribute("data-post", post.id);
  const meta = el("p", "cf-meta");
  meta.appendChild(el("span", "cf-badge cf-kind", "Main Quest · Locked"));
  meta.appendChild(el("span", "cf-date", "Became real " + prettyDate(post.became_real || dayOf(post))));
  a.appendChild(meta);
  a.appendChild(el("h3", "cf-post-title", post.title));
  [["Prerequisites", post.prerequisites], ["Resources", post.resources], ["Tools", post.tools]].forEach(([k, v]) => { if (v) a.appendChild(el("p", "cf-body", k + ": " + v)); });
  (Array.isArray(post.updates) ? post.updates : []).forEach((u) => a.appendChild(el("p", "cf-by", prettyDate(u.date) + " · " + u.body)));
  a.appendChild(el("p", "cf-by", viewer().member ? "Ask Sage about this quest to request its details." : "Members can ask Sage about quests."));
  return a;
}
function headerNotes(host) {
  const who = viewer();
  host.appendChild(el("p", "cf-view-line", who.owner ? "Owner view · Members' Kingdom Agentic Calendar" : who.member ? "Members' Kingdom Agentic Calendar" : "Guest Agentic Calendar"));
  if (S.billing && S.billing.status === "past_due") {
    const b = el("div", "cf-member-prompt cf-billing");
    b.appendChild(el("span", "", (S.billing.banner || "Your membership payment did not go through.") + (S.billing.grace_ends ? " Members calendar until " + prettyStamp(S.billing.grace_ends) + "." : "")));
    host.appendChild(b);
  }
  if (who.owner) {
    const t = btn("cf-btn cf-tab" + (S.overlay ? " cf-tab-on" : ""), "Roadmap overlay: " + (S.overlay ? "On" : "Off"), () => { S.overlay = !S.overlay; render(); }, "Show or hide the roadmap overlay");
    t.id = "cf-roadmap-toggle"; t.setAttribute("aria-pressed", S.overlay ? "true" : "false"); host.appendChild(t);
  }
}

async function send(method, path, body) {
  try {
    const r = await fetch(AUTH + path, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, j };
  } catch (_) { return { status: 0, ok: false, j: {} }; }
}
const REPLY_ERR = { 401: "Your login has ended. Log in again to reply.", 402: "Members ($33/mo) can reply to calendar posts.", 429: "You've replied a lot this hour. Try again a little later.", 400: "Write something (up to 1000 characters) first.", 404: "That post is no longer on the calendar." };
const SIGN_ERR = { 401: "Your login has ended. Log in again to sign up.", 402: "Members ($33/mo) can sign up for activities.", 409: "Sign-ups are closed for this one.", 429: "Lots of sign-ups this hour. Try again a little later.", 404: "That activity is no longer on the calendar.", 400: "Keep the note to 160 characters." };
const SAVE_ERR = { bad_post_date: "Pick a real date.", bad_event_date: "Pick a real date.", bad_title: "Give it a title.", bad_body: "Write the details.", body_too_long: "The details are over 8000 characters.", bad_link_url: "Links must start with https://", bad_kind: "Pick a kind.", bad_visibility: "Pick Guests or Members.", post_exists: "A post with that id already exists.", forbidden: "Only the person who scheduled it (or the Wizard King) can change it.", nothing_to_change: "Nothing changed.", members_post_member_only: "Member-scheduled activities are for Members only.", members_post_activities_only: "Members schedule Activities.", schedule_rate_limited: "You've scheduled 5 activities today. Try again tomorrow.", membership_required: "Members ($33/mo) can schedule activities." };

function build() {
  if (ui) return ui;
  const overlay = el("div", "cf-overlay"); overlay.id = "calendar-feed"; overlay.hidden = true;
  const panel = el("div", "cf-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "cf-title");
  const head = el("div", "cf-head");
  const titles = el("div", "cf-titles");
  titles.appendChild(el("p", "cf-eyebrow", "AGENTIC CALENDAR \u00b7 THE KINGDOM'S OWN FEED"));
  const title = el("h2", "cf-title", "Agentic Calendar"); title.id = "cf-title"; titles.appendChild(title);
  titles.appendChild(el("p", "cf-sub", "Activities, main quests and milestones, pinned to their day. Tap a day to see it all. No algorithms, no metrics."));
  head.appendChild(titles);
  const actions = el("div", "cf-head-actions");
  const backTop = btn("cf-x", "‹", () => { S.view = "month"; S.editing = null; render(); }, "Back to the month");
  backTop.id = "cf-back-top"; backTop.hidden = true;
  const x = btn("cf-x", "\u00d7", () => close(), "Close the calendar"); x.id = "cf-close"; actions.appendChild(backTop); actions.appendChild(x); head.appendChild(actions);
  panel.appendChild(head);
  const bar = el("div", "cf-bar");
  const prev = btn("cf-nav", "\u2039", () => shiftMonth(-1), "Previous month"); prev.id = "cf-prev";
  const month = el("span", "cf-month", ""); month.id = "cf-month";
  const next = btn("cf-nav", "\u203a", () => shiftMonth(1), "Next month"); next.id = "cf-next";
  const today = btn("cf-btn", "Today", () => { const d = new Date(); S.ym = [d.getFullYear(), d.getMonth()]; S.view = "month"; S.editing = null; render(); }); today.id = "cf-today";
  const mv = btn("cf-btn cf-tab", "Month", () => { S.view = "month"; S.editing = null; render(); }); mv.id = "cf-view-month";
  const all = btn("cf-btn cf-tab", "All Posts", () => { S.view = "feed"; S.editing = null; render(); }); all.id = "cf-all";
  const add = btn("cf-btn cf-primary", "+ New Post", () => { S.editing = "new"; if (S.view !== "day") { S.view = "day"; S.day = S.day || keyOf(new Date()); } render(); }); add.id = "cf-new"; add.hidden = true;
  bar.appendChild(prev); bar.appendChild(month); bar.appendChild(next); bar.appendChild(today); bar.appendChild(mv); bar.appendChild(all); bar.appendChild(add);
  panel.appendChild(bar);
  const body = el("div", "cf-list"); body.id = "cf-list"; body.setAttribute("aria-live", "polite"); panel.appendChild(body);
  overlay.appendChild(panel);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  overlay.addEventListener("keydown", (e) => {
    e.stopPropagation();   /* typing in the panel never reaches the hall (WASD, M for pointer lock, R home) */
    if (e.key === "Escape") { e.preventDefault(); if (S.editing) { S.editing = null; render(); } else if (S.view === "day") { S.view = "month"; render(); } else close(); return; }
    if (e.key !== "Tab") return;
    const f = Array.from(panel.querySelectorAll("button, a[href], input, textarea, select")).filter((n) => !n.hidden && !n.disabled && n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  overlay.addEventListener("keyup", (e) => e.stopPropagation());
  (document.body || document.documentElement).appendChild(overlay);
  ui = { overlay, panel, month, list: body, add, mv, all, prev, next, backTop };
  return ui;
}

function curYM() { if (!S.ym) { const d = new Date(); S.ym = [d.getFullYear(), d.getMonth()]; } return S.ym; }
function shiftMonth(n) { const [y, m] = curYM(); const d = new Date(y, m + n, 1); S.ym = [d.getFullYear(), d.getMonth()]; if (S.view === "day") S.view = "month"; S.editing = null; render(); }
const timeRank = (p) => { const t = String(p.event_time || p.post_time || ""); const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])?/i.exec(t); if (!m) return 9999; let h = +m[1] % 24; if (m[3]) { h = h % 12; if (/p/i.test(m[3])) h += 12; } return h * 60 + (+m[2] || 0); };
const postsOn = (key) => S.posts.filter((p) => dayOf(p) === key).sort((a, b) => timeRank(a) - timeRank(b));
export function openDay(key) { if (!DATE_RE.test(String(key || ""))) return; S.day = key; S.view = "day"; S.editing = null; S.ym = [+key.slice(0, 4), +key.slice(5, 7) - 1]; render(); }

function visBadge(post) {
  if (post.visibility === "owner") return el("span", "cf-badge cf-vis-owner", "Owner only");
  const m = post.visibility === "member"; return el("span", "cf-badge " + (m ? "cf-vis-member" : "cf-vis-public"), m ? "Members" : "Guests");
}

function renderMonth(host) {
  const [y, m] = curYM(), today = keyOf(new Date());
  const grid = el("div", "cf-strip cf-grid"); grid.id = "cf-strip"; grid.setAttribute("role", "grid");
  DAYS.forEach((d) => grid.appendChild(el("span", "cf-dow", d.charAt(0) + d.slice(1, 3).toLowerCase())));
  monthGrid(y, m).forEach((c) => {
    const on = postsOn(c.key), pub = on.filter((p) => p.visibility !== "member").length, mem = on.length - pub;
    const b = btn("cf-day" + (c.inMonth ? "" : " cf-out") + (on.length ? " cf-lit" : "") + (c.key === today ? " cf-today" : "") + (S.day === c.key ? " cf-on" : ""), "",
      () => openDay(c.key),
      longDate(c.key) + (on.length ? ", " + on.length + (on.length === 1 ? " activity" : " activities") : ", nothing posted") + ". Open this day.");
    b.setAttribute("data-date", c.key);
    b.appendChild(el("span", "cf-num", String(c.d)));
    const road = roadmapOn(c.key).length;
    if (on.length || road) {
      const dots = el("span", "cf-dots");
      if (pub) dots.appendChild(el("span", "cf-dot cf-dot-pub", pub > 1 ? String(pub) : ""));
      if (mem) dots.appendChild(el("span", "cf-dot cf-dot-mem", mem > 1 ? String(mem) : ""));
      if (road) dots.appendChild(el("span", "cf-dot cf-dot-road", road > 1 ? String(road) : ""));
      b.appendChild(dots);
    }
    grid.appendChild(b);
  });
  host.appendChild(grid);
  const legend = el("p", "cf-legend");
  legend.appendChild(el("span", "cf-dot cf-dot-pub", "")); legend.appendChild(el("span", "", "Guests"));
  legend.appendChild(el("span", "cf-dot cf-dot-mem", "")); legend.appendChild(el("span", "", "Members"));
  legend.appendChild(el("span", "cf-legend-tip", "Tap any day to open it."));
  host.appendChild(legend);
  host.appendChild(accessNote());
  const ahead = S.posts.filter((p) => dayOf(p) >= today).sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : timeRank(a) - timeRank(b))).slice(0, 6);
  const shown = ahead.length ? ahead : S.posts.slice(0, 3);
  host.appendChild(el("p", "cf-count-line", ahead.length ? "Upcoming" : "Latest"));
  if (!shown.length) host.appendChild(el("p", "cf-empty", "Nothing on the calendar yet."));
  shown.forEach((p) => host.appendChild(summaryRow(p)));
}
function summaryRow(p) {
  const r = btn("cf-sum", "", () => openDay(dayOf(p)), "Open " + longDate(dayOf(p)) + ": " + p.title);
  r.appendChild(el("span", "cf-sum-date", prettyDate(dayOf(p)) + (p.event_time || p.post_time ? " \u00b7 " + (p.event_time || p.post_time) : "")));
  r.appendChild(visBadge(p));
  r.appendChild(el("span", "cf-badge cf-kind", KIND_LABEL[p.kind] || "Post"));
  r.appendChild(el("span", "cf-sum-title", p.title));
  if (p.allow_signup && (p.signup_count || 0) > 0) r.appendChild(el("span", "cf-sum-in", "Signed up (" + p.signup_count + ")"));
  return r;
}
/* calm, non-pushy: guests can log in; unpaid logins see the Member offer; Members see nothing here */
function accessNote() {
  const who = viewer();
  if (who.member) return el("span", "", "");
  const p = el("div", "cf-member-prompt cf-access");
  p.appendChild(el("span", "", who.signedIn ? "Members ($33/mo) see Member activities, sign up, and schedule." : "Log in to see Member activities, sign up, or schedule"));
  p.appendChild(btn("cf-btn cf-gold", who.signedIn ? "Become a member" : "Log in", () => {
    close();
    const id = who.signedIn ? "join-membership-btn" : "login-btn";
    setTimeout(() => { const b = document.getElementById(id); if (b && b.click) b.click(); }, 0);
  }));
  return p;
}

function renderDay(host) {
  const who = viewer(), key = S.day || keyOf(new Date());
  const top = el("div", "cf-dayhead");
  const back = btn("cf-btn", "\u2039 Back to Month", () => { S.view = "month"; S.editing = null; render(); }); back.id = "cf-back";
  top.appendChild(back);
  const h = el("h3", "cf-daytitle", longDate(key)); h.id = "cf-day-title"; top.appendChild(h);
  if (who.member) { const s = btn("cf-btn cf-primary", "+ Schedule Activity", () => { S.editing = "new"; render(); }); s.id = "cf-schedule"; top.appendChild(s); }
  host.appendChild(top);
  if (S.editing === "new" && who.member) host.appendChild(editor(null, key));
  const on = postsOn(key);
  if (!on.length) host.appendChild(el("p", "cf-empty", who.member ? "Nothing posted on this day yet. Schedule the first activity." : "Nothing posted for Guests on this day."));
  on.forEach((p) => host.appendChild(card(p, who)));
  roadmapOn(key).forEach((i) => host.appendChild(roadmapCard(i)));
  if (!who.member) host.appendChild(accessNote());
}

function renderFeed(host) {
  const who = viewer(), today = keyOf(new Date());
  const ahead = S.posts.filter((p) => dayOf(p) >= today).sort((a, b) => (dayOf(a) < dayOf(b) ? -1 : dayOf(a) > dayOf(b) ? 1 : timeRank(a) - timeRank(b)));
  const past = S.posts.filter((p) => dayOf(p) < today);
  host.appendChild(accessNote());
  host.appendChild(el("p", "cf-count-line", "All posts \u00b7 upcoming first"));
  if (!S.posts.length) host.appendChild(el("p", "cf-empty", "No posts on the calendar yet."));
  ahead.forEach((p) => host.appendChild(card(p, who, true)));
  if (past.length) host.appendChild(el("p", "cf-count-line", "Earlier \u00b7 newest first"));
  past.forEach((p) => host.appendChild(card(p, who, true)));
}

function editor(post, dayKey) {
  const who = viewer(), owner = who.owner;
  const isNew = !post, p = post || { event_date: dayKey || S.day || keyOf(new Date()), event_time: "", kind: "activity", visibility: owner ? "public" : "member", allow_signup: 1, title: "", body: "", link_label: "", link_url: "", author_name: "Wizard King" };
  const f = el("form", "cf-editor"); f.id = isNew ? "cf-editor-new" : "cf-editor-" + p.id; f.noValidate = true;
  f.appendChild(el("p", "cf-ed-title", isNew ? "Schedule an activity" : "Improve this post (rev " + (p.revision || 1) + " \u2192 " + ((p.revision || 1) + 1) + ")"));
  const field = (label, node) => { const l = el("label", "cf-field"); l.appendChild(el("span", "cf-lab", label)); l.appendChild(node); f.appendChild(l); return node; };
  const inp = (type, val, max) => { const i = el("input", "cf-in"); i.type = type; i.value = val == null ? "" : String(val); if (max) i.maxLength = max; return i; };
  const date = field("Day", inp("date", dayOf(p) || p.event_date)); date.id = "cf-ed-date";
  const time = field("Time (optional)", inp("text", p.event_time || p.post_time, 32)); time.placeholder = "7:00 PM CT";
  let kind = null, vis = null;
  if (owner) {
    kind = field("Kind", el("select", "cf-in"));
    const kinds = SCHEDULE_KINDS.includes(p.kind) ? SCHEDULE_KINDS : SCHEDULE_KINDS.concat([p.kind]);
    kinds.forEach((k) => { const o = el("option", "", KIND_LABEL[k] || k); o.value = k; if (k === p.kind) o.selected = true; kind.appendChild(o); });
    vis = field("Who sees it", el("select", "cf-in"));
    [["public", "Guests (everyone)"], ["member", "Members only"], ["owner", "Owner only (you)"]].forEach(([v, l]) => { const o = el("option", "", l); o.value = v; if (v === (p.visibility || "public")) o.selected = true; vis.appendChild(o); });
  } else {
    f.appendChild(el("p", "cf-fixed", "Activity \u00b7 Members only"));
  }
  const ttl = field("Title", inp("text", p.title, 140));
  const body = field("Details", el("textarea", "cf-in cf-ta")); body.value = p.body || ""; body.maxLength = 8000; body.rows = 5;
  const ll = field("Link label (optional)", inp("text", p.link_label, 60));
  const lu = field("Link (https://, optional)", inp("url", p.link_url, 500));
  const au = owner ? field("Posted as", inp("text", p.author_name, 64)) : null;
  const sl = el("label", "cf-check"); const su = el("input", ""); su.type = "checkbox"; su.checked = p.allow_signup !== 0; sl.appendChild(su); sl.appendChild(el("span", "", "Open for sign-ups")); f.appendChild(sl);
  const note = el("p", "cf-note", ""); note.setAttribute("role", "status");
  const row = el("div", "cf-row");
  const save = el("button", "cf-btn cf-primary", isNew ? "Schedule it" : "Save changes"); save.type = "submit";
  row.appendChild(save);
  row.appendChild(btn("cf-btn", "Cancel", () => { S.editing = null; render(); }));
  if (!isNew) row.appendChild(btn("cf-btn cf-warn", p.archived ? "Restore post" : "Archive post", async () => {
    const r = await send("PATCH", "/api/calendar/posts/" + encodeURIComponent(p.id), { archived: p.archived ? 0 : 1 });
    if (!r.ok) { note.textContent = SAVE_ERR[r.j.error] || "Could not change it just now."; return; }
    S.editing = null; await load();
  }));
  f.appendChild(row); f.appendChild(note);
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = lu.value.trim();
    if (url && !safeLink(url)) { note.textContent = SAVE_ERR.bad_link_url; return; }
    if (!DATE_RE.test(date.value)) { note.textContent = SAVE_ERR.bad_event_date; return; }
    const data = { event_date: date.value, event_time: time.value.trim() || null, title: ttl.value, body: body.value, link_label: ll.value.trim() || null, link_url: url || null, allow_signup: su.checked ? 1 : 0 };
    if (isNew) data.post_date = keyOf(new Date());
    if (owner) { data.kind = kind.value; data.visibility = vis.value; data.author_name = au.value.trim() || "Wizard King"; }
    save.disabled = true; note.textContent = isNew ? "Scheduling\u2026" : "Saving\u2026";
    const r = isNew ? await send("POST", "/api/calendar/posts", data) : await send("PATCH", "/api/calendar/posts/" + encodeURIComponent(p.id), data);
    save.disabled = false;
    if (!r.ok) { note.textContent = SAVE_ERR[r.j.error] || (r.status === 401 ? "Your login has ended. Log in again." : "Could not save just now."); return; }
    S.editing = null; S.view = "day"; S.day = data.event_date; S.ym = [+data.event_date.slice(0, 4), +data.event_date.slice(5, 7) - 1];
    await load();
  });
  setTimeout(() => { try { ttl.focus(); } catch (_) {} }, 0);
  return f;
}

function signupBlock(post, who) {
  const box = el("div", "cf-signups");
  box.appendChild(el("p", "cf-roster", rosterLine(post)));
  if (who.member && Array.isArray(post.signups)) {
    const notes = post.signups.filter((s) => s && s.note);
    if (notes.length) { const ul = el("ul", "cf-notes"); notes.forEach((s) => ul.appendChild(el("li", "", (s.display_name || "Member") + " \u2014 " + s.note))); box.appendChild(ul); }
  }
  if (!who.member) return box;
  const row = el("div", "cf-signrow");
  const msg = el("p", "cf-note", ""); msg.setAttribute("role", "status");
  const mine = !!post.signed_up_by_me;
  let noteIn = null;
  if (!mine) { noteIn = el("input", "cf-in cf-signnote"); noteIn.type = "text"; noteIn.maxLength = 160; noteIn.placeholder = "Note (optional)"; noteIn.setAttribute("aria-label", "Sign-up note for " + post.title); row.appendChild(noteIn); }
  const b = btn("cf-btn " + (mine ? "cf-warn" : "cf-primary") + " cf-signbtn", mine ? "Leave" : "Sign Up", async () => {
    b.disabled = true; msg.textContent = mine ? "Leaving\u2026" : "Signing up\u2026";
    const r = await send(mine ? "DELETE" : "POST", "/api/calendar/posts/" + encodeURIComponent(post.id) + "/signup", mine ? {} : { note: noteIn ? noteIn.value.trim() : "" });
    b.disabled = false;
    if (!r.ok || !r.j.post) { msg.textContent = SIGN_ERR[r.status] || "Could not do that just now."; return; }
    const i = S.posts.findIndex((x) => x.id === post.id);
    if (i >= 0) S.posts[i] = { ...S.posts[i], ...r.j.post };
    render();
  }, (mine ? "Leave " : "Sign up for ") + post.title);
  row.appendChild(b);
  box.appendChild(row); box.appendChild(msg);
  return box;
}

function replyBlock(post, who) {
  const box = el("div", "cf-replies");
  const reps = Array.isArray(post.replies) ? post.replies : [];
  box.appendChild(el("p", "cf-rep-head", reps.length ? "Replies" : "No replies yet."));
  reps.forEach((r) => {
    const item = el("div", "cf-reply");
    const meta = el("p", "cf-rep-meta");
    meta.appendChild(el("span", "cf-rep-name", r.author_name || "Member"));
    meta.appendChild(el("span", "cf-badge " + (r.author_role === "owner" ? "cf-badge-owner" : "cf-badge-member"), r.author_role === "owner" ? "Wizard King" : "Member"));
    meta.appendChild(el("span", "cf-rep-time", prettyStamp(r.created_at)));
    item.appendChild(meta);
    item.appendChild(el("p", "cf-rep-body", r.body));
    box.appendChild(item);
  });
  if (who.member) {
    const f = el("form", "cf-reply-form"); f.noValidate = true;
    const ta = el("textarea", "cf-in cf-ta-sm"); ta.maxLength = 1000; ta.rows = 2; ta.placeholder = "Write a reply\u2026"; ta.setAttribute("aria-label", "Reply to " + post.title);
    const go = el("button", "cf-btn cf-primary", "Post reply"); go.type = "submit";
    const note = el("p", "cf-note", ""); note.setAttribute("role", "status");
    f.appendChild(ta); f.appendChild(go); f.appendChild(note);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) { note.textContent = REPLY_ERR[400]; return; }
      go.disabled = true; note.textContent = "Posting\u2026";
      const r = await send("POST", "/api/calendar/posts/" + encodeURIComponent(post.id) + "/replies", { body: text });
      go.disabled = false;
      if (!r.ok || !r.j.reply) { note.textContent = REPLY_ERR[r.status] || "Could not post just now."; return; }
      post.replies = reps.concat([r.j.reply]);
      render();
    });
    box.appendChild(f);
  } else if (who.signedIn) {
    box.appendChild(el("p", "cf-quiet", "Members ($33/mo) can reply to calendar posts."));
  }
  return box;
}

function card(post, who, showDay) {
  if (post.locked) return lockedCard(post);
  if (S.editing === post.id && (who.owner || post.mine)) return editor(post);
  const a = el("article", "cf-card cf-kind-" + (KIND_LABEL[post.kind] ? post.kind : "announcement") + (post.visibility === "member" ? " cf-card-member" : "")); a.setAttribute("data-post", post.id);
  const meta = el("p", "cf-meta");
  meta.appendChild(visBadge(post));
  meta.appendChild(el("span", "cf-badge cf-kind", KIND_LABEL[post.kind] || "Post"));
  const t = post.event_time || post.post_time;
  if (showDay) { const d = btn("cf-date cf-datelink", prettyDate(dayOf(post)) + (t ? " \u00b7 " + t : ""), () => openDay(dayOf(post)), "Open " + longDate(dayOf(post))); meta.appendChild(d); }
  else if (t) meta.appendChild(el("span", "cf-date", t));
  if ((post.revision || 1) > 1) meta.appendChild(el("span", "cf-edited", "Edited \u00b7 rev " + post.revision));
  if (who.owner || post.mine) meta.appendChild(btn("cf-btn cf-edit", "Edit", () => { S.editing = post.id; render(); }, "Edit " + post.title));
  a.appendChild(meta);
  a.appendChild(el("h3", "cf-post-title", post.title));
  a.appendChild(el("p", "cf-body", post.body));
  const link = safeLink(post.link_url);
  if (link) { const l = el("a", "cf-btn cf-gold cf-link", post.link_label || "Open link"); l.href = link; l.target = "_blank"; l.rel = "noopener noreferrer"; a.appendChild(l); }
  a.appendChild(el("p", "cf-by", "Posted by " + (post.author_name || "Clover Kingdom")));
  if (post.allow_signup !== 0) a.appendChild(signupBlock(post, who));
  a.appendChild(replyBlock(post, who));
  return a;
}

export function render() {
  const u = build(), who = viewer();
  u.add.hidden = !who.owner || S.view === "day";
  if (u.backTop) u.backTop.hidden = S.view !== "day";
  const [y, m] = curYM();
  u.month.textContent = MONTHS[m].charAt(0) + MONTHS[m].slice(1).toLowerCase() + " " + y;
  u.mv.classList.toggle("cf-tab-on", S.view !== "feed"); u.all.classList.toggle("cf-tab-on", S.view === "feed");
  u.panel.setAttribute("data-view", S.view);
  u.list.textContent = "";
  if (S.view === "feed" && S.editing === "new" && who.owner) u.list.appendChild(editor(null));
  if (!S.loaded) { u.list.appendChild(el("p", "cf-empty", S.error || "Loading the calendar\u2026")); if (S.error) u.list.appendChild(btn("cf-btn", "Try again", () => load())); return; }
  headerNotes(u.list);
  if (S.view === "day") renderDay(u.list);
  else if (S.view === "feed") renderFeed(u.list);
  else renderMonth(u.list);
}

export function open(date) {
  const u = build();
  if (typeof date === "string" && DATE_RE.test(date)) { S.day = date; S.view = "day"; S.ym = [+date.slice(0, 4), +date.slice(5, 7) - 1]; }
  else if (u.overlay.hidden) { S.view = "month"; S.editing = null; }   /* a tap on the wall always lands on the Month view */
  try { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); } catch (_) {}
  if (u.overlay.hidden) { lastFocus = document.activeElement; u.overlay.hidden = false; }
  S.open = true;
  try { document.body.classList.add("ckw-calfeed-open"); } catch (_) {}
  render();
  if (!S.loaded || S.loadedAs !== whoKey()) load();
  setTimeout(() => { try { const c = document.getElementById("cf-close"); if (c && !u.panel.contains(document.activeElement)) c.focus(); } catch (_) {} }, 0);
  return state();
}
export function close() {
  if (ui) ui.overlay.hidden = true;
  S.open = false; S.editing = null;
  try { document.body.classList.remove("ckw-calfeed-open"); } catch (_) {}
  if (S.toured) { S.toured = false; try { window.dispatchEvent(new CustomEvent("ckw:sage-goto", { detail: { place: "table" } })); } catch (_) {} }
  try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (_) {}
  lastFocus = null;
  return state();
}
/* Sage's reply.calendar: {action:"open", date?:"YYYY-MM-DD"} glides the view to the wall, then opens the panel; {action:"close"}. Else null. */
export function applyAction(c) {
  if (!c || typeof c !== "object") return null;
  if (c.action === "close") return close();
  if (c.action !== "open") return null;
  const date = typeof c.date === "string" && DATE_RE.test(c.date) ? c.date : null;
  if (c.date != null && !date) return null;
  let reduce = false; try { reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) {}
  try { window.dispatchEvent(new CustomEvent("ckw:sage-goto", { detail: { place: "calendar" } })); S.toured = true; } catch (_) {}
  setTimeout(() => open(date), reduce ? 0 : 1300);
  return { ...state(), pending: true, date };
}
export function state() { return { open: S.open, loaded: S.loaded, posts: S.posts.length, view: S.view, day: S.day, filter: S.view === "day" ? S.day : null, error: S.error }; }
export const posts = () => S.posts.map((p) => ({ ...p, replies: (p.replies || []).slice() }));

const api = { open, close, applyAction, refresh: load, posts, state, render, openDay };
try {
  window.sageCalendarFeed = api;
  window.addEventListener("ckw:calendar-click", () => open());
  window.addEventListener("ckw:calendar-action", (ev) => { if (ev && ev.detail) applyAction(ev.detail); });
  /* who is here changed (login, logout, payment): refetch so Members activities appear or disappear */
  window.addEventListener("ckw:me", () => { if (S.loaded && S.loadedAs !== whoKey()) load(); else if (S.open) render(); });
  load();
} catch (_) {}
export default api;
