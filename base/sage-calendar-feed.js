/* AGENTIC CALENDAR FEED (Jacob 2026-12-12: "our own webverse into our social media ... posts exist in the calendar ... forever, we can
   even go back and fix posts" and "we gotta add a way for others to [interact]"). The Kingdom's own posting board, pinned to days.
   Reads the public feed from auth.cloverkingdom.net/api/calendar/posts, lights the wall calendar (window.sageCalendar.setEvents), and owns the
   gold-and-obsidian Calendar Feed panel: a month day strip, post cards, replies, and owner tools.
   - Everyone reads. No likes, no views, no counts: just what was posted, and when.
   - Paid Members and the owner reply (POST /api/calendar/posts/:id/replies). Guests and unpaid logins see the Member prompt.
   - The owner (window.CKW_ME.owner, from /api/me via base.js) gets "+ New Post" and "Edit" (PATCH: revision + 1, archive / restore).
   - All text is set with textContent (never parsed as HTML). Links are https only.
   window.sageCalendarFeed = { open(date?), close(), applyAction({action:"open", date?} | {action:"close"}), refresh(), posts(), state() }
   Events in: window "ckw:calendar-click" (sage-3d.js: the wall was tapped), "ckw:calendar-action" (same contract as Sage's reply.calendar), "ckw:me".
   While the panel is open, body.ckw-calfeed-open blocks walking (sage-3d walkBlocked) and pointer lock is released. */
import { MONTHS, DAYS, monthGrid, keyOf, postsToEvents, KIND_LABEL } from "./sage-calendar-data.js?v=3";

export const AUTH = "https://auth.cloverkingdom.net";
export const FEED_URL = AUTH + "/api/calendar/posts";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const S = { posts: [], loaded: false, loading: null, error: "", open: false, filter: null, ym: null, editing: null, toured: false };
let ui = null, lastFocus = null;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function btn(cls, text, onClick, label) { const b = el("button", cls, text); b.type = "button"; if (label) b.setAttribute("aria-label", label); if (onClick) b.addEventListener("click", onClick); return b; }
export function viewer() {
  const me = (typeof window !== "undefined" && window.CKW_ME) || { signedIn: false };
  const owner = !!(me.signedIn && (me.owner || me.isOwner));
  const member = owner || !!(me.signedIn && (me.membershipPaid || me.mode === "member" || me.webverse));
  return { signedIn: !!me.signedIn, owner, member };
}
export function prettyDate(key) {
  if (!DATE_RE.test(String(key || ""))) return "";
  const d = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
  try { return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }); } catch (_) { return key; }
}
function prettyStamp(iso) {
  const t = Date.parse(iso); if (!t) return "";
  try { return new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch (_) { return ""; }
}
export function safeLink(u) { return typeof u === "string" && /^https:\/\/[^\s/]+\.[^\s]+$/i.test(u) && !/^https:\/\/[^/]*@/i.test(u) ? u : ""; }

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
      S.posts = j.posts; S.loaded = true; S.error = "";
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

async function send(method, path, body) {
  try {
    const r = await fetch(AUTH + path, { method, credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    return { status: r.status, ok: r.ok, j };
  } catch (_) { return { status: 0, ok: false, j: {} }; }
}
const REPLY_ERR = { 401: "Your login has ended. Log in again to reply.", 402: "Members ($33/mo) can reply to calendar posts.", 429: "You've replied a lot this hour. Try again a little later.", 400: "Write something (up to 1000 characters) first.", 404: "That post is no longer on the calendar." };
const SAVE_ERR = { bad_post_date: "Pick a real date.", bad_title: "Give the post a title.", bad_body: "Write the post body.", body_too_long: "The body is over 8000 characters.", bad_link_url: "Links must start with https://", bad_kind: "Pick a kind.", post_exists: "A post with that id already exists.", forbidden: "Only the Wizard King can post here.", nothing_to_change: "Nothing changed." };

function build() {
  if (ui) return ui;
  const overlay = el("div", "cf-overlay"); overlay.id = "calendar-feed"; overlay.hidden = true;
  const panel = el("div", "cf-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "cf-title");
  const head = el("div", "cf-head");
  const titles = el("div", "cf-titles");
  titles.appendChild(el("p", "cf-eyebrow", "AGENTIC CALENDAR \u00b7 THE KINGDOM'S OWN FEED"));
  const title = el("h2", "cf-title", "Agentic Calendar Feed"); title.id = "cf-title"; titles.appendChild(title);
  titles.appendChild(el("p", "cf-sub", "Every announcement, event and update, pinned to its day. Permanent, editable, no algorithms, no metrics."));
  head.appendChild(titles);
  const x = btn("cf-x", "\u00d7", () => close(), "Close the calendar feed"); x.id = "cf-close"; head.appendChild(x);
  panel.appendChild(head);
  const bar = el("div", "cf-bar");
  const prev = btn("cf-nav", "\u2039", () => shiftMonth(-1), "Previous month"); prev.id = "cf-prev";
  const month = el("span", "cf-month", ""); month.id = "cf-month";
  const next = btn("cf-nav", "\u203a", () => shiftMonth(1), "Next month"); next.id = "cf-next";
  const all = btn("cf-btn", "All posts", () => { S.filter = null; S.editing = null; render(); }); all.id = "cf-all";
  const add = btn("cf-btn cf-primary", "+ New Post", () => { S.editing = "new"; render(); }); add.id = "cf-new"; add.hidden = true;
  bar.appendChild(prev); bar.appendChild(month); bar.appendChild(next); bar.appendChild(all); bar.appendChild(add);
  panel.appendChild(bar);
  const strip = el("div", "cf-strip"); strip.id = "cf-strip"; strip.setAttribute("role", "grid"); panel.appendChild(strip);
  const list = el("div", "cf-list"); list.id = "cf-list"; list.setAttribute("aria-live", "polite"); panel.appendChild(list);
  overlay.appendChild(panel);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  overlay.addEventListener("keydown", (e) => {
    e.stopPropagation();   /* typing in the panel never reaches the hall (WASD, M for pointer lock, R home) */
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key !== "Tab") return;
    const f = Array.from(panel.querySelectorAll("button, a[href], input, textarea, select")).filter((n) => !n.hidden && !n.disabled && n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  overlay.addEventListener("keyup", (e) => e.stopPropagation());
  (document.body || document.documentElement).appendChild(overlay);
  ui = { overlay, panel, month, strip, list, add };
  return ui;
}

function curYM() { if (!S.ym) { const d = new Date(); S.ym = [d.getFullYear(), d.getMonth()]; } return S.ym; }
function shiftMonth(n) { const [y, m] = curYM(); const d = new Date(y, m + n, 1); S.ym = [d.getFullYear(), d.getMonth()]; render(); }
const postsOn = (key) => S.posts.filter((p) => p.post_date === key);

function renderStrip() {
  const u = build(), [y, m] = curYM(), today = keyOf(new Date());
  u.month.textContent = MONTHS[m].charAt(0) + MONTHS[m].slice(1).toLowerCase() + " " + y;
  u.strip.textContent = "";
  DAYS.forEach((d) => u.strip.appendChild(el("span", "cf-dow", d.charAt(0) + d.slice(1, 3).toLowerCase())));
  monthGrid(y, m).forEach((c) => {
    const n = postsOn(c.key).length;
    const b = btn("cf-day" + (c.inMonth ? "" : " cf-out") + (n ? " cf-lit" : "") + (c.key === today ? " cf-today" : "") + (S.filter === c.key ? " cf-on" : ""), String(c.d),
      () => { S.filter = S.filter === c.key ? null : c.key; S.editing = null; if (!c.inMonth) S.ym = [c.y, c.m]; render(); },
      prettyDate(c.key) + (n ? ", " + n + (n === 1 ? " post" : " posts") : ", no posts"));
    b.setAttribute("data-date", c.key);
    if (n) b.appendChild(el("span", "cf-dot", ""));
    u.strip.appendChild(b);
  });
}

function editor(post) {
  const isNew = !post, p = post || { post_date: S.filter || keyOf(new Date()), post_time: "", kind: "announcement", title: "", body: "", link_label: "", link_url: "", author_name: "Wizard King" };
  const f = el("form", "cf-editor"); f.id = isNew ? "cf-editor-new" : "cf-editor-" + p.id; f.noValidate = true;
  f.appendChild(el("p", "cf-ed-title", isNew ? "New calendar post" : "Improve this post (rev " + (p.revision || 1) + " \u2192 " + ((p.revision || 1) + 1) + ")"));
  const field = (label, node) => { const l = el("label", "cf-field"); l.appendChild(el("span", "cf-lab", label)); l.appendChild(node); f.appendChild(l); return node; };
  const inp = (type, val, max) => { const i = el("input", "cf-in"); i.type = type; i.value = val == null ? "" : String(val); if (max) i.maxLength = max; return i; };
  const date = field("Day", inp("date", p.post_date));
  const time = field("Time (optional)", inp("text", p.post_time, 32)); time.placeholder = "10:17 AM CT";
  const kind = field("Kind", el("select", "cf-in"));
  Object.keys(KIND_LABEL).forEach((k) => { const o = el("option", "", KIND_LABEL[k]); o.value = k; if (k === p.kind) o.selected = true; kind.appendChild(o); });
  const ttl = field("Title", inp("text", p.title, 140));
  const body = field("Post", el("textarea", "cf-in cf-ta")); body.value = p.body || ""; body.maxLength = 8000; body.rows = 6;
  const ll = field("Link label (optional)", inp("text", p.link_label, 60));
  const lu = field("Link (https://, optional)", inp("url", p.link_url, 500));
  const au = field("Posted as", inp("text", p.author_name, 64));
  const note = el("p", "cf-note", ""); note.setAttribute("role", "status");
  const row = el("div", "cf-row");
  const save = el("button", "cf-btn cf-primary", isNew ? "Publish post" : "Save changes"); save.type = "submit";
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
    const data = { post_date: date.value, post_time: time.value.trim() || null, kind: kind.value, title: ttl.value, body: body.value, link_label: ll.value.trim() || null, link_url: url || null, author_name: au.value.trim() || "Wizard King" };
    save.disabled = true; note.textContent = isNew ? "Publishing\u2026" : "Saving\u2026";
    const r = isNew ? await send("POST", "/api/calendar/posts", data) : await send("PATCH", "/api/calendar/posts/" + encodeURIComponent(p.id), data);
    save.disabled = false;
    if (!r.ok) { note.textContent = SAVE_ERR[r.j.error] || (r.status === 401 ? "Your login has ended. Log in again." : "Could not save just now."); return; }
    S.editing = null; S.filter = data.post_date; S.ym = [+data.post_date.slice(0, 4), +data.post_date.slice(5, 7) - 1];
    await load();
  });
  setTimeout(() => { try { ttl.focus(); } catch (_) {} }, 0);
  return f;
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
  } else {
    const p = el("div", "cf-member-prompt");
    p.appendChild(el("span", "", "Members ($33/mo) can reply to calendar posts."));
    p.appendChild(btn("cf-btn cf-gold", who.signedIn ? "Become a member" : "Log in or join", () => {
      close();
      const id = who.signedIn ? "join-membership-btn" : "login-btn";
      setTimeout(() => { const b = document.getElementById(id); if (b && b.click) b.click(); }, 0);
    }));
    box.appendChild(p);
  }
  return box;
}

function card(post, who) {
  if (S.editing === post.id && who.owner) return editor(post);
  const a = el("article", "cf-card cf-kind-" + (KIND_LABEL[post.kind] ? post.kind : "announcement")); a.setAttribute("data-post", post.id);
  const meta = el("p", "cf-meta");
  meta.appendChild(el("span", "cf-badge cf-kind", KIND_LABEL[post.kind] || "Post"));
  meta.appendChild(el("span", "cf-date", prettyDate(post.post_date) + (post.post_time ? " \u00b7 " + post.post_time : "")));
  if ((post.revision || 1) > 1) meta.appendChild(el("span", "cf-edited", "Edited \u00b7 rev " + post.revision));
  if (who.owner) meta.appendChild(btn("cf-btn cf-edit", "Edit", () => { S.editing = post.id; render(); }, "Edit " + post.title));
  a.appendChild(meta);
  a.appendChild(el("h3", "cf-post-title", post.title));
  a.appendChild(el("p", "cf-body", post.body));
  const link = safeLink(post.link_url);
  if (link) { const l = el("a", "cf-btn cf-gold cf-link", post.link_label || "Open link"); l.href = link; l.target = "_blank"; l.rel = "noopener noreferrer"; a.appendChild(l); }
  a.appendChild(el("p", "cf-by", "Posted by " + (post.author_name || "Clover Kingdom")));
  a.appendChild(replyBlock(post, who));
  return a;
}

export function render() {
  const u = build(), who = viewer();
  u.add.hidden = !who.owner;
  renderStrip();
  u.list.textContent = "";
  if (S.editing === "new" && who.owner) u.list.appendChild(editor(null));
  if (!S.loaded) { u.list.appendChild(el("p", "cf-empty", S.error || "Loading the calendar feed\u2026")); return; }
  const shown = S.filter ? postsOn(S.filter) : S.posts;
  u.list.appendChild(el("p", "cf-count-line", S.filter ? prettyDate(S.filter) : "All posts \u00b7 newest first"));
  if (!shown.length) u.list.appendChild(el("p", "cf-empty", S.filter ? "Nothing posted on this day." : "No posts on the calendar yet."));
  shown.forEach((p) => u.list.appendChild(card(p, who)));
}

export function open(date) {
  const u = build();
  if (typeof date === "string" && DATE_RE.test(date)) { S.filter = date; S.ym = [+date.slice(0, 4), +date.slice(5, 7) - 1]; }
  try { if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock(); } catch (_) {}
  if (u.overlay.hidden) { lastFocus = document.activeElement; u.overlay.hidden = false; }
  S.open = true;
  try { document.body.classList.add("ckw-calfeed-open"); } catch (_) {}
  render();
  if (!S.loaded) load();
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
export function state() { return { open: S.open, loaded: S.loaded, posts: S.posts.length, filter: S.filter, error: S.error }; }
export const posts = () => S.posts.map((p) => ({ ...p, replies: (p.replies || []).slice() }));

const api = { open, close, applyAction, refresh: load, posts, state, render };
try {
  window.sageCalendarFeed = api;
  window.addEventListener("ckw:calendar-click", () => open());
  window.addEventListener("ckw:calendar-action", (ev) => { if (ev && ev.detail) applyAction(ev.detail); });
  window.addEventListener("ckw:me", () => { if (S.open) render(); });
  load();
} catch (_) {}
export default api;
