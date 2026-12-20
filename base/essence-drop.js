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

  function pullPublic() {
    fetch("/essence/public-ess.json", { cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function (d) {
        var held = (d && d.supply && typeof d.supply.held === "number") ? d.supply.held : 0;
        syncCount(held);
      })
      .catch(function () { /* keep prior or zero */ });
  }

  // Prefer public ESS supply for the top-bar count. Local turns stay separate.
  pullPublic();
  if (count && !count.textContent.trim()) syncCount(0);

  setTimeout(pullPublic, 50);
  setTimeout(pullPublic, 400);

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
