import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Offers = require("../base/kingdom-offers.js");
const Dismiss = require("../base/sage-offer-dismiss.js");
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

const LIVE_DOORS = [
  ["sme-pack", "https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06", "$33"],
  ["book", "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b", "$33"],
  ["spark", "https://buy.stripe.com/14A14n0r835S3p86Rgbsc07", "$27"],
  ["guided", "https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08", "$97"],
  ["done-for-you", "https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09", "$297"],
  ["roster", "https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a", "$897"],
  ["membership", "https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c", "$33/month"],
];
const TEMPLATES = [
  "grok_bot_template_sage",
  "grok_bot_template_knight",
  "grok_bot_template_painter",
  "grok_bot_template_roster",
];

function cspOf(html) {
  const m = /Content-Security-Policy" content="([^"]+)"/.exec(html);
  assert.ok(m, "CSP meta");
  return m[1];
}
function directive(csp, name) {
  const parts = csp.split(";").map((s) => s.trim());
  const hit = parts.find((p) => p === name || p.startsWith(name + " "));
  assert.ok(hit, name);
  return hit;
}

test("Webverse doors list the 7 live Stripe doors and 4 gated templates", () => {
  const html = rd("index.html");
  const js = rd("base/webverse-offers.js");
  /* 2026-12-22 (543668b): the Offers doors panel was removed from the front page on purpose. The script stays loaded and
     returns early with no list on the page; the 7 live doors and 4 gated templates live on /offers/ and the registry. */
  assert.doesNotMatch(html, /id="webverse-offers"|id="doors-toggle"|id="doors-panel"/);
  assert.match(js, /if \(!listEl \|\| !REG\) return;/);
  const html2 = rd("offers/index.html"), reg = rd("base/kingdom-offers.js");
  assert.match(rd("base/base.css"), /\.doors \{ position: fixed;/);
  assert.match(js, /doors-toggle/);
  for (const [, url, price] of LIVE_DOORS) {
    assert.ok(reg.includes(url) && html2.includes(url), url);
    assert.ok(html2.includes(price), price);
  }
  for (const id of TEMPLATES) {
    const o = Offers.offerById(id);
    assert.ok(reg.includes(o.name), o.name);
    assert.equal(o.freeAccess, false);
    assert.equal(o.gated, true);
    assert.equal(o.checkoutOpen, false);
    assert.equal(o.buyUrl, null);
  }
  assert.match(js, /Not open yet/); assert.match(js, /Paid/); assert.match(js, /Gated/);
  assert.match(js, /buy\.stripe\.com/);
  assert.match(js, /\/api\/offers/);
  assert.match(js, /Not open yet/);
  assert.doesNotMatch(js, /checkout\.stripe\.com|\/api\/offers\/.+\/checkout/);
  assert.match(rd("sage/index.html"), /kingdom-offers\.js\?v=3/);
  assert.match(rd("base/base.js"), /catalogChipsForSage/);
  assert.match(rd("base/base.js"), /renderGatedCard/);
  assert.match(rd("base/base.js"), /offerShownAsGatedInSage/);
});

test("Sage gated cards stay unpriced, point at /offers/, and keep Not interested", () => {
  const doc = {
    createElement(tag) {
      return {
        tagName: String(tag).toUpperCase(),
        className: "",
        textContent: "",
        children: [],
        attrs: {},
        href: "",
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
        appendChild(c) { this.children.push(c); return c; },
        addEventListener() {},
        querySelector(sel) {
          const walk = (n, out) => { (n.children || []).forEach((c) => { out.push(c); walk(c, out); }); return out; };
          return walk(this, []).find((n) => sel[0] === "." && String(n.className || "").split(/\s+/).includes(sel.slice(1))) || null;
        },
      };
    },
  };
  const card = Dismiss.renderGatedCard(doc, Offers.offerById("grok_bot_template_sage"), () => {});
  const link = card.querySelector(".gated-chip");
  const mute = card.querySelector(".not-interested");
  assert.equal(link.href, "/offers/");
  assert.match(link.textContent, /Paid · Gated · Not open yet/);
  assert.doesNotMatch(link.textContent, /\$\d/);
  assert.equal(mute.textContent, "Not interested");
  assert.equal(mute.getAttribute("data-mute"), "grok_bot_template_sage");
});

test("/offers/ CSP allows Cloudflare /cdn-cgi/rum without weakening other directives", () => {
  const html = rd("offers/index.html");
  const csp = cspOf(html);
  const connect = directive(csp, "connect-src");
  assert.match(connect, /(?:^|\s)'self'(?:\s|$)/);
  assert.match(connect, /https:\/\/cloudflareinsights\.com/);
  assert.match(connect, /https:\/\/auth\.cloverkingdom\.net/);
  assert.equal(directive(csp, "default-src"), "default-src 'self'");
  assert.equal(directive(csp, "script-src"), "script-src 'self' https://static.cloudflareinsights.com");
  assert.equal(directive(csp, "style-src"), "style-src 'self'");
  assert.equal(directive(csp, "img-src"), "img-src 'self'");
  assert.equal(directive(csp, "object-src"), "object-src 'none'");
  assert.equal(directive(csp, "base-uri"), "base-uri 'self'");
  assert.equal(directive(csp, "form-action"), "form-action 'none'");
  assert.equal(directive(csp, "frame-src"), "frame-src 'none'");
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
});

test("/offers/ uses the same crest favicon as the Webverse and /sage/", () => {
  const offers = rd("offers/index.html");
  const home = rd("index.html");
  const sage = rd("sage/index.html");
  assert.match(offers, /<link rel="icon" type="image\/svg\+xml" href="\/images\/crest\.svg">/);
  assert.match(home, /<link rel="icon" type="image\/svg\+xml" href="\/images\/crest\.svg">/);
  assert.match(sage, /<link rel="icon" type="image\/svg\+xml" href="\/images\/crest\.svg">/);
  assert.equal(fs.existsSync(new URL("../images/crest.svg", import.meta.url)), true);
  assert.doesNotMatch(offers, /favicon\.ico/);
});
