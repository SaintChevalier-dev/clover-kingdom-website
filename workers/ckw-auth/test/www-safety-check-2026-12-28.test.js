import { test } from "node:test";
import assert from "node:assert/strict";
import { safetyCheck, checkUrlShape, embeddability, hostSignals, followSafely } from "../safety-check.js";

const resp = (status, h = {}, loc) => ({ status, headers: new Headers({ ...h, ...(loc ? { location: loc } : {}) }), body: null });

test("https is required; http and other schemes are refused before any fetch", async () => {
  let calls = 0; const f = async () => { calls++; return resp(200); };
  for (const [u, reason] of [["http://example.com/", "https_required"], ["javascript:alert(1)", "scheme_not_allowed"], ["data:text/html,x", "scheme_not_allowed"], ["file:///etc/passwd", "scheme_not_allowed"]]) {
    const r = await safetyCheck({}, { body: { url: u }, fetchFn: f });
    assert.equal(r.verdict, "blocked", u); assert.equal(r.reason, reason, u); assert.equal(r.safe_to_park, false);
  }
  assert.equal(calls, 0);
});

test("SSRF: IP literals, loopback, private, link-local, localhost and internal names are refused", async () => {
  let calls = 0; const f = async () => { calls++; return resp(200); };
  for (const u of ["https://127.0.0.1/", "https://10.0.0.5/", "https://192.168.1.1/", "https://169.254.169.254/latest", "https://localhost/", "https://[::1]/", "https://db.internal/", "https://printer.local/", "https://2130706433/", "https://example.com:8443/"]) {
    const r = await safetyCheck({}, { body: { url: u }, fetchFn: f });
    assert.equal(r.verdict, "blocked", u);
  }
  assert.equal(checkUrlShape("https://user:pw@example.com/").reason, "credentials_in_url");
  assert.equal(calls, 0);
});

test("redirects are followed by hand and a hop to a private or http address is blocked", async () => {
  const seen = [];
  const f = async (u, init) => { seen.push([u, init.redirect]); if (u === "https://a.example.com/") return resp(302, {}, "https://b.example.org/p"); if (u === "https://b.example.org/p") return resp(200); if (u === "https://c.example.com/") return resp(301, {}, "http://169.254.169.254/"); return resp(200); };
  const ok = await safetyCheck({}, { body: { url: "https://a.example.com/" }, fetchFn: f });
  assert.deepEqual(ok.redirects, ["https://a.example.com/", "https://b.example.org/p"]);
  assert.equal(ok.final_domain, "b.example.org");
  assert.ok(ok.warnings.some((w) => w.code === "redirect_to_other_site"));
  assert.ok(seen.every(([, r]) => r === "manual"));
  const bad = await safetyCheck({}, { body: { url: "https://c.example.com/" }, fetchFn: f });
  assert.equal(bad.verdict, "blocked"); assert.equal(bad.safe_to_park, false);
  assert.ok(!seen.some(([u]) => u.includes("169.254")));
  const loop = await followSafely("https://l.example.com/", async () => resp(302, {}, "https://l.example.com/"));
  assert.equal(loop.error, "too_many_redirects");
});

test("HTTP status: 200 passes, 404 is a warning and not parked", async () => {
  const ok = await safetyCheck({}, { body: { url: "https://shop.example.com/item" }, fetchFn: async () => resp(200) });
  assert.equal(ok.verdict, "passed"); assert.equal(ok.safe_to_park, true); assert.equal(ok.http_status, 200);
  const gone = await safetyCheck({}, { body: { url: "https://shop.example.com/missing" }, fetchFn: async () => resp(404) });
  assert.equal(gone.verdict, "warning"); assert.equal(gone.safe_to_park, false);
  const down = await safetyCheck({}, { body: { url: "https://shop.example.com/" }, fetchFn: async () => { throw new Error("net"); } });
  assert.equal(down.verdict, "unverified"); assert.equal(down.safe_to_park, false);
});

test("suspicious domain signals: punycode, lookalike brand, abused TLD; real brand passes", () => {
  assert.ok(hostSignals("xn--pypal-4ve.com").some((w) => w.code === "punycode_host" && w.level === "danger"));
  assert.ok(hostSignals("paypa1.com").some((w) => w.code === "lookalike_brand"));
  assert.ok(hostSignals("amaz0n-deals.com").some((w) => w.code === "brand_in_unrelated_domain"));
  assert.ok(hostSignals("cheap-goods.tk").some((w) => w.code === "abused_tld"));
  assert.ok(hostSignals("amazon.secure-login.com").some((w) => w.code === "brand_in_subdomain"));
  assert.deepEqual(hostSignals("www.amazon.com"), []);
  assert.deepEqual(hostSignals("www.walmart.com"), []);
});

test("embeddability reads X-Frame-Options and CSP frame-ancestors truthfully", () => {
  assert.equal(embeddability(new Headers({}), "https://cloverkingdom.net").embeddable, true);
  assert.equal(embeddability(new Headers({ "x-frame-options": "DENY" })).reason, "x_frame_options_deny");
  assert.equal(embeddability(new Headers({ "x-frame-options": "SAMEORIGIN" })).embeddable, false);
  assert.equal(embeddability(new Headers({ "content-security-policy": "default-src 'self'; frame-ancestors 'none'" })).reason, "frame_ancestors_none");
  assert.equal(embeddability(new Headers({ "content-security-policy": "frame-ancestors 'self' https://*.example.org" }), "https://cloverkingdom.net").embeddable, false);
  assert.equal(embeddability(new Headers({ "content-security-policy": "frame-ancestors *" }), "https://cloverkingdom.net").embeddable, true);
  assert.equal(embeddability(new Headers({ "content-security-policy": "frame-ancestors https://cloverkingdom.net" }), "https://cloverkingdom.net").embeddable, true);
});

test("every verdict carries the third-party separation notice", async () => {
  const r = await safetyCheck({}, { body: { url: "https://shop.example.com/" }, fetchFn: async () => resp(200) });
  assert.match(r.third_party_notice, /outside Clover Kingdom's jurisdiction/);
  assert.match(r.third_party_notice, /no responsibility/);
  const bad = await safetyCheck({}, { body: {}, fetchFn: async () => resp(200) });
  assert.equal(bad.error, "url_required");
});
