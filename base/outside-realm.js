/* The Outside Realm (2026-12-13, Saint Chevalier green-lit). Step out of the Kingdom hall onto the open Clover Kingdom grounds.
   - The way out: a dark iron-bound door on the hall's left wall (beside the Agentic Calendar), lintel "THE OUTSIDE REALM".
     Click / tap it, or walk into it. Outside, the keep's own door (behind you as you arrive) takes you back in, and so does the
     "Back to the hall" button.
   - Movement: indoors floor-bound; outside, Space (phones: Rise) jumps into Morrowind-style levitation. See walk.js and outside-realm-core.js.
   - Domain Land Plots: one per Kingdom domain, from the static allowlist base/domain-plots.json (no live lookups, nothing invented).
     Each plot shows its state (active build / rented build-rights / idle); click its plot or marker for the panel with the assigned SI/builder.
   - Look: realistic Holy Knight stone and iron, a cool cyberpunk edge (thin cyan light lines and rune crystals), one Halo-like ring in
     the sky, magic kept quiet. Heavy realism, never anime.
   - Private instance: everything here runs in this visitor's own page. Nothing is shared or saved.
   Same renderer, same scene, same render loop as the hall (sage-3d.js): the grounds sit 3 km away, past the hall camera's far plane,
   and the hall sits past the grounds' far plane. Plain module, same-origin only (CSP script-src 'self'). */
import * as THREE from "./vendor/three.module.min.js";
import { buildValhallaShip, SHIP } from "./valhalla-ship.js?v=1";
import { OUTSIDE_ORIGIN as O, REALM_OUTSIDE, REALM_HALL, validatePlots, plotLayout, plotPanelModel, PLOT_SIZE, nearDoor } from "./outside-realm-core.js?v=2";

export const HALL_DOOR_TH = -1.324;     /* hall wall angle (three.js cylinder convention), between the Agentic Calendar (-0.694) and Paragon D (-1.78); Dec 13 moved from -1.41 for even gaps (~0.87 m each side) */
const HALL_R = 5.6, WALK_R = 5.0;      /* the hall wall, and how far out a visitor can walk (walk.js) */
const KEEP_R = 7.5, KEEP_H = 9.5;      /* the hall seen from outside: a round stone keep */
const GROUNDS_R = 80;                  /* how far the grounds reach from the keep */
const FAR_OUT = 720, FOG_OUT = 0.0026, SKY_OUT = 0x8a95a6;

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
function hn(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function noiseFill(g, w, h, base, amp, seed) {
  const img = g.createImageData(w, h), d = img.data;
  for (let i = 0, p = 0; i < w * h; i++, p += 4) { const k = (hn(i * 0.71 + seed) - 0.5) * amp; d[p] = base[0] + k; d[p + 1] = base[1] + k * 1.05; d[p + 2] = base[2] + k * 0.8; d[p + 3] = 255; }
  g.putImageData(img, 0, 0);
}
const grassTex = (n) => canvasTex(n, n, (g, w, h) => {
  noiseFill(g, w, h, [58, 70, 40], 34, 1);
  for (let i = 0; i < w * 3; i++) { const x = hn(i * 3.1) * w, y = hn(i * 5.7) * h, l = 2 + hn(i) * 5; g.strokeStyle = "rgba(" + (80 + hn(i * 2) * 50 | 0) + "," + (96 + hn(i * 4) * 50 | 0) + ",50,0.5)"; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (hn(i * 9) - 0.5) * 2, y - l); g.stroke(); }
});
const paveTex = (n) => canvasTex(n, n, (g, w, h) => {
  g.fillStyle = "#2a2723"; g.fillRect(0, 0, w, h);
  const rows = 4, rh = h / rows, gap = Math.max(1, w / 128); let k = 0;
  for (let r = 0; r < rows; r++) { let x = -(r % 2) * w / 6; while (x < w) { const bw = w / 3 * (0.8 + hn(++k) * 0.4), s = 96 + hn(k * 7) * 36 | 0; g.fillStyle = "rgb(" + (s + 4) + "," + s + "," + (s - 8) + ")"; g.fillRect(x + gap, r * rh + gap, bw - gap * 2, rh - gap * 2); x += bw; } }
});
const stoneTex = (n) => canvasTex(n, n, (g, w, h) => {
  g.fillStyle = "#1c1916"; g.fillRect(0, 0, w, h);
  const rows = 8, rh = h / rows, gap = Math.max(1, w / 200); let k = 0;
  for (let r = 0; r < rows; r++) { let x = -(r % 2) * w / 8; while (x < w) { const bw = w / 4 * (0.8 + hn(++k * 3.7) * 0.45), s = 104 + hn(k * 7.3) * 40 | 0; g.fillStyle = "rgb(" + (s + 8) + "," + (s + 4) + "," + (s - 6) + ")"; g.fillRect(x + gap, r * rh + gap, bw - gap * 2, rh - gap * 2); g.fillStyle = "rgba(0,0,0,0.2)"; g.fillRect(x + gap, r * rh + rh - gap * 3, bw - gap * 2, gap * 2); x += bw; } }
});
const doorTex = (n) => canvasTex(n, n * 2, (g, w, h) => {
  noiseFill(g, w, h, [44, 33, 24], 18, 7);
  g.fillStyle = "rgba(0,0,0,0.35)"; for (let i = 1; i < 5; i++) g.fillRect(i * w / 5 - 1, 0, 2, h);               /* planks */
  g.fillStyle = "#1a1a1c"; for (const y of [0.18, 0.5, 0.82]) g.fillRect(0, y * h, w, h * 0.035);                 /* iron bands */
  g.fillStyle = "rgba(70,230,255,0.85)"; g.fillRect(w * 0.5 - 1, h * 0.06, 2, h * 0.88);                          /* the cyan seam (the realm beyond) */
});
function labelAtlas(lines, w, rowH) {
  const c = document.createElement("canvas"); c.width = w; c.height = rowH * Math.max(1, lines.length);
  const g = c.getContext("2d");
  lines.forEach((ln, i) => {
    const y = i * rowH;
    const gr = g.createLinearGradient(0, y, 0, y + rowH); gr.addColorStop(0, "#23272e"); gr.addColorStop(1, "#14171c");
    g.fillStyle = gr; g.fillRect(0, y, w, rowH);
    g.strokeStyle = "rgba(201,164,76,0.85)"; g.lineWidth = 2; g.strokeRect(3, y + 3, w - 6, rowH - 6);
    g.fillStyle = "#e9e1cc"; g.textAlign = "center"; g.textBaseline = "middle";
    let fs = Math.round(rowH * 0.42); g.font = "600 " + fs + "px Georgia, 'Times New Roman', serif";
    while (g.measureText(ln.title).width > w - 30 && fs > 10) { fs -= 1; g.font = "600 " + fs + "px Georgia, 'Times New Roman', serif"; }
    g.fillText(ln.title, w / 2, y + rowH * 0.4);
    g.font = "500 " + Math.round(rowH * 0.2) + "px system-ui, sans-serif"; g.fillStyle = ln.color || "#9fb3c8";
    g.fillText(ln.sub, w / 2, y + rowH * 0.77);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const STATE_COL = { active: 0xd9b45a, rented: 0x5aa8ff, idle: 0x8c96a3 };
const STATE_CSS = { active: "#e3c272", rented: "#7dbbff", idle: "#a6b0bc" };

function boot() {
  const api = window.__CKW_SAGE3D, walk = window.__CKW_WALK;
  const canvas = document.getElementById("ckw-yard-canvas");
  if (!api || !api.scene || !canvas || window.__CKW_OUTSIDE) return;
  if (!walk || !walk.setRealm) { if ((boot.n = (boot.n || 0) + 1) < 60) setTimeout(boot, 250); return; }
  const scene = api.scene(), camera = api.camera();
  const LITE = !!(api.lite && api.lite());
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const Mat = LITE ? THREE.MeshLambertMaterial : THREE.MeshStandardMaterial;
  const mat = (o) => new Mat(LITE ? (({ roughness, metalness, envMapIntensity, ...r }) => r)(o) : Object.assign({ roughness: 0.95, metalness: 0 }, o));

  /* ================= the door out, in the hall ================= */
  const hallDoor = new THREE.Group(); hallDoor.name = "OutsideRealmDoor";
  {
    const W = 1.15, H = 2.45;
    const frameM = mat({ color: 0x6e665b, roughness: 0.9 });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat({ map: doorTex(LITE ? 64 : 128), color: 0xffffff, roughness: 0.8, emissive: 0x0a1418, emissiveIntensity: 1 }));
    panel.position.set(0, H / 2, 0.03); hallDoor.add(panel);
    const post = new THREE.BoxGeometry(0.14, H + 0.1, 0.16);
    const l = new THREE.Mesh(post, frameM); l.position.set(-W / 2 - 0.06, (H + 0.1) / 2, 0); hallDoor.add(l);
    const r = l.clone(); r.position.x = W / 2 + 0.06; hallDoor.add(r);
    const lint = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, 0.42, 0.18), frameM); lint.position.set(0, H + 0.25, 0); hallDoor.add(lint);
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.38, 0.3), new THREE.MeshBasicMaterial({ map: labelAtlas([{ title: "THE OUTSIDE REALM", sub: "THE KINGDOM GROUNDS", color: "#7fe3f5" }], 512, 110), toneMapped: false }));
    plaque.position.set(0, H + 0.25, 0.095); hallDoor.add(plaque);
    /* daylight under the door: a thin warm-cool strip, no extra light */
    const sill = new THREE.Mesh(new THREE.PlaneGeometry(W, 0.05), new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.8, toneMapped: false }));
    sill.position.set(0, 0.03, 0.04); hallDoor.add(sill);
    const th = HALL_DOOR_TH, R = HALL_R - 0.09;
    hallDoor.position.set(R * Math.sin(th), 0, R * Math.cos(th)); hallDoor.rotation.y = th + Math.PI;
    hallDoor.userData.hit = [panel, plaque, l, r, lint];
    scene.add(hallDoor);
  }
  const hallDoorFoot = { x: WALK_R * Math.sin(HALL_DOOR_TH), z: WALK_R * Math.cos(HALL_DOOR_TH) };

  /* ================= the grounds ================= */
  const out = new THREE.Group(); out.name = "OutsideRealm"; out.position.set(O.x, O.y, O.z); out.visible = false; scene.add(out);
  /* sky: a gradient dome with a low sun, drawn behind everything */
  const sunDir = new THREE.Vector3(-0.55, 0.16, -0.82).normalize();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(620, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { uSun: { value: sunDir } },
    vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 uSun; varying vec3 vD; void main(){ float h = clamp(vD.y, -0.2, 1.0); vec3 zen = vec3(0.10, 0.17, 0.30); vec3 hor = vec3(0.62, 0.60, 0.58); vec3 low = vec3(0.30, 0.31, 0.33); vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.55)) : mix(hor, low, -h * 5.0); float s = max(dot(vD, uSun), 0.0); c += vec3(1.0, 0.72, 0.42) * (pow(s, 6.0) * 0.35 + pow(s, 400.0) * 2.5); gl_FragColor = vec4(c, 1.0); }"
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; out.add(sky);
  /* light: open sky and a low, warm sun (no shadows: phones keep their frame rate) */
  out.add(new THREE.HemisphereLight(0xc8d6ec, 0x3b3424, LITE ? 1.5 : 1.1));
  const sun = new THREE.DirectionalLight(0xffd9ad, LITE ? 1.8 : 2.4); sun.position.copy(sunDir).multiplyScalar(100); out.add(sun); out.add(sun.target);
  /* ground */
  const gT = grassTex(LITE ? 128 : 256); gT.wrapS = gT.wrapT = THREE.RepeatWrapping; gT.repeat.set(220, 220); gT.anisotropy = 4;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), mat({ map: gT, color: 0xb8c0a4, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.name = "Grounds"; out.add(ground);
  const pT = paveTex(LITE ? 128 : 256); pT.wrapS = pT.wrapT = THREE.RepeatWrapping;
  const pT2 = pT.clone(); pT2.wrapS = pT2.wrapT = THREE.RepeatWrapping; pT2.repeat.set(2, 46); pT.repeat.set(10, 10);
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(15, 48), mat({ map: pT, color: 0xd8d2c6 })); plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.015; out.add(plaza);
  const AVE_L = 135;
  const avenue = new THREE.Mesh(new THREE.PlaneGeometry(6, AVE_L), mat({ map: pT2, color: 0xd8d2c6 })); avenue.rotation.x = -Math.PI / 2; avenue.position.set(0, 0.02, -AVE_L / 2 - 6); out.add(avenue);
  /* cyan light lines either side of the avenue (the cyberpunk edge, kept thin) */
  const lineM = new THREE.MeshBasicMaterial({ color: 0x46e6ff, toneMapped: false });
  for (const sx of [-3.05, 3.05]) { const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.06, AVE_L), lineM); ln.rotation.x = -Math.PI / 2; ln.position.set(sx, 0.03, -AVE_L / 2 - 6); out.add(ln); }
  /* the keep: the hall seen from outside */
  const sT = stoneTex(LITE ? 128 : 512); sT.wrapS = sT.wrapT = THREE.RepeatWrapping; sT.repeat.set(10, 3);
  const keep = new THREE.Mesh(new THREE.CylinderGeometry(KEEP_R, KEEP_R * 1.04, KEEP_H, LITE ? 28 : 48, 1, true), mat({ map: sT, color: 0xcfc6b8, side: THREE.DoubleSide }));
  keep.position.y = KEEP_H / 2; out.add(keep);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(KEEP_R + 0.7, 6.5, LITE ? 28 : 48), mat({ color: 0x2c3138, roughness: 0.7, metalness: 0.2 }));
  roof.position.y = KEEP_H + 3.25; out.add(roof);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(KEEP_R * 1.035, 0.07, 6, LITE ? 48 : 96), new THREE.MeshBasicMaterial({ color: 0x46e6ff, toneMapped: false })); ring.rotation.x = Math.PI / 2; ring.position.y = KEEP_H - 0.35; out.add(ring);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.06, 8, 48), new THREE.MeshStandardMaterial({ color: 0xd9b45a, emissive: 0x6a4a10, metalness: 0.9, roughness: 0.3 })); halo.rotation.x = Math.PI / 2; halo.position.y = KEEP_H + 7.6; out.add(halo);
  const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshBasicMaterial({ color: 0x9df3ff, toneMapped: false })); finial.position.y = KEEP_H + 7.6; out.add(finial);
  /* banners either side of the keep door */
  const banM = mat({ color: 0x7a1414, roughness: 0.9, side: THREE.DoubleSide });
  for (const a of [-0.34, 0.34]) { const th = Math.PI + a, b = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3.6), banM); b.position.set((KEEP_R + 0.06) * Math.sin(th), 5.4, (KEEP_R + 0.06) * Math.cos(th)); b.rotation.y = th; out.add(b); }
  /* the keep door (back into the hall): faces down the avenue, toward -z */
  const keepDoor = new THREE.Group(); keepDoor.position.set(0, 0, -KEEP_R - 0.05); keepDoor.rotation.y = Math.PI;
  {
    const W = 1.9, H = 3.3;
    const glowP = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ color: 0xffc27a, toneMapped: false })); glowP.position.set(0, H / 2, 0.02); keepDoor.add(glowP);
    const fm = mat({ color: 0x5f584e });
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.3, H + 0.2, 0.4), fm); l.position.set(-W / 2 - 0.15, (H + 0.2) / 2, 0); keepDoor.add(l);
    const r = l.clone(); r.position.x = W / 2 + 0.15; keepDoor.add(r);
    const lt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.9, 0.5, 0.42), fm); lt.position.set(0, H + 0.3, 0); keepDoor.add(lt);
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.6, 0.36), new THREE.MeshBasicMaterial({ map: labelAtlas([{ title: "THE KINGDOM HALL", sub: "WALK IN TO GO BACK INSIDE", color: "#e3c272" }], 512, 110), toneMapped: false })); pl.position.set(0, H + 0.3, 0.22); keepDoor.add(pl);
    keepDoor.userData.hit = [glowP, pl, l, r, lt];
  }
  out.add(keepDoor);
  const keepDoorFoot = { x: 0, z: -KEEP_R - 0.6 };
  /* lamp posts with rune crystals along the avenue (instanced: 2 draws) */
  {
    const n = 22, postG = new THREE.CylinderGeometry(0.07, 0.1, 3.4, 8), cryG = new THREE.OctahedronGeometry(0.22);
    const posts = new THREE.InstancedMesh(postG, mat({ color: 0x23262b, roughness: 0.5, metalness: 0.7 }), n);
    const crys = new THREE.InstancedMesh(cryG, new THREE.MeshBasicMaterial({ color: 0x8cefff, toneMapped: false }), n);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { const sx = i % 2 ? 3.55 : -3.55, z = -12 - Math.floor(i / 2) * 12; m4.makeTranslation(sx, 1.7, z); posts.setMatrixAt(i, m4); m4.makeTranslation(sx, 3.6, z); crys.setMatrixAt(i, m4); }
    out.add(posts); out.add(crys);
  }
  /* distant mountains (fog does the rest) and one Halo-like ring in the sky */
  {
    const n = LITE ? 22 : 36, g = new THREE.ConeGeometry(1, 1, 9), mm = new THREE.InstancedMesh(g, mat({ color: 0x4a5464, roughness: 1, flatShading: true }), n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + hn(i) * 0.2, d = 470 + hn(i * 3) * 110, h = 28 + hn(i * 5) * 70, w = 110 + hn(i * 7) * 120; e.set(0, hn(i * 11) * 3, 0); q.setFromEuler(e); m4.compose(new THREE.Vector3(Math.sin(a) * d, h / 2 - 2, Math.cos(a) * d), q, new THREE.Vector3(w, h, w)); mm.setMatrixAt(i, m4); }
    out.add(mm);
    const hr = new THREE.Mesh(new THREE.TorusGeometry(230, 2.2, 6, 160), new THREE.MeshBasicMaterial({ color: 0xcfe3ff, transparent: true, opacity: 0.38, fog: false, toneMapped: false, depthWrite: false }));
    hr.position.set(120, 120, -330); hr.rotation.set(1.2, 0.35, 0.2); hr.renderOrder = -9; out.add(hr);
  }

  /* ================= Domain Land Plots ================= */
  let PLOTS = [];
  const plotHit = [];
  const plotGrp = new THREE.Group(); plotGrp.name = "DomainPlots"; out.add(plotGrp);
  function buildPlots(list) {
    PLOTS = list;
    const pos = plotLayout(list.length);
    const slabG = new THREE.BoxGeometry(PLOT_SIZE, 0.08, PLOT_SIZE);
    const lotT = grassTex(LITE ? 64 : 128); lotT.wrapS = lotT.wrapT = THREE.RepeatWrapping; lotT.repeat.set(4, 4);
    const slabM = { active: mat({ map: lotT, color: 0xb8a27a, roughness: 1 }), rented: mat({ map: lotT, color: 0x8fa0b4, roughness: 1 }), idle: mat({ map: lotT, color: 0x8a8f7a, roughness: 1 }) };
    const markG = new THREE.BoxGeometry(0.5, 2.0, 0.5), markM = mat({ color: 0x8a8174, roughness: 0.9 });
    const plaqueG = new THREE.PlaneGeometry(3.0, 0.62);
    const atlas = labelAtlas(list.map((p) => ({ title: p.domain, sub: plotPanelModel(p).state.toUpperCase() + " · " + (p.assignee === "unassigned" ? "UNASSIGNED" : p.assignee.toUpperCase()), color: STATE_CSS[p.state] })), 512, 96);
    list.forEach((p, i) => {
      const at = pos[i], g = new THREE.Group(); g.position.set(at.x, 0, at.z); g.userData.plot = i; plotGrp.add(g);
      const slab = new THREE.Mesh(slabG, slabM[p.state]); slab.position.y = 0.04; g.add(slab);
      const h = PLOT_SIZE / 2, edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-h, 0.16, -h), new THREE.Vector3(h, 0.16, -h), new THREE.Vector3(h, 0.16, h), new THREE.Vector3(-h, 0.16, h)]), new THREE.LineBasicMaterial({ color: STATE_COL[p.state] }));
      g.add(edge);
      /* the marker stands at the plot's avenue edge, its plaque facing the avenue */
      const side = at.x < 0 ? 1 : -1, mk = new THREE.Group(); mk.position.set(side * (h - 0.6), 0, 0); mk.rotation.y = side * Math.PI / 2; g.add(mk);
      const stone = new THREE.Mesh(markG, markM); stone.position.y = 1.0; mk.add(stone);
      const pm = new THREE.MeshBasicMaterial({ map: atlas.clone(), toneMapped: false, side: THREE.DoubleSide });
      pm.map.repeat.set(1, 1 / list.length); pm.map.offset.set(0, 1 - (i + 1) / list.length); pm.map.needsUpdate = true;
      const plaque = new THREE.Mesh(plaqueG, pm); plaque.position.set(0, 2.45, 0); mk.add(plaque);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: STATE_COL[p.state], toneMapped: false })); gem.position.y = 2.95; mk.add(gem);
      if (p.state === "active") {
        /* an active build: a holographic scaffold and a gold beam you can see from anywhere on the grounds */
        const sc = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(5.5, 4.5, 5.5)), new THREE.LineBasicMaterial({ color: 0x5fe9ff, transparent: true, opacity: 0.75 })); sc.position.y = 2.4; g.add(sc);
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0xe8c46a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); beam.position.y = 30; g.add(beam);
      } else if (p.state === "rented") {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.2, 6), markM); pole.position.set(0, 1.6, 0); g.add(pole);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.7), mat({ color: 0x2f6fbf, side: THREE.DoubleSide })); flag.position.set(0.62, 2.8, 0); g.add(flag);
      }
      plotHit.push(slab, stone, plaque);
    });
  }
  /* Valhalla Spaceship (2026-12-29): a capital-cruiser scale ship hovering above the Domain Land Plots, housing the
     3D Valhalla Command Bridge and Map Generator Room (Room 2). */
  let valhallaShip = null;
  try { valhallaShip = buildValhallaShip(THREE, out, { lite: LITE, reduce }); } catch (_) { valhallaShip = null; }

  fetch("/base/domain-plots.json?v=3", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).then((j) => buildPlots(validatePlots(j))).catch(() => buildPlots([]));

  /* ================= walking outside: the edge of the grounds and the keep are solid (below roof height) ================= */
  function solidOut(x, z, alt) {
    let lx = x - O.x, lz = z - O.z, r = Math.hypot(lx, lz);
    if (r > GROUNDS_R) { lx *= GROUNDS_R / r; lz *= GROUNDS_R / r; r = GROUNDS_R; }
    if (alt < KEEP_H + 6.5) { const min = KEEP_R + 0.45; if (r < min) { if (r < 1e-4) { lx = 0; lz = -min; } else { lx *= min / r; lz *= min / r; } } }
    return [O.x + lx, O.z + lz];
  }
  const OUT_HOME = { x: O.x, z: O.z - KEEP_R - 3.2, yaw: 0, pitch: 0.02 };

  /* ================= switching realms ================= */
  const fade = document.createElement("div"); fade.className = "ckw-realm-fade"; fade.setAttribute("aria-hidden", "true"); document.body.appendChild(fade);
  const back = document.createElement("button"); back.type = "button"; back.className = "ckw-realm-back"; back.hidden = true; back.textContent = "Back to the hall";
  back.setAttribute("aria-label", "Back inside the Kingdom hall"); document.body.appendChild(back);
  const toast = document.createElement("div"); toast.className = "ckw-realm-toast"; toast.setAttribute("role", "status"); toast.hidden = true; document.body.appendChild(toast);
  let realm = REALM_HALL, busy = false, armed = true, saved = null, toastT = 0;
  const say = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 3200); };
  function swap(fn) {
    if (busy) return; busy = true;
    if (reduce) { fn(); busy = false; return; }
    fade.classList.add("on");
    setTimeout(() => { try { fn(); } finally { setTimeout(() => { fade.classList.remove("on"); busy = false; }, 120); } }, 360);
  }
  /* Guests stay in the hall (2026-12-22): only a visitor whose rooms are open (window.CKW_MEMBER, set by base.js) can step
     outside. Both ways out, walking into the door and clicking it, come through here. */
  let guestNoteAt = 0;
  function goOutside() {
    if (window.CKW_MEMBER !== true) {
      if (realm === REALM_HALL) { const now = Date.now(); if (now - guestNoteAt > 3500) { guestNoteAt = now; say("Log in to step outside."); } }
      return;
    }
    if (realm === REALM_OUTSIDE || busy || api.walkBlocked()) return;
    swap(() => {
      saved = { bg: scene.background, fog: scene.fog, far: camera.far };
      out.visible = true; hallDoor.visible = false;
      scene.background = new THREE.Color(SKY_OUT); scene.fog = new THREE.FogExp2(SKY_OUT, FOG_OUT);
      camera.far = FAR_OUT; camera.updateProjectionMatrix();
      realm = REALM_OUTSIDE; window.CKW_REALM = REALM_OUTSIDE; armed = false;
      walk.setRealm(REALM_OUTSIDE, { solid: solidOut, groundY: O.y, home: OUT_HOME }, OUT_HOME);
      back.hidden = false; closePanel();
      say("The Outside Realm. Space (or Rise) to levitate.");
      window.dispatchEvent(new CustomEvent("ckw:realm", { detail: { realm: REALM_OUTSIDE } }));
    });
  }
  function goInside() {
    if (realm !== REALM_OUTSIDE || busy) return;
    swap(() => {
      out.visible = false; hallDoor.visible = true;
      if (saved) { scene.background = saved.bg; scene.fog = saved.fog; camera.far = saved.far; camera.updateProjectionMatrix(); }
      realm = REALM_HALL; window.CKW_REALM = REALM_HALL; armed = false;
      const th = HALL_DOOR_TH, r = 4.1;
      walk.setRealm(REALM_HALL, null, { x: r * Math.sin(th), z: r * Math.cos(th), yaw: th, pitch: 0 });
      back.hidden = true; closePanel();
      window.dispatchEvent(new CustomEvent("ckw:realm", { detail: { realm: REALM_HALL } }));
    });
  }
  back.addEventListener("click", goInside);

  /* walking into a door goes through it (it arms once you have stepped away from where you arrived) */
  setInterval(() => {
    if (busy || document.hidden) return;
    const s = walk.state && walk.state(); if (!s) return;
    if (realm === REALM_HALL) {
      const near = nearDoor(s.x, s.z, hallDoorFoot, 0.75);
      if (!near) armed = true; else if (armed && s.moved && !api.walkBlocked()) goOutside();
    } else {
      const lo = (walk.realm && walk.realm().alt) || 0;
      const near = lo < 2.5 && nearDoor(s.x - O.x, s.z - O.z, keepDoorFoot, 1.3);
      if (!near) armed = true; else if (armed) goInside();
    }
  }, 150);

  /* ================= taps: the doors and the plots ================= */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(e, list) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); ray.far = realm === REALM_OUTSIDE ? 400 : 30;
    return ray.intersectObjects(list, false)[0] || null;
  }
  canvas.addEventListener("click", (e) => {
    if (busy || api.walkBlocked()) return;
    if (realm === REALM_HALL) {
      if (!hallDoor.visible) return;
      const h = pick(e, hallDoor.userData.hit);
      if (h) { e.stopImmediatePropagation(); goOutside(); }
      return;
    }
    const d = pick(e, keepDoor.userData.hit.concat(plotHit));
    if (!d) return;
    e.stopImmediatePropagation();
    if (keepDoor.userData.hit.includes(d.object)) { goInside(); return; }
    let o = d.object; while (o && o.userData.plot == null) o = o.parent;
    if (o) openPanel(o.userData.plot);
  }, true);

  /* ================= the plot panel ================= */
  const panel = document.createElement("section"); panel.className = "ckw-plot-panel"; panel.id = "ckw-plot-panel"; panel.hidden = true;
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "false"); panel.setAttribute("aria-labelledby", "ckw-plot-title");
  const el = (tag, cls, parent) => { const x = document.createElement(tag); if (cls) x.className = cls; (parent || panel).appendChild(x); return x; };
  const pClose = el("button", "ckw-plot-close"); pClose.type = "button"; pClose.setAttribute("aria-label", "Close the plot panel"); pClose.textContent = "\u00D7";
  el("p", "ckw-plot-kicker").textContent = "Domain Land Plot";
  const pTitle = el("h2", "ckw-plot-title"); pTitle.id = "ckw-plot-title";
  const pState = el("p", "ckw-plot-state"), pStateNote = el("p", "ckw-plot-note");
  const dl = el("dl", "ckw-plot-dl"); const row = el("div", "", dl); el("dt", "", row).textContent = "Assigned SI / builder"; const pWho = el("dd", "", row);
  const pWhoNote = el("p", "ckw-plot-note"), pNote = el("p", "ckw-plot-note");
  const pLink = el("a", "ckw-plot-link"); pLink.target = "_blank"; pLink.rel = "noopener"; pLink.textContent = "Open the site";
  el("p", "ckw-plot-foot").textContent = "Domains are property: every domain needs a build, use or flip plan and an intelligence assigned. Members connecting their own domains here is planned, not live yet.";
  document.body.appendChild(panel);
  function openPanel(i) {
    const p = PLOTS[i]; if (!p) return;
    const m = plotPanelModel(p);
    pTitle.textContent = m.title; pState.textContent = m.state; pState.dataset.state = m.stateKey; pStateNote.textContent = m.stateNote;
    pWho.textContent = m.assignee; pWhoNote.textContent = m.assigneeNote; pNote.textContent = m.note; pNote.hidden = !m.note;
    if (m.url) { pLink.href = m.url; pLink.hidden = false; } else { pLink.removeAttribute("href"); pLink.hidden = true; }
    panel.dataset.plot = String(i); panel.hidden = false;
  }
  function closePanel() { panel.hidden = true; }
  pClose.addEventListener("click", closePanel);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) closePanel(); });

  window.__CKW_OUTSIDE = {
    realm: () => realm,
    goOutside, goInside, openPanel, closePanel,
    plots: () => PLOTS.map((p) => Object.assign({}, p)),
    panel: () => (panel.hidden ? null : { plot: +panel.dataset.plot, title: pTitle.textContent, state: pState.textContent, assignee: pWho.textContent }),
    /* review: where a plot is on screen right now (for click tests) */
    plotScreen: (i) => { const g = plotGrp.children[i]; if (!g) return null; const v = new THREE.Vector3(); g.children[0].getWorldPosition(v); v.project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, z: v.z }; },
    doorScreen: () => { const v = new THREE.Vector3(); hallDoor.userData.hit[0].getWorldPosition(v); v.project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, z: v.z }; },
    hallDoorFoot: () => Object.assign({}, hallDoorFoot),
    ship: () => (valhallaShip ? valhallaShip.info() : null),
    /* review: where the ship centre, bow, stern, fin tips and the docking beam foot are on screen right now */
    shipScreen: () => {
      if (!valhallaShip) return null;
      const r = canvas.getBoundingClientRect(), g = valhallaShip.group;
      const pr = (lx, ly, lz) => { const v = g.localToWorld(new THREE.Vector3(lx, ly, lz)); v.project(camera); return { x: +(r.left + (v.x + 1) / 2 * r.width).toFixed(1), y: +(r.top + (1 - v.y) / 2 * r.height).toFixed(1), z: +v.z.toFixed(3) }; };
      return { centre: pr(0, 0, 0), bow: pr(0, 0, -85), stern: pr(0, 0, 88), port: pr(-42, -1, 52), starboard: pr(42, -1, 52), top: pr(0, 17, 20), beamFoot: pr(0, -SHIP.y, 4) };
    }
  };
}

if (window.__CKW_SAGE3D) boot(); else window.addEventListener("ckw:sage3d-ready", boot, { once: true });
