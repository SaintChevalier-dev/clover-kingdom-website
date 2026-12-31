"use strict";
// DRAGON's private room (/dragon/, Room 3, the owner only), local build 2026-12-26. Records: Saint Chevalier.
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const D = require(join(root, "dragon", "dragon.js"));

test("the room page exists, loads its own gate and scripts, is noindex, and shows DRAGON and Saint Chevalier", () => {
  const html = read("dragon/index.html");
  for (const s of ["/dragon/gate.js", "/dragon/dragon.js", "/dragon/room.js", "/dragon/dragon.css", "/my-cave/room-bar.js"]) assert.ok(html.includes(s), s);
  assert.ok(html.indexOf("/dragon/gate.js") < html.indexOf("<body"), "the gate runs in the head");
  assert.match(html, /<html lang="en" data-dragon-gate="pending">/);
  assert.match(html, /<main class="dg-room" id="dg-room" hidden>/, "the room is hidden until the gate opens it");
  assert.match(read("dragon/dragon.css"), /html\[data-dragon-gate="pending"\] body \{ visibility: hidden; \}/);
  assert.match(html, /noindex, nofollow/);
  assert.match(html, /href="\/" id="dg-back-hall">Back to the Webverse hall/);
  for (const who of ["DRAGON", "Saint Chevalier"]) assert.match(html, new RegExp("<h2>" + who + "<\\/h2>"));
  for (const id of ["dg-wallets", "dg-cal-upcoming", "dg-cal-past", "dg-doors", "dg-locks", "dg-teks"]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.doesNotMatch(html, /guest-stay\.js/);
});

test("CSP stays tight: own scripts only, reads only the login service, no forms, no frames", () => {
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(read("dragon/index.html"))[1];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self' https:\/\/static\.cloudflareinsights\.com;/);
  assert.match(csp, /connect-src https:\/\/cloudflareinsights\.com 'self' https:\/\/auth\.cloverkingdom\.net;/);
  assert.match(csp, /form-action 'none'/); assert.match(csp, /frame-src 'none'/); assert.match(csp, /object-src 'none'/);
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
});

test("the owner enters: isOwner === true from the server, signed in, not locked", () => {
  assert.deepEqual(D.accessDecision({ signedIn: true, isOwner: true }), { allowed: true, tier: "Owner", reason: "owner-room" });
  assert.equal(D.accessDecision({ signedIn: true, isOwner: true, membershipPaid: true, staff: "admin" }).allowed, true);
});

test("local draft 2026-12-27: a paid Member, Moderator and Admin enter, same member rule as Valhalla's room", () => {
  assert.deepEqual(D.accessDecision({ signedIn: true, membershipPaid: true }), { allowed: true, tier: "Member", reason: "member-room" });
  for (const me of [{ signedIn: true, webverse: true }, { signedIn: true, mode: "member" }, { signedIn: true, tier: "member" },
    { signedIn: true, capabilities: { memberRooms: true } }]) assert.equal(D.accessDecision(me).tier, "Member", JSON.stringify(me));
  assert.equal(D.accessDecision({ signedIn: true, staff: "moderator" }).tier, "Moderator");
  assert.equal(D.accessDecision({ signedIn: true, tier: "moderator" }).tier, "Moderator");
  assert.equal(D.accessDecision({ signedIn: true, staff: "admin", tier: "admin" }).tier, "Admin");
});

test("Guest, logged-in unpaid, locked, banned and look-alike owner or member fields are still refused", () => {
  const refused = [null, undefined, {}, "owner", { signedIn: false, isOwner: true }, { isOwner: true }, { signedIn: true, membershipPaid: true, guestLocked: false, banned: false, signedIn: false },
    { signedIn: true }, { signedIn: true, tier: "guest" }, { signedIn: true, membershipPaid: "true" }, { signedIn: true, capabilities: { memberRooms: "true" } },
    { signedIn: true, tier: "owner" }, { signedIn: true, role: "owner" }, { signedIn: true, owner: true }, { signedIn: true, isOwner: "true" }, { signedIn: true, isOwner: 1 },
    { signedIn: "true", isOwner: true }, { signedIn: "true", membershipPaid: true }, { signedIn: true, isOwner: true, guestLocked: true }, { signedIn: true, isOwner: true, banned: true },
    { signedIn: true, membershipPaid: true, guestLocked: true }, { signedIn: true, staff: "admin", banned: true }];
  for (const me of refused) assert.equal(D.accessDecision(me).allowed, false, JSON.stringify(me));
  assert.equal(D.accessDecision({ signedIn: true }).reason, "logged-in-unpaid");
  assert.equal(D.accessDecision({ signedIn: false }).reason, "guest");
});

async function runGate(me, opts = {}) {
  const calls = { replace: null, store: {}, fetched: [] };
  const html = { attrs: { "data-dragon-gate": "pending" }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; } };
  const room = { hidden: true };
  let onReady = null;
  const doc = { readyState: "loading", documentElement: html, getElementById: (id) => (id === "dg-room" ? room : null),
    addEventListener: (type, fn) => { if (type === "DOMContentLoaded") onReady = fn; }, dispatchEvent: () => true };
  const ctx = { window: { CKWDragonRoom: D }, document: doc, CustomEvent: function () {},
    location: { replace: (u) => { calls.replace = u; }, search: "" },
    sessionStorage: { setItem: (k, v) => { calls.store[k] = v; } },
    fetch: (u, o) => { calls.fetched.push([u, o && o.method]); if (String(u).indexOf("/api/vault/enter") >= 0) return opts.vaultFail ? Promise.reject(new Error("offline")) : Promise.resolve({ ok: !opts.vaultRefused, json: () => Promise.resolve(opts.vaultRefused ? { ok: false, open: false } : { ok: true, open: true }) }); return opts.fail ? Promise.reject(new Error("offline")) : Promise.resolve({ json: () => opts.badJson ? Promise.reject(new Error("x")) : Promise.resolve(me) }); } };
  vm.createContext(ctx);
  vm.runInContext(read("dragon/gate.js"), ctx);
  onReady();
  await new Promise((r) => setTimeout(r, 5));
  calls.roomShown = !room.hidden; calls.gate = html.attrs["data-dragon-gate"];
  return calls;
}

test("gate: the owner stays and the room is shown; the gate reads /api/me?quiet=1 with GET only", async () => {
  const c = await runGate({ signedIn: true, isOwner: true });
  assert.equal(c.replace, null); assert.equal(c.roomShown, true); assert.equal(c.gate, "open");
  assert.deepEqual(c.fetched, [["https://auth.cloverkingdom.net/api/me?quiet=1", undefined], ["https://auth.cloverkingdom.net/api/vault/enter", "POST"]]);
});

test("gate: a paid Member, Moderator and Admin stay and the room is shown", async () => {
  for (const me of [{ signedIn: true, membershipPaid: true }, { signedIn: true, staff: "admin", tier: "admin", webverse: true }, { signedIn: true, staff: "moderator" }]) {
    const c = await runGate(me);
    assert.equal(c.replace, null, JSON.stringify(me));
    assert.equal(c.roomShown, true); assert.equal(c.gate, "open");
  }
});

test("gate: Guest, logged-in unpaid, an offline login service, and a broken answer are sent back to / with the DRAGON notice", async () => {
  for (const me of [null, { signedIn: false }, { signedIn: true }, { signedIn: true, tier: "guest" }]) {
    const c = await runGate(me);
    assert.equal(c.replace, "/?roomNotice=dragon", JSON.stringify(me));
    assert.equal(c.roomShown, false); assert.equal(c.gate, "pending");
    assert.match(c.store["ckw.roomNotice"], /for Members, Moderators and Admins/);
  }
  assert.equal((await runGate(null, { fail: true })).replace, "/?roomNotice=dragon");
  assert.equal((await runGate(null, { badJson: true })).replace, "/?roomNotice=dragon");
});

test("the Webverse hall knows the DRAGON notice, and the cache pin moved with it", () => {
  const n = read("base/room-notice.js");
  assert.match(n, /dragon: "DRAGON's room is for Members, Moderators and Admins\. You were brought back to the Webverse hall\."/);
  assert.match(n, /valhalla: "Valhalla's roadmap room is for Members, Moderators and Admins/);
  assert.match(read("index.html"), /\/base\/room-notice\.js\?v=2/);
  assert.equal(D.NOTICE_TEXT, "DRAGON's room is for Members, Moderators and Admins. You were brought back to the Webverse hall.");
});

test("money calendar: only money posts, archived dropped, sorted ahead / past around today (CT date)", () => {
  const posts = [
    { id: "a", post_date: "2026-12-12", kind: "milestone", title: "Webverse Phase 1 is Live", body: "$33/mo Clover Kingdom Membership", visibility: "public" },
    { id: "b", post_date: "2026-12-30", kind: "drop", title: "SME Pack drop", body: "", visibility: "member" },
    { id: "c", post_date: "2026-12-28", kind: "event", title: "Movie night", body: "popcorn", visibility: "public" },
    { id: "d", post_date: "2026-12-27", event_date: "2027-01-05", kind: "event", title: "Stripe Tax filing check", body: "" },
    { id: "e", post_date: "2026-12-29", kind: "drop", title: "Archived drop", archived: 1 },
    { id: "f", post_date: "not-a-date", kind: "drop", title: "bad date" },
  ];
  const cal = D.moneyCalendar(posts, "2026-12-26");
  assert.deepEqual(cal.upcoming.map((i) => i.id), ["b", "d"]);
  assert.deepEqual(cal.past.map((i) => i.id), ["a"]);
  assert.equal(cal.upcoming[0].visibility, "Members"); assert.equal(cal.past[0].visibility, "Guests");
  assert.equal(cal.upcoming[1].date, "2027-01-05", "event_date wins over post_date");
  assert.deepEqual(D.moneyCalendar(null, "x"), { upcoming: [], past: [] });
  assert.equal(D.isMoneyPost({ title: "Movie night", body: "popcorn" }), false);
});

test("wallets: whole, non-negative numbers only; no session means 'Not read', never a made-up balance", () => {
  const rows = D.walletRows({ signedIn: true, held_ess: 0, seat_essence: 12.9, tier: "Seed", hasRow: false });
  assert.deepEqual(rows.map((r) => r.value), ["0", "12 Seed", "None yet"]);
  assert.equal(D.walletRows({ signedIn: true, held_ess: -5, seat_essence: "NaN" })[0].value, "0");
  assert.equal(D.walletRows({ signedIn: false })[0].value, "Not read");
  assert.equal(D.walletRows(null)[0].value, "Not read");
});

test("money doors: live non-template offers with an https buy.stripe.com link only", () => {
  const doors = D.moneyDoors([
    { id: "book", name: "Book", state: "live", kind: "scroll", priceLabel: "$33", buyUrl: "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b" },
    { id: "dfy-si-setup", name: "Done-For-You Connected SI Archetype Setup", state: "live", kind: "service", priceCents: 50000, buyUrl: "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d" },
    { id: "membership", name: "Membership", state: "live", kind: "membership", priceCents: 3300, interval: "month", buyUrl: "https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c" },
    { id: "tpl", name: "Template", state: "staged", kind: "grok_bot_template", buyUrl: null },
    { id: "evil", name: "Evil", state: "live", kind: "scroll", buyUrl: "javascript:alert(1)" },
    { id: "http", name: "Plain", state: "live", kind: "scroll", buyUrl: "http://buy.stripe.com/x" },
    { id: "other", name: "Other", state: "live", kind: "scroll", buyUrl: "https://buy.stripe.com.evil.example/x" },
  ]);
  assert.deepEqual(doors.map((d) => d.id), ["book", "dfy-si-setup", "membership"]);
  assert.deepEqual(doors.map((d) => d.price), ["$33", "$500", "$33/mo"]);
  assert.deepEqual(D.moneyDoors(undefined), []);
});

test("writes only the member's own Kingdom Cards: reads are GET; the only write methods are the card POST, PATCH and DELETE", () => {
  for (const f of ["dragon/dragon.js", "dragon/gate.js", "dragon/room.js"]) {
    const s = read(f);
    // Vault door (draft 2026-12-31): the gate may POST /api/vault/enter and the room may POST /api/vault/leave. Nothing else is written.
    const noVault = s.replace(/\/api\/vault\/enter", \{ method: "POST"/g, "").replace(/\/api\/vault\/(enter|leave)/g, "");
    if (f === "dragon/gate.js") assert.doesNotMatch(noVault, /method:\s*"(POST|PUT|PATCH|DELETE)"|"POST"|"PATCH"|"DELETE"|"PUT"/, f);
    if (f === "dragon/dragon.js") assert.doesNotMatch(s, /method:\s*"(POST|PUT|PATCH|DELETE)"|"POST"|"PATCH"|"DELETE"|"PUT"/, f);
    assert.doesNotMatch(s, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|localStorage/, f);
  }
  const room = read("dragon/room.js");
  assert.deepEqual([...room.matchAll(/get\("([^"]+)"\)/g)].map((m) => m[1]), ["/api/cards/me", "/api/ess/me", "/api/calendar/posts", "/api/offers", "/api/cards/me"]);
  assert.match(room, /method: "GET", credentials: "include", cache: "no-store", headers: \{ "X-CKW-Room": "vault" \}/);
  const roomWrites = read("dragon/room.js");
  assert.deepEqual([...new Set([...room.replace(/\/api\/vault\/leave/g, "").matchAll(/"(POST|PUT|PATCH|DELETE)"/g)].map((m) => m[1]))].sort(), ["DELETE", "PATCH", "POST"]);
  assert.match(roomWrites, /send\(id \? "PATCH" : "POST", id \? "\/api\/cards\/me\/" \+ encodeURIComponent\(id\) : "\/api\/cards\/me", b\)/);
  assert.match(roomWrites, /send\("DELETE", "\/api\/cards\/me\/" \+ encodeURIComponent\(id\)\)/);
  assert.doesNotMatch(roomWrites, /send\([^)]*\/api\/ess/, "the ESS bank is never written");
  const html = read("dragon/index.html");
  assert.equal((html.match(/<form/gi) || []).length, 1, "one form: the Kingdom Cards form");
  assert.doesNotMatch(html, /onclick=|<script>[^<]/i);
});

test("zero secrets, Saint Chevalier only on records, Scroll stays private, official words only", () => {
  const files = readdirSync(join(root, "dragon")).map((f) => "dragon/" + f); /* the room's own files (this test file names the patterns it hunts for) */
  for (const f of files) {
    const s = read(f);
    assert.doesNotMatch(s, /sk_live_|sk_test_|rk_live_|whsec_|pk_live_|Bearer |api[_-]?key\s*[:=]/i, f);
    assert.doesNotMatch(s, /[A-Z0-9_]*(SECRET|TOKEN|PASSWORD)[A-Z0-9_]*\s*[:=]/, f);
    assert.doesNotMatch(s, /\bJacob\b|jacobchevalier|hotmail|Wizard King/i, f);
    assert.doesNotMatch(s, /chevalierlabs|scroll lite|scrollasi|base44|Paragon|[A-Z]:\\\\Kingdom/i, f);
    assert.doesNotMatch(s, /\bcanon(ical)?\b|dogfood/i, f);
  }
});

test("local draft: the room bar has a DRAGON link beside Valhalla so a member can go there; still no sitemap or public nav", () => {
  assert.doesNotMatch(read("sitemap.xml"), /dragon/i);
  assert.doesNotMatch(read("index.html"), /href="\/dragon\/"/);
  const bar = read("my-cave/room-bar.js");
  assert.match(bar, /link\("\/dragon\/", "DRAGON", "ckw-room-dragon"\)/);
  assert.ok(bar.indexOf('"/valhalla/"') < bar.indexOf('"/dragon/"'));
  assert.doesNotMatch(read("llms.txt"), /\/dragon\//);
  assert.match(read("dragon/index.html"), /Room 3 &middot; Members/);
});

test("money gates and money teks are written and complete (four lanes)", () => {
  assert.deepEqual(D.LOCKS.map((l) => l.id), ["supply", "mk-map", "first-sale", "no-live-acts", "ess-nature"]);
  assert.match(D.LOCKS.find((l) => l.id === "no-live-acts").detail, /Saint Chevalier's typed yes/);
  assert.deepEqual(D.MONEY_TEKS.map((t) => t.lane), ["How money comes in", "Where it sits", "How it moves", "What it gets spent on"]);
});

test("room UI renders from fake reads in a tiny DOM and never touches the network beyond the four GETs", async () => {
  const nodes = {};
  const mk = (tag) => ({ tagName: tag, children: [], className: "", textContent: "", get firstChild() { return this.children[0] || null; },
    appendChild(c) { this.children.push(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); }, addEventListener() {} });
  for (const id of ["dg-wallets", "dg-cal-upcoming", "dg-cal-past", "dg-doors", "dg-doors-count", "dg-locks", "dg-teks", "dg-status", "dg-refresh"]) nodes[id] = mk("div");
  const seen = [];
  const answers = {
    "/api/ess/me": { signedIn: true, held_ess: 0, seat_essence: 0, tier: "Seed", hasRow: false },
    "/api/calendar/posts": { ok: true, posts: [{ id: "a", post_date: "2026-12-12", kind: "milestone", title: "Webverse Phase 1 is Live", body: "$33/mo" }] },
    "/api/offers": { ok: true, offers: [{ id: "book", name: "Book", state: "live", kind: "scroll", priceLabel: "$33", buyUrl: "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b" }] },
  };
  const ctx = { window: { CKWDragonRoom: D }, Intl, Date, Promise,
    document: { documentElement: { getAttribute: () => "open" }, getElementById: (id) => nodes[id] || null, createElement: mk, addEventListener() {} },
    fetch: (u, o) => { seen.push([u, o.method]); const p = u.replace("https://auth.cloverkingdom.net", ""); return Promise.resolve({ json: () => Promise.resolve(answers[p]) }); } };
  vm.createContext(ctx);
  vm.runInContext(read("dragon/room.js"), ctx);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(seen.map((s) => s[1]), ["GET", "GET", "GET", "GET"]);
  assert.equal(nodes["dg-wallets"].children.length, 3);
  assert.equal(nodes["dg-cal-past"].children.length, 1);
  assert.equal(nodes["dg-doors-count"].textContent, "1 live doors");
  assert.equal(nodes["dg-locks"].children.length, 5);
  assert.match(nodes["dg-status"].textContent, /Read-only: nothing was changed\./);
});

// ESS bank, local draft 2026-12-27 (owner 10:11 PM CT: the ESS bank in DRAGON's room holds the in-game ESS wallet).
test("ESS bank: the room has a section named ESS bank with its own read-only wallet box", () => {
  const html = read("dragon/index.html");
  assert.match(html, /<h2 id="dg-bank-title">ESS bank<\/h2>/);
  assert.match(html, /id="dg-bank"/);
  assert.ok(html.indexOf('id="dg-ess-bank"') > html.indexOf('id="dg-wallets"'), "the bank sits after the Wallets panel");
  assert.doesNotMatch(html.slice(html.indexOf('id="dg-ess-bank"'), html.indexOf('id="dg-kingdom-cards"')), /<button|<a |<form|<input/i);
});

test("ESS bank: shows the member's own held ESS and the ledger row when the answer says", () => {
  const b = D.essBank({ signedIn: true, held_ess: 4, seat_essence: 12, tier: "Sprout", hasRow: true });
  assert.equal(b.read, true);
  assert.deepEqual(b.rows.map((r) => [r.label, r.value]), [["Held ESS", "4"], ["Ledger row", "Present"]]);
  assert.deepEqual(D.essBank({ signedIn: true, held_ess: 0, hasRow: false }).rows.map((r) => r.value), ["0", "None yet"]);
  assert.deepEqual(D.essBank({ signedIn: true, held_ess: 3 }).rows.map((r) => r.label), ["Held ESS"], "no ledger row line when the answer does not say");
});

test("ESS bank: no session, a failed read, or a missing balance says Not read and never invents a balance", () => {
  for (const ess of [null, undefined, {}, { signedIn: false }, { signedIn: "true", held_ess: 9 }, "x"]) {
    const b = D.essBank(ess);
    assert.equal(b.read, false, JSON.stringify(ess));
    assert.deepEqual(b.rows.map((r) => r.value), ["Not read"], JSON.stringify(ess));
  }
  for (const held of [undefined, null, "", "abc", -2, NaN, Infinity, {}, true]) {
    const b = D.essBank({ signedIn: true, held_ess: held, hasRow: true });
    assert.equal(b.rows[0].value, "Not read", JSON.stringify(held));
    assert.equal(b.read, false);
  }
});

test("ESS bank: the room UI fills the bank from the same /api/ess/me read, with no extra request", async () => {
  async function run(essAnswer) {
    const nodes = {};
    const mk = (tag) => ({ tagName: tag, children: [], className: "", textContent: "", get firstChild() { return this.children[0] || null; },
      appendChild(c) { this.children.push(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); }, addEventListener() {} });
    for (const id of ["dg-wallets", "dg-bank", "dg-bank-total", "dg-bank-breakdown", "dg-cal-upcoming", "dg-cal-past", "dg-doors", "dg-doors-count", "dg-locks", "dg-teks", "dg-status", "dg-refresh"]) nodes[id] = mk("div");
    const seen = [];
    const ctx = { window: { CKWDragonRoom: D }, Intl, Date, Promise,
      document: { documentElement: { getAttribute: () => "open" }, getElementById: (id) => nodes[id] || null, createElement: mk, addEventListener() {} },
      fetch: (u, o) => { const p = u.replace("https://auth.cloverkingdom.net", ""); seen.push([p, o.method]);
        if (p === "/api/ess/me" && essAnswer === "fail") return Promise.reject(new Error("offline"));
        const body = p === "/api/ess/me" ? essAnswer : p === "/api/calendar/posts" ? { ok: true, posts: [] } : { ok: true, offers: [] };
        return Promise.resolve({ json: () => Promise.resolve(body) }); } };
    vm.createContext(ctx);
    vm.runInContext(read("dragon/room.js"), ctx);
    await new Promise((r) => setTimeout(r, 10));
    const text = (n) => n.textContent + n.children.map(text).join("|");
    return { seen, bank: text(nodes["dg-bank"]), total: text(nodes["dg-bank-total"]), breakdown: text(nodes["dg-bank-breakdown"]) };
  }
  const ok = await run({ signedIn: true, held_ess: 5, hasRow: true });
  assert.deepEqual(ok.seen.map((s) => s[0]), ["/api/ess/me", "/api/calendar/posts", "/api/offers", "/api/cards/me"]);
  assert.ok(ok.seen.every((s) => s[1] === "GET"));
  assert.match(ok.total, /Your ESS total\|5/);
  assert.match(ok.breakdown, /not available yet/);
  assert.match(ok.bank, /Ledger row\|Present/);
  const guest = await run({ signedIn: false });
  assert.match(guest.bank, /Not read/);
  assert.doesNotMatch(guest.bank, /Held ESS/);
  const fail = await run("fail");
  assert.match(fail.bank, /Not read/);
});

// ESS total and how it was generated, local draft 2026-12-28 (owner 2026-12-27: the ESS bank shows a person their ESS
// total and how it all comprises, like how every number was generated).
test("ESS total: the bank has a prominent total box and a 'How your ESS was generated' section, with no controls", () => {
  const html = read("dragon/index.html");
  assert.match(html, /id="dg-bank-total"/);
  assert.match(html, /<h3 id="dg-bank-breakdown-title">How your ESS was generated<\/h3>/);
  assert.match(html, /id="dg-bank-breakdown"/);
  assert.doesNotMatch(html.slice(html.indexOf('id="dg-ess-bank"'), html.indexOf('id="dg-kingdom-cards"')), /<button|<a |<form|<input/i);
  assert.match(read("dragon/dragon.css"), /\.dg-bank-total-value \{[^}]*font-size: clamp\(40px/);
});

test("ESS total: the real /api/ess/me summary shows the total and its ledger details, and says the itemized list is not available", () => {
  // Exact shape from workers/ckw-auth/ess-me.js readOwnEss.
  const v = D.essBreakdown({ signedIn: true, held_ess: 0, seat_essence: 12, power: 12, tier: "Sprout", hasRow: true, ledgerGenerated: "2026-12-22 10:21:16 CT" });
  assert.equal(v.read, true);
  assert.equal(v.total, "0");
  assert.deepEqual(v.details.map((d) => [d.label, d.value]), [["Ledger row", "Present"], ["Ledger generated", "2026-12-22 10:21:16 CT"], ["Seat Essence", "12 Sprout"]]);
  assert.match(v.details[2].note, /not part of your ESS total/);
  assert.equal(v.breakdown.available, false);
  assert.deepEqual(v.breakdown.entries, []);
  assert.match(v.breakdown.message, /not available yet/);
  const none = D.essBreakdown({ signedIn: true, held_ess: 0, seat_essence: 0, power: 0, tier: "Seed", hasRow: false, ledgerGenerated: null });
  assert.deepEqual(none.details.map((d) => [d.label, d.value]), [["Ledger row", "None yet"], ["Ledger generated", "Not recorded"], ["Seat Essence", "0 Seed"]]);
});

test("ESS breakdown: an itemized list, once the answer carries one, is listed entry by entry with a sum check", () => {
  const v = D.essBreakdown({ signedIn: true, held_ess: 3, hasRow: true, entries: [
    { source: "Sealed outside sale", ess_delta: 1, recorded_at: "2026-12-22 10:21:16 CT", status: "sealed" },
    { reason: "Sealed outside sale", ess: 1, date: "2026-12-24" },
    { what: "Sealed redeem", amount: -1, ts: "2026-12-25", note: "redeemed in game" },
    { kind: "Sealed outside sale", value: "2", recorded_at: "2026-12-26" },
  ] });
  assert.equal(v.breakdown.available, true);
  assert.equal(v.breakdown.key, "entries");
  assert.deepEqual(v.breakdown.entries.map((e) => [e.source, e.amountText, e.when]), [
    ["Sealed outside sale", "+1", "2026-12-22 10:21:16 CT"], ["Sealed outside sale", "+1", "2026-12-24"],
    ["Sealed redeem", "-1", "2026-12-25"], ["Sealed outside sale", "+2", "2026-12-26"]]);
  assert.equal(v.breakdown.entries[0].status, "sealed");
  assert.equal(v.breakdown.entries[2].note, "redeemed in game");
  assert.equal(v.breakdown.sum, 3);
  assert.equal(v.breakdown.check, "Entries add up to 3, which matches your total of 3.");

  const off = D.essBreakdown({ signedIn: true, held_ess: 5, breakdown: { entries: [{ source: "A", ess_delta: 1 }] } });
  assert.equal(off.breakdown.check, "Entries add up to 1, which does not match your total of 5.");
  const missing = D.essBreakdown({ signedIn: true, held_ess: 2, history: [{ source: "A", ess_delta: 1 }, { source: "B" }] });
  assert.equal(missing.breakdown.entries[1].amountText, "Not read");
  assert.match(missing.breakdown.check, /not added up/);
  const empty = D.essBreakdown({ signedIn: true, held_ess: 0, sources: [] });
  assert.equal(empty.breakdown.available, true);
  assert.match(empty.breakdown.message, /no generation entries/);
  assert.match(empty.breakdown.check, /matches an empty list/);
});

test("ESS total: no session, a failed read, or a missing balance says Not read in the total and the breakdown", () => {
  for (const ess of [null, undefined, {}, { signedIn: false }, { signedIn: "true", held_ess: 9 }, "x"]) {
    const v = D.essBreakdown(ess);
    assert.equal(v.read, false, JSON.stringify(ess));
    assert.equal(v.total, null);
    assert.match(v.totalNote, /No total is shown/);
    assert.deepEqual(v.details, []);
    assert.equal(v.breakdown.available, false);
  }
  const bad = D.essBreakdown({ signedIn: true, held_ess: "abc", hasRow: true });
  assert.equal(bad.total, null);
  assert.equal(bad.read, false);
});

test("ESS total: the room UI renders the total, details and breakdown from the same single /api/ess/me read", async () => {
  async function run(essAnswer) {
    const nodes = {};
    const mk = (tag) => ({ tagName: tag, children: [], className: "", textContent: "", get firstChild() { return this.children[0] || null; },
      appendChild(c) { this.children.push(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); }, addEventListener() {} });
    for (const id of ["dg-wallets", "dg-bank", "dg-bank-total", "dg-bank-breakdown", "dg-cal-upcoming", "dg-cal-past", "dg-doors", "dg-doors-count", "dg-locks", "dg-teks", "dg-status", "dg-refresh"]) nodes[id] = mk("div");
    const seen = [];
    const ctx = { window: { CKWDragonRoom: D }, Intl, Date, Promise,
      document: { documentElement: { getAttribute: () => "open" }, getElementById: (id) => nodes[id] || null, createElement: mk, addEventListener() {} },
      fetch: (u, o) => { const p = u.replace("https://auth.cloverkingdom.net", ""); seen.push([p, o.method]);
        if (p === "/api/ess/me" && essAnswer === "fail") return Promise.reject(new Error("offline"));
        const body = p === "/api/ess/me" ? essAnswer : p === "/api/calendar/posts" ? { ok: true, posts: [] } : { ok: true, offers: [] };
        return Promise.resolve({ json: () => Promise.resolve(body) }); } };
    vm.createContext(ctx);
    vm.runInContext(read("dragon/room.js"), ctx);
    await new Promise((r) => setTimeout(r, 10));
    const text = (n) => n.textContent + n.children.map(text).join("|");
    return { seen, bank: text(nodes["dg-bank"]), total: text(nodes["dg-bank-total"]), breakdown: text(nodes["dg-bank-breakdown"]) };
  }
  const summary = await run({ signedIn: true, held_ess: 0, seat_essence: 12, power: 12, tier: "Sprout", hasRow: true, ledgerGenerated: null });
  assert.deepEqual(summary.seen.map((s) => s[0]), ["/api/ess/me", "/api/calendar/posts", "/api/offers", "/api/cards/me"]);
  assert.ok(summary.seen.every((s) => s[1] === "GET"));
  assert.match(summary.total, /Your ESS total\|0/);
  assert.match(summary.bank, /Ledger generated\|Not recorded/);
  assert.match(summary.breakdown, /not available yet/);

  const items = await run({ signedIn: true, held_ess: 2, hasRow: true, entries: [{ source: "Sealed outside sale", ess_delta: 1, recorded_at: "2026-12-22" }, { source: "Sealed outside sale", ess_delta: 1, recorded_at: "2026-12-24" }] });
  assert.match(items.total, /Your ESS total\|2/);
  assert.match(items.breakdown, /Sealed outside sale\|\+1 ESS\|2026-12-22/);
  assert.match(items.breakdown, /matches your total of 2/);
  assert.equal(items.seen.length, 4);

  for (const a of [{ signedIn: false }, "fail", null]) {
    const v = await run(a);
    assert.match(v.total, /Your ESS total\|Not read/, JSON.stringify(a));
    assert.match(v.bank, /Not read/);
    assert.doesNotMatch(v.total, /\|0/);
  }
});

// Itemized ESS history, local draft 2026-12-28: GET /api/ess/me now returns entries from ess_events.
test("ESS history: the bank renders the entries shape GET /api/ess/me returns, including [] and a sum that differs", () => {
  const base = { signedIn: true, seat_essence: 12, power: 12, tier: "Sprout", hasRow: true, ledgerGenerated: "2026-12-27 09:00:00 CT" };
  const some = D.essBreakdown({ ...base, held_ess: 2, entries: [
    { source: "Sealed ESS recorded from the Kingdom ledger: SME Pack", ess_delta: 1, recorded_at: "2026-12-22T10:00:00Z", status: "sealed", note: "sealed outside sale" },
    { source: "Sale recorded, waiting for the seal: Book", ess_delta: 0, recorded_at: "2026-12-23T10:00:00Z", status: "pending_seal", note: null },
    { source: "Sealed ESS recorded from the Kingdom ledger: Book", ess_delta: 1, recorded_at: "2026-12-24T10:00:00Z", status: "sealed", note: null },
  ] });
  assert.equal(some.breakdown.available, true);
  assert.deepEqual(some.breakdown.entries.map((e) => [e.source, e.amountText, e.status]), [
    ["Sealed ESS recorded from the Kingdom ledger: SME Pack", "+1", "sealed"],
    ["Sale recorded, waiting for the seal: Book", "0", "pending_seal"],
    ["Sealed ESS recorded from the Kingdom ledger: Book", "+1", "sealed"]]);
  assert.equal(some.breakdown.check, "Entries add up to 2, which matches your total of 2.");
  const empty = D.essBreakdown({ ...base, held_ess: 0, entries: [] });
  assert.equal(empty.breakdown.available, true);
  assert.match(empty.breakdown.message, /no generation entries/);
  const legacy = D.essBreakdown({ ...base, held_ess: 4, entries: [] });
  assert.match(legacy.breakdown.check, /total is 4, but no entries are listed/);
  const differs = D.essBreakdown({ ...base, held_ess: 4, entries: [{ source: "Sealed ESS recorded from the Kingdom ledger", ess_delta: 1, recorded_at: "x", status: "sealed", note: null }] });
  assert.equal(differs.breakdown.check, "Entries add up to 1, which does not match your total of 4.");
});

// Kingdom Cards tracker (Items & Places), local draft 2026-12-28. Owner, 2026-12-27: track Kingdom cards in DRAGON's room,
// "only item and places tho". Kingdom smart cards have three tabs: People, Places and Items.
test("Kingdom Cards: the room has an Items & Places panel beside the ESS bank that says it covers Item and Place cards only", () => {
  const html = read("dragon/index.html");
  assert.match(html, /<h2 id="dg-cards-title">Kingdom Cards &middot; Items &amp; Places<\/h2>/);
  assert.match(html, /This tracker covers Item and Place Kingdom Cards only\. People cards and every other card type are not tracked here\./);
  assert.ok(html.indexOf('id="dg-ess-bank"') < html.indexOf('id="dg-kingdom-cards"'), "the panel sits right after the ESS bank");
  assert.ok(html.indexOf('id="dg-kingdom-cards"') < html.indexOf('id="dg-cal-title"'));
  for (const id of ["dg-cards-counts", "dg-cards-list"]) assert.match(html, new RegExp('id="' + id + '"'));
  const panel = html.slice(html.indexOf('id="dg-kingdom-cards"'), html.indexOf('id="dg-cal-title"'));
  assert.match(panel, /id="dg-card-add"[^>]*>Add Card</, "Add Card button");
  assert.match(panel, /<form class="dg-card-form" id="dg-card-form" hidden/, "the add/edit form starts collapsed");
  assert.match(panel, /does not mint, buy, trade or connect any wallet/);
});

test("Kingdom Cards: only item and place cards are kept; people, person, archetype, character, spell and other types are dropped", () => {
  const v = D.kingdomCards({ signedIn: true, cards: [
    { card_type: "item", name: "MOCK Item" }, { card_type: "Place", name: "MOCK Place", place_category: "real_life" },
    { card_type: "person", name: "MOCK Person" }, { card_type: "people", name: "MOCK People" }, { card_type: "archetype", name: "MOCK Archetype" },
    { card_type: "character", name: "MOCK Character" }, { card_type: "spell", name: "MOCK Spell" }, { card_type: "reality", name: "MOCK Reality" },
    { name: "MOCK No type" }, null, "item" ] });
  assert.equal(v.read, true);
  assert.deepEqual(v.cards.map((c) => [c.typeLabel, c.name]), [["Item", "MOCK Item"], ["Place", "MOCK Place"]]);
  assert.deepEqual([v.total, v.items, v.places], [2, 1, 1]);
  assert.equal(v.cards[1].placeCategory, "Real Life");
  assert.equal(v.hidden, 7);
});

test("Kingdom Cards: smart card fields are shown (nickname, type, place category, status, readiness, note, quantity, edition, acquired)", () => {
  const v = D.kingdomCards({ signedIn: true, cards: [
    { card_type: "place", name: "MOCK Scroll Lite", nickname: "MOCK SL", subtype: "Digital Space", place_category: "ethereal", status: "Accessible", readiness: 80, note: "MOCK lore" },
    { card_type: "item", name: "MOCK Journal", subtype: "knowledge", status: "unknown", readiness: null, note: "MOCK notes", quantity: 2, edition: "MOCK first", acquired_at: "2026-12-20", track_status: "tracked", place_category: "ethereal" } ] });
  assert.deepEqual(v.cards[0], { cardId: "", type: "place", typeLabel: "Place", name: "MOCK Scroll Lite", nickname: "MOCK SL", subtype: "Digital Space",
    placeCategory: "Ethereal", status: "Accessible", readiness: "80%", note: "MOCK lore", quantity: null, edition: "", acquired: "", trackStatus: "" });
  const it = v.cards[1];
  assert.deepEqual([it.quantity, it.edition, it.acquired, it.trackStatus, it.readiness, it.placeCategory], [2, "MOCK first", "2026-12-20", "tracked", "", ""]);
  assert.equal(D.kingdomCards({ signedIn: true, cards: [{ card_type: "item", name: "x", readiness: 140 }] }).cards[0].readiness, "");
});

test("Kingdom Cards: empty list says none tracked yet; no session, a failed read or a missing list says Not read", () => {
  const empty = D.kingdomCards({ signedIn: true, cards: [], counts: { total: 0, items: 0, places: 0 } });
  assert.equal(empty.read, true);
  assert.equal(empty.message, "No Item or Place cards tracked yet.");
  const onlyPeople = D.kingdomCards({ signedIn: true, cards: [{ card_type: "person", name: "MOCK Person" }] });
  assert.equal(onlyPeople.message, "No Item or Place cards tracked yet.");
  for (const a of [null, undefined, "fail", { signedIn: false }, { signedIn: true }, { signedIn: true, cards: null }]) {
    const v = D.kingdomCards(a);
    assert.equal(v.read, false, JSON.stringify(a));
    assert.equal(v.total, null);
    assert.deepEqual(v.cards, []);
  }
});

test("Kingdom Cards: the room UI renders counts and cards from its own GET /api/cards/me read, and handles empty, no-session and failed reads", async () => {
  async function run(cardsAnswer) {
    const nodes = {};
    const mk = (tag) => ({ tagName: tag, children: [], className: "", textContent: "", get firstChild() { return this.children[0] || null; },
      appendChild(c) { this.children.push(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); }, addEventListener() {} });
    for (const id of ["dg-wallets", "dg-bank", "dg-bank-total", "dg-bank-breakdown", "dg-cards-counts", "dg-cards-list", "dg-cal-upcoming", "dg-cal-past", "dg-doors", "dg-doors-count", "dg-locks", "dg-teks", "dg-status", "dg-refresh"]) nodes[id] = mk("div");
    const seen = [];
    const ctx = { window: { CKWDragonRoom: D }, Intl, Date, Promise,
      document: { documentElement: { getAttribute: () => "open" }, getElementById: (id) => nodes[id] || null, createElement: mk, addEventListener() {} },
      fetch: (u, o) => { const p = u.replace("https://auth.cloverkingdom.net", ""); seen.push([p, o.method]);
        if (p === "/api/cards/me" && cardsAnswer === "fail") return Promise.reject(new Error("offline"));
        const body = p === "/api/cards/me" ? cardsAnswer : p === "/api/ess/me" ? { signedIn: true, held_ess: 0 } : p === "/api/calendar/posts" ? { ok: true, posts: [] } : { ok: true, offers: [] };
        return Promise.resolve({ json: () => Promise.resolve(body) }); } };
    vm.createContext(ctx);
    vm.runInContext(read("dragon/room.js"), ctx);
    await new Promise((r) => setTimeout(r, 10));
    const text = (n) => n.textContent + n.children.map(text).join("|");
    return { seen, counts: text(nodes["dg-cards-counts"]), list: text(nodes["dg-cards-list"]) };
  }
  const some = await run({ signedIn: true, scope: "item_and_place", tableReady: true, counts: { total: 9, items: 9, places: 0 }, cards: [
    { card_type: "item", name: "MOCK Journal", subtype: "knowledge", quantity: 2 },
    { card_type: "place", name: "MOCK Scroll Lite", nickname: "MOCK SL", place_category: "ethereal", status: "Accessible", readiness: 80, note: "MOCK lore" },
    { card_type: "person", name: "MOCK Person" }, { card_type: "archetype", name: "MOCK Archetype" } ] });
  assert.deepEqual(some.seen.filter((s) => s[0] === "/api/cards/me"), [["/api/cards/me", "GET"]]);
  assert.match(some.counts, /Tracked Item & Place cards\|2/);
  assert.match(some.counts, /Items\|1/);
  assert.match(some.counts, /Places\|1/, "counts come from the kept cards, not a claimed count");
  assert.match(some.list, /MOCK Journal\|Item\|Type: knowledge · Quantity: 2/);
  assert.match(some.list, /MOCK Scroll Lite \(MOCK SL\)\|Place\|Place category: Ethereal · Status: Accessible · Readiness: 80%\|MOCK lore/);
  assert.doesNotMatch(some.list + some.counts, /MOCK Person|MOCK Archetype/);

  const empty = await run({ signedIn: true, cards: [] });
  assert.match(empty.counts, /Tracked Item & Place cards\|0/);
  assert.match(empty.list, /No Item or Place cards tracked yet\./);

  for (const a of [{ signedIn: false }, "fail", null]) {
    const v = await run(a);
    assert.match(v.counts, /Tracked Item & Place cards\|Not read/, JSON.stringify(a));
    assert.doesNotMatch(v.counts, /\|0/);
    assert.doesNotMatch(v.list, /No Item or Place cards tracked yet/);
  }
});

// Member add / edit / remove for Item and Place Kingdom Cards, local draft 2026-12-28 (owner typed "do both", 2:13 AM CT).
test("Kingdom Cards controls: the form has Item/Place, Real Life/Ethereal, name, nickname, type, status, readiness, quantity, edition, acquired date and note", () => {
  const html = read("dragon/index.html");
  const form = html.slice(html.indexOf('id="dg-card-form"'), html.indexOf('id="dg-cards-feedback"'));
  assert.match(form, /<select id="dg-card-type"><option value="item">Item<\/option><option value="place">Place<\/option><\/select>/);
  assert.match(form, /id="dg-card-place-wrap" hidden>Place category/);
  assert.match(form, /<option value="real_life">Real Life<\/option><option value="ethereal">Ethereal<\/option>/);
  for (const id of ["dg-card-name", "dg-card-nickname", "dg-card-subtype", "dg-card-status", "dg-card-readiness", "dg-card-quantity", "dg-card-edition", "dg-card-acquired", "dg-card-note", "dg-card-save", "dg-card-cancel"]) assert.match(form, new RegExp('id="' + id + '"'), id);
  assert.match(form, /id="dg-card-readiness" min="0" max="100"/);
  assert.match(form, /id="dg-card-quantity" min="1"/);
  assert.match(html, /id="dg-cards-feedback" role="status"/);
  assert.match(read("dragon/dragon.css"), /@media \(max-width: 640px\) \{ \.dg-card-fields \{ grid-template-columns: 1fr; \}/);
  assert.doesNotMatch(form, /people|person/i);
});

test("Kingdom Cards controls: each card carries its card id for Edit and Remove; ESS bank markup has no controls", () => {
  const v = D.kingdomCards({ signedIn: true, cards: [{ card_id: "mock-1", card_type: "item", name: "MOCK Journal" }] });
  assert.equal(v.cards[0].cardId, "mock-1");
  const room = read("dragon/room.js");
  assert.match(room, /el\("button", "dg-card-edit", "Edit"\)/);
  assert.match(room, /el\("button", "dg-card-remove", "Remove"\)/);
  const html = read("dragon/index.html");
  const bank = html.slice(html.indexOf('id="dg-ess-bank"'), html.indexOf('id="dg-kingdom-cards"'));
  assert.doesNotMatch(bank, /<button|<form|<input|<select|<textarea/i);
});

test("Kingdom Cards controls: add, edit and remove send the right requests, refresh the list, and show feedback", async () => {
  function harness(cards) {
    const nodes = {};
    const mk = (tag) => ({ tagName: tag, children: [], className: "", textContent: "", attrs: {}, listeners: {}, value: "", hidden: false, disabled: false,
      get firstChild() { return this.children[0] || null; },
      appendChild(c) { this.children.push(c); return c; }, removeChild(c) { this.children.splice(this.children.indexOf(c), 1); },
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, focus() {} });
    for (const id of ["dg-wallets", "dg-bank", "dg-bank-total", "dg-bank-breakdown", "dg-cards-counts", "dg-cards-list", "dg-cal-upcoming", "dg-cal-past", "dg-doors", "dg-doors-count", "dg-locks", "dg-teks", "dg-status", "dg-refresh",
      "dg-card-add", "dg-card-form", "dg-card-edit-id", "dg-card-type", "dg-card-place", "dg-card-place-wrap", "dg-card-name", "dg-card-nickname", "dg-card-subtype", "dg-card-status", "dg-card-readiness", "dg-card-quantity", "dg-card-edition", "dg-card-acquired", "dg-card-note", "dg-card-form-title", "dg-card-save", "dg-card-cancel", "dg-cards-feedback"]) nodes[id] = mk("div");
    nodes["dg-card-form"].hidden = true;
    const seen = [];
    let list = cards.slice();
    const ctx = { window: { CKWDragonRoom: D }, Intl, Date, Promise, encodeURIComponent, confirm: () => true,
      document: { documentElement: { getAttribute: () => "open" }, getElementById: (id) => nodes[id] || null, createElement: mk, addEventListener() {} },
      fetch: (u, o) => {
        const p = u.replace("https://auth.cloverkingdom.net", "");
        seen.push([o.method, p, o.body ? JSON.parse(o.body) : null]);
        let body = { ok: true }, status = 200;
        if (o.method === "GET") body = p === "/api/cards/me" ? { signedIn: true, cards: list } : p === "/api/ess/me" ? { signedIn: true, held_ess: 0 } : p === "/api/calendar/posts" ? { ok: true, posts: [] } : { ok: true, offers: [] };
        else if (o.method === "POST") { list = list.concat([{ ...JSON.parse(o.body), card_id: "new-1" }]); status = 201; }
        else if (o.method === "PATCH") { const id = decodeURIComponent(p.slice("/api/cards/me/".length)); list = list.map((c) => c.card_id === id ? { ...c, ...JSON.parse(o.body) } : c); }
        else if (o.method === "DELETE") { const id = decodeURIComponent(p.slice("/api/cards/me/".length)); list = list.filter((c) => c.card_id !== id); }
        return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
      } };
    vm.createContext(ctx);
    vm.runInContext(read("dragon/room.js"), ctx);
    const text = (n) => n.textContent + n.children.map(text).join("|");
    const fire = (id, t, ev) => Promise.all((nodes[id].listeners[t] || []).map((f) => f(ev)));
    return { nodes, seen, text, fire };
  }
  const wait = () => new Promise((r) => setTimeout(r, 15));
  const h = harness([{ card_id: "mock-1", card_type: "item", name: "MOCK Journal", quantity: 2 }]);
  await wait();
  assert.match(h.text(h.nodes["dg-cards-list"]), /Edit\|Remove/);
  // Add a Place
  await h.fire("dg-card-add", "click");
  assert.equal(h.nodes["dg-card-form"].hidden, false);
  h.nodes["dg-card-type"].value = "place";
  await h.fire("dg-card-type", "change");
  assert.equal(h.nodes["dg-card-place-wrap"].hidden, false);
  h.nodes["dg-card-place"].value = "ethereal";
  h.nodes["dg-card-name"].value = "  MOCK Scroll Lite ";
  h.nodes["dg-card-readiness"].value = "80";
  await h.fire("dg-card-form", "submit", { preventDefault() {} });
  await wait();
  const post = h.seen.find((s) => s[0] === "POST");
  assert.deepEqual([post[1], post[2].card_type, post[2].place_category, post[2].name, post[2].readiness], ["/api/cards/me", "place", "ethereal", "MOCK Scroll Lite", "80"]);
  assert.equal(h.nodes["dg-card-form"].hidden, true);
  assert.match(h.text(h.nodes["dg-cards-list"]), /MOCK Scroll Lite/);
  assert.match(h.text(h.nodes["dg-cards-counts"]), /Tracked Item & Place cards\|2/);
  assert.equal(h.nodes["dg-cards-feedback"].textContent, "Card added.");
  // Edit the Item
  const editBtn = { getAttribute: (k) => (k === "data-card-id" ? "mock-1" : null), className: "dg-card-edit" };
  await h.fire("dg-cards-list", "click", { target: editBtn });
  assert.equal(h.nodes["dg-card-edit-id"].value, "mock-1");
  assert.equal(h.nodes["dg-card-name"].value, "MOCK Journal");
  assert.equal(h.nodes["dg-card-place-wrap"].hidden, true, "Item hides the place category");
  h.nodes["dg-card-name"].value = "MOCK Journal v2";
  await h.fire("dg-card-form", "submit", { preventDefault() {} });
  await wait();
  const patch = h.seen.find((s) => s[0] === "PATCH");
  assert.deepEqual([patch[1], patch[2].name, "place_category" in patch[2]], ["/api/cards/me/mock-1", "MOCK Journal v2", false]);
  assert.match(h.text(h.nodes["dg-cards-list"]), /MOCK Journal v2/);
  assert.equal(h.nodes["dg-cards-feedback"].textContent, "Card updated.");
  // Bad input never leaves the page
  await h.fire("dg-card-add", "click");
  h.nodes["dg-card-name"].value = "";
  const before = h.seen.filter((s) => s[0] !== "GET").length;
  await h.fire("dg-card-form", "submit", { preventDefault() {} });
  assert.equal(h.seen.filter((s) => s[0] !== "GET").length, before);
  assert.equal(h.nodes["dg-cards-feedback"].textContent, "Give the card a name.");
  // Remove
  const rmBtn = { getAttribute: (k) => (k === "data-card-id" ? "mock-1" : null), className: "dg-card-remove" };
  await h.fire("dg-cards-list", "click", { target: rmBtn });
  await wait();
  assert.ok(h.seen.some((s) => s[0] === "DELETE" && s[1] === "/api/cards/me/mock-1"));
  assert.doesNotMatch(h.text(h.nodes["dg-cards-list"]), /MOCK Journal/);
  assert.equal(h.nodes["dg-cards-feedback"].textContent, "Card removed.");
  assert.ok(h.seen.filter((s) => s[1].startsWith("/api/ess")).every((s) => s[0] === "GET"), "ESS bank stays read-only");
});

// Knight 2026-12-28: revoked membership or revoked seat key is refused.
const REVOKED = [
  { signedIn: true, isOwner: true, revoked: true }, { signedIn: true, membershipPaid: true, revoked: true },
  { signedIn: true, staff: "admin", tier: "admin", seatKeyRevoked: true }, { signedIn: true, staff: "moderator", seatKey: { issued: true, revoked: true } },
  { signedIn: true, membershipPaid: true, seatKey: { revoked: true } }, { signedIn: true, tier: "member", revoked: true },
];
test("Knight 2026-12-28: a revoked membership or revoked seat key is refused, even for the owner, staff or a paid Member", () => {
  for (const me of REVOKED) { const d = D.accessDecision(me); assert.equal(d.allowed, false, JSON.stringify(me)); assert.equal(d.reason, "revoked"); }
  // look-alike values do not revoke
  assert.equal(D.accessDecision({ signedIn: true, membershipPaid: true, revoked: "true", seatKey: { revoked: "true" } }).allowed, true);
  assert.equal(D.accessDecision({ signedIn: true, isOwner: true, revoked: false, seatKeyRevoked: false }).allowed, true);
});
test("Knight 2026-12-28 gate: a revoked session is sent back to / and the room stays hidden", async () => {
  for (const me of REVOKED) {
    const c = await runGate(me);
    assert.equal(c.replace, "/?roomNotice=dragon", JSON.stringify(me));
    assert.equal(c.roomShown, false); assert.equal(c.gate, "pending");
  }
});
test("Knight 2026-12-28: DRAGON access stays the Dec 27 owner-directed member draft (owner, Admin, Moderator, paid Member); owner-only vs Members is an owner decision", () => {
  assert.equal(D.accessDecision({ signedIn: true, membershipPaid: true }).allowed, true);
  assert.match(read("dragon/dragon.js"), /from the owner at 10:11 PM CT: a member should be able to go to DRAGON's room/);
});

test("Vault door: the room opens only after POST /api/vault/enter answers ok; a refusal or an error keeps it shut", async () => {
  const ok = await runGate({ signedIn: true, isOwner: true });
  assert.equal(ok.roomShown, true);
  for (const opts of [{ vaultRefused: true }, { vaultFail: true }]) {
    const c = await runGate({ signedIn: true, isOwner: true }, opts);
    assert.equal(c.replace, "/?roomNotice=dragon", JSON.stringify(opts));
    assert.equal(c.roomShown, false);
  }
  const guest = await runGate({ signedIn: false });
  assert.equal(guest.fetched.length, 1, "a refused visitor never asks to enter the Vault");
});
