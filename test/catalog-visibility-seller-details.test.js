"use strict";
// Catalog visibility, seller details, and the live exact-match search from a13d3ee.
const { readFileSync, writeFileSync, mkdtempSync, rmSync, cpSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { execFileSync } = require("node:child_process");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const root = join(__dirname, "..");
const catalogDir = join(root, "catalog");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const visibility = require("../catalog/visibility.js");
const groups = ["people", "places", "items"];

function allCards(doc) {
  return groups.flatMap((g) => doc[g] || []);
}

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this._text = ""; this.hidden = false; this.className = ""; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(" "); }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children.splice(this.children.indexOf(c), 1); return c; }
  get firstChild() { return this.children[0]; }
  setAttribute(k, v) { this.attrs[k] = v; if (k === "class") this.className = v; }
  getAttribute(k) { return this.attrs[k]; }
  addEventListener(k, f) { this[k] = f; }
  scrollIntoView() {}
}

async function loadPanel(query) {
  const files = {
    "kingdom-cards.json": readFileSync(join(catalogDir, "kingdom-cards.json"), "utf8"),
    "catalog.json": readFileSync(join(catalogDir, "catalog.json"), "utf8")
  };
  const elements = {};
  const tabs = groups.map((g) => {
    const n = new Node("button");
    n.setAttribute("data-tab", g);
    elements["tab-" + g] = n;
    return n;
  });
  const get = (id) => elements[id] || (elements[id] = new Node("div"));
  const document = {
    getElementById: get,
    createElement: (t) => new Node(t),
    createTextNode: (t) => { const n = new Node("text"); n.textContent = t; return n; },
    querySelectorAll: (sel) => sel === ".tabs button" ? tabs : [],
    querySelector: () => null
  };
  const href = "https://example.test/catalog/" + (query ? "?q=" + encodeURIComponent(query) : "");
  const window = {};
  const ctx = {
    console, document, window, URL, URLSearchParams,
    location: { href, search: query ? "?q=" + encodeURIComponent(query) : "", pathname: "/catalog/" },
    history: { replaceState() {} },
    fetch: (f) => {
      const name = String(f).split("/").pop();
      if (!files[name]) return Promise.resolve({ ok: false, json: async () => ({}) });
      return Promise.resolve({ ok: true, json: async () => JSON.parse(files[name]) });
    }
  };
  vm.runInNewContext(readFileSync(join(catalogDir, "catalog.js"), "utf8"), ctx);
  for (let i = 0; i < 50 && !window.__ckCatalog; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(window.__ckCatalog, "catalog panel loaded");
  return { api: window.__ckCatalog, get, tab: async (name) => { tabs.find((x) => x.getAttribute("data-tab") === name).click(); return get("cards"); } };
}

test("source catalog has 21 cards, all public to match the live page", () => {
  const cards = readJson(join(catalogDir, "source", "kingdom-cards.json"));
  const catalog = readJson(join(catalogDir, "source", "catalog.json"));
  const all = allCards(cards);
  assert.equal(all.length, 21);
  assert.equal(new Set(all.map((c) => c.id)).size, 21);
  for (const card of all) {
    assert.equal(card.visibility, "public");
    assert.equal(card.kingdom_intelligence_enabled, true);
    assert.equal(catalog.card_visibility[card.id].visibility, "public");
    assert.equal(catalog.card_visibility[card.id].kingdom_intelligence_enabled, true);
  }
});

test("public catalog files ship only public cards and omit the private grimoire planning record", () => {
  const sourceCards = readJson(join(catalogDir, "source", "kingdom-cards.json"));
  const sourceCatalog = readJson(join(catalogDir, "source", "catalog.json"));
  const publicCards = readJson(join(catalogDir, "kingdom-cards.json"));
  const publicCatalog = readJson(join(catalogDir, "catalog.json"));
  const projected = visibility.project(sourceCards, sourceCatalog);
  for (const group of groups) assert.deepEqual(publicCards[group], projected.cards[group]);
  assert.deepEqual(publicCatalog.items, projected.items);
  assert.equal(allCards(publicCards).length, 21);
  assert.equal("membership_grimoire" in publicCards, false);
  assert.equal("card_visibility" in publicCatalog, false);
  const page = readFileSync(join(catalogDir, "catalog.js"), "utf8");
  assert.match(page, /fetch\("kingdom-cards\.json"/);
  assert.match(page, /fetch\("catalog\.json"/);
  assert.doesNotMatch(page, /source\/kingdom-cards\.json/);
  assert.doesNotMatch(page, /display:\s*none/);
});

test("rebuild keeps generated cards and public files consistent", () => {
  const temp = mkdtempSync(join(tmpdir(), "ck-catalog-build-"));
  try {
    cpSync(catalogDir, join(temp, "catalog"), { recursive: true });
    execFileSync("python3", [join(temp, "catalog", "build_catalog.py")], { stdio: "pipe" });
    assert.equal(
      readFileSync(join(temp, "catalog", "source", "kingdom-cards.json"), "utf8"),
      readFileSync(join(catalogDir, "source", "kingdom-cards.json"), "utf8")
    );
    assert.equal(
      readFileSync(join(temp, "catalog", "kingdom-cards.json"), "utf8"),
      readFileSync(join(catalogDir, "kingdom-cards.json"), "utf8")
    );
    assert.equal(
      readFileSync(join(temp, "catalog", "catalog.json"), "utf8"),
      readFileSync(join(catalogDir, "catalog.json"), "utf8")
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("private cards are removed from the public files, not hidden in the page", () => {
  const temp = mkdtempSync(join(tmpdir(), "ck-catalog-private-"));
  try {
    cpSync(catalogDir, join(temp, "catalog"), { recursive: true });
    const catalogPath = join(temp, "catalog", "source", "catalog.json");
    const catalog = readJson(catalogPath);
    catalog.card_visibility["lulu-custom-notebooks"] = { visibility: "private", kingdom_intelligence_enabled: false };
    catalog.card_visibility["person-lulu"] = { visibility: "kingdom", kingdom_intelligence_enabled: true };
    catalog.card_visibility["place-lulu-custom-notebooks"] = { visibility: "public", kingdom_intelligence_enabled: false };
    delete catalog.card_visibility["blurb-notebooks"];
    writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
    execFileSync("python3", [join(temp, "catalog", "build_catalog.py")], { stdio: "pipe" });
    const built = readJson(join(temp, "catalog", "source", "kingdom-cards.json"));
    assert.equal(built.items.find((c) => c.id === "blurb-notebooks").visibility, "private");
    const publicCards = readJson(join(temp, "catalog", "kingdom-cards.json"));
    const publicCatalog = readJson(join(temp, "catalog", "catalog.json"));
    const publicText = JSON.stringify(publicCards) + JSON.stringify(publicCatalog);
    for (const id of ["lulu-custom-notebooks", "person-lulu", "place-lulu-custom-notebooks", "blurb-notebooks"]) {
      assert.equal(publicText.includes('"' + id + '"'), false, "private id leaked: " + id);
    }
    assert.equal(publicCards.items.some((c) => c.id === "hardbound-medieval-latch"), true);
    assert.equal("membership_grimoire" in publicCards, false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("invalid kingdom_intelligence_enabled is rejected by the generator", () => {
  const temp = mkdtempSync(join(tmpdir(), "ck-catalog-invalid-"));
  try {
    cpSync(catalogDir, join(temp, "catalog"), { recursive: true });
    const catalogPath = join(temp, "catalog", "source", "catalog.json");
    const catalog = readJson(catalogPath);
    catalog.card_visibility["hardbound-medieval-latch"].kingdom_intelligence_enabled = "false";
    writeFileSync(catalogPath, JSON.stringify(catalog));
    assert.throws(() => execFileSync("python3", [join(temp, "catalog", "build_cards.py")], { stdio: "pipe" }));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("seller prices, page types, images, and sources are recorded", () => {
  const catalog = readJson(join(catalogDir, "catalog.json"));
  const cards = readJson(join(catalogDir, "kingdom-cards.json"));
  const hard = catalog.items.find((i) => i.id === "hardbound-medieval-latch");
  assert.equal(hard.tags.includes("blank"), false);
  assert.equal(catalog.items.find((i) => i.id === "agendio-planners").tags.includes("blank"), false);
  for (const card of cards.items) {
    const src = catalog.items.find((i) => i.id === card.id);
    assert.ok(src);
    assert.equal(card.price, src.price || "unknown");
    assert.notEqual(card.price, "unknown");
    assert.deepEqual(card.page_types, src.page_types);
    assert.ok(card.page_types.length > 0, card.id + " page types");
    assert.equal(new URL(card.image).protocol, "https:");
    assert.equal(new URL(card.image_source).protocol, "https:");
    assert.ok(card.price_details && card.price_details.source_url);
  }
  assert.equal(catalog.items.find((i) => i.id === "lapulia-grimoire-clasps").price.startsWith("$1,080.00"), true);
  assert.equal(catalog.items.find((i) => i.id === "lulu-custom-notebooks").price.includes("$2.55"), true);
  assert.equal(catalog.items.find((i) => i.id === "agendio-planners").price.includes("$45"), true);
});

test("grimoire crest choice is still being considered", () => {
  const cards = readJson(join(catalogDir, "source", "kingdom-cards.json"));
  const catalog = readJson(join(catalogDir, "source", "catalog.json"));
  for (const field of [cards.membership_grimoire.cover_design, catalog.membership_grimoire.cover_design]) {
    assert.match(field, /still being considered/i);
    assert.doesNotMatch(field, /settled/i);
  }
  const blob = JSON.stringify(cards) + JSON.stringify(catalog) + readFileSync(join(catalogDir, "catalog.js"), "utf8");
  assert.doesNotMatch(blob, /crest chosen from a set, or a design uploaded by the member/i);
});

test("live exact-match search still ranks confirmed features first", async () => {
  const panel = await loadPanel("");
  const ids = (rows) => Array.from(rows, (r) => r.item.id);
  const ruled = panel.api.search("ruled hardcover latching book");
  assert.equal(ruled[0].item.id, "hardbound-medieval-latch");
  assert.equal(ruled[0].assessment.exact, true);
  const noExact = panel.api.search("blank hardcover latching book");
  assert.equal(noExact.every((r) => !r.assessment.exact), true);
  const blanks = ids(panel.api.search("blank")).sort();
  assert.deepEqual(blanks, ["astera-journal", "blurb-notebooks", "lapulia-grimoire-clasps", "lulu-custom-notebooks"]);
  assert.equal(panel.api.search("Lulu")[0].item.id, "lulu-custom-notebooks");
  assert.equal(panel.api.search("nonexistentxyz").length, 0);
  assert.equal(panel.api.search("").length, 7);
  const dotted = panel.api.search("dotted hardcover");
  assert.equal(dotted[0].assessment.exact, true);
  assert.ok(ids(dotted).includes("blurb-notebooks"));
});

test("search rendering keeps exact and partial match labels and shows seller details", async () => {
  const exact = await loadPanel("ruled hardcover latching book");
  assert.match(exact.get("sage-reply").textContent, /confirmed to have all requested features/);
  assert.match(exact.get("cards").textContent, /Exact match/);
  assert.match(exact.get("cards").textContent, /\$89\.95/);
  assert.match(exact.get("cards").textContent, /Image linked by reference/);
  assert.match(exact.get("cards").textContent, /Seller page/);

  const partial = await loadPanel("blank hardcover latching book");
  assert.match(partial.get("sage-reply").textContent, /No exact match in the Clover Kingdom catalog/);
  assert.match(partial.get("cards").textContent, /Partial match/);
  assert.match(partial.get("cards").textContent, /blank pages: confirmed|blank pages: unconfirmed|blank pages: not available/);

  const all = await loadPanel("");
  assert.match(all.get("sage-reply").textContent, /People 7, Places 7, Items 7/);
  const text = all.get("cards").textContent;
  assert.match(text, /\$1,080\.00 to \$2,020\.00/);
  assert.match(text, /notebooks from \$2\.55/);
  assert.match(text, /example planners \$45 to \$86/);
  assert.equal(all.get("cards").children.length, 7);
});

test("catalog copy uses SI and does not treat private cards as a CSS hide", () => {
  const files = [
    "catalog/catalog.js",
    "catalog/catalog.json",
    "catalog/kingdom-cards.json",
    "catalog/source/catalog.json",
    "catalog/source/kingdom-cards.json",
    "catalog/visibility.js",
    "catalog/build_cards.py",
    "catalog/build_public.py"
  ];
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(text, /\bAI\b/);
    assert.doesNotMatch(text, /canonical|canon/i);
    assert.doesNotMatch(text, /\u2014/);
  }
  assert.equal(existsSync(join(catalogDir, "server.js")), false);
  const css = readFileSync(join(catalogDir, "styles.css"), "utf8");
  assert.doesNotMatch(css, /visibility:\s*hidden/);
  assert.doesNotMatch(css, /\.private/);
});
