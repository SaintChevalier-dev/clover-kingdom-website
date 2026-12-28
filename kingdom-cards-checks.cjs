const puppeteer = require("/workspace/ckw-track1-verify/node_modules/puppeteer-core");
const fs = require("fs");
const { spawn } = require("child_process");
const ROOT = "/workspace/dragon-room-member-access-2026-12-27";
const PORT = 18768;
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
// Mocked login answers only. Nothing reaches the real login service.
// All Kingdom Cards below are MOCKED test data, not anyone's real cards. The mock answer deliberately includes
// People, Archetype, Character and Spell cards to show the panel filters them out.
const mockCards = { signedIn: true, scope: "item_and_place", tableReady: true, counts: { total: 4, items: 2, places: 2 }, cards: [
  { card_id: "mock-astera", card_type: "item", name: "MOCK Astera Journal", nickname: null, subtype: "knowledge", place_category: null, status: "unknown", readiness: 60, note: "MOCK item note: design every page.", quantity: 2, edition: "MOCK first edition", acquired_at: "2026-12-20", track_status: "tracked" },
  { card_id: "mock-lulu", card_type: "item", name: "MOCK Lulu custom hardcover journal", nickname: null, subtype: "knowledge", place_category: null, status: "unknown", readiness: null, note: null, quantity: 1, edition: null, acquired_at: "2026-12-22", track_status: "tracked" },
  { card_id: "mock-scroll-lite", card_type: "place", name: "MOCK Scroll Lite", nickname: "MOCK SL", subtype: "Digital Space", place_category: "ethereal", status: "Accessible", readiness: 80, note: "MOCK lore: an online Kingdom space.", quantity: null, edition: null, acquired_at: null, track_status: "tracked" },
  { card_id: "mock-library", card_type: "place", name: "MOCK Webverse library hall", nickname: null, subtype: "Public Building", place_category: "real_life", status: "Accessible", readiness: 100, note: "MOCK lore: a grand stone library hall.", quantity: null, edition: null, acquired_at: null, track_status: "tracked" },
  { card_id: "mock-person", card_type: "person", name: "MOCK Person card (must not show)" },
  { card_id: "mock-archetype", card_type: "archetype", name: "MOCK Archetype card (must not show)" },
  { card_id: "mock-character", card_type: "character", name: "MOCK Character card (must not show)" },
  { card_id: "mock-spell", card_type: "spell", name: "MOCK Spell card (must not show)" },
] };
const cases = [
  ["paid-member-mock-cards", "mock"],
  ["paid-member-empty", "empty"],
  ["paid-member-cards-no-session", "no-session"],
  ["paid-member-cards-failed", "fail"],
];
const viewports = [["desktop", { width: 1366, height: 850 }], ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }]];
(async () => {
  await sleep(800);
  const browser = await puppeteer.launch({ executablePath: exe, headless: "new", args: ["--no-sandbox"] });
  const out = [];
  for (const [vn, vp] of viewports) for (const [cn, mode] of cases) {
    const page = await browser.newPage();
    await page.setViewport(vp);
    const writes = [], authCalls = [];
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const u = req.url();
      if (u.startsWith("https://auth.cloverkingdom.net/")) {
        const path = new URL(u).pathname;
        authCalls.push(req.method() + " " + path);
        if (req.method() !== "GET" && req.method() !== "OPTIONS") writes.push(req.method() + " " + u);
        const cors = { "Access-Control-Allow-Origin": "http://127.0.0.1:" + PORT, "Access-Control-Allow-Credentials": "true" };
        if (path === "/api/cards/me" && mode === "fail") return req.abort();
        let body = {}, status = 200;
        if (path === "/api/me") body = { signedIn: true, membershipPaid: true };
        else if (path === "/api/ess/me") body = { signedIn: true, held_ess: 0, seat_essence: 12, power: 12, tier: "Sprout", hasRow: false, ledgerGenerated: null, entries: [] };
        else if (path === "/api/cards/me") {
          if (mode === "no-session") { body = { signedIn: false }; status = 401; }
          else if (mode === "empty") body = { signedIn: true, scope: "item_and_place", tableReady: true, counts: { total: 0, items: 0, places: 0 }, cards: [] };
          else body = mockCards;
        }
        else if (path === "/api/calendar/posts") body = { ok: true, posts: [] };
        else if (path === "/api/offers") body = { ok: true, offers: [] };
        return req.respond({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
      }
      if (!u.startsWith("http://127.0.0.1")) return req.abort();
      req.continue();
    });
    await page.goto("http://127.0.0.1:" + PORT + "/dragon/", { waitUntil: "domcontentloaded" }).catch(() => {});
    await sleep(900);
    const info = await page.evaluate(() => {
      const room = document.getElementById("dg-room");
      const panel = document.getElementById("dg-kingdom-cards");
      return { roomShown: room ? !room.hidden : null,
        title: (document.getElementById("dg-cards-title") || {}).textContent || null,
        subtitle: panel ? panel.querySelector(".dg-note").textContent : null,
        counts: [...document.querySelectorAll("#dg-cards-counts .dg-wallet")].map((c) => c.querySelector(".dg-wallet-label").textContent + "=" + c.querySelector(".dg-wallet-value").textContent),
        cards: [...document.querySelectorAll("#dg-cards-list .dg-card")].map((c) => c.textContent),
        listText: (document.getElementById("dg-cards-list") || {}).textContent || null,
        controls: panel ? panel.querySelectorAll("button, a, input, form").length : null,
        overflow: document.documentElement.scrollWidth > window.innerWidth };
    });
    let shot = null, panelShot = null;
    if (info.roomShown) {
      await page.evaluate(() => document.getElementById("dg-kingdom-cards").scrollIntoView({ block: "start" }));
      await sleep(200);
      shot = ROOT + "/checks/kingdom-cards-" + vn + "-" + cn + ".png";
      await page.screenshot({ path: shot });
      const h = await page.$("#dg-kingdom-cards");
      panelShot = ROOT + "/checks/kingdom-cards-" + vn + "-" + cn + "-panel.png";
      await h.screenshot({ path: panelShot });
    }
    out.push({ view: vn, case: cn, cardsMock: mode, mockedTestData: true, writes, authCalls, ...info, screenshot: shot, panelScreenshot: panelShot });
    await page.close();
  }
  await browser.close();
  srv.kill();
  fs.writeFileSync(ROOT + "/checks/kingdom-cards-results.json", JSON.stringify(out, null, 2));
  for (const o of out) console.log([o.view, o.case, "room=" + o.roomShown, "title=" + o.title, JSON.stringify(o.counts), "cards=" + o.cards.length,
    "list=" + JSON.stringify(o.listText), "controls=" + o.controls, "overflow=" + o.overflow, "writes=" + o.writes.length].join(" | "));
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
