/* Sage flowing hair (2026-12-10, realism pass).
   Her hair is part of the Meshy body shell with no hair bones, so it was rigid. tools/sage-hair-bake.py baked a hair-flow weight per
   vertex (_HAIRW: 0 at the scalp, 1 at the ends, only where the texture is her golden hair). This adds secondary motion in the skin
   shader, after skinning, in her own body frame:
     - follow-through: a damped spring per axis is driven by how her head actually moves (walk, turns, sitting, rising), so the lengths
       lag, swing past and settle;
     - a slow idle breeze (two incommensurate sines) and a travelling wave down the length, so it never freezes and strands at
       different heights move out of phase (reads as flowing, not as one rigid sheet);
     - weight^1.6 so roots barely move and the ends swing most; offsets stay a few cm, so the hair never leaves her shoulders.
   ?hair=0 turns it off. Colour is untouched (pure golden, from her texture). */
export function installHair(THREE, root, opts = {}) {
  let mesh = null;
  root.traverse((o) => { if (!mesh && o.isSkinnedMesh && o.geometry && (o.geometry.attributes._hairw || o.geometry.attributes.hairW)) mesh = o; });
  if (!mesh || Array.isArray(mesh.material)) return null;
  const g = mesh.geometry; if (!g.attributes.hairW) { g.setAttribute("hairW", g.attributes._hairw); g.deleteAttribute("_hairw"); }
  const U = { uHairOff: { value: new THREE.Vector3() }, uHairT: { value: 0 }, uHairWave: { value: new THREE.Vector3(0.007, 0.003, 0.009) } };
  const mat = mesh.material;
  const hook = (sh) => {
    sh.uniforms.uHairOff = U.uHairOff; sh.uniforms.uHairT = U.uHairT; sh.uniforms.uHairWave = U.uHairWave;
    sh.vertexShader = "attribute float hairW;\nvarying float vHairW;\nuniform vec3 uHairOff;\nuniform float uHairT;\nuniform vec3 uHairWave;\n" + sh.vertexShader.replace("#include <skinning_vertex>", `#include <skinning_vertex>
  vHairW = hairW;
  if ( hairW > 0.001 ) {
    float hw = pow( hairW, 1.6 );
    float ph = uHairT * 1.45 + position.y * 14.0 + position.x * 9.0;
    vec3 hoff = uHairOff * hw;
    hoff.x += ( sin( ph ) + 0.5 * sin( ph * 1.93 + 0.7 ) ) * uHairWave.x * hw;
    hoff.z += ( sin( ph * 0.81 + 1.3 ) + 0.4 * sin( ph * 2.3 + 2.1 ) ) * uHairWave.z * hw;
    hoff.y += uHairWave.y * hw * sin( ph * 0.6 + 0.4 ) - 0.12 * length( hoff.xz );
    /* locks resting on her chest can't swing back into the plate, the back fall can't swing forward into her back */
    float fr = smoothstep( 0.04, 0.09, position.z ), bk = smoothstep( -0.03, -0.08, position.z );
    hoff.z = mix( hoff.z, max( hoff.z, -0.004 ), fr );
    hoff.z = mix( hoff.z, min( hoff.z, 0.004 ), bk );
    transformed += hoff;
  }`);
    /* a touch more sheen on the hair lengths (real hair is glossier than the baked roughness reads); colour untouched */
    sh.fragmentShader = "varying float vHairW;\n" + sh.fragmentShader.replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.72, smoothstep( 0.04, 0.35, vHairW ) );");
  };
  /* chain with any other skin-shader hook (the painted eyelids also patch this material) */
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); hook(sh); };
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => "";
  mat.customProgramCacheKey = () => prevKey() + "|sage-hair-3";
  mat.needsUpdate = true;
  mat.userData.hairHook = hook;

  let head = null; root.traverse((o) => { if (!head && o.isBone && /^mixamorig:?Head$/i.test(o.name)) head = o; });
  const S = { p: new THREE.Vector3(), v: new THREE.Vector3(), last: null, t: 0, k: 26, c: 4.2, max: 0.07 };
  const hp = new THREE.Vector3(), inv = new THREE.Quaternion(), vel = new THREE.Vector3(), acc = new THREE.Vector3(), prevVel = new THREE.Vector3();
  let lastYaw = null;
  return {
    uniforms: U, state: S,
    /* call once per frame after the skeleton is posed. wrap = Sage's wrapper group (her frame), dt seconds. */
    update(dt, wrap, still) {
      if (!head || dt <= 0) return;
      S.t += dt; U.uHairT.value = S.t;
      head.getWorldPosition(hp); wrap.getWorldQuaternion(inv).invert();
      if (!S.last) { S.last = hp.clone(); return; }
      vel.copy(hp).sub(S.last).divideScalar(dt); S.last.copy(hp);
      acc.copy(vel).sub(prevVel).divideScalar(dt); prevVel.copy(vel);
      acc.applyQuaternion(inv); /* head acceleration in her frame */
      if (acc.length() > 40) acc.setLength(40);
      /* turning: centrifugal swing outward and a lag against the turn */
      const e = new THREE.Euler().setFromQuaternion(wrap.getWorldQuaternion(new THREE.Quaternion()), "YXZ");
      let yawV = 0; if (lastYaw != null) { let d = e.y - lastYaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; yawV = d / dt; } lastYaw = e.y;
      /* breeze: slow, small, always on (room draught + her own breathing) */
      const bx = 0.020 * Math.sin(S.t * 0.53) + 0.010 * Math.sin(S.t * 1.31 + 1.1);
      const bz = -0.016 + 0.014 * Math.sin(S.t * 0.41 + 0.6) + 0.006 * Math.sin(S.t * 1.7);
      const vl = vel.clone().applyQuaternion(inv); /* head velocity in her frame: moving hair trails behind */
      const fx = -acc.x * 0.03 + yawV * 0.03 + (bx - 0.02 * vl.x) * S.k, fy = -acc.y * 0.02, fz = -acc.z * 0.03 + (bz - 0.028 * Math.max(-1.5, Math.min(1.5, vl.z))) * S.k;
      const h = Math.min(dt, 1 / 30), n = Math.max(1, Math.ceil(dt / h));
      for (let i = 0; i < n; i++) {
        const st = dt / n;
        S.v.x += (fx - S.k * S.p.x - S.c * S.v.x) * st; S.v.y += (fy - S.k * S.p.y - S.c * S.v.y) * st; S.v.z += (fz - S.k * S.p.z - S.c * S.v.z) * st;
        S.p.addScaledVector(S.v, st);
      }
      if (S.p.length() > S.max) S.p.setLength(S.max);
      /* the ends shouldn't push forward into her back or chest plate: bias back, never far forward */
      U.uHairOff.value.set(S.p.x, Math.max(-0.02, Math.min(0.012, S.p.y)), Math.max(-0.065, Math.min(0.025, S.p.z)));
      U.uHairWave.value.set(still ? 0.007 : 0.011, 0.003, still ? 0.009 : 0.013);
    },
  };
}
