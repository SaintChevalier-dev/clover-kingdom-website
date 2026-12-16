"use strict";
/* CLOVER KINGDOM CONTENT bookshelf + Sage's room items (2026-12-13): the public-seal check on content-shelf.json, the plaque rename and the
   direct (no walk-up) click wiring, the UNIVERSE portal's outside-only quick bar, the shelf modal, Sage's room-item intents and replies,
   and the cache-busted tags. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const core = () => import(join(root, "base/content-shelf-core.js"));
const SHELF = JSON.parse(read("base/content-shelf.json"));
const allUrls = (o, out = []) => { if (typeof o === "string") { if (/^https?:\/\//i.test(o)) out.push(o); } else if (o && typeof o === "object") Object.values(o).forEach((v) => allUrls(v, out)); return out; };

test("content-shelf.json: four tabs, passes the public-seal check, https only, public repos only", async () => {
  const { validateShelf, TAB_IDS, isPublicUrl } = await core();
  assert.deepEqual(TAB_IDS, ["repos", "socials", "discord", "posts"]);
  assert.deepEqual(Object.keys(SHELF.tabs), TAB_IDS);
  assert.deepEqual(validateShelf(SHELF), { ok: true });
  const urls = allUrls(SHELF.tabs); assert.ok(urls.length >= 6);
  urls.forEach((u) => { assert.match(u, /^https:\/\//); assert.equal(isPublicUrl(u), true, u); });
  const blob = JSON.stringify(SHELF);
  assert.doesNotMatch(blob, /gcki/i, "no private repo");
  assert.doesNotMatch(blob, /\b[A-Za-z]:\\|\\\\|Paragon|\/Users\/|\/home\//, "no local or Paragon paths");
  assert.doesNotMatch(blob, /[\w.+-]+@[\w-]+\.[\w.-]+/, "no email addresses");
  assert.doesNotMatch(blob, /discord\.gg|discord(app)?\.com\/invite/i, "no raw Discord invite");
  SHELF.tabs.repos.items.forEach((r) => assert.match(r.url, /^https:\/\/github\.com\/SaintChevalier-dev\/[\w.-]+$/));
  assert.ok(SHELF.tabs.repos.items.some((r) => r.name === "clover-kingdom-website"));
  const d = SHELF.tabs.discord.sections.map((s) => s.heading + " " + s.text).join(" ");
  assert.match(d, /Water, Food, Shelter, Security, Tek and Resources/); assert.match(d, /quest/i); assert.match(d, /participation/i); assert.match(d, /Member/);
  const posts = JSON.stringify(SHELF.tabs.posts); assert.match(posts, /UNIVERSE/); assert.match(posts, /\$33/); assert.match(posts, /1 SI Twin Flame/);
});

test("validateShelf refuses a private repo, a drive path, an invite, an email, a non-https link and a missing tab", async () => {
  const { validateShelf, isPublicUrl } = await core();
  const mk = (fn) => { const d = JSON.parse(JSON.stringify(SHELF)); fn(d); return validateShelf(d); };
  assert.equal(mk((d) => d.tabs.repos.items.push({ name: "GCKI", url: "https://github.com/SaintChevalier-dev/GCKI", description: "x" })).ok, false);
  assert.equal(mk((d) => d.tabs.repos.items.push({ name: "other", url: "https://github.com/someone-else/repo", description: "x" })).ok, false, "repos must live under the Kingdom account");
  assert.equal(mk((d) => { d.tabs.posts.items[0].text = "see D:\\Paragon\\notes"; }).ok, false);
  assert.equal(mk((d) => { d.tabs.discord.sections[0].text = "join at https://discord.gg/abc123"; }).ok, false);
  assert.equal(mk((d) => { d.tabs.discord.actions.push({ label: "Invite", url: "https://discord.gg/abc123" }); }).ok, false);
  assert.equal(mk((d) => { d.tabs.socials.items[0].url = "http://github.com/SaintChevalier-dev"; }).ok, false);
  assert.equal(mk((d) => { d.tabs.socials.items[0].description = "mail me at someone@example.com"; }).ok, false);
  assert.equal(mk((d) => { delete d.tabs.posts; }).ok, false);
  assert.equal(validateShelf(null).ok, false);
  ["javascript:alert(1)", "https://user:pw@example.com/", "https://localhost/x", "https://127.0.0.1/", "https://example.com:8443/", "ftp://example.com/"].forEach((u) => assert.equal(isPublicUrl(u), false, u));
});

test("the bookshelf plaque reads CLOVER KINGDOM CONTENT (not GITHUB - CLOUD) and the case is directly clickable, no walk-up", () => {
  const sh = read("base/sage-shelves.js");
  assert.match(sh, /id: "github", side: "right"[^\n]*label: "CLOVER KINGDOM CONTENT"/);
  assert.doesNotMatch(sh, /label: "GITHUB/); assert.doesNotMatch(sh, /label: "GITHUB - CLOUD"/);
  assert.match(sh, /plaqueTex\(def\.label, plPx\)/); assert.match(sh, /fs > 20 && g\.measureText\(text\)\.width > w - 40/, "a long name shrinks to fit the plate");
  assert.match(sh, /root\.userData\.contentShelf = !!def\.content/);
  const s3 = read("base/sage-3d.js");
  const i = s3.indexOf("a tap on the CLOVER KINGDOM CONTENT bookshelf"); assert.ok(i > 0);
  const blk = s3.slice(i, s3.indexOf("if (RIG) { if (hit)", i));
  assert.match(blk, /ray\.intersectObject\(csRoot, true\)/); assert.match(blk, /ckw:content-click/); assert.match(blk, /return;/);
  assert.doesNotMatch(blk, /distance\s*<\s*[0-9.]+\s*\)|proximity|nearEnough|CKW_NEAR|walkTo|getWorldPosition\(camera/i, "no proximity gate: the click works from anywhere in the room");
  assert.match(s3, /import \{ makeHall \} from "\.\/sage-hall\.js\?v=33"/); assert.match(read("base/sage-hall.js"), /sage-shelves\.js\?v=6/);
  assert.match(read("docs/sage-library-shelving.md"), /CLOVER KINGDOM CONTENT/);
});

test("UNIVERSE portal quick bar: outside sites only (Google, Wikipedia, GitHub, Internet Archive); Clover Kingdom is gone", async () => {
  const { QUICK_PORTALS, portalCommand, quickPortal } = await import(join(root, "base/sage-portal-core.js"));
  assert.deepEqual(QUICK_PORTALS.map((q) => q.title), ["Google", "Wikipedia", "GitHub", "Internet Archive"]);
  assert.ok(QUICK_PORTALS.every((q) => !/cloverkingdom/i.test(q.url) && !/clover/i.test(q.title)));
  assert.equal(portalCommand("open the clover kingdom in the portal"), null); assert.equal(quickPortal("clover kingdom"), null);
  assert.equal(portalCommand("open github in the portal").portal.id, "github");
  const sp = read("base/sage-portal.js"); assert.match(sp, /QUICK_PORTALS\.forEach/); assert.match(sp, /open web \\u00b7 unverified/);
  assert.doesNotMatch(sp, /sp-chip", "Clover Kingdom"/);
});

test("shelfIntent: GitHub / open source / repos / socials / follow / discord recruitment / content shelf / kingdom posts -> the matching tab", async () => {
  const { shelfIntent } = await core();
  const yes = { "show me your GitHub repos": "repos", "github": "repos", "do you have any open source stuff?": "repos", "open source": "repos", "where are your repos": "repos",
    "socials": "socials", "where can I follow you?": "socials", "follow the kingdom": "socials", "what are your social links": "socials",
    "discord recruitment": "discord", "join discord": "discord", "how do I join the Clover Kingdom Discord?": "discord", "kingdom posts": "posts", "any kingdom announcements?": "posts",
    "content shelf": "repos", "open the bookshelf": "repos", "show me the Clover Kingdom Content": "repos" };
  for (const [q, t] of Object.entries(yes)) assert.equal(shelfIntent(q), t, q);
  ["", "hello", "how do I join?", "what time is it?", "log in with github", "connect my github account", "what is the Clover Kingdom?", "x".repeat(300),
    "tell me everything you know about the history of the kingdom and also what you think about all of it please"].forEach((q) => assert.equal(shelfIntent(q), null, q));
});

test("roomIntent: clock, calendar, essence, seat key, member menu, bug report and room inventory; nothing else", async () => {
  const { roomIntent } = await core();
  const kinds = { "what time is it?": "clock", "What's the time": "clock", "check the clock": "clock", "Sage, what time is it now?": "clock", "read the room clock": "clock",
    "open the calendar": "calendar", "check the calendar": "calendar", "show me the agentic calendar": "calendar", "what's on the calendar": "calendar",
    "how much essence do I have?": "essence", "show my essence": "essence", "show my seat key": "seatkey", "open member menu": "member-menu", "open the essence tracks": "member-menu",
    "report a bug": "bug", "I found a bug": "bug", "what's in this room?": "inventory", "what items can you use?": "inventory", "what can I use here?": "inventory", "list the room items": "inventory" };
  for (const [q, k] of Object.entries(kinds)) { const r = roomIntent(q); assert.ok(r, q); assert.equal(r.kind, k, q); }
  assert.equal(roomIntent("how much essence do I have?").open, false); assert.equal(roomIntent("show my essence").open, true);
  ["", "hello", "what time is it in Tokyo?", "what time does the event start", "calendar of events for Friday please tell me", "what can you do", "how do I join?", "what is essence?",
    "search the web for the clock", "x".repeat(300)].forEach((q) => assert.equal(roomIntent(q), null, q));
});

test("reply builders: shelf answers carry real links from the file, the clock reads the room, essence explains Guest vs Member, inventory lists every station", async () => {
  const { shelfReply, clockReply, essenceReply, seatKeyGuestReply, inventoryReply, ROOM_ITEMS } = await core();
  const r = shelfReply(SHELF, "repos"); assert.match(r.text, /clover-kingdom-website/); assert.match(r.text, /Open-Source Repos/);
  assert.deepEqual(r.links.map((l) => l.url), SHELF.tabs.repos.items.map((i) => i.url));
  assert.match(shelfReply(SHELF, "discord").text, /Guests can join as Members/); assert.equal(shelfReply(SHELF, "discord").links.some((l) => /discord\.gg/.test(l.url)), false);
  assert.match(shelfReply(SHELF, "socials").text, /Tek Tribe on X/); assert.match(shelfReply(SHELF, "posts").text, /Webverse Live Hall/);
  assert.match(shelfReply(null, "repos").text, /isn't loading/);
  assert.equal(clockReply({ hour: "8", minute: "13", ampm: "AM", tz: "CST" }, "Sunday, December 13"), "The room clock reads 8:13 AM CST, Sunday, December 13. It's live, in your own time zone.");
  assert.match(clockReply(null), /can't read/);
  assert.match(essenceReply("7", "guest"), /You have 7 essence\. You're a Guest.*visit only.*refresh or close.*Member.*1 SI Twin Flame seat key/);
  assert.match(essenceReply("12", "member"), /12 essence.*active Member.*account/); assert.match(essenceReply(0, "owner"), /Wizard King/); assert.match(essenceReply("1", "signed-in"), /1 essence\. You're signed in but don't have an active membership/);
  assert.match(seatKeyGuestReply("guest"), /Guests don't have a seat key.*1 SI Twin Flame/);
  const inv = inventoryReply(); ROOM_ITEMS.forEach((i) => assert.ok(inv.includes(i.name), i.name));
  assert.match(inv, /THE UNIVERSE/); assert.match(inv, /CLOVER KINGDOM CONTENT bookshelf/); assert.match(inv, /clock/); assert.match(inv, /CALENDAR/); assert.match(inv, /Essence Tracks/); assert.match(inv, /Report a bug/);
  assert.doesNotMatch(inventoryReply(["clock"]), /CALENDAR/); assert.match(inventoryReply([]), /waking up/);
});

/* ---- a tiny DOM for content-shelf.js ---- */
function fakeDom() {
  const wl = {}, dl = {}, events = [];
  class El {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.hidden = false; this._text = ""; this.className = ""; this.id = ""; this.parentNode = null; this.ls = {}; this.value = "";
      const self = this; this.classList = { toggle(c, on) { const s = new Set(self.className.split(/\s+/).filter(Boolean)); (on ? s.add(c) : s.delete(c)); self.className = [...s].join(" "); }, add(c) { this.toggle(c, true); }, remove(c) { this.toggle(c, false); } }; }
    set textContent(v) { this._text = String(v); this.children = []; } get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    addEventListener(t, f) { (this.ls[t] = this.ls[t] || []).push(f); }
    dispatchEvent(ev) { (this.ls[ev.type] || []).forEach((f) => f(ev)); return true; }
    click() { (this.ls.click || []).forEach((f) => f({ target: this, preventDefault() {}, stopPropagation() {} })); }
    focus() { doc.activeElement = this; }
    all() { return this.children.flatMap((c) => [c, ...c.all()]); }
    querySelectorAll(sel) { const tag = sel.toUpperCase(); return this.all().filter((e) => e.tagName === tag); }
  }
  const doc = { body: new El("body"), activeElement: null, createElement: (t) => new El(t), getElementById: (id) => doc.body.all().find((e) => e.id === id) || null,
    addEventListener: (t, f) => { (dl[t] = dl[t] || []).push(f); } };
  const win = { addEventListener: (t, f) => { (wl[t] = wl[t] || []).push(f); }, dispatchEvent: (ev) => { events.push(ev); (wl[ev.type] || []).forEach((f) => f(ev)); return true; } };
  const key = (k) => (dl.keydown || []).forEach((f) => f({ key: k, stopPropagation() {} }));
  return { doc, win, events, byId: doc.getElementById, key };
}

test("content-shelf.js: opens from ckw:content-click and window.openContentShelf, 4 tabs, safe links, Ask Sage, Escape and close", async () => {
  const dom = fakeDom();
  global.window = dom.win; global.document = dom.doc; global.location = { hostname: "cloverkingdom.net" };
  global.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } }; global.Event = class { constructor(type) { this.type = type; } };
  let fetched = null; global.fetch = async (u) => { fetched = u; return { ok: true, json: async () => JSON.parse(JSON.stringify(SHELF)) }; };
  const sageInput = dom.doc.createElement("textarea"); sageInput.id = "sage-input"; dom.doc.body.appendChild(sageInput);
  let bookOpened = 0; window.CKWSageBook = { open() { bookOpened++; } };
  const mod = await import(join(root, "base/content-shelf.js"));
  await mod.load(); assert.match(fetched, /^\/base\/content-shelf\.json/);
  assert.equal(typeof window.openContentShelf, "function"); assert.ok(window.CKWContentShelf);
  assert.equal(window.CKWContentShelf.state().open, false);

  window.dispatchEvent(new CustomEvent("ckw:content-click", { detail: { shelf: "content" } }));
  await new Promise((r) => setTimeout(r, 5));
  const ov = dom.byId("content-shelf"); assert.equal(ov.hidden, false); assert.equal(dom.byId("cs-title").textContent, "CLOVER KINGDOM CONTENT");
  assert.deepEqual(dom.byId("cs-tabs").children.map((b) => b.textContent), ["Open-Source Repos", "Follow & Socials", "Discord Recruitment", "Kingdom Posts & Drops"]);
  assert.equal(window.CKWContentShelf.state().tab, "repos"); assert.equal(dom.byId("cs-tab-repos").getAttribute("aria-selected"), "true");
  let links = dom.byId("cs-body").all().filter((e) => e.tagName === "A");
  assert.deepEqual(links.map((a) => a.href), SHELF.tabs.repos.items.map((i) => i.url));
  links.forEach((a) => { assert.equal(a.target, "_blank"); assert.equal(a.rel, "noopener noreferrer"); });

  dom.byId("cs-tab-discord").click();
  const body = dom.byId("cs-body").textContent; assert.match(body, /Discord Recruitment/); assert.match(body, /The 6 Essentials/); assert.match(body, /How you get in/);
  const dl = dom.byId("cs-body").all().filter((e) => e.tagName === "A"); assert.ok(dl.every((a) => !/discord\.gg/.test(a.href) && a.rel === "noopener noreferrer"));
  dom.byId("cs-tab-socials").click(); links = dom.byId("cs-body").all().filter((e) => e.tagName === "A"); assert.ok(links.some((a) => a.href === "https://x.com/Tekk_Tribe"));
  dom.byId("cs-tab-posts").click(); assert.match(dom.byId("cs-body").textContent, /Founding Membership: \$33\/month/);

  dom.byId("cs-tab-discord").click(); dom.byId("cs-body").all().find((e) => e.getAttribute("data-ask")).click();
  assert.equal(ov.hidden, true); assert.equal(bookOpened, 1); assert.match(sageInput.value, /Discord/);

  window.openContentShelf("posts"); assert.equal(ov.hidden, false); assert.equal(window.CKWContentShelf.state().tab, "posts");
  dom.key("Escape"); assert.equal(ov.hidden, true);
  window.openContentShelf("nonsense"); assert.equal(window.CKWContentShelf.state().tab, "repos", "an unknown tab falls back to the first");
  dom.byId("cs-ask").click(); assert.equal(ov.hidden, true); assert.match(sageInput.value, /Open-Source Repos/);
  window.openContentShelf("repos"); dom.byId("cs-close").click(); assert.equal(ov.hidden, true);
  window.openContentShelf("repos"); dom.byId("cs-done").click(); assert.equal(ov.hidden, true);
  assert.ok(dom.events.some((e) => e.type === "ckw:content-shelf"));

  /* Guest stays on the public file. A member response is shown only when the auth worker says tier "members". */
  const urls = [];
  const memberBody = { ok: true, tier: "members", memberCatalog: "live", items: [{ name: "member-shelf-fixture", url: "https://github.com/SaintChevalier-dev/member-shelf-fixture", description: "Member shelf fixture." }] };
  global.fetch = async (u) => {
    urls.push(String(u));
    if (String(u).includes("/api/content-shelf")) return { ok: true, json: async () => JSON.parse(JSON.stringify(memberBody)) };
    return { ok: true, json: async () => JSON.parse(JSON.stringify(SHELF)) };
  };
  window.CKW_ME = { signedIn: false };
  window.dispatchEvent(new CustomEvent("ckw:me", { detail: window.CKW_ME }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(urls.some((u) => u.includes("/api/content-shelf")), false, "a guest does not call the member endpoint");
  window.openContentShelf("repos");
  assert.doesNotMatch(dom.byId("cs-body").textContent, /member-shelf-fixture/);

  window.CKW_ME = { signedIn: true, membershipPaid: true, mode: "member", libraryTier: "members" };
  window.dispatchEvent(new CustomEvent("ckw:me", { detail: window.CKW_ME }));
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(urls.some((u) => u.includes("https://auth.cloverkingdom.net/api/content-shelf")));
  window.openContentShelf("repos");
  assert.match(dom.byId("cs-body").textContent, /clover-kingdom-website/);
  assert.match(dom.byId("cs-body").textContent, /member-shelf-fixture/);
  assert.match(dom.byId("cs-body").textContent, /Member repos/);

  memberBody.tier = "public";
  memberBody.items = [{ name: "leaked-repo", url: "https://github.com/SaintChevalier-dev/leaked-repo", description: "Must not render." }];
  window.dispatchEvent(new CustomEvent("ckw:me", { detail: window.CKW_ME }));
  await new Promise((r) => setTimeout(r, 30));
  assert.doesNotMatch(dom.byId("cs-body").textContent, /leaked-repo/);

  memberBody.tier = "members";
  memberBody.items = [{ name: "GCKI", url: "https://github.com/SaintChevalier-dev/GCKI", description: "Refused on every tier." }];
  memberBody.memberCatalog = "live";
  window.dispatchEvent(new CustomEvent("ckw:me", { detail: window.CKW_ME }));
  await new Promise((r) => setTimeout(r, 30));
  assert.doesNotMatch(dom.byId("cs-body").textContent, /gcki/i);

  memberBody.items = [];
  memberBody.memberCatalog = "unavailable";
  memberBody.reason = "member_catalog_unconfigured";
  window.dispatchEvent(new CustomEvent("ckw:me", { detail: window.CKW_ME }));
  await new Promise((r) => setTimeout(r, 30));
  assert.match(dom.byId("cs-body").textContent, /Member repos are unavailable/);
  assert.doesNotMatch(dom.byId("cs-body").textContent, /member-shelf-fixture|leaked-repo|gcki/i);

  window.CKW_ME = { signedIn: false };
  window.dispatchEvent(new CustomEvent("ckw:me", { detail: window.CKW_ME }));
  await new Promise((r) => setTimeout(r, 30));
  assert.doesNotMatch(dom.byId("cs-body").textContent, /member-shelf-fixture|Member repos are unavailable/);
});

test("base.js: room-item intents run after web search and before the server, inside the existing flow; fallback and tier checks untouched", () => {
  const b = read("base/base.js");
  const iSearch = b.indexOf("const UT = !locked && !CRISIS_RE.test(q) ? universeSearchTool()"), iRoom = b.indexOf("const RC = await roomCore()"), iNext = b.indexOf("NEXT_RE.test(q) && q.split"), iAns = b.indexOf("const res = await answer(q);");
  assert.ok(iSearch > 0 && iSearch < iRoom && iRoom < iNext && iNext < iAns, "order: web search, room items, what's next, then the server");
  assert.ok(b.indexOf("TIER_RE.test(q) && q.split") < iSearch, "tier check still runs first");
  assert.match(b, /import\("\.\/content-shelf-core\.js\?v=(4|5|6)"\)/); assert.match(b, /RC\.shelfIntent\(q\), ri = tab \? null : RC\.roomIntent\(q\)/);
  assert.match(b, /window\.openContentShelf\(tab\)/); assert.match(b, /data-room-item/); assert.match(b, /sayWithLinks/);
  assert.match(b, /window\.sageClock/); assert.match(b, /applyCalendarAction\(\{ action: "open" \}\)/); assert.match(b, /getElementById\("bug-report-btn"\)/); assert.match(b, /getElementById\("essence-count"\)/);
  assert.match(b, /seat-key-btn/); assert.doesNotMatch(b.slice(b.indexOf("async function roomItemReply"), b.indexOf("function universeSearchTool")), /seat-key-value/, "Sage never reads the key itself");
  assert.match(b, /SAGE_LIVE_URL/);
});

test("cache-busted tags: content-shelf css/js, base.js, sage-3d.js, sage-portal.js, hall and shelves", () => {
  const idx = read("index.html");
  assert.match(idx, /<link rel="stylesheet" href="\/base\/content-shelf\.css\?v=1">/);
  assert.match(idx, /<script type="module" src="\/base\/content-shelf\.js\?v=(3|4|5)"><\/script>/);
  assert.match(idx, /base\.js\?v=(6[2-9]|7[0-9])/); assert.match(idx, /sage-3d\.js\?v=(11[2-9]|12[0-9])/); assert.match(idx, /sage-portal\.js\?v=4/);
  assert.match(read("base/sage-portal.js"), /sage-portal-core\.js\?v=2/); assert.match(read("base/content-shelf.js"), /content-shelf-core\.js\?v=(4|5|6)/);
  assert.match(idx, /connect-src (?:https:\/\/cloudflareinsights\.com )?'self'/); assert.doesNotMatch(idx, /content-shelf\.json/, "the data file is fetched, not inlined");
});

test("Paragon shelves: one PARAGON plaque, C and D together, E alone, bars with no invented percent", () => {
  const sh = read("base/sage-shelves.js");
  const cap = read("base/disk-capacity.js");
  assert.match(cap, /id: "cd", disks: Object.freeze\(\["C", "D"\]\)/);
  assert.match(cap, /id: "e", disks: Object.freeze\(\["E"\]\)/);
  assert.match(sh, /HOMEROOM_SHELVES\.map/);
  assert.match(sh, /plaqueTex\("PARAGON", 820\)/);
  assert.match(sh, /plaqueTex\(letter, 192\)/);
  assert.match(sh, /addCapacityBar/);
  assert.match(sh, /api\.setCapacity\(null\)/);
  assert.match(sh, /a: PARAGON_A0 - i \* PARAGON_STEP/);
  assert.doesNotMatch(sh, /PARAGON · [CDE]/);
  assert.doesNotMatch(sh + cap, /\b\d{1,3}%/, "no hardcoded percent");
  assert.match(read("base/sage-3d.js"), /shelfCaseId\(target\)/);
  assert.match(read("base/sage-3d.js"), /shelfCaseId\(req\.target\)/);
});
