/* DRAGON room gate (Room 3, the owner only). Same login check as the Valhalla room (/api/me on the login service),
   but only the owner enters: Admin, Moderator, paid Member, logged-in and Guest are all sent back to the Webverse hall
   at / with a clear notice. If the login service cannot be reached, the visitor is treated as a Guest.
   The room stays hidden until the session is confirmed. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var KEY = "ckw.roomNotice";
  var TEXT = "DRAGON's room is private to the owner. You were brought back to the Webverse hall.";
  function back() {
    try { sessionStorage.setItem(KEY, TEXT); } catch (_) {}
    location.replace("/?roomNotice=dragon");
  }
  function decide(me) {
    var R = window.CKWDragonRoom;
    return R ? R.accessDecision(me) : { allowed: false };
  }
  function open(tier) {
    document.documentElement.setAttribute("data-dragon-gate", "open");
    document.documentElement.setAttribute("data-dragon-tier", tier || "Owner");
    var room = document.getElementById("dg-room");
    if (room) room.hidden = false;
    try { document.dispatchEvent(new CustomEvent("ckw:dragon-open", { detail: { tier: tier } })); } catch (_) {}
  }
  function run() {
    try {
      fetch(AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" })
        .then(function (r) { return r.json().catch(function () { return null; }); })
        .then(function (me) { var d = decide(me); if (d.allowed) open(d.tier); else back(); })
        .catch(back);
    } catch (_) { back(); }
  }
  // dragon.js loads at the end of the body; wait for it before deciding.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
