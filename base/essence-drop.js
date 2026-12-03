(function () {
  var btn = document.getElementById("essence-tracks-btn");
  var drop = document.getElementById("essence-drop");
  var logout = document.getElementById("logout-btn");
  var count = document.getElementById("essence-count");
  if (!btn || !drop) return;

  function syncCount(n) {
    if (!count) return;
    var v = (typeof n === "number" && isFinite(n)) ? Math.max(0, Math.floor(n)) : 0;
    if (count.textContent !== String(v)) count.textContent = String(v);
  }

  function pull() {
    if (window.CKW_ESSENCE && typeof window.CKW_ESSENCE.turns === "number") {
      syncCount(window.CKW_ESSENCE.turns);
    }
  }

  // Initial sync from whatever Sage already published
  pull();
  if (count && !count.textContent.trim()) syncCount(0);

  // Keep the button on the same source Sage reads
  window.addEventListener("ckw:essence", function (ev) {
    var d = ev && ev.detail;
    if (d && typeof d.turns === "number") syncCount(d.turns);
  });

  // Close the race if publishEssence already ran before this listener attached
  setTimeout(pull, 50);
  setTimeout(pull, 400);

  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    var open = drop.hidden;
    drop.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (logout) logout.hidden = !(open && logout.dataset.signedin === "1");
  });
  document.addEventListener("click", function () {
    drop.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (logout) logout.hidden = true;
  });
  drop.addEventListener("click", function (e) { e.stopPropagation(); });
})();
