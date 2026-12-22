/* First-load veil safety (2026-12-22). sage-3d.js hides #ckw-yard-label the moment Sage is in the
   room, on GLB fallback, on 2D fallback, and after the 25s safety timeout. This file only covers the
   case where sage-3d.js never boots, so the veil cannot stay up forever. */
(function () {
  var label = document.getElementById("ckw-yard-label");
  if (!label) return;
  setTimeout(function () {
    if (label.hidden) return;
    label.hidden = true;
    label.setAttribute("aria-busy", "false");
  }, 25000);
})();
