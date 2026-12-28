/* Painter room gate. Members, Moderators, Admins and the owner may enter.
   A Guest, or a person logged in but not a paid Member, is sent back to Sage's hall. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  document.documentElement.setAttribute("data-painter-gate", "wait");
  function back() { location.replace("/"); }
  function allowed(me) {
    if (!me || typeof me !== "object" || !me.signedIn) return false;
    if (me.guestLocked || me.banned) return false;
    var staff = me.staff === "admin" || me.staff === "moderator";
    var tier = me.tier === "admin" || me.tier === "moderator" || me.tier === "member";
    var paid = !!(me.isOwner || me.membershipPaid || me.webverse || me.mode === "member" ||
      (me.capabilities && me.capabilities.memberRooms));
    return !!(staff || tier || paid);
  }
  function open() {
    document.documentElement.setAttribute("data-painter-gate", "open");
  }
  fetch(AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" })
    .then(function (r) { return r.json().catch(function () { return null; }); })
    .then(function (me) { if (allowed(me)) open(); else back(); })
    .catch(back);
})();
