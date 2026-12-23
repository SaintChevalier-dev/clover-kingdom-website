"use strict";
// Usage insights, page side (2026-12-13): the anonymous beacon (base/insights.js) and the owner-only page (/owner/insights/).
// A tiny fake window / DOM and a fake fetch: no browser, no network.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const tick = () => new Promise((r) => setTimeout(r, 20));

/* ---------------- the beacon ---------------- */
function runBeacon({ dnt, gpc, path = "/", hash = "", width = 1400 } = {}) {
  const listeners = {}, docListeners = {}, calls = [], timers = [];
  const win = { innerWidth: width, location: { pathname: path, hash }, addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); } };
  const nav = { doNotTrack: dnt ? "1" : null, globalPrivacyControl: gpc ? true : undefined };
  let observerCb = null;
  const doc = { body: {}, visibilityState: "visible", addEventListener(t, f, cap) { (docListeners[t] = docListeners[t] || []).push({ f, cap }); } };
  class MO { constructor(cb) { observerCb = cb; } observe() {} }
  const fetch = (url, opts) => { calls.push({ url, opts, body: JSON.parse(opts.body) }); return Promise.resolve({ ok: true }); };
  const ctx = vm.createContext({ window: win, document: doc, navigator: nav, fetch, MutationObserver: MO, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: (i) => { if (timers[i - 1]) timers[i - 1].f = null; }, Date });
  vm.runInContext(read("base/insights.js"), ctx);
  const fire = (name, detail) => (listeners[name] || []).forEach((f) => f({ detail }));
  const click = (target) => (docListeners.click || []).forEach((l) => l.f({ target }));
  const flushTimer = () => { const t = timers.find((x) => x.f); if (t) { const f = t.f; t.f = null; f(); } };
  return { win, calls, fire, click, timers, flushTimer, hide: () => { doc.visibilityState = "hidden"; (docListeners.visibilitychange || []).forEach((l) => l.f()); }, observe: (nodes) => observerCb([{ addedNodes: nodes }]), docListeners, listeners };
}
const entries = (c) => Object.fromEntries(c.body.e.map(([e, d, n]) => [e + (d ? ":" + d : ""), n]));

test("Do Not Track and Global Privacy Control switch the beacon off completely: nothing queued, nothing sent, no listeners", () => {
  for (const o of [{ dnt: true }, { gpc: true }]) {
    const b = runBeacon(o);
    assert.equal(b.win.CKWInsights.enabled, false);
    b.fire("ckw:chat-turn"); b.win.CKWInsights.flush(); b.hide();
    assert.equal(b.calls.length, 0); assert.equal(Object.keys(b.listeners).length, 0); assert.equal(b.timers.length, 0);
  }
});

test("counts are batched: nothing is sent per event, one request goes out on a timer or when the tab is hidden, with the right shape", () => {
  const b = runBeacon({ width: 390 });
  assert.equal(b.win.CKWInsights.enabled, true);
  for (let i = 0; i < 5; i++) b.fire("ckw:chat-turn", { kind: "human" });
  b.fire("ckw:sage-taught"); b.fire("ckw:round-table-click");
  assert.equal(b.calls.length, 0, "nothing sent yet");
  assert.equal(b.timers.filter((t) => t.f).length, 1, "one flush timer, not one per event");
  b.flushTimer();
  assert.equal(b.calls.length, 1);
  const c = b.calls[0];
  assert.equal(c.url, "https://auth.cloverkingdom.net/api/beacon");
  assert.equal(c.opts.method, "POST"); assert.equal(c.opts.credentials, "include"); assert.equal(c.opts.keepalive, true);
  assert.equal(c.body.v, 1); assert.equal(c.body.d, "phone");
  const e = entries(c);
  assert.equal(e.sage_chat, 5); assert.equal(e.teach_sage, 1); assert.equal(e.round_table, 1); assert.equal(e["room_open:round_table"], 1); assert.equal(e["room_open:home"], 1);
  b.fire("ckw:chat-turn"); b.hide(); assert.equal(b.calls.length, 2, "hiding the tab sends what is left");
  b.hide(); assert.equal(b.calls.length, 2, "nothing left means nothing sent");
});

test("device buckets by screen width; the body holds no text, no id and no url", () => {
  for (const [w, d] of [[390, "phone"], [800, "tablet"], [1440, "desktop"]]) { const b = runBeacon({ width: w }); b.win.CKWInsights.flush(); assert.equal(b.calls[0].body.d, d); }
  const b = runBeacon({ path: "/sage/" }); b.fire("ckw:chat-turn", { kind: "human", name: "Ada Test", text: "my secret question" }); b.win.CKWInsights.flush();
  const raw = JSON.stringify(b.calls[0].body);
  assert.doesNotMatch(raw, /Ada|secret|http|cloverkingdom|@/); assert.deepEqual(Object.keys(b.calls[0].body).sort(), ["d", "e", "v"]);
  assert.equal(entries(b.calls[0])["room_open:sage"], 1);
});

test("one tap is one count: a chip that clicks another chip, or a duplicate event, is counted once; chat turns are always counted", () => {
  const b = runBeacon();
  b.fire("ckw:calendar-click"); b.fire("ckw:calendar-click"); b.fire("ckw:calendar-action", { action: "open" }); b.fire("ckw:calendar-action", { action: "close" });
  b.fire("ckw:chat-turn"); b.fire("ckw:chat-turn");
  b.win.CKWInsights.flush(); const e = entries(b.calls[0]);
  assert.equal(e.calendar_open, 1); assert.equal(e["room_open:calendar"], 1); assert.equal(e.sage_chat, 2);
});

test("a Find search is not counted twice; a Universe-screen search is", () => {
  const b = runBeacon();
  b.fire("ckw:universe-search", { search: { source: "find" }, pulse: true }); b.fire("ckw:universe-search", { search: { source: "web" }, pulse: true }); b.fire("ckw:universe-search", { search: {}, pulse: false });
  b.win.CKWInsights.flush(); assert.equal(entries(b.calls[0]).universe_search, 1);
});

test("the classic site counts its own route and the Join page, including after a hash change", () => {
  const b = runBeacon({ path: "/classic/", hash: "#/join" });
  b.win.CKWInsights.flush(); const e = entries(b.calls[0]);
  assert.equal(e["room_open:classic"], 1); assert.equal(e["room_open:classic:join"], 1); assert.equal(e.join_page, 1);
  b.win.location.hash = "#/offers"; b.fire("hashchange"); b.win.CKWInsights.flush();
  assert.equal(entries(b.calls[1])["room_open:classic:offers"], 1); assert.equal(entries(b.calls[1]).join_page, undefined);
});

function chip(cls, attrs, parent) { const n = { attrs, parent, cls, closest(sel) { return sel.split(",").map((s) => s.trim()).some((s) => this.matches(s)) ? this : null; },
  matches(s) { const m = /^\.([\w-]+)(?:\[([\w-]+)\])?$/.exec(s); if (m) return cls.split(" ").includes(m[1]) && (!m[2] || m[2] in attrs); const i = /^#([\w-]+)$/.exec(s); return !!(i && attrs.id === i[1]); },
  getAttribute(k) { return attrs[k] == null ? null : attrs[k]; }, nodeType: 1 }; return n; }
test("offers: a chip row appearing counts as shown (per offer), taps count as clicked or muted, the follow-up chip counts separately", () => {
  const b = runBeacon();
  const mute = chip("offer-chip mute-chip", { "data-mute": "roster" });
  const buy = chip("offer-chip buy-chip", {}); buy.parentNode = { querySelectorAll: () => [mute] };
  const wrap = { nodeType: 1, matches: (s) => s === ".msg-buy", querySelectorAll: (s) => (s === ".mute-chip[data-mute]" ? [mute] : s === ".offer-chip[data-offer]" ? [] : []) };
  b.observe([wrap]);
  const more = chip("offer-chip", { "data-offer": "membership" });
  b.observe([{ nodeType: 1, matches: (s) => s === ".offer-chip[data-offer]", querySelectorAll: () => [] }].map((n) => Object.assign(n, { getAttribute: () => "membership" })));
  b.click(buy); b.click(mute); b.click(more);
  b.win.CKWInsights.flush(); const e = entries(b.calls[0]);
  assert.equal(e["offer_shown:roster"], 1); assert.equal(e["offer_click:roster"], 1); assert.equal(e["offer_mute:roster"], 1);
  assert.equal(e["offer_more_shown:membership"], 1); assert.equal(e["offer_more_click:membership"], 1);
});

test("Report an issue taps are counted (capture phase, so a chip that stops the click is still seen)", () => {
  const b = runBeacon();
  assert.ok(b.docListeners.click.every((l) => l.cap === true), "capture phase");
  b.click(chip("", { id: "bug-report-btn" })); b.click(chip("sage-report-btn", {}));
  b.win.CKWInsights.flush(); assert.equal(entries(b.calls[0]).report_issue, 1, "two taps within a moment are one use");
});

test("a runaway page cannot flood: counting stops after 300 notes", () => {
  const b = runBeacon();
  for (let i = 0; i < 400; i++) b.fire("ckw:chat-turn");
  b.win.CKWInsights.flush(); b.hide();
  const total = b.calls.reduce((s, c) => s + c.body.e.reduce((a, x) => a + x[2], 0), 0);
  assert.ok(total <= 301, "total " + total);
});

test("beacon source and wiring: stores nothing in the browser, no markup injection, never says Public; on the front page, classic and the Sage guide; the privacy page explains it", () => {
  const src = read("base/insights.js");
  assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie|innerHTML|eval\(|XMLHttpRequest|sendBeacon/);
  assert.doesNotMatch(src, /\bpublic\b/i);
  for (const f of ["index.html", "sage/index.html"]) /* 2026-12-23: classic deleted */ assert.match(read(f), /<script src="\/base\/insights\.js\?v=2" defer><\/script>/, f);
  const p = read("privacy/index.html");
  assert.match(p, /Counting what is used/); assert.match(p, /no IP address, no cookie or other id/); assert.match(p, /Do Not Track or Global Privacy Control/); assert.match(p, /kept for 90 days/); assert.match(p, /Last edited Dec 13, 2026/);
});

/* ---------------- the owner page ---------------- */
class Node {
  constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {}; this._text = ""; this.className = ""; }
  setAttribute(k, v) { this.attrs[k] = v; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); }
  get firstChild() { return this.children[0] || null; }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  all(out = []) { out.push(this); this.children.forEach((c) => c.all && c.all(out)); return out; }
}
const DATA = { ok: true, today: "2026-12-13", since: "2026-12-12",
  features: [{ id: "sage_chat", label: "Chatted with Sage", today: 4, d7: 10, d30: 20, guests30: 14, members30: 6 }, { id: "report_issue", label: "Report an issue opened", today: 0, d7: 0, d30: 0, guests30: 0, members30: 0 }],
  leastUsed: [{ id: "report_issue", label: "Report an issue opened", d7: 0, d30: 0 }],
  rooms: [{ room: "home", today: 5, d7: 5, d30: 5, guests30: 4, members30: 1 }], devices: { phone: 3, tablet: 0, desktop: 2 }, opens30: { guests30: 4, members30: 1 },
  offers: [{ id: "roster", d7: { shown: 4, clicked: 1, muted: 1 }, d30: { shown: 4, clicked: 1, muted: 1 } }],
  finds: { hit: { today: 1, d7: 1, d30: 1 }, web: { today: 0, d7: 0, d30: 0 }, none: { today: 2, d7: 2, d30: 2 } },
  wants: [{ term: "kettlebell", d7: 2, d30: 5, guests30: 4, members30: 1 }] };
const SAGE_DATA = { ok: true, questions: { today: 3, d7: 9, d30: 30, guests30: 28, members30: 2 }, topics: [{ id: "offers", label: "Offers, prices and buying", today: 2, d7: 6, d30: 20, guests30: 20, members30: 0 }], outcomes: [{ outcome: "written_offer_offer", d30: 12 }], offers: [{ offerId: "roster", kind: "offer", d30: 12 }, { offerId: "roster", kind: "muted", d30: 5 }] };
function runOwner({ me, mine = DATA, sage = SAGE_DATA, sageStatus = 200, mineStatus = 200 } = {}) {
  const body = new Node("body"); const card = Object.assign(new Node("main"), { attrs: { id: "card" } }); body.appendChild(card);
  const doc = { body, createElement: (t) => new Node(t), createTextNode: (t) => ({ textContent: String(t) }), getElementById: (id) => (id === "card" ? card : null) };
  const calls = [];
  const fetch = (url, opts) => { calls.push({ url, opts }); const send = (status, b) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(b) });
    if (/\/api\/me/.test(url)) return send(me.signedIn === false ? 401 : 200, me);
    if (/\/api\/owner\/insights/.test(url)) return send(mineStatus, mine);
    if (/\/api\/sage-pass/.test(url)) return send(200, { pass: "pass-x" });
    if (/\/insights$/.test(url)) return send(sageStatus, sage);
    return send(404, {}); };
  vm.runInContext(read("owner/insights/insights.js"), vm.createContext({ document: doc, window: {}, fetch, console }));
  return { card, calls };
}
test("owner page: a Guest, a signed-out visitor and a Member see only 'Nothing to see here.' and no owner call is made", async () => {
  for (const me of [{ signedIn: false, guest: true }, { signedIn: true, isOwner: false }, { signedIn: true }]) {
    const p = runOwner({ me }); await tick();
    assert.match(p.card.textContent, /Nothing to see here\./); assert.doesNotMatch(p.card.textContent, /Usage insights|Chatted/);
    assert.equal(p.calls.some((c) => /owner\/insights|sage-pass|\/insights$/.test(c.url)), false);
  }
  const out = runOwner({ me: { signedIn: false } }); await tick();
  assert.ok(out.card.all().some((n) => n.tagName === "a" && /auth\/login/.test(n.attrs.href)));
  const denied = runOwner({ me: { signedIn: true, isOwner: true }, mineStatus: 403, mine: { error: "forbidden" } }); await tick();
  assert.match(denied.card.textContent, /Nothing to see here\./);
});
test("owner page: for the owner it shows every section with the counts, Guests and Members wording, honest thin-data warning", async () => {
  const p = runOwner({ me: { signedIn: true, isOwner: true } }); await tick();
  const t = p.card.textContent;
  for (const s of ["Usage insights", "What people use", "Chatted with Sage", "Rooms and pages opened", "The Webverse (front page)", "What people ask Sage about", "Offers, prices and buying", "Offers: shown, clicked, muted", "Tek Tribe Roster", "25%", "Looking for something we don't have", "kettlebell", "Nothing found", "Candidates to strip back", "Report an issue opened", "Only 5 rooms or pages", "Guests (30 days)", "Members (30 days)", "Chicago time"]) assert.ok(t.includes(s), "missing: " + s);
  assert.doesNotMatch(t, /\bpublic\b/i, "Guests and Members, never Public");
  assert.ok(p.calls.some((c) => c.url === "https://ck-sage-live.cloverkingdom.workers.dev/insights" && c.opts.headers.Authorization === "Bearer pass-x"), "Sage counts are read with the owner's pass");
});
test("owner page: if the Sage log is unreachable the rest still shows, with one honest line", async () => {
  const p = runOwner({ me: { signedIn: true, isOwner: true }, sage: {}, sageStatus: 500 }); await tick();
  const t = p.card.textContent;
  assert.match(t, /The Sage log could not be reached just now\./); assert.match(t, /What people use/); assert.match(t, /kettlebell/);
});
test("owner page source: text goes in as text only, nothing stored, only the two Kingdom Workers are called, noindex, tight CSP, never says Public", () => {
  const src = read("owner/insights/insights.js"), html = read("owner/insights/index.html");
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|eval\(/);
  assert.match(html, /noindex, nofollow/); assert.match(html, /default-src 'none'; script-src 'self'(?: https:\/\/static\.cloudflareinsights\.com)?; style-src 'self'; connect-src (?:https:\/\/cloudflareinsights\.com )?https:\/\/auth\.cloverkingdom\.net https:\/\/ck-sage-live\.cloverkingdom\.workers\.dev/);
  assert.doesNotMatch(html, /<script>|onclick=|style=/);
  assert.doesNotMatch(src + html + read("owner/insights/insights.css"), /\bpublic\b/i);
});
