// BlemInk AR Patch Booth: live face tracking (MediaPipe Face Landmarker, on-device), zits anchored to the face,
// drag-on patches anchored barycentrically to the landmark mesh, 3-shot photo strip, email-gated coupon, optional UGC submit.
import { FaceLandmarker, FilesetResolver } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs';

const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// ---------------------------------------------------------------- config (window.BLEM_BOOTH_CONFIG, then URL params win)
const C = Object.assign({
  couponCode: 'BOOTH20', couponText: '20% OFF',
  shopUrl: 'https://blemink.com', redirect: '/collections/all',
  emailEndpoint: '',   // POST multipart {email, consent, source}; empty = only the blem:email event (parent page / Klaviyo hookup takes it)
  ugcEndpoint: '',     // POST multipart {image, email, adult, rights, pack}; empty = the "get featured" option is hidden
  parentOrigin: '*',   // postMessage target origin for events (set to https://blemink.com in production: the email rides on blem:email)
  fine: 'One use per customer. Exclusions may apply.',
}, window.BLEM_BOOTH_CONFIG || {});
const qs = new URLSearchParams(location.search);
for (const k of Object.keys(C)) if (qs.has(k)) C[k] = qs.get(k);
window.BLEM_BOOTH_CONFIG = C;
const DEBUG = qs.has('debug');
const emit = (type, detail = {}) => {
  dispatchEvent(new CustomEvent(type, { detail }));
  if (parent !== window) try { parent.postMessage({ type, ...detail }, C.parentOrigin || '*'); } catch {}
};

// ---------------------------------------------------------------- packs (same as the slap game)
const PACKS = {
  street: ['spade', 'crown', 'boombox', 'dice', 'xxface', 'yinyang', 'peace', 'anarchy', 'dollar', 'eightball'],
  goth: ['fangs', 'voodoo', 'spider', 'snake', 'eye', 'moon', 'cross', 'cat', 'webheart', 'skull'].map((n) => 'goth/' + n),
  trad: ['rose', 'swallow', 'panther', 'diamond', 'flame', 'anchor', 'butterfly', 'nstar', 'cherries', 'sun'].map((n) => 'trad/' + n),
};
const PACK_ORDER = ['street', 'goth', 'trad'];
const PACK_INK = {
  street: { cols: ['#c6f000', '#0099ff', '#c6f000'], pk: '#c6f000', pk2: '#0099ff' },
  goth: { cols: ['#e0142f', '#8a2be2', '#e0142f'], pk: '#ff3a52', pk2: '#8a2be2' },
  trad: { cols: ['#19b3a6', '#f0b429', '#e2442f'], pk: '#f0b429', pk2: '#19b3a6' },
};
const IMG = {};
const patchImg = (n) => IMG[n] ||= Object.assign(new Image(), { src: `patches/${n}.png` });
for (const k of PACK_ORDER) PACKS[k].forEach(patchImg);
// stuck on the face a patch is clear film: key the white sticker fill out so only the ink shows
const CLEAR = {};
function clearPatch(n) {
  if (CLEAR[n]) return CLEAR[n];
  const img = patchImg(n); if (!img.complete || !img.naturalWidth) return null;
  const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const c = cv.getContext('2d'); c.drawImage(img, 0, 0);
  const id = c.getImageData(0, 0, cv.width, cv.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = Math.min(1, (1 - Math.min(d[i], d[i + 1], d[i + 2]) / 255) * 1.15);
    d[i] = d[i + 1] = d[i + 2] = 8; d[i + 3] = d[i + 3] * k;
  }
  c.putImageData(id, 0, 0);
  return (CLEAR[n] = cv);
}
const logoImg = Object.assign(new Image(), { src: 'brand/blemink-logo.png' });

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const stage = $('stage'), sctx = stage.getContext('2d');
const video = $('video');

// ---------------------------------------------------------------- audio (from the slap game)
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
function sfxBeep(hi = false) {
  if (muted) return; const a = ac(), t = a.currentTime, o = a.createOscillator(), g = a.createGain();
  o.type = 'triangle'; o.frequency.value = hi ? 1320 : 880;
  o.connect(g).connect(a.destination); env(g, t, 0.25, hi ? 0.3 : 0.15); o.start(t); o.stop(t + 0.35);
}
function sfxShutter() {
  if (muted) return; const a = ac(), t = a.currentTime;
  for (const [dt, f] of [[0, 3200], [0.07, 2200]]) {
    const n = noise(), hp = a.createBiquadFilter(), g = a.createGain();
    hp.type = 'highpass'; hp.frequency.value = f;
    n.connect(hp).connect(g).connect(a.destination); env(g, t + dt, 0.6, 0.06); n.start(t + dt); n.stop(t + dt + 0.1);
  }
}
$('muteBtn').onclick = () => { muted = !muted; $('muteBtn').textContent = muted ? '🔇' : '🔊'; };

// ---------------------------------------------------------------- spatter backdrop (from the slap game)
const spat = $('spat');
let spatSeed = 1, pack = 'street';
function srand() { spatSeed = (spatSeed * 16807) % 2147483647; return (spatSeed - 1) / 2147483646; }
function splat(ctx, x, y, r, col) {
  ctx.fillStyle = col; ctx.beginPath();
  const N = 28, ph = srand() * 6;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rr = r * (0.78 + 0.22 * Math.sin(a * 3 + ph) * Math.sin(a * 5 - ph) + 0.12 * srand());
    i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.fill();
  const n = 9 + Math.floor(srand() * 9);
  for (let i = 0; i < n; i++) {
    const a = srand() * Math.PI * 2, d = r * (1.0 + srand() * 1.8), s = r * (0.05 + srand() * 0.13);
    const ex = x + Math.cos(a) * d, ey = y + Math.sin(a) * d;
    ctx.beginPath(); ctx.ellipse(ex, ey, s * (1.6 + srand() * 2), s, a, 0, Math.PI * 2); ctx.fill();
    if (srand() < 0.55) {
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a - 0.06) * r * 0.7, y + Math.sin(a - 0.06) * r * 0.7);
      ctx.lineTo(ex, ey); ctx.lineTo(x + Math.cos(a + 0.06) * r * 0.7, y + Math.sin(a + 0.06) * r * 0.7); ctx.fill();
    }
  }
  for (let i = 0; i < 26; i++) {
    const a = srand() * Math.PI * 2, d = r * (1.2 + srand() * 2.8), s = 1 + srand() * r * 0.05;
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, s, 0, Math.PI * 2); ctx.fill();
  }
}
function drawSpatterOn(ctx, W, H, seedBase = 7) {
  const P = PACK_INK[pack]; spatSeed = seedBase + PACK_ORDER.indexOf(pack) * 101;
  const m = Math.min(W, H);
  const spots = [[0.08, 0.2], [0.92, 0.16], [0.05, 0.82], [0.95, 0.86], [0.28, 0.06], [0.74, 0.95], [0.18, 0.55], [0.84, 0.5], [0.55, 0.03]];
  spots.forEach(([u, v], i) => splat(ctx, u * W + (srand() - 0.5) * 60, v * H + (srand() - 0.5) * 60, m * (0.035 + srand() * 0.05), P.cols[i % P.cols.length]));
}
function drawSpatter() {
  const dpr = Math.min(devicePixelRatio, 2), W = innerWidth, H = innerHeight;
  spat.width = W * dpr; spat.height = H * dpr;
  const ctx = spat.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawSpatterOn(ctx, W, H);
  const P = PACK_INK[pack], root = document.documentElement.style; root.setProperty('--pk', P.pk); root.setProperty('--pk2', P.pk2);
}

// ---------------------------------------------------------------- rails + packs
const railL = $('railL'), railR = $('railR');
function fillRails() {
  railL.innerHTML = railR.innerHTML = '';
  PACKS[pack].forEach((n, i) => {
    const d = document.createElement('div'); d.className = 'patch'; d.dataset.name = n;
    d.innerHTML = `<img src="patches/${n}.png" alt="${n.split('/').pop()} patch" draggable="false">`;
    (i < 5 ? railL : railR).appendChild(d);
  });
}
function setPack(k) {
  if (k === pack) return;
  pack = k; fillRails();
  document.querySelectorAll('#packs .btn').forEach((x) => x.classList.toggle('on', x.dataset.pack === k));
  spat.classList.add('swap'); setTimeout(() => { drawSpatter(); spat.classList.remove('swap'); }, 300);
}
for (const b of document.querySelectorAll('#packs .btn')) b.onclick = () => { setPack(b.dataset.pack); sfxBoop(); };
fillRails(); drawSpatter();

// ---------------------------------------------------------------- face landmarker
let landmarker = null, lmMode = 'VIDEO', lmLoading = null;
function loadLandmarker() {
  return lmLoading ||= (async () => {
    const files = await FilesetResolver.forVisionTasks(WASM);
    const opts = (delegate) => ({ baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numFaces: 1,
      minFaceDetectionConfidence: 0.4, minFacePresenceConfidence: 0.4, minTrackingConfidence: 0.4 });
    try { landmarker = await FaceLandmarker.createFromOptions(files, opts('GPU')); }
    catch (e) { console.warn('GPU delegate failed, using CPU', e); landmarker = await FaceLandmarker.createFromOptions(files, opts('CPU')); }
    lmMode = 'VIDEO';
    return landmarker;
  })();
}
async function setMode(m) { if (lmMode !== m) { await landmarker.setOptions({ runningMode: m }); lmMode = m; } }
loadLandmarker().catch((e) => console.error(e)); // warm up while the start screen shows

// mesh triangles: every 3-cycle of the tesselation edges (the canonical face mesh)
let TRIS = null;
function buildTris() {
  const adj = Array.from({ length: 478 }, () => new Set());
  for (const { start: a, end: b } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) { adj[a].add(b); adj[b].add(a); }
  const tris = [];
  for (let a = 0; a < 468; a++) for (const b of adj[a]) if (b > a) for (const c of adj[b]) if (c > b && adj[a].has(c)) tris.push([a, b, c]);
  TRIS = tris;
}

// zit sites (canonical mesh indices): cheeks, chin, mid-forehead. Kept off eyes, brows, nose, mouth and the hairline.
const ZIT_SITES = {
  cheekA: [50, 205, 187, 207, 147, 123, 213, 192],
  cheekB: [280, 425, 411, 427, 376, 352, 433, 416],
  chin: [199, 175, 200, 201, 421, 208, 428, 32, 262, 171, 396],
  forehead: [151, 9, 108, 337, 69, 299, 104, 333],
};
const EYE_A = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const EYE_B = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const KEEP_OFF = [ // [landmarks, clearance in face units]
  [[1, 2, 4, 5, 6, 195, 197, 98, 327, 48, 278, 64, 294], 0.32],               // nose
  [[61, 291, 0, 17, 13, 14, 40, 270, 91, 321, 37, 267, 84, 314], 0.3],        // mouth
  [[70, 63, 105, 66, 107, 300, 293, 334, 296, 336], 0.22],                     // brows
];
const avg = (ids) => { let x = 0, y = 0; for (const i of ids) { x += P[i].x; y += P[i].y; } return { x: x / ids.length, y: y / ids.length }; };
function zitSpotOk(p) {
  const u = frame.u;
  for (const e of [avg(EYE_A), avg(EYE_B)]) if (Math.hypot(e.x - p.x, e.y - p.y) < 0.62 * u) return false;
  return KEEP_OFF.every(([ids, r]) => ids.every((i) => Math.hypot(P[i].x - p.x, P[i].y - p.y) > r * u));
}

// ---------------------------------------------------------------- source + layout
let mode = null;          // 'camera' | 'photo'
let srcEl = null, sw = 0, sh = 0, mirror = false;
let fit = { s: 1, ox: 0, oy: 0 };
let dpr = 1;
let norm = null;          // smoothed normalized landmarks [{x,y,z}]
let P = null;             // landmarks in screen px (CSS), with z scaled to px
let frame = null;         // { c, ex, ey, u, sx, roll }
let lastSeen = 0, stream = null;

function freeRect() {
  // where the face should sit in photo mode: between the header and the dock
  const W = innerWidth, H = innerHeight, phone = W <= 760 || W / H <= 1;
  if (!phone) return { x: 110, y: 70, w: W - 220, h: H - 150 };
  const dock = 2 * Math.min(W * 0.15, 58) + 140;
  return { x: 0, y: 56, w: W, h: H - 56 - dock };
}
function layout() {
  dpr = Math.min(devicePixelRatio || 1, 2);
  stage.width = Math.round(innerWidth * dpr); stage.height = Math.round(innerHeight * dpr);
  if (!sw) return;
  if (mode === 'camera') { // cover the screen
    const s = Math.max(innerWidth / sw, innerHeight / sh);
    fit = { s, ox: (innerWidth - sw * s) / 2, oy: (innerHeight - sh * s) / 2 };
  } else { // photo: frame the face in the free area (at least contain the whole photo)
    const r = freeRect();
    let s = Math.min(r.w / sw, r.h / sh), cx = sw / 2, cy = sh / 2;
    if (norm) {
      let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
      for (const p of norm) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const fw = (x1 - x0) * sw, fh = (y1 - y0) * sh;
      s = Math.max(s, Math.min(r.w * 0.62 / fw, r.h * 0.55 / fh));
      cx = (x0 + x1) / 2 * sw; cy = (y0 + y1) / 2 * sh;
    }
    let ox = r.x + r.w / 2 - cx * s, oy = r.y + r.h / 2 - cy * s;
    // don't pull the photo's edge into the free area when it's big enough to fill it
    if (sw * s >= r.w) ox = Math.min(r.x, Math.max(r.x + r.w - sw * s, ox)); else ox = r.x + (r.w - sw * s) / 2;
    if (sh * s >= r.h) oy = Math.min(r.y, Math.max(r.y + r.h - sh * s, oy)); else oy = r.y + (r.h - sh * s) / 2;
    fit = { s, ox, oy };
  }
  if (norm) project();
}
addEventListener('resize', () => { layout(); drawSpatter(); });

function project() {
  const { s, ox, oy } = fit;
  P = norm.map((p) => ({ x: ox + (mirror ? 1 - p.x : p.x) * sw * s, y: oy + p.y * sh * s, z: p.z * sw * s }));
  // face frame: roll from the outer eye corners, size from their 3D distance (so turning your head doesn't shrink patches)
  const a = P[33], b = P[263];
  let ex = { x: (b.x - a.x) / 2, y: (b.y - a.y) / 2 };
  const u = 0.5 * Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  // keep the frame right-handed with +y toward the chin (mirroring flips the eye order)
  const ch = P[152];
  if (ex.x * (ch.y - c.y) - ex.y * (ch.x - c.x) < 0) ex = { x: -ex.x, y: -ex.y };
  const roll = Math.atan2(ex.y, ex.x);
  const sx = Math.min(1, Math.hypot(ex.x, ex.y) / u);
  frame = { c, u, roll, sx, ey: { x: -Math.sin(roll) * u, y: Math.cos(roll) * u } };
}

// barycentric anchor <-> screen
function anchorAt(x, y) {
  let best = null;
  for (let i = 0; i < TRIS.length; i++) {
    const [ia, ib, ic] = TRIS[i], A = P[ia], B = P[ib], Cc = P[ic];
    const d = (B.y - Cc.y) * (A.x - Cc.x) + (Cc.x - B.x) * (A.y - Cc.y);
    if (Math.abs(d) < 1e-6) continue;
    const l1 = ((B.y - Cc.y) * (x - Cc.x) + (Cc.x - B.x) * (y - Cc.y)) / d;
    const l2 = ((Cc.y - A.y) * (x - Cc.x) + (A.x - Cc.x) * (y - Cc.y)) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
    const z = A.z * l1 + B.z * l2 + Cc.z * l3; // nearest surface wins where the mesh folds over itself
    if (!best || z < best.z) best = { t: i, w: [l1, l2, l3], z };
  }
  return best && { t: best.t, w: best.w };
}
function anchorPos(an) {
  const [ia, ib, ic] = TRIS[an.t], [l1, l2, l3] = an.w;
  return { x: P[ia].x * l1 + P[ib].x * l2 + P[ic].x * l3, y: P[ia].y * l1 + P[ib].y * l2 + P[ic].y * l3 };
}
function anchorAtVertex(v) { // a point inside a triangle that touches vertex v, biased toward v
  const opts = TRIS.map((t, i) => [t, i]).filter(([t]) => t.includes(v));
  if (!opts.length) return null;
  const [t, i] = opts[Math.floor(Math.random() * opts.length)];
  const k = rand(0.55, 0.85), r = (1 - k) * rand(0.3, 0.7);
  const w = t.map((x) => (x === v ? k : 0));
  const others = [0, 1, 2].filter((j) => t[j] !== v); w[others[0]] = r; w[others[1]] = 1 - k - r;
  return { t: i, w };
}

// ---------------------------------------------------------------- game state: zits + patches
let zits = [], patches = [], zitT = 0, cleared = false;
const MAX_PATCHES = 14;
const PATCH_SIZE = 0.72; // in face units (half the outer-eye-corner distance)
const setZitN = () => { $('zitN').textContent = zits.filter((z) => z.on).length; };
function spawnZits(n = 6) {
  clearTimeout(zitT); zits = []; cleared = false; $('snap').classList.remove('ready');
  if (!P) return;
  const plan = ['cheekA', 'cheekB', 'cheekA', 'cheekB', 'chin', 'forehead', 'forehead', 'chin'].slice(0, n);
  for (const region of plan) {
    for (let tries = 0; tries < 30; tries++) {
      const list = ZIT_SITES[region], an = anchorAtVertex(list[Math.floor(Math.random() * list.length)]);
      if (!an) continue;
      const p = anchorPos(an);
      if (!zitSpotOk(p)) continue;
      if (zits.some((z) => { const q = anchorPos(z.an); return Math.hypot(q.x - p.x, q.y - p.y) < frame.u * 0.42; })) continue;
      if (patches.some((pt) => { const q = anchorPos(pt.an); return Math.hypot(q.x - p.x, q.y - p.y) < frame.u * PATCH_SIZE * 0.5; })) continue;
      zits.push({ an, on: false, t0: 0, r: rand(0.09, 0.12), ph: Math.random() * 6 }); break;
    }
  }
  setZitN();
  // pop them on one at a time, quick ("doot, doot")
  const batch = zits.slice();
  const next = (i) => { const z = batch[i]; if (!z) return;
    if (zits.includes(z)) { z.on = true; z.t0 = performance.now(); setZitN(); sfxDoot(i); }
    zitT = setTimeout(() => next(i + 1), 150); };
  zitT = setTimeout(() => next(0), 250);
}
function coverCheck(pt) {
  const p = anchorPos(pt.an), R = frame.u * PATCH_SIZE * 0.5;
  let hit = 0;
  for (const z of zits.slice()) {
    if (!z.on) continue;
    const q = anchorPos(z.an);
    if (Math.hypot(q.x - p.x, q.y - p.y) < R * 0.95) { zits.splice(zits.indexOf(z), 1); hit++; }
  }
  if (hit) { setZitN(); sfxPop(); burst(p.x, p.y, ['COVERED!', 'GONE!', 'BLEM!', 'INKED!'][Math.floor(Math.random() * 4)]); }
  if (hit && !zits.length && !cleared) roundClear();
}
function roundClear() {
  cleared = true;
  emit('blem:booth_clear', { patches: patches.length, pack, mode });
  const w = $('win'); w.classList.remove('show'); void w.offsetWidth; w.classList.add('show');
  confetti(); $('snap').classList.add('ready');
  toast('CLEAR! NOW SNAP YOUR STRIP 📸', 3200);
}

// ---------------------------------------------------------------- render loop
let lastVideoTime = -1;
function track(now) {
  if (mode !== 'camera' || !landmarker || video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  let res; try { res = landmarker.detectForVideo(video, now); } catch { return; }
  const lm = res.faceLandmarks?.[0];
  if (!lm) return;
  if (!norm) norm = lm.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  else {
    // smooth more when still, follow fast when moving (simple adaptive EMA)
    const mv = Math.hypot(lm[1].x - norm[1].x, lm[1].y - norm[1].y);
    const a = Math.min(1, 0.45 + mv * 40);
    for (let i = 0; i < lm.length; i++) { const n = norm[i], p = lm[i]; n.x += (p.x - n.x) * a; n.y += (p.y - n.y) * a; n.z += (p.z - n.z) * a; }
  }
  lastSeen = now; project();
  if (!zits.length && !cleared && !zitsSpawnedOnce) { zitsSpawnedOnce = true; spawnZits(); }
}
let zitsSpawnedOnce = false;

function drawZit(ctx, z, now) {
  const p = anchorPos(z.an), u = frame.u;
  const age = Math.min(1, (now - z.t0) / 220), pop = age < 1 ? 1 + 0.5 * Math.sin(age * Math.PI) * (1 - age) : 1;
  const r = z.r * u * pop * (age < 1 ? 0.3 + 0.7 * age : 1);
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(frame.roll); ctx.scale(frame.sx, 1);
  // inflamed halo, bump, whitehead, glint
  let g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 2.1);
  g.addColorStop(0, 'rgba(210,40,50,.55)'); g.addColorStop(0.5, 'rgba(200,40,50,.25)'); g.addColorStop(1, 'rgba(200,40,50,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2); ctx.fill();
  g = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.05, 0, 0, r);
  g.addColorStop(0, '#ff8a7a'); g.addColorStop(0.6, '#e2414b'); g.addColorStop(1, 'rgba(170,30,45,.9)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  g = ctx.createRadialGradient(-r * 0.1, -r * 0.15, 0, 0, 0, r * 0.45);
  g.addColorStop(0, '#fffbe6'); g.addColorStop(0.6, '#ffe7a0'); g.addColorStop(1, 'rgba(255,220,140,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, -r * 0.05, r * 0.45, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.4, r * 0.14, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawPatch(ctx, pt, now) {
  const img = clearPatch(pt.name); if (!img) return;
  const p = anchorPos(pt.an), u = frame.u;
  const k = Math.min(1, (now - pt.t0) / 260), sc = k < 1 ? 1.35 - 0.35 * k + 0.12 * Math.sin(k * Math.PI) : 1;
  const S = u * PATCH_SIZE * sc;
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(frame.roll); ctx.scale(frame.sx, 1); ctx.rotate(pt.tilt);
  ctx.shadowColor = 'rgba(0,0,0,.22)'; ctx.shadowBlur = S * 0.03; ctx.shadowOffsetY = S * 0.015;
  ctx.drawImage(img, -S / 2, -S / 2, S, S);
  ctx.restore();
}
function render(now) {
  requestAnimationFrame(render);
  track(now);
  const ctx = sctx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, stage.width, stage.height);
  if (!srcEl || !sw) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { s, ox, oy } = fit;
  ctx.save();
  if (mirror) { ctx.translate(ox + sw * s, oy); ctx.scale(-1, 1); } else ctx.translate(ox, oy);
  ctx.drawImage(srcEl, 0, 0, sw * s, sh * s);
  ctx.restore();
  const seen = P && (mode === 'photo' || now - lastSeen < 600);
  $('hint').classList.toggle('show', !!(document.body.classList.contains('live') && !seen && !document.body.classList.contains('shooting')));
  if (!seen) { $('hint').textContent = mode === 'camera' ? 'CENTER YOUR FACE IN THE FRAME' : 'NO FACE FOUND'; return; }
  for (const z of zits) if (z.on) drawZit(ctx, z, now);
  for (const pt of patches) drawPatch(ctx, pt, now);
  if (DEBUG) {
    ctx.font = '8px system-ui'; ctx.fillStyle = '#0f0';
    P.forEach((p, i) => { if (i < 468) { ctx.fillRect(p.x - 1, p.y - 1, 2, 2); if (i % 3 === 0) ctx.fillText(i, p.x + 2, p.y); } });
  }
}
requestAnimationFrame(render);

// ---------------------------------------------------------------- dragging patches
const ghost = $('ghost');
let drag = null;
function ghostSize() { return frame && P ? Math.max(40, frame.u * PATCH_SIZE * 1.05) : 58; }
function hitPatch(x, y) {
  if (!P) return -1;
  for (let i = patches.length - 1; i >= 0; i--) {
    const p = anchorPos(patches[i].an);
    if (Math.hypot(p.x - x, p.y - y) < frame.u * PATCH_SIZE * 0.5) return i;
  }
  return -1;
}
document.addEventListener('pointerdown', (e) => {
  if (!document.body.classList.contains('live') || document.body.classList.contains('shooting')) return;
  ac().resume?.();
  const el = e.target.closest?.('.patch');
  let name = null;
  if (el) { name = el.dataset.name; el.classList.add('picked'); }
  else if (e.target === stage) { const i = hitPatch(e.clientX, e.clientY); if (i >= 0) { name = patches[i].name; patches.splice(i, 1); } }
  if (!name) return;
  e.preventDefault();
  drag = { name, el };
  const gs = ghostSize();
  Object.assign(ghost.style, { display: 'block', width: gs + 'px', height: gs + 'px', left: e.clientX + 'px', top: e.clientY + 'px', opacity: 1 });
  ghost.src = `patches/${name}.png`;
});
document.addEventListener('pointermove', (e) => { if (drag) { ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px'; } });
function endDrag(e) {
  if (!drag) return;
  const d = drag; drag = null; d.el?.classList.remove('picked'); ghost.style.display = 'none';
  if (!e || e.type === 'pointercancel' || !P || !TRIS) return;
  const an = anchorAt(e.clientX, e.clientY);
  if (!an) { sfxBoop(); toast('DROP IT ON YOUR FACE', 1400); return; }
  if (patches.length >= MAX_PATCHES) { toast('FACE IS FULL. PEEL SOME OFF', 1600); return; }
  const pt = { name: d.name, an, tilt: rand(-0.1, 0.1), t0: performance.now() };
  patches.push(pt); sfxSlap(0.55); navigator.vibrate?.(15);
  coverCheck(pt);
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);
$('peelBtn').onclick = () => { patches = []; sfxBoop(); };
$('zitBtn').onclick = () => { if (P) spawnZits(); };

// ---------------------------------------------------------------- fx
function burst(x, y, text) {
  const w = document.createElement('div'); w.className = 'burst'; w.style.left = x + 'px'; w.style.top = y + 'px'; w.style.setProperty('--r', rand(-10, 10) + 'deg');
  w.innerHTML = '<span>' + text + '</span>'; document.body.appendChild(w); setTimeout(() => w.remove(), 760);
}
function confetti() {
  const cols = ['#ff3da8', '#ffc531', '#3fe0ff', PACK_INK[pack].pk, '#fff'];
  for (let i = 0; i < 46; i++) {
    const c = document.createElement('div'); c.className = 'confetti';
    c.style.left = rand(0, 100) + 'vw'; c.style.background = cols[i % cols.length];
    c.style.setProperty('--x', rand(-120, 120) + 'px'); c.style.setProperty('--d', rand(1.6, 2.8) + 's');
    c.style.animationDelay = rand(0, 0.5) + 's';
    document.body.appendChild(c); setTimeout(() => c.remove(), 3600);
  }
}
let toastT = 0;
function toast(text, ms = 1800) { const t = $('toast'); t.textContent = text; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- start: camera or uploaded selfie
const msg = (t) => { $('msg').textContent = t; };
$('startOff').textContent = C.couponText;
document.querySelectorAll('.off').forEach((x) => (x.textContent = C.couponText));

async function ensureModel() {
  msg('Loading the face tracker…');
  try { await loadLandmarker(); } catch (e) { console.error(e); msg('The face tracker could not load. Check your connection and try again.'); throw e; }
  if (!TRIS) buildTris();
  msg('');
}
function goLive() {
  $('start').classList.add('gone'); document.body.classList.add('live');
  layout();
  emit('blem:booth_start', { mode });
}
async function startCamera() {
  ac().resume?.();
  if (!navigator.mediaDevices?.getUserMedia) {
    msg('Your browser can\'t open the camera here. Upload a selfie instead 👇'); $('goUpload').focus(); return;
  }
  $('goCam').disabled = true; msg('Waiting for camera permission…');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    console.warn(e); $('goCam').disabled = false;
    msg(e.name === 'NotAllowedError' || e.name === 'SecurityError'
      ? 'No camera access. That\'s OK: upload a selfie instead 👇 (or allow the camera in your browser settings and tap start again).'
      : e.name === 'NotFoundError' ? 'No camera found on this device. Upload a selfie instead 👇'
      : 'The camera didn\'t start. Upload a selfie instead 👇');
    return;
  }
  video.srcObject = stream;
  try { await video.play(); } catch {}
  try { await ensureModel(); } catch { $('goCam').disabled = false; return; }
  await setMode('VIDEO');
  if (!video.videoWidth) await new Promise((r) => video.addEventListener('loadedmetadata', r, { once: true }));
  mode = 'camera'; srcEl = video; sw = video.videoWidth; sh = video.videoHeight; mirror = true;
  $('goCam').disabled = false;
  goLive();
}
async function startPhoto(file) {
  ac().resume?.();
  if (!file) return;
  msg('Reading your photo…');
  const url = URL.createObjectURL(file);
  const img = new Image(); img.src = url;
  try { await img.decode(); } catch { msg('That file isn\'t an image we can read. Try a JPG or PNG.'); return; }
  // downscale big phone photos (keeps the canvas + landmarker fast); EXIF rotation is applied by the browser
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
  try { await ensureModel(); } catch { return; }
  await setMode('IMAGE');
  const res = landmarker.detect(cv);
  const lm = res.faceLandmarks?.[0];
  if (!lm) { msg('We couldn\'t find a face in that photo. Try a clear, front-facing selfie.'); return; }
  stream?.getTracks().forEach((t) => t.stop()); stream = null;
  mode = 'photo'; srcEl = cv; sw = cv.width; sh = cv.height; mirror = false;
  norm = lm.map((p) => ({ x: p.x, y: p.y, z: p.z })); lastSeen = performance.now();
  layout(); goLive();
  zitsSpawnedOnce = true; spawnZits();
}
$('goCam').onclick = startCamera;
$('goUpload').onclick = () => $('upload').click();
$('upload').onchange = (e) => { startPhoto(e.target.files[0]); e.target.value = ''; };
addEventListener('pagehide', () => stream?.getTracks().forEach((t) => t.stop()));

// ---------------------------------------------------------------- photobooth: 3-2-1, three shots, branded strip
const SHOT_W = 640, SHOT_H = 480;
function grabShot() {
  // crop around the face from what's on screen (video + zits + patches), 4:3
  const cv = document.createElement('canvas'); cv.width = SHOT_W; cv.height = SHOT_H;
  const ctx = cv.getContext('2d');
  let cx = innerWidth / 2, cy = innerHeight / 2, h = innerHeight * 0.7;
  if (frame) { cx = frame.c.x + frame.ey.x * 0.9; cy = frame.c.y + frame.ey.y * 0.9; h = frame.u * 6.2; }
  let w = h * SHOT_W / SHOT_H;
  // keep the crop inside the picture (not the empty backdrop around a contained photo)
  const vx0 = Math.max(0, fit.ox), vy0 = Math.max(0, fit.oy), vx1 = Math.min(innerWidth, fit.ox + sw * fit.s), vy1 = Math.min(innerHeight, fit.oy + sh * fit.s);
  const k = Math.min(1, (vx1 - vx0) / w, (vy1 - vy0) / h); w *= k; h *= k;
  const x = Math.min(Math.max(cx - w / 2, vx0), vx1 - w), y = Math.min(Math.max(cy - h / 2, vy0), vy1 - h);
  ctx.drawImage(stage, x * dpr, y * dpr, w * dpr, h * dpr, 0, 0, SHOT_W, SHOT_H);
  return cv;
}
async function buildStrip(shots) {
  try { await Promise.all([document.fonts.load('40px Bangers'), document.fonts.load('20px Anton')]); } catch {}
  const M = 40, GAP = 26, HEAD = 205, FOOT = 170, W = SHOT_W + M * 2, H = HEAD + shots.length * SHOT_H + (shots.length - 1) * GAP + FOOT;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fbf7ef'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.55; drawSpatterOn(ctx, W, H, 31); ctx.restore();
  // header: ink band (the logo is white) with a slanted bottom edge
  ctx.fillStyle = '#0d0a12'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, HEAD - 34); ctx.lineTo(0, HEAD - 14); ctx.closePath(); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, HEAD - 34); ctx.lineTo(0, HEAD - 14); ctx.closePath(); ctx.clip();
  ctx.globalAlpha = 0.5; drawSpatterOn(ctx, W, HEAD * 1.6, 53); ctx.restore();
  // header: logo + BOOTH
  if (logoImg.complete && logoImg.naturalWidth) {
    const lh = 88, lw = lh * logoImg.naturalWidth / logoImg.naturalHeight;
    ctx.save(); ctx.translate(W / 2, 76); ctx.rotate(-0.05);
    ctx.filter = 'drop-shadow(4px 4px 0 #ff3da8)'; ctx.drawImage(logoImg, -lw / 2 - 10, -lh / 2 - 8, lw, lh); ctx.restore();
  }
  ctx.save(); ctx.translate(W / 2, 150); ctx.rotate(-0.03);
  ctx.font = '40px Bangers, Impact'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  ctx.lineWidth = 7; ctx.strokeStyle = '#ff3da8'; ctx.fillStyle = '#ffc531';
  ctx.strokeText('AR PATCH BOOTH', 0, 0); ctx.fillText('AR PATCH BOOTH', 0, 0); ctx.restore();
  // photos
  shots.forEach((s, i) => {
    const y = HEAD + i * (SHOT_H + GAP);
    ctx.save(); ctx.translate(W / 2, y + SHOT_H / 2); ctx.rotate([-0.012, 0.01, -0.008][i % 3]);
    ctx.fillStyle = '#0d0a12'; ctx.fillRect(-SHOT_W / 2 + 6, -SHOT_H / 2 + 6, SHOT_W, SHOT_H);
    ctx.drawImage(s, -SHOT_W / 2 - 4, -SHOT_H / 2 - 4, SHOT_W, SHOT_H);
    ctx.lineWidth = 6; ctx.strokeStyle = '#0d0a12'; ctx.strokeRect(-SHOT_W / 2 - 4, -SHOT_H / 2 - 4, SHOT_W, SHOT_H);
    ctx.restore();
  });
  // footer
  const fy = H - FOOT;
  ctx.textAlign = 'center';
  ctx.save(); ctx.translate(W / 2, fy + 78); ctx.rotate(-0.025);
  ctx.font = '54px Bangers, Impact'; ctx.lineJoin = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = '#0d0a12'; ctx.fillStyle = '#ff3da8';
  ctx.strokeText('BLEMISHES INKED', 0, 0); ctx.fillText('BLEMISHES INKED', 0, 0); ctx.restore();
  ctx.font = '22px Anton, Impact'; ctx.fillStyle = '#0d0a12';
  const d = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
  ctx.fillText(`BLEMINK.COM  ·  ${pack.toUpperCase()} PACK  ·  ${d}`, W / 2, fy + 128);
  ctx.lineWidth = 10; ctx.strokeStyle = '#0d0a12'; ctx.strokeRect(5, 5, W - 10, H - 10);
  return cv;
}
let strip = null, stripBlob = null, shooting = false;
async function shoot() {
  if (shooting || !srcEl) return;
  if (!P || (mode === 'camera' && performance.now() - lastSeen > 600)) { toast('FACE NOT FOUND. CENTER UP!', 1600); return; }
  shooting = true; ac().resume?.(); document.body.classList.add('shooting');
  const shotsEl = $('shots'); shotsEl.innerHTML = '';
  const shots = [];
  for (let n = 0; n < 3; n++) {
    for (const c of [3, 2, 1]) {
      $('count').innerHTML = `<b>${c}</b>`; sfxBeep(); await sleep(n ? 520 : 760);
    }
    $('count').innerHTML = '';
    const f = $('flash'); f.classList.remove('go'); void f.offsetWidth;
    const shot = grabShot(); sfxShutter(); f.classList.add('go'); sfxBeep(true);
    shots.push(shot);
    const th = document.createElement('img'); th.src = shot.toDataURL('image/jpeg', 0.7); shotsEl.appendChild(th);
    await sleep(700);
  }
  strip = await buildStrip(shots);
  stripBlob = await new Promise((r) => strip.toBlob(r, 'image/jpeg', 0.92));
  $('stripImg').src = URL.createObjectURL(stripBlob);
  emit('blem:booth_photo', { pack, patches: patches.length, mode, cleared });
  document.body.classList.remove('shooting'); shotsEl.innerHTML = ''; shooting = false;
  openResult();
}
$('snap').onclick = shoot;

// ---------------------------------------------------------------- result: email gate -> coupon + save/share, optional UGC
const EMAIL_KEY = 'blemink_booth_email';
let email = ''; try { email = sessionStorage.getItem(EMAIL_KEY) || ''; } catch {}
$('code').textContent = C.couponCode;
$('fine').textContent = C.fine;
$('shop').href = C.shopUrl.replace(/\/$/, '') + '/discount/' + encodeURIComponent(C.couponCode) + '?redirect=' + encodeURIComponent(C.redirect);
$('ugc').hidden = !C.ugcEndpoint;
function openResult() {
  $('gate').hidden = !!email; $('won').hidden = !email;
  $('ugcForm').hidden = false; $('ugcOk').hidden = true; $('ugcErr').textContent = ''; $('emailErr').textContent = '';
  $('result').classList.add('show');
}
const closeResult = () => $('result').classList.remove('show');
$('rsX').onclick = closeResult; $('retake1').onclick = closeResult; $('retake2').onclick = closeResult;
$('code').onclick = async () => { try { await navigator.clipboard.writeText(C.couponCode); $('code').textContent = 'COPIED!'; setTimeout(() => ($('code').textContent = C.couponCode), 1200); } catch {} };

$('emailForm').onsubmit = (e) => {
  e.preventDefault();
  const v = $('email').value.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { $('emailErr').textContent = 'Enter a valid email.'; $('email').focus(); return; }
  if (!$('consent').checked) { $('emailErr').textContent = 'Tick the box to get your code by email.'; return; }
  email = v; try { sessionStorage.setItem(EMAIL_KEY, v); } catch {}
  const detail = { email: v, consent: true, source: 'ar-booth', coupon: C.couponCode };
  emit('blem:email', detail);
  if (C.emailEndpoint) {
    const fd = new FormData(); for (const [k, x] of Object.entries(detail)) fd.append(k, String(x));
    fetch(C.emailEndpoint, { method: 'POST', body: fd, mode: 'cors' }).catch((err) => console.warn('emailEndpoint failed', err));
  }
  $('gate').hidden = true; $('won').hidden = false;
  emit('blem:coupon', { code: C.couponCode, source: 'ar-booth' });
  saveStrip(); // still inside the tap, so the share sheet is allowed to open
};

async function saveStrip() {
  if (!stripBlob) return;
  const file = new File([stripBlob], 'blemink-booth-strip.jpg', { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'BlemInk AR Patch Booth', text: 'Patched up at blemink.com' }); return; }
    catch (err) { if (err.name === 'AbortError') return; } // cancelled = fine; anything else falls back to download
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(stripBlob); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$('save').onclick = saveStrip;

$('ugcForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!$('adult').checked) { $('ugcErr').textContent = 'Submissions are 18+ only.'; return; }
  if (!$('rights').checked) { $('ugcErr').textContent = 'Tick the second box so we can repost it.'; return; }
  if (!C.ugcEndpoint || !stripBlob || !email) return;
  $('ugcErr').textContent = ''; $('ugcBtn').disabled = true; $('ugcBtn').textContent = 'SENDING…';
  const fd = new FormData();
  fd.append('image', stripBlob, 'blemink-booth-strip.jpg'); fd.append('email', email);
  fd.append('adult', 'true'); fd.append('rights', 'true'); fd.append('pack', pack); fd.append('ts', new Date().toISOString());
  try {
    const r = await fetch(C.ugcEndpoint, { method: 'POST', body: fd, mode: 'cors' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    $('ugcForm').hidden = true; $('ugcOk').hidden = false; emit('blem:ugc', { ok: true, pack });
  } catch (err) {
    console.warn(err); $('ugcErr').textContent = 'Upload failed. Try again in a bit.'; emit('blem:ugc', { ok: false, pack });
  } finally { $('ugcBtn').disabled = false; $('ugcBtn').textContent = 'SUBMIT MY STRIP'; }
};

// test hook: feed a still image without the file picker (used for automated checks)
window.BlemBooth = { startPhoto, shoot, state: () => ({ mode, zits: zits.filter((z) => z.on).length, patches: patches.length, cleared, face: !!P, u: frame?.u }),
  zitPoints: () => zits.map((z) => anchorPos(z.an)), patchPoints: () => patches.map((pt) => anchorPos(pt.an)),
  warp(dx, dy, rot) { // move/roll the tracked face (tests that anchors follow it)
    const cx = norm[1].x, cy = norm[1].y, ar = sw / sh, c = Math.cos(rot), s = Math.sin(rot);
    for (const p of norm) { const x = (p.x - cx) * ar, y = p.y - cy; p.x = cx + dx + (x * c - y * s) / ar; p.y = cy + dy + x * s + y * c; }
    project();
  }, placeAt(name, x, y) { const an = anchorAt(x, y); if (!an) return false; const pt = { name, an, tilt: 0, t0: 0 }; patches.push(pt); coverCheck(pt); return true; } };
