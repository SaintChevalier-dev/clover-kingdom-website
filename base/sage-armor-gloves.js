/* Sage armored gloves (2026-12-11, Jacob: "the glove is black and the armor is only on the top of the hand ... and down along the fingers, but only on the back").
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
  return { parts: parts.length, hidHands: !!hands };
}
