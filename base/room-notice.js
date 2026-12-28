/* Room notice on the Webverse hall (2026-12-25). When a members-only room sends a visitor back to /, it adds
   ?roomNotice=<room>. This shows the notice once, then removes the query from the address bar. */
(function () {
  "use strict";
  var NOTICES = {
    valhalla: "Valhalla's roadmap room is for Members, Moderators and Admins. You were brought back to the Webverse hall.",
    dragon: "DRAGON's room is for Members, Moderators and Admins. You were brought back to the Webverse hall."
  };
  var room = null;
  try { room = new URLSearchParams(location.search).get("roomNotice"); } catch (_) {}
  if (!room || !NOTICES[room]) return;
  try { sessionStorage.removeItem("ckw.roomNotice"); } catch (_) {}
  function show() {
    var css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/base/room-notice.css?v=1";
    document.head.appendChild(css);
    var box = document.createElement("p");
    box.id = "ckw-room-notice";
    box.setAttribute("role", "status");
    box.textContent = NOTICES[room];
    document.body.appendChild(box);
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.addEventListener("click", function () { box.remove(); });
    box.appendChild(close);
    try {
      var u = new URL(location.href);
      u.searchParams.delete("roomNotice");
      history.replaceState(null, "", u.pathname + (u.search || "") + u.hash);
    } catch (_) {}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show);
  else show();
})();
