/* Local in-place movement (2026-12-03). First slice.
   WASD walks a short distance inside the room the visitor is already in.
   Click-drag looks around from the standing point.
   No flying, no wall pass. Travel between rooms stays with Sage chat. */
(function () {
  "use strict";
  var RADIUS = 1.2, SPEED = 1.1, YAW_SENS = 0.004, PITCH_SENS = 0.003;
  var keys = {}, ox = 0, oz = 0, yaw = 0, pitch = 0, base = null, drag = null;
  var canvas = null, last = 0;

  function typing() {
    var el = document.activeElement;
    return el && /^(INPUT|TEXTAREA)$/.test(el.tagName);
  }
  function camera() {
    return window.__CKW_SAGE3D && window.__CKW_SAGE3D.camera ? window.__CKW_SAGE3D.camera : null;
  }
  function capture() {
    var cam = camera();
    if (!cam || base) return;
    base = { x: cam.position.x, y: cam.position.y, z: cam.position.z };
  }
  function apply(dt) {
    var cam = camera();
    if (!cam || !base) return;
    if (!typing()) {
      var dx = 0, dz = 0;
      if (keys.w || keys.arrowup) dz -= 1;
      if (keys.s || keys.arrowdown) dz += 1;
      if (keys.a || keys.arrowleft) dx -= 1;
      if (keys.d || keys.arrowright) dx += 1;
      if (dx || dz) {
        var len = Math.hypot(dx, dz) || 1;
        var step = SPEED * (dt || 0.016);
        var cy = Math.cos(yaw), sy = Math.sin(yaw);
        ox += (dx / len * cy - dz / len * sy) * step;
        oz += (dx / len * sy + dz / len * cy) * step;
        var r = Math.hypot(ox, oz);
        if (r > RADIUS) { ox *= RADIUS / r; oz *= RADIUS / r; }
      }
    }
    cam.position.set(base.x + ox, base.y, base.z + oz);
    var look = { x: base.x + ox + Math.sin(yaw), y: base.y + Math.sin(pitch) * 1.2, z: base.z + oz + Math.cos(yaw) };
    if (cam.lookAt) cam.lookAt(look.x, look.y, look.z);
  }
  function tick(now) {
    requestAnimationFrame(tick);
    var dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now;
    if (!base) capture();
    apply(dt);
  }
  window.addEventListener("keydown", function (e) {
    var k = e.key.toLowerCase();
    if (["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"].indexOf(k) >= 0 && !typing()) {
      keys[k] = true; e.preventDefault();
    }
  });
  window.addEventListener("keyup", function (e) { keys[e.key.toLowerCase()] = false; });
  function onDown(e) {
    if (e.button !== undefined && e.button > 0) return;
    canvas = document.getElementById("ckw-yard-canvas");
    if (!canvas || e.target !== canvas) return;
    drag = { x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch };
  }
  function onMove(e) {
    if (!drag) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    yaw = drag.yaw - dx * YAW_SENS;
    pitch = Math.max(-0.6, Math.min(0.6, drag.pitch - dy * PITCH_SENS));
  }
  function onUp() { drag = null; }
  window.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  requestAnimationFrame(tick);
})();
