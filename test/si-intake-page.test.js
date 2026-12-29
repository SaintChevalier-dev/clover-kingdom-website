"use strict";
// Public /intake/ page and owner /intake/admin list: SI wording, no AI, no private paths, owner gate on the page.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const tick = () => new Promise((r) => setTimeout(r, 20));

test("intake page matches the site style hooks and asks for the SI fields", () => {
  const html = read("intake/index.html");
  assert.doesNotMatch(html, /guest-stay\.js/);
  assert.match(html, /Talk with an SI/);
  assert.match(html, /Where did you find the Kingdom/);
  assert.match(html, /An X post/);
  assert.match(html, /company_website/);
  assert.match(html, /intake\/intake\.js/);
  assert.doesNotMatch(html, /\bAI\b/);
  assert.doesNotMatch(html, /canonical|canon/i);
  assert.doesNotMatch(html, /\/intake\/admin/);
  assert.doesNotMatch(html + read("intake/intake.js"), /jacob|chevalierlabs|RESEND|OWNER_NOTIFY|sk_live|private path/i);
});

test("intake script talks only to the auth Worker and never prints trust scores", () => {
  const js = read("intake/intake.js");
  const urls = js.match(/https?:\/\/[^"'\s]+/g) || [];
  for (const u of urls) assert.ok(u.startsWith("https://auth.cloverkingdom.net"), u);
  assert.match(js, /\/api\/intake\/follow-up/);
  assert.match(js, /\/api\/intake/);
  assert.doesNotMatch(js, /trust_score|flagged|innerHTML/);
  assert.doesNotMatch(js, /\bAI\b/);
});

test("admin page is noindex, owner-gated, and can mark handled", () => {
  const html = read("intake/admin/index.html");
  const js = read("intake/admin/admin.js");
  assert.match(html, /noindex, nofollow/);
  assert.match(js, /isOwner/);
  assert.match(js, /Nothing to see here/);
  assert.match(js, /\/api\/owner\/intakes/);
  assert.match(js, /Mark handled/);
  assert.doesNotMatch(js, /innerHTML|localStorage/);
});

class Node {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.className = ""; this.textContent = ""; this.disabled = false; }
  setAttribute(k, v) { this.attrs[k] = v; }
  appendChild(c) { this.children.push(c); if (c && c.textContent) this.textContent += c.textContent; return c; }
  addEventListener() {}
  get firstChild() { return this.children[0] || null; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); this.textContent = this.children.map((x) => x.textContent || "").join(""); }
  all(out = []) { out.push(this); this.children.forEach((c) => c.all && c.all(out)); return out; }
}

function runAdmin(me, listStatus = 200) {
  const body = new Node("body");
  const card = Object.assign(new Node("main"), { attrs: { id: "card" } });
  body.appendChild(card);
  const doc = { body, createElement: (t) => new Node(t), getElementById: (id) => (id === "card" ? card : null) };
  const calls = [];
  const fetch = (url) => {
    calls.push(String(url));
    const send = (status, b) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(b) });
    if (/\/api\/me/.test(url)) return send(me.signedIn === false ? 401 : 200, me);
    if (/\/api\/owner\/intakes$/.test(url)) return send(listStatus, listStatus === 200 ? { ok: true, intakes: [{ id: 1, name: "River", flagged: true, trust_tier: "referred", trust_tier_label: "referred", trust_score: 54, found_via: "referral", message: "Hello", want: "A talk", reasons: ["Trust tier: referred"], handled: false, created_at: "2026-12-29" }] } : { error: "forbidden" });
    return send(404, {});
  };
  vm.runInContext(read("intake/admin/admin.js"), vm.createContext({ document: doc, window: {}, fetch, console }));
  return { card, calls };
}

test("admin page: a Guest and a Member see only Nothing to see here, and no list call is made", async () => {
  for (const me of [{ signedIn: false }, { signedIn: true, isOwner: false }]) {
    const p = runAdmin(me); await tick();
    assert.match(p.card.textContent, /Nothing to see here/);
    assert.equal(p.calls.some((u) => /owner\/intakes/.test(u)), false);
  }
});

test("admin page: the owner sees intakes, tiers, flags, and Mark handled", async () => {
  const p = runAdmin({ signedIn: true, isOwner: true }); await tick(); await tick(); await tick();
  const t = p.card.textContent;
  assert.match(t, /SI intake/);
  assert.match(t, /River/);
  assert.match(t, /flagged/);
  assert.match(t, /referred/);
  assert.match(t, /Mark handled/);
});
