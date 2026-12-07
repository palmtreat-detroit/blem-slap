import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Head model: three.js example "facecap" (ARKit 52-blendshape head). Placeholder until the real talent scan/model exists.
const HEAD_URL = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r176/examples/models/gltf/facecap.glb';
const LIBS = 'https://cdn.jsdelivr.net/npm/three@0.176.0/examples/jsm/libs/';

// ---------------------------------------------------------------- setup
const PATCHES = ['spade', 'crown', 'boombox', 'dice', 'xxface', 'yinyang', 'peace', 'anarchy', 'dollar', 'eightball'];
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
const LOOK = new THREE.Vector3(0, -0.3, 0);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);

// lighting: warm key, magenta + cyan rims — loading-screen poster vibe
scene.add(new THREE.HemisphereLight(0xffe0c8, 0x2a1238, 0.45));
const key = new THREE.DirectionalLight(0xffd6ae, 2.6); key.position.set(-2.4, 3, 4.5); scene.add(key);
const rimA = new THREE.DirectionalLight(0xff3da8, 3.2); rimA.position.set(4, 1.6, -3); scene.add(rimA);
const rimB = new THREE.DirectionalLight(0x3fe0ff, 2.6); rimB.position.set(-4.2, 0.6, -2.6); scene.add(rimB);
const fill = new THREE.DirectionalLight(0xb08cff, 0.5); fill.position.set(1.5, -2, 3); scene.add(fill);

const OUTLINE = 0x0d0a12;
function ink(mesh, thick) {
  const om = new THREE.MeshBasicMaterial({ color: OUTLINE, side: THREE.BackSide });
  om.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normal * ${thick.toFixed(5)};`);
  };
  const o = new THREE.Mesh(mesh.geometry, om);
  if (mesh.morphTargetInfluences) { o.morphTargetInfluences = mesh.morphTargetInfluences; o.morphTargetDictionary = mesh.morphTargetDictionary; }
  o.raycast = () => {};
  mesh.add(o);
  return o;
}

// ---------------------------------------------------------------- palette
const SKIN_TINT = 0x8a5a44, GOLD = 0xffc04a, SHIRT = 0x1d1b22;

// ---------------------------------------------------------------- the bust
const bust = new THREE.Group(); scene.add(bust);
const headPivot = new THREE.Group(); headPivot.position.set(0, -0.85, 0); bust.add(headPivot);
const head = new THREE.Group(); head.position.set(0, 0.85, 0); headPivot.add(head);

const skinTargets = [], eyeTargets = [];
let face = null, M = {}, eyeL = null, eyeR = null, eyeRest = {};
const rc = new THREE.Raycaster();
const ZONES = { hl: 0.62, hlBack: -0.1, side: 0.45, cheekSide: -0.46, cheekFront: -0.5 };
const hairU = {
  uHair: { value: new THREE.Color(0x0f0b09) },
  uHL: { value: ZONES.hl }, uHLBack: { value: ZONES.hlBack }, uSide: { value: ZONES.side },
  uCheekSide: { value: ZONES.cheekSide }, uCheekFront: { value: ZONES.cheekFront },
  uAtlas: { value: null }, uTat: { value: null }, uTat2: { value: null }, uStickN: { value: 0 },
  uStickM: { value: Array.from({ length: 24 }, () => new THREE.Matrix4()) },
  uStickI: { value: Array.from({ length: 24 }, () => new THREE.Vector4()) },
  uZit: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }, uZitR: { value: 0.3 },
  uStyle: { value: 0 }, uStub: { value: 1 }, uBrowK: { value: 1 }, uLipCol: { value: new THREE.Color(0x5a1428) }, uLipAmt: { value: 0 },
};
const MAX_STICK = 24;

// shared GLSL: zones (hair / beard / brows / lips), noise, patches, zits
const ZONE_GLSL = /* glsl */`
  varying vec3 vDir; varying vec3 vRest; varying vec3 vHead;
  uniform vec3 uHair; uniform float uHL, uHLBack, uSide, uCheekSide, uCheekFront;
  uniform float uStyle, uStub, uBrowK, uLipAmt; uniform vec3 uLipCol;
  uniform sampler2D uAtlas; uniform sampler2D uTat; uniform sampler2D uTat2; uniform int uStickN; uniform mat4 uStickM[24]; uniform vec4 uStickI[24]; uniform vec4 uZit[12]; uniform float uZitR;
  float hsh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(hsh(i), hsh(i+vec3(1,0,0)), f.x), mix(hsh(i+vec3(0,1,0)), hsh(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hsh(i+vec3(0,0,1)), hsh(i+vec3(1,0,1)), f.x), mix(hsh(i+vec3(0,1,1)), hsh(i+vec3(1,1,1)), f.x), f.y), f.z); }
  // returns lengths (0..1) for scalp hair, beard and brows; also lip mask
  void zones(out float hair, out float hairLen, out float beard, out float beardLen, out float brow, out float lips){
    vec3 d = normalize(vDir);
    float jit = (vnoise(vHead * 40.0) - 0.5);
    vec3 h = vHead;
    // hairline as a height around the head: th = 0 at the forehead, pi/2 at the ear, pi at the back
    float th = atan(abs(h.x), h.z + 0.02);
    float hy;
    if (uStyle < 0.5) { // men: crisp line-up, short sideburns in front of the ear, clean arc over it, tapered nape
      hy = 0.6 + 0.02 * smoothstep(0.0, 0.3, th);
      hy = mix(hy, 0.66, smoothstep(0.42, 0.66, th));
      hy = mix(hy, -0.02, smoothstep(0.86, 1.22, th));
      hy = mix(hy, 0.2, smoothstep(1.33, 1.47, th));
      hy = mix(hy, -0.52, smoothstep(1.8, 2.2, th));
    } else {            // women: soft rounded hairline swept back, laid edges, no sideburns
      hy = 0.48 + 0.03 * smoothstep(0.0, 0.5, th);
      hy = mix(hy, 0.42, smoothstep(0.6, 1.0, th));
      hy = mix(hy, 0.24, smoothstep(1.05, 1.36, th));
      hy = mix(hy, 0.2, smoothstep(1.36, 1.5, th));
      hy = mix(hy, -0.4, smoothstep(1.8, 2.25, th));
    }
    hair = smoothstep(hy - 0.012, hy + 0.012, h.y + jit * 0.014);
    // tapered: short at the edges and on the sides/nape, fuller on top; shells thin out before the head mesh ends
    float fade = smoothstep(hy, hy + 0.22, h.y);
    hairLen = hair * mix(0.2, 0.72, fade) * mix(0.4, 1.0, smoothstep(-0.1, 0.5, h.y)) * smoothstep(-0.28, -0.08, h.y);
    hair *= mix(mix(0.55, 0.9, uStyle), 1.0, fade);
    if (uStyle > 0.5) hairLen = 0.0; // slicked back: colour + gloss only
    float ax = abs(h.x);
    beard = 0.0; beardLen = 0.0; // clean-shaven
    lips = (1.0 - smoothstep(0.8, 1.05, length(vec2(h.x / 0.215, (h.y + 0.43) / 0.085)))) * smoothstep(0.55, 0.7, h.z);
    // keep everything off the ears: generous bare ring, hair shortens as it nears it so shells never overhang
    vec3 e = vec3((abs(h.x) - 0.62) / 0.14, (h.y + 0.06) / 0.25, (h.z + 0.06) / 0.14);
    float el = length(e);
    float ear = 1.0 - smoothstep(0.95, 1.12, el);
    float nearEar = smoothstep(0.95, 1.6, el);
    hair *= 1.0 - ear;
    hairLen *= (1.0 - ear) * mix(0.3, 1.0, nearEar);
    // brows: arched band above each eye
    float t = clamp((ax - 0.08) / 0.42, 0.0, 1.0);
    float by = 0.265 + (0.035 + 0.03 * uStyle) * sin(t * 3.14159) - 0.02 * t;
    float thick = mix(0.034, 0.012, t) * uBrowK;
    brow = smoothstep(thick, thick * 0.4, abs(h.y - by + jit * 0.01)) * smoothstep(0.06, 0.1, ax) * (1.0 - smoothstep(0.47, 0.52, ax)) * smoothstep(0.5, 0.65, h.z);
  }
  // old-english face tattoo arched across the forehead, just above the brows
  float tatMask(){
    vec3 h = vHead;
    // sits just above the brow on the viewer's left, following its arch
    float cx = -0.25, W = 0.36, y0 = 0.325, H = 0.1;
    float yy = h.y + 0.9 * (h.x - cx) * (h.x - cx);
    vec2 uv = vec2((h.x - cx + W * 0.5) / W, (yy - y0) / H);
    float m = 0.0;
    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) m = texture2D(uTat, uv).a * smoothstep(0.45, 0.6, h.z);
    // small marks (teardrop, star) from a face-wide sheet
    vec2 uv2 = vec2((h.x + 0.75) / 1.5, (h.y + 0.65) / 1.5);
    if (uv2.x >= 0.0 && uv2.x <= 1.0 && uv2.y >= 0.0 && uv2.y <= 1.0) m = max(m, texture2D(uTat2, uv2).a * smoothstep(0.2, 0.35, h.z));
    return m;
  }
  // light stubble: jaw, chin, upper lip and under the jaw — shading only, no hair volume
  float stubble(){
    vec3 h = vHead; vec3 d = normalize(vDir);
    float ax = abs(h.x);
    float cheek = mix(-0.255, -0.37, smoothstep(0.12, 0.28, ax));
    cheek = mix(cheek, -0.17, smoothstep(0.3, 0.6, ax));
    float jit = vnoise(h * 30.0) - 0.5;
    float s = smoothstep(cheek + 0.04, cheek - 0.04, h.y + jit * 0.04) * smoothstep(-0.55, -0.35, d.z);
    float lipGap = (1.0 - smoothstep(0.9, 1.2, length(vec2(h.x / 0.24, (h.y + 0.44) / 0.085)))) * smoothstep(0.55, 0.7, h.z);
    s *= 1.0 - lipGap;
    s *= smoothstep(-1.02, -0.85, h.y);
    s *= mix(1.0, smoothstep(0.0, 0.1, h.z), smoothstep(-0.72, -0.52, h.y));
    vec3 e = vec3((ax - 0.62) / 0.14, (h.y + 0.06) / 0.25, (h.z + 0.06) / 0.14);
    s *= smoothstep(0.95, 1.12, length(e));
    return s * uStub;
  }
  float zitMask(out vec3 zc){
    float m = 0.0; zc = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      vec4 z = uZit[i]; if (z.w < 0.5) continue;
      float dd = distance(vRest, z.xyz) / uZitR;
      if (dd < 1.0) {
        float bmp = 1.0 - dd;
        vec3 c = mix(vec3(0.42, 0.07, 0.05), vec3(0.78, 0.2, 0.13), bmp);
        c = mix(c, vec3(0.97, 0.9, 0.72), smoothstep(0.72, 0.86, bmp));
        float a = smoothstep(0.0, 0.4, bmp);
        if (a > m) { m = a; zc = c; }
      }
    }
    return m;
  }
  float stickMask(out vec3 col){
    float m = 0.0; col = vec3(0.0);
    for (int i = 0; i < 24; i++) {
      if (i >= uStickN) break;
      vec3 q = (uStickM[i] * vec4(vRest, 1.0)).xyz;
      vec4 info = uStickI[i];
      vec2 uv = (q.xy - 0.5) * info.y + 0.5;
      // derivatives taken before the early-out so mip selection stays sane at the patch border
      vec2 gx = dFdx(uv) * vec2(0.1, 1.0), gy = dFdy(uv) * vec2(0.1, 1.0);
      if (abs(q.z) > 1.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
      vec2 cuv = clamp(uv, 0.004, 0.996);
      vec4 tc = textureGrad(uAtlas, vec2((info.x + cuv.x) / 10.0, 1.0 - cuv.y), gx, gy);
      float a = smoothstep(0.35, 0.65, tc.a);
      col = mix(col, tc.rgb * tc.rgb, a);
      m = max(m, a);
    }
    return m;
  }
`;
const ZONE_VS_HEAD = 'attribute vec3 aDir;\nattribute vec3 aRest;\nattribute vec3 aHead;\nvarying vec3 vDir;\nvarying vec3 vRest;\nvarying vec3 vHead;\n';

function skinMaterial(map, color = SKIN_TINT) {
  const m = new THREE.MeshPhysicalMaterial({
    map, color, roughness: 0.5, metalness: 0,
    sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xff9a70),
    clearcoat: 0.04, clearcoatRoughness: 0.45,
  });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, hairU);
    s.vertexShader = ZONE_VS_HEAD + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = aDir; vRest = aRest; vHead = aHead;');
    s.fragmentShader = ZONE_GLSL + 'float hairAmt; float beardAmt; float stickAmt; float lipAmt; float tatAmt; float stbAmt;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float hair, hairLen, beard, beardLen, brow, lips;
          zones(hair, hairLen, beard, beardLen, brow, lips);
          float n = hsh(floor(vHead * 260.0));
          vec3 scalp = uHair * (0.75 + 0.5 * n);
          // skin: subtle tone variation, warmer cheeks, darker lips
          float tone = vnoise(vHead * 7.0);
          diffuseColor.rgb *= mix(0.9, 1.08, tone);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.6, 0.6), lips);
          lipAmt = lips;
          diffuseColor.rgb = mix(diffuseColor.rgb, uLipCol, lips * uLipAmt);
          float stb = stubble(); // fine dark grain + a faint shadow
          float grain = smoothstep(0.5, 0.85, hsh(floor(vHead * 700.0)));
          stbAmt = stb; diffuseColor.rgb *= mix(1.0, 0.66 - 0.3 * grain, stb);
          diffuseColor.rgb = mix(diffuseColor.rgb, scalp, beard * 0.55);
          if (uStyle > 0.5) { // slicked back: solid, combed streaks running front→back on top and backward along the sides
            float sk = smoothstep(0.3, 0.6, abs(vHead.x));
            float st = vnoise(vec3(vHead.x * mix(110.0, 5.0, sk), vHead.y * mix(5.0, 110.0, sk), vHead.z * 4.0));
            scalp = uHair * (0.55 + 0.75 * st);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, scalp, hair * mix(0.8, 0.97, uStyle));
          diffuseColor.rgb = mix(diffuseColor.rgb, scalp, brow * 0.7);
          hairAmt = hair; beardAmt = max(beard, brow);
          float tat = tatMask(); tatAmt = tat; // slightly bled, blue-black ink
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.02, 0.03), tat * 0.92);
          vec3 zc; float zm = zitMask(zc);
          diffuseColor.rgb = mix(diffuseColor.rgb, zc, zm);
          vec3 sc; stickAmt = stickMask(sc);
          diffuseColor.rgb = mix(diffuseColor.rgb, sc, stickAmt);
          hairAmt *= (1.0 - stickAmt) * (1.0 - zm); beardAmt *= (1.0 - stickAmt) * (1.0 - zm);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { // procedural pores / micro-bumps (skin only)
          vec3 pp = vHead * 520.0;
          vec3 pn = vec3(vnoise(pp), vnoise(pp + 17.3), vnoise(pp + 41.7)) - 0.5;
          vec3 pn2 = vec3(vnoise(pp * 0.25 + 3.1), vnoise(pp * 0.25 + 9.4), vnoise(pp * 0.25 + 27.2)) - 0.5;
          normal = normalize(normal + (pn * 0.13 + pn2 * 0.08) * (1.0 - stickAmt));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, max(hairAmt, beardAmt)); roughnessFactor = mix(roughnessFactor, 0.3, max(stickAmt, lipAmt * 0.6)); roughnessFactor = mix(roughnessFactor, 0.16, lipAmt * uLipAmt); roughnessFactor = mix(roughnessFactor, 0.55, hairAmt * uStyle); roughnessFactor *= mix(0.85, 1.15, vnoise(vHead * 60.0));')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n{ float hm = max(hairAmt, beardAmt); material.sheenColor *= (1.0 - hm * 0.9) * (1.0 - stickAmt) * (1.0 - tatAmt * 0.85) * (1.0 - stbAmt * 0.6); material.specularColor *= (1.0 - tatAmt * 0.5) * (1.0 - stbAmt * 0.35); material.clearcoat *= 1.0 - hm; material.specularColor *= 1.0 - hm * 0.6; }');
  };
  return m;
}

// volumetric hair: stacked shells of the face mesh, strands carved per-fragment
const SHELLS = 18;
function shellMaterial(layer, offset) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, hairU, { uLayer: { value: layer }, uOff: { value: offset } });
    s.vertexShader = ZONE_VS_HEAD + 'uniform float uOff;\n' + s.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = aDir; vRest = aRest; vHead = aHead;')
      .replace('#include <morphtarget_vertex>', '#include <morphtarget_vertex>\ntransformed += normalize(objectNormal) * uOff;');
    s.fragmentShader = ZONE_GLSL + 'uniform float uLayer;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float hair, hairLen, beard, beardLen, brow, lips;
          zones(hair, hairLen, beard, beardLen, brow, lips);
          float len = max(max(hairLen, beardLen), brow * 0.42);
          if (len < 0.1 || uLayer > len) discard;
          bool isBrow = brow * 0.42 >= max(hairLen, beardLen);
          // coily strands: jittered cell per strand, swirl with height
          float k = isBrow ? 210.0 : 150.0;
          vec3 p = vHead * k;
          float sw = uLayer * (isBrow ? 2.0 : 9.0);
          p += vec3(sin(sw + vHead.y * 40.0), cos(sw * 1.3 + vHead.x * 40.0), sin(sw * 0.7)) * 0.35;
          vec3 cell = floor(p), f = fract(p);
          vec3 c = vec3(hsh(cell), hsh(cell + 1.7), hsh(cell + 3.1)) * 0.6 + 0.2;
          float h = hsh(cell + 5.3);
          float strandLen = len * (0.55 + 0.45 * h);
          if (uLayer > strandLen) discard;
          float r = mix(0.5, 0.18, uLayer / strandLen);
          if (length(f - c) > r) discard;
          vec3 zc; if (zitMask(zc) > 0.3) discard;
          vec3 sc; if (stickMask(sc) > 0.3) discard;
          float ao = mix(0.6, 1.15, uLayer / max(len, 0.001));
          diffuseColor.rgb = (uHair * (0.7 + 0.6 * h) + vec3(0.025, 0.014, 0.008) * h) * ao;
        }`);
  };
  m.customProgramCacheKey = () => 'hairshell';
  return m;
}

let basePos = null;
function sculptFace(toHead, P) {
  // per-look feature shaping of the base mesh: nose width, lips, jaw
  const g = face.geometry; if (!basePos) basePos = g.attributes.position; const src = basePos;
  const pos = new THREE.BufferAttribute(new Float32Array(src.count * 3), 3);
  const fromHead = toHead.clone().invert();
  const v = new THREE.Vector3();
  const G = (x, y, z, c, r) => Math.exp(-(((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2));
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i).applyMatrix4(toHead);
    let { x, y, z } = v; const sx = Math.sign(x) || 1, ax = Math.abs(x);
    if (z > 0.3) {
      const al = G(ax, y, z, [0.11, -0.2, 0.86], [0.08, 0.065, 0.14]); x += sx * P.al * al; z += 0.008 * al;
      const tip = G(x, y, z, [0, -0.13, 0.97], [0.12, 0.08, 0.12]); x *= 1 + P.tip * tip; z -= 0.03 * tip; y -= 0.012 * tip;
      const br = G(x, y, z, [0, 0.03, 0.9], [0.09, 0.12, 0.15]); x *= 1 + P.br * br; z -= 0.025 * br;
      const ul = G(x, y, z, [0, -0.33, 0.88], [0.19, 0.05, 0.12]); z += P.ul * ul; y += 0.01 * ul;
      const ll = G(x, y, z, [0, -0.48, 0.84], [0.18, 0.06, 0.12]); z += P.ll * ll; y -= 0.014 * ll;
      const mw = G(x, y, z, [0, -0.41, 0.85], [0.3, 0.1, 0.2]); x *= 1 + P.mw * mw;
    }
    const jaw = smooth(-0.25, -0.6, y) * smooth(0.3, 0.6, ax); x += sx * P.jaw * jaw;
    const chin = smooth(-0.55, -0.85, y) * smooth(0.2, 0.75, z); x *= 1 - P.chin * chin;
    v.set(x, y, z).applyMatrix4(fromHead); pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('position', pos);
  // smooth normals across UV seams (duplicate verts share a position)
  g.deleteAttribute('normal'); g.computeVertexNormals();
  const nrm = g.attributes.normal, acc = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i))},${Math.round(pos.getY(i))},${Math.round(pos.getZ(i))}`;
    const a = acc.get(k) || [0, 0, 0, []]; a[0] += nrm.getX(i); a[1] += nrm.getY(i); a[2] += nrm.getZ(i); a[3].push(i); acc.set(k, a);
  }
  for (const [, a] of acc) { const l = Math.hypot(a[0], a[1], a[2]) || 1; for (const i of a[3]) nrm.setXYZ(i, a[0] / l, a[1] / l, a[2] / l); }
  g.computeBoundingBox(); g.computeBoundingSphere();
}

function eyeMaterial(src) {
  const m = new THREE.MeshPhysicalMaterial({ map: src.map, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        float sat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float iris = max(smoothstep(0.06, 0.16, sat), 1.0 - smoothstep(0.45, 0.65, l));
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.86, 0.8, 0.74), vec3(0.17, 0.085, 0.04) * (0.35 + l), iris); }`);
  };
  return m;
}

async function loadHead() {
  const ktx = new KTX2Loader().setTranscoderPath(LIBS + 'basis/').detectSupport(renderer);
  const gltf = await new GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(MeshoptDecoder).loadAsync(HEAD_URL);
  const model = gltf.scene;
  model.traverse((o) => { if (o.isMesh && o.morphTargetDictionary) face = o; });
  eyeL = model.getObjectByName('grp_eyeLeft'); eyeR = model.getObjectByName('grp_eyeRight');
  eyeRest.L = eyeL.rotation.clone(); eyeRest.R = eyeR.rotation.clone();
  const teeth = model.getObjectByName('teeth');
  head.add(model);

  // fit: ~2.25 units tall, eyes level at y≈0.12
  model.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(face);
  const s = 2.35 / (box.max.y - box.min.y);
  model.scale.setScalar(s);
  model.updateMatrixWorld(true);
  box.setFromObject(face);
  const eyeBox = new THREE.Box3().setFromObject(eyeL).union(new THREE.Box3().setFromObject(eyeR));
  const eyeC = eyeBox.getCenter(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  model.position.set(-c.x, 0.12 - eyeC.y, -c.z + 0.15);
  model.updateMatrixWorld(true);
  head.updateMatrixWorld(true);
  box.setFromObject(face);

  toHeadM = new THREE.Matrix4().copy(head.matrixWorld).invert().multiply(face.matrixWorld);
  cranC = new THREE.Vector3(0, 0.12 + 0.05, (box.min.z + box.max.z) / 2 - 0.05);
  radii = new THREE.Vector3((box.max.x - box.min.x) / 2, 1.05, (box.max.z - box.min.z) / 2);
  headBox = box;
  hairU.uAtlas.value = buildAtlas();
  hairU.uTat.value = buildTattoo('BlemInk');
  window.__head = { box, model, face, M: face.morphTargetDictionary, ZONES, hairU, get cur() { return cur; } };

  const orig = face.material;
  face.material = skinMaterial(orig.map);
  M = face.morphTargetDictionary;
  const ws = face.getWorldScale(new THREE.Vector3()).x;
  ink(face, 0.011 / ws);
  skinTargets.push(face);
  const maxLen = 0.034 / ws;
  for (let i = 1; i <= SHELLS; i++) {
    const shell = new THREE.Mesh(face.geometry, shellMaterial(i / SHELLS, maxLen * i / SHELLS));
    shell.morphTargetInfluences = face.morphTargetInfluences; shell.morphTargetDictionary = face.morphTargetDictionary;
    shell.raycast = () => {}; shell.renderOrder = 1 + i * 0.01;
    face.add(shell);
  }

  for (const g of [eyeL, eyeR]) g.traverse((o) => {
    if (!o.isMesh) return;
    o.material = eyeMaterial(o.material);
    o.userData.side = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).x < 0 ? -1 : 1;
    eyeTargets.push(o);
  });
  teeth?.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ map: o.material.map, color: 0xf4efe6, roughness: 0.3 }); });

  applyLook();
}

// ---------------------------------------------------------------- looks (skin tone × M/F)
let toHeadM = null, cranC = null, radii = null, headBox = null;
const cur = { tone: 'deep', sex: 'm' };
const TONES = {
  deep: { skin: 0x8a5a44, hair: 0x0f0b09, sculpt: { al: 0.06, tip: 0.5, br: 0.3, ul: 0.045, ll: 0.055, mw: 0.1 } },
  tan: { skin: 0xc48c6a, hair: 0x120c08, sculpt: { al: 0.03, tip: 0.26, br: 0.14, ul: 0.03, ll: 0.036, mw: 0.06 } },
  light: { skin: 0xffd0b6, hair: 0x2a1a10, sculpt: { al: 0.006, tip: 0.05, br: 0, ul: 0.012, ll: 0.018, mw: 0.02 } },
};
const SEXES = {
  m: { jaw: 0.035, chin: 0, W: 1.42, drop: 0.3, neck: { rx: 0.42, rz: 0.4 }, stub: 1, brow: 1, style: 0, lip: 0, chain: 1 },
  f: { jaw: -0.03, chin: 0.1, W: 1.16, drop: 0.22, neck: { rx: 0.35, rz: 0.34 }, stub: 0, brow: 0.62, style: 1, lip: 0.8, chain: 0.8 },
};
// neck colour = skin tint × the face texture's average (derived from the original hand-matched pair)
const NECK_K = (() => { const a = new THREE.Color(0x4a2a1e), b = new THREE.Color(SKIN_TINT); return [a.r / b.r, a.g / b.g, a.b / b.b]; })();
const geoCache = new Map();

function applyLook() {
  const T = TONES[cur.tone], S = SEXES[cur.sex], key = cur.tone + cur.sex;
  peelAll?.(); if (typeof clearZits === 'function') clearZits();
  const g = face.geometry;
  let c = geoCache.get(key);
  if (!c) {
    sculptFace(toHeadM, { ...T.sculpt, jaw: S.jaw, chin: S.chin,
      ...(cur.sex === 'f' ? { al: T.sculpt.al * 0.5, tip: T.sculpt.tip * 0.5, br: T.sculpt.br * 0.5, ul: T.sculpt.ul + 0.012, ll: T.sculpt.ll + 0.014 } : {}) });
    const pos = g.attributes.position, v = new THREE.Vector3();
    const dir = new Float32Array(pos.count * 3), hp = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toHeadM);
      hp.set([v.x, v.y, v.z], i * 3);
      v.sub(cranC).divide(radii);
      dir.set([v.x, v.y, v.z], i * 3);
    }
    c = { position: pos, normal: g.attributes.normal, aDir: new THREE.BufferAttribute(dir, 3), aHead: new THREE.BufferAttribute(hp, 3), aRest: pos.clone(), hp };
    geoCache.set(key, c);
  }
  for (const k of ['position', 'normal', 'aDir', 'aHead', 'aRest']) g.setAttribute(k, c[k]);
  g.computeBoundingBox(); g.computeBoundingSphere();
  buildNeck(c.hp, toHeadM, cranC, radii, S.neck, T.skin);

  face.material.color.set(T.skin);
  hairU.uHair.value.set(T.hair);
  hairU.uStyle.value = S.style; hairU.uStub.value = S.stub; hairU.uBrowK.value = S.brow; hairU.uLipAmt.value = S.lip;
  hairU.uLipCol.value.set(cur.tone === 'light' ? 0x9a3a4a : 0x4a1020);
  hairU.uTat2.value?.dispose(); hairU.uTat2.value = buildFaceMarks(cur.sex);
  buildBody(S);
  buildAccessories(S, T, c.hp);
  const hint = document.getElementById('hint'); if (hint) hint.textContent = `DRAG A PATCH ONTO ${cur.sex === 'f' ? 'HER' : 'HIS'} FACE ↓`;
  if (document.getElementById('zitBtn').classList.contains('on')) spawnZits();
}

function faceMarksF(c, g, px, py, k) {
  // winged liner on both eyes (outer corners at x ≈ ±0.37), tiny heart under the viewer's-right eye
  g.lineCap = 'round'; g.lineWidth = 7;
  for (const sd of [-1, 1]) {
    g.beginPath(); g.moveTo(px(sd * 0.16), py(0.168));
    g.quadraticCurveTo(px(sd * 0.27), py(0.2), px(sd * 0.37), py(0.16));
    g.lineTo(px(sd * 0.445), py(0.205)); g.lineTo(px(sd * 0.36), py(0.172)); g.stroke();
  }
  { const x = px(0.33), y = py(-0.02), r = 0.014 * k;
    g.beginPath(); g.moveTo(x, y + r * 1.3);
    g.bezierCurveTo(x - r * 2.2, y - r * 0.2, x - r * 0.9, y - r * 1.9, x, y - r * 0.6);
    g.bezierCurveTo(x + r * 0.9, y - r * 1.9, x + r * 2.2, y - r * 0.2, x, y + r * 1.3); g.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 8; return tex;
}

// earrings + lip ring (head space). The lip ring rides a lower-lip vertex, morphs included, every frame.
let accG = null, lipRing = null;
function buildAccessories(S, T, hp) {
  if (accG) { head.remove(accG); accG.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  accG = new THREE.Group(); head.add(accG); lipRing = null;
  const gold = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.15, clearcoat: 0.6, envMapIntensity: 2.2 });
  const ice = new THREE.MeshPhysicalMaterial({ color: 0xe6f4ff, metalness: 0.2, roughness: 0, ior: 2.4, iridescence: 0.6, clearcoat: 1, envMapIntensity: 3, flatShading: true });
  const silver = new THREE.MeshPhysicalMaterial({ color: 0xe8e8ee, metalness: 1, roughness: 0.12, envMapIntensity: 2.4 });
  for (const sd of [-1, 1]) {
    if (S.style > 0.5) { // big gold hoops
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.009, 10, 48), gold);
      hoop.rotation.y = Math.PI / 2; hoop.position.set(sd * 0.64, -0.2 - 0.08, -0.07); accG.add(hoop);
    } else { // iced studs
      const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.024, 0), ice);
      stud.scale.x = 0.5; stud.position.set(sd * 0.655, -0.18, -0.06); accG.add(stud);
    }
  }
  if (S.style > 0.5) {
    // nearest lower-lip vertex, a little off-centre on the viewer's right
    let best = 1e9, idx = 0;
    for (let i = 0; i < hp.length / 3; i++) {
      const d = (hp[i * 3] - 0.075) ** 2 + (hp[i * 3 + 1] + 0.47) ** 2 + ((hp[i * 3 + 2] - 1.0) * 0.5) ** 2;
      if (d < best) { best = d; idx = i; }
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0055, 8, 32), silver);
    ring.rotation.y = Math.PI / 2 - 0.15; accG.add(ring);
    lipRing = { mesh: ring, idx };
    // high sleek bun with a scrunchie
    const hairM = new THREE.MeshPhysicalMaterial({ color: T.hair, roughness: 0.38, sheen: 0.8, sheenColor: new THREE.Color(0x6a4a3a), clearcoat: 0.3, clearcoatRoughness: 0.4 });
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.27, 40, 24), hairM);
    bun.scale.set(1, 0.85, 0.95); bun.position.set(0, 0.98, -0.32); accG.add(bun); ink(bun, 0.012);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.045, 12, 40), new THREE.MeshStandardMaterial({ color: 0xff3da8, roughness: 0.7 }));
    tie.position.set(0, 0.82, -0.25); tie.rotation.x = 1.1; accG.add(tie);
  }
}
const _lp = new THREE.Vector3(), _ld = new THREE.Vector3();
function updateLipRing() {
  if (!lipRing) return;
  const g = face.geometry, i = lipRing.idx;
  _lp.fromBufferAttribute(g.attributes.position, i);
  const mt = g.morphAttributes.position, inf = face.morphTargetInfluences;
  for (let k = 0; k < mt.length; k++) if (inf[k] > 0.001) { _ld.fromBufferAttribute(mt[k], i); _lp.addScaledVector(_ld, inf[k]); }
  _lp.applyMatrix4(toHeadM);
  lipRing.mesh.position.set(_lp.x, _lp.y - 0.022, _lp.z - 0.012);
}

// face-wide sheet: x -0.75..0.75, y -0.65..0.85 in head space (1024px square)
function buildFaceMarks(sex = 'm') {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d'), px = (x) => ((x + 0.75) / 1.5) * 1024, py = (y) => ((0.85 - y) / 1.5) * 1024, k = 1024 / 1.5;
  g.strokeStyle = g.fillStyle = '#000'; g.lineJoin = 'round'; g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 2;
  if (sex === 'f') return faceMarksF(c, g, px, py, k);
  // outlined teardrop under one eye
  { const x = px(-0.34), y = py(-0.015), h = 0.075 * k, w = 0.028 * k;
    g.lineWidth = 5; g.beginPath(); g.moveTo(x, y - h / 2);
    g.bezierCurveTo(x + w * 0.3, y - h * 0.1, x + w, y + h * 0.1, x + w * 0.95, y + h * 0.25);
    g.arc(x, y + h * 0.25, w * 0.95, 0, Math.PI);
    g.bezierCurveTo(-w + x, y + h * 0.1, x - w * 0.3, y - h * 0.1, x, y - h / 2); g.stroke(); }
  // small solid star beside the other eye
  { const x = px(0.43), y = py(0.06), R = 0.03 * k, r = R * 0.45;
    g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r : R; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath(); g.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 8; return tex;
}

function buildTattoo(text) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 8;
  const draw = () => {
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
    g.font = '700 210px "Grenze Gotisch", "UnifrakturMaguntia", "Old English Text MT", serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(text).width, sc = Math.min(1.25, 990 / w);
    g.save(); g.translate(512, 136); g.scale(sc, sc);
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 3; // soft ink bleed
    g.fillStyle = '#000'; g.fillText(text, 0, 0);
    g.restore(); tex.needsUpdate = true;
  };
  draw();
  document.fonts.load('700 210px "Grenze Gotisch"').then(draw).catch(() => {});
  return tex;
}

let bodyG = null;
function buildBody(S = SEXES.m) {
  if (bodyG) { bust.remove(bodyG); bodyG.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  bodyG = new THREE.Group(); bust.add(bodyG);
  const shirtM = new THREE.MeshStandardMaterial({ color: SHIRT, roughness: 0.85 });
  const torso = new THREE.Mesh(torsoGeometry(S.W, S.drop), shirtM); bodyG.add(torso); ink(torso, 0.015);
  // ribbed crew-neck collar hugging the neck, dipping slightly at the front
  const cg = new THREE.TorusGeometry(0.47, 0.032, 12, 96); cg.rotateX(Math.PI / 2); cg.scale(1, 1, 1.03);
  const collar = new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ color: 0x26232d, roughness: 0.8 }));
  collar.position.set(0, -1.19, -0.05); collar.rotation.x = 0.1; collar.scale.set(S.neck.rx / 0.42, 1, S.neck.rz / 0.4); bodyG.add(collar); ink(collar, 0.006);
  const shirt = torso;
  buildChain([shirt], collar, S.chain);
}

// torso: per-angle profile — neck → trapezius slope → rounded deltoid/chest edge → straight down
function torsoGeometry(W = 1.42, dropK = 0.3) {
  const A = 160, y0 = -1.17, cz = -0.05, yBot = -3.6;
  const D = 0.68 * (W / 1.42 * 0.4 + 0.6), n = 2.6;
  const prof = [];
  for (let i = 0; i < A; i++) {
    const a = (i / A) * Math.PI * 2, sa = Math.sin(a), ca = Math.cos(a), side = sa * sa;
    const R = 1 / Math.pow(Math.pow(Math.abs(sa) / W, n) + Math.pow(Math.abs(ca) / (ca > 0 ? D : D + 0.06), n), 1 / n);
    const r0 = 1 / Math.sqrt((sa / 0.4) ** 2 + (ca / 0.42) ** 2);
    const drop = 0.05 + dropK * side, rho = 0.13 + 0.15 * side;
    const pts = [];
    for (let k = 0; k <= 16; k++) { // trapezius: steep off the neck, flattening toward the shoulder
      const u = k / 16; pts.push([r0 + (R - rho - r0) * u, y0 - drop * (1 - Math.pow(1 - u, 1.8))]);
    }
    for (let k = 1; k <= 12; k++) { // deltoid / chest roll
      const t = (k / 12) * Math.PI / 2; pts.push([R - rho + Math.sin(t) * rho, y0 - drop - rho + Math.cos(t) * rho]);
    }
    const yE = y0 - drop - rho;
    for (let k = 1; k <= 8; k++) { const u = Math.pow(k / 8, 1.6); pts.push([R + 0.04 * u * (1 - side), yE + (yBot - yE) * u]); }
    prof.push(pts.map(([r, y]) => [sa * r, y, cz + ca * r]));
  }
  const P = prof[0].length, verts = [], idx = [];
  for (let i = 0; i < A; i++) for (let k = 0; k < P; k++) verts.push(...prof[i][k]);
  for (let i = 0; i < A; i++) for (let k = 0; k < P - 1; k++) {
    const a0 = i * P + k, b0 = ((i + 1) % A) * P + k;
    idx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// cuban link chain: drapes on the shirt/collar surface around the neck and down the chest
function buildChain(surfaces, collar, k = 1) {
  const gold = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.16, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 2.2 });
  bust.updateMatrixWorld(true);
  const rc = new THREE.Raycaster(), ns = collar.scale.x;
  const ctrl = [], norms = [];
  const K = 64, cz = -0.05, SWING = 0.3, yTop = new THREE.Box3().setFromObject(collar).max.y;
  for (let k = 0; k < K; k++) {
    // sides/back rest on the collar line; the front hangs down onto the chest (ray blends from straight down to horizontal)
    // the drape has swung off-centre: its lowest point sits on one side of the chest
    const a = (k / K) * Math.PI * 2, front = Math.pow(Math.max(0, Math.cos(a - SWING)), 1.5);
    const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const guide = new THREE.Vector3(out.x * (0.52 * ns + 0.05 * front), yTop - 0.28 * front, cz + out.z * (out.z > 0 ? 0.52 * ns + 0.06 * front : 0.5 * ns));
    const dir = new THREE.Vector3(0, 1, 0).lerp(out, Math.min(1, front * 1.4)).normalize().negate();
    rc.set(guide.clone().addScaledVector(dir, -3), dir);
    const hit = rc.intersectObjects(surfaces, false)[0];
    const n = hit ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    const p = hit ? hit.point.clone() : guide;
    ctrl.push(bust.worldToLocal(p.addScaledVector(n, 0.016))); norms.push(n);
  }
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
  const pitch = 0.034 * k, N = Math.round(curve.getLength() / pitch);
  // flattened oval link
  const lg = new THREE.TorusGeometry(0.026 * k, 0.0098 * k, 8, 20); lg.scale(1.4, 1, 0.65);
  const inst = new THREE.InstancedMesh(lg, gold, N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), tw = new THREE.Quaternion(), up = new THREE.Vector3();
  const T = new THREE.Vector3(), S = new THREE.Vector3(), Nn = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const pos = curve.getPointAt(u); curve.getTangentAt(u, T);
    const tt = curve.getUtoTmapping(u) * K, kk = Math.floor(tt) % K; up.copy(norms[kk]).lerp(norms[(kk + 1) % K], tt - Math.floor(tt)).normalize();
    S.crossVectors(T, up).normalize(); Nn.crossVectors(S, T).normalize();
    m.makeBasis(T, S, Nn); q.setFromRotationMatrix(m);
    tw.setFromAxisAngle(new THREE.Vector3(1, 0, 0), (i % 2 ? 1 : -1) * 0.32); q.multiply(tw); // alternating twist = cuban look
    m.compose(pos, q, one); inst.setMatrixAt(i, m);
  }
  inst.castShadow = true; bodyG.add(inst);

  // pendant hangs from the chain's lowest point
  let lo = 0; ctrl.forEach((c, i) => { if (c.y < ctrl[lo].y) lo = i; });
  const fp = ctrl[lo];
  const medal = new THREE.Group(); bodyG.add(medal);
  const prof = [[0, -0.03], [0.15, -0.03], [0.17, -0.015], [0.17, 0.015], [0.15, 0.03], [0.12, 0.035], [0, 0.035]].map(([x, y]) => new THREE.Vector2(x, y));
  const disc = new THREE.Mesh(new THREE.LatheGeometry(prof, 64).rotateX(Math.PI / 2), gold); medal.add(disc);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.012, 10, 64), gold); ring.position.z = 0.035; medal.add(ring);
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.013, 10, 24), gold); bail.position.set(0, 0.19, 0); bail.rotation.y = Math.PI / 2; medal.add(bail);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), new THREE.MeshPhysicalMaterial({ color: 0xdff0ff, metalness: 0.2, roughness: 0, ior: 2.4, iridescence: 0.6, clearcoat: 1, envMapIntensity: 3, flatShading: true }));
  gem.scale.z = 0.4; gem.position.z = 0.05; medal.add(gem);
  // rest it on the chest: cast in from the front just below the chain's lowest point
  rc.set(new THREE.Vector3(fp.x, fp.y - 0.12, 3).applyMatrix4(bust.matrixWorld), new THREE.Vector3(0, 0, -1));
  const mh = rc.intersectObjects(surfaces, false)[0];
  const mn = mh ? mh.face.normal.clone().transformDirection(mh.object.matrixWorld) : new THREE.Vector3(0, 0.3, 1).normalize();
  medal.position.copy(mh ? bust.worldToLocal(mh.point.clone()) : fp.clone().setY(fp.y - 0.12)).addScaledVector(mn, 0.03);
  medal.lookAt(bust.localToWorld(medal.position.clone().add(mn)));
  medal.rotateZ(-0.12); medal.scale.setScalar(0.6 * k); ink(disc, 0.005);
}

// neck lofted from the head's own lower rim (jaw line + skull base) down into the collar
let neckMesh = null;
function buildNeck(hp, toHead, cranC, radii, NP = { rx: 0.42, rz: 0.4 }, skinHex = SKIN_TINT) {
  if (neckMesh) { head.remove(neckMesh); neckMesh.geometry.dispose(); skinTargets.splice(skinTargets.indexOf(neckMesh), 1); }
  const N = 64, cz = 0.05, rim = new Array(N).fill(null);
  for (let i = 0; i < hp.length / 3; i++) {
    const x = hp[i * 3], y = hp[i * 3 + 1], z = hp[i * 3 + 2];
    if (y > 0.05) continue;
    const a = Math.atan2(x, z - cz), b = ((Math.round((a / (Math.PI * 2)) * N) % N) + N) % N;
    const r = Math.hypot(x, z - cz);
    if (r < 0.2) continue;
    if (!rim[b] || y < rim[b][1]) rim[b] = [x, y, z];
  }
  for (let b = 0; b < N; b++) if (!rim[b]) { // fill gaps from neighbours
    let l = b, r = b; while (!rim[(l + N) % N]) l--; while (!rim[r % N]) r++;
    const A = rim[(l + N) % N], B = rim[r % N], t = (b - l) / (r - l);
    rim[b] = A.map((v, k) => v + (B[k] - v) * t);
  }
  // light smoothing of the rim
  // drop outliers (bins that caught an inner vertex) then smooth several passes
  let sm = rim.map((p) => p.slice());
  for (let b = 0; b < N; b++) {
    const l = sm[(b - 1 + N) % N], r = sm[(b + 1) % N], ey = (l[1] + r[1]) / 2;
    if (Math.abs(sm[b][1] - ey) > 0.08) sm[b] = l.map((v, k) => (v + r[k]) / 2);
  }
  for (let pass = 0; pass < 6; pass++) sm = sm.map((p, b) => p.map((v, k) => (sm[(b - 1 + N) % N][k] + 2 * v + sm[(b + 1) % N][k]) / 4));
  const ROWS = 16, verts = [], idx = [];
  const base = { y: -1.55, cz: -0.04, rx: NP.rx, rz: NP.rz };
  for (let j = 0; j <= ROWS; j++) {
    const t = j / ROWS;
    for (let b = 0; b < N; b++) {
      const a = (b / N) * Math.PI * 2;
      const p = sm[b];
      const bx = Math.sin(a) * base.rx, bz = base.cz + Math.cos(a) * base.rz;
      let x, y, z;
      if (j === 0) { // tucked inside the skull so no seam shows
        x = p[0] * 0.86; z = cz + (p[2] - cz) * 0.86; y = p[1] + 0.1;
      } else {
        const u = (j - 1) / (ROWS - 1);
        const txz = 1 - Math.pow(1 - u, 2.2), ty = Math.pow(u, 1.25);
        x = p[0] + (bx - p[0]) * txz; z = p[2] + (bz - p[2]) * txz; y = p[1] + (base.y - p[1]) * ty;
        // slight throat / trapezius shaping
        const front = Math.pow(0.5 + 0.5 * Math.cos(a), 2), back = Math.pow(0.5 - 0.5 * Math.cos(a), 2), side = Math.sin(a) ** 2;
        z -= 0.03 * front * Math.sin(u * Math.PI);
        // nape tucks in under the skull, then the traps flare out toward the shoulders
        z += 0.2 * back * Math.pow(Math.sin(Math.min(1, u * 1.25) * Math.PI), 0.8) - 0.05 * back * Math.pow(u, 3);
        // a little waist at the sides (sternocleidomastoid), widening into the base
        x *= 1 - 0.07 * side * Math.sin(u * Math.PI) + 0.12 * Math.pow(u, 3) * (1 - front * 0.6);
      }
      verts.push(x, y, z);
    }
  }
  for (let j = 0; j < ROWS; j++) for (let b = 0; b < N; b++) {
    const a = j * N + b, c = j * N + ((b + 1) % N), d = (j + 1) * N + b, e = (j + 1) * N + ((b + 1) % N);
    idx.push(a, d, c, c, d, e);
  }
  const g = new THREE.BufferGeometry();
  const P = new Float32Array(verts);
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // the skin shader wants the same attribute set as the face
  const n = P.length / 3, dir = new Float32Array(n * 3), rest = new Float32Array(n * 3), v = new THREE.Vector3();
  const fromHead = toHead.clone().invert();
  for (let i = 0; i < n; i++) {
    v.fromArray(P, i * 3).sub(cranC).divide(radii); dir.set([v.x, v.y, v.z], i * 3);
    v.fromArray(P, i * 3).applyMatrix4(fromHead); rest.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('aHead', g.attributes.position.clone());
  g.setAttribute('aRest', new THREE.BufferAttribute(rest, 3));
  const nc = new THREE.Color(skinHex); nc.setRGB(nc.r * NECK_K[0], nc.g * NECK_K[1], nc.b * NECK_K[2], THREE.LinearSRGBColorSpace);
  neckMesh = new THREE.Mesh(g, skinMaterial(null, nc));
  head.add(neckMesh);
  ink(neckMesh, 0.01);
  skinTargets.push(neckMesh);
}

function onHead(x, y) {
  head.updateMatrixWorld(true);
  const o = head.localToWorld(new THREE.Vector3(x, y, 5));
  const d = new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
  rc.set(o, d);
  const h = rc.intersectObject(face, false)[0];
  if (!h) return null;
  return { p: head.worldToLocal(h.point.clone()), n: h.face.normal.clone() };
}

function buildAtlas() {
  const cv = document.createElement('canvas'); cv.width = 4000; cv.height = 400;
  const ctx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 8;
  PATCHES.forEach((n, i) => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, i * 400 + 6, 6, 388, 388); tex.needsUpdate = true; };
    img.src = `patches/${n}.png`;
  });
  return tex;
}

// ---------------------------------------------------------------- textures
const loader = new THREE.TextureLoader();
const TEX = {};
for (const n of PATCHES) {
  TEX[n] = loader.load(`patches/${n}.png`);
  TEX[n].colorSpace = THREE.SRGBColorSpace;
  TEX[n].anisotropy = 8;
}

// ---------------------------------------------------------------- audio
let actx, muted = false;
const ac = () => (actx ||= new (window.AudioContext || window.webkitAudioContext)());
let noiseBuf;
function noise() {
  const a = ac();
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 0.4, a.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource(); s.buffer = noiseBuf; return s;
}
function env(g, t, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
function sfxSlap(big = 1) {
  if (muted) return; const a = ac(), t = a.currentTime;
  const n = noise(), bp = a.createBiquadFilter(), g = a.createGain();
  bp.type = 'bandpass'; bp.frequency.value = rand(1400, 2400); bp.Q.value = 0.7;
  n.connect(bp).connect(g).connect(a.destination); env(g, t, 0.9 * big, 0.13); n.start(t); n.stop(t + 0.2);
  const o = a.createOscillator(), og = a.createGain();
  o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
  o.connect(og).connect(a.destination); env(og, t, 0.7 * big, 0.16); o.start(t); o.stop(t + 0.2);
  // cartoon "whoop" from the victim
  const w = a.createOscillator(), wg = a.createGain(), lp = a.createBiquadFilter();
  w.type = 'triangle'; lp.type = 'lowpass'; lp.frequency.value = 2200;
  const f = rand(380, 520), t0 = t + 0.05;
  w.frequency.setValueAtTime(f, t0); w.frequency.exponentialRampToValueAtTime(f * 2.3, t0 + 0.09); w.frequency.exponentialRampToValueAtTime(f * 0.9, t0 + 0.3);
  wg.gain.setValueAtTime(0.0001, t0); wg.gain.exponentialRampToValueAtTime(0.22, t0 + 0.03); wg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
  w.connect(lp).connect(wg).connect(a.destination); w.start(t0); w.stop(t0 + 0.35);
}
function sfxBoop() {
  if (muted) return; const a = ac(), t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(300, t + 0.12);
  o.connect(g).connect(a.destination); env(g, t, 0.35, 0.14); o.start(t); o.stop(t + 0.16);
}
function sfxPop() {
  if (muted) return; const a = ac(), t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.frequency.setValueAtTime(500, t); o.frequency.exponentialRampToValueAtTime(1800, t + 0.05);
  o.connect(g).connect(a.destination); env(g, t, 0.3, 0.08); o.start(t); o.stop(t + 0.1);
}
function sfxWhiff() {
  if (muted) return; const a = ac(), t = a.currentTime, n = noise(), f = a.createBiquadFilter(), g = a.createGain();
  f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(2500, t + 0.2);
  n.connect(f).connect(g).connect(a.destination); env(g, t, 0.25, 0.22); n.start(t); n.stop(t + 0.25);
}
function sfxWin() {
  if (muted) return; const a = ac(), t = a.currentTime;
  [523, 659, 784, 1047].forEach((fq, i) => {
    const o = a.createOscillator(), g = a.createGain(); o.type = 'square'; o.frequency.value = fq;
    o.connect(g).connect(a.destination); env(g, t + i * 0.09, 0.12, 0.2); o.start(t + i * 0.09); o.stop(t + i * 0.09 + 0.25);
  });
}

// ---------------------------------------------------------------- comic FX
const WORDS = ['SLAP!', 'BLEM!', 'POW!', 'THWAP!', 'SMACK!', 'STUCK!', 'WHAP!'];
const COLORS = ['#ffc531', '#ff3da8', '#3fe0ff', '#7dff6b'];
function burst(x, y, word, color) {
  const pts = [];
  const N = 14;
  for (let i = 0; i < N * 2; i++) {
    const a = (i / (N * 2)) * Math.PI * 2, r = i % 2 ? rand(34, 44) : rand(58, 72);
    pts.push(`${85 + Math.cos(a) * r * 1.2},${65 + Math.sin(a) * r * 0.9}`);
  }
  const el = document.createElement('div'); el.className = 'burst';
  el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.setProperty('--r', rand(-14, 14) + 'deg');
  el.innerHTML = `<svg viewBox="0 0 170 130"><polygon points="${pts.join(' ')}" fill="${color || COLORS[(Math.random() * COLORS.length) | 0]}" stroke="#0d0a12" stroke-width="4" stroke-linejoin="round"/></svg><span>${word}</span>`;
  document.body.appendChild(el); setTimeout(() => el.remove(), 800);
  for (let i = 0; i < 9; i++) {
    const s = document.createElement('div'); s.className = 'spark';
    const a = Math.random() * Math.PI * 2, r = rand(70, 140);
    s.style.left = x + 'px'; s.style.top = y + 'px';
    s.style.setProperty('--dx', Math.cos(a) * r + 'px'); s.style.setProperty('--dy', Math.sin(a) * r + 'px');
    s.style.background = COLORS[i % COLORS.length];
    document.body.appendChild(s); setTimeout(() => s.remove(), 650);
  }
}


// ---------------------------------------------------------------- reactions
const spin = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
let squash = 0, squashV = 0, grimace = 0, grimaceDir = 0, worry = 0;
const eyes = [{ side: -1, squint: 0 }, { side: 1, squint: 0 }];
let blink = 0;
function react(localHit, strength = 1, eyeSide = 0) {
  spin.vy += localHit.x * 6 * strength;
  spin.vx += -(localHit.y + 0.4) * 4 * strength;
  spin.vz += -localHit.x * 2.5 * strength;
  squashV -= 8 * strength;
  grimace = Math.min(1.2, grimace + 1.0 * strength);
  grimaceDir = Math.sign(localHit.x) || 1;
  for (const e of eyes) {
    const near = eyeSide ? (e.side === eyeSide ? 1.3 : 0.6) : 1 - Math.min(0.45, Math.abs(localHit.x - e.side * 0.3) * 0.5);
    e.squint = Math.min(1.3, Math.max(e.squint, near * strength));
  }
}
function toHeadLocal(worldP) { return head.worldToLocal(worldP.clone()); }

// ---------------------------------------------------------------- stickers
const stickers = []; // { m: Matrix4, idx, t, c }
function faceScale() { return face.getWorldScale(new THREE.Vector3()).x; }
function stickOn(hit, name) {
  scene.updateMatrixWorld(true);
  const inv = face.matrixWorld.clone().invert();
  let c = hit.point.clone().applyMatrix4(inv);
  // magnet: a patch dropped near a zit snaps onto it
  if (zits.length) {
    let best = null, bd = 0.17 / faceScale();
    for (const z of zits) { const d = z.p.distanceTo(c); if (d < bd) { bd = d; best = z; } }
    if (best) c = best.p.clone();
  }
  const nz = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(inv);
  const tmp = Math.abs(nz.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  let xa = new THREE.Vector3().crossVectors(tmp, nz).normalize();
  let ya = new THREE.Vector3().crossVectors(nz, xa).normalize();
  const ang = rand(-0.45, 0.45);
  const x2 = xa.clone().multiplyScalar(Math.cos(ang)).addScaledVector(ya, Math.sin(ang));
  const y2 = ya.clone().multiplyScalar(Math.cos(ang)).addScaledVector(xa, -Math.sin(ang));
  const size = rand(0.13, 0.155) / faceScale(), depth = 0.12 / faceScale();
  const m = new THREE.Matrix4().set(
    x2.x / size, x2.y / size, x2.z / size, -x2.dot(c) / size + 0.5,
    y2.x / size, y2.y / size, y2.z / size, -y2.dot(c) / size + 0.5,
    nz.x / depth, nz.y / depth, nz.z / depth, -nz.dot(c) / depth,
    0, 0, 0, 1);
  if (stickers.length >= MAX_STICK) stickers.shift();
  stickers.push({ m, idx: PATCHES.indexOf(name), t: 0, c });
  syncStickers();
  let covered = 0;
  for (const z of [...zits]) if (z.p.distanceTo(c) < size * 0.45 + 0.02 / faceScale()) { removeZit(z); covered++; }
  return covered;
}
window.__dbg = { stickers, hairU, get face() { return face; } };
function syncStickers() {
  hairU.uStickN.value = stickers.length;
  stickers.forEach((st, i) => {
    hairU.uStickM.value[i].copy(st.m);
    const k = st.t;
    hairU.uStickI.value[i].set(st.idx, 1 / (1 + 0.6 * Math.pow(1 - k, 3) - 0.08 * Math.sin(k * Math.PI)), 1, 0);
  });
}
function peelAll() { stickers.length = 0; syncStickers(); updateBars(); }

// ---------------------------------------------------------------- zits (BLEM MODE)
const zits = [];
let zitMode = false;
const zitHud = document.getElementById('zitHud');
const setZitN = () => { const el = document.getElementById('zitN'); if (el) el.textContent = zits.length; };
function spawnZits(n = 7) {
  clearZits();
  hairU.uZitR.value = 0.04 / faceScale();
  const inv = face.matrixWorld.clone().invert();
  let tries = 0;
  while (zits.length < n && tries++ < 500) {
    const x = rand(-0.62, 0.62), y = rand(-0.72, 0.55);
    const nearEye = Math.hypot(Math.abs(x) - 0.32, (y - 0.12) * 1.3) < 0.2;
    const nearNose = Math.abs(x) < 0.2 && y > -0.38 && y < 0.2;
    const nearMouth = Math.abs(x) < 0.32 && y < -0.38 && y > -0.75;
    if (nearEye || nearNose || nearMouth) continue;
    const h = onHead(x, y); if (!h) continue;
    const p = head.localToWorld(h.p.clone()).applyMatrix4(inv);
    if (zits.some((z) => z.p.distanceTo(p) < 0.2 / faceScale())) continue;
    zits.push({ p, ph: Math.random() * 6 });
  }
  syncZits(); zitHud.style.display = 'block'; setZitN();
}
function syncZits() {
  hairU.uZit.value.forEach((v, i) => { const z = zits[i]; if (z) v.set(z.p.x, z.p.y, z.p.z, 1); else v.set(0, 0, 0, 0); });
}
function removeZit(z) { zits.splice(zits.indexOf(z), 1); syncZits(); setZitN(); }
function clearZits() { for (const z of [...zits]) removeZit(z); }

// ---------------------------------------------------------------- UI: rails + dragging
const railL = document.getElementById('railL'), railR = document.getElementById('railR');
const ghost = document.getElementById('ghost'), hint = document.getElementById('hint');
PATCHES.forEach((n, i) => {
  const d = document.createElement('div'); d.className = 'patch'; d.dataset.name = n;
  d.innerHTML = `<img src="patches/${n}.png" alt="${n} patch" draggable="false">`;
  (i < 5 ? railL : railR).appendChild(d);
});

const ndc = new THREE.Vector2();
let drag = null;       // sticker drag
let rotDrag = null;    // turntable drag
let yawT = 0, yaw = 0, pitchT = 0, pitch = 0;
const pointer = { x: 0, y: 0 };

function pick(clientX, clientY, objs) {
  ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  rc.setFromCamera(ndc, camera);
  return rc.intersectObjects(objs, false)[0];
}

document.addEventListener('pointerdown', (e) => {
  const p = e.target.closest?.('.patch');
  ac().resume?.();
  if (p) {
    e.preventDefault();
    drag = { name: p.dataset.name, el: p, sx: e.clientX, sy: e.clientY };
    p.classList.add('picked');
    ghost.classList.remove('back'); ghost.style.opacity = 1;
    ghost.src = `patches/${drag.name}.png`; ghost.style.display = 'block';
    ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
    worry = 1;
    return;
  }
  if (e.target === canvas) rotDrag = { x: e.clientX, y: e.clientY, yaw0: yawT, pitch0: pitchT, moved: false };
});
document.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = -(e.clientY / innerHeight) * 2 + 1;
  if (drag) { ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; }
  else if (rotDrag) {
    const dx = e.clientX - rotDrag.x, dy = e.clientY - rotDrag.y;
    if (Math.hypot(dx, dy) > 5) rotDrag.moved = true;
    yawT = THREE.MathUtils.clamp(rotDrag.yaw0 + dx * 0.008, -1.5, 1.5);
    pitchT = THREE.MathUtils.clamp(rotDrag.pitch0 + dy * 0.004, -0.3, 0.35);
  }
});
document.addEventListener('pointerup', (e) => {
  if (drag) {
    const d = drag; drag = null; worry = 0;
    const eyeHit = pick(e.clientX, e.clientY, eyeTargets);
    const skinHit = pick(e.clientX, e.clientY, skinTargets);
    const hit = eyeHit && (!skinHit || eyeHit.distance < skinHit.distance + 0.02) ? null : skinHit;
    if (eyeHit && !hit) {
      // poked right in the eye — no sticker, big reaction
      react(toHeadLocal(eyeHit.point), 1.4, eyeHit.object.userData.side);
      sfxSlap(1.2); burst(e.clientX, e.clientY, ['MY EYE!', 'OOF!', 'AYY!'][(Math.random() * 3) | 0], '#ff3da8');
      flyBack(d);
    } else if (hit) {
      const covered = stickOn(hit, d.name);
      react(toHeadLocal(hit.point), 1);
      sfxSlap(); burst(e.clientX, e.clientY, WORDS[(Math.random() * WORDS.length) | 0]);
      if (covered) { setTimeout(sfxPop, 90); }
      if (zitMode && covered && zits.length === 0) {
        setTimeout(() => { sfxWin(); burst(innerWidth / 2, innerHeight * 0.32, 'CLEAR SKIN!', '#7dff6b'); }, 350);
        zitHud.innerHTML = 'ALL CLEAR ✦';
      }
      ghost.style.display = 'none'; d.el.classList.remove('picked');
      hint.style.opacity = 0; updateBars();
    } else flyBack(d);
    return;
  }
  if (rotDrag && !rotDrag.moved) {
    const h = pick(e.clientX, e.clientY, [...skinTargets, ...eyeTargets]);
    if (h) { react(toHeadLocal(h.point), 0.55, h.object.userData.side || 0); sfxBoop(); burst(e.clientX, e.clientY, 'BOOP', '#3fe0ff'); }
  }
  rotDrag = null;
});
function flyBack(d) {
  sfxWhiff();
  const r = d.el.getBoundingClientRect();
  ghost.classList.add('back');
  ghost.style.left = r.left + r.width / 2 + 'px'; ghost.style.top = r.top + r.height / 2 + 'px';
  setTimeout(() => { ghost.style.display = 'none'; ghost.classList.remove('back'); d.el.classList.remove('picked'); }, 300);
}

const patchBar = document.getElementById('patchBar');
function updateBars() { patchBar.style.width = Math.min(100, 4 + stickers.length * 9.6) + '%'; }

document.getElementById('resetBtn').onclick = () => { peelAll(); sfxWhiff(); if (zitMode) { spawnZits(); zitHud.innerHTML = 'ZITS LEFT: <b id="zitN">' + zits.length + '</b>'; } };
document.getElementById('zitBtn').onclick = (e) => {
  zitMode = !zitMode; e.currentTarget.classList.toggle('on', zitMode);
  if (zitMode) {
    peelAll(); zitHud.innerHTML = 'ZITS LEFT: <b id="zitN"></b>';
    zitHud.style.display = 'block'; spawnZits(); sfxBoop();
    burst(innerWidth / 2, innerHeight * 0.3, 'COVER EM!', '#ff3da8');
  } else { clearZits(); zitHud.style.display = 'none'; }
};
for (const b of document.querySelectorAll('#tones .sw')) b.onclick = () => {
  if (!face || cur.tone === b.dataset.tone) return;
  cur.tone = b.dataset.tone; document.querySelectorAll('#tones .sw').forEach((x) => x.classList.toggle('on', x === b)); applyLook(); sfxBoop?.();
};
for (const b of document.querySelectorAll('#sexes .btn')) b.onclick = () => {
  if (!face || cur.sex === b.dataset.sex) return;
  cur.sex = b.dataset.sex; document.querySelectorAll('#sexes .btn').forEach((x) => x.classList.toggle('on', x === b)); applyLook(); sfxBoop?.();
};
document.getElementById('muteBtn').onclick = (e) => { muted = !muted; e.currentTarget.textContent = muted ? '🔇' : '🔊'; };

// ---------------------------------------------------------------- resize
function resize() {
  const w = innerWidth, h = innerHeight, aspect = w / h;
  renderer.setSize(w, h, false);
  camera.aspect = aspect;
  const mobile = w <= 760 || aspect < 1;
  const halfH = mobile ? 1.75 : 1.7, halfW = 1.15;
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = Math.max(halfH / tanH, halfW / (tanH * aspect));
  LOOK.y = mobile ? -0.3 : -0.4;
  camera.position.set(0, LOOK.y + 0.35, dist);
  camera.lookAt(LOOK);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();


// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let nextBlink = 2;
// idle life: occasional wink at the viewer, little glances around; head + eyes follow a dragged patch
let wink = 0, winkSide = 1, nextWink = 6, nextGlance = 1.5;
const glance = { x: 0, y: 0 }, look = { x: 0, y: 0 };
const morph = (name, v) => { const i = M[name]; if (i !== undefined) face.morphTargetInfluences[i] = THREE.MathUtils.clamp(v, 0, 1); };
// which ARKit side (L/R) sits at screen-left (-x) — set once after load
let SIDE_NEG = 'L';
function tick() {
  const dt = Math.min(clock.getDelta(), 1 / 30), t = clock.elapsedTime;
  yaw += (yawT + Math.sin(t * 0.6) * 0.06 - yaw) * Math.min(1, dt * 8);
  pitch += (pitchT - pitch) * Math.min(1, dt * 8);
  bust.rotation.y = yaw;
  bust.position.y = Math.sin(t * 1.6) * 0.012;
  for (const ax of ['x', 'y', 'z']) {
    const v = 'v' + ax;
    spin[v] += (-60 * spin[ax] - 7 * spin[v]) * dt;
    spin[ax] += spin[v] * dt;
  }
  // where he's looking: the dragged patch (strong), otherwise a wandering glance + a hint of the cursor
  nextGlance -= dt;
  if (nextGlance < 0) {
    const atYou = Math.random() < 0.45;
    glance.x = atYou ? 0 : rand(-0.32, 0.32); glance.y = atYou ? 0 : rand(-0.12, 0.14);
    nextGlance = rand(1.2, 3.8);
  }
  const lx = drag ? pointer.x * 0.9 : glance.x + pointer.x * 0.12, ly = drag ? pointer.y * 0.7 : glance.y + pointer.y * 0.08;
  look.x += (lx - look.x) * Math.min(1, dt * (drag ? 10 : 7)); look.y += (ly - look.y) * Math.min(1, dt * (drag ? 10 : 7));
  const hTurn = drag ? 0.38 : 0.12; // the head turns to follow, the eyes do the rest
  headPivot.rotation.set(pitch * 0.6 + spin.x + Math.sin(t * 1.1) * 0.015 - look.y * hTurn * 0.7, spin.y + look.x * hTurn, spin.z + Math.sin(t * 0.7) * 0.02);
  squashV += (-140 * squash - 9 * squashV) * dt; squash += squashV * dt;
  head.scale.set(1 - squash * 0.03, 1 + squash * 0.04, 1 - squash * 0.015);

  if (face) {
    nextBlink -= dt;
    if (nextBlink < 0) { blink = 1; nextBlink = rand(2.2, 5); if (Math.random() < 0.15) nextBlink = 0.25; }
    blink = Math.max(0, blink - dt * 7);
    const b = Math.sin(blink * Math.PI);
    nextWink -= dt;
    if (nextWink < 0 && !drag && grimace < 0.1) { wink = 1; winkSide = Math.random() < 0.5 ? -1 : 1; nextWink = rand(9, 18); }
    wink = Math.max(0, wink - dt * 1.7);
    const w = Math.pow(Math.sin(wink * Math.PI), 0.5); // snaps shut, holds a beat, opens
    grimace = Math.max(0, grimace - dt * 1.3);
    const g = Math.min(1, grimace);
    for (const e of eyes) {
      e.squint = Math.max(0, e.squint - dt * 1.2);
      const s = Math.min(1, e.squint);
      const k = e.side < 0 ? SIDE_NEG : (SIDE_NEG === 'L' ? 'R' : 'L');
      const wk = e.side === winkSide ? w : 0;
      morph('eyeBlink_' + k, Math.max(b, s * 0.95, wk, 0.14 - worry * 0.14));
      morph('eyeSquint_' + k, 0.32 + s * 0.7);
      morph('cheekSquint_' + k, 0.1 + s * 0.9 + wk * 0.6);
      morph('browDown_' + k, 0.15 + s * 0.9 - worry * 0.15);
      morph('noseSneer_' + k, s * 0.7);
      morph('eyeWide_' + k, worry * 0.45);
      morph('browOuterUp_' + k, worry * 0.2);
      const towards = (grimaceDir === e.side) ? 1 : 0.55;
      morph('mouthStretch_' + k, g * 0.7 * towards);
      morph('mouthUpperUp_' + k, g * 0.55 * towards);
      morph('mouthFrown_' + k, g * 0.35 + worry * 0.35);
      morph('mouthSmile_' + k, (k === 'R' ? 0.2 : 0.1) * (1 - g) + w * (e.side === winkSide ? 0.55 : 0.2));
      morph('mouthPress_' + k, 0.04 * (1 - g));
      morph('mouthRollLower_' + k, 0);
    }
    morph('browInnerUp', worry * 0.85);
    morph('jawOpen', g * 0.12 + worry * 0.05);
    morph('mouthShrugLower', 0.12 * (1 - g));
    morph('mouthRollLower', 0.1 * (1 - g));
    morph('mouthFunnel', worry * 0.12);
    // eyes track the patch while dragging, otherwise drift toward the cursor
    const gx = look.x * (drag ? 0.45 : 0.8) - yaw * 0.35;
    const gy = look.y * (drag ? 0.5 : 0.9);
    for (const [grp, r] of [[eyeL, eyeRest.L], [eyeR, eyeRest.R]]) {
      grp.rotation.y += (r.y + THREE.MathUtils.clamp(gx, -0.45, 0.45) - grp.rotation.y) * Math.min(1, dt * 12);
      grp.rotation.x += (r.x + THREE.MathUtils.clamp(-gy, -0.25, 0.25) - grp.rotation.x) * Math.min(1, dt * 12);
    }
  }

  let anim = false;
  for (const st of stickers) if (st.t < 1) { st.t = Math.min(1, st.t + dt * 6); anim = true; }
  if (anim) syncStickers();
  if (face) updateLipRing();
  if (zits.length && face) hairU.uZitR.value = (0.04 + Math.sin(t * 5) * 0.004) / faceScale();

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
loadHead().then(() => { document.body.classList.add('ready'); }).catch((e) => { console.error(e); });
tick();
