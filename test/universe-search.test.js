"use strict";
/* Sage Web Search -> 3D UNIVERSE screen (2026-12-13): search intent, search validation, the wall's canvas card, the 3D wall states,
   the portal modal (last search + "Search the Universe" box), window.updateUniverseScreen, Sage's chat wiring and the cache-busted tags. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const core = () => import(join(root, "base/universe-search-core.js"));

const SEARCH = { query: "Black Clover five leaf grimoire", summary: "Asta wields a five-leaf grimoire.", searched_at: "2026-12-13T13:27:15.539Z", actor_tier: "guest", source: "wikipedia",
  results: [
    { title: "Asta (Black Clover)", url: "https://en.wikipedia.org/wiki/Asta_(Black_Clover)", domain: "en.wikipedia.org", snippet: "Asta is the protagonist of the manga series Black Clover." },
    { title: "Black Clover", url: "https://en.wikipedia.org/wiki/Black_Clover", domain: "en.wikipedia.org", snippet: "A Japanese manga series by Yuki Tabata." },
    { title: "Black Clover (TV series)", url: "http://example.com/tv", domain: "example.com", snippet: "An anime series." },
    { title: "List of Black Clover characters", url: "https://en.wikipedia.org/wiki/List_of_Black_Clover_characters", domain: "en.wikipedia.org", snippet: "Extensive cast." },
    { title: "Fifth result is not drawn on the wall", url: "https://example.org/5", domain: "example.org", snippet: "x" } ] };

/* a canvas 2D context that records fillText and never fails */
function fakeCtx() {
  const texts = [], rects = []; const grad = { addColorStop() {} };
  const target = { texts, rects, font: "", measureText: (s) => ({ width: String(s).length * 9 }), createLinearGradient: () => grad, createRadialGradient: () => grad,
    fillText: (t, x, y) => texts.push(String(t)), fillRect: (...a) => rects.push(a) };
  return new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
}

test("searchIntent: search / look up / google / check the internet / latest on -> the query; everything else -> null", async () => {
  const { searchIntent } = await core();
  const yes = { "search the web for Black Clover five leaf grimoire": "Black Clover five leaf grimoire", "Search the web for five leaf clovers.": "five leaf clovers", "search for owls": "owls",
    "look up five leaf clover": "five leaf clover", "lookup grimoires": "grimoires", "google cats": "cats", "Sage, can you search the internet for tacos?": "tacos", "hey sage search for owls": "owls",
    "check the internet for rust news": "rust news", "what's the latest on SpaceX": "SpaceX", "what is the latest news about bitcoin": "bitcoin", "find pizza places online": "pizza places",
    "find online hiking trails": "hiking trails", "please search the web for \"magic crests\" please": "magic crests", "browse the web about clovers": "clovers", "latest news on the economy": "the economy" };
  for (const [t, q] of Object.entries(yes)) assert.equal(searchIntent(t), q, t);
  for (const t of ["", "hello there", "open the door", "search", "search my memory", "search the library", "search the chalkboard", "open google in the portal", "tell me about the Clover Kingdom",
    "what tier am I on?", "x".repeat(400), "google"]) assert.equal(searchIntent(t), null, t);
});

test("cleanSearch: keeps only http(s) results, strips markup / control chars, clamps text, refuses an empty search", async () => {
  const { cleanSearch } = await core();
  const c = cleanSearch(SEARCH); assert.equal(c.results.length, 5); assert.equal(c.actor_tier, "guest"); assert.equal(c.source, "wikipedia");
  const dirty = cleanSearch({ query: "  <b>hi</b>\u0000 there ", summary: "<script>alert(1)<\/script>ok", actor_tier: "root", searched_at: "nope",
    results: [{ title: "<img src=x onerror=alert(1)>T", url: "javascript:alert(1)", snippet: "x" }, { title: "ok", url: "https://user:pw@a.example.com/x", snippet: "creds" },
      { title: "T2", url: "https://www.good.example.com/p?q=1", snippet: "<b>s</b>".repeat(200) }, { title: "ftp", url: "ftp://a.example.com/", snippet: "" }, null, "x"] });
  assert.equal(dirty.query, "hi there"); assert.equal(dirty.summary, "alert(1) ok");
  assert.equal(dirty.actor_tier, "guest"); assert.equal(dirty.searched_at, null);
  assert.deepEqual(dirty.results.map((r) => r.domain), ["good.example.com"]); assert.ok(dirty.results[0].snippet.length <= 280); assert.doesNotMatch(JSON.stringify(dirty), /<|javascript:|pw@/);
  for (const bad of [null, [], "x", {}, { query: "q" }, { query: "q", results: [] }, { query: "", results: SEARCH.results }, { query: "q", results: [{ url: "javascript:1" }] }]) assert.equal(cleanSearch(bad), null);
});

test("drawSearchCard: header, quoted query, the top 4 results (domain badge + headline + snippet), local time and the click hint are drawn", async () => {
  const { drawSearchCard, MAX_SHOWN } = await core();
  const g = fakeCtx(); assert.equal(drawSearchCard(g, 2048, 1280, SEARCH, { locale: "en-US", timeZone: "America/Chicago" }), true);
  const t = g.texts.join("\n");
  assert.match(t, /UNIVERSE \u00b7 LIVE WEB SEARCH/); assert.match(t, /\u201cBlack Clover five leaf grimoire\u201d/);
  assert.equal(MAX_SHOWN, 4);
  assert.match(t, /Asta \(Black Clover\)/); assert.match(t, /en\.wikipedia\.org/); assert.match(t, /protagonist of the manga/); assert.match(t, /List of Black Clover characters/);
  assert.doesNotMatch(t, /Fifth result/);
  assert.match(t, /Dec 13, 7:27 AM/, "the footer time is local (America/Chicago in this test)"); assert.match(t, /Click portal to open links/); assert.match(t, /via wikipedia/);
  const none = fakeCtx(); assert.equal(drawSearchCard(none, 1024, 640, null), false); assert.match(none.texts.join(" "), /LIVE WEB SEARCH/);
});

test("sageSearchLine + SEARCH_ERRORS: grounded answer that mentions the UNIVERSE screen; plain error lines", async () => {
  const { sageSearchLine, SEARCH_ERRORS } = await core();
  const l = sageSearchLine(SEARCH); assert.match(l, /I searched the web for \u201cBlack Clover five leaf grimoire\u201d/); assert.match(l, /Asta wields a five-leaf grimoire\./); assert.match(l, /UNIVERSE screen/);
  assert.equal(sageSearchLine(null), "");
  for (const k of ["rate_limited", "query_not_allowed", "search_unavailable", "network", "universe_unavailable"]) assert.ok(SEARCH_ERRORS[k].length > 20, k);
});

/* ---- universe-search.js: state, hooks, network ---- */
function installWindow(fetchImpl) {
  const ls = {}, events = [];
  global.window = { addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); }, dispatchEvent: (ev) => { events.push(ev); (ls[ev.type] || []).forEach((f) => f(ev)); return true; } };
  global.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
  global.fetch = fetchImpl;
  return { events };
}
test("PRIVATE INSTANCE: a fresh load never fetches or hydrates /api/universe/last-search (clean purple portal); talking to Sage updates only this page; load() stays a no-op", async () => {
  const calls = [];
  const env = installWindow(async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/last-search")) return { ok: true, status: 200, json: async () => ({ ok: true, search: SEARCH }) };
    const body = JSON.parse(init.body);
    if (body.query === "limited") return { ok: false, status: 429, json: async () => ({ ok: false, error: "rate_limited" }) };
    if (body.query === "nsfw") return { ok: false, status: 400, json: async () => ({ ok: false, error: "query_not_allowed" }) };
    if (body.query === "boom") throw new Error("offline");
    return { ok: true, status: 200, json: async () => ({ ok: true, search: { ...SEARCH, query: body.query } }) };
  });
  const U = await import(join(root, "base/universe-search.js") + "?private=1");
  await new Promise((r) => setTimeout(r, 20)); /* give any page-load fetch time to happen: none should */
  assert.equal(calls.length, 0, "fresh load: no network call at all");
  assert.ok(!calls.some((c) => c.url.includes("/api/universe/last-search")), "fresh load does not hydrate the global last search");
  assert.equal(window.ckwUniverseSearch.get(), null, "fresh load: nothing searched, the portal starts clean purple");
  assert.equal(window.__CKW_LAST_SEARCH, undefined);
  assert.equal(env.events.filter((e) => e.type === "ckw:universe-search").length, 0);
  assert.equal(await U.load(), null, "load() is a no-op"); assert.equal(await window.ckwUniverseSearch.load(), null);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 0); assert.equal(window.ckwUniverseSearch.get(), null);
  assert.equal(typeof window.updateUniverseScreen, "function");
  assert.equal(window.updateUniverseScreen({ query: "x", results: [{ url: "javascript:1", title: "t" }] }), null, "invalid -> nothing changes");
  assert.equal(window.ckwUniverseSearch.get(), null);
  const shown = window.updateUniverseScreen({ ...SEARCH, query: "hook search" }); assert.equal(shown.query, "hook search");
  const evs = env.events.filter((e) => e.type === "ckw:universe-search"); assert.equal(evs[evs.length - 1].detail.pulse, true); assert.equal(evs[evs.length - 1].detail.search.query, "hook search");
  const r = await U.run("five leaf clover", "sage"); assert.equal(r.ok, true); assert.equal(r.search.query, "five leaf clover");
  const post = calls[calls.length - 1]; assert.equal(post.url, "https://auth.cloverkingdom.net/api/universe/search"); assert.equal(post.init.method, "POST"); assert.equal(JSON.parse(post.init.body).source, "sage");
  assert.equal(window.__CKW_LAST_SEARCH.query, "five leaf clover", "talking to Sage updates the portal in this private instance");
  assert.deepEqual(await U.run("limited", "portal"), { ok: false, error: "rate_limited", status: 429 });
  assert.equal((await U.run("nsfw")).error, "query_not_allowed"); assert.equal((await U.run("boom")).error, "network"); assert.equal((await U.run("a")).error, "query_required");
  assert.equal(window.ckwUniverseSearch.get().query, "five leaf clover", "a failed search never changes the wall");
  assert.equal(window.ckwUniverseSearch.intent("look up owls"), "owls");
  assert.ok(!calls.some((c) => c.url.includes("last-search")), "never reads the shared last search");
  /* reload = a fresh module instance with fresh page state: back to nothing searched */
  installWindow(async (url) => { calls.push({ url: String(url) }); return { ok: true, status: 200, json: async () => ({ ok: true, search: SEARCH }) }; });
  const before = calls.length;
  const U2 = await import(join(root, "base/universe-search.js") + "?reload=1");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.length, before, "reload: no fetch"); assert.equal(U2.get(), null, "reload resets to the clean purple portal");
});

test("drawSearchCard safe area: every drawn text and box sits inside ~8% side margins (84 px on 1024) so the obsidian bezel never clips it", async () => {
  const { drawSearchCard } = await core();
  const drawn = []; const grad = { addColorStop() {} }; let align = "left";
  const target = { font: "", measureText: (s) => ({ width: String(s).length * 9 }), createLinearGradient: () => grad, createRadialGradient: () => grad,
    fillText: (t, x) => { const w = String(t).length * 9; const x0 = align === "right" ? x - w : align === "center" ? x - w / 2 : x; drawn.push({ t: String(t), x0, x1: x0 + w }); },
    fillRect: (x, y, w) => { if (w < 1024 && w > 3) drawn.push({ t: "rect", x0: x, x1: x + w }); }, strokeRect: (x, y, w) => drawn.push({ t: "stroke", x0: x, x1: x + w }) };
  const g = new Proxy(target, { get: (t, k) => (k === "textAlign" ? align : k in t ? t[k] : () => {}), set: (t, k, v) => { if (k === "textAlign") align = v; else t[k] = v; return true; } });
  drawSearchCard(g, 1024, 640, SEARCH, { locale: "en-US", timeZone: "America/Chicago" });
  assert.ok(drawn.some((d) => d.t === "via wikipedia")); assert.ok(drawn.some((d) => d.t === "Click portal to open links"));
  for (const d of drawn) { assert.ok(d.x0 >= 84 - 0.01, d.t + " left edge " + d.x0); assert.ok(d.x1 <= 1024 - 84 + 0.01, d.t + " right edge " + d.x1); }
});

/* ---- the 3D UNIVERSE wall (sage-universe.js) on a stand-in DOM ---- */
test("3D wall: purple swirl only while idle with no search; a search draws the card, pulses once, survives a portal site opening and closing", async () => {
  const ls = {}; const ctxs = [];
  global.window = { addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); }, dispatchEvent: () => true, innerWidth: 1280 };
  global.document = { createElement: (t) => { const c = { width: 0, height: 0, tag: t, ctx: fakeCtx(), getContext() { return this.ctx; } }; ctxs.push(c); return c; } };
  global.location = { search: "", hash: "" }; global.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
  const U = await import(join(root, "base/sage-universe.js"));
  const api = U.makeUniversePortal({ lite: true });
  assert.equal(api.state(), "idle"); assert.equal(api.group.getObjectByName("UniverseScreen").material.type, "ShaderMaterial", "no search stored: the purple swirl");
  assert.ok(ls["ckw:universe-search"] && ls["ckw:universe-search"].length === 1, "the wall listens for searches");
  ls["ckw:universe-search"][0]({ detail: { search: SEARCH, pulse: true } });
  const screen = api.group.getObjectByName("UniverseScreen");
  assert.equal(api.state(), "search"); assert.equal(screen.material.type, "MeshBasicMaterial", "the screen now shows the canvas card");
  assert.equal(api.searchShown().query, SEARCH.query);
  const big = ctxs.find((c) => c.width === 1280 && c.height === 800); assert.ok(big, "card canvas"); assert.match(big.ctx.texts.join(" "), /LIVE WEB SEARCH/); assert.match(big.ctx.texts.join(" "), /Black Clover five leaf grimoire/);
  const light0 = api.group.children.find((c) => c.isPointLight).intensity; api.update(0.016); const lightPulse = api.group.children.find((c) => c.isPointLight).intensity;
  for (let i = 0; i < 200; i++) api.update(0.016); const lightCalm = api.group.children.find((c) => c.isPointLight).intensity;
  assert.ok(lightPulse > lightCalm * 1.5, "the glow flares on a new search then settles (" + lightPulse.toFixed(1) + " > " + lightCalm.toFixed(1) + ")");
  api.activate({ host: "en.wikipedia.org", title: "Wikipedia", url: "https://en.wikipedia.org/" }); assert.equal(api.state(), "active");
  ls["ckw:universe-search"][0]({ detail: { search: { ...SEARCH, query: "while a site is open" }, pulse: true } }); assert.equal(api.state(), "active", "a new search does not tear down an open site");
  api.idle(); assert.equal(api.state(), "search"); assert.equal(api.searchShown().query, "while a site is open", "closing the site returns to the LAST search, not the swirl");
  assert.match(big.ctx.texts.join(" "), /while a site is open/);
  /* a hall built after the search is already known shows it at once */
  global.window.ckwUniverseSearch = { get: () => SEARCH };
  const late = U.makeUniversePortal({ lite: true }); assert.equal(late.state(), "search");
  assert.equal(late.showSearch({ query: "x", results: [] }), false, "an invalid search is ignored");
});

/* ---- the portal modal (sage-portal.js) ---- */
function fakeDom() {
  const listeners = {}, events = [];
  class El {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.hidden = false; this._text = ""; this.className = ""; this.id = ""; this.parentNode = null; this.ls = {}; this.offsetParent = {}; this.value = ""; this.disabled = false; }
    set textContent(v) { this._text = String(v); this.children = []; } get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, f) { (this.ls[t] = this.ls[t] || []).push(f); }
    fire(t, e) { const out = []; (this.ls[t] || []).forEach((f) => out.push(f(Object.assign({ target: this, preventDefault() {}, stopPropagation() {} }, e || {})))); return out; }
    click() { this.fire("click"); } focus() {}
    all() { return this.children.flatMap((c) => [c, ...c.all()]); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) { const tags = sel.split(",").map((s) => s.trim().replace(/\[.*\]$/, "").toUpperCase()); return this.all().filter((e) => tags.includes(e.tagName)); }
  }
  const doc = { body: new El("body"), activeElement: null, createElement: (t) => new El(t) }; doc.documentElement = doc.body;
  const win = { addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); }, dispatchEvent: (ev) => { events.push(ev); (listeners[ev.type] || []).forEach((f) => f(ev)); return true; } };
  return { doc, win, events, byId: (id) => doc.body.all().find((e) => e.id === id) || null };
}
test("portal modal: the LAST WEB SEARCH tops the viewer with clickable cards; the Search the Universe box calls run() and the viewer updates", async () => {
  const dom = fakeDom(); const runs = [];
  global.window = dom.win; global.document = dom.doc; global.location = { hostname: "cloverkingdom.net" }; global.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
  window.ckwUniverseSearch = { get: () => null, run: async (q, src) => { runs.push([q, src]); if (q === "limited") return { ok: false, error: "rate_limited" }; window.dispatchEvent(new CustomEvent("ckw:universe-search", { detail: { search: { ...SEARCH, query: q }, pulse: true } })); return { ok: true, search: SEARCH }; } };
  const P = await import(join(root, "base/sage-portal.js"));
  P.showLauncher();
  const panel = dom.byId("sage-portal").children[0]; assert.equal(panel.children[1].id, "sp-last", "the last-search section sits right under the title, above the actions");
  assert.match(dom.byId("sp-last-body").textContent, /Nothing searched yet/);
  assert.equal(dom.byId("sp-search-input").placeholder, "Search the Universe\u2026"); assert.equal(dom.byId("sp-search-go").textContent, "Search the Universe");
  window.dispatchEvent(new CustomEvent("ckw:universe-search", { detail: { search: SEARCH, pulse: false } }));
  assert.equal(dom.byId("sp-last-query").textContent, "\u201cBlack Clover five leaf grimoire\u201d"); assert.match(dom.byId("sp-last-body").textContent, /Asta wields a five-leaf grimoire/);
  const cards = dom.byId("sp-results").children; assert.equal(cards.length, 4);
  for (const a of cards) { assert.equal(a.tagName, "A"); assert.equal(a.target, "_blank"); assert.equal(a.rel, "noopener noreferrer"); assert.match(a.href, /^https?:\/\//); }
  assert.equal(cards[0].href, "https://en.wikipedia.org/wiki/Asta_(Black_Clover)"); assert.match(cards[0].textContent, /en\.wikipedia\.org/);
  assert.match(dom.byId("sp-idle").textContent, /showing the last web search/);
  /* the box */
  const input = dom.byId("sp-search-input"); input.value = "owls";
  await Promise.all(dom.byId("sp-search").fire("submit"));  /* the handler is async: let it settle */
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(runs[0], ["owls", "portal"]); assert.equal(dom.byId("sp-last-query").textContent, "\u201cowls\u201d", "the modal shows the new search"); assert.match(dom.byId("sp-search-status").textContent, /UNIVERSE screen/); assert.equal(input.value, "");
  input.value = "limited"; dom.byId("sp-search").fire("submit"); await new Promise((r) => setTimeout(r, 5)); assert.match(dom.byId("sp-search-status").textContent, /a lot of searches/);
  input.value = "a"; dom.byId("sp-search").fire("submit"); assert.match(dom.byId("sp-search-status").textContent, /Type what to search for/);
  /* an invalid search event is ignored; existing portal features still work */
  window.dispatchEvent(new CustomEvent("ckw:universe-search", { detail: { search: { query: "bad", results: [{ url: "javascript:1" }] } } })); assert.equal(dom.byId("sp-last-query").textContent, "\u201cowls\u201d");
  assert.equal(P.open({ url: "https://www.google.com/", title: "Google" }, { quick: true }).state, "active"); assert.equal(dom.byId("sp-jump") !== null, true); assert.ok(dom.byId("sp-last"), "last search stays on top while a site is open");
  assert.equal(P.close().state, "idle");
});

test("wiring: Sage's chat runs searches through window.ckwUniverseSearch, links are DOM nodes, tags are cache-busted, CSP already allows the auth Worker", () => {
  const b = read("base/base.js"), idx = read("index.html"), us = read("base/universe-search.js"), uni = read("base/sage-universe.js"), p = read("base/sage-portal.js");
  assert.match(b, /function sayWithSources\(text, search\)/); assert.match(b, /a\.target = "_blank"; a\.rel = "noopener noreferrer"/);
  assert.match(b, /const sq = UT \? UT\.intent\(q\) : null;/); assert.match(b, /UT\.run\(sq, "sage"\)/); assert.match(b, /data-universe/);
  assert.ok(b.indexOf("const sq = UT") > b.indexOf("TIER_RE.test(q)") && b.indexOf("const sq = UT") < b.indexOf("const res = await answer(q)"), "after the local tier answer, before the live Sage call");
  const searchBlock = b.slice(b.indexOf("const sq = UT"), b.indexOf("const res = await answer(q)")); assert.doesNotMatch(searchBlock, /innerHTML/);
  assert.match(us, /window\.updateUniverseScreen = /); assert.doesNotMatch(us, /\/api\/universe\/last-search/, "private instance: no global last-search fetch"); assert.match(us, /\/api\/universe\/search/);
  assert.match(uni, /addEventListener\("ckw:universe-search"/); assert.match(uni, /showSearch\(s, opts\)/); assert.match(uni, /setPlaque\("UNIVERSE"\)/);
  assert.doesNotMatch(p, /innerHTML|eval\(|new Function|fetch\(/);
  assert.match(idx, /<script type="module" src="\/base\/universe-search\.js\?v=2"><\/script>\s*<script type="module" src="\/base\/sage-portal\.js\?v=4"><\/script>\s*<script type="module" src="\/base\/base\.js\?v=(6[2-9]|7[0-9])"><\/script>/);
  assert.match(idx, /sage-3d\.js\?v=(11[2-9]|12[0-9])/); assert.match(idx, /base\.css\?v=39/); assert.match(idx, /sage-portal\.css\?v=2/);
  assert.match(read("base/sage-hall.js"), /sage-universe\.js\?v=4/); assert.match(read("base/sage-3d.js"), /sage-hall\.js\?v=32/);
  assert.match(idx, /connect-src (?:https:\/\/cloudflareinsights\.com )?'self' https:\/\/auth\.cloverkingdom\.net/);
  assert.match(read("base/base.css"), /\.msg-source\b/); assert.match(read("base/sage-portal.css"), /\.sp-last\b/);
});

test("the camera tour knows the UNIVERSE screen (ckw:sage-goto place universe)", () => {
  const s3d = read("base/sage-3d.js");
  assert.ok(s3d.includes('if (place === "universe") {')); assert.ok(s3d.includes("hallGrp.userData.universe"));
});
