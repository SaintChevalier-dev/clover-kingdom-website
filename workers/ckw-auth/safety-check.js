// WWW item safety check (2026-12-28, Saint Chevalier 2:45 PM CT). POST /api/universe/safety-check { url }.
// Guests and Members alike. Before Sage leaves the WWW item parked on a product page, this checks that page:
//   - https only (http and every other scheme are refused before any request goes out),
//   - SSRF-safe: public DNS names only; IP literals, localhost, private / internal suffixes and odd ports are refused,
//     and every redirect hop is re-checked the same way before it is followed (redirects are followed by hand, max 5),
//   - the final resolved URL and the redirect chain, and the final HTTP status (a real page vs 404 / error),
//   - suspicious-signal heuristics: punycode / homograph hosts, lookalike brand names, abused TLDs, credentials-in-URL tricks,
//     a redirect that lands on a different site, brand names sitting on unrelated domains,
//   - embeddability: X-Frame-Options and Content-Security-Policy frame-ancestors, so the WWW item knows truthfully whether
//     the merchant lets its page show inside another site.
// Nothing is stored. The verdict is a set of checks, never a guarantee: "passed" means no warning sign was found.
// No imports: Workers runtime and Node.

export const SAFETY_VERSION = "www-safety-v1-2026-12-28";
export const MAX_REDIRECTS = 5;
export const FETCH_TIMEOUT_MS = 6000;
export const URL_MAX = 600;
const UA = "Mozilla/5.0 (compatible; CloverKingdomSafetyCheck/1.0; +https://cloverkingdom.net)";

export const THIRD_PARTY_NOTICE = "The WWW item checks a site's safety signals to help keep you away from malicious or scam sites. " +
  "Third-party websites are outside Clover Kingdom's jurisdiction, and the Kingdom takes no responsibility for them. " +
  "Anything you buy there is between you and that site.";

const PRIVATE_SUFFIX = /\.(?:local|internal|lan|home|corp|localdomain|test|invalid|example|onion|localhost|intranet)$/;
const ABUSED_TLDS = new Set(["zip", "mov", "tk", "ml", "ga", "cf", "gq", "top", "click", "work", "rest", "country", "kim", "loan", "men", "download", "racing", "review", "stream", "xin", "cam", "surf"]);
const BRANDS = ["amazon", "walmart", "ebay", "paypal", "target", "bestbuy", "costco", "apple", "google", "microsoft", "facebook", "instagram", "netflix", "stripe", "etsy", "homedepot", "lowes", "kohls", "macys", "wayfair", "aliexpress", "shopify", "cloverkingdom"];
const OFFICIAL = {
  amazon: ["amazon.com", "amazon.ca", "amazon.co.uk", "amazon.de", "amazon.fr", "amazon.it", "amazon.es", "amazon.co.jp", "amazon.in", "amazon.com.mx", "amazon.com.au", "amazon.nl", "amazon.se", "amazon.pl", "amazon.com.br", "amzn.to", "amzn.com"],
  walmart: ["walmart.com", "walmart.ca"], ebay: ["ebay.com", "ebay.co.uk", "ebay.de", "ebay.ca", "ebay.com.au"], paypal: ["paypal.com", "paypal.me"],
  target: ["target.com"], bestbuy: ["bestbuy.com", "bestbuy.ca"], costco: ["costco.com", "costco.ca"], apple: ["apple.com"], google: ["google.com"],
  microsoft: ["microsoft.com", "live.com"], facebook: ["facebook.com", "fb.com"], instagram: ["instagram.com"], netflix: ["netflix.com"], stripe: ["stripe.com"],
  etsy: ["etsy.com"], homedepot: ["homedepot.com"], lowes: ["lowes.com"], kohls: ["kohls.com"], macys: ["macys.com"], wayfair: ["wayfair.com"],
  aliexpress: ["aliexpress.com", "aliexpress.us"], shopify: ["shopify.com"], cloverkingdom: ["cloverkingdom.net"],
};
const TWO_PART_SLD = new Set(["co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au", "org.au", "co.jp", "co.nz", "com.br", "com.mx", "co.in", "co.za", "com.sg", "co.kr"]);

const hostIs = (h, base) => h === base || h.endsWith("." + base);

export function registrableDomain(host) {
  const parts = String(host || "").toLowerCase().replace(/\.$/, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const last2 = parts.slice(-2).join(".");
  return TWO_PART_SLD.has(last2) ? parts.slice(-3).join(".") : last2;
}

function badIPv4(h) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  return true; // any IP literal is refused: product pages live on named sites
}

// -> { ok:true, url, host } or { ok:false, reason }
export function checkUrlShape(raw) {
  if (typeof raw !== "string") return { ok: false, reason: "url_required" };
  const s = raw.trim();
  if (!s) return { ok: false, reason: "url_required" };
  if (s.length > URL_MAX) return { ok: false, reason: "url_too_long" };
  if (/[\u0000-\u0020\u007f\\]/.test(s)) return { ok: false, reason: "bad_chars" };
  let u; try { u = new URL(s); } catch (_) { return { ok: false, reason: "bad_url" }; }
  if (u.protocol !== "https:") return { ok: false, reason: u.protocol === "http:" ? "https_required" : "scheme_not_allowed", protocol: u.protocol };
  if (u.username || u.password) return { ok: false, reason: "credentials_in_url" };
  if (u.port && u.port !== "443") return { ok: false, reason: "port_not_allowed" };
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, reason: "bad_url" };
  if (host.startsWith("[") || host.includes(":")) return { ok: false, reason: "private_or_ip_host" };
  if (badIPv4(host) || /^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return { ok: false, reason: "private_or_ip_host" };
  if (host === "localhost" || PRIVATE_SUFFIX.test(host)) return { ok: false, reason: "private_or_ip_host" };
  if (!host.includes(".")) return { ok: false, reason: "private_or_ip_host" };
  if (!/^[a-z0-9.-]+$/.test(host) && !host.startsWith("xn--") && !host.includes(".xn--")) {
    // URL already punycodes IDN hosts; anything else unexpected is refused
    if (!/^[a-z0-9.\-]+$/.test(host)) return { ok: false, reason: "bad_host" };
  }
  return { ok: true, url: u.href, host };
}

function levenshtein(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
const deLeet = (s) => s.replace(/0/g, "o").replace(/1/g, "l").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s").replace(/7/g, "t").replace(/\$/g, "s").replace(/vv/g, "w").replace(/rn/g, "m");

// Suspicious-signal heuristics on one host. -> [{ code, level: "warn"|"danger", text }]
export function hostSignals(host) {
  const h = String(host || "").toLowerCase();
  const out = [];
  const labels = h.split(".");
  const tld = labels[labels.length - 1];
  const reg = registrableDomain(h);
  const regName = reg.split(".")[0];
  if (labels.some((l) => l.startsWith("xn--"))) out.push({ code: "punycode_host", level: "danger", text: "The domain uses punycode (xn--), which can hide look-alike letters from another alphabet." });
  if (ABUSED_TLDS.has(tld)) out.push({ code: "abused_tld", level: "warn", text: "The domain ends in ." + tld + ", a suffix often used by scam sites." });
  if (h.length > 60 || labels.length > 5) out.push({ code: "long_or_deep_host", level: "warn", text: "The domain name is unusually long or deeply nested." });
  if ((regName.match(/-/g) || []).length >= 3) out.push({ code: "many_hyphens", level: "warn", text: "The domain name has many hyphens, a pattern common in fake shop sites." });
  const plain = deLeet(regName.replace(/-/g, ""));
  for (const b of BRANDS) {
    const official = (OFFICIAL[b] || []).some((o) => hostIs(h, o));
    if (official) continue;
    if (regName !== b && plain === b) { out.push({ code: "lookalike_brand", level: "danger", text: "The domain looks like a spelling trick on \"" + b + "\" but is not that brand's site." }); break; }
    if (regName !== b && b.length >= 5 && levenshtein(plain, b) === 1) { out.push({ code: "lookalike_brand", level: "danger", text: "The domain is one letter away from \"" + b + "\" but is not that brand's site." }); break; }
    if (regName !== b && (regName.includes(b) || plain.includes(b)) && b.length >= 5) { out.push({ code: "brand_in_unrelated_domain", level: "warn", text: "The domain contains the name \"" + b + "\" but is not that brand's own site." }); break; }
    if (labels.slice(0, -2).some((l) => l === b || deLeet(l) === b)) { out.push({ code: "brand_in_subdomain", level: "warn", text: "A subdomain uses the name \"" + b + "\", but the site itself is " + reg + "." }); break; }
  }
  return out;
}

// Embeddability from response headers. -> { embeddable, reason, x_frame_options, frame_ancestors }
export function embeddability(headers, siteOrigin) {
  const get = (k) => { try { return headers && typeof headers.get === "function" ? headers.get(k) : null; } catch (_) { return null; } };
  const xfoRaw = get("x-frame-options");
  const xfo = xfoRaw ? String(xfoRaw).trim().toLowerCase() : null;
  const csps = [];
  try { if (headers && typeof headers.getSetCookie === "function" && typeof headers.get === "function") { const c = headers.get("content-security-policy"); if (c) csps.push(String(c)); } } catch (_) {}
  let fa = null;
  for (const c of csps) {
    for (const part of c.split(",")) { // multiple policies may be comma-joined
      const m = /(?:^|;)\s*frame-ancestors\s+([^;]*)/i.exec(part);
      if (m) { fa = m[1].trim(); break; }
    }
    if (fa != null) break;
  }
  const out = { embeddable: true, reason: null, x_frame_options: xfo, frame_ancestors: fa };
  if (xfo && /\bdeny\b/.test(xfo)) return { ...out, embeddable: false, reason: "x_frame_options_deny" };
  if (xfo && /sameorigin/.test(xfo)) return { ...out, embeddable: false, reason: "x_frame_options_sameorigin" };
  if (xfo && /allow-from/.test(xfo)) return { ...out, embeddable: false, reason: "x_frame_options_allow_from" };
  if (fa != null) {
    const toks = fa.split(/\s+/).filter(Boolean).map((t) => t.toLowerCase());
    if (!toks.length || toks.includes("'none'")) return { ...out, embeddable: false, reason: "frame_ancestors_none" };
    const origin = String(siteOrigin || "https://cloverkingdom.net").toLowerCase();
    const host = origin.replace(/^https:\/\//, "");
    const ok = toks.some((t) => {
      if (t === "*") return true;
      if (t === "https:") return true;
      const tt = t.replace(/^https:\/\//, "").replace(/\/$/, "");
      if (tt.startsWith("*.")) return hostIs(host, tt.slice(2)) && host !== tt.slice(2);
      return tt === host;
    });
    if (!ok) return { ...out, embeddable: false, reason: "frame_ancestors_excludes_kingdom" };
  }
  return out;
}

async function timedFetch(f, url, method) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    const r = await f(url, { method, redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,*/*;q=0.8" }, signal: ctl ? ctl.signal : undefined });
    try { if (r.body && typeof r.body.cancel === "function") await r.body.cancel(); } catch (_) {}
    return r;
  } finally { if (t) clearTimeout(t); }
}

// Follow redirects by hand, re-checking every hop. -> { chain:[...], final, status, headers } or { error, chain }
export async function followSafely(startUrl, f) {
  const chain = [];
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const shape = checkUrlShape(current);
    if (!shape.ok) return { error: hop === 0 ? shape.reason : "redirect_" + shape.reason, chain, blocked_url_host: (() => { try { return new URL(current).hostname; } catch (_) { return null; } })() };
    chain.push(shape.url);
    let r;
    try { r = await timedFetch(f, shape.url, "HEAD"); }
    catch (e) { return { error: e && e.name === "AbortError" ? "timeout" : "unreachable", chain }; }
    if (r.status === 405 || r.status === 403 || r.status === 501 || r.status === 400) {
      try { r = await timedFetch(f, shape.url, "GET"); } catch (e) { return { error: e && e.name === "AbortError" ? "timeout" : "unreachable", chain }; }
    }
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      const loc = r.headers && r.headers.get ? r.headers.get("location") : null;
      if (!loc) return { error: "redirect_without_location", chain };
      try { current = new URL(loc, shape.url).href; } catch (_) { return { error: "redirect_bad_location", chain }; }
      continue;
    }
    return { chain, final: shape.url, status: r.status, headers: r.headers };
  }
  return { error: "too_many_redirects", chain };
}

export function validateBody(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b || typeof b.url !== "string") return { error: "url_required", status: 400 };
  return { ok: true, url: b.url };
}

// POST /api/universe/safety-check. Always returns a verdict object for a well-formed request (even when the URL is refused),
// so the WWW item can show the reason honestly.
export async function safetyCheck(env, { body, siteOrigin, fetchFn, now } = {}) {
  const v = validateBody(body);
  if (v.error) return v;
  const at = now || new Date().toISOString();
  const f = fetchFn || globalThis.fetch;
  const origin = siteOrigin || (env && env.SITE_ORIGIN) || "https://cloverkingdom.net";
  const base = { ok: true, version: SAFETY_VERSION, checked_at: at, input_url: String(v.url).slice(0, URL_MAX), third_party_notice: THIRD_PARTY_NOTICE };
  const shape = checkUrlShape(v.url);
  if (!shape.ok) {
    return { ...base, verdict: "blocked", safe_to_park: false, reason: shape.reason, https: false, final_url: null, final_domain: null, redirects: [], http_status: null,
      embed: { embeddable: false, reason: "not_checked" }, warnings: [{ code: shape.reason, level: "danger", text: refusalText(shape.reason) }] };
  }
  const warnings = hostSignals(shape.host);
  const got = await followSafely(shape.url, f);
  const redirects = got.chain || [];
  if (got.error) {
    const danger = /^redirect_/.test(got.error) && got.error !== "redirect_without_location" && got.error !== "redirect_bad_location";
    warnings.push({ code: got.error, level: danger ? "danger" : "warn", text: refusalText(got.error) });
    return { ...base, verdict: danger ? "blocked" : "unverified", safe_to_park: false, reason: got.error, https: true, final_url: null, final_domain: null, redirects,
      http_status: null, embed: { embeddable: false, reason: "not_checked" }, warnings };
  }
  const finalHost = new URL(got.final).hostname.toLowerCase();
  if (finalHost !== shape.host) {
    warnings.push(...hostSignals(finalHost).map((w) => ({ ...w, code: "final_" + w.code })));
    if (registrableDomain(finalHost) !== registrableDomain(shape.host)) warnings.push({ code: "redirect_to_other_site", level: "warn", text: "The link starts on " + registrableDomain(shape.host) + " but ends on " + registrableDomain(finalHost) + "." });
  }
  const status = got.status;
  const pageOk = status >= 200 && status < 300;
  if (!pageOk) warnings.push({ code: "http_status_" + status, level: status === 404 || status === 410 || status >= 500 ? "danger" : "warn", text: status === 404 || status === 410 ? "That page was not found on the site (HTTP " + status + ")." : "The site answered with HTTP " + status + " instead of a normal page." });
  const embed = embeddability(got.headers, origin);
  const danger = warnings.some((w) => w.level === "danger");
  const verdict = danger ? "warning" : warnings.length ? "caution" : pageOk ? "passed" : "caution";
  return { ...base, verdict, safe_to_park: pageOk && !danger, reason: null, https: true, start_domain: shape.host.replace(/^www\./, ""),
    final_url: got.final, final_domain: finalHost.replace(/^www\./, ""), redirects, http_status: status, embed, warnings };
}

export function refusalText(reason) {
  const map = {
    https_required: "That link is plain http, not https, so the WWW item won't park on it.",
    scheme_not_allowed: "That link isn't a web page address, so the WWW item won't open it.",
    credentials_in_url: "That link carries a username or password in the address, a common trick.",
    port_not_allowed: "That link uses an unusual port.",
    private_or_ip_host: "That link points at a numeric or private address, not a public website.",
    url_too_long: "That link is too long to check.",
    bad_chars: "That link contains characters a web address shouldn't have.",
    bad_url: "That isn't a valid web address.",
    bad_host: "That web address has an invalid site name.",
    timeout: "The site didn't answer in time, so it couldn't be checked.",
    unreachable: "The site couldn't be reached, so it couldn't be checked.",
    too_many_redirects: "The link kept redirecting too many times.",
    redirect_without_location: "The site redirected without saying where.",
    redirect_bad_location: "The site redirected to an address that couldn't be read.",
  };
  if (map[reason]) return map[reason];
  if (/^redirect_/.test(reason)) return "The link redirects to an address that isn't a safe public https page (" + reason.replace(/^redirect_/, "") + ").";
  return "That link couldn't be checked.";
}
