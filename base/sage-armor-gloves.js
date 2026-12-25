/* Sage armored gloves (2026-12-11, Saint Chevalier: "the glove is black and the armor is only on the top of the hand ... and down along the fingers, but only on the back").
   The gauntlets are modelled in Blender (tools/sage-gauntlets-blender.py) and baked into her GLB by tools/sage-gauntlets-inject.py as node
   "SageGauntlets" on her existing skin: a fitted black glove over the whole hand (her real five-finger hand surface, 0.9 mm out) and sculpted
   white-and-gold plates only on the back of the hand and the backs of the fingers and thumb, each plate rigid to its own bone.
   At load this hides the bare SageHands skin (it sits inside the glove) and gives the three parts their final materials.
   ?gauntlets=0 shows the bare hands again for comparison. */
export function installArmorGloves(THREE, root, opts = {}) {
  let g = null, hands = null;
  root.traverse((o) => {
    if (/^SageGauntlets$/.test(o.name) || (o.parent && /^SageGauntlets$/.test(o.parent.name) && o.isMesh)) g = g || o;
    if (o.isSkinnedMesh && (/^SageHands/.test(o.name) || (o.parent && /^SageHands/.test(o.parent.name)))) hands = hands || o;
  });
  if (!g) return null;
  const parts = []; (g.isMesh ? [g] : []).concat(g.children || []).forEach((o) => { if (o.isMesh && !parts.includes(o)) parts.push(o); });
  if (opts.off) { g.visible = false; return { off: true }; }
  if (hands) hands.visible = false;
  const env = opts.env != null ? opts.env : 0.55;
  for (const o of parts) {
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    const m0 = o.material, nm = (m0 && m0.name) || "";
    const base = { normalMap: m0.normalMap || null, normalScale: m0.normalScale ? m0.normalScale.clone() : undefined, envMapIntensity: env };
    let m;
    if (/Armor/.test(nm)) m = new THREE.MeshPhysicalMaterial({ ...base, color: new THREE.Color().setRGB(201 / 255, 186 / 255, 168 / 255, THREE.SRGBColorSpace), metalness: 0.18, roughness: 0.36, roughnessMap: m0.roughnessMap || null, clearcoat: 0.35, clearcoatRoughness: 0.28 });
    else if (/Gold/.test(nm)) m = new THREE.MeshPhysicalMaterial({ ...base, color: new THREE.Color().setRGB(176 / 255, 140 / 255, 88 / 255, THREE.SRGBColorSpace), metalness: 0.85, roughness: 0.3, clearcoat: 0.2, clearcoatRoughness: 0.3, envMapIntensity: env * 1.4 });
    else m = new THREE.MeshPhysicalMaterial({ ...base, color: new THREE.Color().setRGB(24 / 255, 22 / 255, 21 / 255, THREE.SRGBColorSpace), metalness: 0, roughness: 0.58, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0.25, 0.24, 0.23) });
    m.name = nm; o.material = m;
  }
  let cuffs = 0;
  if (opts.cuff !== false) { try { cuffs = addWristCuffs(THREE, root, parts); } catch (e) { console.warn("ckw: wrist cuffs", e); } }
  return { parts: parts.length, hidHands: !!hands, cuffs };
}

/* Wrist cuffs (2026-12-13, Saint Chevalier: "both wrists are missing from the avatar").
   Root cause: the glove surface (and the real hand under it) only begins at the hand bone, tapering to a 1-2 cm stub, while the armoured
   bracer ends about 0-4 cm above it with a 5-6 cm wide opening, and installHands drops the old paddle skin that used to bridge the two
   (handcut -0.006 with gauntlets). So the hand hung off the bracer on a hair-thin neck with a visible gap: no wrist.
   Fix: a fitted black glove cuff per side, a tapered elliptical sleeve skinned to the Hand and ForeArm bones, running from inside the bracer (7 cm up
   the forearm line) to just inside the glove's wrist ring. Its end ellipse is measured from the real glove vertices, so it fits either hand
   in any pose (it moves with the hand bone). Same black glove material as the glove. ?cuff=0 (opts.cuff=false) compares. */
function addWristCuffs(THREE, root, parts) {
  const bone = (n) => { let r = null; root.traverse((o) => { if (!r && o.isBone && o.name.replace(/^mixamorig:?/, "") === n) r = o; }); return r; };
  const glove = parts.find((o) => !/Armor|Gold/.test((o.material && o.material.name) || "")) || parts[0];
  const mat = glove.material.clone(); mat.side = THREE.DoubleSide; mat.name = "GloveCuff";
  let made = 0;
  for (const side of ["Left", "Right"]) {
    const H = bone(side + "Hand"), F = bone(side + "ForeArm"); if (!H || !F) continue;
    /* everything is measured in the BIND pose (raw vertices x bindMatrix, bone bind positions from the inverse bind matrices), so it is right
       whatever pose the skeleton holds at load, and the sleeve is skinned with the same bind data as the glove */
    const sk = glove.skeleton, hi = sk.bones.indexOf(H), fi = sk.bones.indexOf(F); if (hi < 0 || fi < 0) continue;
    const bindPos = (i) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(sk.boneInverses[i]).invert());
    const hp = bindPos(hi), ax = hp.clone().sub(bindPos(fi)).normalize();
    /* wrist slice of the glove: vertices within 6 mm of the hand bone along the forearm axis */
    const pts = [], tmp = new THREE.Vector3(), seen = new Set();
    for (const m of parts) {
      const g = m.geometry, n = g.attributes.position.count, idx = g.index, used = new Uint8Array(n); if (idx) for (let i = 0; i < idx.count; i++) used[idx.getX(i)] = 1; else used.fill(1);
      for (let i = 0; i < n; i++) {
        if (!used[i]) continue;
        tmp.fromBufferAttribute(g.attributes.position, i); tmp.applyMatrix4(m.bindMatrix || m.matrix);
        const d = tmp.clone().sub(hp), t = d.dot(ax); if (Math.abs(t) > 0.006) continue;
        const rad = d.sub(ax.clone().multiplyScalar(t)).length(); if (rad > 0.05) continue;
        pts.push(tmp.clone());
      }
    }
    if (pts.length < 12) continue;
    const c = new THREE.Vector3(); pts.forEach((p) => c.add(p)); c.multiplyScalar(1 / pts.length);
    const c0 = c.clone().sub(hp); c0.sub(ax.clone().multiplyScalar(c0.dot(ax))); const ctr = hp.clone().add(c0);
    /* principal axes of the slice in the plane across the forearm */
    let u = new THREE.Vector3(), w = new THREE.Vector3(), Sxx = 0, Sxy = 0, Syy = 0;
    const e1 = new THREE.Vector3().crossVectors(ax, Math.abs(ax.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize(), e2 = new THREE.Vector3().crossVectors(ax, e1).normalize();
    for (const p of pts) { const d = p.clone().sub(c); const x = d.dot(e1), y = d.dot(e2); Sxx += x * x; Sxy += x * y; Syy += y * y; }
    const ang = 0.5 * Math.atan2(2 * Sxy, Sxx - Syy);
    u = e1.clone().multiplyScalar(Math.cos(ang)).add(e2.clone().multiplyScalar(Math.sin(ang))); w = new THREE.Vector3().crossVectors(ax, u).normalize();
    let a = 0, b = 0; for (const p of pts) { const d = p.clone().sub(c); a = Math.max(a, Math.abs(d.dot(u))); b = Math.max(b, Math.abs(d.dot(w))); }
    /* wrist ellipse: slightly inside the glove at the hand end, flaring a little to fit under the bracer */
    a = Math.max(a * 0.92, 0.02); b = Math.max(b * 0.92, 0.014);
    /* rings from the wrist (hand bone) back up under the bracer; weights blend hand -> forearm so the sleeve bends with the wrist like skin
       instead of sticking out of the bracer when the hand tilts */
    const R = [[0.004, 1.0, 1.0], [-0.005, 1.04, 1.0], [-0.02, 1.16, 0.7], [-0.04, 1.32, 0.35], [-0.07, 1.4, 0.0]], N = 28, pos = [], ind = [], si = [], sw = [];
    const toLocal = new THREE.Matrix4().copy(glove.bindMatrix).invert();
    for (const [t, k, wh] of R) for (let j = 0; j < N; j++) {
      const th = j / N * Math.PI * 2, p = ctr.clone().add(ax.clone().multiplyScalar(t)).add(u.clone().multiplyScalar(Math.cos(th) * a * k)).add(w.clone().multiplyScalar(Math.sin(th) * b * k));
      p.applyMatrix4(toLocal); pos.push(p.x, p.y, p.z); si.push(hi, fi, 0, 0); sw.push(wh, 1 - wh, 0, 0);
    }
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < N; j++) { const p = i * N + j, q = i * N + (j + 1) % N; ind.push(p, q, p + N, q, q + N, p + N); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(ind); geo.computeVertexNormals();
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sw, 4));
    const cuff = new THREE.SkinnedMesh(geo, mat); cuff.name = "SageWristCuff" + side; cuff.castShadow = true; cuff.receiveShadow = true; cuff.frustumCulled = false;
    cuff.position.copy(glove.position); cuff.quaternion.copy(glove.quaternion); cuff.scale.copy(glove.scale);
    glove.parent.add(cuff); cuff.updateMatrixWorld(true); cuff.bind(sk, glove.bindMatrix);
    made++;
    root.userData["wristCuff" + side] = { a: +a.toFixed(4), b: +b.toFixed(4), n: pts.length };
  }
  return made;
}
