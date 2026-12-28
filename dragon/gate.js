/* DRAGON room gate (Room 3). Same login check and same member rule as the Valhalla room (/api/me on the login service):
   the owner, Admin, Moderator and paid Member enter. Logged-in unpaid and Guest are sent back to the Webverse hall
   at / with a clear notice. Local draft 2026-12-27; live still owner only until the owner's typed yes. If the login service cannot be reached, the visitor is treated as a Guest.
   The room stays hidden until the session is confirmed. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var KEY = "ckw.roomNotice";
  var TEXT = "DRAGON's room is for Members, Moderators and Admins. You were brought back to the Webverse hall.";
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
