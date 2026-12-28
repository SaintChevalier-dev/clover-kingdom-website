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
const HAIR_FRAG_HEAD = `varying float vHairW;
varying vec3 vHairP;
uniform vec3 uHairKey;
uniform float uHairSpec;
uniform float uHairStrand;
float hrH( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
float hrN( vec2 x ) { vec2 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hrH( i ), hrH( i + vec2( 1, 0 ) ), f.x ), mix( hrH( i + vec2( 0, 1 ) ), hrH( i + vec2( 1, 1 ) ), f.x ), f.y ); }
`;
/* strands and clumps: the painted hair is one smooth shell, so locks never separated. Darken thin strands and the gaps between clumps
   (an ambient-occlusion stand-in) along the fall direction; brightness only, the golden hue is untouched. */
const HAIR_STRANDS = `#include <map_fragment>
  float hrM = smoothstep( 0.03, 0.25, vHairW ) * uHairStrand;
  float hrAng = atan( vHairP.x, vHairP.z );
  if ( hrM > 0.0 ) {
    float st = hrN( vec2( hrAng * 70.0, vHairP.y * 5.0 ) ) * 0.6 + hrN( vec2( hrAng * 160.0, vHairP.y * 9.0 ) ) * 0.4;
    float cl = hrN( vec2( hrAng * 12.0 + vHairP.y * 2.0, vHairP.y * 1.4 ) );
    float ao = ( 0.8 + 0.2 * st ) * ( 0.7 + 0.3 * smoothstep( 0.22, 0.7, cl ) );
    diffuseColor.rgb *= mix( 1.0, ao, hrM );
  }`;
/* anisotropic (Kajiya-Kay style) highlight: a band across the locks from the candle key, a bright primary lobe and a softer golden
   secondary, the tangent along the fall and jittered per strand so the band breaks up like real hair */
const HAIR_SPEC = `#include <lights_fragment_end>
  if ( hrM > 0.0 && uHairSpec > 0.0 ) {
    vec3 hrTd = normalize( ( viewMatrix * vec4( 0.0, -1.0, 0.0, 0.0 ) ).xyz );
    vec3 hrT = normalize( hrTd - normal * dot( normal, hrTd ) + vec3( 1e-4 ) );
    float hrJ = hrN( vec2( hrAng * 110.0, vHairP.y * 7.0 ) ) - 0.5;
    vec3 hrL = normalize( ( viewMatrix * vec4( uHairKey, 1.0 ) ).xyz + vViewPosition );
    vec3 hrHv = normalize( hrL + geometryViewDir );
    float hrNL = saturate( dot( normal, hrL ) * 0.6 + 0.4 );
    vec3 t1 = normalize( hrT + normal * ( 0.1 + hrJ * 0.35 ) ), t2 = normalize( hrT + normal * ( -0.15 + hrJ * 0.35 ) );
    float d1 = dot( t1, hrHv ), d2 = dot( t2, hrHv );
    float s1 = pow( sqrt( max( 0.0, 1.0 - d1 * d1 ) ), 140.0 ), s2 = pow( sqrt( max( 0.0, 1.0 - d2 * d2 ) ), 30.0 );
    reflectedLight.directSpecular += ( vec3( 1.0, 0.86, 0.58 ) * s1 * 0.22 + diffuseColor.rgb * s2 * 0.55 ) * hrNL * uHairSpec * hrM;
  }`;
export function installHair(THREE, root, opts = {}) {
  let mesh = null;
  root.traverse((o) => { if (!mesh && o.isSkinnedMesh && o.geometry && (o.geometry.attributes._hairw || o.geometry.attributes.hairW)) mesh = o; });
  if (!mesh || Array.isArray(mesh.material)) return null;
  const g = mesh.geometry; if (!g.attributes.hairW) { g.setAttribute("hairW", g.attributes._hairw); g.deleteAttribute("_hairw"); }
  const U = { uHairOff: { value: new THREE.Vector3() }, uHairT: { value: 0 }, uHairWave: { value: new THREE.Vector3(0.007, 0.003, 0.009) },
    /* pass 2: head centre (bind space) for strand coordinates, the key light (world) for the anisotropic highlight */
    uHairC: { value: new THREE.Vector3(0, 1.5, 0) }, uHairKey: { value: new THREE.Vector3(-1.9, 3.7, 2.4) }, uHairSpec: { value: opts.spec != null ? opts.spec : 1 }, uHairStrand: { value: opts.strand != null ? opts.strand : 1 } };
  {
    const sk = mesh.skeleton, i = sk ? sk.bones.findIndex((b) => /^mixamorig:?Head$/i.test(b.name)) : -1;
    if (i >= 0) { const m = sk.boneInverses[i].clone().invert().premultiply(mesh.bindMatrixInverse); U.uHairC.value.setFromMatrixPosition(m); }
  }
  const mat = mesh.material;
  const vpatch = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = "attribute float hairW;\nvarying float vHairW;\nvarying vec3 vHairP;\nuniform vec3 uHairOff;\nuniform float uHairT;\nuniform vec3 uHairWave;\nuniform vec3 uHairC;\n" + sh.vertexShader.replace("#include <skinning_vertex>", `#include <skinning_vertex>
  vHairW = hairW;
  vHairP = position - uHairC;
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
  };
  const hook = (sh) => {
    vpatch(sh);
    /* a touch more sheen on the hair lengths (real hair is glossier than the baked roughness reads); hue untouched (pure golden) */
    sh.fragmentShader = HAIR_FRAG_HEAD + sh.fragmentShader
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.72, smoothstep( 0.04, 0.35, vHairW ) );")
      .replace("#include <map_fragment>", HAIR_STRANDS)
      .replace("#include <lights_fragment_end>", HAIR_SPEC);
  };
  /* chain with any other skin-shader hook (the painted eyelids also patch this material) */
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); hook(sh); };
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => "";
  mat.customProgramCacheKey = () => prevKey() + "|sage-hair-4";
  mat.needsUpdate = true;
  mat.userData.hairHook = hook;

  /* pass 2: the shadow pass draws the same swayed hair (the key light's shadow map used the rigid pose, so her hair's shadow froze) */
  if (opts.shadow !== false) {
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    dm.onBeforeCompile = (sh) => vpatch(sh);
    dm.customProgramCacheKey = () => "sage-hair-depth-1";
    mesh.customDepthMaterial = dm;
  }

  let head = null; root.traverse((o) => { if (!head && o.isBone && /^mixamorig:?Head$/i.test(o.name)) head = o; });
  const S = { p: new THREE.Vector3(), v: new THREE.Vector3(), last: null, t: 0, k: 26, c: 4.2, max: 0.07 };
  const hp = new THREE.Vector3(), inv = new THREE.Quaternion(), vel = new THREE.Vector3(), acc = new THREE.Vector3(), prevVel = new THREE.Vector3();
  let lastYaw = null;
  return {
    uniforms: U, state: S,
    /* pass 3: give another material (the hair cards and their shadow material) the very same sway, so the loose strands move with the shell */
    flow(m, key) { const prev = m.onBeforeCompile; m.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); vpatch(sh); };
      const pk = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => ""; m.customProgramCacheKey = () => pk() + "|sage-hair-flow-" + (key || "x"); m.needsUpdate = true; return m; },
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
