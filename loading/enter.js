"use strict";
/* Clover Kingdom loading screen: "Enter Clover Kingdom".
   On its own page (/loading/) the link goes to /?noload=1, which opens the Webverse without the entrance overlay.
   When the page is shown inside the entrance overlay on /, it asks the parent page to fade the overlay away instead. */
(function () {
  var link = document.getElementById("enter");
  if (!link) return;
  var embedded = false;
  try { embedded = window.parent !== window; } catch (_) { embedded = true; }
  if (!embedded) return;
  document.documentElement.classList.add("ckw-embedded");
  link.addEventListener("click", function (e) {
    e.preventDefault();
    try { window.parent.postMessage({ type: "ckw-loading-enter" }, location.origin); } catch (_) { location.href = "/?noload=1"; }
  });
})();
