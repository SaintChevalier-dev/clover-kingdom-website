/* Member repo gate for the Clover Kingdom Content shelf.
   The caller passes the viewer calendarViewer already decided (paid member or owner key = member; everyone else = public).
   Member items come only from the MEMBER_CONTENT_REPOS secret, which is not stored in this repository.
   GCKI and PCKI stay refused on every tier (Sage library tier rule, 2026-11-29). A bad secret yields no names. */

const REFUSED = new Set(["gcki", "pcki"]);
const NAME_MAX = 80;
const DESC_MAX = 320;
const MAX_ITEMS = 12;
const BAD = /(?:\b[A-Za-z]:\\|\\\\|\/mnt\/|\/home\/|\/Users\/|\bParagon\b.*[A-Z]:|[\w.+-]+@[\w-]+\.[\w.-]+|discord\.gg\/|discord(?:app)?\.com\/invite|BEGIN [A-Z ]*KEY|sk_(?:live|test)_|ghp_[A-Za-z0-9]{10,})/;
const REPO_URL = /^https:\/\/github\.com\/SaintChevalier-dev\/([A-Za-z0-9._-]+)$/;

function acceptItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  if (!name || name.length > NAME_MAX || !description || description.length > DESC_MAX) return null;
  if (BAD.test(name) || BAD.test(description) || BAD.test(url)) return null;
  const m = REPO_URL.exec(url);
  if (!m || REFUSED.has(m[1].toLowerCase()) || REFUSED.has(name.toLowerCase())) return null;
  return { name, description, url };
}

/* -> { ok, reason, items }. items is empty whenever ok is false. The reason never quotes the secret. */
export function parseMemberCatalog(secret) {
  if (secret == null || String(secret).trim() === "") return { ok: false, reason: "member_catalog_unconfigured", items: [] };
  let data;
  try { data = JSON.parse(String(secret)); } catch (_) { return { ok: false, reason: "member_catalog_invalid", items: [] }; }
  if (!Array.isArray(data)) return { ok: false, reason: "member_catalog_invalid", items: [] };
  const items = [];
  for (const raw of data) {
    if (items.length >= MAX_ITEMS) break;
    const item = acceptItem(raw);
    if (item) items.push(item);
  }
  if (!items.length) return { ok: false, reason: "member_catalog_invalid", items: [] };
  return { ok: true, reason: null, items };
}

/* viewer: { signedIn, member } from calendarViewer. secret: env.MEMBER_CONTENT_REPOS or undefined. */
export function contentShelfBody(viewer, secret) {
  const member = !!(viewer && viewer.member === true);
  const signedIn = !!(viewer && viewer.signedIn === true);
  if (!member) {
    return { status: signedIn ? 200 : 401, body: { ok: false, tier: "public", items: [], memberCatalog: "closed" } };
  }
  const parsed = parseMemberCatalog(secret);
  if (!parsed.ok) {
    return { status: 200, body: { ok: true, tier: "members", items: [], memberCatalog: "unavailable", reason: parsed.reason } };
  }
  return { status: 200, body: { ok: true, tier: "members", items: parsed.items, memberCatalog: "live" } };
}
