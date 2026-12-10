/* Sage skin + camera fill (2026-12-10, realism pass 2).
   Her face is painted on the same Meshy material as the armour, hair and wings; tools/sage-skin-bake.py baked a skin mask per vertex
   (_SKINW, face + front of the neck) and her median skin colour (asset.extras.skinRGB). This patches the body shader and the real hands
   (base/sage-hands.js) with one shared skin model:
     - satin skin roughness with fine variation (not the plastic-matte 0.73 the bake left), procedural pores in the normal that only
       appear when a pixel is smaller than a pore (close-ups) and fade out at room distance (no shimmer);
     - a light subsurface stand-in: warm light bleeding through thin edges (rim) and a softer, redder terminator on skin;
     - a soft camera-side fill on her whole body, so her face never drops to black when the one candle key is behind her
       (photography's fill card; stronger on skin, gentle on the armour);
     - the hands take exactly her face colour (x the body tint) and the same shader, so they stop reading pink.
   ?skin=0 turns it all off (compare). */
const NOISE = `
float skH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float skN( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( skH( i ), skH( i + vec3( 1, 0, 0 ) ), f.x ), mix( skH( i + vec3( 0, 1, 0 ) ), skH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( skH( i + vec3( 0, 0, 1 ) ), skH( i + vec3( 1, 0, 1 ) ), f.x ), mix( skH( i + vec3( 0, 1, 1 ) ), skH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }
`;

function patch(mat, U, all, key) {
  const hook = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = (all ? "" : "attribute float skinW;\n") + "varying float vSkinW;\nvarying vec3 vSkP;\n" +
      sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n  vSkinW = ${all ? "1.0" : "skinW"};\n  vSkP = position;`);
    sh.fragmentShader = "varying float vSkinW;\nvarying vec3 vSkP;\nuniform vec3 uSkFill;\nuniform vec3 uSkScatter;\nuniform float uSkPore;\nuniform float uSkRough;\n" + NOISE +
      sh.fragmentShader
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
  if ( vSkinW > 0.001 ) {
    float skPo = skN( vSkP * 260.0 ) * 0.55 + skN( vSkP * 900.0 ) * 0.45;
    roughnessFactor = mix( roughnessFactor, clamp( uSkRough + ( skPo - 0.5 ) * 0.18, 0.3, 0.8 ), vSkinW );
  }`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
  if ( vSkinW > 0.01 && uSkPore > 0.0 ) {
    float skFw = length( fwidth( vSkP ) );
    float skFade = ( 1.0 - smoothstep( 0.00012, 0.0003, skFw ) ) * vSkinW;
    if ( skFade > 0.001 ) {
      float h = skN( vSkP * 900.0 ) + 0.5 * skN( vSkP * 2100.0 );
      vec3 dpx = dFdx( - vViewPosition ), dpy = dFdy( - vViewPosition );
      vec3 r1 = cross( dpy, normal ), r2 = cross( normal, dpx );
      float det = dot( dpx, r1 );
      vec3 grad = sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 );
      normal = normalize( mix( normal, normalize( abs( det ) * normal - grad * uSkPore ), skFade ) );
    }
  }`)
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
  {
    float skNV = saturate( dot( normal, geometryViewDir ) );
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uSkFill * ( 0.3 + 0.7 * skNV ) * ( 1.0 + 0.25 * vSkinW );
    float skRim = pow( 1.0 - skNV, 2.5 );
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uSkScatter * vSkinW * ( 0.2 + skRim );
    vec3 dd = reflectedLight.directDiffuse;
    reflectedLight.directDiffuse = mix( dd, dd * vec3( 1.03, 0.96, 0.92 ) + dot( dd, vec3( 0.3, 0.5, 0.2 ) ) * vec3( 0.07, 0.025, 0.012 ), vSkinW );
  }`);
  };
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); hook(sh); };
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : () => "";
  mat.customProgramCacheKey = () => prevKey() + "|sage-skin-" + key;
  mat.needsUpdate = true;
}

export function installSkin(THREE, root, opts = {}) {
  let body = null, hands = null;
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    if (/^SageHands/.test(o.name) || (o.parent && /^SageHands/.test(o.parent.name))) hands = hands || o;
    else if (!body && o.geometry && (o.geometry.attributes._skinw || o.geometry.attributes.skinW)) body = o;
  });
  if (!body || Array.isArray(body.material)) return null;
  const g = body.geometry; if (!g.attributes.skinW) { g.setAttribute("skinW", g.attributes._skinw); g.deleteAttribute("_skinw"); }
  const fill = opts.fill != null ? opts.fill : 0.16;
  const U = {
    uSkFill: { value: new THREE.Color(1.0, 0.86, 0.72).multiplyScalar(fill) },
    uSkScatter: { value: new THREE.Color(0.55, 0.16, 0.08).multiplyScalar(opts.scatter != null ? opts.scatter : 0.2) },
    uSkPore: { value: opts.pore != null ? opts.pore : 0.00008 },
    uSkRough: { value: opts.rough != null ? opts.rough : 0.54 },
  };
  patch(body.material, U, false, "b1");
  if (opts.env) { body.material.envMap = opts.env; body.material.envMapIntensity = opts.envI != null ? opts.envI : 0.5; body.material.needsUpdate = true; }
  if (hands && hands.visible && hands.material) {
    const m = hands.material, rgb = opts.skinRGB || [144, 118, 91];
    /* exactly her painted face colour, times the same tint the body material carries, so both go through the same light model */
    m.color.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace).multiply(body.material.color || new THREE.Color(1, 1, 1));
    if ("sheen" in m) { m.sheen = 0.25; m.sheenRoughness = 0.5; m.sheenColor.setRGB(0.6, 0.42, 0.34); }
    if ("clearcoat" in m) m.clearcoat = 0.0;
    m.roughness = 1.0; /* the skin patch sets the real value */
    if (opts.env) { m.envMap = opts.env; }
    m.envMapIntensity = body.material.envMapIntensity;
    patch(m, U, true, "h1");
  }
  return { uniforms: U, body, hands };
}
