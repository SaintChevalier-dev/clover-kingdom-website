/* Sage hands (2026-12-10, realism pass).
   The Meshy mesh fused her fingers into one low-poly paddle (~260 vertices a hand), so no bone posing could make a real hand.
   tools/sage-hands-bake.py now ships a real five-finger hand per side inside her GLB (node "SageHands": MakeHuman CC0 hands retargeted
   onto her EXISTING bind skeleton and skinned to her existing Hand / finger / thumb bones; no new bones, no re-rig). At load this:
     1. gives SageHands a skin material (warm sheen for the soft light-through-skin look, vertex colours for nails, tips and palm),
     2. hides the old paddle: body triangles whose three corners are hand-skinned and past the dark wrist cuff are dropped from the
        body's index (the cuff and bracer stay; the new wrist tucks inside the cuff).
   ?hands=old shows the old paddle and hides the new hands, for comparison. */
export function installHands(THREE, root, opts = {}) {
  let base = null, hands = null;
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    if (/^SageHands/.test(o.name) || (o.parent && /^SageHands/.test(o.parent.name))) hands = hands || o;
    else if (!base && o.skeleton && o.skeleton.bones.some((b) => /RightHandIndex1$/.test(b.name))) base = o;
  });
  if (!base || !hands) return null;
  if (opts.old) { hands.visible = false; return { old: true }; }
  /* review only: ?iso=hands shows only the new hands, ?iso=body shows only the body (to find which mesh a wrist shard belongs to) */
  const iso = typeof location !== "undefined" ? new URLSearchParams(location.search).get("iso") : null;
  if (iso === "hands") base.visible = false; else if (iso === "body") hands.visible = false;
  const skin = opts.skin || [138, 102, 82];
  const c = new THREE.Color().setRGB(skin[0] / 255, skin[1] / 255, skin[2] / 255, THREE.SRGBColorSpace);
  hands.material = new THREE.MeshPhysicalMaterial({ color: c, vertexColors: true, roughness: 0.5, metalness: 0,
    sheen: 0.6, sheenRoughness: 0.42, sheenColor: new THREE.Color(0.85, 0.4, 0.3), clearcoat: 0.06, clearcoatRoughness: 0.55,
    envMapIntensity: opts.env != null ? opts.env : 0.55 });
  hands.castShadow = true; hands.receiveShadow = true; hands.frustumCulled = false;
  const sk = base.skeleton, bones = sk.bones, nm = (b) => b.name.replace(/^mixamorig:?/, "");
  const g = base.geometry, P = g.attributes.position, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
  const _m = new THREE.Matrix4();
  const bpos = (n) => { const i = bones.findIndex((b) => nm(b) === n); if (i < 0) return null; _m.copy(sk.boneInverses[i]).invert().premultiply(base.bindMatrixInverse); return new THREE.Vector3().setFromMatrixPosition(_m); };
  const cut = opts.cut != null ? opts.cut : 0.003; /* just past the cuff line: drops the old paddle, keeps the dark cuff (?handcut= tunes) */
  const tests = [], hw = [];
  for (const side of ["Left", "Right"]) {
    const H = bpos(side + "Hand"), M1 = bpos(side + "HandMiddle1"); if (!H || !M1) continue;
    const X = M1.clone().sub(H).normalize();
    const set = new Set(bones.map((b, i) => (nm(b).startsWith(side + "Hand") ? i : -1)).filter((i) => i >= 0));
    tests.push((v) => {
      const dx = P.getX(v) - H.x, dy = P.getY(v) - H.y, dz = P.getZ(v) - H.z;
      if (dx * dx + dy * dy + dz * dz > 0.0625 || dx * X.x + dy * X.y + dz * X.z < cut) return false;
      let w = 0; for (let k = 0; k < 4; k++) if (set.has(SI.getComponent(v, k))) w += SW.getComponent(v, k);
      return w > 0.25;
    });
    hw.push((v) => {
      const dx = P.getX(v) - H.x, dy = P.getY(v) - H.y, dz = P.getZ(v) - H.z;
      if (dx * dx + dy * dy + dz * dz > 0.0625) return 0;
      let w = 0; for (let k = 0; k < 4; k++) if (set.has(SI.getComponent(v, k))) w += SW.getComponent(v, k);
      return w;
    });
  }
  const flag = new Uint8Array(P.count), hand = new Float32Array(P.count); for (let v = 0; v < P.count; v++) { flag[v] = tests.some((t) => t(v)) ? 1 : 0; hand[v] = Math.max(0, ...hw.map((f) => f(v))); }
  const I = g.index, keep = []; let dropped = 0;
  /* Dec 10 (Saint Chevalier: pale shards at the wrists): a paddle triangle with only one or two hand-skinned corners survives the all-three test above and is
     drawn as a long flat sheet of old skin hanging below the cuff (up to 10 cm on the left). The cuff and bracer triangles that border the cut are
     small (about 2 cm at most), so any triangle that touches the hand and has an edge past SHARD, or whose three corners are all hand-skinned (it only survived by sitting on the cut line), is a leftover shard and goes too. ?shards=1 keeps them. */
  const SHARD = opts.shard != null ? opts.shard : 0.025, ed = (u, v) => Math.hypot(P.getX(u) - P.getX(v), P.getY(u) - P.getY(v), P.getZ(u) - P.getZ(v));
  let shards = 0;
  /* Dec 10 last pass: the left wrist kept small pale slivers and a tiny spike, leftover paddle skin under 2.5 cm. They are skin-coloured in her
     texture (mean brightness about 110-135) while the dark cuff triangles are darker (about 14-86), so a triangle that touches the hand, is
     skin-coloured and has an edge past 0.6 cm is a sliver too. The dark cuff band stays, so the wrist looks like main's. */
  const UV = g.attributes.uv, im = base.material && base.material.map && base.material.map.image; let px = null, IW = 0, IH = 0;
  try {
    if (UV && im && (im.width || im.videoWidth)) {
      IW = im.width || im.videoWidth; IH = im.height || im.videoHeight;
      const cv = (typeof OffscreenCanvas !== "undefined") ? new OffscreenCanvas(IW, IH) : Object.assign(document.createElement("canvas"), { width: IW, height: IH });
      const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(im, 0, 0); px = cx.getImageData(0, 0, IW, IH).data;
    }
  } catch (e) { px = null; }
  const lum = (v) => { if (!px) return -1; const x = Math.min(IW - 1, Math.floor(((UV.getX(v) % 1) + 1) % 1 * IW)), y = Math.min(IH - 1, Math.floor(((UV.getY(v) % 1) + 1) % 1 * IH)); const o = (y * IW + x) * 4; return (px[o] + px[o + 1] + px[o + 2]) / 3; };
  const LUM = 100, SLIVER = 0.006;
  for (let t = 0; t < I.count; t += 3) {
    const a = I.getX(t), b = I.getX(t + 1), d = I.getX(t + 2);
    if (flag[a] && flag[b] && flag[d]) { dropped++; continue; }
    if (!opts.keepShards && (flag[a] || flag[b] || flag[d]) && (Math.max(ed(a, b), ed(b, d), ed(a, d)) > SHARD || Math.min(hand[a], hand[b], hand[d]) > 0.3 || ((lum(a) + lum(b) + lum(d)) / 3 > LUM && Math.max(ed(a, b), ed(b, d), ed(a, d)) > SLIVER))) { shards++; dropped++; continue; }
    keep.push(a, b, d);
  }
  g.setIndex(keep);
  return { mesh: hands, dropped, shards };
}
