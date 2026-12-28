const puppeteer = require("/workspace/ckw-track1-verify/node_modules/puppeteer-core");
const fs = require("fs");
const { spawn } = require("child_process");
const ROOT = "/workspace/dragon-room-member-access-2026-12-27";
const PORT = 18766;
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
// Mocked login answers only. Nothing reaches the real login service.
const cases = [
  ["guest", { signedIn: false, guest: true }, "ok"],
  ["logged-in-unpaid", { signedIn: true }, "ok"],
  ["paid-member", { signedIn: true, membershipPaid: true }, "ok"],
  ["moderator", { signedIn: true, staff: "moderator" }, "ok"],
  ["admin", { signedIn: true, staff: "admin", tier: "admin" }, "ok"],
  ["owner", { signedIn: true, isOwner: true }, "ok"],
  ["paid-member-ess-no-session", { signedIn: true, membershipPaid: true }, "no-session"],
  ["paid-member-ess-failed", { signedIn: true, membershipPaid: true }, "fail"],
];
const viewports = [["desktop", { width: 1366, height: 850 }], ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }]];
(async () => {
  await sleep(800);
  const browser = await puppeteer.launch({ executablePath: exe, headless: "new", args: ["--no-sandbox"] });
  const out = [];
  for (const [vn, vp] of viewports) for (const [cn, me, essMode] of cases) {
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
        if (path === "/api/ess/me" && essMode === "fail") return req.abort();
        let body = {}, status = 200;
        if (path === "/api/me") body = me;
        else if (path === "/api/ess/me") {
          if (essMode === "no-session") { body = { signedIn: false }; status = 401; }
          else body = { signedIn: me.signedIn === true, held_ess: 5, seat_essence: 12, tier: "Sprout", hasRow: true };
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
    const url = page.url();
    const info = await page.evaluate(() => {
      const room = document.getElementById("dg-room");
      const bank = document.getElementById("dg-ess-bank");
      const title = document.getElementById("dg-bank-title");
      const cards = [...document.querySelectorAll("#dg-bank .dg-wallet")].map((c) => ({
        label: c.querySelector(".dg-wallet-label").textContent, value: c.querySelector(".dg-wallet-value").textContent }));
      const controls = bank ? bank.querySelectorAll("button, a, input, form").length : null;
      const r = bank ? bank.getBoundingClientRect() : null;
      return { roomShown: room ? !room.hidden : null,
        bankTitle: title ? title.textContent : null, bankVisible: bank ? !!(bank.offsetWidth || bank.offsetHeight) : null,
        bankCards: cards, bankControls: controls, bankWidth: r ? Math.round(r.width) : null,
        bar: [...document.querySelectorAll("#ckw-room-bar a")].map((a) => a.textContent.trim()),
        overflow: document.documentElement.scrollWidth > window.innerWidth };
    });
    let shot = null, bankShot = null;
    if (info.roomShown) {
      await page.evaluate(() => document.getElementById("dg-ess-bank").scrollIntoView({ block: "center" }));
      await sleep(200);
      shot = ROOT + "/checks/ess-bank-" + vn + "-" + cn + ".png";
      await page.screenshot({ path: shot });
      const h = await page.$("#dg-ess-bank");
      bankShot = ROOT + "/checks/ess-bank-" + vn + "-" + cn + "-panel.png";
      await h.screenshot({ path: bankShot });
    }
    out.push({ view: vn, case: cn, essMock: essMode, landed: url.replace("http://127.0.0.1:" + PORT, ""), writes, authCalls, ...info,
      screenshot: shot, panelScreenshot: bankShot });
    await page.close();
  }
  await browser.close();
  srv.kill();
  fs.writeFileSync(ROOT + "/checks/ess-bank-results.json", JSON.stringify(out, null, 2));
  for (const o of out) console.log([o.view, o.case, o.landed, "room=" + o.roomShown, "bank=" + o.bankTitle, JSON.stringify(o.bankCards),
    "controls=" + o.bankControls, "overflow=" + o.overflow, "writes=" + o.writes.length, "dragonBar=" + o.bar.includes("DRAGON")].join(" | "));
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
