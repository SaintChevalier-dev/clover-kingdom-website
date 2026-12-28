import * as THREE from "./three.module.js";

const host = document.getElementById("room");
const log = document.getElementById("log");
const form = document.getElementById("talk");
const input = document.getElementById("say");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101018);
scene.fog = new THREE.Fog(0x101018, 18, 42);

const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 80);
camera.position.set(0, 2.2, 9);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
host.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xfff4dd, 0x1a1420, 1.1));
const key = new THREE.DirectionalLight(0xffe6b0, 1.4);
key.position.set(4, 8, 6);
scene.add(key);

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(16, 64),
  new THREE.MeshStandardMaterial({ color: 0x1c1822, roughness: 0.9 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const wall = new THREE.Mesh(
  new THREE.CylinderGeometry(16, 16, 8, 48, 1, true),
  new THREE.MeshStandardMaterial({ color: 0x241e2c, side: THREE.BackSide, roughness: 0.95 })
);
wall.position.y = 4;
scene.add(wall);

const loader = new THREE.TextureLoader();
loader.load("./painter.png", (tex) => {
  tex.colorSpace = THREE.SRGBColorSpace;
  const painter = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 1.35),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true })
  );
  painter.position.set(-1.6, 1.5, -1.2);
  scene.add(painter);
});

function wood(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
}
const easel = new THREE.Group();
const legGeo = new THREE.BoxGeometry(0.08, 2.2, 0.08);
for (const x of [-0.45, 0.45]) {
  const leg = new THREE.Mesh(legGeo, wood(0x6b4a2b));
  leg.position.set(x, 1.1, 0);
  leg.rotation.z = x < 0 ? 0.12 : -0.12;
  easel.add(leg);
}
const back = new THREE.Mesh(legGeo, wood(0x5a3d24));
back.position.set(0, 1.05, -0.35);
back.rotation.x = -0.25;
easel.add(back);
const paint = document.createElement("canvas");
paint.width = 512;
paint.height = 400;
const paintCtx = paint.getContext("2d");
function drawEasel(text) {
  paintCtx.fillStyle = "#e7dcc4";
  paintCtx.fillRect(0, 0, paint.width, paint.height);
  paintCtx.strokeStyle = "#8a6a3a";
  paintCtx.lineWidth = 10;
  paintCtx.strokeRect(12, 12, paint.width - 24, paint.height - 24);
  if (!text) return;
  paintCtx.fillStyle = "#3a2a1c";
  paintCtx.font = "36px Georgia";
  paintCtx.textAlign = "center";
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (paintCtx.measureText(next).width > 440 && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  lines.slice(0, 6).forEach((ln, i) => paintCtx.fillText(ln, 256, 150 + i * 44));
}
drawEasel("");
const paintTex = new THREE.CanvasTexture(paint);
paintTex.colorSpace = THREE.SRGBColorSpace;
const canvas = new THREE.Mesh(
  new THREE.BoxGeometry(1.15, 0.9, 0.05),
  new THREE.MeshStandardMaterial({ map: paintTex, roughness: 0.8 })
);
canvas.position.set(0, 1.45, 0.05);
easel.add(canvas);
easel.position.set(0.7, 0, -1.4);
scene.add(easel);

const placed = [];
let current = null;
let painting = "";
let solidified = false;

function say(who, text) {
  const p = document.createElement("p");
  p.innerHTML = `<span class="who">${who}:</span> `;
  p.append(document.createTextNode(text));
  log.appendChild(p);
  log.scrollTop = log.scrollHeight;
}

function makeStandIn(label) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 0.55, 0.7),
    new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.55 })
  );
  body.position.y = 0.4;
  group.add(body);
  const n = placed.length;
  group.position.set(-3 + (n % 4) * 1.6, 0, 1.5 + Math.floor(n / 4) * 1.6);
  group.userData = { label, behaviors: [], open: false, locked: false, lit: false };
  scene.add(group);
  placed.push(group);
  current = group;
  return group;
}

function applyBehavior(name) {
  if (!current) return "There is no object yet. Describe one first.";
  if (!current.userData.behaviors.includes(name)) current.userData.behaviors.push(name);
  const mesh = current.children[0];
  if (name === "open") {
    current.userData.open = true;
    mesh.scale.y = 1.35;
  } else if (name === "close") {
    current.userData.open = false;
    mesh.scale.y = 1;
  } else if (name === "lock") {
    current.userData.locked = true;
    mesh.material.color.set(0x3d4a66);
  } else if (name === "light") {
    current.userData.lit = true;
    mesh.material.emissive = new THREE.Color(0xc9a24a);
    mesh.material.emissiveIntensity = 0.8;
  } else if (name === "sound") {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 440;
      gain.gain.value = 0.04;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } catch (_) {}
  }
  return `I attached "${name}" to ${current.userData.label}. It is a stand-in shape until text-to-3D is connected.`;
}

function solidify() {
  if (!painting) {
    say("Painter", "There is nothing on the easel yet. Describe what you want painted first.");
    return;
  }
  if (solidified) {
    say("Painter", "That painting is already solid in the room. Tell me how it should behave, or describe something new to paint.");
    return;
  }
  const obj = makeStandIn(painting);
  solidified = true;
  say("Painter", `I solidified the painting of "${obj.userData.label}" into a stand-in shape in the room. A real Tripo model is not generated here, and no paid call ran. The first-item provider cap is Tripo at 30 to 40 cents, and that spend still needs approval. Now tell me how it should interact: open, close, lock, light, sound, or react when touched.`);
}

function handle(text) {
  const t = text.trim();
  if (!t) return;
  say("You", t);
  const low = t.toLowerCase();
  if (/^solidify\b/.test(low) || /\bsolidify\b/.test(low)) {
    solidify();
    return;
  }
  const behavior = ["open", "close", "lock", "light", "sound"].find((b) => new RegExp(`\\b${b}\\b`).test(low));
  if (/\b(touch|touched)\b/.test(low)) {
    if (!current) {
      say("Painter", "Solidify the painting first, then I can code how it reacts when touched.");
      return;
    }
    if (!current.userData.behaviors.includes("react when touched")) current.userData.behaviors.push("react when touched");
    say("Painter", `I attached "react when touched" to ${current.userData.label}.`);
    return;
  }
  if (behavior && /\b(make it|let it|can|should|behavior|behave|attach|interact)\b/.test(low)) {
    if (!current) {
      say("Painter", "Solidify the painting first, then I can code how it interacts.");
      return;
    }
    say("Painter", applyBehavior(behavior));
    return;
  }
  painting = t;
  solidified = false;
  drawEasel(painting);
  paintTex.needsUpdate = true;
  say("Painter", `I painted "${painting}" on the easel. Say solidify when you want that painting to become the 3D object in the room.`);
}

document.getElementById("solidify").addEventListener("click", () => solidify());

form.addEventListener("submit", (e) => {
  e.preventDefault();
  handle(input.value);
  input.value = "";
});

const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hit = new THREE.Vector3();
let drag = null;
let moved = false;

function setPointer(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
  pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
}

renderer.domElement.addEventListener("pointerdown", (ev) => {
  setPointer(ev);
  ray.setFromCamera(pointer, camera);
  const hits = ray.intersectObjects(placed, true);
  if (!hits.length) return;
  let obj = hits[0].object;
  while (obj.parent && !placed.includes(obj)) obj = obj.parent;
  drag = obj;
  current = obj;
  moved = false;
});
renderer.domElement.addEventListener("pointermove", (ev) => {
  if (!drag) return;
  moved = true;
  setPointer(ev);
  ray.setFromCamera(pointer, camera);
  if (ray.ray.intersectPlane(plane, hit)) {
    drag.position.x = hit.x;
    drag.position.z = hit.z;
  }
});
renderer.domElement.addEventListener("pointerup", () => {
  if (drag && !moved && drag.userData.behaviors.includes("react when touched")) {
    drag.children[0].rotation.y += 0.6;
    say("Painter", `${drag.userData.label} reacted to your touch.`);
  }
  drag = null;
});

function resize() {
  const w = host.clientWidth;
  const h = host.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
}
addEventListener("resize", resize);
resize();

say("Painter", "This is my room. Describe what you want, and I will paint it on the easel first. Then solidify it into the room.");
window.painterRoom = { handle, solidify };

renderer.setAnimationLoop(() => {
  renderer.render(scene, camera);
});

