// AGENTIC CALENDAR FEED (Jacob 2026-12-12: "our own webverse into our social media ... posts exist in the calendar ... forever,
// we can even go back and fix posts" and "we gotta add a way for others to [interact]"). Additive: tables from migration 0011 only.
// Public read (no metrics: no likes, no views, no counts beyond the post list itself). Owner creates and edits (revision += 1).
// Paid Members and the owner reply (plain text, clamped, rendered with textContent on the site). Nothing here deletes a row:
// "archived = 1" hides a post from the public list and can be undone.

export const POST_KINDS = Object.freeze(["announcement", "event", "drop", "update"]);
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

/* create: body = { title, body, post_date, post_time?, kind?, link_url?, link_label?, author_name?, id? } -> { ok, fields } | { ok:false, error } */
export function validatePostInput(b, { partial = false } = {}) {
  if (!b || typeof b !== "object") return { ok: false, error: "bad_input" };
  const f = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;
  if (!partial || has("post_date")) { if (!validDate(b.post_date)) return { ok: false, error: "bad_post_date" }; f.post_date = b.post_date; }
  if (!partial || has("title")) { const t = cleanText(b.title, MAX_TITLE); if (!t) return { ok: false, error: "bad_title" }; f.title = t; }
  if (!partial || has("body")) {
    if (typeof b.body === "string" && b.body.length > MAX_POST_BODY) return { ok: false, error: "body_too_long" };
    const t = cleanText(b.body, MAX_POST_BODY, { multiline: true }); if (!t) return { ok: false, error: "bad_body" }; f.body = t;
  }
  if (has("post_time")) { f.post_time = b.post_time === null || b.post_time === "" ? null : cleanText(b.post_time, 32) || null; }
  else if (!partial) f.post_time = null;
  if (has("kind")) { if (!POST_KINDS.includes(b.kind)) return { ok: false, error: "bad_kind" }; f.kind = b.kind; }
  else if (!partial) f.kind = "announcement";
  if (has("link_url")) {
    if (b.link_url === null || b.link_url === "") f.link_url = null;
    else { const u = safeHttpsUrl(b.link_url); if (!u) return { ok: false, error: "bad_link_url" }; f.link_url = u; }
  } else if (!partial) f.link_url = null;
  if (has("link_label")) f.link_label = b.link_label === null || b.link_label === "" ? null : cleanText(b.link_label, MAX_LINK_LABEL) || null;
  else if (!partial) f.link_label = null;
  if (has("author_name")) { const a = cleanText(b.author_name, 64); if (!a) return { ok: false, error: "bad_author" }; f.author_name = a; }
  else if (!partial) f.author_name = "Wizard King";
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

const POST_COLS = "id, post_date, post_time, kind, title, body, link_label, link_url, author_name, created_at, updated_at, revision, archived";
export function publicPost(r) {
  return {
    id: r.id, post_date: r.post_date, post_time: r.post_time || null, kind: r.kind, title: r.title, body: r.body,
    link_label: r.link_label || null, link_url: r.link_url || null, author_name: r.author_name,
    created_at: r.created_at, updated_at: r.updated_at, revision: Number(r.revision) || 1, archived: Number(r.archived) ? 1 : 0,
  };
}
/* replies never expose member_key */
export function publicReply(r) {
  return { id: r.id, post_id: r.post_id, author_name: r.author_name, author_role: r.author_role === "owner" ? "owner" : "member", body: r.body, created_at: r.created_at };
}

export async function listPosts(env, { month, date } = {}) {
  let sql = "SELECT " + POST_COLS + " FROM calendar_posts WHERE archived = 0";
  const binds = [];
  if (date) { sql += " AND post_date = ?"; binds.push(date); }
  else if (month) { sql += " AND post_date >= ? AND post_date <= ?"; binds.push(month + "-01", month + "-31"); }
  sql += " ORDER BY post_date DESC, created_at DESC LIMIT " + MAX_POSTS;
  const res = await env.DB.prepare(sql).bind(...binds).all();
  const posts = ((res && res.results) || []).map(publicPost);
  if (!posts.length) return [];
  const ids = posts.map((p) => p.id);
  const byPost = new Map(ids.map((id) => [id, []]));
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const rr = await env.DB.prepare("SELECT id, post_id, author_name, author_role, body, created_at FROM calendar_replies WHERE post_id IN (" + chunk.map(() => "?").join(", ") + ") ORDER BY created_at ASC, id ASC").bind(...chunk).all();
    for (const r of (rr && rr.results) || []) { const a = byPost.get(r.post_id); if (a) a.push(publicReply(r)); }
  }
  return posts.map((p) => ({ ...p, replies: byPost.get(p.id) || [] }));
}

export async function getPost(env, id) {
  const r = await env.DB.prepare("SELECT " + POST_COLS + " FROM calendar_posts WHERE id = ?").bind(id).first();
  return r ? publicPost(r) : null;
}
async function repliesFor(env, id) {
  const rr = await env.DB.prepare("SELECT id, post_id, author_name, author_role, body, created_at FROM calendar_replies WHERE post_id = ? ORDER BY created_at ASC, id ASC").bind(id).all();
  return ((rr && rr.results) || []).map(publicReply);
}

export async function createPost(env, input, nowIso) {
  const v = validatePostInput(input);
  if (!v.ok) return { status: 400, error: v.error };
  const f = v.fields;
  if (await getPost(env, f.id)) return { status: 409, error: "post_exists" };
  await env.DB.prepare("INSERT INTO calendar_posts (id, post_date, post_time, kind, title, body, link_label, link_url, author_name, created_at, updated_at, revision, archived) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)")
    .bind(f.id, f.post_date, f.post_time, f.kind, f.title, f.body, f.link_label, f.link_url, f.author_name, nowIso, nowIso).run();
  const post = await getPost(env, f.id);
  return { status: 201, post: { ...post, replies: [] } };
}

const EDITABLE = ["post_date", "post_time", "kind", "title", "body", "link_label", "link_url", "author_name", "archived"];
export async function patchPost(env, id, input, nowIso) {
  if (typeof id !== "string" || !ID_RE.test(id)) return { status: 404, error: "no_such_post" };
  const cur = await getPost(env, id);
  if (!cur) return { status: 404, error: "no_such_post" };
  const v = validatePostInput(input, { partial: true });
  if (!v.ok) return { status: 400, error: v.error };
  const keys = EDITABLE.filter((k) => Object.prototype.hasOwnProperty.call(v.fields, k));
  const sets = keys.map((k) => k + " = ?").join(", ");
  await env.DB.prepare("UPDATE calendar_posts SET " + sets + ", updated_at = ?, revision = revision + 1 WHERE id = ?")
    .bind(...keys.map((k) => v.fields[k]), nowIso, id).run();
  const post = await getPost(env, id);
  return { status: 200, post: { ...post, replies: await repliesFor(env, id) } };
}

/* who: { memberKey, name, role: "owner" | "member" } (the caller already checked paid member or owner) */
export async function createReply(env, postId, who, input, nowIso) {
  if (typeof postId !== "string" || !ID_RE.test(postId)) return { status: 404, error: "no_such_post" };
  const post = await getPost(env, postId);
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
  const reply = { id: "rep_" + rand(10), post_id: postId, member_key: who.memberKey, author_name: cleanText(who.name, 64) || (who.role === "owner" ? "Wizard King" : "Member"), author_role: who.role === "owner" ? "owner" : "member", body, created_at: nowIso };
  await env.DB.prepare("INSERT INTO calendar_replies (id, post_id, member_key, author_name, author_role, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(reply.id, reply.post_id, reply.member_key, reply.author_name, reply.author_role, reply.body, reply.created_at).run();
  return { status: 201, reply: publicReply(reply) };
}

export const CALENDAR_POST_ROUTE = /^\/api\/calendar\/posts\/([a-z0-9][a-z0-9_-]{2,79})$/;
export const CALENDAR_REPLY_ROUTE = /^\/api\/calendar\/posts\/([a-z0-9][a-z0-9_-]{2,79})\/replies$/;
