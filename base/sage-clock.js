/* THE HALL CLOCKS: a brass-and-slate analog wall clock and, side by side with it, a digital wall clock (numbers only), above Sage's chalkboard (the Writing Wall,
   wall angle 0), so the time is always on the wall. Analog on the viewer's left, digital on the viewer's right, same centre height, the pair centred over the board.
   Burnished brass bezel with a rolled rim on a dark slate mounting plinth (its back face is sunk into the curved stone, so it sits flush with no gap),
   a charcoal-emerald dial with ivory-gold Roman numerals, a 60-tick minute track, and three layered hands (ivory hour, gold minute, fine second with an emerald tip)
   on a brass cap. It runs on the visitor's own local clock, every frame it is on screen (three.js skips onBeforeRender for off-screen meshes), no network.
   Face space: +Y is 12, +X is 3 (the group faces the room, so +X is the viewer's right); hands turn clockwise (see sage-clock-math.js).
   Both clocks read ONE Date per frame, so they always show the same time.
   Hook (read-only by default): window.sageClock = { getTime() -> the Date being shown, setTime(date | null) pin a time for testing (null = live again), live(), state() }. */
import * as THREE from "./vendor/three.module.min.js";
import { CLOCK, handAngles, pivotRotationZ, wallPose, digitalParts, digitalKey } from "./sage-clock-math.js?v=2";

const GOLD = "#e3c27a", GOLD_D = "#b8923f", IVORY = "#f3ead2", EMER = "#34d3a0";
const hn = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const SERIF = "Georgia, 'Times New Roman', serif";
const ROMAN = ["XII", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];

/* the dial: drawn in a square canvas covering the dial circle, 12 at the top (canvas up = +Y, canvas right = +X) */
function dialTex(S) {
  const c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), r = S / 2, k = S / 1024;
  const bg = g.createRadialGradient(r, r * 0.92, S * 0.04, r, r, r);
  bg.addColorStop(0, "#1c2b25"); bg.addColorStop(0.6, "#121d19"); bg.addColorStop(1, "#0a110f");
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 1100; i++) { g.fillStyle = hn(i * 1.7) > 0.5 ? "rgba(190,230,215," + (0.02 + hn(i * 4.1) * 0.05).toFixed(3) + ")" : "rgba(0,0,0," + (0.15 + hn(i * 2.3) * 0.2).toFixed(2) + ")"; g.fillRect(hn(i * 3.3) * S, hn(i * 5.9) * S, (1 + hn(i * 7.7) * 2) * k, (1 + hn(i * 9.1) * 2) * k); }
  const ring = (rad, col, w) => { g.strokeStyle = col; g.lineWidth = w * k; g.beginPath(); g.arc(r, r, rad * k, 0, 6.2832); g.stroke(); };
  ring(488, "rgba(52,211,160,0.9)", 5);          /* emerald inlay just inside the bezel */
  ring(474, "rgba(214,176,92,0.9)", 3);
  ring(372, "rgba(214,176,92,0.55)", 2);         /* inner edge of the minute track */
  for (let i = 0; i < 60; i++) {                 /* 60-tick minute track, hour ticks bolder */
    const a = (i / 60) * 6.2832, big = i % 5 === 0, q = i % 15 === 0, r1 = 470 * k, r0 = (big ? (q ? 412 : 424) : 446) * k;
    g.strokeStyle = big ? GOLD : "rgba(227,194,122,0.7)"; g.lineWidth = (q ? 11 : big ? 7 : 3) * k; g.lineCap = "butt";
    g.beginPath(); g.moveTo(r + Math.sin(a) * r0, r - Math.cos(a) * r0); g.lineTo(r + Math.sin(a) * r1, r - Math.cos(a) * r1); g.stroke();
  }
  g.textAlign = "center"; g.textBaseline = "middle";
  ROMAN.forEach((t, i) => {                      /* upright Roman numerals so they read from across the hall; 12/3/6/9 larger and bolder */
    const a = (i / 12) * 6.2832, q = i % 3 === 0, px = (q ? 118 : 92) * k, rad = (q ? 310 : 316) * k;
    g.font = "700 " + px + "px " + SERIF; const x = r + Math.sin(a) * rad, y = r - Math.cos(a) * rad + px * 0.03;
    g.fillStyle = "rgba(0,0,0,0.7)"; g.fillText(t, x + 3 * k, y + 4 * k);
    g.fillStyle = q ? IVORY : GOLD; g.fillText(t, x, y);
  });
  g.fillStyle = EMER; g.save(); g.translate(r, r + 128 * k); g.rotate(Math.PI / 4); g.fillRect(-9 * k, -9 * k, 18 * k, 18 * k); g.strokeStyle = GOLD; g.lineWidth = 2.5 * k; g.strokeRect(-15 * k, -15 * k, 30 * k, 30 * k); g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function handShape(pts) { const s = new THREE.Shape(); pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1]))); s.closePath(); return s; }

export function makeClock(opts = {}) {
  const R = opts.R || 5.6, LITE = !!opts.lite, { CY, R_OUT, R_PLINTH, R_DIAL } = CLOCK;
  const root = new THREE.Group(); root.name = "HallClocks";
  const group = new THREE.Group(); group.name = "HallClockAnalog"; root.add(group);
  const seg = LITE ? 40 : 96;
  /* --- slate plinth: back face 6 cm behind its front face; the wall is 4.5 cm behind the group origin at the middle and 2.3 cm at the rim, so it is buried everywhere --- */
  const slate = new THREE.MeshStandardMaterial({ color: 0x141e1a, roughness: 0.6, metalness: 0.3, emissive: 0x050b09 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.32, metalness: 0.7, emissive: 0x3a280a, emissiveIntensity: 1, side: THREE.DoubleSide });
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(R_PLINTH, R_PLINTH, 0.06, seg), slate); plinth.rotation.x = Math.PI / 2; plinth.position.set(0, CY, -0.03); plinth.name = "ClockPlinth"; group.add(plinth);
  const plRing = new THREE.Mesh(new THREE.TorusGeometry(R_PLINTH - 0.004, 0.008, 8, seg), brass); plRing.position.set(0, CY, 0); plRing.name = "ClockPlinthRing"; group.add(plRing);
  /* --- brass bezel: a lathe profile (radius, depth) with a rolled rim; the inner wall drops to the dial --- */
  const prof = [[0.405, 0.0], [0.405, 0.052], [0.418, 0.066], [0.44, 0.074], [0.468, 0.07], [0.49, 0.056], [0.5, 0.03], [0.5, 0.0]].map((p) => new THREE.Vector2(p[0], p[1]));
  const bezel = new THREE.Mesh(new THREE.LatheGeometry(prof, seg), brass); bezel.rotation.x = Math.PI / 2; bezel.position.set(0, CY, 0); bezel.name = "ClockBezel"; group.add(bezel);
  /* --- dial --- */
  const tex = dialTex(LITE ? 512 : 1024);
  const dialMat = LITE ? new THREE.MeshBasicMaterial({ map: tex, color: 0xd8d8d8 })
    : new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.62, roughness: 0.75, metalness: 0.05 });
  const dial = new THREE.Mesh(new THREE.CircleGeometry(R_DIAL, seg), dialMat); dial.position.set(0, CY, 0.014); dial.name = "ClockDial"; group.add(dial);
  /* --- hands: flat blades on pivots, layered 8 mm apart in z so they never share a plane (hour 20 mm, minute 28 mm, second 36 mm off the dial plane) --- */
  const hm = (col, em, ei) => new THREE.MeshStandardMaterial({ color: col, roughness: 0.38, metalness: 0.6, emissive: em, emissiveIntensity: ei, side: THREE.DoubleSide });
  const blade = (pts, z, mat, name) => { const m = new THREE.Mesh(new THREE.ExtrudeGeometry(handShape(pts), { depth: 0.004, bevelEnabled: false }), mat); m.position.z = z; m.name = name; m.frustumCulled = false; return m; };
  const pivot = (name) => { const p = new THREE.Group(); p.name = name; p.position.set(0, CY, 0); group.add(p); return p; };
  const hourP = pivot("ClockHourHand"), minP = pivot("ClockMinuteHand"), secP = pivot("ClockSecondHand");
  const hourM = blade([[-0.012, -0.075], [0.012, -0.075], [0.02, -0.01], [0.03, 0.1], [0, 0.255], [-0.03, 0.1], [-0.02, -0.01]], 0.02, hm(0xf1e6c4, 0x6b5f3e, 0.55), "HourBlade");
  const minM = blade([[-0.008, -0.09], [0.008, -0.09], [0.012, -0.01], [0.006, 0.3], [0, 0.375], [-0.006, 0.3], [-0.012, -0.01]], 0.028, hm(0xe3c27a, 0x5a420f, 0.6), "MinuteBlade");
  const secM = blade([[-0.0035, -0.12], [0.0035, -0.12], [0.004, 0.3], [-0.004, 0.3]], 0.036, hm(0xd9b25a, 0x4a3408, 0.6), "SecondBlade");
  const secTip = blade([[-0.004, 0.3], [0.004, 0.3], [0.0025, 0.39], [-0.0025, 0.39]], 0.036, new THREE.MeshBasicMaterial({ color: 0x2fe0a8, toneMapped: false, side: THREE.DoubleSide }), "SecondTip");
  const secTail = new THREE.Mesh(new THREE.CircleGeometry(0.014, 20), secM.material); secTail.position.set(0, -0.105, 0.0405); secTail.name = "SecondCounterweight"; secTail.frustumCulled = false;
  hourP.add(hourM); minP.add(minM); secP.add(secM, secTip, secTail);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 12, 0, 6.2832, 0, Math.PI / 2), brass); cap.rotation.x = Math.PI / 2; cap.position.set(0, CY, 0.044); cap.name = "ClockCap"; group.add(cap);
  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), new THREE.MeshStandardMaterial({ color: 0x2fe0a8, emissive: 0x16c58a, emissiveIntensity: 1.2 })); pin.position.set(0, CY, 0.072); pin.name = "ClockPin"; group.add(pin);
  /* the wall radius at the group: centre of the group sits 4.5 cm in front of the stone at the middle; faces the room like the board */
  const RW = R - 0.045;
  const poseA = wallPose(CLOCK.S_ANALOG, RW); group.position.set(poseA.x, 0, poseA.z); group.rotation.y = poseA.ry; group.scale.setScalar(CLOCK.SCALE);
  root.position.set(0, 0, RW); root.rotation.y = Math.PI;

  /* --- DIGITAL CLOCK, viewer's right: slate backing sunk into the stone, brass frame with a rolled lip, emerald inlay, charcoal-emerald screen with big glowing numbers --- */
  const dg = new THREE.Group(); dg.name = "HallClockDigital"; root.add(dg);
  const poseD = wallPose(CLOCK.S_DIGITAL, RW); dg.position.set(poseD.x, 0, poseD.z); dg.rotation.y = poseD.ry;
  const DW = CLOCK.DIG_W, DH = CLOCK.DIG_H, FW = CLOCK.DIG_FW, FH = CLOCK.DIG_FH, BD = 0.07;
  const dback = new THREE.Mesh(new THREE.BoxGeometry(DW, DH, 0.08), slate); dback.position.set(0, CY, -0.04); dback.name = "DigitalBacking"; dg.add(dback);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(DW - 0.012, DH - 0.012, 0.012), brass); trim.position.set(0, CY, 0.002); trim.name = "DigitalBackingTrim"; dg.add(trim);
  const dboard = new THREE.Mesh(new THREE.BoxGeometry(DW - 0.03, DH - 0.03, 0.012), slate); dboard.position.set(0, CY, 0.008); dboard.name = "DigitalBackingFace"; dg.add(dboard);
  const dbar = (w, h, x, y, name) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, BD), brass); m.position.set(x, CY + y, BD / 2); m.name = name; dg.add(m); return m; };
  dbar(FW, BD, 0, FH / 2 - BD / 2, "DigitalFrameTop"); dbar(FW, BD, 0, -(FH / 2 - BD / 2), "DigitalFrameBottom");
  dbar(BD, FH - 2 * BD, -(FW / 2 - BD / 2), 0, "DigitalFrameLeft"); dbar(BD, FH - 2 * BD, FW / 2 - BD / 2, 0, "DigitalFrameRight");
  const SW = FW - 2 * BD + 0.01, SH = FH - 2 * BD + 0.01;          /* screen tucks 5 mm under the frame so no edge shares a plane */
  const inlay = new THREE.MeshBasicMaterial({ color: 0x2fe0a8, toneMapped: false });
  const il = (w, h, x, y) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.006), inlay); m.position.set(x, CY + y, 0.03); dg.add(m); };
  const IN = 0.01;
  il(SW, IN, 0, SH / 2 - IN / 2); il(SW, IN, 0, -(SH / 2 - IN / 2)); il(IN, SH - 2 * IN, -(SW / 2 - IN / 2), 0); il(IN, SH - 2 * IN, SW / 2 - IN / 2, 0);
  const dcvs = document.createElement("canvas"); dcvs.width = LITE ? 768 : 1280; dcvs.height = Math.round(dcvs.width * SH / SW);
  const dtex = new THREE.CanvasTexture(dcvs); dtex.colorSpace = THREE.SRGBColorSpace; dtex.anisotropy = 8;
  const dmat = LITE ? new THREE.MeshBasicMaterial({ map: dtex, color: 0xe0e0e0 })
    : new THREE.MeshStandardMaterial({ map: dtex, emissiveMap: dtex, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.7, metalness: 0.05 });
  const dscreen = new THREE.Mesh(new THREE.PlaneGeometry(SW - 2 * IN, SH - 2 * IN), dmat); dscreen.position.set(0, CY, 0.034); dscreen.name = "DigitalScreen"; dg.add(dscreen);
  const D = { key: "", parts: digitalParts(new Date()) };
  const drawDigital = (d) => {
    const P = digitalParts(d); D.parts = P; D.key = digitalKey(d);
    const g = dcvs.getContext("2d"), w = dcvs.width, h = dcvs.height, k = w / 1280;
    const bg = g.createRadialGradient(w * 0.45, h * 0.45, 10, w * 0.5, h * 0.5, w * 0.6);
    bg.addColorStop(0, "#1c2b25"); bg.addColorStop(0.6, "#121d19"); bg.addColorStop(1, "#0a110f"); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { g.fillStyle = hn(i * 1.7) > 0.5 ? "rgba(190,230,215," + (0.02 + hn(i * 4.1) * 0.05).toFixed(3) + ")" : "rgba(0,0,0," + (0.15 + hn(i * 2.3) * 0.2).toFixed(2) + ")"; g.fillRect(hn(i * 3.3) * w, hn(i * 5.9) * h, (1 + hn(i * 7.7) * 2) * k, (1 + hn(i * 9.1) * 2) * k); }
    /* big H:MM, smaller :SS, AM/PM and the short zone stacked at the right */
    const SANS = "Georgia, 'Times New Roman', serif";
    g.textBaseline = "middle"; g.textAlign = "left";
    const big = "700 " + Math.round(300 * k) + "px " + SANS, small = "700 " + Math.round(150 * k) + "px " + SANS, side = "700 " + Math.round(96 * k) + "px " + SANS;
    const hm = P.hour + ":" + P.minute, ss = ":" + P.second;
    g.font = big; const wHM = g.measureText(hm).width; g.font = small; const wSS = g.measureText(ss).width; g.font = side; const wSide = Math.max(g.measureText(P.ampm).width, g.measureText(P.tz || "").width);
    const gap1 = 18 * k, gap2 = 44 * k, total = wHM + gap1 + wSS + gap2 + wSide;
    let x = (w - total) / 2; const yMid = h * 0.52;
    const glow = (txt, xx, yy, font, col) => { g.font = font; g.save(); g.shadowColor = "rgba(255,214,130,0.55)"; g.shadowBlur = 26 * k; g.fillStyle = col; g.fillText(txt, xx, yy); g.restore(); g.fillStyle = col; g.fillText(txt, xx, yy); };
    glow(hm, x, yMid, big, IVORY); x += wHM + gap1;
    glow(ss, x, yMid + 62 * k, small, GOLD); x += wSS + gap2;
    g.font = side; g.fillStyle = EMER; g.fillText(P.ampm, x, yMid - 62 * k);
    if (P.tz) { g.fillStyle = "rgba(227,194,122,0.85)"; g.font = "600 " + Math.round(70 * k) + "px " + SANS; g.fillText(P.tz, x, yMid + 52 * k); }
    dtex.needsUpdate = true;
  };

  /* --- live time: pinned only when a test sets it; refreshed once per frame by whichever hand draws first --- */
  const S = { pin: null, shown: new Date(), frame: -1, ang: handAngles(new Date()) };
  const now = () => (S.pin ? new Date(S.pin.getTime()) : new Date());
  const tick = (rend) => {
    const f = rend && rend.info ? rend.info.render.frame : -2; if (f === S.frame && f !== -2) return; S.frame = f;
    S.shown = now(); S.ang = handAngles(S.shown);
    if (digitalKey(S.shown) !== D.key) drawDigital(S.shown);
    hourP.rotation.z = pivotRotationZ(S.ang.hour); minP.rotation.z = pivotRotationZ(S.ang.minute); secP.rotation.z = pivotRotationZ(S.ang.second);
    group.updateMatrixWorld(true);
  };
  /* onBeforeRender runs before a mesh's model-view matrix is built, so hands drawn first still get this frame's angles; and it only runs on screen */
  [hourM, minM, secM, secTip, secTail, dial, dscreen].forEach((m) => { m.onBeforeRender = (rend) => tick(rend); });
  drawDigital(S.shown); tick();
  const api = {
    group: root, analog: group, digital: dg, centerY: CY, radius: R_OUT,
    getTime: () => new Date(S.shown.getTime()),
    setTime(d) { S.pin = d == null ? null : new Date(d instanceof Date ? d.getTime() : d); if (S.pin && isNaN(S.pin.getTime())) S.pin = null; tick(); return api.getTime(); },
    live: () => !S.pin,
    state: () => ({ live: !S.pin, hour: S.ang.hour, minute: S.ang.minute, second: S.ang.second, time: S.shown.toString(), digital: D.parts.text, digitalParts: Object.assign({}, D.parts), rot: [hourP.rotation.z, minP.rotation.z, secP.rotation.z] })
  };
  root.userData.api = api;
  try { window.sageClock = api; window.__CKW_CLOCK = { state: api.state }; } catch (_) {}
  return api;
}
