// Female head: Microsoft Rocketbox "Female_Party_02" (MIT license, github.com/microsoft/Microsoft-Rocketbox),
// facial-blendshape release with ARKit-compatible shapes (Fang Ma & Matias Volonte).
// The source is a full-body skinned FBX; here we cut out the head + neck, bake it (morphs included) into the
// same "head space" as the facecap head (eyes at x ±0.23, y 0.12), and rename the ARKit shapes to facecap's
// names (eyeBlink_L, mouthSmile_R, ...) so the rest of the app drives it unchanged.
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { gunzipSync } from 'three/addons/libs/fflate.module.js';

// fetch with byte progress (onBytes(loaded, total)); the meshes ship pre-gzipped (.fbz, ~half size) since not every
// host (GitHub Pages / Shopify's CDN) compresses .fbx. If a server already decoded it, the gzip magic is gone: use as-is.
async function fetchBytes(url, onBytes) {
  const res = await fetch(url); if (!res.ok) throw new Error(url + ' ' + res.status);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !onBytes) return new Uint8Array(await res.arrayBuffer());
  const rd = res.body.getReader(), chunks = []; let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; chunks.push(value); n += value.length; onBytes(n, total); }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out;
}
async function loadFBX(base, onBytes) {
  let b; try { b = await fetchBytes(base + 'head.fbz', onBytes); } catch { b = await fetchBytes(base + 'head.fbx', onBytes); } // .fbx: only if a host can't serve the .fbz (not shipped)
  if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
  return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), base);
}

const TEXV = '?t=2'; // bump when a texture file is edited (browsers cache them hard); keep index.html preloads in sync
const DEFAULT_BASE = 'models/f004/'; // Microsoft Rocketbox Female_Adult_04 (male: models/m012/ = Male_Adult_12)
const OWN_HAIR_DEFAULT = true; // her sculpted updo is kept
const NECK_CUT = 141.6;
const BODY_CUT = 112; // source cm: her own shoulders/chest/top down to below the frame // source cm: keep everything above the collarbones

function arkitName(n) {
  const m = n.match(/AK_\d+_(\w+)$/); if (!m) return null;
  let s = m[1]; s = s[0].toLowerCase() + s.slice(1);
  return s.replace(/Left$/, '_L').replace(/Right$/, '_R');
}

async function texSampler(url) { // small CPU copy of the colour map, for classifying triangles / measuring skin
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url; await img.decode(); // (same CORS mode as TextureLoader + the preload: one download)
  const W = 256, c = document.createElement('canvas'); c.width = c.height = W;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0, W, W);
  const d = g.getImageData(0, 0, W, W).data;
  return (u, v) => { const x = Math.min(W - 1, Math.max(0, Math.floor(u * W))), y = Math.min(W - 1, Math.max(0, Math.floor((1 - v) * W))), i = (y * W + x) * 4; return [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]; };
}

export async function loadFemaleHead(BASE = DEFAULT_BASE, onProgress = () => {}, opt = {}) {
  const OWN_HAIR = opt.ownHair ?? OWN_HAIR_DEFAULT; // false: the sculpted hair volume + hair cards are split off and hidden (main.js builds a cap)
  // everything downloads in parallel; textures are awaited so the head never pops in untextured
  const tl = new THREE.TextureLoader();
  const tex = (f, srgb = true) => tl.loadAsync(BASE + f + TEXV).then((t) => { t.flipY = true; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; done(); return t; });
  let nDone = 0, fbxF = 0; const report = () => onProgress(Math.min(1, fbxF * 0.6 + nDone * 0.08));
  const done = () => { nDone++; report(); };
  const texP = Promise.all([tex('head_color.webp'), tex('head_normal.webp', false), opt.noOpacity ? null : tex('opacity.webp'), tex('body_color.webp')]); // some scans have no alpha cards (sculpted hair)
  const [fbx, texAt, [headMap, normalMap, opaMap, bodyMap]] = await Promise.all([
    loadFBX(BASE, (n, t) => { fbxF = t ? n / t : 0.5; report(); }), texSampler(BASE + 'head_color.webp' + TEXV), texP]);
  fbx.updateMatrixWorld(true);
  let src; fbx.traverse((o) => { if (o.isSkinnedMesh) src = o; });
  const g = src.geometry, P = g.attributes.position, N = g.attributes.normal, UV = g.attributes.uv;
  const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, bones = src.skeleton.bones;
  // lower her arms from the A-pose to her sides, so the bust shows real shoulders instead of arms sticking out
  for (const side of ['L', 'R']) {
    const up = src.skeleton.bones.find((b) => new RegExp(side + '_UpperArm$', 'i').test(b.name));
    const fore = src.skeleton.bones.find((b) => new RegExp(side + '_Forearm$', 'i').test(b.name));
    if (!up || !fore) continue;
    const a = up.getWorldPosition(new THREE.Vector3()), dir = fore.getWorldPosition(new THREE.Vector3()).sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(dir, new THREE.Vector3(Math.sign(dir.x) * 0.2, -1, 0.04).normalize());
    const wq = up.getWorldQuaternion(new THREE.Quaternion()), pq = up.parent.getWorldQuaternion(new THREE.Quaternion());
    up.quaternion.copy(pq.invert().multiply(q.multiply(wq))); up.updateMatrixWorld(true);
  }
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
  const parts = { skin: [], eyeL: [], eyeR: [], mouth: [], lash: [], hair: [], vol: [], body: [] };
  const hv = new THREE.Vector3();
  const eyeR0 = cL.distanceTo(cR) * 0.55;
  for (const gr of g.groups) {
    const mname = mats[gr.materialIndex].name;
    const isHead = /head/.test(mname), isOpa = /opacity/.test(mname), isBody = /body/.test(mname);
    if (!isHead && !isOpa && !isBody) continue;
    const cut = isOpa ? NECK_CUT : BODY_CUT;
    for (let t = gr.start; t < gr.start + gr.count; t += 3) {
      if (WP[t * 3 + 1] < cut || WP[(t + 1) * 3 + 1] < cut || WP[(t + 2) * 3 + 1] < cut) continue;
      if (isBody) {
        // her hoop earrings are modelled in the body atlas (plus crossed alpha cards in the hair atlas): both read as a doubled
        // ring, so they are dropped and main.js hangs one real hoop from each lobe
        let hoop = true;
        for (let j = 0; j < 3 && hoop; j++) {
          toH(hv.fromArray(WP, (t + j) * 3));
          hoop = Math.abs(hv.x) > 0.4 && hv.y > -0.75 && hv.y < 0.1 && hv.z > -0.35 && hv.z < 0.45;
        }
        if (hoop) continue;
        parts.body.push(t); continue;
      }
      const d = dom(t), cy = (WP[t * 3 + 1] + WP[(t + 1) * 3 + 1] + WP[(t + 2) * 3 + 1]) / 3, cz = (WP[t * 3 + 2] + WP[(t + 1) * 3 + 2] + WP[(t + 2) * 3 + 2]) / 3;
      const cx = (WP[t * 3] + WP[(t + 1) * 3] + WP[(t + 2) * 3]) / 3;
      if (isOpa) {
        const nearEye = Math.min(Math.hypot(cx - cL.x, cy - cL.y), Math.hypot(cx - cR.x, cy - cR.y)) < eyeR0 && cz > mid.z - 2;
        // the earring ring in the atlas is a separate card near the ear lobe: drop it
        // her hoop earrings are crossed alpha cards hanging under the lobes (they read as a doubled ring): dropped, main.js adds one real hoop per ear
        // only cards that sit wholly in the small box under the lobe go: a centroid test also caught big hair cards and holed the back of her head
        toH(hv.set(cx, cy, cz));
        if (Math.abs(hv.x) > 0.4 && hv.y < -0.05 && hv.y > -0.9 && hv.z > -0.35 && hv.z < 0.4) continue;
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
        // near the ears only the really dark texels are hair (they form flaps that stick out once the volume is gone)
        // a stray skin-textured triangle floats behind the skull (it spiked the hair cap out): drop it
        // (only for the old cap rigs: on a scan that keeps its own sculpted hair this is the back of the skull, and dropping it left a hole behind her bun)
        if (!OWN_HAIR && hv.z < -0.45 && hv.y > -0.3) continue;
        // the nape's painted hairline lies on the neck surface: keep it as skin (dropping it left stair-step holes); main.js repaints it
        const nape = hv.y < -0.25 && Math.hypot(hv.x, hv.z + 0.05) < 0.47;
        // the source has no +x ear (the curls covered it): only a stray pink flap is left there, so drop it; the hair cap covers that side
        // cap rig: everything fully above the new hairline goes (the cap is the scalp there); straddling triangles stay under its edge
        if (!OWN_HAIR && opt.dropTri && !ear && opt.dropTri([0, 1, 2].map((j) => toH(new THREE.Vector3().fromArray(WP, (t + j) * 3))))) { parts.vol.push(t); continue; }
        // buzz-cut rig: skin-textured bits of the hair volume stick out past the skull (flaps over the brow/ears): split them off too
        if (!OWN_HAIR && opt.skull && hv.y > 0.2 && !faceOval && !ear && tmp.copy(hv).sub(opt.skull.C).divide(opt.skull.R).length() > 1.03) { parts.vol.push(t); continue; }
        if (!OWN_HAIR && lum < 0.3 && !faceOval && (!ear || lum < 0.2) && !nape) parts.vol.push(t); else parts.skin.push(t);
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


  const root = new THREE.Group(); root.name = 'femaleHead';
  const face = new THREE.Mesh(build(parts.skin, true), new THREE.MeshStandardMaterial({ map: headMap }));
  face.morphTargetDictionary = morphDict; face.updateMorphTargets(); face.morphTargetDictionary = morphDict;
  face.userData.normalMap = normalMap;
  root.add(face);

  // parts with no triangles (e.g. a scan without lash/hair cards) are not built: empty geometry trips computeBoundingBox (NaN)
  const mk = (tris, f) => (tris.length ? f() : null);
  const lashes = mk(parts.lash, () => new THREE.Mesh(build(parts.lash, true), new THREE.MeshStandardMaterial({ map: opaMap, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 })));
  if (lashes) { lashes.morphTargetInfluences = face.morphTargetInfluences; lashes.morphTargetDictionary = morphDict; face.add(lashes); }

  // the source's stray hair cards read as stringy black ribbons in this lighting: kept for reference, never shown
  const hair = mk(parts.hair, () => new THREE.Mesh(build(parts.hair, false), new THREE.MeshStandardMaterial({ map: opaMap, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7 })));
  if (hair) { hair.visible = OWN_HAIR; face.add(hair); }

  // her own neck/shoulders/top. Skin texels follow the chosen tone (main.js sets uTint); clothing keeps its colour
  const bodyMat = new THREE.MeshStandardMaterial({ map: bodyMap, roughness: 0.75, side: THREE.DoubleSide }); // double-sided: seams show cloth, not background
  bodyMat.userData.u = { uTint: { value: new THREE.Color(1, 1, 1) }, uSkinRef: { value: new THREE.Vector3() } };
  bodyMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, bodyMat.userData.u);
    sh.fragmentShader = 'uniform vec3 uTint; uniform vec3 uSkinRef;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 sc = sampledDiffuseColor.rgb; vec3 a = sc / max(dot(sc, vec3(0.333)), 0.002), b = uSkinRef / max(dot(uSkinRef, vec3(0.333)), 0.002);
        float skin = 1.0 - smoothstep(0.12, 0.3, distance(a, b));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uTint, skin); }`);
  };
  const body = new THREE.Mesh(build(parts.body, false), bodyMat); body.raycast = () => {};

  const mouth = mk(parts.mouth, () => new THREE.Mesh(build(parts.mouth, false), new THREE.MeshStandardMaterial({ map: headMap, roughness: 0.4 })));
  if (mouth) face.add(mouth);
  // the scan's afro volume (it doubles as her cranium): kept for measuring, never shown; main.js builds a sleek cap + bun
  const vol = mk(parts.vol, () => new THREE.Mesh(build(parts.vol, false), new THREE.MeshStandardMaterial({ map: headMap })));
  if (vol) { vol.visible = false; vol.raycast = () => {}; face.add(vol); }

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

  return { ownHair: OWN_HAIR, body: parts.body.length ? body : null, root, face, lashes, hair, mouth, vol, skinAvg, lipBox, eyeL: eL.grp, eyeR: eR.grp, eyeMeshes: [eL.mesh, eR.mesh], sideNeg: 'R', normalMap, headMap,
    counts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length / 3])), morphCount: morphs.length };
}
