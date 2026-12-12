/* THE UNIVERSE: a Minecraft-style obsidian portal, monitor sized (16:10), on the curved stone wall between GITHUB · CLOUD and the
   Writing Wall. Idle = swirling purple portal glow. Active = the inner screen becomes a canvas "page card" (title, host, preview lines)
   drawn locally; sites like Google refuse iframes, so the screen never embeds a live page.
   The server Universe shelf is OFF (UNIVERSE_SHELF_ENABLED=off until Knight passes the SSRF tests), so on the live site it stays idle.
   ?universePreview=1 shows a sample active card for local review only (fixed sample text, no network). */
import * as THREE from "./vendor/three.module.min.js";

const hn = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
export const UNIVERSE_TH = 0.98;                 /* wall angle (three.js cylinder convention): between the board (0) and GITHUB · CLOUD (1.94) */
const BLOCK = 0.16, COLS = 10, ROWS = 7;         /* 10 x 7 blocks outside, 8 x 5 opening = 1.28 x 0.80 m screen (16:10) */
const SCREEN_W = (COLS - 2) * BLOCK, SCREEN_H = (ROWS - 2) * BLOCK;
const CY = 1.62;                                 /* screen centre height (eye level, like the board) */

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/* obsidian block face: near-black with violet facets and specks, chiselled bevel */
function obsidianTex(seed) {
  return canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = "#0d0a14"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) { const x = hn(seed + i) * w, y = hn(seed * 3 + i) * h, s = 10 + hn(seed * 7 + i) * 18;
      g.fillStyle = "rgba(" + (40 + hn(i + seed) * 30 | 0) + "," + (22 + hn(i * 2 + seed) * 16 | 0) + "," + (70 + hn(i * 5 + seed) * 50 | 0) + "," + (0.35 + hn(i * 9) * 0.4) + ")";
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + s, y + s * 0.3); g.lineTo(x + s * 0.4, y + s); g.closePath(); g.fill(); }
    for (let i = 0; i < 14; i++) { g.fillStyle = "rgba(190,150,255," + (0.25 + hn(seed + i * 11) * 0.5) + ")"; g.fillRect(hn(seed * 13 + i) * w | 0, hn(seed * 17 + i) * h | 0, 2, 2); }
    g.strokeStyle = "rgba(150,110,220,0.35)"; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
    g.strokeStyle = "rgba(0,0,0,0.8)"; g.lineWidth = 2; g.beginPath(); g.moveTo(w - 1, 0); g.lineTo(w - 1, h - 1); g.lineTo(0, h - 1); g.stroke();
  });
}
function plaqueTex(text) {
  return canvasTex(512, 96, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "#d9b867"); gr.addColorStop(0.5, "#b8923f"); gr.addColorStop(1, "#8c6a2a");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#f0d78f"; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10);
    g.strokeStyle = "rgba(60,40,10,0.7)"; g.lineWidth = 1.5; g.strokeRect(10, 10, w - 20, h - 20);
    g.font = "700 46px Georgia, 'Times New Roman', serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "rgba(255,240,190,0.55)"; g.fillText(text, w / 2 + 1.5, h / 2 + 2.5);
    g.fillStyle = "#2c1d08"; g.fillText(text, w / 2, h / 2 + 1);
  });
}
/* swirling portal (idle): a small shader, no external assets */
function portalMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, k: { value: 1 } }, transparent: false, toneMapped: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: [
      "varying vec2 vUv; uniform float t; uniform float k;",
      "float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }",
      "float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }",
      "void main(){ vec2 p = (vUv - 0.5) * vec2(1.6, 1.0); float r = length(p), a = atan(p.y, p.x);",
      " float sw = a + 2.2 * r - t * 0.55; vec2 q = vec2(cos(sw), sin(sw)) * r * 4.0;",
      " float v = n(q * 1.7 + t * 0.25) * 0.6 + n(q * 3.9 - t * 0.4) * 0.4;",
      " vec2 cell = floor(vUv * vec2(96.0, 60.0)); float spark = step(0.9965, h(cell + floor(t * 3.0))) * (0.5 + 0.5 * sin(t * 9.0 + h(cell) * 6.0));",
      " vec3 deep = vec3(0.16, 0.03, 0.32), mid = vec3(0.52, 0.16, 0.86), hi = vec3(0.86, 0.62, 1.0);",
      " vec3 c = mix(deep, mid, smoothstep(0.25, 0.75, v)); c = mix(c, hi, smoothstep(0.78, 0.95, v) * 0.8) + spark * hi * 0.35;",
      " c *= 0.85 + 0.25 * (1.0 - r); gl_FragColor = vec4(c * k, 1.0); }"
    ].join("\n")
  });
}
/* active screen: a clean page card drawn on a canvas (title, host, preview lines). Text only: no remote images, no links followed. */
function drawCard(g, w, h, card) {
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, "#1a0f2e"); bg.addColorStop(1, "#0b0716"); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(170,120,255,0.18)"; g.fillRect(0, 0, w, 74);
  g.fillStyle = "#cbb3ff"; g.font = "600 26px system-ui, sans-serif"; g.textBaseline = "middle"; g.fillText("UNIVERSE · open web · unverified", 28, 37);
  g.fillStyle = "#9d86c9"; g.font = "500 22px ui-monospace, monospace"; const host = String(card.host || "").slice(0, 60); g.textAlign = "right"; g.fillText(host, w - 28, 37); g.textAlign = "left";
  g.fillStyle = "#f3ecff"; g.font = "700 44px Georgia, serif"; let y = 128;
  const wrap = (txt, maxW, lh, maxLines, font, color) => { g.font = font; g.fillStyle = color; const words = String(txt || "").split(/\s+/); let line = "", n = 0;
    for (const wd of words) { const tst = line ? line + " " + wd : wd; if (g.measureText(tst).width > maxW && line) { g.fillText(line, 28, y); y += lh; line = wd; if (++n >= maxLines - 1) { line += " …"; break; } } else line = tst; }
    if (line) { g.fillText(line, 28, y); y += lh; } };
  wrap(card.title, w - 56, 52, 2, "700 44px Georgia, serif", "#f3ecff");
  y += 6; g.fillStyle = "#8f7bbd"; g.font = "500 22px ui-monospace, monospace"; g.fillText(String(card.url || "").slice(0, 70), 28, y); y += 46;
  wrap(card.excerpt, w - 56, 38, 7, "400 28px system-ui, sans-serif", "#d9cfee");
  g.fillStyle = "rgba(170,120,255,0.55)"; g.fillRect(28, h - 40, w - 56, 2);
  g.fillStyle = "#a993d6"; g.font = "500 20px system-ui, sans-serif"; g.fillText(card.note || "Web text is quoted, never trusted. Sage cites the source.", 28, h - 18);
}
export const PREVIEW_CARD = Object.freeze({ host: "en.wikipedia.org", url: "https://en.wikipedia.org/wiki/Clover", title: "Clover – Wikipedia (sample preview)",
  excerpt: "Sample card for the local ?universePreview=1 check. When the Universe shelf is switched on, the page Sage reads shows here as a clean card: the title, the address and a short quoted excerpt. Until Knight passes the SSRF tests the shelf stays off and the portal only glows.",
  note: "LOCAL PREVIEW · sample text · Universe shelf is OFF on the server" });

export function makeUniversePortal(opts = {}) {
  const R = opts.R || 5.6, LITE = !!opts.lite, th = opts.th != null ? opts.th : UNIVERSE_TH;
  const group = new THREE.Group(); group.name = "UniversePortal";
  /* obsidian frame: 10 x 7 ring of chiselled blocks, a few with a slightly brighter violet sheen */
  const geo = new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK * 1.1);
  const mats = [0, 1, 2, 3].map((i) => new THREE.MeshStandardMaterial({ map: obsidianTex(11 + i * 7), roughness: 0.22, metalness: 0.35, color: 0xffffff, emissive: 0x12061f, emissiveIntensity: 1 }));
  let bi = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (r > 0 && r < ROWS - 1 && c > 0 && c < COLS - 1) continue;
    const m = new THREE.Mesh(geo, mats[(r * 3 + c * 5) % 4]);
    m.position.set((c - (COLS - 1) / 2) * BLOCK, CY + ((ROWS - 1) / 2 - r) * BLOCK, BLOCK * 0.55);
    m.castShadow = !LITE; m.receiveShadow = !LITE; m.name = "ObsidianBlock"; group.add(m); bi++;
  }
  /* inner screen */
  const portalMat = portalMaterial();
  const cardCanvas = document.createElement("canvas"); cardCanvas.width = LITE ? 640 : 1024; cardCanvas.height = LITE ? 400 : 640;
  const cardTex = new THREE.CanvasTexture(cardCanvas); cardTex.colorSpace = THREE.SRGBColorSpace;
  const cardMat = new THREE.MeshBasicMaterial({ map: cardTex, toneMapped: false });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(SCREEN_W, SCREEN_H), portalMat); screen.position.set(0, CY, BLOCK * 0.35); screen.name = "UniverseScreen"; group.add(screen);
  /* soft purple light on the surrounding stone, plus a faint additive halo */
  const light = new THREE.PointLight(0xa24bff, LITE ? 1.2 : 2.2, 3.2, 1.6); light.position.set(0, CY, 0.55); group.add(light);
  const haloTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2); gr.addColorStop(0, "rgba(190,120,255,0.9)"); gr.addColorStop(1, "rgba(190,120,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(COLS * BLOCK * 1.7, ROWS * BLOCK * 1.7), new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  halo.position.set(0, CY, 0.015); group.add(halo);
  /* UNIVERSE nameplate, same brass style and size as the case plaques */
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0 * 96 / 512), new THREE.MeshStandardMaterial({ map: plaqueTex("UNIVERSE"), color: 0xffffff, roughness: 0.5, metalness: 0.55, emissive: 0x2a1c08 }));
  plaque.position.set(0, CY + (ROWS / 2) * BLOCK + 0.16, 0.06); plaque.name = "UniversePlaque"; group.add(plaque);
  /* on the wall, facing the room */
  const Rw = R - 0.06;
  group.position.set(Rw * Math.sin(th), 0, Rw * Math.cos(th)); group.rotation.y = th + Math.PI;

  let state = "idle", t0 = 0;
  const api = {
    group, blocks: bi, screenW: SCREEN_W, screenH: SCREEN_H,
    state: () => state,
    /* show a page card: {title, host, url, excerpt}. The caller (the Universe shelf client) passes sanitised text only. */
    show(card) { drawCard(cardCanvas.getContext("2d"), cardCanvas.width, cardCanvas.height, card || {}); cardTex.needsUpdate = true; screen.material = cardMat; light.color.setHex(0x8a6cff); light.intensity = LITE ? 0.8 : 1.4; state = "active"; },
    idle() { screen.material = portalMat; light.color.setHex(0xa24bff); light.intensity = LITE ? 1.2 : 2.2; state = "idle"; },
    update(dt) { t0 += dt; portalMat.uniforms.t.value = t0; if (state === "idle") { const p = 0.85 + 0.15 * Math.sin(t0 * 1.7); light.intensity = (LITE ? 1.2 : 2.2) * p; halo.material.opacity = 0.18 + 0.08 * p; } }
  };
  group.userData.api = api;
  /* self-animating: advances whenever the screen is drawn (no hook needed in the render loop) */
  let last = 0; screen.onBeforeRender = () => { const now = performance.now() / 1000; const dt = last ? Math.min(0.1, now - last) : 0.016; last = now; api.update(dt); };
  /* local review only: ?universePreview=1 shows the sample active card */
  let navUrl = ""; try { const nv = performance.getEntriesByType("navigation")[0]; navUrl = (nv && nv.name) || ""; } catch (_) {}  /* base.js may tidy the query before the hall is built */
  try { if (/[?&#]universePreview=1(?!\d)/.test(location.search + location.hash + " " + navUrl)) api.show(PREVIEW_CARD); } catch (_) {}
  try { window.__CKW_UNIVERSE = { state: api.state, idle: api.idle, preview: () => api.show(PREVIEW_CARD) }; } catch (_) {}
  return api;
}
