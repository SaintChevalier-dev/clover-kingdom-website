"use strict";
/* Clover Kingdom entrance overlay on the Webverse door (/).
   Shows the playable generative music loading screen (/loading/?embed=1) over the first room.
   It never blocks anyone for long:
   - "Enter Clover Kingdom" (inside the screen, or the button here) fades it away.
   - Esc or Enter also steps in.
   - If nobody interacts, it fades away by itself after a few seconds.
   It is skipped entirely for ?noload=1, for automated / headless browsers (site tests and playtests),
   when the visitor asked for reduced motion, and once it has been entered during this page visit. */
(function () {
  var AUTO_FADE_MS = 9000;
  var FADE_MS = 700;
  var gone = false, overlay = null, fadeTimer = 0, removeTimer = 0;

  function skip() {
    try {
      if (location.pathname !== "/" && location.pathname !== "/index.html") return true;
      if (/[?&]noload=1(?:&|$)/.test(location.search || "")) return true;
      if (navigator.webdriver === true) return true;
      if (/HeadlessChrome|Playwright|Puppeteer|jsdom/i.test(navigator.userAgent || "")) return true;
      if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
      if (window.self !== window.top) return true;
    } catch (_) { return true; }
    return false;
  }

  function enter() {
    if (gone || !overlay) return;
    gone = true;
    clearTimeout(fadeTimer);
    overlay.classList.add("ckw-entrance-leaving");
    overlay.setAttribute("aria-hidden", "true");
    removeTimer = setTimeout(function () {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      document.documentElement.classList.remove("ckw-entrance-on");
    }, FADE_MS);
  }

  function armAutoFade() {
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(enter, AUTO_FADE_MS);
  }

  function build() {
    if (skip() || overlay) return;
    overlay = document.createElement("div");
    overlay.id = "ckw-entrance";
    overlay.className = "ckw-entrance";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "Clover Kingdom entrance");

    var frame = document.createElement("iframe");
    frame.className = "ckw-entrance-frame";
    frame.src = "/loading/?embed=1";
    frame.title = "Clover Kingdom loading screen";
    frame.setAttribute("allow", "autoplay");
    overlay.appendChild(frame);

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ckw-entrance-skip";
    btn.textContent = "Enter Clover Kingdom \u2192";
    btn.addEventListener("click", enter);
    overlay.appendChild(btn);

    document.body.appendChild(overlay);
    document.documentElement.classList.add("ckw-entrance-on");
    armAutoFade();

    // Any interaction with the music screen keeps it up; the idle timer restarts.
    ["pointerdown", "keydown"].forEach(function (ev) {
      overlay.addEventListener(ev, armAutoFade, true);
      frame.addEventListener("load", function () {
        try { frame.contentWindow.addEventListener(ev, armAutoFade, true); } catch (_) {}
      });
    });
  }

  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin) return;
    if (e.data && e.data.type === "ckw-loading-enter") enter();
    else if (e.data && e.data.type === "ckw-loading-active") armAutoFade();
  });

  document.addEventListener("keydown", function (e) {
    if (!overlay || gone) return;
    if (e.key === "Escape") { enter(); return; }
    armAutoFade();
  });

  if (document.body) build();
  else document.addEventListener("DOMContentLoaded", build);
})();
