// AGENTIC CALENDAR FEED (Saint Chevalier 2026-12-12: "our own webverse into our social media ... posts exist in the calendar ... forever,
// we can even go back and fix posts" and "we gotta add a way for others to [interact]"). Additive: tables from migration 0011 only.
// Public read (no metrics: no likes, no views, no counts beyond the post list itself). Owner creates and edits (revision += 1).
// Paid Members and the owner reply (plain text, clamped, rendered with textContent on the site). Nothing here deletes a row:
// "archived = 1" hides a post from the public list and can be undone.
// Dec 13 (0012): visibility public | member (guests get public only; paid Members and the owner get both), event_date / event_time
// (the day an activity sits on), allow_signup and calendar_signups (Sign Up / Leave: an RSVP roster, never likes, views or counters
// of attention). Paid Members schedule member-only activities (5 a day) and edit or archive their own; the owner does everything.
// member_id / author_key never leave the worker; names that look like an email show as "Member".

// Dec 13 (migration 0012, t4290u): activities, main quests and milestones; the Dec 12 kinds stay valid for old posts.
export const POST_KINDS = Object.freeze(["activity", "quest", "milestone", "update", "announcement", "event", "drop"]);
export const MEMBER_KIND = "activity";
// 2027-01-02 (0041): 'owner' rows reach only the MK#0 owner through the standard login. Guests, unpaid logins and paid Members never get them.
export const VISIBILITIES = Object.freeze(["public", "member", "owner"]);
export const MAX_QUEST_TEXT = 1000;
// A quest placeholder label is a number only ("Quest III"), so the label itself can never carry the real name.
export const QUEST_LABEL_RE = /^Quest (?:[IVXLCDM]{1,8}|\d{1,4})$/;
const QUEST_TEXT_FIELDS = ["quest_prereqs", "quest_resources", "quest_tools"];
export const MAX_NOTE = 160;
export const MEMBER_POSTS_PER_DAY = 5;
export const SIGNUPS_PER_HOUR = 30;
export const MAX_TITLE = 140;
export const MAX_POST_BODY = 8000;
export const MAX_REPLY_BODY = 1000;
export const MAX_LINK_LABEL = 60;
export const REPLIES_PER_HOUR = 10;
export const MAX_POSTS = 500;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;
const ID_RE = /^[a-z0-9][a-z0-9_-]{2,79}$/;

const rand = (n = 12) => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
};

/* one line, no control characters; multi-line keeps \n (bodies) */
export function cleanText(s, max, { multiline = false } = {}) {
  if (typeof s !== "string") return "";
  let t = s.replace(/\r\n?/g, "\n").replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, multiline ? "" : " ");
  if (multiline) t = t.replace(/\n{3,}/g, "\n\n");
  else t = t.replace(/\s+/g, " ");
  return t.trim().slice(0, max);
}
export function validDate(s) {
  const m = DATE_RE.exec(String(s || ""));
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
export function validMonth(s) { const m = MONTH_RE.exec(String(s || "")); return !!m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 2000 && +m[1] <= 2100; }
/* https only, a real host, no credentials, no whitespace (rejects javascript:, data:, http:, //host, etc.) */
export function safeHttpsUrl(s) {
  if (typeof s !== "string") return null;
  const t = s.trim();
  if (!t || t.length > 500 || /\s/.test(t) || !/^https:\/\//i.test(t)) return null;
  let u;
  try { u = new URL(t); } catch (_) { return null; }
  if (u.protocol !== "https:" || !u.hostname || !u.hostname.includes(".") || u.username || u.password) return null;
  return u.toString();
}

/* create: body = { title, body, post_date | event_date, post_time?, event_time?, kind?, visibility?, allow_signup?, link_url?, link_label?, author_name?, id? } */
export function validatePostInput(b, { partial = false } = {}) {
  if (!b || typeof b !== "object") return { ok: false, error: "bad_input" };
  const f = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;
  if (has("event_date") && b.event_date !== null && b.event_date !== "" && !validDate(b.event_date)) return { ok: false, error: "bad_event_date" };
  const pd = !partial && !has("post_date") && has("event_date") ? b.event_date : b.post_date;
  if (!partial || has("post_date")) { if (!validDate(pd)) return { ok: false, error: "bad_post_date" }; f.post_date = pd; }
  if (has("event_date")) f.event_date = b.event_date === null || b.event_date === "" ? (partial ? null : f.post_date) : b.event_date;
  else if (!partial) f.event_date = f.post_date;
  if (!partial || has("title")) { const t = cleanText(b.title, MAX_TITLE); if (!t) return { ok: false, error: "bad_title" }; f.title = t; }
  if (!partial || has("body")) {
    if (typeof b.body === "string" && b.body.length > MAX_POST_BODY) return { ok: false, error: "body_too_long" };
    const t = cleanText(b.body, MAX_POST_BODY, { multiline: true }); if (!t) return { ok: false, error: "bad_body" }; f.body = t;
  }
  if (has("post_time")) { f.post_time = b.post_time === null || b.post_time === "" ? null : cleanText(b.post_time, 32) || null; }
  else if (!partial) f.post_time = null;
  if (has("event_time")) { f.event_time = b.event_time === null || b.event_time === "" ? null : cleanText(b.event_time, 32) || null; }
  else if (!partial) f.event_time = f.post_time;
  if (has("kind")) { if (!POST_KINDS.includes(b.kind)) return { ok: false, error: "bad_kind" }; f.kind = b.kind; }
  else if (!partial) f.kind = "activity";
  if (has("visibility")) { if (!VISIBILITIES.includes(b.visibility)) return { ok: false, error: "bad_visibility" }; f.visibility = b.visibility; }
  else if (!partial) f.visibility = "public";
  if (has("allow_signup")) {
    if (!(b.allow_signup === 0 || b.allow_signup === 1 || b.allow_signup === true || b.allow_signup === false)) return { ok: false, error: "bad_allow_signup" };
    f.allow_signup = b.allow_signup === true || b.allow_signup === 1 ? 1 : 0;
  } else if (!partial) f.allow_signup = 1;
  if (has("link_url")) {
    if (b.link_url === null || b.link_url === "") f.link_url = null;
    else { const u = safeHttpsUrl(b.link_url); if (!u) return { ok: false, error: "bad_link_url" }; f.link_url = u; }
  } else if (!partial) f.link_url = null;
  if (has("link_label")) f.link_label = b.link_label === null || b.link_label === "" ? null : cleanText(b.link_label, MAX_LINK_LABEL) || null;
  else if (!partial) f.link_label = null;
  if (has("author_name")) { const a = cleanText(b.author_name, 64); if (!a) return { ok: false, error: "bad_author" }; f.author_name = a; }
  else if (!partial) f.author_name = "Wizard King";
  if (has("quest_label")) {
    if (b.quest_label === null || b.quest_label === "") f.quest_label = null;
    else { const q = cleanText(b.quest_label, 24); if (!QUEST_LABEL_RE.test(q)) return { ok: false, error: "bad_quest_label" }; f.quest_label = q; }
  } else if (!partial) f.quest_label = null;
  for (const k of QUEST_TEXT_FIELDS) {
    if (has(k)) {
      if (typeof b[k] === "string" && b[k].length > MAX_QUEST_TEXT + 200) return { ok: false, error: "quest_text_too_long" };
      f[k] = b[k] === null || b[k] === "" ? null : cleanText(b[k], MAX_QUEST_TEXT, { multiline: true }) || null;
    } else if (!partial) f[k] = null;
  }
  if (partial && has("archived")) {
    if (!(b.archived === 0 || b.archived === 1 || b.archived === true || b.archived === false)) return { ok: false, error: "bad_archived" };
    f.archived = b.archived === true || b.archived === 1 ? 1 : 0;
  }
  if (!partial) {
    if (has("id")) { if (typeof b.id !== "string" || !ID_RE.test(b.id)) return { ok: false, error: "bad_id" }; f.id = b.id; }
    else f.id = "post_" + rand(10);
  }
  if (partial && !Object.keys(f).length) return { ok: false, error: "nothing_to_change" };
  return { ok: true, fields: f };
}

/* a public display name: one line, clamped, and never an email address */
export function safeName(s, fallback = "Member") {
  const t = cleanText(typeof s === "string" ? s : "", 64);
  return !t || t.includes("@") ? fallback : t;
}

const POST_COLS = "id, post_date, post_time, kind, title, body, link_label, link_url, author_name, created_at, updated_at, revision, archived, visibility, event_date, event_time, allow_signup, author_key, " +
  "quest_label, quest_public_ref, quest_prereqs, quest_resources, quest_tools, quest_public_unlocked";
const visOut = (v) => (v === "owner" ? "owner" : v === "member" ? "member" : "public");
export function publicPost(r) {
  return {
    id: r.id, post_date: r.post_date, post_time: r.post_time || null, kind: r.kind, title: r.title, body: r.body,
    link_label: r.link_label || null, link_url: r.link_url || null, author_name: r.author_name,
    created_at: r.created_at, updated_at: r.updated_at, revision: Number(r.revision) || 1, archived: Number(r.archived) ? 1 : 0,
    visibility: visOut(r.visibility), event_date: r.event_date || r.post_date, event_time: r.event_time || r.post_time || null,
    allow_signup: r.allow_signup === undefined || r.allow_signup === null ? 1 : (Number(r.allow_signup) ? 1 : 0),
    ...(r.kind === "quest" ? { quest: { label: r.quest_label || null, prerequisites: r.quest_prereqs || null, resources: r.quest_resources || null, tools: r.quest_tools || null, public_unlocked: Number(r.quest_public_unlocked) ? 1 : 0 } } : {}),
  };
}
/* Quest lock (spec 17.2): a quest shows its real name only to the owner, to members the owner granted, or to everyone after the owner
   sets quest_public_unlocked by hand (only after Knight verifies a leak). Never unlocked by any automatic match. */
export const questLocked = (r, v) => r.kind === "quest" && !Number(r.quest_public_unlocked) && !(v && v.owner) && !(v && v.questGrants && v.questGrants.has(r.id));
/* The separate public projection for a locked quest. Built ONLY from this allowlist: no title, body, link, author, id or secret, not
   even hidden or encoded. updates: [{ date, body }] from audience 'public' rows only. */
export function questPlaceholder(r, label, publicUpdates = []) {
  return {
    id: "quest-" + String(r.quest_public_ref || ""), kind: "quest", locked: true, title: label,
    post_date: r.post_date, event_date: r.event_date || r.post_date, event_time: r.event_time || r.post_time || null, became_real: r.post_date,
    visibility: "public", allow_signup: 0,
    prerequisites: r.quest_prereqs || null, resources: r.quest_resources || null, tools: r.quest_tools || null,
    updates: publicUpdates.map((u) => ({ date: u.update_date, body: u.body })),
    replies: [], signups: [], signup_count: 0,
  };
}
const ROMAN = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function roman(n) { let s = "", x = Math.max(1, Math.min(3999, Math.floor(n))); for (const [v, c] of ROMAN) while (x >= v) { s += c; x -= v; } return s; }
/* "Quest N" labels in creation order over every non-archived quest (stable for everyone), unless the owner set a number label */
async function questLabels(env) {
  const res = await env.DB.prepare("SELECT id, quest_label FROM calendar_posts WHERE kind = 'quest' AND archived = 0 ORDER BY created_at ASC, id ASC").all();
  const rows = (res && res.results) || [];
  return new Map(rows.map((r, i) => [r.id, r.quest_label && QUEST_LABEL_RE.test(r.quest_label) ? r.quest_label : "Quest " + roman(i + 1)]));
}
export async function questGrantsFor(env, memberKey) {
  if (!memberKey) return new Set();
  const res = await env.DB.prepare("SELECT post_id FROM calendar_quest_members WHERE member_id = ? AND revoked_at IS NULL").bind(memberKey).all();
  return new Set(((res && res.results) || []).map((r) => r.post_id));
}
async function questUpdatesFor(env, ids, publicOnly) {
  const out = new Map(ids.map((id) => [id, []]));
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90), q = chunk.map(() => "?").join(", ");
    const rr = await env.DB.prepare("SELECT id, post_id, author_name, update_date, body, audience, created_at FROM calendar_quest_updates WHERE post_id IN (" + q + ")" +
      (publicOnly ? " AND audience = 'public'" : "") + " ORDER BY update_date ASC, created_at ASC").bind(...chunk).all();
    for (const r of (rr && rr.results) || []) { const a = out.get(r.post_id); if (a) a.push(r); }
  }
  return out;
}
const questUpdateOut = (u) => ({ id: u.id, date: u.update_date, body: u.body, audience: u.audience === "public" ? "public" : "quest", author_name: safeName(u.author_name), created_at: u.created_at });
/* Which visibilities a viewer may read. Fail closed: anything not flagged member reads public only. */
export function visibleTo(v) { return v && v.owner ? ["public", "member", "owner"] : v && v.member ? ["public", "member"] : ["public"]; }
/* replies never expose member_key */
export function publicReply(r) {
  /* Knight 2026-12-28 (Dec 13 amber): older reply rows saved before safeName() may hold an email-looking name.
     Filter again on the way out, so guests never see one. The owner's own label stays as saved. */
  const name = r.author_role === "owner" ? r.author_name : safeName(r.author_name);
  return { id: r.id, post_id: r.post_id, author_name: name, author_role: r.author_role === "owner" ? "owner" : "member", body: r.body, created_at: r.created_at };
}
/* sign-ups never expose member_id. Guests see names only; Members and the owner also see the note and when. */
function signupOut(r, member) {
  const o = { display_name: safeName(r.display_name) };
  if (member) { o.note = r.note || null; o.created_at = r.created_at; }
  return o;
}

/* viewer: { member: boolean (paid Member or owner), owner?: boolean, memberKey?: string, questGrants?: Set<post id> } */
const DAY = "COALESCE(event_date, post_date)";
export async function listPosts(env, { month, date, viewer } = {}) {
  const v = viewer || { member: false };
  const vis = visibleTo(v);
  let sql = "SELECT " + POST_COLS + " FROM calendar_posts WHERE archived = 0 AND visibility IN (" + vis.map(() => "?").join(", ") + ")";
  const binds = [...vis];
  if (date) { sql += " AND " + DAY + " = ?"; binds.push(date); }
  else if (month) { sql += " AND " + DAY + " >= ? AND " + DAY + " <= ?"; binds.push(month + "-01", month + "-31"); }
  sql += " ORDER BY " + DAY + " DESC, created_at DESC LIMIT " + MAX_POSTS;
  const res = await env.DB.prepare(sql).bind(...binds).all();
  const rows = ((res && res.results) || []).filter((r) => vis.includes(r.visibility || "public"));
  if (!rows.length) return [];
  const locked = rows.filter((r) => questLocked(r, v)), open = rows.filter((r) => !questLocked(r, v));
  const labels = locked.length ? await questLabels(env) : new Map();
  const pubUps = locked.length ? await questUpdatesFor(env, locked.map((r) => r.id), true) : new Map();
  const openQuests = open.filter((r) => r.kind === "quest").map((r) => r.id);
  const allUps = openQuests.length ? await questUpdatesFor(env, openQuests, false) : new Map();
  const posts = open.map((r) => ({ ...publicPost(r), mine: !!(v.memberKey && r.author_key && r.author_key === v.memberKey) }));
  const ids = posts.map((p) => p.id);
  const byPost = new Map(ids.map((id) => [id, []]));
  const ups = new Map(ids.map((id) => [id, []]));
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90), q = chunk.map(() => "?").join(", ");
    const rr = await env.DB.prepare("SELECT id, post_id, author_name, author_role, body, created_at FROM calendar_replies WHERE post_id IN (" + q + ") ORDER BY created_at ASC, id ASC").bind(...chunk).all();
    for (const r of (rr && rr.results) || []) { const a = byPost.get(r.post_id); if (a) a.push(publicReply(r)); }
    const sr = await env.DB.prepare("SELECT post_id, member_id, display_name, note, created_at FROM calendar_signups WHERE post_id IN (" + q + ") ORDER BY created_at ASC, id ASC").bind(...chunk).all();
    for (const r of (sr && sr.results) || []) { const a = ups.get(r.post_id); if (a) a.push(r); }
  }
  const full = new Map(posts.map((p) => {
    const s = ups.get(p.id) || [];
    const out = { ...p, replies: byPost.get(p.id) || [], signup_count: s.length, signups: s.map((r) => signupOut(r, v.member)) };
    if (v.member) out.signed_up_by_me = !!(v.memberKey && s.some((r) => r.member_id === v.memberKey));
    if (!v.memberKey) delete out.mine;
    if (p.kind === "quest" && allUps.has(p.id)) out.quest_updates = allUps.get(p.id).map(questUpdateOut);
    return [p.id, out];
  }));
  /* keep the SQL order; locked quests come out of the separate placeholder projection */
  return rows.map((r) => (questLocked(r, v) ? questPlaceholder(r, labels.get(r.id) || "Quest", pubUps.get(r.id) || []) : full.get(r.id)));
}
/* the number of quests a viewer's calendar holds (Guests see the count, spec 17.2) */
export async function questCount(env, viewer) {
  const vis = visibleTo(viewer);
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM calendar_posts WHERE kind = 'quest' AND archived = 0 AND visibility IN (" + vis.map(() => "?").join(", ") + ")").bind(...vis).first();
  return Number(r && r.n) || 0;
}

async function getRow(env, id) { return env.DB.prepare("SELECT " + POST_COLS + " FROM calendar_posts WHERE id = ?").bind(id).first(); }
export async function getPost(env, id) {
  const r = await getRow(env, id);
  return r ? publicPost(r) : null;
}
async function repliesFor(env, id) {
  const rr = await env.DB.prepare("SELECT id, post_id, author_name, author_role, body, created_at FROM calendar_replies WHERE post_id = ? ORDER BY created_at ASC, id ASC").bind(id).all();
  return ((rr && rr.results) || []).map(publicReply);
}
async function signupsFor(env, id) {
  const sr = await env.DB.prepare("SELECT post_id, member_id, display_name, note, created_at FROM calendar_signups WHERE post_id = ? ORDER BY created_at ASC, id ASC").bind(id).all();
  return (sr && sr.results) || [];
}
/* May this caller act on / see the full row? Owner rows: owner only. Member rows: paid Member or owner (the caller checked paid).
   Locked quests: owner or a granted member only. Anything else: no such post. */
export async function canSeeFull(env, row, who) {
  if (!row) return false;
  if (row.visibility === "owner" && !(who && who.owner)) return false;
  if (row.kind === "quest" && !Number(row.quest_public_unlocked) && !(who && who.owner)) {
    const g = await questGrantsFor(env, who && who.memberKey);
    if (!g.has(row.id)) return false;
  }
  return true;
}
async function fullPost(env, id, who) {
  const row = await getRow(env, id);
  const post = publicPost(row);
  const s = await signupsFor(env, id);
  return { ...post, mine: !!(who && who.memberKey && row.author_key === who.memberKey), replies: await repliesFor(env, id), signup_count: s.length,
    signups: s.map((r) => signupOut(r, true)), signed_up_by_me: !!(who && who.memberKey && s.some((r) => r.member_id === who.memberKey)) };
}

/* who: { memberKey, name, owner: boolean } (the caller already checked: paid Member or owner).
   Non-owners: visibility is always 'member', kind is always 'activity', author_name is their own name, 5 new posts a day, no custom id. */
export async function createPost(env, input, nowIso, who = { owner: true }) {
  const owner = !!who.owner;
  if (!owner && input && typeof input === "object") {
    if (input.visibility === "public") return { status: 403, error: "members_post_member_only" };
    if (input.kind !== undefined && input.kind !== MEMBER_KIND) return { status: 403, error: "members_post_activities_only" };
    if (input.id !== undefined) return { status: 400, error: "bad_id" };
    if (input.visibility === "owner") return { status: 403, error: "owner_only" };
    input = { ...input }; delete input.quest_label; for (const k of QUEST_TEXT_FIELDS) delete input[k];
  }
  const v = validatePostInput(input);
  if (!v.ok) return { status: 400, error: v.error };
  const f = v.fields;
  if (!owner) {
    f.visibility = "member"; f.kind = MEMBER_KIND; f.author_name = safeName(who.name);
    const since = new Date(Date.parse(nowIso) - 86400e3).toISOString();
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM calendar_posts WHERE author_key = ? AND created_at >= ?").bind(who.memberKey, since).first();
    if (c && Number(c.n) >= MEMBER_POSTS_PER_DAY) return { status: 429, error: "schedule_rate_limited" };
  }
  if (await getPost(env, f.id)) return { status: 409, error: "post_exists" };
  await env.DB.prepare("INSERT INTO calendar_posts (id, post_date, post_time, kind, title, body, link_label, link_url, author_name, created_at, updated_at, revision, archived, visibility, event_date, event_time, allow_signup, author_key, quest_label, quest_public_ref, quest_prereqs, quest_resources, quest_tools) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(f.id, f.post_date, f.post_time, f.kind, f.title, f.body, f.link_label, f.link_url, f.author_name, nowIso, nowIso, f.visibility, f.event_date, f.event_time, f.allow_signup, who.memberKey || null,
      f.quest_label, rand(8), f.quest_prereqs, f.quest_resources, f.quest_tools).run();
  return { status: 201, post: await fullPost(env, f.id, who) };
}

const EDITABLE = ["post_date", "post_time", "kind", "title", "body", "link_label", "link_url", "author_name", "archived", "visibility", "event_date", "event_time", "allow_signup", "quest_label", ...QUEST_TEXT_FIELDS];
export async function patchPost(env, id, input, nowIso, who = { owner: true }) {
  if (typeof id !== "string" || !ID_RE.test(id)) return { status: 404, error: "no_such_post" };
  const row = await getRow(env, id);
  if (!row) return { status: 404, error: "no_such_post" };
  if (!who.owner) {
    if (!who.memberKey || row.author_key !== who.memberKey || row.visibility === "owner") return { status: 403, error: "forbidden" };
    if (input && typeof input === "object") {
      input = { ...input }; delete input.quest_label; for (const k of QUEST_TEXT_FIELDS) delete input[k];
      if (input.visibility !== undefined && input.visibility !== "member") return { status: 403, error: "members_post_member_only" };
      if (input.kind !== undefined && input.kind !== MEMBER_KIND) return { status: 403, error: "members_post_activities_only" };
      if (input.author_name !== undefined) { input = { ...input }; delete input.author_name; }
    }
  }
  const v = validatePostInput(input, { partial: true });
  if (!v.ok) return { status: 400, error: v.error };
  if (v.fields.event_date === null) v.fields.event_date = v.fields.post_date || row.post_date;
  const keys = EDITABLE.filter((k) => Object.prototype.hasOwnProperty.call(v.fields, k));
  if (!keys.length) return { status: 400, error: "nothing_to_change" };
  const sets = keys.map((k) => k + " = ?").join(", ");
  await env.DB.prepare("UPDATE calendar_posts SET " + sets + ", updated_at = ?, revision = revision + 1 WHERE id = ?")
    .bind(...keys.map((k) => v.fields[k]), nowIso, id).run();
  return { status: 200, post: await fullPost(env, id, who) };
}

/* who: { memberKey, name, role: "owner" | "member" } (the caller already checked paid member or owner) */
export async function createReply(env, postId, who, input, nowIso) {
  if (typeof postId !== "string" || !ID_RE.test(postId)) return { status: 404, error: "no_such_post" };
  const row = await getRow(env, postId);
  if (!row || !(await canSeeFull(env, row, { owner: who.role === "owner", memberKey: who.memberKey }))) return { status: 404, error: "no_such_post" };
  const post = publicPost(row);
  if (!post || post.archived) return { status: 404, error: "no_such_post" };
  const raw = input && typeof input.body === "string" ? input.body : "";
  if (raw.length > MAX_REPLY_BODY + 200) return { status: 400, error: "reply_too_long" };
  const body = cleanText(raw, MAX_REPLY_BODY + 1, { multiline: true });
  if (!body) return { status: 400, error: "empty_reply" };
  if (body.length > MAX_REPLY_BODY) return { status: 400, error: "reply_too_long" };
  if (who.role !== "owner") {
    const since = new Date(Date.parse(nowIso) - 3600e3).toISOString();
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM calendar_replies WHERE member_key = ? AND created_at >= ?").bind(who.memberKey, since).first();
    if (c && Number(c.n) >= REPLIES_PER_HOUR) return { status: 429, error: "reply_rate_limited" };
  }
  const reply = { id: "rep_" + rand(10), post_id: postId, member_key: who.memberKey, author_name: who.role === "owner" ? (cleanText(who.name, 64) || "Wizard King") : safeName(who.name), author_role: who.role === "owner" ? "owner" : "member", body, created_at: nowIso };
  await env.DB.prepare("INSERT INTO calendar_replies (id, post_id, member_key, author_name, author_role, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(reply.id, reply.post_id, reply.member_key, reply.author_name, reply.author_role, reply.body, reply.created_at).run();
  return { status: 201, reply: publicReply(reply) };
}

/* Sign Up (idempotent: a second call only updates the note). who: { memberKey, name, owner } — caller checked paid Member or owner. */
export async function signUp(env, postId, who, input, nowIso) {
  if (typeof postId !== "string" || !ID_RE.test(postId)) return { status: 404, error: "no_such_post" };
  const row = await getRow(env, postId);
  if (!row || !(await canSeeFull(env, row, who))) return { status: 404, error: "no_such_post" };
  const post = publicPost(row);
  if (!post || post.archived) return { status: 404, error: "no_such_post" };
  if (!post.allow_signup) return { status: 409, error: "signup_closed" };
  const rawNote = input && typeof input.note === "string" ? input.note : "";
  if (rawNote.length > MAX_NOTE + 40) return { status: 400, error: "note_too_long" };
  const note = cleanText(rawNote, MAX_NOTE + 1);
  if (note.length > MAX_NOTE) return { status: 400, error: "note_too_long" };
  if (!who.owner) {
    const since = new Date(Date.parse(nowIso) - 3600e3).toISOString();
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM calendar_signups WHERE member_id = ? AND created_at >= ?").bind(who.memberKey, since).first();
    if (c && Number(c.n) >= SIGNUPS_PER_HOUR) return { status: 429, error: "signup_rate_limited" };
  }
  await env.DB.prepare("INSERT INTO calendar_signups (id, post_id, member_id, display_name, note, created_at) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(post_id, member_id) DO UPDATE SET note = excluded.note, display_name = excluded.display_name")
    .bind("sgn_" + rand(10), postId, who.memberKey, safeName(who.name), note || null, nowIso).run();
  return { status: 200, post: await fullPost(env, postId, who) };
}
/* Leave: removes only the caller's own sign-up row (operational RSVP state; nothing else is ever deleted). */
export async function leave(env, postId, who) {
  if (typeof postId !== "string" || !ID_RE.test(postId)) return { status: 404, error: "no_such_post" };
  const row = await getRow(env, postId);
  if (!row || !(await canSeeFull(env, row, who))) return { status: 404, error: "no_such_post" };
  const post = publicPost(row);
  if (!post) return { status: 404, error: "no_such_post" };
  await env.DB.prepare("DELETE FROM calendar_signups WHERE post_id = ? AND member_id = ?").bind(postId, who.memberKey).run();
  return { status: 200, post: await fullPost(env, postId, who) };
}

export const CALENDAR_POST_ROUTE = /^\/api\/calendar\/posts\/([a-z0-9][a-z0-9_-]{2,79})$/;
export const CALENDAR_REPLY_ROUTE = /^\/api\/calendar\/posts\/([a-z0-9][a-z0-9_-]{2,79})\/replies$/;
export { getRow as getPostRow, rand as randomHex };
export const CALENDAR_SIGNUP_ROUTE = /^\/api\/calendar\/posts\/([a-z0-9][a-z0-9_-]{2,79})\/signup$/;
