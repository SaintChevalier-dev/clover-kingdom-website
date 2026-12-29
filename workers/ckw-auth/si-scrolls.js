// 1 persistent Scroll per SI archetype per logged-in account (lock 2026-12-28 10:56-11:00 PM CT).
// Every logged-in account gets exactly 1 Scroll per SI archetype, saved on the root Webverse account, so it travels
// with the member across every Webverse room. Refresh clears ONLY that archetype's Scroll chat window for that member:
// the archetype itself never resets and keeps its full operating system (Paragon / GitHub intel, web search, DASKW/DAKW).

export const SCROLL_ARCHETYPES = Object.freeze([
  "sage", "dragon", "valhalla", "knight", "painter", "healer", "tek", "saint-chevalier", "muse", "druid", "bard", "wizard-king", "roster",
]);
const ARCHETYPE_RE = /^[a-z][a-z0-9-]{0,40}$/;
export function validArchetype(a) { return typeof a === "string" && ARCHETYPE_RE.test(a); }

export const SCROLL_MAX_MESSAGES = 400;
export const SCROLL_TEXT_MAX = 4000;
const WHO = new Set(["you", "sage", "si", "system"]);

const SCHEMA = "CREATE TABLE IF NOT EXISTS si_scrolls (root_key TEXT NOT NULL, archetype TEXT NOT NULL, messages_json TEXT NOT NULL, updated_at TEXT NOT NULL, cleared_at TEXT, PRIMARY KEY (root_key, archetype))";
const ensured = new WeakSet();
async function ensure(env) {
  if (ensured.has(env.DB)) return;
  try { await env.DB.prepare(SCHEMA).run(); ensured.add(env.DB); } catch (_) { /* migration may already own it */ }
}
const nowIso = () => new Date().toISOString();

export function cleanMessages(list) {
  if (!Array.isArray(list)) return null;
  const out = [];
  for (const m of list.slice(-SCROLL_MAX_MESSAGES)) {
    if (!m || typeof m !== "object") continue;
    const text = typeof m.text === "string" ? m.text.slice(0, SCROLL_TEXT_MAX) : "";
    if (!text) continue;
    const who = WHO.has(m.who) ? m.who : "si";
    const row = { who, text };
    if (typeof m.cls === "string" && /^[a-z0-9 _-]{0,120}$/i.test(m.cls)) row.cls = m.cls;
    out.push(row);
  }
  return out;
}

async function rootOf(env, sessionKey) {
  try {
    const al = await env.DB.prepare("SELECT member_key FROM member_aliases WHERE alias_key = ?").bind(sessionKey).first();
    if (al && al.member_key) return String(al.member_key);
  } catch (_) {}
  return sessionKey;
}

function parsePath(pathname) {
  const m = /^\/api\/si-scrolls\/([^/]+)(\/refresh)?$/.exec(pathname);
  if (!m) return null;
  let a = m[1];
  try { a = decodeURIComponent(a); } catch (_) { return null; }
  return { archetype: a.toLowerCase(), refresh: !!m[2] };
}
export function isScrollRoute(pathname) { return pathname === "/api/si-scrolls" || pathname.startsWith("/api/si-scrolls/"); }

async function readScroll(env, root, archetype) {
  const r = await env.DB.prepare("SELECT messages_json, updated_at, cleared_at FROM si_scrolls WHERE root_key = ? AND archetype = ?").bind(root, archetype).first();
  let messages = [];
  if (r) { try { messages = cleanMessages(JSON.parse(r.messages_json)) || []; } catch (_) { messages = []; } }
  return { archetype, messages, updatedAt: r ? r.updated_at : null, clearedAt: r ? r.cleared_at : null };
}

// deps: { json, sessionMember, writeGuard }
export async function handleScrolls(req, env, url, deps) {
  const { json } = deps;
  const m = await deps.sessionMember(env, req);
  if (!m) return json(env, { signedIn: false }, 401);
  await ensure(env);
  const root = await rootOf(env, m.discord_id);
  if (url.pathname === "/api/si-scrolls" && req.method === "GET") {
    const r = await env.DB.prepare("SELECT archetype, updated_at, cleared_at FROM si_scrolls WHERE root_key = ? ORDER BY archetype").bind(root).all();
    return json(env, { ok: true, scrolls: ((r && r.results) || []).map((x) => ({ archetype: x.archetype, updatedAt: x.updated_at, clearedAt: x.cleared_at })) });
  }
  const p = parsePath(url.pathname);
  if (!p) return json(env, { error: "not_found" }, 404);
  if (!validArchetype(p.archetype)) return json(env, { error: "bad_archetype" }, 400);
  if (p.refresh) {
    if (req.method !== "POST") return json(env, { error: "method_not_allowed" }, 405);
    const g = await deps.writeGuard(env, req, 2048, "/api/si-scrolls");
    if (g.res) return g.res;
    if (g.body.confirm !== true) return json(env, { error: "confirm_required" }, 400);
    const t = nowIso();
    await env.DB.prepare("INSERT INTO si_scrolls (root_key, archetype, messages_json, updated_at, cleared_at) VALUES (?, ?, '[]', ?, ?) ON CONFLICT(root_key, archetype) DO UPDATE SET messages_json = '[]', updated_at = excluded.updated_at, cleared_at = excluded.cleared_at")
      .bind(root, p.archetype, t, t).run();
    return json(env, { ok: true, archetype: p.archetype, messages: [], clearedAt: t, archetypeReset: false, note: "Only this Scroll chat window was cleared. Written intel stays captured." });
  }
  if (req.method === "GET") return json(env, { ok: true, ...(await readScroll(env, root, p.archetype)) });
  if (req.method === "POST" || req.method === "PUT") {
    const g = await deps.writeGuard(env, req, 512 * 1024, "/api/si-scrolls");
    if (g.res) return g.res;
    const messages = cleanMessages(g.body.messages);
    if (!messages) return json(env, { error: "bad_messages" }, 400);
    const t = nowIso();
    await env.DB.prepare("INSERT INTO si_scrolls (root_key, archetype, messages_json, updated_at, cleared_at) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(root_key, archetype) DO UPDATE SET messages_json = excluded.messages_json, updated_at = excluded.updated_at")
      .bind(root, p.archetype, JSON.stringify(messages), t).run();
    return json(env, { ok: true, archetype: p.archetype, count: messages.length, updatedAt: t });
  }
  return json(env, { error: "method_not_allowed" }, 405);
}
