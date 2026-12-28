
const puppeteer = require("/workspace/ckw-track1-verify/node_modules/puppeteer-core");
const fs = require("fs");
const { spawn } = require("child_process");
const ROOT = "/workspace/dragon-room-member-access-2026-12-27";
const PORT = 18765;
const srv = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], { cwd: ROOT, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => fs.existsSync(p));
const cases = [
  ["guest", { signedIn: false, guest: true }],
  ["logged-in-unpaid", { signedIn: true }],
  ["paid-member", { signedIn: true, membershipPaid: true }],
  ["owner", { signedIn: true, isOwner: true }],
];
const viewports = [["desktop", { width: 1366, height: 850 }], ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }]];
(async () => {
  await sleep(800);
  const browser = await puppeteer.launch({ executablePath: exe, headless: "new", args: ["--no-sandbox"] });
  const out = [];
  for (const [vn, vp] of viewports) for (const [cn, me] of cases) {
    const page = await browser.newPage();
    await page.setViewport(vp);
    const writes = [];
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const u = req.url();
      if (u.startsWith("https://auth.cloverkingdom.net/")) {
        if (req.method() !== "GET" && req.method() !== "OPTIONS") writes.push(req.method() + " " + u);
        const path = new URL(u).pathname;
        let body = {};
        if (path === "/api/me") body = me;
        else if (path === "/api/ess/me") body = { signedIn: me.signedIn === true, held_ess: 0, seat_essence: 0, tier: "Seed", hasRow: false };
        else if (path === "/api/calendar/posts") body = { ok: true, posts: [] };
        else if (path === "/api/offers") body = { ok: true, offers: [] };
        return req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "http://127.0.0.1:18765", "Access-Control-Allow-Credentials": "true" }, body: JSON.stringify(body) });
      }
      if (!u.startsWith("http://127.0.0.1")) return req.abort();
      req.continue();
    });
    await page.goto("http://127.0.0.1:" + PORT + "/dragon/", { waitUntil: "domcontentloaded" }).catch(() => {});
    await sleep(700);
    const url = page.url();
    const info = await page.evaluate(() => {
      const room = document.getElementById("dg-room");
      const bar = [...document.querySelectorAll("#ckw-room-bar a")].map((a) => a.textContent.trim());
      const notice = document.getElementById("ckw-room-notice");
      return { roomShown: room ? !room.hidden : null, gate: document.documentElement.getAttribute("data-dragon-gate"),
        kicker: document.querySelector(".dg-kicker") ? document.querySelector(".dg-kicker").textContent : null,
        wallets: document.getElementById("dg-wallets") ? document.getElementById("dg-wallets").textContent.slice(0, 80) : null,
        bar, notice: notice ? notice.textContent : null, overflow: document.documentElement.scrollWidth > window.innerWidth };
    });
    const shot = ROOT + "/checks/" + vn + "-" + cn + ".png";
    fs.mkdirSync(ROOT + "/checks", { recursive: true });
    await page.screenshot({ path: shot });
    out.push({ view: vn, case: cn, landed: url.replace("http://127.0.0.1:" + PORT, ""), writes, ...info });
    await page.close();
  }
  await browser.close();
  srv.kill();
  fs.writeFileSync(ROOT + "/checks/results.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
