import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { loadFemaleHead } from './femhead.js?v=58';

// Head model: three.js example "facecap" (ARKit 52-blendshape head). Placeholder until the real talent scan/model exists.
const HEAD_URL = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r176/examples/models/gltf/facecap.glb';
const LIBS = 'https://cdn.jsdelivr.net/npm/three@0.176.0/examples/jsm/libs/';

// ---------------------------------------------------------------- setup
// three sticker packs (from the BlemInk pack sheets); keys double as paths under patches/
const PACKS = {
  street: ['spade', 'crown', 'boombox', 'dice', 'xxface', 'yinyang', 'peace', 'anarchy', 'dollar', 'eightball'],
  goth: ['fangs', 'voodoo', 'spider', 'snake', 'eye', 'moon', 'cross', 'cat', 'webheart', 'skull'].map((n) => 'goth/' + n),
  trad: ['rose', 'swallow', 'panther', 'diamond', 'flame', 'anchor', 'butterfly', 'nstar', 'cherries', 'sun'].map((n) => 'trad/' + n),
};
const PACK_ORDER = ['street', 'goth', 'trad'];
const PATCHES = PACK_ORDER.flatMap((k) => PACKS[k]); // atlas slot = index here (10 per row, one row per pack)
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
// phones: cap the render resolution (fill-rate bound; the scans' skin shader is heavy at 3x)
const IS_MOBILE = matchMedia('(pointer: coarse)').matches || innerWidth <= 760;
renderer.setPixelRatio(Math.min(devicePixelRatio, IS_MOBILE ? 1.5 : 2));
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
  uOwnHair: { value: 0 }, uStyle: { value: 0 }, uBlush: { value: 0 }, uReal: { value: 0 }, uLipBox: { value: new THREE.Vector4(0, -0.43, 0.215, 0.085) }, uStub: { value: 1 }, uBrowK: { value: 1 }, uLipCol: { value: new THREE.Color(0x5a1428) }, uLidCol: { value: new THREE.Vector3(0.5, 0.3, 0.22) }, uLipAmt: { value: 0 }, uFHL: { value: new THREE.Vector3(0.62, -0.04, 0.16) }, uMHL: { value: 0.5 }, uYouth: { value: 0 },
  uUndo: { value: new THREE.Matrix4() }, // inverse of the head's wobble (slap spin + squash): the lower neck stays on the body
};
const MAX_STICK = 24;

// shared GLSL: zones (hair / beard / brows / lips), noise, patches, zits
const ZONE_GLSL = /* glsl */`
  varying vec3 vDir; varying vec3 vRest; varying vec3 vHead;
  uniform vec3 uHair; uniform float uHL, uHLBack, uSide, uCheekSide, uCheekFront;
  uniform float uOwnHair, uStyle, uStub, uBrowK, uLipAmt, uBlush, uReal, uMHL, uYouth; uniform vec3 uFHL; uniform vec3 uLipCol, uLidCol; uniform vec4 uLipBox;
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
    hair = smoothstep(hy - 0.012 - 0.03 * uReal, hy + 0.012 + 0.03 * uReal, h.y + jit * (0.014 + 0.04 * uReal));
    // tapered: short at the edges and on the sides/nape, fuller on top; shells thin out before the head mesh ends
    float fade = smoothstep(hy, hy + 0.22, h.y);
    hairLen = hair * mix(0.2, 0.72, fade) * mix(0.4, 1.0, smoothstep(-0.1, 0.5, h.y)) * smoothstep(-0.28, -0.08, h.y);
    hair *= mix(0.92, 1.0, fade); // crisp, opaque line-up
    if (uStyle > 0.5) hairLen = 0.0; // slicked back: colour + gloss only
    float ax = abs(h.x);
    beard = 0.0; beardLen = 0.0; // clean-shaven
    lips = (1.0 - smoothstep(0.8, 1.05, length(vec2((h.x - uLipBox.x) / uLipBox.z, (h.y - uLipBox.y) / uLipBox.w)))) * smoothstep(0.55, 0.7, h.z + 0.25 * uReal);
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
    if (uReal > 0.5) { hairLen = 0.0; brow = 0.0; } // scanned head: real brows in its texture; hair only tints the bare scalp under her curls
  }
  // old-english face tattoo arched across the forehead, just above the brows
  float tatMask(){
    vec3 h = vHead;
    // sits just above the brow on the viewer's left, following its arch
    float cx = -0.2, W = 0.46, y0 = 0.285, H = 0.208; // brand/tattoo-blemink.png is ~2.2:1 and already arched
    float yy = h.y + 0.25 * (h.x - cx) * (h.x - cx);
    vec2 uv = vec2((h.x - cx + W * 0.5) / W, (yy - y0) / H);
    float m = 0.0;
    if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) m = texture2D(uTat, uv).a * smoothstep(0.45, 0.6, h.z);
    // small marks (teardrop, star) from a face-wide sheet
    vec2 uv2 = vec2((h.x + 0.75) / 1.5, (h.y + 0.65) / 1.5);
    if (uv2.x >= 0.0 && uv2.x <= 1.0 && uv2.y >= 0.0 && uv2.y <= 1.0) m = max(m, texture2D(uTat2, uv2).a * smoothstep(0.2, 0.35, h.z));
    return m;
  }
  // 360 waves brushed out from the crown (men): ridges ring the crown and fade out at the edges
  float waves(){
    vec3 h = vHead; vec3 c = vec3(0.0, 0.98, -0.28);
    float d = distance(h, c), a = atan(h.x, h.z - c.z);
    float w = 0.5 + 0.5 * sin(d * 52.0 + a * 1.5 + vnoise(h * 9.0) * 2.2);
    return mix(0.5, w, smoothstep(0.25, 0.45, d) * smoothstep(1.25, 0.85, d));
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
  // returns the patch footprint (clear film); ink = the printed linework only (the white sticker fill is see-through once stuck)
  float stickMask(out vec3 col, out float ink){
    float m = 0.0; col = vec3(0.0); ink = 0.0;
    for (int i = 0; i < 24; i++) {
      if (i >= uStickN) break;
      vec3 q = (uStickM[i] * vec4(vRest, 1.0)).xyz;
      vec4 info = uStickI[i];
      vec2 uv = (q.xy - 0.5) * info.y + 0.5;
      // derivatives taken before the early-out so mip selection stays sane at the patch border
      vec2 gx = dFdx(uv) * vec2(0.1, 1.0 / 3.0), gy = dFdy(uv) * vec2(0.1, 1.0 / 3.0);
      if (abs(q.z) > 1.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
      vec2 cuv = clamp(uv, 0.004, 0.996);
      float col10 = mod(info.x, 10.0), row3 = floor(info.x / 10.0 + 0.01);
      vec4 tc = textureGrad(uAtlas, vec2((col10 + cuv.x) / 10.0, 1.0 - (row3 + 1.0 - cuv.y) / 3.0), gx, gy);
      float a = smoothstep(0.35, 0.65, tc.a);
      float k = a * clamp((1.0 - min(tc.r, min(tc.g, tc.b))) * 1.15, 0.0, 1.0); // white -> clear
      col = mix(col, vec3(0.012, 0.012, 0.016), k);
      ink = max(ink, k);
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
    // scanned heads carry their own neck down into the collar: when the head spins/squashes after a slap, bend the neck
    // (blend from the head's motion at the jaw to none at the collar) instead of swinging it rigidly out of the body
    s.vertexShader = ZONE_VS_HEAD + 'uniform mat4 uUndo; uniform float uReal;\n' + s.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDir = aDir; vRest = aRest; vHead = aHead;')
      .replace('#include <defaultnormal_vertex>', 'float wNeck = mix(1.0, smoothstep(-1.12, -0.8, aHead.y), uReal);\nobjectNormal = normalize(mix(mat3(uUndo) * objectNormal, objectNormal, wNeck));\n#include <defaultnormal_vertex>')
      .replace('#include <project_vertex>', 'transformed = mix((uUndo * vec4(transformed, 1.0)).xyz, transformed, wNeck);\n#include <project_vertex>');
    s.fragmentShader = ZONE_GLSL + 'float hairAmt; float beardAmt; float stickAmt; float lipAmt; float tatAmt; float stbAmt; float ownHM = 0.0; float lidK = 0.0;\n' + s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float hair, hairLen, beard, beardLen, brow, lips;
          zones(hair, hairLen, beard, beardLen, brow, lips);
          // scanned head: lipstick only where the photo is actually lip (red), so it never bleeds past the lip line
          float ownH = 0.0;
          #ifdef USE_MAP
          if (uReal > 0.5) { // her texture's eye openings are dark socket texels; a closing lid stretches over them -> repaint as lid skin
            vec3 tintC = diffuse; // the tone remap alone (material colour; dividing by the texel skews hue where a channel is ~0)
            vec2 eq = vec2((abs(vHead.x) - 0.23) / 0.15, (vHead.y - 0.12) / 0.085);
            float lm = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            float sock = (1.0 - smoothstep(0.8, 1.0, length(eq))) * smoothstep(0.16, 0.05, lm);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb / max(sampledDiffuseColor.rgb, vec3(0.002)) * uLidCol, sock);
            // hair texels left on the skin beside the face (sideburns/temples): matte curly hair, not glossy skin
            float faceOv = (1.0 - smoothstep(0.42, 0.5, abs(vHead.x))) * smoothstep(0.25, 0.4, vHead.z) * step(vHead.y, 0.46);
            // her old curly texels at the temples/sideburns: repaint as plain skin (the sleek hairline is geometric)
            float texHair = smoothstep(0.1, 0.05, lm) * (1.0 - faceOv) * (1.0 - step(0.12, sock)) * (1.0 - hair);
            // nape / in front of the ears the scan's painted hairline is cut per-triangle into dark stair-steps: repaint it as skin too (not the ear itself)
            float earQ = length(vec3((abs(vHead.x) - 0.66) / 0.12, (vHead.y + 0.06) / 0.26, (vHead.z + 0.08) / 0.12));
            float fillZ = max(1.0 - smoothstep(1.45, 1.6, atan(abs(vHead.x), vHead.z + 0.02)), 1.0 - smoothstep(-0.5, -0.38, vHead.y)); // where the hair cap's fill layer is skin too
            texHair = max(texHair, smoothstep(0.3, 0.12, lm) * (1.0 - faceOv) * smoothstep(0.9, 1.2, earQ) * (1.0 - hair) * fillZ);
            texHair *= 1.0 - uOwnHair;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb / max(sampledDiffuseColor.rgb, vec3(0.002)) * uLidCol * 1.25, texHair);
            // her own sculpted hair: blonde/dark-root texels outside the face keep the photo's colour (no skin-tone tint)
            vec3 sc = sampledDiffuseColor.rgb;
            float blond = smoothstep(0.78, 0.86, sc.g / max(sc.r, 0.002)) + smoothstep(0.06, 0.02, lm);
            ownH = uOwnHair * max(clamp(blond, 0.0, 1.0) * (1.0 - faceOv) * smoothstep(1.0, 1.25, earQ) * smoothstep(-0.55, -0.4, vHead.y), hair);
            ownH = max(ownH, uOwnHair * (1.0 - faceOv) * smoothstep(1.0, 1.25, earQ) * max(smoothstep(0.0, 0.06, vHead.y - mix(0.1, 0.5, smoothstep(0.05, 0.4, vHead.z))), smoothstep(-0.05, -0.2, vHead.z) * smoothstep(-0.45, -0.3, vHead.y))); // whole scalp
            vec3 dk = vec3(0.075, 0.048, 0.032) * (0.45 + 2.2 * dot(sc, vec3(0.333))); // dark brown-black, keeping the strand detail
            // his sculpted short hair: hair texels are dark and nearly grey, skin is warm (r >> b); outside the face/ears,
            // keep the photo's own colour (no skin-tone remap) and shade it matte
            float warm = (sampledDiffuseColor.r - sampledDiffuseColor.b) / max(sampledDiffuseColor.r, 0.02);
            float ownM = uOwnHair * (1.0 - uStyle) * smoothstep(0.3, 0.16, warm) * smoothstep(0.35, 0.2, lm) * (1.0 - faceOv * step(vHead.y, 0.5)) * smoothstep(1.0, 1.2, earQ) * smoothstep(-0.6, -0.45, vHead.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, sampledDiffuseColor.rgb * vec3(0.8, 0.78, 0.76), ownM);
            if (uStyle < 0.5 && uOwnHair > 0.5) {
              // a lower, fuller hairline: short hair painted down over the top of the forehead, crisp line-up, squared temples
              float thM = atan(abs(vHead.x), vHead.z + 0.02);
              float hyM = uMHL + 0.03 * smoothstep(0.35, 0.7, thM);
              float grain = hsh(floor(vHead * 900.0)), jm = (vnoise(vec3(vHead.x * 300.0, vHead.y * 20.0, vHead.z * 300.0)) - 0.5) * 0.012;
              float hl = smoothstep(hyM - 0.006, hyM + 0.012, vHead.y + jm) * smoothstep(0.1, 0.3, vHead.z) * (1.0 - smoothstep(0.85, 1.0, thM));
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.024, 0.02) * (0.3 + 1.5 * grain) * (0.7 + 0.6 * vnoise(vHead * 140.0)), hl * (1.0 - ownM) * 0.94);
              ownM = max(ownM, hl);
              // younger: even out the photo's creases/eye bags/spots on the face (pull texel brightness toward the cheek average)
              vec3 avgL = uLidCol / 0.8; float la = dot(avgL, vec3(0.3, 0.59, 0.11)), ls = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11));
              float ratio = la / max(ls, 0.002);
              float fm = faceOv * smoothstep(0.32, 0.22, vHead.y) * smoothstep(-1.0, -0.85, vHead.y) * smoothstep(4.0, 2.6, ratio) * (1.0 - step(0.12, sock)) * (1.0 - ownM) * (1.0 - lips);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb / max(sampledDiffuseColor.rgb, vec3(0.002)) * avgL, fm * uYouth);
              vec3 evenC = tintC * avgL; // skin at the cheek's average brightness
              // his lids: the photo's socket is dark with yellow streaks, and the hard-edged repaint above left an outlined patch
              // around each eye. Soft, skin-matched lids instead (a touch deeper than the cheek, like real lid skin).
              float lidM = (1.0 - smoothstep(0.7, 1.6, length(eq))) * smoothstep(0.3, 0.5, vHead.z);
              // only the photo's dark socket texels are replaced; the rest of the lid keeps its own skin detail
              diffuseColor.rgb = mix(diffuseColor.rgb, evenC * vec3(0.77, 0.72, 0.695) * (0.92 + 0.16 * vnoise(vHead * 320.0)), lidM * smoothstep(1.12, 1.8, ratio));
              // brows: the photo's are thin + patchy and the tone remap lightens them -> dark, fuller, matte brows on every tone
              // (only the photo's own brow hairs are deepened: a painted brow shape never lined up with them and read patchy)
              float bBand = smoothstep(0.15, 0.2, vHead.y) * (1.0 - smoothstep(0.31, 0.35, vHead.y)) * smoothstep(0.05, 0.09, abs(vHead.x)) * (1.0 - smoothstep(0.4, 0.45, abs(vHead.x) + 0.25 * max(vHead.y - 0.3, 0.0))) * smoothstep(0.4, 0.55, vHead.z);
              float bHair = bBand * smoothstep(1.25, 2.0, ratio) * mix(1.0, smoothstep(2.4, 3.2, ratio), smoothstep(0.27, 0.31, vHead.y)) * (1.0 - lidM * smoothstep(1.0, 0.8, length(eq)));
              diffuseColor.rgb = mix(diffuseColor.rgb, sampledDiffuseColor.rgb * vec3(0.32, 0.26, 0.23), bHair * 0.85); // dark brown-black, keeping the strand detail
              ownM = max(ownM, bHair);
              // rings around the eyes: lid creases / bag lines in the photo; even them out (not the lash line, not the brows)
              vec2 er = vec2((abs(vHead.x) - 0.245) / 0.2, (vHead.y - 0.125) / 0.13);
              float rl = length(er);
              float ring = smoothstep(0.45, 0.62, rl) * (1.0 - smoothstep(1.2, 1.45, rl)) * smoothstep(0.35, 0.5, vHead.z) * (1.0 - bBand);
              diffuseColor.rgb = mix(diffuseColor.rgb, evenC, ring * smoothstep(1.4, 2.4, ratio) * smoothstep(9.0, 4.0, ratio) * (1.0 - step(0.12, sock)) * clamp(0.55 + uYouth, 0.0, 1.0)); // only the dark crease lines
              // patchy stubble specks on the lip, chin, jaw and neck: clean-shaven skin
              float stubR = smoothstep(-0.22, -0.3, vHead.y) * smoothstep(-1.5, -1.3, vHead.y) * smoothstep(-0.2, 0.05, vHead.z) * smoothstep(1.0, 1.3, earQ) * (1.0 - lips);
              diffuseColor.rgb = mix(diffuseColor.rgb, evenC, stubR * smoothstep(16.0, 1.1, ratio));
              // stray hair specks on the temples, below his cut's line-up (the photo's hairline is receded there)
              float templeR = smoothstep(0.27, 0.33, vHead.y) * smoothstep(0.3, 0.38, abs(vHead.x)) * smoothstep(1.0, 1.3, earQ) * (1.0 - bHair);
              diffuseColor.rgb = mix(diffuseColor.rgb, evenC * 0.95, templeR * smoothstep(1.15, 1.7, ratio));
              // forehead: the photo's pores/blemish specks read as spots once the light tone stretches them; even the dark ones out
              float foreR = smoothstep(0.2, 0.25, vHead.y) * (1.0 - bHair) * (1.0 - bBand * smoothstep(0.29, 0.25, vHead.y)) * faceOv * (1.0 - hl); // above the brow's body, stray specks go too
              diffuseColor.rgb = mix(diffuseColor.rgb, evenC * (0.97 + 0.06 * vnoise(vHead * 200.0)), foreR * smoothstep(1.1, 1.45, ratio));
              // around/behind the ear: the photo's hair between the cap's cut-out and the ear got the skin-tone remap (reddish speckle ring).
              // Repaint those grey hair texels in the cap's own colour so the cut runs straight into the ear.
              float earH = smoothstep(0.32, 0.14, warm) * smoothstep(0.4, 0.22, lm) * smoothstep(-0.32, -0.2, vHead.y) * (1.0 - smoothstep(1.5, 1.9, earQ)) * (1.0 - faceOv);
              diffuseColor.rgb = mix(diffuseColor.rgb, uHair * 1.15 * (0.55 + 0.9 * vnoise(vec3(vHead.x * 700.0, vHead.y * 110.0, vHead.z * 700.0))), earH);
              ownM = max(ownM, earH);
            }
            ownH *= uStyle; // the recolour/repaint below is for her scan only
            if (uOwnHair > 0.5 && uStyle > 0.5) { // her photo has a dark painted root band + blurry blobs under the hair: one clean, soft hairline instead
              float thH = atan(abs(vHead.x), vHead.z + 0.02);
              // rounded hairline: recessed temples, then sweeping down in front of the ear
              float hyF = uFHL.x + uFHL.y * smoothstep(0.15, 0.85, thH);
              hyF = mix(hyF, 0.18, smoothstep(0.72, 1.3, thH));
              float wisp = (vnoise(vec3(vHead.x * 260.0, vHead.y * 10.0, vHead.z * 260.0)) - 0.5) * 0.018 + (vnoise(vHead * 24.0) - 0.5) * 0.012;
              // soft edge: dense hair above, a thin fringe of fine, sparse baby hairs below it
              float strands = smoothstep(0.62, 0.8, vnoise(vec3(vHead.x * 520.0, vHead.y * 16.0, vHead.z * 520.0)));
              float scalpF = smoothstep(hyF - 0.008, hyF + 0.026, vHead.y + wisp);
              scalpF = max(scalpF, strands * 0.7 * smoothstep(hyF - 0.022, hyF - 0.004, vHead.y + wisp)); // baby hairs grow out of the line, no gap
              scalpF *= smoothstep(1.0, 1.25, earQ); // never over the ear
              float front = smoothstep(-0.3, 0.0, vHead.z) * (1.0 - smoothstep(1.5, 1.7, thH));
              float below = (1.0 - scalpF) * front * smoothstep(hyF - uFHL.z, hyF - uFHL.z * 0.5, vHead.y);
              vec3 skinC = diffuseColor.rgb / max(sampledDiffuseColor.rgb, vec3(0.002)) * uLidCol * 1.25;
              diffuseColor.rgb = mix(diffuseColor.rgb, max(diffuseColor.rgb, skinC * 0.97), below);
              ownH = mix(ownH, scalpF, front);
              // at the edge the photo underneath is skin (bright), so dk would come out blond: keep edge hairs dark
              // and lift the photo's painted dark root band just above the line to her mid-brown
              vec3 edgeC = vec3(0.085, 0.056, 0.037); // = dk of her mid-brown strands
              float comb = vnoise(vec3(vHead.x * 300.0, vHead.y * 12.0, vHead.z * 300.0)) * 0.6 + vnoise(vec3(vHead.x * 90.0, vHead.y * 5.0, vHead.z * 90.0)) * 0.4; // strands combed back
              dk = mix(dk, max(dk, edgeC * (0.55 + 0.9 * comb)), front * (1.0 - smoothstep(hyF + 0.06, hyF + 0.14, vHead.y)));
              dk = mix(dk, edgeC * (0.85 + 0.3 * strands), front * (1.0 - smoothstep(hyF, hyF + 0.03, vHead.y)));
              // between the painted line and her sculpted hair the photo underneath is still forehead skin: without this it came out
              // as a pale band (a "gap" between the hairline and the hair). Any skin-bright texel under her hair gets her hair colour.
              dk = mix(dk, edgeC * (0.6 + 0.8 * comb), front * smoothstep(0.16, 0.3, dot(sc, vec3(0.333))));
            }
            diffuseColor.rgb = mix(diffuseColor.rgb, dk, ownH);
            ownHM = ownM;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.04, 0.018) * (0.6 + dot(sc, vec3(0.5))), uOwnHair * uStyle * faceOv * smoothstep(0.11, 0.06, length(vec2(abs(vHead.x) - 0.23, vHead.y - 0.12))) * smoothstep(0.09, 0.04, max(sc.r, max(sc.g, sc.b)) - min(sc.r, min(sc.g, sc.b)) + max(sc.r - sc.b, 0.0)) * smoothstep(0.78, 0.62, dot(sc, vec3(0.333)))); // dark irises (grey/blue, low-sat texels by the eyes)
          }
          lips *= mix(1.0, smoothstep(mix(1.35, 2.4, uStyle), mix(1.75, 4.2, uStyle), sampledDiffuseColor.r / max(sampledDiffuseColor.g, 0.002)), uReal);
          #endif
          float n = hsh(floor(vHead * 260.0));
          vec3 scalp = uHair * (0.75 + 0.5 * n);
          if (uStyle < 0.5) scalp *= mix(0.55, 1.5, waves());
          // skin: subtle tone variation, warmer cheeks, darker lips
          float tone = vnoise(vHead * 7.0);
          diffuseColor.rgb *= mix(0.9, 1.08, tone);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.6, 0.6), lips * (1.0 - uReal));
          lipAmt = lips;
          diffuseColor.rgb = mix(diffuseColor.rgb, uLipCol, lips * uLipAmt);
          { // soft blush high on the cheekbones
            vec2 bq = vec2((abs(vHead.x) - 0.37) / 0.14, (vHead.y + 0.07) / 0.09);
            float bl = exp(-dot(bq, bq)) * smoothstep(0.4, 0.6, vHead.z) * uBlush;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 0.82, 0.86), bl * 0.55);
          }
          float stb = stubble(); // fine dark grain + a faint shadow
          float grain = smoothstep(0.5, 0.85, hsh(floor(vHead * 700.0)));
          stbAmt = stb; diffuseColor.rgb *= mix(1.0, 0.66 - 0.3 * grain, stb);
          diffuseColor.rgb = mix(diffuseColor.rgb, scalp, beard * 0.55);
          if (uStyle > 0.5) { // slicked back: solid, combed streaks running front→back on top and backward along the sides
            float sk = smoothstep(0.3, 0.6, abs(vHead.x));
            float st = vnoise(vec3(vHead.x * mix(110.0, 5.0, sk), vHead.y * mix(5.0, 110.0, sk), vHead.z * 4.0));
            scalp = uHair * (0.55 + 0.75 * st);
          }
          if (uReal > 0.5 && uStyle > 0.5) { // scan: sleek gelled-back hair (matches the cap in buildFemaleHair), soft clean hairline
            scalp *= 0.7; // match the cap's tone so there's no grey band at the hairline
            hair = max(hair, smoothstep(0.43, 0.5, vHead.y + 0.03 * abs(vHead.x) + (vnoise(vec3(vHead.x * 220.0, vHead.y * 12.0, vHead.z * 220.0)) - 0.5) * 0.04) * 0.9);
          }
          hair *= 1.0 - uOwnHair; // her own hair is in the texture: no painted scalp
          diffuseColor.rgb = mix(diffuseColor.rgb, scalp, hair * mix(0.8, 0.97, uStyle));
          diffuseColor.rgb = mix(diffuseColor.rgb, scalp, brow * 0.7);
          hairAmt = max(max(hair, ownH), ownHM); beardAmt = max(beard, brow);
          float tat = tatMask(); tatAmt = tat; // slightly bled, blue-black ink
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.02, 0.03), tat * 0.92);
          vec3 zc; float zm = zitMask(zc);
          diffuseColor.rgb = mix(diffuseColor.rgb, zc, zm);
          vec3 sc; float sInk; stickAmt = stickMask(sc, sInk);
          diffuseColor.rgb = mix(diffuseColor.rgb, sc, sInk);
          hairAmt *= (1.0 - sInk) * (1.0 - zm); beardAmt *= (1.0 - sInk) * (1.0 - zm);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { // his lids: the normal map's sharp creases there caught the warm key light as yellow streaks -> flatten it
          vec2 lq = vec2((abs(vHead.x) - 0.23) / 0.15, (vHead.y - 0.12) / 0.085);
          lidK = uReal * uOwnHair * (1.0 - uStyle) * (1.0 - smoothstep(0.9, 1.7, length(lq))) * smoothstep(0.3, 0.5, vHead.z);
          normal = normalize(mix(normal, nonPerturbedNormal, lidK * 0.4));
        }
        { // procedural pores / micro-bumps (skin only)
          vec3 pp = vHead * 520.0;
          vec3 pn = vec3(vnoise(pp), vnoise(pp + 17.3), vnoise(pp + 41.7)) - 0.5;
          vec3 pn2 = vec3(vnoise(pp * 0.25 + 3.1), vnoise(pp * 0.25 + 9.4), vnoise(pp * 0.25 + 27.2)) - 0.5;
          normal = normalize(normal + (pn * 0.13 + pn2 * 0.08) * (1.0 - stickAmt) * (1.0 - 0.55 * uBlush));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, max(hairAmt, beardAmt)); roughnessFactor = mix(roughnessFactor, 0.3, max(stickAmt, lipAmt * 0.6 * mix(1.0, uStyle, uReal))); roughnessFactor = mix(roughnessFactor, mix(0.55, 0.16, uStyle), lipAmt * uLipAmt); roughnessFactor = mix(roughnessFactor, 0.55, hairAmt * uStyle); roughnessFactor *= mix(0.85, 1.15, vnoise(vHead * 60.0)); { vec2 cq = vec2((abs(vHead.x) - 0.36) / 0.16, (vHead.y + 0.02) / 0.1); float glow = exp(-dot(cq, cq)) * smoothstep(0.4, 0.6, vHead.z); roughnessFactor = mix(roughnessFactor, mix(0.62, 0.3, glow), uBlush * (1.0 - lipAmt) * (1.0 - hairAmt)); roughnessFactor = mix(roughnessFactor, max(roughnessFactor, mix(0.72, 0.45, glow)), uReal * (1.0 - lipAmt)); }')
      // scanned head: the coloured rim lights sit behind her; let them only graze the silhouette, not the front of the nose/chin
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n{ float back = smoothstep(0.05, -0.35, directLight.direction.z); float edge = (1.0 - smoothstep(0.2, 0.55, normalize(vDir).z)) * smoothstep(0.3, 0.7, 1.0 - dot(geometryNormal, geometryViewDir)); directLight.color *= mix(1.0, mix(0.08, 1.0, edge), back * uReal); directLight.color *= mix(1.0, 0.25, back * ownHM); }'))
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n{ float hm = max(hairAmt, beardAmt); material.sheenColor *= (1.0 - hm * 0.9) * (1.0 - stickAmt) * (1.0 - tatAmt * 0.85) * (1.0 - stbAmt * 0.6); material.specularColor *= (1.0 - tatAmt * 0.5) * (1.0 - stbAmt * 0.35); material.clearcoat *= 1.0 - hm; material.specularColor *= 1.0 - hm * 0.6; material.sheenColor *= 1.0 - hm * uReal; material.roughness = mix(material.roughness, 0.88, hm * uReal); material.specularColor *= 1.0 - hm * 0.8 * uReal; material.specularColor *= 1.0 - lidK * 0.9; material.sheenColor *= 1.0 - lidK; material.clearcoat *= 1.0 - lidK; material.roughness = mix(material.roughness, 0.7, lidK * 0.5); }');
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
          float r = mix(0.58, 0.3, uLayer / strandLen);
          if (length(f - c) > r) discard;
          vec3 zc; if (zitMask(zc) > 0.3) discard;
          vec3 sc; float sInk; if (stickMask(sc, sInk) > 0.3) discard;
          float ao = mix(0.6, 1.15, uLayer / max(len, 0.001));
          diffuseColor.rgb = (uHair * (0.7 + 0.6 * h) + vec3(0.025, 0.014, 0.008) * h) * ao;
          if (!isBrow && uStyle < 0.5) diffuseColor.rgb *= mix(0.5, 1.6, waves());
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
    if (P.cb) { // feminine: lifted cheekbones, softer brow ridge, tapered jaw angle
      const cb = G(ax, y, z, [0.4, -0.05, 0.58], [0.13, 0.09, 0.22]); x += sx * P.cb * cb; z += P.cb * 0.7 * cb; y += P.cb * 0.4 * cb;
      const brr = G(ax, y, z, [0.24, 0.27, 0.74], [0.2, 0.06, 0.14]); z -= P.brr * brr;
      const ja = G(ax, y, z, [0.52, -0.56, 0.3], [0.14, 0.14, 0.3]); x -= sx * 0.03 * ja;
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

// scanned eyes: the front cap of the eyeball (eye-local position) is the iris -> dark brown, pupil darker
// The scan's eye texture reads as one flat grey-brown disc in this lighting, so the eye is painted procedurally:
// eye-local position (the group pivots at the eyeball centre, +z = gaze) -> sclera, limbal ring, fibrous iris, pupil.
const EYE_U = { uIrisR: { value: 0.34 }, uPupilR: { value: 0.12 }, uOff: { value: new THREE.Vector2(0, -0.1) }, uIris: { value: new THREE.Color(0x24120a) }, uIris2: { value: new THREE.Color(0x6b4423) } };
function scanEyeMaterial(src, geo) {
  geo.computeBoundingBox(); const bb = geo.boundingBox;
  const half = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y) / 2, cx = (bb.max.x + bb.min.x) / 2, cy = (bb.max.y + bb.min.y) / 2;
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.6 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, EYE_U);
    s.vertexShader = 'varying vec3 vEP;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEP = position;');
    s.fragmentShader = 'varying vec3 vEP; uniform float uIrisR, uPupilR; uniform vec2 uOff; uniform vec3 uIris, uIris2;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec2 p = (vEP.xy - vec2(${cx.toFixed(4)}, ${cy.toFixed(4)})) / ${half.toFixed(4)} - uOff;
        float r = length(p), a = atan(p.y, p.x);
        // sclera: warm off-white, pinker + darker toward the corners, shadowed under the upper lid
        vec3 scl = mix(vec3(0.7, 0.66, 0.62), vec3(0.5, 0.38, 0.35), smoothstep(0.35, 1.0, r));
        scl *= mix(1.0, 0.45, smoothstep(-0.05, 0.55, p.y));
        // iris: radial fibres, a darker collarette and limbal ring, lighter flecks near the pupil
        float fib = 0.5 + 0.5 * sin(a * 60.0 + sin(a * 7.0) * 2.0) * 0.6 + 0.4 * sin(a * 23.0 + r * 30.0) * 0.5;
        float ri = r / uIrisR;
        vec3 iris = mix(uIris2, uIris, smoothstep(0.25, 0.9, ri)) * (0.75 + 0.35 * fib);
        iris *= mix(1.0, 0.35, smoothstep(0.78, 1.0, ri));         // limbal ring
        iris *= mix(1.0, 0.6, smoothstep(0.05, 0.8, p.y));         // lid shadow
        float inI = 1.0 - smoothstep(uIrisR - 0.02, uIrisR + 0.02, r);
        float inP = 1.0 - smoothstep(uPupilR - 0.015, uPupilR + 0.015, r);
        vec3 col = mix(scl, iris, inI);
        col = mix(col, vec3(0.012, 0.01, 0.01), inP);
        diffuseColor.rgb = col;
      }`);
  };
  m.customProgramCacheKey = () => 'scanEye2';
  return m;
}
function eyeMaterial(src) {
  const m = new THREE.MeshPhysicalMaterial({ map: src.map, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        float sat = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) - min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
        float iris = max(smoothstep(0.05, 0.14, sat), 1.0 - smoothstep(0.58, 0.74, l));
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.86, 0.8, 0.74), vec3(0.17, 0.085, 0.04) * (0.35 + l), iris); }`);
  };
  return m;
}

// his skull (head space): the scan's hair volume was his cranium, so the buzz cut is fitted to a measured-proportion ellipsoid
const MALE_SKULL = { C: new THREE.Vector3(0, 0.16, 0.1), R: new THREE.Vector3(0.64, 0.8, 0.76) };
// Load order (keeps first paint fast, esp. on phones): the male scan is the only thing on the critical path;
// shaders are compiled before reveal (no first-frame hitch), then her rig is built in the background.
const progress = (f, label) => dispatchEvent(new CustomEvent('blem:progress', { detail: { f, label } }));
async function loadHead() {
  hairU.uAtlas.value = buildAtlas();
  hairU.uTat.value = buildTattoo();
  progress(0.02, 'LOADING THE ARTIST');
  try { maleRig = await buildScanRig('models/m012/', (f) => progress(0.05 + f * 0.8, 'LOADING THE ARTIST'), { noOpacity: true, normalK: 0.28, lobe: [0.566, -0.197, 0.058], youth: 1, crop: true }); }
  catch (e) { console.error('male scan failed, using fallback head', e); await loadFacecap(); }
  rig = null; await applyLook();
  progress(0.9, 'WARMING UP THE INK');
  try { await renderer.compileAsync(scene, camera); } catch {}
  progress(1, 'READY');
  // her rig builds once he is on screen; idle time so it never competes with first interaction
  const later = window.requestIdleCallback || ((f) => setTimeout(f, 1200));
  later(() => { femalePromise ||= buildFemaleRig().then(async (r) => { r && setTimeout(() => warmRig(r), 0); return r; }).catch((e) => { console.error('female head failed', e); }); });
}
// compile her shaders off-screen (her root is hidden, so toggle it for the compile only)
async function warmRig(r) {
  if (rig === r) return;
  const vis = [r.root.visible, r.parts.body?.visible];
  r.root.visible = true; if (r.parts.body) r.parts.body.visible = true;
  try { await renderer.compileAsync(scene, camera); } catch {}
  if (rig !== r) { r.root.visible = vis[0]; if (r.parts.body) r.parts.body.visible = vis[1]; }
}

async function loadFacecap() { // fallback head, only if the scan fails to load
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
  window.__head = { box, model, face, M: face.morphTargetDictionary, ZONES, hairU, get cur() { return cur; } };

  const orig = face.material;
  face.material = skinMaterial(orig.map);
  M = face.morphTargetDictionary;
  const ws = face.getWorldScale(new THREE.Vector3()).x;
  ink(face, 0.011 / ws);
  skinTargets.push(face);
  const maxLen = 0.024 / ws; // short cut, so the waves read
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

  maleRig = { root: model, face, M, eyeL, eyeR, eyeRest: { ...eyeRest }, toHeadM, cranC, radii, headBox, sideNeg: 'L', eyeMeshes: [...eyeTargets], real: false };
  rig = maleRig;
}

// ---------------------------------------------------------------- the female head: a separate scanned model (see femhead.js)
let maleRig = null, femRig = null, rig = null, femalePromise = null;
async function buildFemaleRig() { femRig = await buildScanRig('models/f004/', undefined, { lobe: [0.53, -0.155, 0.085] }); return femRig; }
async function buildScanRig(base, onProgress, opt = {}) {
  const F = await loadFemaleHead(base, onProgress, opt);
  F.root.visible = false; head.add(F.root);
  const f = F.face, g = f.geometry, pos = g.attributes.position, n = pos.count;
  f.material = skinMaterial(F.headMap, 0xffffff);
  f.material.side = THREE.DoubleSide; // the scans are open shells: any crack shows the skin's inside instead of the background
  f.material.normalMap = F.normalMap; f.material.normalScale.setScalar(opt.normalK ?? 0.55); // (lower = fewer deep creases: reads younger)
  // the scan's nose/chin are tight convex spots: strong env/spec there read as a pink plastic patch
  f.material.sheen = 0.06; f.material.clearcoat = 0.01; f.material.specularIntensity = 0.4; f.material.envMapIntensity = 0.35;
  // head space == her local space (baked in femhead.js)
  const box = new THREE.Box3().setFromBufferAttribute(pos);
  const cC = new THREE.Vector3(0, 0.17, (box.min.z + box.max.z) / 2 - 0.05);
  const rad = new THREE.Vector3((box.max.x - box.min.x) / 2, 1.05, (box.max.z - box.min.z) / 2);
  const dir = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).sub(cC).divide(rad); dir.set([v.x, v.y, v.z], i * 3); }
  g.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('aHead', pos.clone()); g.setAttribute('aRest', pos.clone());
  for (const m of F.eyeMeshes) { m.raycast = THREE.Mesh.prototype.raycast; m.material = scanEyeMaterial(m.material, m.geometry); } // dark brown irises
  const lb = F.lipBox, lc = lb.getCenter(new THREE.Vector3()), ls = lb.getSize(new THREE.Vector3());
  const sr = { root: F.root, face: f, M: f.morphTargetDictionary, eyeL: F.eyeL, eyeR: F.eyeR, eyeRest: { L: F.eyeL.rotation.clone(), R: F.eyeR.rotation.clone() },
    toHeadM: new THREE.Matrix4(), cranC: cC, radii: rad, headBox: box, sideNeg: F.sideNeg, eyeMeshes: F.eyeMeshes, real: true,
    hp: pos.array, skinAvg: F.skinAvg, lipAt: [lc.x + ls.x * 0.17, lb.min.y + ls.y * 0.3, lb.max.z], lip: new THREE.Vector4(lc.x, lc.y, ls.x * 0.5, ls.y * 0.5), parts: F, lobe: opt.lobe, youth: opt.youth || 0 };
  if (F.hair) hairCards(F.hair, cC);
  if (!F.ownHair || opt.crop) { sr.hairG = buildFemaleHair(pos.array, opt.buzz || opt.crop, opt.skull, opt.crop); f.add(sr.hairG.group); }
  if (F.body) { F.body.visible = false; bust.add(F.body); } // real torso: bust space == head space at rest
  return sr;
}

// The scans' alpha-card hair: flat cards lit with their own normals look faceted, and the coloured rims streak along
// their edges. Shade them like one soft volume instead: normals point out from the cranium (both card sides), matte,
// almost no specular, rims damped to a soft edge glow, alpha-to-coverage for smooth strand edges under MSAA.
function hairCards(mesh, C) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), o = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(C).multiply(new THREE.Vector3(1, 0.8, 1)).normalize();
    o.fromBufferAttribute(n, i); if (o.dot(v) < 0) o.negate();
    v.multiplyScalar(0.8).addScaledVector(o, 0.2).normalize(); n.setXYZ(i, v.x, v.y, v.z);
  }
  n.needsUpdate = true;
  const old = mesh.material;
  const m = new THREE.MeshStandardMaterial({ map: old.map, color: old.color, alphaTest: 0.5, alphaToCoverage: true, side: THREE.DoubleSide,
    roughness: 0.92, metalness: 0, envMapIntensity: 0.25 });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')) // radial normals already face out on both sides
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= mix(1.0, 0.35, smoothstep(0.05, -0.35, directLight.direction.z));'));
  };
  m.customProgramCacheKey = () => 'hairCards';
  old.dispose(); mesh.material = m;
}

// Her hair: sleek, gelled back into a high bun. The scan's skin stops at the forehead (its afro volume was the
// cranium), so the scalp is an ellipsoid fitted to the upper skull, pulled down onto the skin near the hairline
// so it never floats or clips, with streaks combed toward the bun. Cheap: two meshes, no shells.
const HAIR_GLSL = /* glsl */`
  varying vec3 vHP; varying float vEdge; varying float vEar; uniform vec3 uHC, uHB, uSkin; uniform float uBun, uUnder, uBuzz, uCrop; float skinF = 0.0;
  float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float coils(vec3 p){ // tight curls: bright coil tops, dark gaps between them
    float c = n3(p * 230.0) * 0.6 + n3(p * 520.0 + 3.7) * 0.4;
    return smoothstep(0.32, 0.72, c);
  }
  float hn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hh(i), hh(i + vec2(1, 0)), f.x), mix(hh(i + vec2(0, 1)), hh(i + vec2(1, 1)), f.x), f.y); }
`;
function hairMaterial(isBun, under = false, buzz = false, crop = false) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0x15100c, roughness: 0.9, sheen: 0.25, sheenRoughness: 0.8, sheenColor: new THREE.Color(0x5a3c2a),
    specularIntensity: 0.12, envMapIntensity: 0.04 }); // matte, natural hair
  m.userData.u = { uHC: { value: new THREE.Vector3() }, uHB: { value: new THREE.Vector3(0, 1, 0) }, uBun: { value: isBun ? 1 : 0 }, uUnder: { value: under ? 1 : 0 }, uBuzz: { value: buzz ? 1 : 0 }, uCrop: { value: crop ? 1 : 0 }, uSkin: { value: new THREE.Color(0.3, 0.17, 0.11) } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = 'attribute float aEdge; attribute float aEar; varying vec3 vHP; varying float vEdge; varying float vEar;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvHP = position; vEdge = aEdge; vEar = aEar;');
    sh.fragmentShader = HAIR_GLSL + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 q = normalize(vHP - uHC), B = normalize(uHB);
        vec3 U = normalize(cross(B, abs(B.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), V = cross(B, U);
        float az = atan(dot(q, U), dot(q, V)), pol = acos(clamp(dot(q, B), -1.0, 1.0));
        if (uUnder > 0.5) { // fill layer: the whole skull except the face, the ears and below the nape
          vec3 dq = normalize(vHP - uHC);
          vec3 e = vec3(((uBuzz > 0.5 ? abs(vHP.x) : max(-vHP.x, 0.0)) - 0.62) / 0.17, (vHP.y + 0.06) / 0.28, (vHP.z + 0.06) / 0.17);
          if ((dq.z > 0.6 && vEdge < -0.09) || length(e) < 0.8 || vHP.y < -0.7) discard; // (sunk + skin-coloured below the hairline, so it can sit under the face edge)
          diffuseColor.rgb *= 0.6;
          // below her hairline, in front of the ears and down the nape, it plugs holes in the scan: skin, not hair (behind the ears it stays tucked hair)
          float fr = 1.0 - smoothstep(1.45, 1.6, atan(abs(vHP.x), vHP.z + 0.02)), lo = 1.0 - smoothstep(-0.5, -0.38, vHP.y);
          skinF = (1.0 - smoothstep(-0.03, 0.0, vEdge)) * max(fr, lo);
        }
        else if (uBuzz > 0.5) { // buzz cut: very short dense grain, scalp showing through, thinning out softly at the hairline
          if (vEdge < 0.0) discard;
          float g = hh(floor(vec2(vHP.x + vHP.z * 0.7, vHP.y - vHP.z * 0.3) * 700.0));
          float dens = smoothstep(0.0, 0.025, vEdge + (hn(vec2(az * 400.0, pol * 60.0)) - 0.5) * 0.008); // crisp line-up
          diffuseColor.rgb *= (0.65 + 0.7 * g) * mix(0.85, 1.1, hn(vec2(az * 6.0, pol * 4.0)));
          skinF = 1.0 - dens * mix(0.8, 0.92, g);
          if (uCrop > 0.5) { // his short cut: full, even coverage front to back (no shaved band, no gaps), soft 360 waves from the crown
            vec3 cw = vec3(0.0, 0.98, -0.28); float dw = distance(vHP, cw), aw = atan(vHP.x, vHP.z - cw.z);
            float wv = 0.5 + 0.5 * sin(dw * 52.0 + aw * 1.5 + hn(vec2(vHP.x, vHP.z) * 9.0) * 2.2);
            float cl = coils(vHP);
            // short strands: tight coils on top, combing down into fine grain on the sides/sideburns
            float side = smoothstep(0.25, 0.5, abs(vHP.x)) * smoothstep(0.45, 0.2, vHP.y);
            float sd = n3(vec3(vHP.x * 700.0, vHP.y * 110.0, vHP.z * 700.0)) * 0.65 + n3(vHP * 1400.0) * 0.35;
            float tx = mix(cl, smoothstep(0.25, 0.75, sd), side);
            diffuseColor.rgb /= (0.65 + 0.7 * g); // undo the buzz grain, coils replace it
            diffuseColor.rgb *= mix(0.5, 1.3, tx) * mix(1.0, mix(0.8, 1.15, wv), smoothstep(0.25, 0.45, dw) * 0.7);
            skinF = (1.0 - dens) * 0.85 * (1.0 - vEar); // around the ear the cut stays hair to its edge (no pale rim)
          }
        }
        else if (uBun < 0.5) { // wispy hairline: individual strand tips break up the edge, thinning toward it
          float wisp = hn(vec2(az * 260.0, pol * 18.0)) * 0.7 + hn(vec2(az * 90.0, pol * 6.0)) * 0.3;
          float wa = mix(0.05, 0.01, smoothstep(-0.15, -0.35, vHP.y)); // the nape's edge runs down the neck: long wisps there read as a comb
          if (vEdge < wa * wisp) discard;
          diffuseColor.rgb *= mix(1.25, 1.0, smoothstep(0.0, 0.06, vEdge)); // thinner = a touch lighter at the edge
        }
        // cap: strands run along meridians into the bun; bun: a coiled twist around its axis
        vec2 sp = uBun > 0.5 ? vec2(az * 5.0 + pol * 9.0, pol * 2.0) : vec2(az * 34.0, pol * 2.5);
        float st = hn(sp) * 0.55 + hn(sp * vec2(3.1, 1.0) + 7.0) * 0.45;
        if (uBuzz < 0.5) diffuseColor.rgb *= mix(0.55, 1.35, st);
        if (uBun > 0.5) diffuseColor.rgb *= mix(0.55, 1.0, smoothstep(0.0, 0.5, abs(sin(az * 2.5 + pol * 4.5)))); // grooves between the twists
        diffuseColor.rgb = mix(diffuseColor.rgb, uSkin, skinF);
      }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (uCrop > 0.5) { // bumpy curls instead of a smooth helmet
        vec3 bp = vHP * 230.0; float e = 0.35;
        vec3 gN = vec3(n3(bp + vec3(e, 0, 0)) - n3(bp - vec3(e, 0, 0)), n3(bp + vec3(0, e, 0)) - n3(bp - vec3(0, e, 0)), n3(bp + vec3(0, 0, e)) - n3(bp - vec3(0, 0, e)));
        normal = normalize(normal - (mat3(viewMatrix) * gN) * 1.4);
      }`).replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.sheenColor *= (1.0 - skinF) * (1.0 - uCrop * 0.8); material.roughness = mix(material.roughness, 0.6, skinF); material.specularColor *= 1.0 - uCrop * 0.7;');
  };
  m.customProgramCacheKey = () => 'hair' + (isBun ? 'b' : 'c') + (under ? 'u' : '') + (buzz ? 'z' : '') + (crop ? 'k' : '');
  return m;
}
// his ear in head space leans back: lobe low and forward, helix top high and back. <1 inside the cut-out
const earCapsule = (p) => {
  const ay = -0.27, az = 0.075, by = 0.23, bz = -0.13, dy = by - ay, dz = bz - az;
  const t = THREE.MathUtils.clamp(((p.y - ay) * dy + (p.z - az) * dz) / (dy * dy + dz * dz), 0, 1);
  const ry = p.y - (ay + dy * t), rz = p.z - (az + dz * t);
  return Math.hypot((Math.abs(p.x) - 0.6) / 0.13, Math.hypot(ry, rz) / (0.085 + 0.02 * Math.sin(Math.PI * t)));
};
function buildFemaleHair(hp, buzz = false, skull = null, crop = false) { // crop: his short cut, hugging his own sculpted hair
  // 1) skull ellipsoid measured from the skin: front/back of the forehead band, width above the ears
  let zMax = -9, xMax = 0;
  for (let i = 0; i < hp.length; i += 3) {
    const x = hp[i], y = hp[i + 1], z = hp[i + 2];
    if (y > 0.3 && y < 0.6 && Math.abs(x) < 0.15) zMax = Math.max(zMax, z);
    if (y > 0.28 && y < 0.55) xMax = Math.max(xMax, Math.abs(x));
  }
  // only the face mask + ears are skin (the back of the skull was the afro), so length comes from proportion
  const C = skull ? skull.C.clone() : new THREE.Vector3(0, 0.2, zMax - 0.74), RAD = skull ? skull.R.clone() : new THREE.Vector3(xMax * 1.02, 0.86, 0.78);
  // 2) skin radius per direction (max over the skin) so the cap can hug the scan where they meet
  const NA = 96, NE = 48, SR = new Float32Array(NA * NE);
  const bin = (d) => { const az = Math.atan2(d.x, d.z), el = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
    return Math.min(NE - 1, Math.floor(((el + Math.PI / 2) / Math.PI) * NE)) * NA + Math.min(NA - 1, Math.floor(((az + Math.PI) / (2 * Math.PI)) * NA)); };
  const v = new THREE.Vector3();
  for (let i = 0; i < hp.length; i += 3) { v.set(hp[i], hp[i + 1], hp[i + 2]).sub(C); const r = v.length(); const k = bin(v.divideScalar(r)); if (r > SR[k]) SR[k] = r; }
  // 3) cap = ellipsoid shell, only above her hairline
  const sg = new THREE.SphereGeometry(1, 160, 110), P = sg.attributes.position, keep = new Uint8Array(P.count), edge = new Float32Array(P.count), earE = new Float32Array(P.count);
  const d = new THREE.Vector3(), p = new THREE.Vector3();
  let srAt = (dir) => SR[bin(dir)];
  if (crop) { // his scan is low-poly: most direction bins hold no vertex. Measure the outer surface with rays instead, and interpolate
    const tg = new THREE.BufferGeometry(); tg.setAttribute('position', new THREE.BufferAttribute(hp, 3)); tg.computeBoundingSphere();
    const tm = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), rr = new THREE.Raycaster(), o = new THREE.Vector3();
    for (let e = 0; e < NE; e++) for (let a = 0; a < NA; a++) {
      const el = ((e + 0.5) / NE) * Math.PI - Math.PI / 2, az = ((a + 0.5) / NA) * 2 * Math.PI - Math.PI;
      d.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      rr.set(o.copy(C).addScaledVector(d, 3), d.clone().negate()); const h = rr.intersectObject(tm, false)[0];
      SR[e * NA + a] = h ? 3 - h.distance : 0;
    }
    tm.material.dispose(); tg.dispose();
    srAt = (dir) => {
      const el = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)), az = Math.atan2(dir.x, dir.z);
      const fe = THREE.MathUtils.clamp(((el + Math.PI / 2) / Math.PI) * NE - 0.5, 0, NE - 1.001), fa = ((az + Math.PI) / (2 * Math.PI)) * NA - 0.5;
      const e0 = Math.floor(fe), a0 = Math.floor(fa), te = fe - e0, ta = fa - a0;
      const S = (e, a) => SR[e * NA + ((a % NA) + NA) % NA];
      const v = [S(e0, a0), S(e0, a0 + 1), S(e0 + 1, a0), S(e0 + 1, a0 + 1)], w = [(1 - te) * (1 - ta), (1 - te) * ta, te * (1 - ta), te * ta];
      let sw = 0, sv = 0, mx = 0; v.forEach((x, i) => { if (x > 0) { sw += w[i]; sv += x * w[i]; mx = Math.max(mx, x); } });
      return sw > 0.5 ? sv / sw : mx;
    };
  }
  const OFF = crop ? 0.014 : buzz ? 0.008 : 0.035; // buzz cut: hugs the skull
  for (let i = 0; i < P.count; i++) {
    d.fromBufferAttribute(P, i);
    p.copy(d).multiply(RAD).add(C); // ellipsoid point
    // her hairline, carried further down the nape so the cap tucks into the neck
    const th = Math.atan2(Math.abs(p.x), p.z + 0.02);
    let hy = buzz ? hairHyB(th) : Math.min(hairHyF(th), 0.47 - 0.03 * Math.abs(p.x)) - 0.1 * smooth(1.8, 2.5, th); // (further down, it grazed the neck in shards)
    // sides: carry the cap down around the ears (tucked-back hair) so the scan's gaps at temples/ears are covered
    // (only from the ear back: in front of it the cap grazed the temple skin and broke into dark specks)
    hy = Math.min(hy, hy + (0.02 - hy) * smooth(1.5, 1.75, th));
    const eq = crop ? earCapsule(p) // his ears: tilted lobe-to-top capsule (an upright oval either left a bare ring or ran over the ear)
      : Math.hypot((Math.abs(p.x) - 0.62) / 0.17, (p.y + 0.06) / 0.28, (p.z + 0.06) / 0.17); // her ears (both sides: the f004 scan has two)
    const dir = p.clone().sub(C), rE = dir.length(); dir.divideScalar(rE);
    const rS = srAt(dir);
    // near the hairline sit just on the skin; further up, the fitted dome (+ a little volume)
    const u = smooth(hy, hy + 0.16, p.y);
    const u2 = smooth(hy, hy + 0.3, p.y);
    let r = rE * (1 - (buzz ? 0.05 : 0.13) * (1 - u2)) + OFF * u; // tuck the lower edge in toward the scalp
    if (rS) r = crop ? rS + 0.009 + OFF * u : Math.max(rS + 0.004 + 0.02 * u, rS + (r - rS) * u);
    P.setXYZ(i, C.x + dir.x * r, C.y + dir.y * r, C.z + dir.z * r);
    edge[i] = Math.min(p.y - hy, (eq - 1) * 0.3);
    earE[i] = (eq - 1) * 0.3 < p.y - hy ? 1 : 0; // edge comes from the ear cut-out, not the hairline
    keep[i] = edge[i] > -0.06 ? 1 : 0;
  }
  sg.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1)); sg.setAttribute('aEar', new THREE.BufferAttribute(earE, 1));
  const full = sg.clone(); // whole skull, for the fill layer; below the hairline it is skin (plugs scan holes), so sink it under the skin
  { const fp = full.attributes.position; for (let i = 0; i < fp.count; i++) { d.fromBufferAttribute(fp, i).sub(C); const k = 0.035 * smooth(0, -0.04, edge[i]); d.multiplyScalar(1 - k / d.length()).add(C); fp.setXYZ(i, d.x, d.y, d.z); } }
  full.computeVertexNormals();
  const idx = sg.index.array, ni = [];
  for (let t = 0; t < idx.length; t += 3) if (edge[idx[t]] > -0.12 || edge[idx[t + 1]] > -0.12 || edge[idx[t + 2]] > -0.12) ni.push(idx[t], idx[t + 1], idx[t + 2]);
  sg.setIndex(ni); sg.computeVertexNormals();
  const capM = hairMaterial(false, false, buzz, crop), cap = new THREE.Mesh(sg, capM);
  cap.raycast = () => {};
  // slightly smaller copy under it, reaching further past the hairline: no see-through gaps between strands
  const underM = hairMaterial(false, true, buzz, crop), under = new THREE.Mesh(full, underM);
  // depth-biased back: where it grazes the neck it loses to the scan's own skin instead of slicing through it as slivers
  underM.polygonOffset = true; underM.polygonOffsetFactor = 6; underM.polygonOffsetUnits = 6;
  const UK = 0.988; under.scale.setScalar(UK); under.position.copy(C).multiplyScalar(1 - UK); under.raycast = () => {};
  // 4) bun: high on the crown, a little back
  const B = new THREE.Vector3(0, Math.sin(1.3), -Math.cos(1.3)).normalize();
  let rTop = 0; { const q = B.clone().multiply(RAD); rTop = q.length(); }
  const bunR = 0.27, bunC = C.clone().addScaledVector(B, rTop + OFF + bunR * 0.55);
  const bg = new THREE.SphereGeometry(bunR, 48, 32); bg.scale(1.08, 0.82, 1.08);
  bg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B)); bg.translate(bunC.x, bunC.y, bunC.z);
  const bunM = hairMaterial(true), bun = new THREE.Mesh(bg, bunM); bun.raycast = () => {};
  for (const m of [capM, underM, bunM]) { m.userData.u.uHC.value.copy(m === bunM ? bunC : C); m.userData.u.uHB.value.copy(B); }
  // gold cuff where the bun meets the head
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(bunR * 0.62, 0.022, 12, 48),
    new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.18, clearcoat: 0.6, envMapIntensity: 2.2 }));
  cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), B);
  cuff.position.copy(C).addScaledVector(B, rTop + OFF + 0.01); cuff.raycast = () => {};
  const group = new THREE.Group(); group.add(cap); if (!crop) group.add(under); // (his scan has a whole scalp: no holes to plug)
  if (buzz) { bun.geometry.dispose(); cuff.geometry.dispose(); return { group, mats: [capM, underM] }; }
  group.add(bun, cuff);
  return { group, mats: [capM, underM, bunM] };
}
function setRig(r) {
  if (rig === r) return;
  if (neckMesh) { head.remove(neckMesh); neckMesh.geometry.dispose(); neckMesh = null; }
  for (const x of [maleRig, femRig]) if (x) { x.root.visible = x === r; if (x.parts?.body) x.parts.body.visible = x === r; }
  rig = r;
  face = r.face; M = r.M; eyeL = r.eyeL; eyeR = r.eyeR; eyeRest = r.eyeRest; SIDE_NEG = r.sideNeg;
  toHeadM = r.toHeadM; cranC = r.cranC; radii = r.radii; headBox = r.headBox;
  skinTargets.length = 0; skinTargets.push(face);
  eyeTargets.length = 0; eyeTargets.push(...r.eyeMeshes);
}
// her photo texture remapped onto each tone (sRGB targets for the cheek average)
const REAL_TONE = { deep: 0x6a412c, tan: 0xa06e50, light: 0xcf9a7a }; // light: warm peach, not pasty
const REAL_TONE_M = { ...REAL_TONE, light: 0xc28766 }; // his light tone read pale/grey: a warmer, slightly deeper tan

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
  f: { jaw: -0.035, chin: 0.12, W: 1.12, drop: 0.2, neck: { rx: 0.34, rz: 0.33 }, stub: 0, brow: 0.55, style: 1, lip: 0.6, chain: 0.8 },
};
// neck colour = skin tint × the face texture's average (derived from the original hand-matched pair)
const NECK_K = (() => { const a = new THREE.Color(0x4a2a1e), b = new THREE.Color(SKIN_TINT); return [a.r / b.r, a.g / b.g, a.b / b.b]; })();
const geoCache = new Map();

let lookBusy = false;
async function applyLook() {
  const T = TONES[cur.tone], S = SEXES[cur.sex], key = cur.tone + cur.sex;
  peelAll?.(); if (typeof clearZits === 'function') clearZits();
  if (cur.sex === 'f' && !femRig) {
    if (lookBusy) return; lookBusy = true;
    const hint = document.getElementById('hint'); if (hint) hint.textContent = 'SHE’S ON HER WAY…';
    await (femalePromise ||= buildFemaleRig()); lookBusy = false;
    if (!femRig) return;
    return applyLook();
  }
  setRig(cur.sex === 'f' && femRig ? femRig : maleRig);
  if (rig.real) return applyRealLook(T, S);
  hairU.uReal.value = 0; hairU.uOwnHair.value = 0; hairU.uLipBox.value.set(0, -0.43, 0.215, 0.085);
  const g = face.geometry;
  let c = geoCache.get(key);
  if (!c) {
    sculptFace(toHeadM, { ...T.sculpt, jaw: S.jaw, chin: S.chin,
      ...(cur.sex === 'f' ? { al: T.sculpt.al * 0.2 - 0.018, tip: T.sculpt.tip * 0.2 - 0.08, br: T.sculpt.br * 0.2 - 0.06, ul: T.sculpt.ul + 0.004, ll: T.sculpt.ll + 0.008, mw: T.sculpt.mw * 0.4, cb: 0.022, brr: 0.018 } : {}) });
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
  hairU.uLipCol.value.set(cur.sex === 'f' ? { deep: 0x7a3434, tan: 0xa04c4e, light: 0xc46670 }[cur.tone] : (cur.tone === 'light' ? 0x9a3a4a : 0x4a1020));
  hairU.uBlush.value = cur.sex === 'f' ? 1 : 0;
  hairU.uTat2.value?.dispose(); hairU.uTat2.value = buildFaceMarks(cur.sex);
  buildBody(S);
  buildAccessories(S, T, c.hp);
  buildBraids(T, c.hp);
  const hint = document.getElementById('hint'); if (hint) hint.textContent = `DRAG A PATCH ONTO ${cur.sex === 'f' ? 'HER' : 'HIS'} FACE`;
  if (document.getElementById('zitBtn').classList.contains('on')) spawnZits();
}
function applyRealLook(T, S) {
  // scanned head: no sculpting, its own neck/hair/hoops; we add tone, makeup, tattoo, lip ring, body
  const R = rig, avg = R.skinAvg, tgt = new THREE.Color((cur.sex === 'm' ? REAL_TONE_M : REAL_TONE)[cur.tone]);
  const lin = (x) => Math.pow(x, 2.2);
  R.face.material.color.setRGB(tgt.r / lin(avg[0]), tgt.g / lin(avg[1]), tgt.b / lin(avg[2]), THREE.LinearSRGBColorSpace);
  // hair/brow-dark parts of the texture only partly follow the tone
  const hk = new THREE.Color().lerpColors(new THREE.Color(1, 1, 1), R.face.material.color, 0.45);
  for (const m of [R.parts.vol, R.parts.hair]) m?.material.color.setScalar(0.9); // her curls keep their own colour whatever the skin tone
  R.parts.mouth?.material.color.copy(hk);
  hairU.uYouth.value = R.youth * { deep: 0.3, tan: 0.42, light: 0.55 }[cur.tone]; // lighter remaps stretch his texture's creases more
  hairU.uReal.value = 1; hairU.uLipBox.value.copy(R.lip); hairU.uOwnHair.value = R.parts.ownHair ? 1 : 0;
  hairU.uLidCol.value.set(...avg.map((c) => Math.pow(c, 2.2) * 0.8)); // lids: a touch darker than her cheeks
  const isF = cur.sex === 'f';
  hairU.uStyle.value = S.style; hairU.uStub.value = 0; hairU.uBrowK.value = 0; hairU.uLipAmt.value = isF ? 0.55 : { deep: 0.15, tan: 0.35, light: 0.32 }[cur.tone]; // his: a touch of natural colour, so pale tones don't wash his lips out
  hairU.uHair.value.set(cur.tone === 'light' ? 0x24160c : 0x2a1b12); // (0x120c08 read jet black on deep/tan) // painted edges match the cap
  if (R.hairG) for (const m of R.hairG.mats) { m.color.copy(hairU.uHair.value).multiplyScalar(1.15); m.userData.u.uSkin.value.copy(tgt).multiplyScalar(0.85); }
  R.parts.lashes?.material.color.set(0x040302); R.parts.hair?.material.color.set(isF ? 0x5c412e : 0x1a120c); // her bun cards: same mid-brown as her painted hair // dark lashes on every tone (the texture's own read pale on light skin)
  hairU.uLipCol.value.set(isF ? { deep: 0x6e2c2c, tan: 0x9a4446, light: 0xb65a64 }[cur.tone] : { deep: 0x3a1818, tan: 0x4e2022, light: 0x9a5550 }[cur.tone]);
  hairU.uBlush.value = 0; // her scan already has natural colour; painted blush read as a dark band across the lower face
  hairU.uTat2.value?.dispose(); hairU.uTat2.value = buildFaceMarks(cur.sex, true);
  if (R.parts.body) { // her own torso replaces the generic shirt + chain
    R.parts.body.visible = true;
    const u = R.parts.body.material.userData.u; u.uTint.value.copy(R.face.material.color); u.uSkinRef.value.set(...avg.map((c) => Math.pow(c, 2.2)));
  }
  buildBody(S, R.parts.body);
  buildAccessories({ ...S, ownHoops: false, lipAt: R.lipAt, lobe: R.lobe }, T, R.hp); // (the scan's own hoops are two crossed cards = a doubled ring: ours replace them)
  buildBraids(T, R.hp, true);
  const hint = document.getElementById('hint'); if (hint) hint.textContent = `DRAG A PATCH ONTO ${isF ? 'HER' : 'HIS'} FACE`;
  if (document.getElementById('zitBtn').classList.contains('on')) spawnZits();
}

function faceMarksF(c, g, px, py, k, real = false) {
  // winged liner on both eyes (outer corners at x ≈ ±0.37), tiny heart under the viewer's-right eye
  g.lineCap = 'round'; g.lineWidth = 6;
  if (real) for (const sd of [-1, 1]) { // scanned head has real lashes: a liner that tapers in from nothing at the inner corner + a soft swept wing
    const q = (t, a0, a1, a2) => (1 - t) * (1 - t) * a0 + 2 * t * (1 - t) * a1 + t * t * a2, N = 24, up = [];
    g.save(); g.filter = 'blur(1.2px)'; g.beginPath();
    for (let i = 0; i <= N; i++) { // lower edge on the lash roots; the top edge rises smoothly toward the outer corner
      const t = i / N, x = q(t, 0.15, 0.25, 0.345), y = q(t, 0.141, 0.165, 0.131), w = 0.0015 + 0.0155 * Math.pow(t, 1.6);
      i ? g.lineTo(px(sd * x), py(y)) : g.moveTo(px(sd * x), py(y)); up.push([x, y + w]);
    }
    g.quadraticCurveTo(px(sd * 0.38), py(0.137), px(sd * 0.412), py(0.16)); // wing: lower edge sweeps up and out
    g.quadraticCurveTo(px(sd * 0.375), py(0.151), px(sd * up[N][0]), py(up[N][1])); // back along a gentle concave top
    for (let i = N; i >= 0; i--) g.lineTo(px(sd * up[i][0]), py(up[i][1]));
    g.closePath(); g.fill(); g.restore();
  }
  for (const sd of real ? [] : [-1, 1]) {
    g.beginPath(); g.moveTo(px(sd * 0.16), py(0.168));
    g.quadraticCurveTo(px(sd * 0.27), py(0.2), px(sd * 0.37), py(0.16));
    g.lineTo(px(sd * 0.43), py(0.198)); g.lineTo(px(sd * 0.36), py(0.172)); g.stroke();
    g.lineWidth = 3; // lashes flicking up and out along the lid, longer toward the outer corner
    for (let i = 0; i <= 9; i++) {
      const u = i / 9, x0 = 0.17 + u * 0.19, y0 = 0.17 + 0.03 * Math.sin(u * Math.PI) - 0.008 * u;
      const L = 0.012 + 0.02 * u * u, ang = 1.45 - u * 0.75;
      g.beginPath(); g.moveTo(px(sd * x0), py(y0));
      g.quadraticCurveTo(px(sd * (x0 + Math.cos(ang) * L * 0.4)), py(y0 + Math.sin(ang) * L * 0.7), px(sd * (x0 + Math.cos(ang) * L)), py(y0 + Math.sin(ang) * L));
      g.stroke();
    }
    g.lineWidth = 6;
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
    if (S.ownHoops) continue;
    if (S.style > 0.5) { // big gold hoops
      // one hoop per ear, threaded through the lobe: the ring's top passes through the piercing
      const R = 0.11, hoop = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0085, 12, 64), gold);
      hoop.rotation.set(0, Math.PI / 2, sd * 0.12); // hangs slightly out from the jaw
      if (S.lobe) hoop.position.set(sd * (S.lobe[0] + R * Math.sin(0.12) * 0.9), S.lobe[1] - R * Math.cos(0.12) + 0.01, S.lobe[2]);
      else hoop.position.set(sd * 0.64, -0.2 - 0.08, -0.07);
      accG.add(hoop);
    } else if (S.lobe) { // measured lobe of this scan
      const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), ice);
      stud.scale.x = 0.45; stud.position.set(sd * S.lobe[0], S.lobe[1], S.lobe[2]); accG.add(stud);
    } else { // iced studs, set in the lobe: lowest ear vertex, then the outermost point just above it
      let lo = null;
      for (let i = 0; i < hp.length; i += 3) { const x = hp[i], y = hp[i + 1], z = hp[i + 2];
        if (x * sd < 0.56 || y < -0.45 || y > 0.25 || z < -0.35 || z > 0.2) continue; if (!lo || y < lo[1]) lo = [x, y, z]; }
      let at = lo;
      if (lo) for (let i = 0; i < hp.length; i += 3) { const x = hp[i], y = hp[i + 1], z = hp[i + 2];
        if (Math.abs(y - (lo[1] + 0.05)) < 0.02 && x * sd > 0.56 && z > -0.35 && z < 0.2 && x * sd > at[0] * sd) at = [x, y, z]; }
      const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 0), ice);
      stud.scale.x = 0.45; stud.position.set(at ? at[0] + sd * 0.006 : sd * 0.6, at ? at[1] - 0.012 : -0.25, at ? at[2] : 0); accG.add(stud);
    }
  }
  if (S.style > 0.5) {
    // nearest lower-lip vertex, a little off-centre on the viewer's right
    let best = 1e9, idx = 0;
    for (let i = 0; i < hp.length / 3; i++) {
      const [lx, ly, lz] = S.lipAt || [0.075, -0.47, 1.0];
      const d = (hp[i * 3] - lx) ** 2 + (hp[i * 3 + 1] - ly) ** 2 + ((hp[i * 3 + 2] - lz) * 0.5) ** 2;
      if (d < best) { best = d; idx = i; }
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0055, 8, 32), silver);
    ring.rotation.y = Math.PI / 2 - 0.15; accG.add(ring);
    lipRing = { mesh: ring, idx };
  }
}
// ---------------------------------------------------------------- her hair: long knotless braids, middle part
// Braids are tubes laid over a radial envelope of head + neck + torso, so they drape instead of clipping.
// They live in bust space and blend between the head's transform (roots) and the body's (hanging ends).
const HAIR_BLEND = { value: new THREE.Matrix4() };
const hairHyM = (th) => { // men's hairline (matches the shader's male branch): line-up, sideburns, clean arc over the ear, tapered nape
  let hy = 0.6 + 0.02 * smooth(0, 0.3, th);
  hy += (0.66 - hy) * smooth(0.42, 0.66, th); hy += (-0.02 - hy) * smooth(0.86, 1.22, th);
  hy += (0.2 - hy) * smooth(1.33, 1.47, th); hy += (-0.52 - hy) * smooth(1.8, 2.2, th);
  return hy;
};
const hairHyB = (th) => { // buzz cut: low, straight line-up that overlaps the top edge of the scan's forehead skin
  let hy = 0.5 - 0.012 * smooth(0, 0.7, th); // straight across the front
  hy += (0.3 - hy) * smooth(0.72, 0.86, th); // temple corner, then the sideburn runs straight down in front of the ear
  hy += (-0.06 - hy) * smooth(0.86, 1.0, th); // sideburn: down to the top of the tragus
  hy += (-0.3 - hy) * smooth(1.3, 1.5, th); // behind the ear the cut runs on down (a raised edge here read as a ledge over the ear)
  hy += (-0.36 - hy) * smooth(1.8, 2.3, th); // nape: a clean taper at earlobe level (at -0.55 it ran down the neck as a tail)
  return hy;
};
const hairHyF = (th) => { // her hairline height around the head (must match the shader's female branch)
  let hy = 0.48 + 0.03 * smooth(0, 0.5, th);
  hy += (0.42 - hy) * smooth(0.6, 1.0, th); hy += (0.24 - hy) * smooth(1.05, 1.36, th);
  hy += (0.2 - hy) * smooth(1.36, 1.5, th); hy += (-0.4 - hy) * smooth(1.8, 2.25, th);
  return hy;
};
let braidG = null;
function buildBraids(T, hp, skip = false) {
  if (braidG) { bust.remove(braidG); braidG.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); braidG = null; }
  if (cur.sex !== 'f' || skip) return;
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const C = new THREE.Vector3(0, 0.12, -0.06);
  // body points in head space (head space == bust space at rest)
  const pts = [hp];
  if (neckMesh) pts.push(neckMesh.geometry.attributes.position.array);
  bodyG.children.forEach((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position.count > 2000) pts.push(o.geometry.attributes.position.array); });
  // spherical map (head) and cylindrical map (neck/torso) of the outermost surface
  const NA = 72, NE = 36, NY = 80, Y0 = -2.4, DY = 0.035;
  const SR = new Float32Array(NA * NE), CR = new Float32Array(NA * NY);
  const aBin = (az) => Math.min(NA - 1, Math.floor(((az + Math.PI) / (2 * Math.PI)) * NA));
  for (const arr of pts) for (let i = 0; i < arr.length; i += 3) {
    const x = arr[i] - C.x, y = arr[i + 1] - C.y, z = arr[i + 2] - C.z, r = Math.hypot(x, y, z), az = Math.atan2(x, z);
    const e = Math.min(NE - 1, Math.max(0, Math.floor(((Math.asin(y / r) + Math.PI / 2) / Math.PI) * NE)));
    const k = e * NA + aBin(az); if (r > SR[k]) SR[k] = r;
    const yb = Math.floor((arr[i + 1] - Y0) / DY);
    if (yb >= 0 && yb < NY) { const rc = Math.hypot(x, z), kc = yb * NA + aBin(az); if (rc > CR[kc]) CR[kc] = rc; }
  }
  const dilate = (src, rows, da, dr) => {
    const out = new Float32Array(src.length);
    for (let r = 0; r < rows; r++) for (let a = 0; a < NA; a++) {
      let m = 0;
      for (let j = -dr; j <= dr; j++) { const rr = r + j; if (rr < 0 || rr >= rows) continue; for (let i = -da; i <= da; i++) m = Math.max(m, src[rr * NA + ((a + i + NA) % NA)]); }
      out[r * NA + a] = m;
    }
    return out;
  };
  const SRd = dilate(SR, NE, 2, 1), CRd = dilate(CR, NY, 2, 1);
  for (let e = NE - 2; e >= 0; e--) for (let a = 0; a < NA; a++) if (!SRd[e * NA + a]) SRd[e * NA + a] = SRd[(e + 1) * NA + a];
  for (let e = 1; e < NE; e++) for (let a = 0; a < NA; a++) if (!SRd[e * NA + a]) SRd[e * NA + a] = SRd[(e - 1) * NA + a];
  const samp = (M, rows, az, rf) => { // bilinear, wrapped in azimuth
    const af = ((az + Math.PI) / (2 * Math.PI)) * NA - 0.5, a0 = Math.floor(af), ta = af - a0;
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor(rf - 0.5))), r1 = Math.min(rows - 1, r0 + 1), tr = Math.max(0, Math.min(1, rf - 0.5 - r0));
    const A = (a) => ((a % NA) + NA) % NA;
    const v = (r, a) => M[r * NA + A(a)];
    return (v(r0, a0) * (1 - ta) + v(r0, a0 + 1) * ta) * (1 - tr) + (v(r1, a0) * (1 - ta) + v(r1, a0 + 1) * ta) * tr;
  };
  const headR = (az, el) => samp(SRd, NE, az, ((el + Math.PI / 2) / Math.PI) * NE);
  const bodyR = (az, y) => samp(CRd, NY, az, (y - Y0) / DY);

  // roots: rings of roughly even spacing over the scalp, behind the hairline, skipping a middle part
  const lite = matchMedia('(pointer: coarse)').matches, roots = [], SP = lite ? 0.1 : 0.088;
  for (let el = 1.5; el > -0.75; el -= SP / 0.82) {
    const n = Math.max(1, Math.round((2 * Math.PI * 0.82 * Math.cos(el)) / SP));
    for (let i = 0; i < n; i++) {
      const az = ((i + 0.5 + (rnd() - 0.5) * 0.5) / n) * 2 * Math.PI - Math.PI, e = el + (rnd() - 0.5) * 0.04;
      const r = headR(az, e), x = Math.sin(az) * Math.cos(e) * r, y = C.y + Math.sin(e) * r, z = C.z + Math.cos(az) * Math.cos(e) * r;
      const th = Math.atan2(Math.abs(x), z + 0.02), hy = hairHyF(th);
      if (y < hy + 0.012) continue;
      if (Math.abs(x) < 0.04 && z > -0.4) continue; // middle part
      roots.push({ az, el: e, edge: y < hy + 0.09 && Math.abs(az) < 1.0 });
    }
  }
  const honey = new THREE.Color(0x8a5524), base = new THREE.Color({ deep: 0x1d1511, tan: 0x23170f, light: 0x33200f }[cur.tone]);
  const pos = [], nrm = [], uvs = [], wts = [], cols = [], ind = [];
  const cuffs = [];
  const RAD = lite ? 0.024 : 0.022, RS = lite ? 5 : 6, up = new THREE.Vector3();
  for (const rt of roots) {
    const sd = Math.sign(rt.az) || 1, a = Math.abs(rt.az);
    // where the braid ends up around the head: face-framers fall just in front of the ear, the rest tuck behind it
    const framer = rt.edge && a > 0.6 && a < 0.95 && rnd() < 0.85;
    let a1 = framer ? 1.12 + a * 0.25 + rnd() * 0.08 : Math.max(a, 1.88 + rnd() * 0.35);
    a1 += (Math.PI - a1) * 0.1 * rnd();
    const layer = Math.max(0, Math.min(1, (rt.el + 0.3) / 1.7));
    const offL = 0.03 + 0.085 * layer + rnd() * 0.012;
    const P = [];
    const N1 = 18, elE = -0.62 - rnd() * 0.1;
    // over the head: follow the great circle from the root down to where it leaves the head, so it falls away from the part
    const d0 = new THREE.Vector3(Math.sin(rt.az) * Math.cos(rt.el), Math.sin(rt.el), Math.cos(rt.az) * Math.cos(rt.el));
    const d1 = new THREE.Vector3(sd * Math.sin(a1) * Math.cos(elE), Math.sin(elE), Math.cos(a1) * Math.cos(elE));
    // framers first run along the hairline out to the temple (clear of brows/tattoo), then fall
    // front roots get a waypoint at the temple, above the hairline, so nothing cuts across the forehead
    const way = framer || a < 1.25;
    const aM = framer ? 1.15 : 1.28, elM = framer ? rt.el : Math.max(Math.min(rt.el, 0.55), 0.4);
    const dm = way ? new THREE.Vector3(sd * Math.sin(aM) * Math.cos(elM), Math.sin(elM), Math.cos(aM) * Math.cos(elM)) : null;
    const q0 = new THREE.Quaternion(), qq = new THREE.Quaternion(), dd = new THREE.Vector3();
    const q1 = new THREE.Quaternion().setFromUnitVectors(d0, d1), qa = way ? new THREE.Quaternion().setFromUnitVectors(d0, dm) : null, qb = way ? new THREE.Quaternion().setFromUnitVectors(dm, d1) : null;
    for (let k = 0; k <= N1; k++) {
      const u = k / N1;
      if (!way) { qq.slerpQuaternions(q0, q1, u); dd.copy(d0).applyQuaternion(qq); }
      else if (u < 0.35) { qq.slerpQuaternions(q0, qa, u / 0.35); dd.copy(d0).applyQuaternion(qq); }
      else { qq.slerpQuaternions(q0, qb, (u - 0.35) / 0.65); dd.copy(dm).applyQuaternion(qq); }
      const az = Math.atan2(dd.x, dd.z), el = Math.asin(Math.max(-1, Math.min(1, dd.y)));
      const r = headR(az, el) + 0.006 + (offL - 0.006) * smooth(framer ? 0.3 : 0, framer ? 0.6 : 0.25, u);
      P.push(new THREE.Vector3(dd.x * r, C.y + dd.y * r, C.z + dd.z * r));
    }
    // then hang: straight down, resting on the shoulders/back via the cylindrical map
    let last = P[P.length - 1], az = Math.atan2(last.x, last.z - C.z), rr = Math.hypot(last.x, last.z - C.z);
    const yEnd = (a1 < 1.4 ? -1.45 : -1.55) - rnd() * 0.3, offH = 0.025 + 0.06 * layer;
    const sway = (rnd() - 0.5) * 0.003;
    for (let y = last.y - 0.06; y > yEnd; y -= 0.06) {
      az += sway; rr = Math.max(rr - 0.004, bodyR(az, y) + offH);
      P.push(new THREE.Vector3(Math.sin(az) * rr, y, C.z + Math.cos(az) * rr));
    }
    const curve = new THREE.CatmullRomCurve3(P, false, 'centripetal');
    const len = curve.getLength(), seg = Math.max(20, Math.ceil(len / 0.032));
    const fr = curve.computeFrenetFrames(seg, false);
    const col = rnd() < 0.14 ? honey : base, v0 = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, p = curve.getPointAt(t), N = fr.normals[i], B = fr.binormals[i];
      const taper = (0.6 + 0.4 * smooth(0, 0.03, t)) * (1 - 0.55 * smooth(0.94, 1, t));
      const w = smooth(-0.75, -0.2, p.y);
      for (let j = 0; j <= RS; j++) {
        const ang = (j / RS) * Math.PI * 2;
        up.copy(N).multiplyScalar(Math.cos(ang)).addScaledVector(B, Math.sin(ang));
        pos.push(p.x + up.x * RAD * taper, p.y + up.y * RAD * taper, p.z + up.z * RAD * taper);
        nrm.push(up.x, up.y, up.z); uvs.push((t * len) / 0.034, j / RS); wts.push(w); cols.push(col.r, col.g, col.b);
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < RS; j++) {
      const a0 = v0 + i * (RS + 1) + j, b0 = a0 + RS + 1;
      ind.push(a0, b0, a0 + 1, b0, b0 + 1, a0 + 1);
    }
    if (rnd() < 0.16) { const t = 0.55 + rnd() * 0.35, p = curve.getPointAt(t); if (p.y < -0.8) cuffs.push([p, curve.getTangentAt(t)]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(wts, 1));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(ind);
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x5a3a28), envMapIntensity: 0.6 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHeadM = HAIR_BLEND;
    sh.vertexShader = 'attribute float aW; uniform mat4 uHeadM; varying vec2 vBr;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(normal, mat3(uHeadM) * normal, aW));')
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(position, (uHeadM * vec4(position, 1.0)).xyz, aW); vBr = uv;');
    sh.fragmentShader = 'varying vec2 vBr;\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        { // three-strand braid: chevrons running down the tube, dark grooves between the plaits
          float fold = abs(vBr.y * 2.0 - 1.0);
          float b = fract(vBr.x + fold * 0.85);
          float groove = smoothstep(0.0, 0.2, b) * smoothstep(1.0, 0.78, b);
          float strands = 0.85 + 0.3 * fract(sin(floor(vBr.y * 40.0 + b * 6.0) * 91.7) * 4375.85);
          diffuseColor.rgb *= mix(0.3, 1.1, groove) * strands;
        }`);
  };
  braidG = new THREE.Group(); bust.add(braidG);
  const mesh = new THREE.Mesh(g, m); mesh.raycast = () => {}; braidG.add(mesh);
  if (cuffs.length) { // a few gold braid cuffs
    const gold = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.18, clearcoat: 0.6, envMapIntensity: 2.2 });
    const cg = new THREE.CylinderGeometry(RAD * 1.45, RAD * 1.45, 0.034, 16, 1, true);
    const im = new THREE.InstancedMesh(cg, gold, cuffs.length), q = new THREE.Quaternion(), M4 = new THREE.Matrix4();
    cuffs.forEach(([p, tg], i) => { q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tg); M4.compose(p, q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, M4); });
    im.raycast = () => {}; braidG.add(im);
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
function buildFaceMarks(sex = 'm', real = false) {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d'), px = (x) => ((x + 0.75) / 1.5) * 1024, py = (y) => ((0.85 - y) / 1.5) * 1024, k = 1024 / 1.5;
  g.strokeStyle = g.fillStyle = '#000'; g.lineJoin = 'round'; g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 2;
  if (sex === 'f') return faceMarksF(c, g, px, py, k, real);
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

function buildTattoo() {
  // the user's chosen hand-inked BlemInk script (option 4), lifted off its sketch sheet; alpha = ink
  const tex = new THREE.TextureLoader().load('brand/tattoo-blemink.png?v=1');
  tex.anisotropy = 8;
  return tex;
}
function buildTattooOldEnglish(text) {
  // rapper-style face script: heavy blackletter, flourished capital, a hairline swash with curled ends and little sparkles
  const c = document.createElement('canvas'); c.width = 1024; c.height = 340;
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 8;
  const draw = () => {
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = g.strokeStyle = '#000'; g.lineCap = 'round'; g.lineJoin = 'round';
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 2.5; // soft ink bleed
    const F = (px) => `${px}px "UnifrakturMaguntia", "Grenze Gotisch", "Old English Text MT", serif`;
    g.textBaseline = 'alphabetic';
    const cap = text[0], rest = text.slice(1);
    g.font = F(250); const wc = g.measureText(cap).width;
    g.font = F(196); const wr = g.measureText(rest).width;
    const sc = Math.min(1, 900 / (wc + wr - 14)), base = 238;
    g.save(); g.translate(512 - (wc + wr - 14) * sc / 2, 0); g.scale(sc, 1);
    g.font = F(250); g.fillText(cap, 0, base + 14); // oversized drop capital
    g.font = F(196); g.fillText(rest, wc - 14, base);
    // thin inner hairline through the capital, like a doubled pen stroke
    g.restore();
    const x0 = 512 - (wc + wr) * sc / 2, x1 = 512 + (wc + wr) * sc / 2;
    // swash: from the capital's foot, under the word, curling up at the end
    g.lineWidth = 7; g.beginPath(); g.moveTo(x0 + 30, base + 30);
    g.bezierCurveTo(x0 + 220, base + 70, x1 - 260, base + 46, x1 - 40, base + 28);
    g.bezierCurveTo(x1 + 10, base + 22, x1 + 26, base - 6, x1 + 4, base - 20);
    g.bezierCurveTo(x1 - 14, base - 30, x1 - 30, base - 10, x1 - 14, base + 2); g.stroke();
    g.lineWidth = 4; g.beginPath(); g.moveTo(x0 + 30, base + 30); // tail curl back under the capital
    g.bezierCurveTo(x0 - 10, base + 20, x0 - 26, base + 52, x0 - 2, base + 62);
    g.bezierCurveTo(x0 + 16, base + 68, x0 + 22, base + 50, x0 + 8, base + 46); g.stroke();
    g.lineWidth = 3; g.beginPath(); g.moveTo(x0 + 120, base + 58); g.bezierCurveTo(x0 + 300, base + 92, x1 - 320, base + 70, x1 - 120, base + 52); g.stroke(); // echo line
    const spark = (x, y, r) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, rr = i % 2 ? r * 0.22 : r; g.lineTo(x + Math.sin(a) * rr, y - Math.cos(a) * rr); } g.closePath(); g.fill(); };
    spark(x1 + 30, 70, 26); spark(x1 + 2, 118, 13); spark(x0 - 8, 92, 15);
    for (const [x, y] of [[x0 + 70, base + 84], [x1 - 70, base + 70]]) { g.beginPath(); g.arc(x, y, 5, 0, Math.PI * 2); g.fill(); }
    tex.needsUpdate = true;
  };
  draw();
  document.fonts.load('250px "UnifrakturMaguntia"').then(draw).catch(() => {});
  return tex;
}

let bodyG = null;
function buildBody(S = SEXES.m, realBody = null) {
  if (bodyG) { bust.remove(bodyG); bodyG.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
  bodyG = new THREE.Group(); bust.add(bodyG);
  if (realBody) { // scanned torso: only the BlemInk chain, draped on the model's own clothes (guide collar is invisible)
    realBody.raycast = THREE.Mesh.prototype.raycast; buildChain([realBody], null, S.chain, chainPathReal(realBody, rig.face, S.chain)); realBody.raycast = () => {};
    return;
  }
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

// BlemInk script logo (brand/blemink-chain.svg), extruded once into a gold nameplate, ~1 unit wide, centred
let logoGeo = null;
const logoReady = new SVGLoader().loadAsync('brand/blemink-chain.svg').then((d) => {
  const shapes = d.paths.flatMap((p) => SVGLoader.createShapes(p));
  const g = new THREE.ExtrudeGeometry(shapes, { depth: 10, bevelEnabled: true, bevelThickness: 3, bevelSize: 1.6, bevelSegments: 2, curveSegments: 8 });
  g.scale(1, -1, 1); g.computeBoundingBox();
  const b = g.boundingBox, c = b.getCenter(new THREE.Vector3()), w = b.max.x - b.min.x;
  g.translate(-c.x, -c.y, -b.max.z); g.scale(1 / w, 1 / w, 1 / w); g.computeVertexNormals(); g.computeBoundingBox();
  logoGeo = g; return g;
}).catch((e) => console.warn('logo pendant', e));

// scanned bodies: the chain rests on the base of the neck at the back/sides (under the collar) and hangs in a U onto
// the chest at the front. Rays go outward from the neck's own axis, so the first surface hit is the skin (or the inside
// of a collar/hood) the chain actually lies against; nothing outside it (hood, lapels) can catch it.
function chainPathReal(body, faceMesh, k = 1) {
  const K = 64, SWING = 0.08;
  const dbl = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const tmp = [new THREE.Mesh(body.geometry, dbl), new THREE.Mesh(faceMesh.geometry, dbl)]; // rest pose, local (== bust) space
  for (const m of tmp) m.updateMatrixWorld(true);
  // neck axis from the skin itself: centroid of the neck ring just under the jaw
  const fp = faceMesh.geometry.attributes.position; let ax = 0, az = 0, an = 0;
  for (let i = 0; i < fp.count; i++) { const y = fp.getY(i); if (y < -0.95 && y > -1.1 && Math.abs(fp.getX(i)) < 0.5) { ax += fp.getX(i); az += fp.getZ(i); an++; } }
  const cx = an ? ax / an : 0, cz = an ? az / an : -0.05;
  const yBack = -1.02, yFront = -1.02 - (k >= 1 ? 0.29 : 0.38 * k), rc = new THREE.Raycaster(); rc.far = 1.4;
  const r = new Float32Array(K), ys = new Float32Array(K), nr = [];
  for (let i = 0; i < K; i++) {
    const a = (i / K) * Math.PI * 2, front = Math.pow(0.5 + 0.5 * Math.cos(a - SWING), 2); // already sliding down at the sides
    const out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    ys[i] = yBack + (yFront - yBack) * front;
    rc.set(new THREE.Vector3(cx, ys[i], cz), out);
    const hit = rc.intersectObjects(tmp, false)[0];
    r[i] = hit ? hit.distance : NaN;
    nr.push(hit ? hit.face.normal.clone() : out.clone());
  }
  // fill misses, drop spikes (a collar edge / strap caught by one ray), then smooth around the loop
  for (let i = 0; i < K; i++) if (!(r[i] > 0)) { let l = i, h = i; while (!(r[(l + K) % K] > 0) && l > i - K) l--; while (!(r[h % K] > 0) && h < i + K) h++; r[i] = ((r[(l + K) % K] || 0.4) + (r[h % K] || 0.4)) / 2; }
  let rr = Array.from(r);
  rr = rr.map((v, i) => { const w = [-2, -1, 0, 1, 2].map((d) => rr[(i + d + K) % K]).sort((x, y) => x - y); return w[2]; });
  // never wider than the base of the neck at the back/sides (a ray that slips past the neck would land on the shoulders)
  rr = rr.map((v, i) => Math.min(v, 0.44 + 0.5 * Math.pow(0.5 + 0.5 * Math.cos((i / K) * Math.PI * 2 - SWING), 2)));
  // fill narrow dents (rays slipping into the shirt's neck opening pinched the drape into a kink either side of the pendant):
  // closing = max over a window, then min over it; a chain under tension spans dips instead of following them
  const win = (a, f, w) => a.map((_, i) => { let x = a[i]; for (let d = -w; d <= w; d++) x = f(x, a[(i + d + K) % K]); return x; });
  rr = win(win(rr, Math.max, 5), Math.min, 5);
  for (let p = 0; p < 7; p++) rr = rr.map((v, i) => (rr[(i - 1 + K) % K] + 2 * v + rr[(i + 1) % K]) / 4);
  const ctrl = [], norms = [];
  for (let i = 0; i < K; i++) {
    const a = (i / K) * Math.PI * 2, out = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    // (0.034: link thickness + clearance, so it never sinks into the skin)
    const n = nr[i].dot(out) < 0 ? nr[i].clone().negate() : nr[i].clone(); // facing out, away from the skin
    ctrl.push(new THREE.Vector3(cx, ys[i], cz).addScaledVector(out, rr[i] + 0.034 * k)); norms.push(out.clone().lerp(n, 0.2).lerp(new THREE.Vector3(0, 1, 0), 0.65 * (1 - Math.pow(0.5 + 0.5 * Math.cos(a - SWING), 2))).normalize()); // radial on the chest, lying flat (facing up) over the shoulders: face normals of a scan are noisy and twist the links
  }
  window.__dbg && (window.__dbg.chain = { r: Array.from(r), rr, cx, cz });
  return { ctrl, norms, K, cx, cz, hit: tmp, rc };
}

// cuban link chain: drapes on the shirt/collar surface around the neck and down the chest
function buildChain(surfaces, collar, k = 1, path = null) {
  const gold = new THREE.MeshPhysicalMaterial({ color: GOLD, metalness: 1, roughness: 0.16, clearcoat: 0.6, clearcoatRoughness: 0.12, envMapIntensity: 2.2 });
  bust.updateMatrixWorld(true);
  const rc = new THREE.Raycaster(), ns = collar ? collar.scale.x : 1;
  const ctrl = path ? path.ctrl : [], norms = path ? path.norms : [];
  const K = 64, cz = -0.05, SWING = 0.08, yTop = collar ? new THREE.Box3().setFromObject(collar).max.y : 0;
  for (let k = 0; k < K && !path; k++) {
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
    const tt = curve.getUtoTmapping(u) * K, kk = ((Math.floor(tt) % K) + K) % K;
    up.copy(norms[kk]).lerp(norms[(kk + 1) % K], tt - Math.floor(tt)).normalize();
    S.crossVectors(T, up).normalize(); Nn.crossVectors(S, T).normalize();
    m.makeBasis(T, S, Nn); q.setFromRotationMatrix(m);
    tw.setFromAxisAngle(new THREE.Vector3(1, 0, 0), (i % 2 ? 1 : -1) * 0.32); q.multiply(tw); // alternating twist = cuban look
    m.compose(pos, q, one); inst.setMatrixAt(i, m);
  }
  inst.castShadow = true; bodyG.add(inst);

  // pendant hangs from the chain's lowest point
  let lo = 0; if (!path) ctrl.forEach((c, i) => { if (c.y < ctrl[lo].y) lo = i; }); // scanned bodies: dead centre front (ctrl[0]), framed by the open jacket
  const fp = ctrl[lo];
  const medal = new THREE.Group(); bodyG.add(medal);
  // nameplate: the BlemInk logo in gold, two small jump rings up to the chain
  const plate = new THREE.Group(); medal.add(plate);
  const addLogo = (g) => { const m = new THREE.Mesh(g, gold); m.scale.setScalar(0.62); m.position.z = 0.04; plate.add(m); };
  if (logoGeo) addLogo(logoGeo); else logoReady.then((g) => g && medal.parent && addLogo(g));
  for (const sx of [-0.2, 0.2]) { const jr = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.009, 8, 20), gold); jr.position.set(sx, 0.13, 0.01); jr.rotation.y = Math.PI / 2; medal.add(jr); }
  if (path) { // scanned bodies: hang it straight off the chain's lowest link, resting on whatever the chain rests on (under the jacket)
    const y = fp.y - 0.088 * k, out = new THREE.Vector3(fp.x - path.cx, 0, fp.z - path.cz).normalize();
    path.rc.set(new THREE.Vector3(path.cx, y, path.cz), out); path.rc.far = 1.4;
    const h = path.rc.intersectObjects(path.hit, false)[0];
    let n = h ? h.face.normal.clone() : out.clone(); if (n.dot(out) < 0) n.negate();
    n.lerp(out, 0.5).normalize();
    const p = h ? h.point.clone().addScaledVector(n, 0.026 * k) : new THREE.Vector3(fp.x, y, fp.z);
    p.z = Math.max(p.z, fp.z - 0.02 * k); // never tucked behind its own chain
    medal.position.copy(p); medal.lookAt(bust.localToWorld(p.clone().add(n)));
    medal.rotateZ(-0.03); medal.scale.setScalar(0.66 * k);
    path.hit[0].material.dispose();
    return;
  }
  // rest it on the chest: cast in from the front just below the chain's lowest point
  rc.set(new THREE.Vector3(fp.x, fp.y - 0.1, 3).applyMatrix4(bust.matrixWorld), new THREE.Vector3(0, 0, -1));
  const mh = rc.intersectObjects(surfaces, false)[0];
  const mn = mh ? mh.face.normal.clone().transformDirection(mh.object.matrixWorld) : new THREE.Vector3(0, 0.3, 1).normalize();
  medal.position.copy(mh ? bust.worldToLocal(mh.point.clone()) : fp.clone().setY(fp.y - 0.1)).addScaledVector(mn, path ? 0.03 : 0.012); // scanned chests curve: more clearance so the plate never sinks in
  medal.lookAt(bust.localToWorld(medal.position.clone().add(mn)));
  medal.rotateZ(-0.04); medal.scale.setScalar(0.75 * k);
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
  const cv = document.createElement('canvas'); cv.width = 4000; cv.height = 1200;
  const ctx = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.NoColorSpace; tex.anisotropy = 8;
  PATCHES.forEach((n, i) => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, (i % 10) * 400 + 6, Math.floor(i / 10) * 400 + 6, 388, 388); tex.needsUpdate = true; };
    img.src = `patches/${n}.png`;
  });
  return tex;
}

// ---------------------------------------------------------------- textures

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
function sfxDoot(i = 0) {
  if (muted) return; const a = ac(), t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = 'square'; o.frequency.setValueAtTime(420 + i * 55, t); o.frequency.exponentialRampToValueAtTime(260 + i * 40, t + 0.07);
  o.connect(g).connect(a.destination); env(g, t, 0.07, 0.09); o.start(t); o.stop(t + 0.1);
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
    for (const z of zits) { if (z.on === false) continue; const d = z.p.distanceTo(c); if (d < bd) { bd = d; best = z; } }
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
  const st = { m, idx: PATCHES.indexOf(name), t: 0, c };
  { // a patch whose centre lands on an eye covers it (in world units, against the eyeball meshes themselves)
    const cw = c.clone().applyMatrix4(face.matrixWorld), ec = new THREE.Vector3();
    for (const em of eyeTargets) { if (!em.geometry.boundingSphere) em.geometry.computeBoundingSphere();
      ec.copy(em.geometry.boundingSphere.center).applyMatrix4(em.matrixWorld);
      if (cw.distanceTo(ec) < size * faceScale() * 0.42) st.eye = em.userData.side; }
  }
  stickers.push(st);
  syncStickers();
  let covered = 0;
  for (const z of [...zits]) if (z.on !== false && z.p.distanceTo(c) < size * 0.45 + 0.02 / faceScale()) { removeZit(z); covered++; }
  return covered;
}
window.__dbg = { EYE_U, hold: null, stickers, hairU, camera, scene, head, bust, renderer, get face() { return face; }, get braidG() { return braidG; } };
function syncStickers() {
  hairU.uStickN.value = stickers.length;
  stickers.forEach((st, i) => {
    hairU.uStickM.value[i].copy(st.m);
    const k = st.t;
    let sc = 1 / (1 + 0.6 * Math.pow(1 - k, 3) - 0.08 * Math.sin(k * Math.PI));
    if (st.peel > 0) sc /= Math.max(0.02, 1 + 0.25 * Math.sin(Math.min(1, st.peel) * Math.PI) - Math.min(1, st.peel)); // swell, then shrink away
    hairU.uStickI.value[i].set(st.idx, sc, 1, 0);
  });
}
function peelAll() { stickers.length = 0; syncStickers(); updateBars(); }

// ---------------------------------------------------------------- zits (BLEM MODE)
const zits = [];
let zitMode = false;
const zitHud = document.getElementById('zitHud');
const setZitN = () => { const el = document.getElementById('zitN'); if (el) el.textContent = zits.filter((z) => z.on !== false).length; };
function spawnZits(n = 7) {
  clearZits();
  hairU.uZitR.value = 0.04 / faceScale();
  const inv = face.matrixWorld.clone().invert();
  let tries = 0;
  while (zits.length < n && tries++ < 500) {
    const x = rand(-0.56, 0.56), y = rand(-0.72, 0.4);
    // never in or near the hairline/scalp: below the forehead hairline with a margin, temples and sideburns kept clear
    if (y > 0.4 - 0.25 * Math.max(0, (Math.abs(x) - 0.3) / 0.26) || (Math.abs(x) > 0.5 && y > -0.2)) continue;
    const nearEye = Math.hypot(Math.abs(x) - 0.32, (y - 0.12) * 1.3) < 0.2;
    const nearNose = Math.abs(x) < 0.2 && y > -0.38 && y < 0.2;
    const nearMouth = Math.abs(x) < 0.32 && y < -0.38 && y > -0.75;
    if (nearEye || nearNose || nearMouth) continue;
    const h = onHead(x, y); if (!h) continue;
    const p = head.localToWorld(h.p.clone()).applyMatrix4(inv);
    if (zits.some((z) => z.p.distanceTo(p) < 0.2 / faceScale())) continue;
    zits.push({ p, ph: Math.random() * 6, on: false });
  }
  zitHud.style.display = 'block';
  // pop them on one at a time, quick ("doot, doot"); the count ticks up with them
  const batch = zits.slice(); clearTimeout(zitPopT);
  const next = (i) => { const z = batch[i]; if (!z) { zitPopT = 0; return; }
    if (zits.includes(z)) { z.on = true; syncZits(); setZitN(); sfxDoot(i); }
    zitPopT = setTimeout(() => next(i + 1), 150); };
  syncZits(); setZitN(); zitPopT = setTimeout(() => next(0), 120);
  return new Promise((res) => setTimeout(res, 120 + batch.length * 150));
}
let zitPopT = 0;
function syncZits() {
  hairU.uZit.value.forEach((v, i) => { const z = zits[i]; if (z && z.on !== false) v.set(z.p.x, z.p.y, z.p.z, 1); else v.set(0, 0, 0, 0); });
}
function removeZit(z) { zits.splice(zits.indexOf(z), 1); syncZits(); setZitN(); }
function clearZits() { for (const z of [...zits]) removeZit(z); }

// ---------------------------------------------------------------- UI: rails + dragging
const railL = document.getElementById('railL'), railR = document.getElementById('railR');
const ghost = document.getElementById('ghost'), hint = document.getElementById('hint');
let pack = 'street';
function fillRails() {
  railL.innerHTML = railR.innerHTML = '';
  PACKS[pack].forEach((n, i) => {
    const d = document.createElement('div'); d.className = 'patch'; d.dataset.name = n;
    d.innerHTML = `<img src="patches/${n}.png" alt="${n.split('/').pop()} patch" draggable="false">`;
    (i < 5 ? railL : railR).appendChild(d);
  });
}
fillRails();
// warm the cache so switching packs is instant
for (const n of PATCHES) new Image().src = `patches/${n}.png`;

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
      // slapped right over the eye: the patch sticks to the lid and that eye stays shut while it's on
      const side = eyeHit.object.userData.side;
      stickOn({ point: eyeHit.point, face: { normal: new THREE.Vector3(0, 0, 1) }, object: face }, d.name);
      stickers[stickers.length - 1].eye = side;
      react(toHeadLocal(eyeHit.point), 1.4, side);
      sfxSlap(1.2); burst(e.clientX, e.clientY, ['MY EYE!', 'OOF!', 'AYY!'][(Math.random() * 3) | 0], '#ff3da8');
      ghost.style.display = 'none'; d.el.classList.remove('picked'); hint.style.opacity = 0; updateBars();
      if (!zitMode && stickers.filter((x) => x.peel === undefined).length >= GOAL) celebrate();
    } else if (hit) {
      const covered = stickOn(hit, d.name);
      react(toHeadLocal(hit.point), 1);
      sfxSlap(); burst(e.clientX, e.clientY, WORDS[(Math.random() * WORDS.length) | 0]);
      if (covered) { setTimeout(sfxPop, 90); }
      if (zitMode && covered && zits.length === 0 && !zitPopT) { zitHud.innerHTML = 'ALL CLEAR ✦'; celebrate(); }
      else if (!zitMode && stickers.filter((x) => x.peel === undefined).length >= GOAL) celebrate();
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

const patchBar = document.getElementById('patchBar'), patchN = document.getElementById('patchN');
const GOAL = 10; // a full pack on the face
function updateBars() {
  const n = Math.min(GOAL, stickers.filter((x) => x.peel === undefined).length);
  patchBar.style.width = Math.max(3, (n / GOAL) * 100) + '%'; patchN.textContent = `${n}/${GOAL}`;
}
// reward: confetti + fanfare + big stamp, a happy face, then every patch peels off one by one
let celebrating = false, joy = 0;
window.__dbg.win = () => celebrate();
function celebrate() {
  if (celebrating) return; celebrating = true;
  setTimeout(() => {
    sfxWin(); setTimeout(sfxWin, 380); joy = 1;
    const el = document.getElementById('win'); el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    for (let i = 0; i < 70; i++) {
      const c = document.createElement('i'); c.className = 'confetti';
      c.style.left = rand(5, 95) + 'vw'; c.style.background = COLORS[i % COLORS.length];
      c.style.setProperty('--x', rand(-120, 120) + 'px'); c.style.setProperty('--d', rand(1.4, 2.6) + 's'); c.style.animationDelay = rand(0, 0.5) + 's';
      document.body.appendChild(c); setTimeout(() => c.remove(), 3300);
    }
  }, 300);
  setTimeout(() => { // peel them all, staggered, each with a little pop
    stickers.forEach((st, i) => setTimeout(() => { st.peel = 0; if (i % 2 === 0) sfxPop(); }, i * 110));
    setTimeout(() => {
      celebrating = false; updateBars(); hint.style.opacity = 1;
      window.BlemReward?.win(); // coupon after the 1st completed round (index.html)
      setTimeout(() => showNudge('NICE! NOW TRY'), 500); // keep them mixing it up
      if (zitMode) { spawnZits(); zitHud.innerHTML = 'ZITS LEFT: <b id="zitN">' + zits.length + '</b>'; }
    }, stickers.length * 110 + 600);
  }, 2600);
}

document.getElementById('resetBtn').onclick = () => { peelAll(); sfxWhiff(); if (zitMode) { spawnZits(); zitHud.innerHTML = 'ZITS LEFT: <b id="zitN">' + zits.length + '</b>'; } };
document.getElementById('zitBtn').onclick = (e) => {
  zitMode = !zitMode; e.currentTarget.classList.toggle('on', zitMode);
  if (zitMode) {
    peelAll(); zitHud.innerHTML = 'ZITS LEFT: <b id="zitN"></b>';
    zitHud.style.display = 'block'; spawnZits(); sfxBoop();
    burst(innerWidth / 2, innerHeight * 0.3, 'COVER EM!', '#ff3da8');
  } else { clearZits(); zitHud.style.display = 'none'; }
};
// ---------------------------------------------------------------- sticker packs + package-style spatter backdrop
const PACK_INK = {
  street: { cols: ['#c6f000', '#0099ff', '#c6f000'], pk: '#c6f000', pk2: '#0099ff' },
  goth: { cols: ['#e0142f', '#8a2be2', '#e0142f'], pk: '#ff3a52', pk2: '#8a2be2' },
  trad: { cols: ['#19b3a6', '#f0b429', '#e2442f'], pk: '#f0b429', pk2: '#19b3a6' },
};
const spat = document.getElementById('spat');
let spatSeed = 1;
function srand() { spatSeed = (spatSeed * 16807) % 2147483647; return (spatSeed - 1) / 2147483646; }
function splat(ctx, x, y, r, col) {
  ctx.fillStyle = col;
  // main blob: wobbly circle
  ctx.beginPath();
  const N = 28, ph = srand() * 6;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rr = r * (0.78 + 0.22 * Math.sin(a * 3 + ph) * Math.sin(a * 5 - ph) + 0.12 * srand());
    i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.fill();
  // spikes + flung droplets
  const n = 9 + Math.floor(srand() * 9);
  for (let i = 0; i < n; i++) {
    const a = srand() * Math.PI * 2, d = r * (1.0 + srand() * 1.8), s = r * (0.05 + srand() * 0.13);
    const ex = x + Math.cos(a) * d, ey = y + Math.sin(a) * d;
    ctx.beginPath(); ctx.ellipse(ex, ey, s * (1.6 + srand() * 2), s, a, 0, Math.PI * 2); ctx.fill();
    if (srand() < 0.55) { // streak back toward the blob
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a - 0.06) * r * 0.7, y + Math.sin(a - 0.06) * r * 0.7);
      ctx.lineTo(ex, ey); ctx.lineTo(x + Math.cos(a + 0.06) * r * 0.7, y + Math.sin(a + 0.06) * r * 0.7); ctx.fill();
    }
  }
  for (let i = 0; i < 26; i++) { // fine mist
    const a = srand() * Math.PI * 2, d = r * (1.2 + srand() * 2.8), s = 1 + srand() * r * 0.05;
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, s, 0, Math.PI * 2); ctx.fill();
  }
}
function drawSpatter() {
  const dpr = Math.min(devicePixelRatio, 2), W = innerWidth, H = innerHeight;
  spat.width = W * dpr; spat.height = H * dpr;
  const ctx = spat.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const P = PACK_INK[pack]; spatSeed = 7 + PACK_ORDER.indexOf(pack) * 101;
  const m = Math.min(W, H);
  // splats hug the corners/edges, away from the head
  const spots = [[0.08, 0.2], [0.92, 0.16], [0.05, 0.82], [0.95, 0.86], [0.28, 0.06], [0.74, 0.95], [0.18, 0.55], [0.84, 0.5], [0.55, 0.03]];
  spots.forEach(([u, v], i) => splat(ctx, u * W + (srand() - 0.5) * 60, v * H + (srand() - 0.5) * 60, m * (0.035 + srand() * 0.05), P.cols[i % P.cols.length]));
  const root = document.documentElement.style; root.setProperty('--pk', P.pk); root.setProperty('--pk2', P.pk2);
}
function setPack(k) {
  if (k === pack) return;
  pack = k; fillRails();
  document.querySelectorAll('#packs .btn').forEach((x) => x.classList.toggle('on', x.dataset.pack === k));
  spat.classList.add('swap');
  setTimeout(() => { drawSpatter(); spat.classList.remove('swap'); }, 300);
}
for (const b of document.querySelectorAll('#packs .btn')) b.onclick = () => { setPack(b.dataset.pack); sfxBoop?.(); };
drawSpatter();
for (const b of document.querySelectorAll('#tones .sw')) b.onclick = () => {
  if (!face || cur.tone === b.dataset.tone) return;
  cur.tone = b.dataset.tone; document.querySelectorAll('#tones .sw').forEach((x) => x.classList.toggle('on', x === b)); applyLook(); sfxBoop?.();
};
for (const b of document.querySelectorAll('#sexes .btn')) b.onclick = () => {
  if (!face || cur.sex === b.dataset.sex) return;
  cur.sex = b.dataset.sex; document.querySelectorAll('#sexes .btn').forEach((x) => x.classList.toggle('on', x === b)); applyLook(); sfxBoop?.();
};
document.getElementById('muteBtn').onclick = (e) => { muted = !muted; e.currentTarget.textContent = muted ? '🔇' : '🔊'; };

// ---------------------------------------------------------------- mix & match: count the looks tried, nudge toward untried ones
// (marketing: every artist and every pack should get seen, not just the default)
const TONE_K = ['deep', 'tan', 'light'], SEX_K = ['m', 'f'], N_LOOKS = TONE_K.length * SEX_K.length * PACK_ORDER.length;
const TRIED_KEY = 'blemink_slap_looks';
const tried = new Set((() => { try { return JSON.parse(localStorage.getItem(TRIED_KEY)) || []; } catch { return []; } })());
const nudgeEl = document.getElementById('nudge'), pickerEl = document.getElementById('picker');
let lastChange = performance.now(), nudgeTimer = 0, nudgePick = null, combining = false;
function markTried() {
  if (combining) return; // one combo switch = one look, not its in-between steps
  const k = cur.sex + '-' + cur.tone + '-' + pack, isNew = !tried.has(k); tried.add(k);
  try { localStorage.setItem(TRIED_KEY, JSON.stringify([...tried])); } catch {}
  const el = document.getElementById('tried');
  if (el) {
    el.textContent = tried.size >= N_LOOKS ? `ALL ${N_LOOKS} LOOKS!` : `${tried.size}/${N_LOOKS} LOOKS`;
    if (isNew && tried.size > 1) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
  }
  lastChange = performance.now(); hideNudge();
}
function untried() { // an untried combo; changing the artist reads as the biggest "oh, there's more" moment, so it scores highest
  const opts = [];
  for (const s of SEX_K) for (const t of TONE_K) for (const p of PACK_ORDER) {
    if (s === cur.sex && t === cur.tone && p === pack) continue;
    const fresh = !tried.has(s + '-' + t + '-' + p);
    opts.push({ s, t, p, score: (fresh ? 10 : 0) + (s !== cur.sex ? 2 : 0) + (p !== pack ? 1.5 : 0) - (t !== cur.tone && s !== cur.sex && p !== pack ? 2 : 0) + Math.random() });
  }
  return opts.sort((a, b) => b.score - a.score)[0];
}
function applyCombo(c) {
  if (!c || !face) return;
  combining = true;
  if (c.p !== pack) document.querySelector(`#packs [data-pack="${c.p}"]`)?.click();
  if (c.t !== cur.tone) document.querySelector(`#tones [data-tone="${c.t}"]`)?.click();
  if (c.s !== cur.sex) document.querySelector(`#sexes [data-sex="${c.s}"]`)?.click();
  setTimeout(() => { combining = false; markTried(); }, 10);
}
function hideNudge() { nudgeEl.classList.remove('show'); clearTimeout(nudgeTimer); }
function showNudge(lead = 'TRY') {
  if (!face || celebrating || document.getElementById('reward')?.classList.contains('show')) return;
  const c = nudgePick = untried(); if (!c) return;
  const bits = [];
  if (c.s !== cur.sex) bits.push(c.s === 'f' ? 'HER' : 'HIM');
  if (c.t !== cur.tone) bits.push({ deep: 'DEEP', tan: 'TAN', light: 'LIGHT' }[c.t] + ' SKIN');
  if (c.p !== pack) bits.push(c.p.toUpperCase() + ' PACK');
  nudgeEl.innerHTML = `${lead}: ${bits.join(' + ')} →<small>${tried.size}/${N_LOOKS} looks tried · tap to switch</small>`;
  nudgeEl.classList.add('show');
  pickerEl.classList.remove('wiggle'); void pickerEl.offsetWidth; pickerEl.classList.add('wiggle');
  clearTimeout(nudgeTimer); nudgeTimer = setTimeout(hideNudge, 7000);
}
nudgeEl.onclick = () => { applyCombo(nudgePick); hideNudge(); };
document.getElementById('rwMore')?.addEventListener('click', () => setTimeout(() => applyCombo(untried()), 250));
for (const sel of ['#packs .btn', '#tones .sw', '#sexes .btn']) for (const b of document.querySelectorAll(sel)) b.addEventListener('click', () => setTimeout(markTried, 0));
markTried();
// idle: nobody has switched looks in a while -> point at one they haven't seen
setInterval(() => { if (document.body.classList.contains('ready') && !drag && performance.now() - lastChange > 22000) { lastChange = performance.now(); showNudge('NEXT UP'); } }, 2000);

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
addEventListener('resize', () => { resize(); drawSpatter(); }); resize();


// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let nextBlink = 2;
// idle life: occasional wink at the viewer, little glances around; head + eyes follow a dragged patch
// the wink is a little scene: eyes find you, head tilts, a lopsided smirk builds, slow wink + hold, smirk lingers
let winkT = -1, winkSide = 1, nextWink = 6, nextGlance = 1.5, wLead = 0, wTilt = 0;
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
  let lx = drag ? pointer.x * 0.9 : glance.x + pointer.x * 0.12, ly = drag ? pointer.y * 0.7 : glance.y + pointer.y * 0.08;
  lx *= 1 - wLead; ly *= 1 - wLead; // during a wink she looks right at you
  look.x += (lx - look.x) * Math.min(1, dt * (drag ? 10 : 7)); look.y += (ly - look.y) * Math.min(1, dt * (drag ? 10 : 7));
  const hTurn = drag ? 0.38 : 0.12; // the head turns to follow, the eyes do the rest
  headPivot.rotation.set(pitch * 0.6 + spin.x + Math.sin(t * 1.1) * 0.015 - look.y * hTurn * 0.7 + wTilt * 0.05, spin.y + look.x * hTurn - winkSide * wTilt * 0.04, spin.z + Math.sin(t * 0.7) * 0.02 - winkSide * wTilt * 0.09);
  squashV += (-140 * squash - 9 * squashV) * dt; squash += squashV * dt;
  head.scale.set(1 - squash * 0.03, 1 + squash * 0.04, 1 - squash * 0.015);
  headPivot.updateMatrix(); head.updateMatrix(); hairU.uUndo.value.multiplyMatrices(headPivot.matrix, head.matrix).invert();

  if (face) {
    nextBlink -= dt;
    if (nextBlink < 0 && winkT < 0) { blink = 1; nextBlink = rand(2.2, 5); if (Math.random() < 0.15) nextBlink = 0.25; }
    blink = Math.max(0, blink - dt * 7);
    const b = Math.sin(blink * Math.PI);
    nextWink -= dt;
    if (nextWink < 0 && winkT < 0 && !drag && grimace < 0.1) { winkT = 0; winkSide = Math.random() < 0.5 ? -1 : 1; nextWink = rand(9, 18); nextGlance = 2.4; }
    if (winkT >= 0) { winkT += dt / 1.25; if (winkT > 1 || drag || grimace > 0.3) winkT = -1; }
    const ph = Math.max(0, winkT);
    // staggered so it reads as one gesture, not parts in lockstep: smirk + eye contact lead, the head tilt follows,
    // the lid flicks shut fast, holds a beat, opens a little slower; the smirk is the last thing to go
    wLead = winkT < 0 ? Math.max(0, wLead - dt * 4) : smooth(0, 0.18, ph) * (1 - smooth(0.7, 1, ph));
    wTilt = winkT < 0 ? Math.max(0, wTilt - dt * 4) : smooth(0.06, 0.34, ph) * (1 - smooth(0.6, 0.95, ph));
    const w = winkT < 0 ? 0 : smooth(0.16, 0.25, ph) * (1 - smooth(0.42, 0.56, ph));
    grimace = Math.max(0, grimace - dt * 1.3);
    const g = Math.min(1, grimace);
    const F = cur.sex === 'f' ? 1 : 0; // her resting face: open eyes, lifted brows, soft smile
    for (const e of eyes) {
      e.squint = Math.max(0, e.squint - dt * 1.2);
      const s = Math.min(1, e.squint);
      const k = e.side < 0 ? SIDE_NEG : (SIDE_NEG === 'L' ? 'R' : 'L');
      const wk = e.side === winkSide ? w : 0;
      const patched = stickers.some((x) => x.eye === e.side && x.peel === undefined) ? 1 : 0; // a patch over this eye keeps it shut
      const close = Math.max(b, s * 0.95, wk, patched, (0.14 - F * 0.04) - worry * 0.14);
      morph('eyeBlink_' + k, close);
      if (rig?.real) (e.side > 0 ? eyeL : eyeR).visible = close < 0.8; // her eyeball cap pokes through the shut scanned lids
      const wSide = e.side === winkSide ? 1 : 0, wOther = 1 - wSide;
      morph('eyeSquint_' + k, 0.32 - F * 0.2 + s * 0.7 + wLead * (wOther * 0.3 + wSide * 0.2)); // the open eye goes a little sultry
      morph('cheekSquint_' + k, 0.1 + F * 0.08 + s * 0.9 + wk * 0.55 + wLead * wSide * 0.25);
      morph('browDown_' + k, 0.05 - F * 0.05 + s * 0.9 - worry * 0.15 + wk * 0.3); // (a lighter resting frown: heavier read as odd, scowling brows)
      morph('noseSneer_' + k, s * 0.7);
      morph('eyeWide_' + k, worry * 0.45);
      morph('browOuterUp_' + k, worry * 0.2 + F * 0.22 + wLead * wOther * 0.45); // the other brow arches
      const towards = (grimaceDir === e.side) ? 1 : 0.55;
      morph('mouthStretch_' + k, g * 0.7 * towards);
      morph('mouthUpperUp_' + k, g * 0.55 * towards);
      morph('mouthFrown_' + k, g * 0.35 + worry * 0.35);
      morph('mouthSmile_' + k, (k === 'R' ? 0.2 : 0.1 + F * 0.12) * (1 - g) + wLead * (wSide ? 0.6 : 0.12)); // lopsided smirk
      morph('mouthPress_' + k, 0.04 * (1 - g) * (1 - F) + wLead * 0.15);
      morph('mouthRollLower_' + k, 0);
    }
    joy = Math.max(0, joy - dt * 0.3);
    if (joy > 0) for (const k of ['L', 'R']) { morph('mouthSmile_' + k, 0.75 * Math.min(1, joy * 2)); morph('cheekSquint_' + k, 0.5 * Math.min(1, joy * 2)); }
    morph('browInnerUp', worry * 0.85);
    morph('jawOpen', g * 0.12 + worry * 0.05);
    morph('mouthShrugLower', (0.12 - F * 0.09) * (1 - g));
    morph('mouthRollLower', (0.1 - F * 0.1) * (1 - g));
    morph('mouthFunnel', worry * 0.12);
    if (window.__dbg?.hold) window.__dbg.hold(morph); // debug: pin an expression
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
  for (let i = stickers.length - 1; i >= 0; i--) { const st = stickers[i]; if (st.peel === undefined) continue;
    st.peel += dt * 2.6; anim = true; if (st.peel >= 1) stickers.splice(i, 1); }
  if (anim) syncStickers();
  if (face) updateLipRing();
  if (braidG) { headPivot.updateMatrix(); head.updateMatrix(); HAIR_BLEND.value.multiplyMatrices(headPivot.matrix, head.matrix); }
  if (zits.length && face) hairU.uZitR.value = (0.04 + Math.sin(t * 5) * 0.004) / faceScale();

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
loadHead().then(() => { document.body.classList.add('ready'); intro(); }).catch((e) => { console.error(e); });
// intro: once the face is up, the zits pop on one by one, then a prompt hands over to the player (BLEM MODE is the default game)
async function intro() {
  await new Promise((r) => setTimeout(r, 700));
  zitMode = true; document.getElementById('zitBtn').classList.add('on');
  zitHud.innerHTML = 'ZITS LEFT: <b id="zitN">0</b>';
  await spawnZits();
  const el = document.getElementById('intro'), name = document.querySelector('.plate .name')?.textContent || 'THE ARTIST';
  el.querySelector('.stamp').innerHTML = 'HELP <em>' + name + '</em><br>CLEAR ' + (cur.sex === 'f' ? 'HER' : 'HIS') + ' SKIN!';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); sfxBoop();
}
tick();
