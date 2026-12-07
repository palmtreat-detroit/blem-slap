// Female head: Microsoft Rocketbox "Female_Party_02" (MIT license, github.com/microsoft/Microsoft-Rocketbox),
// facial-blendshape release with ARKit-compatible shapes (Fang Ma & Matias Volonte).
// The source is a full-body skinned FBX; here we cut out the head + neck, bake it (morphs included) into the
// same "head space" as the facecap head (eyes at x ±0.23, y 0.12), and rename the ARKit shapes to facecap's
// names (eyeBlink_L, mouthSmile_R, ...) so the rest of the app drives it unchanged.
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

const BASE = 'models/f022/';
const NECK_CUT = 141.6; // source cm: keep everything above the collarbones

function arkitName(n) {
  const m = n.match(/AK_\d+_(\w+)$/); if (!m) return null;
  let s = m[1]; s = s[0].toLowerCase() + s.slice(1);
  return s.replace(/Left$/, '_L').replace(/Right$/, '_R');
}

async function texSampler(url) { // small CPU copy of the colour map, for classifying triangles / measuring skin
  const img = new Image(); img.src = url; await img.decode();
  const W = 256, c = document.createElement('canvas'); c.width = c.height = W;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, W, W);
  const d = g.getImageData(0, 0, W, W).data;
  return (u, v) => { const x = Math.min(W - 1, Math.max(0, Math.floor(u * W))), y = Math.min(W - 1, Math.max(0, Math.floor((1 - v) * W))), i = (y * W + x) * 4; return [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]; };
}

// Her curls: the scan's hair volume plus a stack of "fur" shells pushed out along the normal. Each shell keeps
// fewer, smaller curl clumps (3D noise in head space), so the silhouette breaks up into soft coils instead of a helmet.
const SHELLS = 10, SHELL_DEPTH = 0.07;
const CURL_GLSL = /* glsl */`
  varying vec3 vHP; uniform float uShell;
  float ch(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float cn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(ch(i), ch(i+vec3(1,0,0)), f.x), mix(ch(i+vec3(0,1,0)), ch(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(ch(i+vec3(0,0,1)), ch(i+vec3(1,0,1)), f.x), mix(ch(i+vec3(0,1,1)), ch(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float curls(vec3 p){ return cn(p * 26.0) * 0.6 + cn(p * 70.0 + 5.3) * 0.4; }
`;
function curlMaterial(map, normalMap, shell) {
  const m = new THREE.MeshPhysicalMaterial({ map, normalMap, normalScale: new THREE.Vector2(1, 1), roughness: 0.85, envMapIntensity: 0.25,
    sheen: 0.5, sheenRoughness: 0.55, sheenColor: new THREE.Color(0x6a4a34), side: shell ? THREE.FrontSide : THREE.DoubleSide });
  m.userData.shell = shell;
  m.onBeforeCompile = (s) => {
    s.uniforms.uShell = { value: shell };
    s.vertexShader = 'uniform float uShell; varying vec3 vHP;\n' + s.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      vHP = position;
      transformed += normalize(objectNormal) * uShell * ${SHELL_DEPTH.toFixed(3)} * (0.75 + 0.5 * fract(sin(dot(floor(position * 30.0), vec3(12.9, 78.2, 37.7))) * 4375.5));`);
    s.fragmentShader = CURL_GLSL + s.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float cv = curls(vHP);
        { // a few volume triangles carry bare-scalp texels at the hairline: pull them down to hair brightness/colour
          float lm = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          if (lm > 0.14) discard; // the painted scalp underneath shows through instead of pale fragments
          float k = smoothstep(0.08, 0.14, lm);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb / max(sampledDiffuseColor.rgb, vec3(0.001)) * vec3(0.06, 0.04, 0.028), k);
        }
        if (uShell > 0.0 && cv < 0.32 + uShell * 0.5) discard;   // clumps thin out toward the tips
        diffuseColor.rgb *= mix(0.75, 1.15, uShell) * mix(0.85, 1.1, cv); // self-shadowed roots, lit tips`);
  };
  m.customProgramCacheKey = () => 'curl' + (shell > 0 ? 1 : 0);
  return m;
}
function buildCurls(geo, map, normalMap) {
  const vol = new THREE.Mesh(geo, curlMaterial(map, normalMap, 0));
  for (let i = 1; i <= SHELLS; i++) {
    const s = new THREE.Mesh(geo, curlMaterial(map, normalMap, i / SHELLS));
    s.renderOrder = i; s.raycast = () => {};
    vol.add(s);
  }
  // one colour for the whole stack (main.js sets vol.material.color)
  const shells = vol.children.map((c) => c.material);
  vol.onBeforeRender = () => { for (const m of shells) m.color.copy(vol.material.color); };
  return vol;
}

export async function loadFemaleHead() {
  const [fbx, texAt] = await Promise.all([new FBXLoader().loadAsync(BASE + 'head.fbx'), texSampler(BASE + 'head_color.jpg')]);
  fbx.updateMatrixWorld(true);
  let src; fbx.traverse((o) => { if (o.isSkinnedMesh) src = o; });
  const g = src.geometry, P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv;
  const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, bones = src.skeleton.bones;
  src.skeleton.update();

  // per-vertex linear transform (skin at the current = bind pose, then world)
  const boneM = bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, src.skeleton.boneInverses[i]));
  const vm = (i, out) => {
    out.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    let ws = 0;
    for (let k = 0; k < 4; k++) ws += SW.getComponent(i, k);
    for (let k = 0; k < 4; k++) {
      const w = SW.getComponent(i, k) / (ws || 1); if (!w) continue;
      const e = boneM[SI.getComponent(i, k)].elements, o = out.elements;
      for (let j = 0; j < 16; j++) o[j] += e[j] * w;
    }
    return out.premultiply(src.bindMatrixInverse).multiply(src.bindMatrix).premultiply(src.matrixWorld);
  };
  const VM = new Array(P.count), WP = new Float32Array(P.count * 3), tmp = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { VM[i] = vm(i, new THREE.Matrix4()); src.getVertexPosition(i, tmp).applyMatrix4(src.matrixWorld); WP.set([tmp.x, tmp.y, tmp.z], i * 3); }

  const boneIdx = (n) => bones.findIndex((b) => b.name === n);
  const bREye = boneIdx('Bip01_REye'), bLEye = boneIdx('Bip01_LEye');
  const dom = (i) => { let bk = 0, bw = 0; for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (w > bw) { bw = w; bk = SI.getComponent(i, k); } } return bk; };

  // eye centres -> normalisation into head space
  const eyeBox = { L: new THREE.Box3(), R: new THREE.Box3() };
  for (let i = 0; i < P.count; i++) { const d = dom(i); if (d === bLEye || d === bREye) eyeBox[d === bLEye ? 'L' : 'R'].expandByPoint(tmp.fromArray(WP, i * 3)); }
  const cL = eyeBox.L.getCenter(new THREE.Vector3()), cR = eyeBox.R.getCenter(new THREE.Vector3());
  const S = 0.46 / cL.distanceTo(cR);
  const mid = cL.clone().add(cR).multiplyScalar(0.5), front = Math.max(eyeBox.L.max.z, eyeBox.R.max.z);
  const toH = (v) => v.set((v.x - mid.x) * S, (v.y - mid.y) * S + 0.12, (v.z - front) * S + 0.73);

  // sort triangles (geometry is non-indexed) into parts
  const mats = Array.isArray(src.material) ? src.material : [src.material];
  const parts = { skin: [], eyeL: [], eyeR: [], mouth: [], lash: [], hair: [], vol: [] };
  const hv = new THREE.Vector3();
  const eyeR0 = cL.distanceTo(cR) * 0.55;
  for (const gr of g.groups) {
    const mname = mats[gr.materialIndex].name;
    const isHead = /head/.test(mname), isOpa = /opacity/.test(mname);
    if (!isHead && !isOpa) continue;
    for (let t = gr.start; t < gr.start + gr.count; t += 3) {
      if (WP[t * 3 + 1] < NECK_CUT || WP[(t + 1) * 3 + 1] < NECK_CUT || WP[(t + 2) * 3 + 1] < NECK_CUT) continue;
      const d = dom(t), cy = (WP[t * 3 + 1] + WP[(t + 1) * 3 + 1] + WP[(t + 2) * 3 + 1]) / 3, cz = (WP[t * 3 + 2] + WP[(t + 1) * 3 + 2] + WP[(t + 2) * 3 + 2]) / 3;
      const cx = (WP[t * 3] + WP[(t + 1) * 3] + WP[(t + 2) * 3]) / 3;
      if (isOpa) {
        const nearEye = Math.min(Math.hypot(cx - cL.x, cy - cL.y), Math.hypot(cx - cR.x, cy - cR.y)) < eyeR0 && cz > mid.z - 2;
        // the earring ring in the atlas is a separate card near the ear lobe: drop it
        if (nearEye) parts.lash.push(t); else if (Math.abs(cx) < 8.5 || cy > 156) parts.hair.push(t);
        continue;
      }
      if (d === bLEye) parts.eyeL.push(t); else if (d === bREye) parts.eyeR.push(t);
      else if (gr.count < 1000 && cy > 150.5 && cz < mid.z - 3) parts.mouth.push(t); // teeth / tongue / gums
      else {
        // the curl volume shares the head texture: dark texels outside the face oval go to their own mesh
        const u = (UV.getX(t) + UV.getX(t + 1) + UV.getX(t + 2)) / 3, v = (UV.getY(t) + UV.getY(t + 1) + UV.getY(t + 2)) / 3;
        const [r, gg, b] = texAt(u, v), lum = 0.3 * r + 0.59 * gg + 0.11 * b;
        toH(hv.set(cx, cy, cz));
        // brows stay skin; dark texels past them (temples/sideburns) are hair, or they render as glossy dark slabs
        const faceOval = hv.z > 0.2 && Math.abs(hv.x) < 0.48 && hv.y < 0.5;
        const ear = Math.abs(Math.abs(hv.x) - 0.66) < 0.14 && hv.y > -0.35 && hv.y < 0.25 && hv.z > -0.35 && hv.z < 0.25;
        if (lum < 0.3 && !faceOval && !ear) parts.vol.push(t); else parts.skin.push(t);
      }
    }
  }

  // ARKit morph subset, renamed
  const morphSrc = g.morphAttributes.position || [], dict = src.morphTargetDictionary || {};
  const morphs = [];
  for (const [n, i] of Object.entries(dict)) { const a = arkitName(n); if (a) morphs.push([a, morphSrc[i]]); }

  const n3 = new THREE.Matrix3(), d = new THREE.Vector3();
  function build(tris, withMorphs, pivot) {
    const nv = tris.length * 3, pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
    const mp = withMorphs ? morphs.map(() => new Float32Array(nv * 3)) : [];
    let k = 0;
    for (const t of tris) for (let j = 0; j < 3; j++, k++) {
      const i = t + j;
      tmp.fromArray(WP, i * 3); toH(tmp); if (pivot) tmp.sub(pivot); pos.set([tmp.x, tmp.y, tmp.z], k * 3);
      n3.getNormalMatrix(VM[i]); tmp.fromBufferAttribute(N, i).applyMatrix3(n3).normalize(); nrm.set([tmp.x, tmp.y, tmp.z], k * 3);
      uv.set([UV.getX(i), UV.getY(i)], k * 2);
      if (withMorphs) {
        n3.setFromMatrix4(VM[i]);
        morphs.forEach(([, a], m) => { d.fromBufferAttribute(a, i).applyMatrix3(n3).multiplyScalar(S); mp[m].set([d.x, d.y, d.z], k * 3); });
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (withMorphs) { geo.morphAttributes.position = mp.map((a) => new THREE.BufferAttribute(a, 3)); geo.morphTargetsRelative = true; }
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    return geo;
  }
  const morphDict = Object.fromEntries(morphs.map(([n], i) => [n, i]));

  const tl = new THREE.TextureLoader();
  const tex = (f, srgb = true) => { const t = tl.load(BASE + f); t.flipY = true; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const headMap = tex('head_color.jpg'), normalMap = tex('head_normal.jpg', false), opaMap = tex('opacity.png');

  const root = new THREE.Group(); root.name = 'femaleHead';
  const face = new THREE.Mesh(build(parts.skin, true), new THREE.MeshStandardMaterial({ map: headMap }));
  face.morphTargetDictionary = morphDict; face.updateMorphTargets(); face.morphTargetDictionary = morphDict;
  face.userData.normalMap = normalMap;
  root.add(face);

  const lashes = new THREE.Mesh(build(parts.lash, true), new THREE.MeshStandardMaterial({ map: opaMap, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 }));
  lashes.morphTargetInfluences = face.morphTargetInfluences; lashes.morphTargetDictionary = morphDict;
  face.add(lashes);

  // the source's stray hair cards read as stringy black ribbons in this lighting: kept for reference, never shown
  const hair = new THREE.Mesh(build(parts.hair, false), new THREE.MeshStandardMaterial({ map: opaMap, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 }));
  hair.visible = false; face.add(hair);

  const mouth = new THREE.Mesh(build(parts.mouth, false), new THREE.MeshStandardMaterial({ map: headMap, roughness: 0.4 }));
  face.add(mouth);
  const vol = buildCurls(build(parts.vol, false), headMap, normalMap);
  face.add(vol);

  // average cheek colour (sRGB) of the texture, so skin tones can be remapped from it
  const fg = face.geometry, fp = fg.attributes.position, fu = fg.attributes.uv, acc = [0, 0, 0]; let na = 0;
  for (let i = 0; i < fp.count; i++) {
    const x = Math.abs(fp.getX(i)), y = fp.getY(i), z = fp.getZ(i);
    if (x > 0.28 && x < 0.48 && y > -0.3 && y < -0.05 && z > 0.4) { const c = texAt(fu.getX(i), fu.getY(i)); acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; na++; }
  }
  const skinAvg = acc.map((v) => v / Math.max(1, na));
  // lips: the clearly red texels below the nose (pucker also drags the cheeks, so it made the tint mask far too big)
  const lipBox = new THREE.Box3();
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i), y = fp.getY(i), z = fp.getZ(i);
    if (z < 0.45 || Math.abs(x) > 0.35 || y > -0.2 || y < -0.65) continue;
    const c = texAt(fu.getX(i), fu.getY(i));
    if (c[0] / Math.max(1e-3, c[1]) > 1.85) lipBox.expandByPoint(tmp.fromBufferAttribute(fp, i));
  }

  const mkEye = (tris, c) => {
    const pivot = toH(c.clone()); pivot.z -= 0.115; // centre of the eyeball sits behind the visible cap
    const grp = new THREE.Group(); grp.position.copy(pivot);
    const m = new THREE.Mesh(build(tris, false, pivot), new THREE.MeshPhysicalMaterial({ map: headMap, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 }));
    grp.add(m); root.add(grp);
    return { grp, mesh: m };
  };
  // source "L" eye is the character's left = +x; eyeL/eyeR keep facecap's meaning (grp_eyeLeft at +x)
  const eL = mkEye(parts.eyeL, cL), eR = mkEye(parts.eyeR, cR);
  eL.mesh.userData.side = 1; eR.mesh.userData.side = -1;

  return { root, face, lashes, hair, mouth, vol, skinAvg, lipBox, eyeL: eL.grp, eyeR: eR.grp, eyeMeshes: [eL.mesh, eR.mesh], sideNeg: 'R', normalMap, headMap,
    counts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length / 3])), morphCount: morphs.length };
}
