/* Valhalla room gate (Room 2, members only). Same login check as base/guest-stay.js (/api/me on the login service),
   with the five-tier ranks: Member, Moderator and Admin enter. A Guest, or a person logged in but not a paid Member,
   is sent back to the Webverse hall at / with a clear notice. If the login service cannot be reached, the visitor is
   treated as a Guest. The room stays hidden until the session is confirmed. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var KEY = "ckw.roomNotice";
  var TEXT = "Valhalla's roadmap room is for Members, Moderators and Admins. You were brought back to the Webverse hall.";
  function back() {
    try { sessionStorage.setItem(KEY, TEXT); } catch (_) {}
    location.replace("/?roomNotice=valhalla");
  }
  function decide(me) {
    var R = window.CKWValhallaRoom;
    return R ? R.accessDecision(me) : { allowed: false };
  }
  function open(tier) {
    document.documentElement.setAttribute("data-valhalla-gate", "open");
    document.documentElement.setAttribute("data-valhalla-tier", tier || "Member");
    var room = document.getElementById("vh-room");
    if (room) room.hidden = false;
    try { document.dispatchEvent(new CustomEvent("ckw:valhalla-open", { detail: { tier: tier } })); } catch (_) {}
  }
  function run() {
    try {
      fetch(AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" })
        .then(function (r) { return r.json().catch(function () { return null; }); })
        .then(function (me) { var d = decide(me); if (d.allowed) open(d.tier); else back(); })
        .catch(back);
    } catch (_) { back(); }
  }
  // roadmap.js loads at the end of the body; wait for it before deciding.
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
