/* 2026-12-23 (owner): a Guest never leaves the first Webverse room. On every other page of the site, a visitor who is not a paid
   Member is sent back to the Webverse door at /. A paid Member (or the owner) stays. A person who is logged in but not a paid Member
   (Saint Chevalier 2026-12-24 3:09 AM CT) is logged in, not a Guest, and is held in the first room by this same lock. If the login service cannot be reached, the
   visitor is treated as a Guest. The query string is kept only for a billing return. */
(function () {
  var AUTH = "https://auth.cloverkingdom.net";
  function back() {
    var q = location.search || "";
    location.replace("/" + (/[?&]billing=/.test(q) ? q : ""));
  }
  function paid(me) {
    return !!(me && me.signedIn && (me.isOwner || me.membershipPaid || me.webverse || me.mode === "member"));
  }
  try {
    fetch(AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (me) { if (!paid(me)) back(); else document.documentElement.removeAttribute("data-guest-check"); })
      .catch(back);
  } catch (_) { back(); }
})();
