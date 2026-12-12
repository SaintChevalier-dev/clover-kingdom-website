/* THE UNIVERSE portal: pure helpers (no DOM, no three.js) shared by the viewer (sage-portal.js), the 3D portal (sage-universe.js)
   and the tests. Jacob 2026-12-12: the portal opens sites on command. The page never trusts a reply's JSON: every URL passes
   safeUrl() (https only, public hostname, no credentials, no private / loopback / link-local addresses) and every title is clamped.
   Contract shared with ck-sage-live: reply.portal = { action: "open", url: "https://...", title: "..." } or { action: "close" }. */

export const TITLE_MAX = 40;
export const URL_MAX = 2048;

/* sites that allow being framed (checked 2026-12-12: no X-Frame-Options / frame-ancestors). index.html's CSP frame-src lists exactly these. */
export const EMBED_HOSTS = Object.freeze(["wikipedia.org", "archive.org", "cloverkingdom.net"]);
/* well-known frame-blocking sites: a clean Portal Jump card instead of a broken grey frame (anything not in EMBED_HOSTS also jumps) */
export const JUMP_HOSTS = Object.freeze(["google.com", "github.com", "x.com", "twitter.com", "youtube.com", "youtu.be", "facebook.com", "instagram.com",
  "linkedin.com", "reddit.com", "discord.com", "discord.gg", "tiktok.com", "spotify.com", "stripe.com", "amazon.com", "developer.mozilla.org", "openai.com", "grok.com", "x.ai"]);

/* quick-launch bar (shown when the visitor opens the portal by clicking it) */
export const QUICK_PORTALS = Object.freeze([
  Object.freeze({ id: "google", title: "Google", url: "https://www.google.com/" }),
  Object.freeze({ id: "wikipedia", title: "Wikipedia", url: "https://en.wikipedia.org/wiki/Main_Page" }),
  Object.freeze({ id: "github", title: "GitHub", url: "https://github.com/" }),
  Object.freeze({ id: "clover", title: "Clover Kingdom", url: "https://cloverkingdom.net/classic/" }),
  Object.freeze({ id: "archive", title: "Internet Archive", url: "https://archive.org/" })
]);
const QUICK_ALIASES = { google: "google", wikipedia: "wikipedia", wiki: "wikipedia", github: "github", "git hub": "github", "clover kingdom": "clover",
  "the clover kingdom": "clover", "clover kingdom site": "clover", "internet archive": "archive", "the internet archive": "archive", archive: "archive", "archive.org": "archive" };

const hostIs = (host, base) => host === base || host.endsWith("." + base);

function privateIPv4(h) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h); if (!m) return null;
  const o = m.slice(1).map(Number); if (o.some((n) => n > 255)) return true;
  const [a, b] = o;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

/* -> { ok:true, url, host } or { ok:false, reason } . Only https:// to a public DNS name or public IPv4. */
export function safeUrl(raw) {
  if (typeof raw !== "string") return { ok: false, reason: "not_a_string" };
  const s = raw.trim();
  if (!s || s.length > URL_MAX) return { ok: false, reason: "length" };
  if (/[\u0000-\u001f\u007f\s\\]/.test(s)) return { ok: false, reason: "bad_chars" };
  if (!/^https:\/\//i.test(s)) return { ok: false, reason: "scheme" };
  let u; try { u = new URL(s); } catch (_) { return { ok: false, reason: "parse" }; }
  if (u.protocol !== "https:") return { ok: false, reason: "scheme" };
  if (u.username || u.password || /^https:\/\/[^/?#]*@/i.test(s)) return { ok: false, reason: "credentials" };
  if (u.port && u.port !== "443") return { ok: false, reason: "port" };
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host.startsWith("[") || host.includes(":")) return { ok: false, reason: "ipv6" };
  if (host === "localhost" || hostIs(host, "localhost") || /\.(?:local|internal|lan|home|corp|localdomain|test|invalid|example|onion)$/.test(host)) return { ok: false, reason: "private_host" };
  const ip4 = privateIPv4(host);
  if (ip4 === true) return { ok: false, reason: "private_ip" };
  if (ip4 === null) {
    if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(host)) return { ok: false, reason: "hostname" };
  }
  u.hash = u.hash.length > 200 ? "" : u.hash;
  return { ok: true, url: u.href, host };
}

export function clampTitle(t, host) {
  let s = typeof t === "string" ? t.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim() : "";
  if (!s) s = String(host || "").replace(/^www\./, "");
  if (s.length > TITLE_MAX) s = s.slice(0, TITLE_MAX - 1).trimEnd() + "\u2026";
  return s;
}

export function displayHost(host) { return String(host || "").replace(/^www\./, ""); }
export function canEmbed(host) { const h = String(host || "").toLowerCase(); return EMBED_HOSTS.some((b) => hostIs(h, b)); }
export function knownBlocker(host) { const h = String(host || "").toLowerCase(); return JUMP_HOSTS.some((b) => hostIs(h, b)); }

/* the viewer mode for a safe host: "embed" (allowlisted, CSP frame-src matches) or "jump" (new-tab card) */
export function viewMode(host) { return canEmbed(host) ? "embed" : "jump"; }

/* validate a reply/portal action. -> { action:"open", url, host, title, mode } | { action:"close" } | null */
export function cleanPortalAction(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const a = typeof p.action === "string" ? p.action.trim().toLowerCase() : "";
  if (a === "close") return { action: "close" };
  if (a !== "open") return null;
  const v = safeUrl(p.url); if (!v.ok) return null;
  return { action: "open", url: v.url, host: v.host, title: clampTitle(p.title, v.host), mode: viewMode(v.host) };
}

export function quickPortal(name) {
  const k = String(name || "").toLowerCase().replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
  const id = QUICK_ALIASES[k] || null; return id ? QUICK_PORTALS.find((q) => q.id === id) || null : null;
}

/* the visitor's own typed portal commands (answered on the page, never sent to the server):
     "close portal" / "close the universe portal"                  -> { kind:"close" }
     "open the portal" / "open the universe portal"               -> { kind:"launcher" }
     "open google in the portal" / "show wikipedia on the portal"  -> { kind:"open", portal }  (quick-launch names only, never a typed URL)
   Anything else (including "open the door") -> null. */
export function portalCommand(q) {
  const s = String(q || "").trim(); if (!s || s.length > 120) return null;
  const P = "(?:(?:the|my)\\s+)?(?:universe\\s+)?portal";
  const pre = "^(?:please\\s+)?(?:(?:can|could|would) you\\s+)?(?:sage[,\\s]+)?";
  const post = "(?:\\s+(?:please|now|for me))?[.!]*$";
  if (new RegExp(pre + "(?:close|shut|exit|leave|end)\\s+" + P + post, "i").test(s)) return { kind: "close" };
  if (new RegExp(pre + "(?:open|show|activate|light up)\\s+" + P + post, "i").test(s)) return { kind: "launcher" };
  const m = new RegExp(pre + "(?:open|show|load|pull up|bring up)\\s+(.{2,40}?)\\s+(?:in|on|through)\\s+" + P + post, "i").exec(s);
  if (m) { const qp = quickPortal(m[1]); if (qp) return { kind: "open", portal: qp }; }
  return null;
}
