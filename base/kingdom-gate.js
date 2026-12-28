"use strict";
// The door for Level 2 ("Block from the Kingdom", penalties on the auth Worker). Asks GET /api/gate once, with no cookies and nothing stored.
// If this network has been closed, the page is replaced by one calm message. If the answer is slow, missing or an error, the page is left alone
// (a gate that fails closed would shut every Guest out whenever the Worker hiccups). Honest limit: the pages themselves are static files,
// so this hides them rather than withholding them; every Worker route already refuses a closed network on its own.
(function () {
  var MESSAGE = "You can't enter the Clover Kingdom.";
  var SUB = "This door is closed for you right now.";
  function close() {
    try { if (window.stop) window.stop(); } catch (_) {}
    try {
      var link = document.createElement("link");
      link.rel = "stylesheet"; link.href = "/base/kingdom-gate.css?v=1";
      document.head.appendChild(link);
      var box = document.createElement("main");
      box.className = "ck-gate-closed"; box.setAttribute("role", "alert");
      var h = document.createElement("h1"); h.textContent = MESSAGE;
      var p = document.createElement("p"); p.textContent = SUB;
      box.appendChild(h); box.appendChild(p);
      document.title = "Clover Kingdom";
      document.body.replaceChildren(box);
      document.documentElement.classList.add("ck-gate-on");
    } catch (_) {}
  }
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var timer = ctl ? setTimeout(function () { ctl.abort(); }, 6000) : 0;
  fetch("https://auth.cloverkingdom.net/api/gate", { cache: "no-store", credentials: "omit", signal: ctl ? ctl.signal : undefined })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (j) { if (j && j.blocked === true) close(); })
    .catch(function () {})
    .then(function () { if (timer) clearTimeout(timer); });
  if (typeof module !== "undefined" && module.exports) module.exports = { MESSAGE: MESSAGE, SUB: SUB };
})();
