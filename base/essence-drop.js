(function () {
  var btn = document.getElementById("essence-tracks-btn");
  var drop = document.getElementById("essence-drop");
  var logout = document.getElementById("logout-btn");
  var count = document.getElementById("essence-count");
  if (!btn || !drop) return;

  /* Top-bar Essence count (2026-12-25, Saint Chevalier): chat turns are never mixed with real ESS.
     - Signed-out Guest: ephemeral session Essence (this visit's chat-turn Essence, window.CKW_ESSENCE.turns from base.js).
       It builds during the visit and is gone when the page is refreshed or closed, on purpose.
     - Signed-in user or Member: their real tracked ESS balance from GET /api/ess/me (held_ess), honestly 0 until
       earned or issued. Chat turns / session activity stay separate (study vessel, Sage's essence lines).
     Until the login check answers, the count stays 0 so a signed-in person never flashes Guest turns. */
  var AUTH = "https://auth.cloverkingdom.net";
  var state = "unknown"; /* unknown | guest | signed */
  var guestTurns = 0;
  var realEss = 0;
  var essSeq = 0;

  function whole(v) { return (typeof v === "number" && isFinite(v)) ? Math.max(0, Math.floor(v)) : 0; }

  function syncCount(n) {
    if (!count) return;
    var v = whole(n);
    if (count.textContent !== String(v)) count.textContent = String(v);
  }

  function render() {
    if (state === "guest") {
      syncCount(guestTurns);
      if (count) { count.dataset.essenceKind = "session"; count.title = "Session Essence for this visit only. It resets when you leave."; }
    } else if (state === "signed") {
      syncCount(realEss);
      if (count) { count.dataset.essenceKind = "ess"; count.title = "Your real ESS balance."; }
    } else {
      syncCount(0);
    }
  }

  function readGuestTurns() {
    var e = window.CKW_ESSENCE;
    guestTurns = e ? whole(e.turns) : 0;
  }

  function loadRealEss() {
    var seq = ++essSeq;
    realEss = 0; /* honest default until the real balance arrives */
    render();
    try {
      fetch(AUTH + "/api/ess/me", { credentials: "include", cache: "no-store" })
        .then(function (r) { if (r.status !== 200) throw new Error("status " + r.status); return r.json(); })
        .then(function (d) { if (seq !== essSeq || state !== "signed") return; realEss = whole(d && d.held_ess); render(); })
        .catch(function () { if (seq !== essSeq || state !== "signed") return; realEss = 0; render(); });
    } catch (err) { realEss = 0; render(); }
  }

  window.addEventListener("ckw:essence", function (ev) {
    var d = ev && ev.detail;
    guestTurns = d ? whole(d.turns) : 0;
    if (state === "guest") render(); /* signed-in: chat turns never change the real ESS count */
  });

  window.addEventListener("ckw:me", function (ev) {
    var me = ev && ev.detail;
    if (me && me.signedIn) {
      state = "signed";
      loadRealEss();
    } else {
      state = "guest";
      essSeq++;
      readGuestTurns();
      render();
    }
  });

  readGuestTurns();
  render();

  /* Movement speed slider (2026-12-11, Saint Chevalier): 1x / 2x / 3x / 4x, saved in this browser under "ckw-move-speed".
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
