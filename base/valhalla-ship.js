/* Valhalla Spaceship over the Outside Realm (2026-12-29).
   A capital-ship / command-cruiser scale sci-fi ship hovering in the sky above the Domain Land Plots, big enough that anyone
   looking up from the street can believe it houses the full 3D Valhalla Command Bridge and Map Generator Room (Room 2, /valhalla/).
   Sleek dark titanium / obsidian hull, curved command bridge canopy, glowing violet-gold thruster rings and navigation lights,
   a slow hover bob, and a glowing docking beam down toward the avenue. Built into the Outside Realm group by outside-realm.js,
   so it uses the same renderer, scene and loop as the hall. Plain module, same-origin only (CSP script-src 'self'). */

export const SHIP = Object.freeze({
  length: 170,          /* metres, bow to stern: capital-ship scale (the keep is 15 m across) */
  beam: 46,             /* metres across the hull */
  height: 26,           /* metres, keel to the top of the command tower */
  x: 0, y: 94, z: -445, /* centre, local to the grounds, above the avenue and the plots, inside the street view */
  yaw: Math.PI / 2 - 0.38, /* broadside to the street, bow swung toward the viewer so the flank and canopy read */
  bob: 1.6              /* hover bob amplitude, metres */
});

function hullGeometry(THREE, LITE) {
  /* side profile of the cruiser in (length, height), revolved and flattened into a sleek wide hull */
  const pts = [
    [0.0, -85], [3.2, -80], [6.4, -68], [9.2, -50], [11.0, -28], [12.0, -4], [12.2, 18], [11.6, 40],
    [10.2, 58], [8.0, 72], [4.6, 81], [0.0, 85]
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, LITE ? 20 : 36);
  g.rotateX(Math.PI / 2);     /* length along z, bow toward -z */
  g.scale(1.9, 0.62, 1);      /* wide and flat */
  g.computeVertexNormals();
  return g;
}

function glowTex(THREE) {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.35, "rgba(255,255,255,0.45)"); grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function buildValhallaShip(THREE, out, opts) {
  opts = opts || {};
  const LITE = !!opts.lite, reduce = !!opts.reduce;
  const ship = new THREE.Group(); ship.name = "ValhallaSpaceship";
  ship.position.set(SHIP.x, SHIP.y, SHIP.z); ship.rotation.y = SHIP.yaw;
  ship.scale.setScalar(1.04); /* bigger on screen while staying fully inside the street view on phones */
  const body = new THREE.Group(); body.name = "ValhallaSpaceshipBody"; ship.add(body);

  const hullM = new THREE.MeshStandardMaterial({ color: 0x59627a, roughness: 0.42, metalness: 0.7, emissive: 0x1c2233, emissiveIntensity: 0.9, flatShading: false });
  const plateM = new THREE.MeshStandardMaterial({ color: 0x262b36, roughness: 0.5, metalness: 0.75 });
  const trimM = new THREE.MeshStandardMaterial({ color: 0x3d4352, roughness: 0.35, metalness: 0.9 });
  const violet = new THREE.MeshBasicMaterial({ color: 0xb98cff, toneMapped: false });
  const gold = new THREE.MeshBasicMaterial({ color: 0xf2cf7e, toneMapped: false });
  const cyan = new THREE.MeshBasicMaterial({ color: 0x7fe9ff, toneMapped: false });

  /* main hull */
  const hull = new THREE.Mesh(hullGeometry(THREE, LITE), hullM); body.add(hull);
  /* dorsal armour spine and ventral keel plate */
  const spine = new THREE.Mesh(new THREE.BoxGeometry(7, 2.2, 96), plateM); spine.position.set(0, 6.6, 6); body.add(spine);
  const keel = new THREE.Mesh(new THREE.BoxGeometry(9, 1.6, 110), plateM); keel.position.set(0, -6.6, 2); body.add(keel);
  /* glowing hull lines along both flanks */
  for (const sx of [-1, 1]) {
    const ln = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.45, 118), violet); ln.position.set(sx * 22.4, 0.4, 0); body.add(ln);
    const ln2 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 90), gold); ln2.position.set(sx * 20.6, -3.2, 4); body.add(ln2);
  }
  /* swept side fins / engine pylons toward the stern */
  for (const sx of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(26, 1.4, 34), trimM);
    fin.position.set(sx * 30, -1.2, 44); fin.rotation.z = sx * -0.12; fin.rotation.y = sx * 0.28; body.add(fin);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(25, 0.3, 0.5), cyan); edge.position.set(sx * 30, -0.4, 28.5); edge.rotation.y = sx * 0.28; body.add(edge);
  }
  /* command bridge: raised tower aft of centre with a curved glowing canopy (the Valhalla Command Bridge inside) */
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 10.5, 7, LITE ? 12 : 24), trimM); tower.scale.set(1.25, 1, 1.9); tower.position.set(0, 9.2, 22); body.add(tower);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(6.2, LITE ? 14 : 28, LITE ? 8 : 14, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x6d4bd1, emissive: 0x7b4dff, emissiveIntensity: 1.1, roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.92 }));
  canopy.scale.set(1.25, 0.62, 1.7); canopy.position.set(0, 12.4, 20); body.add(canopy);
  const canopyBand = new THREE.Mesh(new THREE.TorusGeometry(7.2, 0.28, 6, LITE ? 24 : 48), gold); canopyBand.rotation.x = Math.PI / 2; canopyBand.scale.set(1.1, 1.5, 1); canopyBand.position.set(0, 12.5, 20); body.add(canopyBand);
  /* lit window rows along the flanks: the decks inside, including the map generator room */
  {
    const n = LITE ? 14 : 26, wg = new THREE.BoxGeometry(0.3, 0.9, 2.2);
    const wins = new THREE.InstancedMesh(wg, new THREE.MeshBasicMaterial({ color: 0xffe2a6, toneMapped: false }), n * 2);
    const m4 = new THREE.Matrix4(); let k = 0;
    for (let i = 0; i < n; i++) for (const sx of [-1, 1]) {
      const z = -52 + i * (104 / (n - 1));
      const w = 22.6 * Math.sqrt(Math.max(0.05, 1 - Math.pow(z / 86, 2)));
      m4.makeTranslation(sx * w, 1.9, z); wins.setMatrixAt(k++, m4);
    }
    body.add(wins);
  }
  /* stern thrusters: three engine bells with glowing violet-gold rings */
  const thrusters = [];
  for (const [ex, r] of [[-11, 4.2], [0, 5.6], [11, 4.2]]) {
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.8, 7, LITE ? 12 : 24, 1, true), plateM);
    bell.rotation.x = Math.PI / 2; bell.position.set(ex, -0.4, 84); body.add(bell);
    const ringV = new THREE.Mesh(new THREE.TorusGeometry(r * 0.95, 0.55, 8, LITE ? 20 : 40), violet); ringV.position.set(ex, -0.4, 87.6); body.add(ringV);
    const ringG = new THREE.Mesh(new THREE.TorusGeometry(r * 0.62, 0.38, 8, LITE ? 20 : 40), gold); ringG.position.set(ex, -0.4, 87.9); body.add(ringG);
    const core = new THREE.Mesh(new THREE.CircleGeometry(r * 0.55, 20), new THREE.MeshBasicMaterial({ color: 0xe6d4ff, toneMapped: false })); core.position.set(ex, -0.4, 87.2); body.add(core);
    thrusters.push(ringV, core);
  }
  /* navigation lights: blinking at the fin tips and the bow */
  const navs = [];
  const glow = glowTex(THREE);
  function nav(x, y, z, color, size) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 8), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
    m.position.set(x, y, z); body.add(m);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    halo.scale.set(size * 9, size * 9, 1); halo.position.copy(m.position); body.add(halo);
    navs.push({ m, halo });
    return m;
  }
  nav(-42, -1.2, 52, 0xff4d5e, 0.9);
  nav(42, -1.2, 52, 0x4dff88, 0.9);
  nav(0, -1.0, -84.5, 0xffffff, 0.8);
  nav(0, 16.2, 24, 0xf2cf7e, 0.7);

  /* name plate under the bow, readable from the street */
  {
    const c = document.createElement("canvas"); c.width = 1024; c.height = 160;
    const g = c.getContext("2d");
    g.clearRect(0, 0, 1024, 160);
    g.font = "bold 92px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "#b98cff"; g.shadowBlur = 28;
    g.fillStyle = "#f2cf7e"; g.fillText("VALHALLA", 512, 84);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(44, 6.9), new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false, depthWrite: false }));
    plate.rotation.y = Math.PI / 2; plate.position.set(23.4, -1.6, -34); body.add(plate);
  }

  /* downward docking beam toward the avenue (additive, soft edges) */
  const beamH = SHIP.y - 8;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 13, beamH, 28, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xb98cff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  beam.position.set(SHIP.x, beamH / 2, SHIP.z + 4); out.add(beam);
  const beamCore = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 3.2, beamH, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xf2cf7e, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  beamCore.position.copy(beam.position); out.add(beamCore);
  const pad = new THREE.Mesh(new THREE.RingGeometry(6, 14, 48), new THREE.MeshBasicMaterial({ color: 0xc9a6ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  pad.rotation.x = -Math.PI / 2; pad.position.set(SHIP.x, 0.06, SHIP.z + 4); out.add(pad);

  out.add(ship);

  /* slow hover bob, thruster pulse and nav-light blink, driven by three.js itself each frame the ship is drawn */
  const t0 = performance.now();
  ship.onBeforeRender = () => {
    if (!out.visible) return;
    const t = (performance.now() - t0) / 1000;
    const bob = reduce ? 0 : Math.sin(t * 0.55) * SHIP.bob;
    body.position.y = bob;
    if (!reduce) body.rotation.z = Math.sin(t * 0.31) * 0.012;
    const pulse = 0.75 + 0.25 * Math.sin(t * 2.2);
    beam.material.opacity = 0.16 + 0.08 * pulse; beamCore.material.opacity = 0.22 + 0.1 * pulse;
    pad.material.opacity = 0.38 + 0.18 * pulse;
    navs.forEach((n, i) => { const on = reduce ? 1 : (Math.sin(t * 3 + i * 1.7) > -0.2 ? 1 : 0.25); n.halo.material.opacity = on; });
  };

  return {
    group: ship,
    info: () => ({ length: SHIP.length, beam: SHIP.beam, height: SHIP.height, position: ship.getWorldPosition(new THREE.Vector3()).toArray(), visible: out.visible && ship.visible })
  };
}
