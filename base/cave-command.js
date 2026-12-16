/* Cave command room (2026-12-16). A hidden rock chamber off the homeroom: monitor wall, central
   command desk, four SI seats at computers, cables, low clover blue and green light, and a platform entry.
   Primitives and canvas light only. Model slots stay empty (see ASSET_SLOTS in cave-command-core.js):
   base/assets/cave/rock-wall.glb, monitor-wall.glb, command-desk.glb, workstation.glb,
   si-seated.glb, cable-run.glb, entry-platform.glb.
   Click or tap a seat for its panel. Status stays idle. Assign task stays disabled.
   No fetch, no agent, no key. Same renderer and loop as the hall (sage-3d.js). */
import * as THREE from "./vendor/three.module.min.js";
import {
  CAVE_ORIGIN as O, HALL_ENTRY_TH, WORKSTATIONS, ROOM_NAME, roomList, roomFromRealm,
  workstationPanel, clampCave, hallEntryFoot, nearEntry, sageTravel
} from "./cave-command-core.js?v=1";

const HALL_R = 5.6;
const ENTRY_R = 4.55;
const FAR_CAVE = 80;

function canvasTex(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function hn(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function rockTex(n) {
  return canvasTex(n, n, (g, w, h) => {
    g.fillStyle = "#14110e"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) {
      const x = hn(i * 3.1) * w, y = hn(i * 5.7) * h, rw = 18 + hn(i * 1.3) * 70, rh = 10 + hn(i * 2.2) * 36;
      const s = 18 + hn(i * 4) * 28 | 0;
      g.fillStyle = "rgb(" + s + "," + (s - 2) + "," + (s - 4) + ")";
      g.beginPath(); g.ellipse(x, y, rw, rh, hn(i) * 3, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = "rgba(0,0,0,0.45)"; g.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      g.beginPath(); g.moveTo(hn(i * 9) * w, hn(i * 2) * h);
      g.lineTo(hn(i * 4) * w, hn(i * 8) * h); g.stroke();
    }
  });
}
function screenTex(line) {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = "#04110e"; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "rgba(40,120,90,0.35)"); gr.addColorStop(1, "rgba(10,40,70,0.2)");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#3dffa6"; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
    g.save(); g.translate(48, 48); g.rotate(Math.PI / 4); g.fillStyle = "#1f8f5a"; g.fillRect(-14, -14, 28, 28); g.restore();
    g.fillStyle = "#d8fff0"; g.font = "600 64px system-ui, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText(String(line || "idle").slice(0, 18), 84, h * 0.48);
    g.fillStyle = "rgba(80,200,255,0.35)";
    for (let y = 36; y < h; y += 10) g.fillRect(18, y, w - 36, 2);
  });
}
function labelTex(title, sub) {
  return canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = "#12181a"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(61,214,154,0.9)"; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = "#e7fff4"; g.font = "600 42px Georgia, 'Times New Roman', serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(title, w / 2, sub ? h * 0.4 : h / 2);
    if (sub) { g.font = "500 22px system-ui, sans-serif"; g.fillStyle = "#8fd8ff"; g.fillText(sub, w / 2, h * 0.74); }
  });
}

function boot() {
  const api = window.__CKW_SAGE3D, walk = window.__CKW_WALK;
  const canvas = document.getElementById("ckw-yard-canvas");
  if (!api || !api.scene || !canvas || window.__CKW_CAVE) return;
  if (!walk || !walk.setRealm) { if ((boot.n = (boot.n || 0) + 1) < 60) setTimeout(boot, 250); return; }
  const scene = api.scene(), camera = api.camera();
  const LITE = !!(api.lite && api.lite());
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const Mat = LITE ? THREE.MeshBasicMaterial : THREE.MeshStandardMaterial;
  const mat = (o) => {
    if (LITE) { const { roughness, metalness, emissive, emissiveIntensity, ...r } = o; return new THREE.MeshBasicMaterial(r); }
    return new Mat(Object.assign({ roughness: 0.94, metalness: 0.04 }, o));
  };
  const rock = rockTex(LITE ? 128 : 256); rock.wrapS = rock.wrapT = THREE.RepeatWrapping; rock.repeat.set(3, 2);
  const rockM = mat({ map: rock, color: 0xffffff });
  const metal = mat({ color: 0x1a2228, roughness: 0.45, metalness: 0.6 });
  const cloth = mat({ color: 0x243038 });
  const glowG = new THREE.MeshBasicMaterial({ color: 0x3dffa6, toneMapped: false });
  const glowB = new THREE.MeshBasicMaterial({ color: 0x3d7cff, toneMapped: false });

  /* ---------- platform in the homeroom ---------- */
  const hallEntry = new THREE.Group(); hallEntry.name = "CaveCommandEntry";
  const entryHit = [];
  {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.72, 0.08, LITE ? 12 : 20), metal);
    disc.position.y = 0.04; hallEntry.add(disc); entryHit.push(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 6, LITE ? 16 : 28), glowG);
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.09; hallEntry.add(ring); entryHit.push(ring);
    const postG = new THREE.BoxGeometry(0.08, 1.55, 0.08);
    for (const s of [[-0.48, -0.48], [0.48, -0.48], [0.48, 0.48], [-0.48, 0.48]]) {
      const p = new THREE.Mesh(postG, metal); p.position.set(s[0], 0.8, s[1]); hallEntry.add(p); entryHit.push(p);
    }
    const lint = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.08), metal); lint.position.set(0, 1.6, -0.48); hallEntry.add(lint); entryHit.push(lint);
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.28), new THREE.MeshBasicMaterial({ map: labelTex("CAVE COMMAND", "PLATFORM"), toneMapped: false }));
    plaque.position.set(0, 1.35, -0.5); hallEntry.add(plaque); entryHit.push(plaque);
    const th = HALL_ENTRY_TH;
    hallEntry.position.set(ENTRY_R * Math.sin(th), 0, ENTRY_R * Math.cos(th));
    hallEntry.rotation.y = th + Math.PI;
    hallEntry.userData.hit = entryHit;
    scene.add(hallEntry);
  }
  const hallFoot = hallEntryFoot(ENTRY_R - 0.35);

  /* ---------- the cave ---------- */
  const cave = new THREE.Group(); cave.name = "CaveCommandRoom"; cave.position.set(O.x, O.y, O.z); cave.visible = false; scene.add(cave);
  cave.add(new THREE.HemisphereLight(0x163044, 0x0c1410, LITE ? 1.15 : 0.55));
  if (!LITE) {
    const blue = new THREE.PointLight(0x3d7cff, 1.4, 11, 1.6); blue.position.set(0, 2.6, -2.2); cave.add(blue);
    const green = new THREE.PointLight(0x1f8f5a, 1.1, 9, 1.8); green.position.set(0, 2.2, 1.2); cave.add(green);
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.2, 8.6), rockM); floor.position.y = -0.1; cave.add(floor);
  const ceil = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.28, 8.6), rockM); ceil.position.y = 3.45; cave.add(ceil);
  const backW = new THREE.Mesh(new THREE.BoxGeometry(11.4, 3.5, 0.45), rockM); backW.position.set(0, 1.7, -4.35); cave.add(backW);
  const leftW = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.5, 8.6), rockM); leftW.position.set(-5.7, 1.7, 0); cave.add(leftW);
  const rightW = leftW.clone(); rightW.position.x = 5.7; cave.add(rightW);
  const frontL = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.5, 0.45), rockM); frontL.position.set(-3.5, 1.7, 4.15); cave.add(frontL);
  const frontR = frontL.clone(); frontR.position.x = 3.5; cave.add(frontR);
  /* low clover light along the floor, no extra lamps on phones */
  for (const x of [-5.35, 5.35]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 7.6), x < 0 ? glowG : glowB);
    strip.position.set(x, 0.03, 0); cave.add(strip);
  }
  if (!LITE) {
    const n = 10, geo = new THREE.ConeGeometry(0.22, 0.85, 5);
    const teeth = new THREE.InstancedMesh(geo, rockM, n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    q.setFromEuler(new THREE.Euler(Math.PI, 0, 0));
    for (let i = 0; i < n; i++) {
      const px = -4.2 + (i % 5) * 2.1, pz = i < 5 ? -2.4 : 0.4;
      m4.compose(new THREE.Vector3(px, 3.15, pz), q, new THREE.Vector3(1, 0.55 + (i % 3) * 0.25, 1));
      teeth.setMatrixAt(i, m4);
    }
    cave.add(teeth);
  }

  /* monitor wall */
  const wall = new THREE.Group(); wall.name = "MonitorWall"; wall.position.set(0, 1.7, -3.95); cave.add(wall);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(8.4, 2.5, 0.12), metal); wall.add(bezel);
  const cols = LITE ? 4 : 8, rows = LITE ? 1 : 2;
  for (let i = 0; i < cols * rows; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(LITE ? 1.7 : 0.86, LITE ? 1.5 : 0.95), new THREE.MeshBasicMaterial({ map: screenTex("idle"), toneMapped: false }));
    const x = (c - (cols - 1) / 2) * (LITE ? 1.9 : 1.0), y = (rows === 1 ? 0 : (r === 0 ? 0.52 : -0.52));
    scr.position.set(x, y, 0.08); wall.add(scr);
  }

  /* central command desk (empty seat: the visitor's side of the room) */
  const desk = new THREE.Group(); desk.name = "CommandDesk"; desk.position.set(0, 0, 1.05); cave.add(desk);
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.08, 1.15), metal); top.position.y = 0.78; desk.add(top);
  for (const x of [-1.5, 1.5]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.78, 0.1), metal); leg.position.set(x, 0.39, 0.4); desk.add(leg);
    const leg2 = leg.clone(); leg2.position.z = -0.4; desk.add(leg2);
  }
  for (const x of [-1.05, 0, 1.05]) {
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.42), new THREE.MeshBasicMaterial({ map: screenTex("idle"), toneMapped: false }));
    scr.position.set(x, 1.15, -0.42); scr.rotation.x = -0.2; desk.add(scr);
  }

  /* four SI workstations */
  const seatHits = [];
  const seatOf = new Map();
  function cable(ax, ay, az, bx, by, bz) {
    const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), d = new THREE.Vector3().subVectors(b, a);
    const len = d.length() || 0.01;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, len, 5), metal);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return m;
  }
  WORKSTATIONS.forEach((seatRow, i) => {
    const g = new THREE.Group(); g.name = seatRow.id; g.userData.seat = seatRow.id;
    const x = -2.7 + i * 1.8;
    g.position.set(x, 0, -1.55);
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.7), metal); table.position.set(0, 0.74, -0.15); g.add(table);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.06, 0.06), metal); leg.position.set(0, 0.36, -0.15); g.add(leg);
    const mon = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.46), new THREE.MeshBasicMaterial({ map: screenTex(seatRow.screenText), toneMapped: false }));
    mon.position.set(0, 1.12, -0.42); g.add(mon);
    const bezelS = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.54, 0.04), metal); bezelS.position.set(0, 1.12, -0.45); g.add(bezelS);
    const keys = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.16), mat({ color: 0x101418 })); keys.position.set(0, 0.8, 0.02); g.add(keys);
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.46), metal); chair.position.set(0, 0.46, 0.38); g.add(chair);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.06), metal); chairBack.position.set(0, 0.74, 0.58); g.add(chairBack);
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.18), cloth); torso.position.set(0, 0.78, 0.32); torso.rotation.x = 0.35; g.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, LITE ? 8 : 12, LITE ? 6 : 8), mat({ color: 0xcbb59a }));
    head.position.set(0, 1.08, 0.22); g.add(head);
    for (const sx of [-0.18, 0.18]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.32), cloth); arm.position.set(sx, 0.84, 0.12); arm.rotation.x = 0.9; g.add(arm);
    }
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.08), i % 2 ? glowB : glowG);
    mark.position.set(0, 0.82, 0.42); mark.rotation.x = 0.4; g.add(mark);
    /* a generous invisible volume so a tap on the figure or the desk counts, on a mouse or a finger */
    const hit = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.45, 1.05), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.set(0, 0.75, 0); hit.name = "SeatHit"; g.add(hit);
    cave.add(g);
    cave.add(cable(x, 0.7, -1.85, x * 0.55, 0.05, -2.6));
    cave.add(cable(x * 0.55, 0.05, -2.6, x * 0.35, 0.55, -3.7));
    g.traverse((o) => { if (o.isMesh) { seatHits.push(o); seatOf.set(o, seatRow.id); } });
  });

  /* elevator platform inside the cave, the way back */
  const pad = new THREE.Group(); pad.name = "CaveReturnPlatform"; pad.position.set(0, 0, 3.15); cave.add(pad);
  const returnHits = [];
  {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.74, 0.08, LITE ? 12 : 20), metal); disc.position.y = 0.05; pad.add(disc); returnHits.push(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.04, 6, LITE ? 16 : 28), glowB); ring.rotation.x = Math.PI / 2; ring.position.y = 0.1; pad.add(ring); returnHits.push(ring);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.2, 1.5), mat({ color: 0x0c1014 })); shaft.position.y = 3.2; pad.add(shaft);
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.28), new THREE.MeshBasicMaterial({ map: labelTex("HOMEROOM", "PLATFORM"), toneMapped: false }));
    plaque.position.set(0, 1.5, -0.2); pad.add(plaque); returnHits.push(plaque);
  }
  const padFoot = { x: O.x, z: O.z + 3.15 };

  function solidCave(x, z) { return clampCave(x, z); }
  const CAVE_HOME = { x: O.x, z: O.z + 2.35, yaw: 0.22, pitch: -0.08 };

  /* ---------- ui ---------- */
  const fade = document.createElement("div"); fade.className = "ckw-cave-fade"; fade.setAttribute("aria-hidden", "true"); document.body.appendChild(fade);
  const back = document.createElement("button"); back.type = "button"; back.className = "ckw-cave-back"; back.hidden = true; back.textContent = "Back to the homeroom";
  back.setAttribute("aria-label", "Back to the homeroom"); document.body.appendChild(back);
  const roomsBtn = document.createElement("button"); roomsBtn.type = "button"; roomsBtn.className = "ckw-cave-rooms"; roomsBtn.textContent = "Rooms";
  roomsBtn.setAttribute("aria-expanded", "false"); roomsBtn.setAttribute("aria-controls", "ckw-cave-list"); document.body.appendChild(roomsBtn);
  const toast = document.createElement("div"); toast.className = "ckw-cave-toast"; toast.setAttribute("role", "status"); toast.hidden = true; document.body.appendChild(toast);
  let realm = "hall", busy = false, armed = true, saved = null, toastT = 0;
  const say = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toast.hidden = true; }, 3600); };
  function swap(fn) {
    if (busy) return; busy = true;
    if (reduce) { fn(); busy = false; return; }
    fade.classList.add("on");
    setTimeout(() => { try { fn(); } finally { setTimeout(() => { fade.classList.remove("on"); busy = false; }, 120); } }, 360);
  }
  function goCave() {
    if (realm === "cave" || busy) return;
    if (window.CKW_REALM === "outside") { say(sageTravel("outside", "take me to the cave command room").line); return; }
    if (api.walkBlocked && api.walkBlocked()) { say("Step back into the homeroom first. The platform is there."); return; }
    swap(() => {
      saved = { bg: scene.background, fog: scene.fog, far: camera.far };
      cave.visible = true;
      scene.background = new THREE.Color(0x07090c);
      scene.fog = new THREE.FogExp2(0x07090c, 0.045);
      camera.far = FAR_CAVE; camera.updateProjectionMatrix();
      realm = "cave"; window.CKW_REALM = "cave"; armed = false;
      walk.setRealm("cave", { solid: solidCave, groundY: O.y, home: CAVE_HOME }, CAVE_HOME);
      back.hidden = false; closePanel(); closeList();
      say(ROOM_NAME + ". Seats are idle.");
      window.dispatchEvent(new CustomEvent("ckw:realm", { detail: { realm: "cave" } }));
    });
  }
  function goHall() {
    if (realm !== "cave" || busy) return;
    swap(() => {
      cave.visible = false;
      if (saved) { scene.background = saved.bg; scene.fog = saved.fog; camera.far = saved.far; camera.updateProjectionMatrix(); }
      realm = "hall"; window.CKW_REALM = "hall"; armed = false;
      const th = HALL_ENTRY_TH, r = 3.5;
      walk.setRealm("hall", null, { x: r * Math.sin(th), z: r * Math.cos(th), yaw: th + Math.PI, pitch: 0 });
      back.hidden = true; closePanel(); closeList();
      window.dispatchEvent(new CustomEvent("ckw:realm", { detail: { realm: "hall" } }));
    });
  }
  back.addEventListener("click", goHall);

  if (typeof api.walkPick === "function") {
    const prev = api.walkPick.bind(api);
    api.walkPick = (x, y) => (realm === "cave" ? false : prev(x, y));
  }

  setInterval(() => {
    if (busy || document.hidden) return;
    const s = walk.state && walk.state(); if (!s) return;
    if (realm === "hall") {
      if (roomFromRealm(window.CKW_REALM) !== "hall") { armed = false; return; }
      const near = nearEntry(s.x, s.z, hallFoot, 0.85);
      if (!near) armed = true; else if (armed && s.moved && !(api.walkBlocked && api.walkBlocked())) goCave();
    } else if (realm === "cave") {
      const near = nearEntry(s.x, s.z, padFoot, 0.7);
      if (!near) armed = true; else if (armed) goHall();
    }
  }, 150);

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(e, list) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); ray.far = realm === "cave" ? 30 : 20;
    return ray.intersectObjects(list, false)[0] || null;
  }
  canvas.addEventListener("click", (e) => {
    if (busy) return;
    if (realm === "cave") {
      e.stopImmediatePropagation();
      const h = pick(e, returnHits.concat(seatHits));
      if (!h) return;
      if (returnHits.indexOf(h.object) >= 0) { goHall(); return; }
      const id = seatOf.get(h.object);
      if (id) openPanel(id);
      return;
    }
    if (api.walkBlocked && api.walkBlocked()) return;
    const h = pick(e, entryHit);
    if (h) { e.stopImmediatePropagation(); goCave(); }
  }, true);

  const panel = document.createElement("section"); panel.className = "ckw-cave-panel"; panel.id = "ckw-cave-panel"; panel.hidden = true;
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "false"); panel.setAttribute("aria-labelledby", "ckw-cave-seat");
  const el = (tag, cls, parent) => { const x = document.createElement(tag); if (cls) x.className = cls; (parent || panel).appendChild(x); return x; };
  const pClose = el("button", "ckw-cave-x"); pClose.type = "button"; pClose.setAttribute("aria-label", "Close the workstation panel"); pClose.textContent = "\u00D7";
  el("p", "ckw-cave-kicker").textContent = ROOM_NAME;
  const pTitle = el("h2", "ckw-cave-seat"); pTitle.id = "ckw-cave-seat";
  const pStatus = el("p", "ckw-cave-status");
  const pScreen = el("p", "ckw-cave-screen");
  const pAssign = el("button", "ckw-cave-assign"); pAssign.type = "button"; pAssign.disabled = true; pAssign.id = "ckw-cave-assign";
  pAssign.setAttribute("aria-describedby", "ckw-cave-assign-note");
  const pNote = el("p", "ckw-cave-note"); pNote.id = "ckw-cave-assign-note";
  document.body.appendChild(panel);
  function openPanel(id) {
    const row = WORKSTATIONS.find((s) => s.id === id); if (!row) return;
    const m = workstationPanel(row); if (!m) return;
    pTitle.textContent = m.seatName;
    pStatus.textContent = m.status;
    pStatus.dataset.status = m.status;
    pScreen.textContent = "Screen: " + m.screenText;
    pAssign.textContent = m.assignLabel;
    pAssign.disabled = m.assignDisabled !== false;
    pNote.textContent = m.assignNote;
    panel.dataset.seat = m.id;
    panel.hidden = false;
    closeList();
    pClose.focus({ preventScroll: true });
  }
  function closePanel() { panel.hidden = true; }

  const list = document.createElement("section"); list.className = "ckw-cave-list"; list.id = "ckw-cave-list"; list.hidden = true;
  list.setAttribute("role", "dialog"); list.setAttribute("aria-labelledby", "ckw-cave-list-h");
  const lClose = document.createElement("button"); lClose.type = "button"; lClose.className = "ckw-cave-x"; lClose.setAttribute("aria-label", "Close the room list"); lClose.textContent = "\u00D7"; list.appendChild(lClose);
  const lH = document.createElement("h2"); lH.id = "ckw-cave-list-h"; lH.textContent = "Rooms"; list.appendChild(lH);
  const lBox = document.createElement("div"); list.appendChild(lBox);
  document.body.appendChild(list);
  function fillList() {
    while (lBox.firstChild) lBox.removeChild(lBox.firstChild);
    const here = realm === "cave" ? "cave" : "hall";
    roomList().forEach((r) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "ckw-cave-room"; b.dataset.room = r.id;
      b.textContent = r.name;
      const small = document.createElement("small");
      small.textContent = r.id === here ? "You are here" : (r.entry === "platform" ? "With Sage, from the homeroom platform" : "With Sage");
      b.appendChild(small);
      if (r.id === here) b.disabled = true;
      b.addEventListener("click", () => {
        closeList();
        if (r.id === "cave") goCave();
        else if (r.id === "hall") goHall();
      });
      lBox.appendChild(b);
    });
  }
  function openList() { fillList(); list.hidden = false; roomsBtn.setAttribute("aria-expanded", "true"); closePanel(); lClose.focus({ preventScroll: true }); }
  function closeList() { list.hidden = true; roomsBtn.setAttribute("aria-expanded", "false"); }
  roomsBtn.addEventListener("click", () => { if (list.hidden) openList(); else closeList(); });
  pClose.addEventListener("click", closePanel);
  lClose.addEventListener("click", closeList);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!panel.hidden) closePanel();
    else if (!list.hidden) closeList();
  });
  window.addEventListener("ckw:cave-travel", (ev) => {
    const d = ev && ev.detail;
    if (!d || d.via !== "sage") return;
    if (d.room === "cave") goCave();
    else if (d.room === "hall") goHall();
  });

  window.__CKW_CAVE = {
    realm: () => realm,
    goCave, goHall, openPanel, closePanel, openList, closeList,
    panel: () => (panel.hidden ? null : { id: panel.dataset.seat || "", seatName: pTitle.textContent, status: pStatus.textContent, screenText: pScreen.textContent, assignDisabled: pAssign.disabled, assignLabel: pAssign.textContent, assignNote: pNote.textContent }),
    listOpen: () => !list.hidden,
    hallFoot: () => ({ x: hallFoot.x, z: hallFoot.z })
  };
}

if (window.__CKW_SAGE3D) boot(); else window.addEventListener("ckw:sage3d-ready", boot, { once: true });
