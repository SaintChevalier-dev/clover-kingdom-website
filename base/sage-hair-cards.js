/* Sage hair cards (2026-12-10, realism pass 3).
   Her hair is one painted shell fused into the body, so its outline was a hard solid edge. This grows real strand cards over it at load,
   with no new download: thin ribbons that follow the shell's own surface downward (a few mm proud of it), carry a strand texture drawn
   on a canvas here (alpha strands, tapered tips, soft card edges), take their colour from her own hair texture at each point (so the
   gold is exactly hers), and are skinned with the shell's own bone weights. The pass-1 flow (sway, head motion, breeze, armour clamps)
   is applied to them through sage-hair.js, so cards and shell move together. Some cards are "loose": a little further out and running
   a few cm past the shell's ends, which gives the silhouette soft, broken edges. A short fringe along the hairline also hides the light
   patch the Meshy texture left at her parting (her face is untouched).
   Cutout alpha (alphaTest, plus alpha-to-coverage with MSAA on desktop): no sorting artifacts. Phones get fewer cards and a smaller
   texture. ?cards=0 off; ?p3=0 = pass 2. */
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function strandTexture(THREE, W, H) {
  const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  g.clearRect(0, 0, W, H);
  const R = rng(7), cols = 4, cw = W / cols;
  for (let k = 0; k < cols; k++) {
    const n = Math.round(cw * (1.5 + 0.25 * k));
    for (let i = 0; i < n; i++) {
      /* denser in the middle of a card, sparse at its edges: soft sides */
      const u = 0.5 + (R() - 0.5) * (R() < 0.75 ? 0.62 : 0.98);
      const x0 = k * cw + u * cw, y0 = H * (0.0 + R() * 0.12), y1 = H * (0.62 + R() * 0.38);
      const sway = (R() - 0.5) * cw * 0.18, lw = Math.max(0.6, (0.5 + R() * 1.1) * W / 256), shade = 150 + Math.floor(R() * 105), a = 0.75 + R() * 0.25;
      const segs = 10;
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs, t1 = (s + 1) / segs;
        const xa = x0 + sway * Math.sin(t0 * 3.1), xb = x0 + sway * Math.sin(t1 * 3.1);
        g.strokeStyle = `rgba(${shade},${shade},${shade},${(a * (1 - 0.4 * t1 * t1)).toFixed(3)})`;
        g.lineWidth = lw * (1 - 0.7 * t0);
        g.beginPath(); g.moveTo(xa, y0 + (y1 - y0) * t0); g.lineTo(xb, y0 + (y1 - y0) * t1); g.stroke();
      }
    }
  }
  /* roots fade in, so a card melts into the shell where it starts */
  g.globalCompositeOperation = "destination-in";
  const gr = g.createLinearGradient(0, 0, 0, H * 0.14); gr.addColorStop(0, "rgba(0,0,0,0.15)"); gr.addColorStop(1, "rgba(0,0,0,1)");
  g.fillStyle = gr; g.fillRect(0, 0, W, H * 0.14); g.globalCompositeOperation = "source-over";
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4;
  return t;
}

export function installHairCards(THREE, root, hair, opts = {}) {
  let body = null;
  root.traverse((o) => { if (!body && o.isSkinnedMesh && o.geometry && o.geometry.attributes.hairW) body = o; });
  if (!body || !hair) return null;
  const lite = !!opts.lite, g = body.geometry, A = g.attributes;
  const P = A.position, N = A.normal, HW = A.hairW, SKW = A.skinW, UV = A.uv, SI = A.skinIndex, SW = A.skinWeight;
  const sk = body.skeleton, bones = sk.bones;
  const hi = bones.findIndex((b) => /^mixamorig:?Head$/i.test(b.name)), ni = bones.findIndex((b) => /^mixamorig:?Neck$/i.test(b.name));
  if (hi < 0) return null;
  const hc = new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[hi].clone().invert().premultiply(body.bindMatrixInverse));
  /* her own texture, for colour: drawn small once */
  let pix = null, TW = 0, TH = 0;
  try { const im = body.material.map && body.material.map.image; if (im) { TW = 256; TH = 256; const c = document.createElement("canvas"); c.width = TW; c.height = TH; const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, TW, TH); pix = x.getImageData(0, 0, TW, TH).data; } } catch (e) { pix = null; }
  const col = (i) => { if (!pix) return [0.78, 0.6, 0.35]; const u = ((UV.getX(i) % 1) + 1) % 1, v = ((UV.getY(i) % 1) + 1) % 1; const k = (Math.min(TH - 1, Math.floor(v * TH)) * TW + Math.min(TW - 1, Math.floor(u * TW))) * 4; return [pix[k] / 255, pix[k + 1] / 255, pix[k + 2] / 255]; };
  const hsv = (c) => { const mx = Math.max(...c), mn = Math.min(...c), d = mx - mn + 1e-9; let h = mx === c[0] ? ((c[1] - c[2]) / d) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4; h *= 60; if (h < 0) h += 360; return [h, (mx - mn) / (mx + 1e-9), mx]; };
  /* hair membership: the baked flow weight below ear level, and above it (the scalp, where the flow weight is 0 by design) a golden
     texel on a Head/Neck-owned vertex that is not skin and not inside the face */
  const domHead = (i) => { let bw = 0, bi = -1; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; bi = SI.getComponent(i, k); } } return bi === hi || bi === ni; };
  const pts = [];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (y < hc.y - 0.5 || y > hc.y + 0.2) continue;
    if (SKW && SKW.getX(i) > 0.02) continue;
    let ok = HW.getX(i) > 0.05;
    if (!ok && y > hc.y - 0.06 && domHead(i)) {
      const inFace = z > hc.z + 0.03 && y < hc.y + 0.075 && Math.abs(x - hc.x) < 0.085;
      if (!inFace) { const [h, s, v] = hsv(col(i)); ok = h > 20 && h < 48 && s > 0.15 && s < 0.66 && v > 0.22; }
    }
    if (ok) pts.push(i);
  }
  if (pts.length < 200) return null;
  /* spatial hash */
  const C = 0.02, grid = new Map(), key = (a, b, c) => a * 73856093 ^ b * 19349663 ^ c * 83492791;
  for (const i of pts) { const k = key(Math.floor(P.getX(i) / C), Math.floor(P.getY(i) / C), Math.floor(P.getZ(i) / C)); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); }
  const near = (x, y, z, r, below) => { const cx = Math.floor(x / C), cy = Math.floor(y / C), cz = Math.floor(z / C); let best = -1, bd = r * r;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const l = grid.get(key(cx + a, cy + b, cz + c)); if (!l) continue;
      for (const i of l) { if (below != null && P.getY(i) > below) continue; const dx = P.getX(i) - x, dy = P.getY(i) - y, dz = P.getZ(i) - z, d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = i; } } }
    return best; };
  const R = rng(1234);
  const nCards = opts.count || (lite ? 120 : 260);
  const pos = [], nor = [], uv = [], hw = [], clr = [], sIdx = [], sWt = [], idx = [];
  const v3 = (i) => new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)), n3 = (i) => new THREE.Vector3(N.getX(i), N.getY(i), N.getZ(i)).normalize();
  const fringeN = lite ? 12 : 24;
  /* one ribbon: ids = shell vertex per point (skin weights, colour, flow), Q = card centre line, nOn = points that lie on the shell */
  const emit = (ids, Q, nOn, w0, flowBonus, wave = true) => {
    const wAmp = wave ? 0.003 + R() * 0.005 : 0, wFreq = 0.7 + R() * 0.5, wPh = R() * 6.28, colK = 0.92 + R() * 0.16, ucol = Math.floor(R() * 4);
    const base = pos.length / 3, L = Q.length;
    for (let k = 0; k < L; k++) {
      const i = ids[k], q = Q[k], nn = n3(i);
      const tg = Q[Math.min(L - 1, k + 1)].clone().sub(Q[Math.max(0, k - 1)]).normalize();
      const sd = new THREE.Vector3().crossVectors(tg, nn).normalize(), w = w0 * (1 - 0.45 * k / (L - 1));
      /* her hair is wavy: each card snakes a little sideways along its length (own phase and wavelength), growing toward the tip */
      const qq = q.clone().addScaledVector(sd, wAmp * Math.sin(k * wFreq + wPh) * Math.min(1, k / 3));
      const c = col(i).map((x) => Math.pow(Math.min(1, x * colK), 2.2));
      const flowW = Math.min(1, HW.getX(i) + (k >= nOn ? 0.12 * (k - nOn + 1) : 0) + flowBonus);
      for (const sgn of [-1, 1]) {
        pos.push(qq.x + sd.x * w * 0.5 * sgn, qq.y + sd.y * w * 0.5 * sgn, qq.z + sd.z * w * 0.5 * sgn);
        nor.push(nn.x, nn.y, nn.z); uv.push((ucol + (sgn < 0 ? 0.02 : 0.98)) / 4, 1 - k / (L - 1)); hw.push(flowW); clr.push(c[0], c[1], c[2]);
        for (let j = 0; j < 4; j++) { sIdx.push(SI.getComponent(i, j)); sWt.push(SW.getComponent(i, j)); }
      }
      if (k < L - 1) { const a = base + k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  };
  /* hairline: the Meshy texture left a jagged, light edge where her hair meets her forehead. Short cards laid ALONG the hairline
     (parting -> temple, on the hair side, overhanging the edge by a few mm) soften it. The face itself is not touched. */
  let hairline = 0;
  if (SKW && opts.hairline === true) { /* tried 2026-12-10: the skin mask stops below her real hairline, so these landed on the temples; off until a hairline mask is baked */
    const skinA = []; let topY = -1e9; for (let i = 0; i < P.count; i++) if (SKW.getX(i) > 0.25) { skinA.push(i); topY = Math.max(topY, P.getY(i)); }
    const skinP = skinA.filter((i) => P.getY(i) > topY - 0.04); /* the top band of her face skin: the forehead under the hairline */
    /* the edge band: where the baked skin mask fades out (it was smoothed across the hair boundary), above the brows */
    const HL = []; for (let i = 0; i < P.count; i++) { const w = SKW.getX(i), y = P.getY(i); if (w > 0.03 && w < 0.45 && y > topY - 0.05 && P.getZ(i) > hc.z + 0.02) HL.push(i); }
    for (const sgn of [-1, 1]) {
      const S = HL.filter((i) => (P.getX(i) - hc.x) * sgn > -0.006).sort((a, b) => (P.getX(a) - hc.x) * sgn - (P.getX(b) - hc.x) * sgn);
      if (S.length < 4) continue;
      const nL = lite ? 5 : 9;
      for (let c = 0; c < nL; c++) {
        let at = Math.floor(R() * S.length * 0.75); const ids = [S[at]];
        while (ids.length < 5) { const last = S[at]; let nx = -1; for (let j = at + 1; j < S.length; j++) { const d = v3(S[j]).distanceTo(v3(last)); if (d > 0.008) { nx = j; break; } } if (nx < 0) break; at = nx; ids.push(S[at]); }
        if (ids.length < 3) continue;
        /* centre line: a little proud of the scalp and nudged toward the face, so it overlaps the jagged edge */
        let Q = ids.map((i) => v3(i).addScaledVector(n3(i), 0.0035).add(new THREE.Vector3(0, -0.005, 0.003)));
        for (let it = 0; it < 2; it++) Q = Q.map((q, k) => (k === 0 || k === Q.length - 1) ? q : q.clone().add(Q[k - 1]).add(Q[k + 1]).multiplyScalar(1 / 3));
        emit(ids, Q, ids.length, 0.011 + R() * 0.006, 0, false); hairline++;
      }
    }
  }
  let made = 0, tries = 0;
  while (made < nCards && tries < nCards * 8) {
    tries++;
    const fringe = made < fringeN;
    let s = pts[Math.floor(R() * pts.length)];
    const sy = P.getY(s);
    if (fringe) {
      /* hairline: start just above the forehead / temples and fall to the sides of the face, over the painted parting patch */
      if (!(sy > hc.y + 0.05 && sy < hc.y + 0.13 && P.getZ(s) > hc.z + 0.02)) continue;
    } else if (sy < hc.y - 0.3 && R() < 0.7) continue; /* most cards start high, some mid-length (layering) */
    const loose = !fringe && R() < 0.3;
    const path = [s]; let p = v3(s);
    const step = 0.024, maxN = fringe ? 6 : 26;
    for (let k = 0; k < maxN; k++) {
      const nn = n3(path[path.length - 1]);
      /* down the surface; the fringe also drifts sideways, away from the face centre */
      const side = fringe ? Math.sign(p.x - hc.x || (R() - 0.5)) * 0.011 : 0;
      const t = near(p.x + side + nn.x * 0.002, p.y - step, p.z + nn.z * 0.002 - (fringe ? 0.004 : 0), 0.03, p.y - 0.004);
      if (t < 0) break; path.push(t); p = v3(t);
    }
    if (path.length < (fringe ? 3 : 4)) continue;
    /* points: on the shell, lifted along its normal (more for loose cards and further down the length); smoothed */
    const lift0 = (fringe ? 0.005 : 0.006) + R() * 0.005 + (loose ? 0.006 + R() * 0.01 : 0);
    let Q = path.map((i, k) => v3(i).addScaledVector(n3(i), lift0 * (0.6 + 0.8 * k / path.length)));
    for (let it = 0; it < 2; it++) Q = Q.map((q, k) => (k === 0 || k === Q.length - 1) ? q : q.clone().add(Q[k - 1]).add(Q[k + 1]).multiplyScalar(1 / 3));
    const ids = path.slice();
    if (loose || fringe) { /* run past the end: 1-2 free segments that carry on the last direction, drooping */
      const ext = 1 + Math.floor(R() * 2); const last = Q[Q.length - 1], dir = last.clone().sub(Q[Q.length - 2]).normalize();
      for (let e = 1; e <= ext; e++) { dir.y -= 0.25; dir.normalize(); Q.push(Q[Q.length - 1].clone().addScaledVector(dir, step * 0.9)); ids.push(ids[ids.length - 1]); }
    }
    emit(ids, Q, path.length, (fringe ? 0.012 : 0.016) + R() * (loose ? 0.014 : 0.02), loose ? 0.06 : 0);
    made++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(clr, 3));
  geo.setAttribute("hairW", new THREE.Float32BufferAttribute(hw, 1));
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(sIdx, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(sWt, 4));
  geo.setIndex(idx);
  const tex = strandTexture(THREE, lite ? 128 : 256, lite ? 256 : 512);
  /* the canvas texture is drawn with v=0 at the top (roots); cards run v 1 (root) -> 0 (tip) with flipY on */
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, color: (body.material.color || new THREE.Color(1, 1, 1)).clone(), roughness: 0.52, metalness: 0,
    side: THREE.DoubleSide, alphaTest: lite ? 0.38 : 0.45, alphaToCoverage: !lite && !!opts.msaa, envMapIntensity: body.material.envMapIntensity != null ? body.material.envMapIntensity : 1 });
  if (body.material.envMap) mat.envMap = body.material.envMap;
  hair.flow(mat, "cards");
  const fill = opts.fill; /* Sage-only camera fill (sage-skin.js), so the cards are lit like the shell under them */
  if (fill) { const prev = mat.onBeforeCompile; mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); sh.uniforms.uSkFill = fill;
    sh.fragmentShader = "uniform vec3 uSkFill;\n" + sh.fragmentShader.replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSkFill * ( 0.3 + 0.7 * saturate( dot( normal, geometryViewDir ) ) );"); };
    const pk = mat.customProgramCacheKey.bind(mat); mat.customProgramCacheKey = () => pk() + "|cards-fill"; }
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = "SageHairCards"; mesh.frustumCulled = false; mesh.renderOrder = 1;
  mesh.castShadow = !lite; mesh.receiveShadow = true;
  if (!lite) { const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.45, side: THREE.DoubleSide }); hair.flow(dm, "cards-depth"); mesh.customDepthMaterial = dm; }
  body.parent.add(mesh);
  mesh.position.copy(body.position); mesh.quaternion.copy(body.quaternion); mesh.scale.copy(body.scale);
  mesh.bind(sk, body.bindMatrix);
  return { mesh, cards: made, hairline, verts: pos.length / 3, hairPts: pts.length };
}
