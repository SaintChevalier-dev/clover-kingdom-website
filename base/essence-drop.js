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

  /* Movement speed slider (2026-12-11, Jacob): 1x / 2x / 3x / 4x, saved in this browser under "ckw-move-speed".
     walk.js reads window.CKW_MOVE_SPEED and listens for "ckw:movespeed". */
  var SPEED_KEY = "ckw-move-speed";
  var speed = document.getElementById("move-speed-range");
  var speedOut = document.getElementById("move-speed-value");
  function cleanSpeed(v) {
    v = Math.round(Number(v));
    return (isFinite(v) && v >= 1 && v <= 4) ? v : 1;
  }
  function applySpeed(v, save) {
    v = cleanSpeed(v);
    window.CKW_MOVE_SPEED = v;
    if (speed && speed.value !== String(v)) speed.value = String(v);
    if (speed) speed.setAttribute("aria-valuetext", v + "x");
    if (speedOut) speedOut.textContent = v + "x";
    if (save) { try { localStorage.setItem(SPEED_KEY, String(v)); } catch (err) { /* storage blocked: keep it for this visit */ } }
    try { window.dispatchEvent(new CustomEvent("ckw:movespeed", { detail: { mul: v } })); } catch (err) { /* old browser */ }
  }
  var saved = 1;
  try { saved = localStorage.getItem(SPEED_KEY); } catch (err) { saved = 1; }
  applySpeed(saved == null ? 1 : saved, false);
  if (speed) {
    speed.addEventListener("input", function () { applySpeed(speed.value, true); });
    speed.addEventListener("change", function () { applySpeed(speed.value, true); });
    /* let go of focus after a drag or tap so W A S D / arrows walk again right away */
    speed.addEventListener("pointerup", function () { speed.blur(); });
    speed.addEventListener("keyup", function (e) { if (e.key === "Enter" || e.key === "Tab") speed.blur(); });
  }

  function closeDrop() {
    drop.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if (logout) logout.hidden = true;
  }

  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    var open = drop.hidden;
    drop.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (logout) logout.hidden = !(open && logout.dataset.signedin === "1");
  });
  document.addEventListener("click", function (e) {
    if (e && e.target && drop.contains(e.target)) return;
    closeDrop();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || drop.hidden) return;
    closeDrop();
    if (drop.contains(document.activeElement)) document.activeElement.blur();
    btn.focus();
  });
  drop.addEventListener("click", function (e) { e.stopPropagation(); });

  /* Controls (2026-12-11, Jacob): a view-only list of the current control scheme inside Essence Tracks.
     It only shows or hides the list written in index.html; nothing here changes or rebinds a control. */
  var controlsBtn = document.getElementById("controls-btn");
  var controlsView = document.getElementById("controls-view");
  if (controlsBtn && controlsView) {
    controlsBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var show = controlsView.hidden;
      controlsView.hidden = !show;
      controlsBtn.setAttribute("aria-expanded", show ? "true" : "false");
    });
  }
})();
