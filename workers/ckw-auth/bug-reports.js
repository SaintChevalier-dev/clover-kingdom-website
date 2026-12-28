// Webverse bug reports (2026-12-13). POST /api/bug-report (guests and members), GET /api/bug-reports (owner only).
// Table: migrations/0014_webverse_bug_reports.sql. No imports: Workers runtime and Node (globalThis.crypto.subtle).

export const BUG_CATEGORIES = Object.freeze(["3D Room / Sage", "Login / Billing", "Seat Key / SI", "Calendar / Chat", "Other"]);
export const BUG_DESC_MAX = 2000;
export const BUG_PER_HOUR = 5;
const clean = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max);

/* salt: the BUG_IP_SALT secret (Knight 2026-12-13) so a stored hash cannot be matched to an IP by guessing; the old fixed prefix is the fallback */
export async function ipHash(ip, salt) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode((salt ? "ckw-bug-report/v2\n" + salt + "\n" : "ckw-bug-report/v1\n") + String(ip || "unknown")));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function validateBugReport(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b) return { error: "bad_json" };
  const description = clean(b.description, BUG_DESC_MAX);
  if (description.length < 3) return { error: "description_required" };
  const category = BUG_CATEGORIES.includes(b.category) ? b.category : "Other";
  let contact = clean(b.contact, 200) || null;
  if (contact && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && !/^[A-Za-z0-9_.#@ -]{2,64}$/.test(contact)) contact = null;
  let pageUrl = clean(b.url, 500) || null;
  if (pageUrl) { try { const u = new URL(pageUrl); if (u.protocol !== "https:" || (u.hostname !== "cloverkingdom.net" && u.hostname !== "www.cloverkingdom.net")) pageUrl = null; } catch (_) { pageUrl = null; } } /* only our own pages (Knight 2026-12-13): no outside links in the owner view */
  const userAgent = clean(b.userAgent, 400) || null;
  const clientTime = clean(b.clientTime, 40) || null;
  return { ok: true, description, category, contact, pageUrl, userAgent, clientTime };
}

// member: the signed-in login row (or null for a guest). ip: CF-Connecting-IP.
export async function submitBugReport(env, { member, ip, body, now }) {
  const v = validateBugReport(body);
  if (v.error) return { error: v.error, status: 400 };
  const at = now || new Date().toISOString();
  const h = await ipHash(ip, env && env.BUG_IP_SALT);
  const since = new Date(Date.parse(at) - 3600e3).toISOString();
  let n = 0;
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM webverse_bug_reports WHERE ip_hash = ? AND created_at >= ?").bind(h, since).first();
    n = Number((row && row.n) || 0);
  } catch (_) { return { error: "bug_reports_unavailable", status: 503 }; }
  if (n >= BUG_PER_HOUR) return { error: "rate_limited", status: 429, retryAfter: 3600 };
  const memberKey = member && member.discord_id ? String(member.discord_id).slice(0, 200) : null;
  const res = await env.DB.prepare(
    "INSERT INTO webverse_bug_reports (created_at, description, category, contact, page_url, user_agent, client_time, member_key, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(at, v.description, v.category, v.contact, v.pageUrl, v.userAgent, v.clientTime, memberKey, h).run();
  const id = res && res.meta ? res.meta.last_row_id : null;
  return { ok: true, id: id == null ? null : Number(id) };
}

export async function listBugReports(env, { limit = 100 } = {}) {
  const lim = Math.max(1, Math.min(500, Number(limit) || 100));
  const r = await env.DB.prepare(
    "SELECT id, created_at, description, category, contact, page_url, user_agent, client_time, member_key, status FROM webverse_bug_reports ORDER BY id DESC LIMIT ?"
  ).bind(lim).all();
  return (r && r.results) || [];
}
