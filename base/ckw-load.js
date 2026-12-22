/* First-load veil skip (2026-12-22). sage-3d.js still hides #ckw-yard-label the moment Sage is in the
   room, on GLB fallback, and after the 25s safety timeout. Skip only dismisses the veil early. */
(function () {
  var label = document.getElementById("ckw-yard-label");
  var skip = document.getElementById("ckw-load-skip");
  if (!label || !skip) return;
  function hideVeil() {
    label.hidden = true;
    label.setAttribute("aria-busy", "false");
  }
  skip.addEventListener("click", hideVeil);
  /* If sage-3d.js never boots, do not leave the veil up forever. */
  setTimeout(function () { if (!label.hidden) hideVeil(); }, 25000);
})();
