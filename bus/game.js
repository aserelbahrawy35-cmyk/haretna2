import * as THREE from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { clone as skClone } from './lib/SkeletonUtils.js';
import { HDRLoader } from './lib/HDRLoader.js';

const $ = (s) => document.querySelector(s);
const V3 = THREE.Vector3, Q = THREE.Quaternion;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const SEED = new URLSearchParams(location.search).get('seed');
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
let _modelQ = [];
function pickModel() { if (!_modelQ.length) _modelQ = PEOPLE.slice().sort(() => Math.random() - 0.5); return _modelQ.pop(); }

const VOICE = { callout: '01_callout', fare: '02_fare', thanks: '03_thanks', getoff: '04_getoff', checkpoint: '05_checkpoint', respect: '06_respect', money: '07_money', change: '08_change' };
const Voice = {
  cache: {}, cur: null, last: 0, lastK: '', ready: false,
  preload() {
    if (this.ready) return;
    this.ready = true;
    for (const k in VOICE) {
      const a = new Audio();
      a.preload = 'auto';
      a.src = 'assets/voice/' + VOICE[k] + '.mp3';
      this.cache[k] = a;
    }
  },
  play(k) {
    const a = this.cache[k];
    if (!a) return;
    const now = performance.now();
    if (k === this.lastK && now - this.last < 900) return;
    this.lastK = k; this.last = now;
    try { if (this.cur && this.cur !== a && !this.cur.paused) { this.cur.pause(); this.cur.currentTime = 0; } } catch (e) {}
    try { a.currentTime = 0; const p = a.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
    this.cur = a;
    Audio1.duck(isFinite(a.duration) && a.duration > 0 ? a.duration + 0.2 : 2.2);
  }
};

// ---------------------------------------------------------------- renderer
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
const QUALITY = {
  low: { pr: 0.55, fog: [48, 135], riders: 1 },
  med: { pr: 0.68, fog: [65, 185], riders: 2 },
  high: { pr: 0.9, fog: [85, 230], riders: 3 }
};
let QNAME = 'med';
try { const q = localStorage.getItem('busQ'); if (q && QUALITY[q]) QNAME = q; } catch (e) {}
function applyQuality(n) {
  const q = QUALITY[n] || QUALITY.med;
  QNAME = QUALITY[n] ? n : 'med';
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * q.pr);
  if (scene.fog) { scene.fog.near = q.fog[0]; scene.fog.far = q.fog[1]; }
  try { localStorage.setItem('busQ', QNAME); } catch (e) {}
  document.querySelectorAll('#qual button').forEach(b => b.classList.toggle('on', b.dataset.q === QNAME));
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * 0.68);
document.querySelectorAll('#qual button').forEach(b => {
  b.addEventListener('click', () => applyQuality(b.dataset.q));
});
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0xdcc6a6, 1);
renderer.toneMapping = THREE.NoToneMapping;

const scene = new THREE.Scene(); window.__scene = scene;
scene.fog = new THREE.Fog(0xf2ddb6, 65, 185);
const SKY = { tex: null, ready: false };
// warm late-afternoon sky: deep blue overhead, dusty gold at the horizon
function skyGradient() {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.00, '#124d8c');
  g.addColorStop(0.20, '#2a6cb0');
  g.addColorStop(0.34, '#4f8cc2');
  g.addColorStop(0.45, '#93b6d0');
  g.addColorStop(0.505, '#dccfb8');
  g.addColorStop(0.545, '#f2d5a4');
  g.addColorStop(0.62, '#e3c096');
  g.addColorStop(0.78, '#b9a487');
  g.addColorStop(1.00, '#8e8272');
  x.fillStyle = g; x.fillRect(0, 0, 16, 512);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}
function loadSky() {
  return new Promise(res => {
    new HDRLoader().load('assets/sky/noon_1k.hdr', t => {
      t.mapping = THREE.EquirectangularReflectionMapping;
      SKY.tex = t;
      SKY.ready = true;
      scene.background = skyGradient();
      scene.backgroundIntensity = 1.0;
      const pm = new THREE.PMREMGenerator(renderer);
      pm.compileEquirectangularShader();
      const env = pm.fromEquirectangular(t).texture;
      scene.environment = env;
      if ('environmentIntensity' in scene) scene.environmentIntensity = 1.0;
      pm.dispose();
      res(true);
    }, undefined, () => res(false));
  });
}
applyQuality(QNAME);
const camera = new THREE.PerspectiveCamera(68, 1, 0.04, 240);
window.__probe = (nx, ny) => {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(nx, ny), camera);
  const hits = rc.intersectObjects(scene.children, true).filter(h => h.object.visible && h.object.isMesh);
  return hits.slice(0, 4).map(h => {
    const g = h.object.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const c = g.boundingBox.getCenter(new THREE.Vector3());
    const wp = h.object.getWorldPosition(new THREE.Vector3());
    return { d: Number(h.distance.toFixed(2)), v: g.attributes.position.count,
             col: (h.object.material && h.object.material.color) ? h.object.material.color.getHexString() : '',
             mat: (h.object.material && h.object.material.type) || '',
             nm: h.object.name || '',
             lc: [Number(c.x.toFixed(2)), Number(c.y.toFixed(2)), Number(c.z.toFixed(2))],
             wp: [Number(wp.x.toFixed(2)), Number(wp.y.toFixed(2)), Number(wp.z.toFixed(2))],
             hit: [Number(h.point.x.toFixed(2)), Number(h.point.y.toFixed(2)), Number(h.point.z.toFixed(2))] };
  });
};

const sun = new THREE.DirectionalLight(0xfff1d8, 2.35);
sun.position.set(6, 12, -8);
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xdfe9f2, 0x6b6152, 1.15));
// cabin lighting: only Lambert/Phong surfaces see these (the street is unlit MeshBasic)
const cabinSun = new THREE.DirectionalLight(0xfff1d8, 1.2);
cabinSun.position.copy(sun.position);            // same angle as the street sun, not invented
cabinSun.target.position.set(0, 1.2, 0.4);
scene.add(cabinSun); scene.add(cabinSun.target);
scene.add(new THREE.HemisphereLight(0xbfd4ea, 0x6b5a44, 0.5));
scene.add(new THREE.AmbientLight(0xfff2e2, 0.7));

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- textures
const TEX = {};
const texLoader = new THREE.TextureLoader();
const texNames = ['asphalt', 'paving', 'brick', 'plaster', 'metal', 'seat', 'panel', 'ceiling', 'floor', 'dash', 'body', 'shutter', 'shop', 'awning', 'shops', 'wood', 'carton', 'facade1', 'facade2', 'facade3', 'facade4', 'facade5', 'facade6'];
function loadTex() {
  return Promise.all(texNames.map(n => new Promise(res => {
    texLoader.load('assets/tex/' + n + '.jpg', t => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      TEX[n] = t; res();
    }, undefined, () => res());
  })));
}

// ---------------------------------------------------------------- texture budget
// one pass over every material map: anything bigger than maxSize is redrawn at maxSize
function shrinkTextures(maxSize) {
  const seen = new Set();
  const shrink = (tex) => {
    if (!tex || !tex.image || seen.has(tex.uuid)) return;
    seen.add(tex.uuid);
    const im = tex.image, w = im.width || 0, h = im.height || 0;
    if (!w || !h || Math.max(w, h) <= maxSize) return;
    const k = maxSize / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(im, 0, 0, c.width, c.height);
    tex.image = c;
    tex.needsUpdate = true;
  };
  scene.traverse(o => {
    const mm = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mm) if (m) { shrink(m.map); shrink(m.emissiveMap); }
  });
  for (const k in TEX) shrink(TEX[k]);
  shrink(atlasTex); shrink(posterTex); shrink(SKY.tex);
}

// ---------------------------------------------------------------- geometry helpers
const MATS = {};
function basic(name, tex, opts = {}) {
  const m = new THREE.MeshBasicMaterial(Object.assign({ map: tex || null, vertexColors: true, fog: true }, opts));
  MATS[name] = m;
  return m;
}
let posterTex = null;
function makePosters() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const x = c.getContext('2d');
  const tiles = [
    ['#0d3b2e', '#e8c766', 'الله'],
    ['#7a1d1d', '#ffffff', 'بسم الله'],
    ['#12335c', '#f2d98b', 'محمد'],
    ['#123c3f', '#ffffff', 'لا إله إلا الله']
  ];
  for (let i = 0; i < 4; i++) {
    const tx = (i % 2) * 256, ty = ((i / 2) | 0) * 256;
    x.fillStyle = tiles[i][0]; x.fillRect(tx, ty, 256, 256);
    x.strokeStyle = tiles[i][1]; x.lineWidth = 8; x.strokeRect(tx + 14, ty + 14, 228, 228);
    x.fillStyle = tiles[i][1];
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = 'bold 44px sans-serif';
    x.fillText(tiles[i][2], tx + 128, ty + 128, 200);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 2;
  posterTex = t;
  return t;
}
function posterGeo(w, h, tile) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  const u0 = (tile % 2) * 0.5, v0 = 0.5 - ((tile / 2) | 0) * 0.5;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.5, v0 + uv.getY(i) * 0.5);
  return g;
}


function cabinTex(kind, rx, ry) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  if (kind === 'leather') {
    // soft, low-contrast grain: many small marks, never big blotches
    x.fillStyle = '#d8c0a4'; x.fillRect(0, 0, S, S);
    for (let i2 = 0; i2 < 5200; i2++) {
      const r2 = 0.9 + Math.random() * 1.3;
      const up = Math.random() < 0.5;
      x.fillStyle = up ? 'rgba(255,246,230,0.055)' : 'rgba(120,96,70,0.055)';
      x.beginPath(); x.arc(Math.random() * S, Math.random() * S, r2, 0, 7); x.fill();
    }
    // two thin, light panel seams
    x.fillStyle = 'rgba(255,250,238,0.30)';
    x.fillRect(0, Math.round(S / 3), S, 1); x.fillRect(0, Math.round(2 * S / 3), S, 1);
    x.fillStyle = 'rgba(120,96,70,0.10)';
    x.fillRect(0, Math.round(S / 3) + 1, S, 1); x.fillRect(0, Math.round(2 * S / 3) + 1, S, 1);
    // dirt: 8% max, a couple of small patches only
    for (let k = 0; k < 3; k++) {
      const cx2 = Math.random() * S, cy2 = Math.random() * S, rr2 = 10 + Math.random() * 14;
      const g3 = x.createRadialGradient(cx2, cy2, 0, cx2, cy2, rr2);
      g3.addColorStop(0, 'rgba(96,74,52,0.08)'); g3.addColorStop(1, 'rgba(96,74,52,0)');
      x.fillStyle = g3; x.beginPath(); x.arc(cx2, cy2, rr2, 0, 7); x.fill();
    }
    } else if (kind === 'curtain') {
    x.fillStyle = '#e9e0c9'; x.fillRect(0, 0, S, S);
    x.strokeStyle = 'rgba(150,124,96,0.30)'; x.lineWidth = 1;
    for (let i = 0; i < S; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, S); x.stroke(); }
    x.fillStyle = 'rgba(168,132,96,0.34)';
    for (let i = 16; i < S; i += 32) for (let j = 16; j < S; j += 32) {
      x.beginPath(); x.arc(i, j, 3.2, 0, 7); x.fill();
      x.beginPath(); x.arc(i + 16, j + 16, 1.6, 0, 7); x.fill();
    }
    const cg = x.createLinearGradient(0, 0, 0, S);
    cg.addColorStop(0, 'rgba(255,255,255,0.10)'); cg.addColorStop(1, 'rgba(120,100,80,0.10)');
    x.fillStyle = cg; x.fillRect(0, 0, S, S);
  } else if (kind === 'carpet') {
    x.fillStyle = '#b3aa9c'; x.fillRect(0, 0, S, S);
    for (let i2 = 0; i2 < 4200; i2++) {
      const r2 = 0.9 + Math.random() * 1.2;
      const up = Math.random() < 0.5;
      x.fillStyle = up ? 'rgba(255,250,240,0.05)' : 'rgba(96,88,76,0.05)';
      x.beginPath(); x.arc(Math.random() * S, Math.random() * S, r2, 0, 7); x.fill();
    }
    x.fillStyle = 'rgba(255,252,244,0.26)'; x.fillRect(0, Math.round(S * 0.42), S, 1);
    x.fillStyle = 'rgba(90,82,70,0.10)'; x.fillRect(0, Math.round(S * 0.42) + 1, S, 1);
  } else if (kind === 'rubber') {
    x.fillStyle = '#4a4d54'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < S; i += 12) {
      x.fillStyle = 'rgba(255,255,255,0.06)'; x.fillRect(0, i, S, 4);
      x.fillStyle = 'rgba(0,0,0,0.38)'; x.fillRect(0, i + 7, S, 3);
    }
    for (let i = 0; i < 900; i++) { x.fillStyle = 'rgba(120,122,132,0.06)'; x.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
  } else {
    x.fillStyle = '#e4ded0'; x.fillRect(0, 0, S, S);
    for (let i2 = 0; i2 < 4200; i2++) {
      const r2 = 0.8 + Math.random() * 1.1;
      x.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,250,0.07)' : 'rgba(140,130,112,0.07)';
      x.beginPath(); x.arc(Math.random() * S, Math.random() * S, r2, 0, 7); x.fill();
    }
    x.fillStyle = 'rgba(150,140,120,0.22)';
    for (let i = 8; i < S; i += 14) for (let j = 8; j < S; j += 14) { x.beginPath(); x.arc(i + ((j / 14) % 2) * 7, j, 1.1, 0, 7); x.fill(); }
    const g = x.createLinearGradient(0, 0, S, S);
    g.addColorStop(0, 'rgba(255,255,255,0.20)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(118,108,92,0.18)');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx || 1, ry || 1);
  t.anisotropy = 4;
  return t;
}
function makeMats() {
  basic('asphalt', TEX.asphalt);
  basic('paving', TEX.paving);
  basic('brick', TEX.brick);
  basic('plaster', TEX.plaster);
  basic('metal', TEX.metal);
  basic('seat', TEX.seat);
  basic('panel', TEX.panel);
  basic('ceiling', TEX.ceiling);
  basic('floor', TEX.floor);
  basic('dash', TEX.dash);
  MATS.dash.color.setHex(0x5c564c); MATS.dash.needsUpdate = true;
  basic('body', TEX.body);
  basic('shutter', TEX.shutter);
  basic('shop', TEX.shop);
  basic('shops', TEX.shops);
  basic('wood', TEX.wood);
  basic('carton', TEX.carton);
  MATS.awning = new THREE.MeshBasicMaterial({ map: TEX.awning, vertexColors: true, side: THREE.DoubleSide });
  for (let i = 1; i <= 6; i++) basic('facade' + i, TEX['facade' + i]);
  MATS.glass = new THREE.MeshBasicMaterial({ color: 0x9fb3c0, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
  MATS.sign = new THREE.MeshBasicMaterial({ map: null, vertexColors: true, transparent: false });
  MATS.dark = new THREE.MeshLambertMaterial({ color: 0xdfe3ea, vertexColors: true });
  MATS.road = new THREE.MeshBasicMaterial({ map: TEX.asphalt, color: 0xa2a29b, vertexColors: true });
  MATS.fabricR = new THREE.MeshLambertMaterial({ map: TEX.seat, color: 0x9c3232, vertexColors: true });
  MATS.fabricB = new THREE.MeshLambertMaterial({ map: TEX.seat, color: 0x2f4f7c, vertexColors: true });
  MATS.seatA = new THREE.MeshLambertMaterial({ map: TEX.seat, color: 0x8d8878, vertexColors: true });
  MATS.seatB = new THREE.MeshLambertMaterial({ map: TEX.seat, color: 0x9a7f66, vertexColors: true });
  MATS.seatSeam = new THREE.MeshLambertMaterial({ color: 0x1b1b18, vertexColors: true });
  MATS.bulb = new THREE.MeshBasicMaterial({ color: 0xffe2a8 });
  MATS.poster = new THREE.MeshBasicMaterial({ map: posterTex, vertexColors: true, side: THREE.DoubleSide });
  MATS.lamp = new THREE.MeshBasicMaterial({ color: 0xfff0cf });
  MATS.headliner = new THREE.MeshLambertMaterial({ map: TEX.ceiling, color: 0xfffdf4, vertexColors: true });
  // (cabin surfaces applied at the end of makeMats)
  MATS.padTop = new THREE.MeshLambertMaterial({ color: 0xaa9c86, vertexColors: true });
  MATS.dashFace = new THREE.MeshLambertMaterial({ color: 0xb2a691, vertexColors: true });
  MATS.plastic = new THREE.MeshLambertMaterial({ color: 0x6e7078, vertexColors: true });
  MATS.chrome = new THREE.MeshPhongMaterial({ shininess: 70, color: 0x3a3a3e, vertexColors: true });
  MATS.dialFace = new THREE.MeshBasicMaterial({ color: 0x0f1216, vertexColors: true });
  MATS.vinyl = new THREE.MeshLambertMaterial({ color: 0x7a5a45, vertexColors: true });
  // procedural cabin surfaces: leather, carpet, ribbed rubber, perforated vinyl
  MATS.vinyl.map = cabinTex('leather', 1, 1); MATS.vinyl.color.setHex(0xfff2dc); MATS.vinyl.needsUpdate = true;
  MATS.dashFace.map = cabinTex('carpet', 1, 1); MATS.dashFace.color.setHex(0x8a8070); MATS.dashFace.needsUpdate = true;
  MATS.padTop.map = cabinTex('carpet', 1, 1); MATS.padTop.color.setHex(0x4a4640); MATS.padTop.needsUpdate = true;
  MATS.floor.map = cabinTex('rubber', 2, 6); MATS.floor.color.setHex(0x8a8a8a); MATS.floor.needsUpdate = true;
  MATS.headliner.map = cabinTex('head', 3, 6); MATS.headliner.color.setHex(0xd2ccbe); MATS.headliner.needsUpdate = true;
  MATS.curtain = new THREE.MeshLambertMaterial({ map: cabinTex('curtain', 5, 2), color: 0xfffbee, vertexColors: true });
  MATS.wheelRim = new THREE.MeshLambertMaterial({ color: 0x3f434a, vertexColors: true });
  MATS.mirrorGlass = new THREE.MeshPhongMaterial({ shininess: 70, color: 0x2b3036, vertexColors: true });
  MATS.card = new THREE.MeshLambertMaterial({ color: 0xe8dccc, vertexColors: true });
  MATS.cardLine = new THREE.MeshLambertMaterial({ color: 0x97907f, vertexColors: true });
  MATS.vinylPanel = new THREE.MeshLambertMaterial({ color: 0x979085, vertexColors: true });
  MATS.vinylEdge = new THREE.MeshLambertMaterial({ color: 0x7a7468, vertexColors: true });
  MATS.bead = new THREE.MeshPhongMaterial({ color: 0x1e4fa8, shininess: 95 });
  MATS.lampOn = new THREE.MeshBasicMaterial({ color: 0xffffff });
  MATS.cardTop = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
  MATS.cardDeep = new THREE.MeshLambertMaterial({ color: 0xc4b8a8, vertexColors: true });
  MATS.trimBrown = new THREE.MeshLambertMaterial({ color: 0xbdb2a0, vertexColors: true });
  MATS.ceilShade = new THREE.MeshLambertMaterial({ color: 0xd8d1c2, vertexColors: true });
  MATS.darkWarm = new THREE.MeshLambertMaterial({ color: 0xc8ab86, vertexColors: true });
  MATS.handle = MATS.darkWarm;
  MATS.darkWarm.map = cabinTex('leather', 1, 1); MATS.darkWarm.needsUpdate = true;
  MATS.trimBrown.map = cabinTex('leather', 2, 2); MATS.trimBrown.needsUpdate = true;
  { const tl = new THREE.TextureLoader();
    tl.load('assets/tex/vinyl_beige512.jpg', t => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 2);
      MATS.card.map = t; MATS.card.needsUpdate = true;
      MATS.cardTop.map = t; MATS.cardTop.needsUpdate = true;
      MATS.cardDeep.map = t; MATS.cardDeep.color.setHex(0xd6cabc); MATS.cardDeep.needsUpdate = true;
    }); }
  MATS.cardDeep.map = cabinTex('head', 7, 7); MATS.cardDeep.needsUpdate = true;
  MATS.ceilShade.map = cabinTex('head', 2, 4); MATS.ceilShade.needsUpdate = true;
  MATS.panel.color.setHex(0x5f594f); MATS.panel.needsUpdate = true;
  MATS.dark.map = cabinTex('leather', 2.5, 1.5); MATS.dark.needsUpdate = true;
  MATS.plastic.map = cabinTex('leather', 3, 2); MATS.plastic.needsUpdate = true;
  MATS.sticker = new THREE.MeshLambertMaterial({ map: null, vertexColors: true });
  MATS.tissue = new THREE.MeshLambertMaterial({ color: 0xf2efe6, vertexColors: true });
}


// rounded, bevelled foam slab: shape in XY extruded along Z, soft edges all round
function pad(w, h, d, r, bev) {
  r = Math.min(r, w / 2 - 0.001, h / 2 - 0.001);
  bev = bev === undefined ? 0.022 : bev;
  const s = new THREE.Shape();
  const x0 = -w / 2 + r, x1 = w / 2 - r, y0 = -h / 2 + r, y1 = h / 2 - r;
  s.moveTo(x0, -h / 2);
  s.lineTo(x1, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, y0);
  s.lineTo(w / 2, y1); s.quadraticCurveTo(w / 2, h / 2, x1, h / 2);
  s.lineTo(x0, h / 2); s.quadraticCurveTo(-w / 2, h / 2, -w / 2, y1);
  s.lineTo(-w / 2, y0); s.quadraticCurveTo(-w / 2, -h / 2, x0, -h / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 2, curveSegments: 5, steps: 1 });
  g.translate(0, 0, -d / 2);
  return g;
}
// seat back with the head rest grown into the same profile
function backPad(w, h, d, bev) {
  bev = bev === undefined ? 0.022 : bev;
  const hw = w / 2, nw = w * 0.30, yb = -h / 2, yt = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-hw + 0.03, yb);
  s.lineTo(hw - 0.03, yb);
  s.quadraticCurveTo(hw, yb, hw, yb + 0.03);
  s.lineTo(hw, yb + h * 0.50);
  s.quadraticCurveTo(hw, yb + h * 0.60, hw - 0.035, yb + h * 0.60);
  s.quadraticCurveTo(nw + 0.02, yb + h * 0.66, nw + 0.01, yb + h * 0.78);
  s.lineTo(nw + 0.01, yt - 0.05);
  s.quadraticCurveTo(nw, yt, nw - 0.045, yt);
  s.lineTo(-nw + 0.045, yt);
  s.quadraticCurveTo(-nw, yt, -nw - 0.01, yt - 0.05);
  s.lineTo(-nw - 0.01, yb + h * 0.78);
  s.quadraticCurveTo(-nw - 0.02, yb + h * 0.66, -hw + 0.035, yb + h * 0.60);
  s.quadraticCurveTo(-hw, yb + h * 0.60, -hw, yb + h * 0.50);
  s.lineTo(-hw, yb + 0.03);
  s.quadraticCurveTo(-hw, yb, -hw + 0.03, yb);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 2, curveSegments: 5, steps: 1 });
  g.translate(0, 0, -d / 2);
  return g;
}

// box with world-space UV scale (metres per texture tile)
function box(w, h, d, tile = 1) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const pos = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const u = nx > 0.5 ? pos.getZ(i) : pos.getX(i);
    const v = ny > 0.5 ? pos.getZ(i) : pos.getY(i);
    uv.setXY(i, u / tile, v / tile);
  }
  uv.needsUpdate = true;
  return g;
}
function plane(w, h, tile = 1, ru = 1, rv = 1, sx = 1, sy = 1) {
  const g = new THREE.PlaneGeometry(w, h, sx, sy);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / tile) * ru, uv.getY(i) * (h / tile) * rv);
  return g;
}
// merge many geometries into one mesh per material
// ---- one texture atlas for every street surface: one draw call per block instead of ~13
// texture size on the street: how many times a tile repeats per metre-ish unit
const UVK = { wood: 2.5, carton: 2.0, brick: 2.0, floor: 1.8, paving: 1.5, metal: 1.3, shutter: 1.3 };
const ATLAS_CELLS = 4, ATLAS_SIZE = 2048;
const ATLAS_IDX = {};
const ATLAS_NAMES = ['paving', 'plaster', 'facade1', 'facade2', 'facade3',
  'facade4', 'facade5', 'facade6', 'shutter', 'carton', 'wood', 'brick', 'metal', 'floor', 'body'];
let streetAtlasTex = null;
function makeStreetAtlas() {
  const S = ATLAS_SIZE, cell = S / ATLAS_CELLS;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const x = cv.getContext('2d');
  x.fillStyle = '#8a8377'; x.fillRect(0, 0, S, S);
  ATLAS_NAMES.forEach((n, i) => {
    const col = i % ATLAS_CELLS, row = (i / ATLAS_CELLS) | 0;
    ATLAS_IDX[n] = [col, row];
    const img = TEX[n] && TEX[n].image;
    if (!img) return;
    const cx = col * cell, cy = (ATLAS_CELLS - 1 - row) * cell;   // canvas y grows down, UV v grows up
    x.save(); x.beginPath(); x.rect(cx, cy, cell, cell); x.clip();
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) x.drawImage(img, cx + dx * cell, cy + dy * cell, cell, cell);
    x.restore();
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  streetAtlasTex = t;
  MATS.streetAtlas = new THREE.MeshBasicMaterial({ map: t, vertexColors: true });
  // asphalt stays out of the atlas: its own texture with its own repeat (no cell wrapping)
  if (TEX.asphalt && TEX.asphalt.image) {
    if (!MATS.asphalt) MATS.asphalt = new THREE.MeshBasicMaterial({ vertexColors: true });
    MATS.asphalt.map = TEX.asphalt;
    MATS.asphalt.needsUpdate = true;
  }
}

function mergeGeosC(list) {
  let vc = 0, ic = 0;
  for (const g of list) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), uv = new Float32Array(vc * 2), col = new Float32Array(vc * 3);
  const idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  for (const g of list) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, c = g.attributes.color;
    pos.set(p.array.subarray(0, p.count * 3), vo * 3);
    if (n) nor.set(n.array.subarray(0, n.count * 3), vo * 3);
    if (u) uv.set(u.array.subarray(0, u.count * 2), vo * 2);
    if (c) col.set(c.array.subarray(0, c.count * 3), vo * 3);
    else col.fill(1, vo * 3, vo * 3 + p.count * 3);
    if (g.index) { const gi = g.index.array; for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo; io += gi.length; }
    else { for (let i = 0; i < p.count; i++) idx[io + i] = i + vo; io += p.count; }
    vo += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function Batcher() {
  const groups = new Map();
  return {
    add(matName, geo, mtx) {
      if (window.__DBGP) {
        try {
          geo.computeBoundingBox(); const bb = geo.boundingBox;
          const e = mtx ? mtx.elements : [1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
          (window.__parts = window.__parts || []).push({ m: matName, p: [e[12], e[13], e[14]],
            s: [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z] });
        } catch (err) {}
      }
      if (mtx) geo.applyMatrix4(mtx);
      const ai = ATLAS_IDX[matName];
      const k = UVK[matName] || 1;
      if (k !== 1 && geo.attributes.uv) {
        const uv0 = geo.attributes.uv;
        for (let i = 0; i < uv0.count; i++) uv0.setXY(i, uv0.getX(i) * k, uv0.getY(i) * k);
        uv0.needsUpdate = true;
      }
      if (ai && streetAtlasTex && geo.attributes.uv) {
        const uv = geo.attributes.uv, cell = 1 / ATLAS_CELLS, pad = 8 / ATLAS_SIZE;
        for (let i = 0; i < uv.count; i++) {
          const u = uv.getX(i), v = uv.getY(i);
          uv.setXY(i, ai[0] * cell + pad + (u - Math.floor(u)) * (cell - 2 * pad),
                      ai[1] * cell + pad + (v - Math.floor(v)) * (cell - 2 * pad));
        }
        uv.needsUpdate = true;
      }
      if (!groups.has(matName)) groups.set(matName, []);
      groups.get(matName).push(geo);
      return this;
    },
    build(parent, bakeFn) {
      const atlasParts = [];
      for (const [name, list] of groups) {
        const merged = mergeGeos(list);
        if (bakeFn) bakeFn(merged, name);
        if (ATLAS_IDX[name] && streetAtlasTex && MATS.streetAtlas) { atlasParts.push(merged); continue; }
        const mesh = new THREE.Mesh(merged, MATS[name]);
        mesh.matrixAutoUpdate = false;
        parent.add(mesh);
      }
      if (atlasParts.length) {
        const mesh = new THREE.Mesh(mergeGeosC(atlasParts), MATS.streetAtlas);
        mesh.matrixAutoUpdate = false;
        parent.add(mesh);
      }
      groups.clear();
    }
  };
}

// ---- the driver's own arms, taken from a passenger model (rigged, with finger bones)
let DRIVER = null;
const DRV_TGT = { x: -0.33, y: 0.46, z: -0.10 };
function buildDriverBody() {
  const name = humanSrc['m07'] ? 'm07' : PEOPLE.find(n => humanSrc[n]);
  const src = humanSrc[name];
  if (!src) return;
  const obj = skClone(src.scene);
  const keep = [], heads = [];
  obj.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const nm = (o.material && o.material.name) || '';
    if (/head|opacity/i.test(nm)) { o.visible = false; heads.push(o); return; }
    o.frustumCulled = false;
    const mat = new THREE.MeshLambertMaterial({ map: o.material.map || null, color: 0xd2c8c2, alphaTest: 0 });
    o.material = mat;
    keep.push(o);
  });
  obj.position.set(0, 0, 0);
  obj.rotation.y = Math.PI;
  van.add(obj);
  obj.updateMatrixWorld(true);
  { const pv = findBone(obj, 'Bip01 Pelvis');
    if (pv) { const w = pv.getWorldPosition(new THREE.Vector3());
      obj.position.add(new THREE.Vector3(DRV_TGT.x - w.x, DRV_TGT.y - w.y, DRV_TGT.z - w.z)); } }
  // hide any part of the driver's own body that sits inside the camera's head space
  obj.updateMatrixWorld(true);
  obj.traverse(o => {
    if (!o.isSkinnedMesh || !o.visible || !o.geometry) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const bs = o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld);
    if (bs.center.distanceTo(CAB.cam) < 0.46) { o.visible = false; heads.push(o); }
  });
  const D = { obj, heads, bones: {}, rest: {}, pw: {} };
  for (const n of ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'L Clavicle', 'R Clavicle',
    'L UpperArm', 'R UpperArm', 'L Forearm', 'R Forearm', 'L Hand', 'R Hand',
    'L Thigh', 'R Thigh', 'L Calf', 'R Calf', 'L Foot', 'R Foot']) {
    const b = findBone(obj, 'Bip01 ' + n);
    if (b) D.bones[n] = b;
  }
  for (let f = 0; f < 5; f++) for (const sd of ['L', 'R']) {
    for (const j of ['', '1', '2']) {
      const nm = 'Bip01 ' + sd + ' Finger' + f + (j ? j : '');
      const b = findBone(obj, nm);
      if (b) D.bones[sd + 'F' + f + j] = b;
    }
  }
  // the rigged hands are replaced by a ready-made fist model; collapse them
  for (const sd of ['L', 'R']) { const hb = D.bones[sd + ' Hand']; if (hb) hb.scale.setScalar(0.02); }
  // seated pose: thighs forward, calves down, torso upright
  obj.updateMatrixWorld(true);
  for (const n in D.bones) { D.rest[n] = D.bones[n].quaternion.clone(); }
  const setR = (n, axis, ang) => {
    const b = D.bones[n]; if (!b) return;
    const pq = new THREE.Quaternion(); b.parent.getWorldQuaternion(pq);
    const ax = axis.clone().applyQuaternion(pq.invert()).normalize();
    b.quaternion.copy(D.rest[n]).multiply(new THREE.Quaternion().setFromAxisAngle(ax, ang));
  };
  const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
  setR('L Thigh', AX, 1.46); setR('R Thigh', AX, 1.46);
  setR('L Calf', AX, -1.50); setR('R Calf', AX, -1.50);
  setR('L Foot', AX, 0.10); setR('R Foot', AX, 0.10);
  setR('Spine', AX, 0.10); setR('Spine1', AX, 0.04);
  obj.updateMatrixWorld(true);
  D.grip = [new THREE.Vector3(-0.105, 0.155, 0.035), new THREE.Vector3(0.105, 0.155, 0.035)];
  D.solve = function (steer) {
    const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), steer);
    for (let i = 0; i < 2; i++) {
      const sd = i ? 'R' : 'L';
      const ua = D.bones[sd + ' UpperArm'], fa = D.bones[sd + ' Forearm'], hd = D.bones[sd + ' Hand'];
      if (!ua || !fa || !hd) continue;
      // target on the rim, rotated with the wheel
      const target = D.grip[i].clone().applyQuaternion(q);
      if (!isFinite(target.x)) continue;
      target.z += 0.012;
      WHEEL.localToWorld(target);
      const S = ua.getWorldPosition(new THREE.Vector3());
      const L1 = ua.getWorldPosition(new THREE.Vector3()).distanceTo(fa.getWorldPosition(tmp));
      const L2 = fa.getWorldPosition(new THREE.Vector3()).distanceTo(hd.getWorldPosition(tmp2));
      const toT = new THREE.Vector3().subVectors(target, S);
      let d = toT.length();
      d = Math.min(d, (L1 + L2) * 0.995);
      const dir = toT.normalize();
      const d1 = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
      const hh = Math.sqrt(Math.max(0, L1 * L1 - d1 * d1));
      // elbow points down and out
      const pole = new THREE.Vector3(i ? 1.30 : -1.30, -0.98, 0.33).normalize();
      const perp = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
      const E = S.clone().add(dir.clone().multiplyScalar(d1)).add(perp.multiplyScalar(hh));
      pointBone(ua, fa, E);
      pointBone(fa, hd, target);

      // curl the fingers round the rim
      for (let f = 0; f < 5; f++) {
        for (const j of ['', '1', '2']) {
          const key = sd + 'F' + f + j;
          const b = D.bones[key];
          if (b && D.rest[key]) b.quaternion.copy(D.rest[key]).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), f === 4 ? 0.30 : 0.42));
        }
      }
      obj.updateMatrixWorld(true);
    }
  };
  DRIVER = D;
  D.solve(0);
  loadFist(() => attachFists(D));
}
let FIST_SRC = null, FIST_MAT = null;
const ARM_MAT = new THREE.MeshLambertMaterial({ color: 0xd8ab90 });
function loadFist(cb) {
  if (FIST_SRC) { cb(); return; }
  new GLTFLoader().load('assets/hands/fist.glb', g => {
    FIST_SRC = g.scene;
    FIST_SRC.traverse(o => {
      if (!o.isMesh) return;
      if (o.geometry) {
        o.geometry = clusterPerson(o.geometry, 0.023);
        // baked shading so the fingers still read after decimation
        const g2 = o.geometry, pos = g2.attributes.position;
        g2.computeBoundingBox();
        const bb = g2.boundingBox, hh = Math.max(0.001, bb.max.y - bb.min.y);
        const col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const t = (pos.getY(i) - bb.min.y) / hh;
          const d = Math.hypot(pos.getX(i), pos.getZ(i));
          const f = 0.62 + 0.30 * t + 0.16 * clamp(1 - d * 0.9, 0, 1);
          col[i * 3] = f; col[i * 3 + 1] = f * 0.985; col[i * 3 + 2] = f * 0.96;
        }
        g2.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      const src = o.material || {};
      FIST_MAT = new THREE.MeshPhongMaterial({ color: 0xc79a7e, vertexColors: true, shininess: 9, specular: 0x1d120c, side: THREE.DoubleSide });
    });
    cb();
  }, undefined, () => {});
}
function attachFists(D) {
  if (!FIST_SRC || !WHEEL) return;
  D.fists = [];
  for (const i of [0, 1]) {
    const g = FIST_SRC.clone(true);
    g.traverse(o => { if (o.isMesh) { o.material = FIST_MAT; o.frustumCulled = false; } });
    const bb = new THREE.Box3().setFromObject(g);
    const sz = bb.getSize(new THREE.Vector3());
    g.userData = { i, sc: 0.126 / Math.max(sz.x, sz.y, sz.z) };
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 1.95, 12), ARM_MAT);
    arm.position.set(0, -1.48, 0.40);
    arm.rotation.x = -0.28;
    g.add(arm);
    WHEEL.add(g);
    D.fists.push(g);
  }
  placeFists();
}
function placeFists() {
  if (!DRIVER || !DRIVER.fists) return;
  const Z = new THREE.Vector3(0, 0, -1), r = new THREE.Vector3(), t = new THREE.Vector3(), x = new THREE.Vector3();
  for (const g of DRIVER.fists) {
    const gp = DRIVER.grip[g.userData.i];
    r.set(gp.x, gp.y, 0).normalize();
    t.set(gp.x === 0 ? 0 : (gp.x < 0 ? r.y : -r.y), gp.x < 0 ? -r.x : r.x, 0).normalize();
    if (t.y < 0) t.negate();
    x.crossVectors(t, Z).normalize();
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, t, Z));
    g.scale.setScalar(g.userData.sc);
    g.position.set(gp.x - r.x * 0.008 - t.x * 0.095, gp.y - r.y * 0.008 - t.y * 0.095, gp.z + 0.048);
  }
}
function pointBone(bone, child, targetWorld) {
  bone.updateMatrixWorld(true);
  const a = bone.getWorldPosition(new THREE.Vector3());
  const b = child.getWorldPosition(new THREE.Vector3());
  const cur = b.clone().sub(a).normalize();
  const des = targetWorld.clone().sub(a).normalize();
  if (cur.lengthSq() < 1e-8 || des.lengthSq() < 1e-8) return;
  const qw = new THREE.Quaternion().setFromUnitVectors(cur, des);
  const wq = bone.getWorldQuaternion(new THREE.Quaternion());
  const nw = qw.multiply(wq);
  const pq = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(pq.invert().multiply(nw));
  bone.updateMatrixWorld(true);
}
function mergeGeos(list) {
  // manual merge (position, normal, uv) -> indexed
  let vc = 0, ic = 0;
  for (const g of list) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), uv = new Float32Array(vc * 2);
  const idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  for (const g of list) {
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    pos.set(p.array.subarray(0, p.count * 3), vo * 3);
    if (n) nor.set(n.array.subarray(0, n.count * 3), vo * 3);
    if (u) uv.set(u.array.subarray(0, u.count * 2), vo * 2);
    if (g.index) { const gi = g.index.array; for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo; io += gi.length; }
    else { for (let i = 0; i < p.count; i++) idx[io + i] = i + vo; io += p.count; }
    vo += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// bake a warm directional + cool ambient + height term into vertex colours
const _n = new V3(), _c = new THREE.Color();
const LIT_C = [1.26, 1.09, 0.82];     // surfaces facing the afternoon sun
const SHD_C = [0.66, 0.80, 1.06];     // surfaces in shade: cool blue
function hash3(x, y, z) {
  const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return v - Math.floor(v);
}
function bakeInto(geo, key1, k1, key2, k2, amb, opts = {}) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const minY = opts.minY ?? -1, maxY = opts.maxY ?? 3;
  const jit = opts.jitter || 0, gs = opts.groundShade, neutral = !!opts.neutral, asl = opts.awningShade;
  for (let i = 0; i < p.count; i++) {
    _n.set(n.getX(i), n.getY(i), n.getZ(i)).normalize();
    let l = amb;
    l += Math.max(0, _n.dot(key1)) * k1;
    l += Math.max(0, _n.dot(key2)) * k2;
    const y = p.getY(i);
    const hf = opts.heightGain ? clamp((y - minY) / (maxY - minY), 0, 1) * opts.heightGain : 0;
    l = l * (1 - (opts.heightGain ? 0.35 : 0)) + hf * 0.35 + (opts.heightGain ? 0 : 0);
    if (jit) l *= 1 + (hash3(p.getX(i), p.getY(i), p.getZ(i)) - 0.5) * 2 * jit;
    if (gs) {                                        // the buildings on the sun side throw their shadow over the road
      let t = clamp((p.getX(i) - gs.x0) / (gs.x1 - gs.x0), 0, 1);
      t = t * t * (3 - 2 * t);                       // soft edge, flat inside the shadow
      l *= gs.min + (1 - gs.min) * t;
    }
    if (asl) {                                       // shade thrown by the shop awnings
      const vx = p.getX(i), vz = p.getZ(i);
      let f = 1;
      for (let a = 0; a < asl.length; a++) {
        const q = asl[a];
        if (vz < q.z0 || vz > q.z1 || vx < q.lo || vx > q.hi) continue;
        const t = (vx - q.lo) / (q.hi - q.lo);
        const d = q.wall > (q.lo + q.hi) / 2 ? 1 - t : t;      // 0 at the wall, 1 at the awning tip
        const edge = Math.min(1, Math.min(vz - q.z0, q.z1 - vz) * 5);
        f = Math.min(f, 1 - 0.30 * Math.pow(d, 0.75) * edge);
      }
      l *= f;
    }
    l = clamp(l, opts.floorL ?? 0.42, 1.22);
    const tint = opts.tint;
    let bt = 1, bw = 0;
    if (opts.perBuilding) { bt = 0.74 + hash3(Math.round(p.getZ(i) / 9) * 13.7, 3.1, 0) * 0.28; bw = (bt - 0.74) / 0.28; }
    const t = neutral ? 1 : clamp((l - 0.40) / 0.55, 0, 1);
    col[i * 3]     = l * (SHD_C[0] + (LIT_C[0] - SHD_C[0]) * t) * (tint ? tint[0] : 1) * bt * (1 + bw * 0.06);
    col[i * 3 + 1] = l * (SHD_C[1] + (LIT_C[1] - SHD_C[1]) * t) * (tint ? tint[1] : 1) * bt;
    col[i * 3 + 2] = l * (SHD_C[2] + (LIT_C[2] - SHD_C[2]) * t) * (tint ? tint[2] : 1) * bt * (1 - bw * 0.07);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ---------------------------------------------------------------- the van interior
let hang = null;
const van = new THREE.Group();
// soft elliptical shadow under the van (radial gradient, no hard edge)
function makeBlobShadow() {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const x = cv.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, S * 0.05, S / 2, S / 2, S * 0.5);
  g.addColorStop(0, 'rgba(0,0,0,0.52)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.30)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 5.6),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, color: 0x000000 }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(0, 0.018, 0.35);
  m.renderOrder = 1;
  return m;
}
scene.add(van);

const CAB = {
  floorY: 0.46, roofY: 2.18, halfW: 0.76,
  front: -1.50, rear: 3.06, cabZ: 0.45,
  doorZ0: 0.62, doorZ1: 1.86,
  cam: new V3(-0.42, 1.62, -0.18)
};

let CABIN_MODEL = null;
const CAB_CLIP = [];
function mergeCabin(root) {
  const parts = [];
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(van.matrixWorld).invert();
  root.traverse(m => {
    if (!m.isMesh || !m.visible) return;
    const rel = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    parts.push({ g: m.geometry, rel, col: (m.material && m.material.color) ? m.material.color.clone() : new THREE.Color(0x2a2a2e) });
  });
  let vc = 0, ic = 0;
  for (const p of parts) { vc += p.g.attributes.position.count; ic += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), col = new Float32Array(vc * 3);
  const idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  const v = new V3(), nm = new THREE.Matrix3();
  for (const p of parts) {
    const P = p.g.attributes.position, N = p.g.attributes.normal;
    nm.getNormalMatrix(p.rel);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(p.rel);
      pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
      if (N) v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else v.set(0, 1, 0);
      nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
      col[(vo + i) * 3] = 0.23 + p.col.r * 1.42;
      col[(vo + i) * 3 + 1] = 0.225 + p.col.g * 1.42;
      col[(vo + i) * 3 + 2] = 0.215 + p.col.b * 1.42;
    }
    if (p.g.index) { const gi = p.g.index.array; for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo; io += gi.length; }
    else { for (let i = 0; i < P.count; i++) idx[io + i] = i + vo; io += P.count; }
    vo += P.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide,
    clippingPlanes: CAB_CLIP.slice(), clipShadows: true
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.name = 'cabinMerged';
  return mesh;
}

function cullThin(obj, test, maxH) {
  const g = obj.geometry, pos = g.attributes.position, idx = g.index;
  const n = idx ? idx.count : pos.count, out = [];
  const A = new V3(), B = new V3(), C = new V3();
  for (let i = 0; i < n; i += 3) {
    const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
    A.fromBufferAttribute(pos, a).applyMatrix4(obj.matrixWorld);
    B.fromBufferAttribute(pos, b).applyMatrix4(obj.matrixWorld);
    C.fromBufferAttribute(pos, c).applyMatrix4(obj.matrixWorld);
    if (test((A.x + B.x + C.x) / 3, (A.y + B.y + C.y) / 3, (A.z + B.z + C.z) / 3)) {
      const long = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A));
      const area = Math.abs(new V3().subVectors(B, A).cross(new V3().subVectors(C, A)).length()) * 0.5;
      if (long > 1e-6 && (2 * area / long) < maxH) continue;   // needle-thin: a sliver, not frame
    }
    out.push(a, b, c);
  }
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', pos);
  if (g.attributes.normal) ng.setAttribute('normal', g.attributes.normal);
  if (g.attributes.uv) ng.setAttribute('uv', g.attributes.uv);
  ng.setIndex(out);
  obj.geometry = ng;
  return n / 3 - out.length / 3;
}

function cullTris(obj, test) {
  const g = obj.geometry, pos = g.attributes.position, idx = g.index;
  const n = idx ? idx.count : pos.count;
  const v = new V3(), out = [];
  for (let i = 0; i < n; i += 3) {
    const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
    let cx = 0, cy = 0, cz = 0;
    for (const k of [a, b, c]) { v.fromBufferAttribute(pos, k); v.applyMatrix4(obj.matrixWorld); cx += v.x; cy += v.y; cz += v.z; }
    if (test(cx / 3, cy / 3, cz / 3)) continue;
    out.push(a, b, c);
  }
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', pos);
  if (g.attributes.normal) ng.setAttribute('normal', g.attributes.normal);
  if (g.attributes.uv) ng.setAttribute('uv', g.attributes.uv);
  ng.setIndex(out);
  obj.geometry = ng;
  return n / 3 - out.length / 3;
}

function loadCabinModel() {
  gltfLoader.load('assets/van/cabin.glb', g => {
    const o = g.scene;
    o.rotation.y = Math.PI;
    o.scale.setScalar(0.85);
    o.position.set(0, 0, 0.56);
    renderer.localClippingEnabled = true;
    const clip = new THREE.Plane(new V3(0, 0, -1), 0.52);
    const clipF = new THREE.Plane(new V3(0, 0, 1), 1.34);
    CAB_CLIP[0] = clip; CAB_CLIP[1] = clipF;
    // drop every triangle of the imported shell that sits inside the cab volume: the model's
    // inner faces read as a black wedge across the right window and are never needed (we build our own cabin)
    {
      o.updateMatrixWorld(true);
      let big = null, best = -1;
      o.traverse(m => {
        if (m.isMesh && m.geometry && m.geometry.attributes.position) {
          const n = m.geometry.attributes.position.count;
          if (n > best) { best = n; big = m; }
        }
      });
      if (big && big.geometry.index) {
        const g = big.geometry, pos = g.attributes.position, idx = g.index;
        const w = new V3(), keep = [];
        for (let t = 0; t < idx.count; t += 3) {
          let drop = false;
          for (let k = 0; k < 3; k++) {
            const vi = idx.getX(t + k);
            w.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)); big.localToWorld(w);
            if (w.x > -0.80 && w.x < 0.79 && w.y > 1.34 && w.y < 1.75 && w.z > -0.90 && w.z < 0.02) { drop = true; break; }
          }
          if (!drop) keep.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2));
        }
        g.setIndex(keep);
      }
    }
    const junk = [];
    o.traverse(m => { if (m.isLight) junk.push(m); });
    junk.forEach(l => l.parent && l.parent.remove(l));
    o.traverse(m => {
      if (!m.isMesh) return;
      m.frustumCulled = false;
      if (/Door_Slide_skin|Door_RL_skin|Door_RR_skin|3DGeom-141|3DGeom-16/.test(m.name || '')) { m.visible = false; return; }
      const src = m.material; if (!src) return;
      const n = src.name || '';
      let hex = 0x35373c;
      if (/plastic_dash/.test(n)) hex = 0x14151a;
      else if (/seat_fabric2/.test(n)) hex = 0x22262c;
      else if (/seat_fabric1/.test(n)) hex = 0x3a3f48;
      else if (/interior/.test(n)) hex = 0x2e2219;
      else if (/DoorInner/.test(n)) hex = 0x33251c;
      else if (/BlackTrim/.test(n)) hex = 0x362820;
      else if (/transit_lod0/.test(n)) hex = 0x26282d;
      m.material = new THREE.MeshStandardMaterial({
        color: hex, roughness: 0.9, metalness: 0.0,
        side: THREE.DoubleSide, envMapIntensity: 0.15,
        clippingPlanes: [clip, clipF], clipShadows: true
      });
    });
    CABIN_MODEL = o;
    van.add(o);
    o.updateMatrixWorld(true);
    const glassMesh = o.getObjectByName('Mesh_0001_1');
    if (glassMesh) glassMesh.visible = false;       // model windscreen: opaque; we use our own glass
    const shell = o.getObjectByName('Mesh_0001');
    if (shell) cullTris(shell, (x, y, z) => z < -0.45 && y > 1.08 && y < 1.78 && Math.abs(x) < 0.86);
    o.updateMatrixWorld(true);
    const merged = mergeCabin(o);
    van.remove(o);
    van.add(merged);
    // the model's dash mesh (3DGeom-16) is hidden above; this clears the bulkhead that sat in front of ours
    cullTris(merged, (x, y, z) => z < -0.30 && y > 0.52 && y < 1.36 && x > -1.02 && x < 0.95);
    // stray sliver across the driver's door glass (reads as a black crack in the frame)
    cullTris(merged, (x, y, z) => x < -0.68 && y > 1.30 && y < 1.95 && z > -1.25 && z < -0.10);
    // same sliver, passenger side: needle-thin faces only, so the frame stays
    cullThin(merged, (x, y, z) => x > 0.58 && y > 1.22 && y < 2.05 && z > -1.35 && z < -0.02, 0.009);
  }, undefined, () => {});
}


// ---- a hand that actually wraps the rim: palm, four 3-joint fingers, thumb, wrist, forearm
function segGeo(a, b, r1, r2, radial) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 1e-5) return null;
  const g = new THREE.CylinderGeometry(r2, r1, len, radial || 7, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return g;
}
function joint(p, r) {
  const g = new THREE.SphereGeometry(r, 7, 5);
  g.translate(p.x, p.y, p.z);
  return g;
}
function handGeo(side) {
  const R = 0.186, TR = 0.0225, RING = TR + 0.0088;
  const th = side > 0 ? 0.55 : Math.PI - 0.55;
  const n = new THREE.Vector3(Math.cos(th), Math.sin(th), 0);
  const t = new THREE.Vector3(-Math.sin(th), Math.cos(th), 0);
  const b = new THREE.Vector3(0, 0, 1);
  const C = n.clone().multiplyScalar(R);
  const gs = [];
  const at = (phi, along) => C.clone()
    .add(n.clone().multiplyScalar(Math.cos(phi) * RING))
    .add(b.clone().multiplyScalar(Math.sin(phi) * RING))
    .add(t.clone().multiplyScalar(along));
  // palm: slab on the driver's side of the rim, tilted along the tube
  const palm = new THREE.SphereGeometry(0.038, 12, 9);
  palm.applyMatrix4(new THREE.Matrix4().makeScale(1.0, 1.45, 0.60));
  palm.applyMatrix4(new THREE.Matrix4().makeBasis(t, n, b));
  const pc = C.clone().add(n.clone().multiplyScalar(-0.004)).add(b.clone().multiplyScalar(0.040));
  palm.translate(pc.x, pc.y, pc.z);
  gs.push(palm);
  // four fingers, each three joints, curled over the far side of the tube
  for (let f = 0; f < 4; f++) {
    const along = (f - 1.5) * 0.0195;
    const rad = 0.0078 - f * 0.0006;
    const phis = [1.15, 0.62, 0.06, -0.62, -1.28, -1.92, -2.45];
    let prev = at(phis[0], along);
    for (let i = 1; i < phis.length; i++) {
      const p2 = at(phis[i], along);
      const sg = segGeo(prev, p2, rad, rad * 0.90);
      if (sg) gs.push(sg);
      gs.push(joint(p2, rad * 0.96));
      prev = p2;
    }
  }
  // thumb: lies along the near face, pointing in toward the wheel centre
  const t0 = C.clone().add(n.clone().multiplyScalar(-0.030)).add(b.clone().multiplyScalar(0.052)).add(t.clone().multiplyScalar(side * 0.006));
  const t1 = C.clone().add(n.clone().multiplyScalar(-0.062)).add(b.clone().multiplyScalar(0.050));
  const t2 = C.clone().add(n.clone().multiplyScalar(-0.092)).add(b.clone().multiplyScalar(0.034));
  const s1 = segGeo(t0, t1, 0.0105, 0.0094, 7); if (s1) gs.push(s1);
  const s2 = segGeo(t1, t2, 0.0094, 0.0080, 7); if (s2) gs.push(s2);
  gs.push(joint(t1, 0.0100), joint(t2, 0.0084));
  // wrist + forearm running back behind the dash
  const w0 = pc.clone().add(b.clone().multiplyScalar(0.020)).add(n.clone().multiplyScalar(-0.030));
  const dArm = new THREE.Vector3(side * 0.22, -1.0, 0.34).normalize();
  const w1 = w0.clone().add(dArm.clone().multiplyScalar(0.155));
  const w2 = w1.clone().add(dArm.clone().multiplyScalar(0.52).add(new THREE.Vector3(0, 0, 0.10)));
  const s3 = segGeo(w0, w1, 0.017, 0.021, 9); if (s3) gs.push(s3);
  const s4 = segGeo(w1, w2, 0.021, 0.028, 9); if (s4) gs.push(s4);
  gs.push(joint(w1, 0.021));

  return mergeGeos(gs.filter(Boolean));
}

let CAMSCREEN = null;
// ---------------------------------------------------------------- driver: wheel, hands, dash screen
let WHEEL = null;
function buildDriver() {
  const rubber = new THREE.MeshLambertMaterial({ color: 0x1a1c20 });
  const skin = new THREE.MeshLambertMaterial({ color: 0x8d6748 });
  const nail = new THREE.MeshLambertMaterial({ color: 0xb08a70 });
  const grp = new THREE.Group();
  grp.position.set(-0.30, 1.21, -0.79);
  grp.rotation.x = -0.52;
  // rim + spokes + hub in one geometry
  const parts = [];
  // ---- one merged, vertex-coloured wheel (a single draw call)
  const WC = { rim: 0x2a2622, gloss: 0x4a4239, stitch: 0x6b5f51, spoke: 0x24201d, hub: 0x1e1a18, horn: 0x4a4c50 };
  const RR = 0.174, TT = 0.016;                       // 38 cm across, 3.2 cm tube
  const wp = [];
  const paint = (g, hex) => {
    const c = new THREE.Color(hex).convertSRGBToLinear();
    const a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  wp.push(paint(new THREE.TorusGeometry(RR, TT, 10, 36), WC.rim));
  { const g = new THREE.TorusGeometry(RR, TT * 1.02, 8, 12, Math.PI * 0.42); g.rotateZ(Math.PI * 0.29); wp.push(paint(g, WC.gloss)); }
  for (let i = 0; i < 26; i++) {
    const g = new THREE.BoxGeometry(0.0035, 0.011, 0.0035);
    g.translate(0, -(RR - TT * 0.55), TT * 0.62);
    g.rotateZ(i / 26 * Math.PI * 2);
    wp.push(paint(g, WC.stitch));
  }
  { const L = RR - TT - 0.045;
    for (const a of [0, Math.PI * 0.66, Math.PI * 1.34]) {
      const g = new THREE.CylinderGeometry(0.0125, 0.020, L, 8);
      g.rotateZ(-Math.PI / 2); g.translate(0.045 + L / 2, 0, 0); g.rotateZ(a);
      wp.push(paint(g, WC.spoke));
    } }
  { const h = new THREE.CylinderGeometry(0.045, 0.045, 0.030, 20); h.rotateX(Math.PI / 2); wp.push(paint(h, WC.hub)); }
  { const hb = new THREE.CylinderGeometry(0.020, 0.020, 0.014, 16); hb.rotateX(Math.PI / 2); hb.translate(0, 0, 0.021); wp.push(paint(hb, WC.horn)); }
  const wheel = new THREE.Mesh(mergeGeosC(wp), new THREE.MeshBasicMaterial({ vertexColors: true }));
  grp.add(wheel);

  van.add(grp);
  WHEEL = grp;
  if (NOPW) grp.visible = false;
  // dashboard screen with a lit display
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 84;
  const cx = cv.getContext('2d');
  cx.fillStyle = '#061018'; cx.fillRect(0, 0, 128, 84);
  const g2 = cx.createLinearGradient(0, 0, 0, 84);
  g2.addColorStop(0, 'rgba(60,200,235,.30)'); g2.addColorStop(1, 'rgba(20,90,140,.12)');
  cx.fillStyle = g2; cx.fillRect(4, 4, 120, 76);
  cx.strokeStyle = '#54d8f2'; cx.lineWidth = 3;
  cx.beginPath(); cx.moveTo(8, 58); cx.lineTo(34, 52); cx.lineTo(52, 60); cx.lineTo(76, 34); cx.lineTo(96, 40); cx.lineTo(120, 22); cx.stroke();
  cx.fillStyle = '#8ce8ff'; cx.font = 'bold 17px sans-serif'; cx.fillText('مشوار', 8, 22);
  cx.fillStyle = '#eaf7ff'; cx.font = 'bold 22px sans-serif'; cx.fillText('٧٠', 92, 74);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.125), new THREE.MeshBasicMaterial({ map: tex }));
  scr.position.set(0.155, 1.172, -1.148);
  scr.rotation.set(-0.16, 0.10, 0);
  van.add(scr);
  const bez = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.15, 0.02), rubber);
  { const foot = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.035), rubber); foot.position.set(0.155, 1.128, -1.150); van.add(foot); }
  bez.position.set(0.155, 1.172, -1.164);
  bez.rotation.set(-0.16, 0.10, 0);
  van.add(bez);
  CAMSCREEN = scr;
}

const NODOOR = location.search.indexOf('nodoor') >= 0;
const NOPW = location.search.indexOf('nopw') >= 0;
const NOCAB = location.search.indexOf('nocab') >= 0;
function buildCabin() {
  const b = new Batcher();
  const M = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(
    new V3(x, y, z), new Q().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1));
  const C = CAB;
  const H = C.roofY - C.floorY;
  const REAL = true;   // real cabin model supplies dash, wheel, gear, front seats

  // ================= rear body: built to the real front cabin's dimensions
  const FW = C.halfW;                 // inner face of the side walls (matches the model)
  const WT = 0.055;                   // wall thickness
  const SILL = C.floorY + 0.56;       // window sill
  const HEAD = C.roofY - 0.30;        // top of the window band
  const Z0 = C.cabZ, Z1 = C.rear;
  const mid = (a, bb) => (a + bb) / 2;

  // ---- floor, aisle mat, step well under the sliding door
  b.add('floor', box(2 * FW + 0.02, 0.06, Z1 - Z0, 0.9), M(0, C.floorY - 0.03, mid(Z0, Z1)));
  b.add('dark', box(0.36, 0.014, Z1 - Z0 - 0.34, 0.5), M(0.44, C.floorY + 0.008, mid(Z0, Z1) + 0.14));
  b.add('metal', box(0.44, 0.05, C.doorZ1 - C.doorZ0 - 0.04, 0.5), M(FW + 0.2, C.floorY - 0.30, mid(C.doorZ0, C.doorZ1)));
  b.add('metal', box(0.44, 0.30, 0.04, 0.5), M(FW + 0.2, C.floorY - 0.15, C.doorZ0 + 0.02));
  b.add('metal', box(0.44, 0.30, 0.04, 0.5), M(FW + 0.2, C.floorY - 0.15, C.doorZ1 - 0.02));

  // ---- one continuous crowned headliner: over the cab and back to the rear doors
  {
    const N = 7, HW = FW + 0.02;
    const yy = (x) => C.roofY + 0.055 * (1 - Math.pow(x / HW, 2));
    const zA = -0.98, zB = Z1;
    for (let i = 0; i < N; i++) {
      const x0 = -HW + (2 * HW) * i / N, x1 = -HW + (2 * HW) * (i + 1) / N;
      const sl = Math.atan2(yy(x1) - yy(x0), x1 - x0);
      b.add('headliner', box((x1 - x0) + 0.006, 0.028, zB - zA, 1.0),
        M(mid(x0, x1), mid(yy(x0), yy(x1)), mid(zA, zB), 0, 0, -sl));
    }
    // front header: slopes from the top of the windscreen up to the roof
    const hz0 = -1.38, hz1 = zA, hy0 = 2.00, hy1 = C.roofY;
    const hl = Math.hypot(hz1 - hz0, hy1 - hy0);
    b.add('lampOn', box(0.180, 0.018, 0.090, 0.5), M(0, C.roofY - 0.020, 0.35));
    { const dl = new THREE.PointLight(0xfff3dc, 0.5, 2.5, 2); dl.position.set(0, C.roofY - 0.06, 0.35); van.add(dl); }
    for (let ri = 0; ri < 3; ri++) b.add('headliner', box(2 * HW - 0.04, 0.015, 0.030, 1.0), M(0, C.roofY - 0.014, -0.15 + ri * 1.05));
    b.add('headliner', box(2 * HW, 0.03, hl + 0.02, 1.0),
      M(0, mid(hy0, hy1), mid(hz0, hz1), 0, -Math.atan2(hy1 - hy0, hz1 - hz0), 0));
    // A-pillars and door frame posts (the model's are paper-thin)
    for (const sgn of [-1, 1]) {
      b.add('vinyl', box(0.042, 1.02, 0.042, 0.7), M(sgn * 0.855, 1.63, -1.15, 0, 0.19, 0));
      b.add('vinyl', box(0.06, 1.00, 0.06, 0.7), M(sgn * 0.845, 1.60, -0.04, 0, 0.02, 0));
      b.add('vinyl', box(0.05, 0.06, 1.14, 0.7), M(sgn * 0.855, 1.87, -0.59));
    }
    // sun visors
    for (const sx of [-0.34, 0.32]) {
      b.add('dashFace', box(0.30, 0.016, 0.13, 0.4), M(sx, C.roofY - 0.045, -0.88, 0, -0.22, 0));
      b.add('dashFace', box(0.032, 0.055, 0.034, 0.3), M(sx + 0.10, C.roofY - 0.012, -0.83));
    }
    // front door glass + frames, and a beige interior lining above the window line
    for (const sgn of (NODOOR ? [-1] : [-1, 1])) {
      const g = new THREE.PlaneGeometry(0.94, 0.58);
      g.rotateY(sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
      b.add('glass', g, M(sgn * (FW + 0.03), 1.425, -0.56));
      // door header: closes the gap between the top of the glass and the roof rail
      b.add('vinyl', box(0.052, 0.115, 1.16, 0.7), M(sgn * 0.845, 1.775, -0.57));
      b.add('vinyl', box(0.044, 0.052, 1.16, 0.6), M(sgn * 0.848, 1.700, -0.57));
      // beige lining over the body above the window band, so no black cavity shows from inside
      b.add('headliner', box(0.016, C.roofY - 1.80, 1.30, 0.9), M(sgn * (FW - 0.030), mid(1.80, C.roofY), -0.56));
    }
  }

  // ---- side walls: lower panel, window band with pillars and glass, upper rail
  const winL = [[Z0 + 0.07, 1.30], [1.39, 2.12], [2.21, 2.99]];
  const winR = [[1.95, 2.50], [2.59, 2.99]];
  const doorHole = [C.doorZ0, C.doorZ1];
  function subtract(z0, z1, holes) {
    let segs = [[z0, z1]];
    for (const [h0, h1] of holes) {
      const out = [];
      for (const [a, bb] of segs) {
        if (h1 <= a || h0 >= bb) { out.push([a, bb]); continue; }
        if (h0 > a) out.push([a, h0]);
        if (h1 < bb) out.push([h1, bb]);
      }
      segs = out;
    }
    return segs.filter(s => s[1] - s[0] > 0.015);
  }
  function glazing(sgn, wins) {
    const x = sgn * FW;
    for (const [a, z1] of wins) {
      const L = z1 - a, zc = mid(a, z1), ycen = mid(SILL, HEAD), Hh = HEAD - SILL;
      const g = new THREE.PlaneGeometry(L - 0.015, Hh - 0.015);
      g.rotateY(sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
      b.add('glass', g, M(x - sgn * 0.008, ycen, zc));
      const t = 0.038;
      b.add('dark', box(WT + 0.014, t, L, 0.4), M(x, HEAD - t / 2, zc));
      b.add('dark', box(WT + 0.014, t, L, 0.4), M(x, SILL + t / 2, zc));
      b.add('dark', box(WT + 0.014, Hh, t, 0.4), M(x, ycen, a + t / 2));
      b.add('dark', box(WT + 0.014, Hh, t, 0.4), M(x, ycen, z1 - t / 2));
      b.add('metal', box(0.075, 0.028, L, 0.4), M(x - sgn * 0.045, SILL - 0.018, zc));
    }
  }
  function sideWall(sgn, wins, door) {
    const x = sgn * FW;
    const holes = door ? [door] : [];
    for (const [a, bb] of subtract(Z0, Z1, holes)) {
      b.add('panel', box(WT, SILL - C.floorY, bb - a, 0.9), M(x, mid(C.floorY, SILL), mid(a, bb)));
      b.add('fabricR', box(0.016, 0.06, bb - a, 0.5), M(x - sgn * (WT / 2 + 0.008), SILL - 0.055, mid(a, bb)));
      b.add('fabricB', box(0.016, 0.042, bb - a, 0.5), M(x - sgn * (WT / 2 + 0.008), SILL - 0.11, mid(a, bb)));
    }
    b.add('panel', box(WT, C.roofY - HEAD, Z1 + 1.02, 0.9), M(x, mid(HEAD, C.roofY), mid(-1.02, Z1)));
    for (const [a, bb] of subtract(Z0, Z1, holes.concat(wins)))
      b.add('vinyl', box(WT, HEAD - SILL, bb - a, 0.9), M(x, mid(SILL, HEAD), mid(a, bb)));
    glazing(sgn, wins);
    if (door) {
      const d0 = door[0], d1 = door[1];
      b.add('vinyl', box(WT + 0.02, 0.045, d1 - d0, 0.4), M(x, HEAD - 0.022, mid(d0, d1)));
      b.add('vinyl', box(WT + 0.02, HEAD - C.floorY, 0.045, 0.4), M(x, mid(C.floorY, HEAD), d0));
      b.add('vinyl', box(WT + 0.02, HEAD - C.floorY, 0.045, 0.4), M(x, mid(C.floorY, HEAD), d1));
    }
  }
  sideWall(-1, winL, null);
  sideWall(1, winR, doorHole);

  // ---- rear doors with two windows
  {
    const z = Z1;
    b.add('panel', box(2 * FW, SILL - C.floorY, WT, 0.9), M(0, mid(C.floorY, SILL), z));
    b.add('panel', box(2 * FW, C.roofY - HEAD, WT, 0.9), M(0, mid(HEAD, C.roofY), z));
    b.add('panel', box(0.11, HEAD - SILL, WT, 0.9), M(0, mid(SILL, HEAD), z));
    for (const s of [-1, 1]) b.add('panel', box(0.09, HEAD - SILL, WT, 0.9), M(s * (FW - 0.045), mid(SILL, HEAD), z));
    for (const s of [-1, 1]) {
      const g = new THREE.PlaneGeometry(FW - 0.16, HEAD - SILL - 0.02);
      b.add('glass', g, M(s * mid(0.05, FW - 0.09), mid(SILL, HEAD), z - 0.008));
      b.add('dark', box(0.03, HEAD - SILL, 0.03, 0.4), M(s * 0.075, mid(SILL, HEAD), z - 0.01));
    }
    b.add('dark', box(0.03, HEAD - SILL, 0.03, 0.4), M(0, mid(SILL, HEAD), z - 0.01));
    b.add('metal', box(0.03, 0.20, 0.03, 0.4), M(-0.16, SILL - 0.14, z - 0.02));
    b.add('metal', box(0.03, 0.20, 0.03, 0.4), M(0.16, SILL - 0.14, z - 0.02));
  }

  // ---- the hoop that joins the rear body to the real front cabin
  b.add('panel', box(2 * FW + 0.02, 0.10, 0.06, 0.9), M(0, C.roofY - 0.05, Z0));
  for (const s of [-1, 1]) b.add('panel', box(0.05, C.roofY - C.floorY, 0.06, 0.9), M(s * (FW - 0.025), mid(C.floorY, C.roofY), Z0));

  // windscreen glass inside the real cab frame, with a rubber seal so its edge reads
  b.add('glass', new THREE.PlaneGeometry(1.26, 0.74), M(0, 1.48, -1.30));

  // ================= dashboard: moulded pad, recessed binnacle, centre stack, glovebox
  {
    const DW = 0.77;
    // fascia + close-out under it + side cheeks (the model's dash is culled, this is the dash)
    b.add('padTop', box(2 * DW, 0.20, 0.10, 0.8), M(0, 1.030, -1.090, 0, 0.09, 0));
    b.add('dashFace', box(2 * DW, 0.24, 0.10, 0.8), M(0, 0.830, -1.090, 0, 0.09, 0));
    b.add('plastic', box(2 * DW + 0.02, 0.44, 0.12, 0.8), M(0, 0.680, -1.100, 0, 0.05, 0));
    for (const sx of [-1, 1]) b.add('dashFace', box(0.06, 0.46, 0.32, 0.6), M(sx * (DW - 0.02), 0.975, -1.060));
    // beige upper pad (crowned) + cowl lip along the windscreen base
    const pg = pad(2 * DW, 0.22, 0.062, 0.10, 0.022);
    pg.rotateX(-Math.PI / 2);
    b.add('padTop', pg, M(0, 1.128, -1.215, 0, -0.07, 0));
    b.add('padTop', box(2 * DW, 0.05, 0.20, 0.6), M(0, 1.150, -1.335, 0, -0.34, 0));
    b.add('dashFace', box(2 * DW, 0.035, 0.02, 0.5), M(0, 1.094, -1.098));
    // dark closeout behind the binnacle (hides the culled model) + column shroud
    b.add('plastic', box(1.56, 0.28, 0.03, 0.6), M(0, 0.845, -1.102));
    b.add('plastic', box(0.115, 0.115, 0.34, 0.5), M(-0.42, 1.045, -0.900, 0, 0.10, 0));
    // instrument binnacle hood behind the wheel
    b.add('plastic', box(0.50, 0.030, 0.13, 0.5), M(-0.42, 1.272, -1.060, 0, -0.24, 0));
    for (const sx of [-1, 1]) b.add('plastic', box(0.035, 0.11, 0.16, 0.5), M(-0.42 + sx * 0.27, 1.092, -1.075, 0, -0.24, 0));
    // binnacle: dark housing + a lit cluster face (canvas texture, readable numbers)
    b.add('plastic', box(0.52, 0.20, 0.03, 0.5), M(-0.42, 1.196, -1.070, 0, -0.16, 0));
    {
      const cc = document.createElement('canvas'); cc.width = 640; cc.height = 200;
      const q = cc.getContext('2d');
      q.fillStyle = '#0b0e12'; q.fillRect(0, 0, 640, 200);
      const dial = (cx, cy, r, max, val, label) => {
        q.strokeStyle = '#39414b'; q.lineWidth = 5; q.beginPath(); q.arc(cx, cy, r, 0, 7); q.stroke();
        for (let i = 0; i <= max; i += max / 6) {
          const a = Math.PI * 0.80 + (i / max) * Math.PI * 1.40;
          const x1 = cx + Math.cos(a) * (r - 13), y1 = cy + Math.sin(a) * (r - 13);
          const x2 = cx + Math.cos(a) * (r - 2), y2 = cy + Math.sin(a) * (r - 2);
          q.strokeStyle = i >= max * 0.85 ? '#c8402c' : '#cfd6de'; q.lineWidth = 3;
          q.beginPath(); q.moveTo(x1, y1); q.lineTo(x2, y2); q.stroke();
          q.fillStyle = '#e8eef6'; q.font = 'bold 21px sans-serif'; q.textAlign = 'center'; q.textBaseline = 'middle';
          q.fillText(String(Math.round(i)), cx + Math.cos(a) * (r - 34), cy + Math.sin(a) * (r - 34));
        }
        const av = Math.PI * 0.80 + (val / max) * Math.PI * 1.40;
        q.strokeStyle = '#e2462c'; q.lineWidth = 5; q.beginPath(); q.moveTo(cx, cy);
        q.lineTo(cx + Math.cos(av) * (r - 16), cy + Math.sin(av) * (r - 16)); q.stroke();
        q.fillStyle = '#8d97a3'; q.beginPath(); q.arc(cx, cy, 7, 0, 7); q.fill();
        q.fillStyle = '#9fb0c0'; q.font = 'bold 17px sans-serif'; q.textAlign = 'center';
        q.fillText(label, cx, cy + r - 2);
      };
      dial(150, 100, 88, 120, 58, 'كم/س');
      dial(430, 100, 62, 4, 2.4, 'بنزين');
      q.fillStyle = '#3ad07a'; q.fillRect(548, 46, 26, 16);
      q.fillStyle = '#3f7bd8'; q.fillRect(548, 74, 26, 16);
      q.fillStyle = '#e0a52c'; q.fillRect(548, 102, 26, 16);
      q.fillStyle = '#c8402c'; q.fillRect(548, 130, 26, 16);
      q.fillStyle = '#0d1116'; q.fillRect(586, 40, 46, 110);
      const tex2 = new THREE.CanvasTexture(cc); tex2.colorSpace = THREE.SRGBColorSpace;
      const cl = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.144), new THREE.MeshBasicMaterial({ map: tex2, toneMapped: false }));
      cl.position.set(-0.42, 1.196, -1.050); cl.rotation.set(-0.16, 0, 0);
      van.add(cl);
    }
    b.add('bulb', box(0.010, 0.010, 0.004, 0.2), M(-0.425, 1.045, -1.038));
    // centre stack: head unit, knobs, vents, hazard
    b.add('plastic', box(0.40, 0.26, 0.02, 0.5), M(0.26, 0.925, -1.078));
    b.add('plastic', box(0.34, 0.125, 0.055, 0.4), M(0.26, 1.075, -1.060));
    b.add('chrome', new THREE.CylinderGeometry(0.017, 0.017, 0.02, 10), M(0.130, 1.075, -1.026, 0, Math.PI / 2, 0));
    b.add('chrome', new THREE.CylinderGeometry(0.017, 0.017, 0.02, 10), M(0.390, 1.075, -1.026, 0, Math.PI / 2, 0));
    for (let i = 0; i < 3; i++) {
      b.add('plastic', new THREE.CylinderGeometry(0.024, 0.024, 0.028, 12), M(0.155 + i * 0.105, 0.960, -1.055, 0, Math.PI / 2, 0));
      b.add('chrome', new THREE.CylinderGeometry(0.026, 0.026, 0.006, 12), M(0.155 + i * 0.105, 0.960, -1.043, 0, Math.PI / 2, 0));
    }
    b.add('plastic', box(0.075, 0.045, 0.02, 0.4), M(0.26, 0.880, -1.062));
    for (const vx of [0.145, 0.375]) {
      b.add('chrome', box(0.125, 0.062, 0.020, 0.4), M(vx, 1.125, -1.070));
      b.add('plastic', box(0.108, 0.048, 0.012, 0.4), M(vx, 1.125, -1.060));
      for (let k = 0; k < 4; k++) b.add('chrome', box(0.100, 0.005, 0.008, 0.3), M(vx, 1.111 + k * 0.010, -1.056));
    }
    // glovebox with a chrome catch, and a grab handle on the passenger side
    b.add('plastic', box(0.120, 0.040, 0.020, 0.4), M(0.60, 1.100, -1.062));
    b.add('dark', box(0.110, 0.030, 0.010, 0.4), M(0.60, 1.100, -1.056));
    b.add('dashFace', box(0.140, 0.014, 0.055, 0.4), M(0.60, 1.060, -1.045));
    b.add('dashFace', box(0.28, 0.24, 0.02, 0.6), M(0.60, 0.970, -1.080));
    b.add('padTop', box(0.30, 0.008, 0.02, 0.4), M(0.60, 1.095, -1.075));
    b.add('chrome', box(0.09, 0.022, 0.022, 0.4), M(0.60, 1.050, -1.065));
    b.add('chrome', box(0.16, 0.020, 0.024, 0.4), M(0.56, 1.052, -1.030));
    for (const sx of [-1, 1]) b.add('chrome', box(0.016, 0.020, 0.055, 0.3), M(0.56 + sx * 0.075, 1.036, -1.048));
    // centre mirror, wipers, cab dome light
    b.add('plastic', box(0.30, 0.085, 0.022, 0.4), M(0.04, 1.965, -1.045, 0, 0.06, 0));
    b.add('darkWarm', box(0.292, 0.088, 0.010, 0.6), M(0.04, 1.965, -1.034, 0, 0.06, 0));
    b.add('fabricB', box(0.002, 0.075, 0.002, 0.2), M(0.04, 1.900, -1.030));
    for (let bi = 0; bi < 5; bi++) b.add('bead', new THREE.SphereGeometry(0.011, 10, 8), M(0.04, 1.862 - bi * 0.024, -1.030));
  b.add('mirrorGlass', box(0.265, 0.062, 0.006, 0.4), M(0.04, 1.965, -1.028, 0, 0.06, 0));
    b.add('plastic', box(0.028, 0.055, 0.028, 0.3), M(0.04, 2.005, -1.055));
    for (const [wx2, wa] of [[-0.22, 0.30], [0.24, 0.30]]) b.add('plastic', box(0.42, 0.014, 0.012, 0.3), M(wx2, 1.115, -1.315, 0, 0, wa));
    b.add('bulb', box(0.13, 0.02, 0.07, 0.3), M(0.10, 2.108, -0.86));
    // ---- column stalks (indicator left, wiper right) off the shroud at (-0.42, 1.045, -0.90)
    for (const [sx, len] of [[-1, 0.135], [1, 0.115]]) {
      const g = new THREE.CylinderGeometry(0.0085, 0.0075, len, 6);
      g.rotateZ(Math.PI / 2);
      b.add('plastic', g, M(-0.42 + sx * (0.058 + len / 2), 1.032, -0.885, 0, 0, 0));
      b.add('plastic', box(0.030, 0.024, 0.026, 0.4), M(-0.42 + sx * (0.058 + len), 1.032, -0.878));
    }
    // ---- pedals in the footwell
    for (const [px, tilt] of [[-0.525, 0.30], [-0.385, 0.34], [-0.235, 0.46]]) {
      b.add('metal', box(0.072, 0.115, 0.012, 0.4), M(px, 0.60, -1.285, 0, tilt, 0));
      b.add('dark', box(0.062, 0.070, 0.008, 0.4), M(px, 0.605, -1.279, 0, tilt, 0));
      b.add('metal', box(0.014, 0.10, 0.014, 0.3), M(px, 0.505, -1.240, 0, 0.18, 0));
    }
    // ---- tissue box on the dash top, passenger side, one sheet pulled out
    b.add('tissue', box(0.180, 0.072, 0.100, 0.5), M(0.640, 1.176, -1.178, 0.12, -0.09, 0));
    b.add('fabricB', box(0.182, 0.020, 0.102, 0.4), M(0.640, 1.166, -1.178, 0.12, -0.09, 0));
    b.add('dark', box(0.042, 0.006, 0.022, 0.4), M(0.640, 1.213, -1.178, 0.12, -0.09, 0));
    b.add('tissue', box(0.038, 0.042, 0.024, 0.5), M(0.642, 1.232, -1.174, 0.16, 0.20, 0));
    b.add('tissue', box(0.030, 0.030, 0.012, 0.4), M(0.648, 1.258, -1.170, 0.28, 0.34, 0));
  }

  // ---- left front door: full inner card so no flat body panel shows from the driver's seat
  {
    for (const sg of (NODOOR ? [-1] : [-1, 1])) {
      const dx = sg * 0.772, iz = -0.59;
      const FX = dx - sg * 0.0275;                      // inner face of the card
      b.add('cardTop', box(0.055, 0.255, 1.10, 0.55), M(dx, 1.3125, iz));                  // upper third, lighter
      b.add('card', box(0.055, 0.695, 1.10, 0.55), M(dx, 0.8375, iz));                     // lower two thirds, darker
      b.add('cardLine', box(0.006, 0.002, 1.10, 0.4), M(FX, 1.185, iz));                   // panel joint, 35% darker

      b.add('cardDeep', box(0.020, 0.26, 0.50, 0.4), M(FX - sg * 0.010, 1.10, -0.62));     // inset panel
      b.add('cardDeep', box(0.042, 0.028, 1.10, 0.5), M(FX - sg * 0.021, 1.428, iz));      // window sill rail
      b.add('cardDeep', box(0.040, 0.036, 1.06, 0.5), M(FX - sg * 0.030, 1.432, iz));      // window-edge lip, 2 cm proud
      b.add('cardDeep', box(0.006, 0.008, 1.06, 0.4), M(FX - sg * 0.048, 1.404, iz));      // shadow line under the lip
      b.add('chrome', box(0.016, 0.035, 0.140, 0.3), M(FX - sg * 0.008, 1.330, -0.72));   // door handle 140x35, 8 proud
      b.add('chrome', new THREE.CylinderGeometry(0.0125, 0.0125, 0.014, 10), M(FX - sg * 0.010, 1.045, -0.26, 0, Math.PI / 2, 0)); // crank disc 25
      b.add('chrome', box(0.012, 0.012, 0.070, 0.3), M(FX - sg * 0.016, 1.045, -0.30));    // crank arm 70
      b.add('chrome', box(0.034, 0.020, 0.020, 0.3), M(FX - sg * 0.017, 1.390, -0.81));
      // grab handle: horizontal, 18 cm, along the door, on two stubs that touch the card
      b.add('cardDeep', new THREE.CylinderGeometry(0.011, 0.011, 0.18, 8), M(FX - sg * 0.032, 1.330, -0.60, 0, Math.PI / 2, 0));
      b.add('cardDeep', box(0.030, 0.016, 0.016, 0.3), M(FX - sg * 0.016, 1.330, -0.69));
      b.add('cardDeep', box(0.030, 0.016, 0.016, 0.3), M(FX - sg * 0.016, 1.330, -0.51));
      // armrest: 8 cm wide, 45 cm long, 6 cm proud
      b.add('card', box(0.035, 0.060, 0.40, 0.5), M(FX - sg * 0.0175, 1.150, -0.58));     // armrest 400x60, 35 proud
      b.add('cardTop', box(0.035, 0.007, 0.40, 0.5), M(FX - sg * 0.0175, 1.183, -0.58));   // its top edge, 10% lighter
      // pocket: 66 cm wide, 22 cm tall, with a raised lip
      b.add('vinylEdge', box(0.008, 0.262, 0.612, 0.5), M(FX - sg * 0.004, 1.270, -0.38));   // raised edge around the block
      b.add('vinylPanel', box(0.012, 0.250, 0.600, 0.5), M(FX - sg * 0.007, 1.270, -0.38));  // big colour block, 35% darker

      b.add('cardDeep', box(0.020, 0.026, 0.350, 0.5), M(FX - sg * 0.010, 0.610, -0.62)); // pocket lip, 10 proud, 150 above the floor
    }
    // dash top pad + trim so the dash reads as a moulded part, not a black shape
    b.add('dash', box(1.60, 0.055, 0.34, 0.6), M(-0.03, 1.115, -1.19, 0, -0.10, 0));
    b.add('dark', box(1.58, 0.030, 0.05, 0.4), M(-0.03, 1.075, -1.345, 0, -0.10, 0));
    b.add('metal', box(1.30, 0.014, 0.014, 0.3), M(-0.03, 1.140, -1.055));       // chrome edge under the screen
    for (const vx of [-0.60, 0.34]) b.add('dark', box(0.15, 0.045, 0.02, 0.4), M(vx, 1.125, -1.345));
    b.add('dark', box(0.26, 0.05, 0.10, 0.4), M(0.36, 1.145, -1.10));            // coin tray
    b.add('dark', box(0.035, 0.10, 0.035, 0.3), M(0.155, 1.115, -1.155));         // mount for the screen
  }
  // ---- cabin details: rear-view mirror, sun visor, keys in the ignition, rear curtain
  b.add('dark', box(0.018, 0.12, 0.018, 0.3), M(-0.34, 1.06, -1.00, 0.25));      // ignition barrel
  b.add('metal', box(0.028, 0.15, 0.014, 0.2), M(-0.335, 0.97, -1.01, 0.25));    // key
  b.add('dark', box(0.075, 0.10, 0.018, 0.2), M(-0.33, 0.88, -1.02, 0.25));      // fob
  b.add('metal', new THREE.CylinderGeometry(0.012, 0.012, 0.10, 6), M(-0.335, 0.93, -1.01, 0, 0.4)); // keyring
  for (let i = 0; i < 6; i++)                                                     // curtain on the rear window
    b.add('fabricR', box(0.19, 0.60, 0.014, 0.4), M(-0.50 + i * 0.20, 1.70, 2.98, 0, 0.02 * (i % 2 ? 1 : -1)));
  b.add('metal', box(0.62, 0.02, 0.02, 0.4), M(-0.5, 2.01, 2.97));                // its rail

  // ---- seats: steel frame, foam cushion, patterned fabric, backrest (rows of 2 + 1)
  const ROWS = [0.98, 1.52, 2.06, 2.60];
  const SX = [-0.54, -0.14, 0.48];
  function seatAt(x, z, fab, w) {
    const key = fab === 'fabricB' ? 'seatB' : 'seatA';
    for (const dx of [-w / 2 + 0.055, w / 2 - 0.055]) {
      b.add('metal', box(0.045, 0.34, 0.045, 0.4), M(x + dx, C.floorY + 0.17, z - 0.13));
      b.add('metal', box(0.045, 0.34, 0.045, 0.4), M(x + dx, C.floorY + 0.17, z + 0.13));
    }
    b.add('metal', box(w - 0.06, 0.03, 0.03, 0.4), M(x, C.floorY + 0.20, z - 0.13));
    b.add('metal', box(w, 0.05, 0.40, 0.5), M(x, 0.60, z));
    // foam cushion: rounded slab, front edge dipping a little
    const cg = pad(w, 0.46, 0.14, 0.07, 0.028);
    cg.rotateX(-Math.PI / 2);
    cg.rotateX(-0.045);
    b.add(key, cg, M(x, 0.795, z));
    // back + head rest in one padded piece, leaning back
    const bg = backPad(w * 0.88, 0.62, 0.125, 0.026);
    b.add(key, bg, M(x, 1.005, z + 0.262, 0, -0.13, 0));
    // stitch seam where the back meets the cushion, and across the head rest base
    const sg = new THREE.CylinderGeometry(0.014, 0.014, w * 0.86, 6);
    sg.rotateZ(Math.PI / 2);
    b.add('seatSeam', sg, M(x, 0.855, z + 0.208, 0, -0.13, 0));
    const hg = new THREE.CylinderGeometry(0.010, 0.010, w * 0.56, 6);
    hg.rotateZ(Math.PI / 2);
    b.add('seatSeam', hg, M(x, 1.145, z + 0.232, 0, -0.13, 0));
    // grab handle on the back of the seat in front
    b.add('metal', box(0.028, 0.028, 0.09, 0.4), M(x, 1.10, z + 0.33));
  }
  ROWS.forEach((z, ri) => {
    SX.forEach((x, xi) => seatAt(x, z, (ri + xi) % 2 ? 'fabricB' : 'fabricR', xi === 2 ? 0.38 : 0.42));
  });
  seatAt(-0.30, -0.30, 'fabricR', 0.44);
  // front bench next to the driver: two narrow seats
  seatAt(0.26, 0.42, 'fabricB', 0.32);
  seatAt(0.60, 0.42, 'fabricR', 0.32);

  // posters: ceiling + rear wall + lower wall panels
  for (let i = 0; i < 3; i++) {
    const g = posterGeo(0.32, 0.32, i);
    g.rotateX(Math.PI / 2);
    b.add('poster', g, M(-0.34 + i * 0.34, C.roofY + 0.052, 1.02 + (i % 2) * 0.34, 0, 0, 0));
  }
  b.add('poster', posterGeo(0.30, 0.30, 2), M(0.05, 1.30, Z1 - 0.05, Math.PI, 0, 0));
  b.add('poster', posterGeo(0.24, 0.24, 0), M(-FW + 0.045, 0.74, 2.40, -Math.PI / 2, 0, 0));
  b.add('poster', posterGeo(0.24, 0.24, 1), M(FW - 0.045, 0.74, 2.62, Math.PI / 2, 0, 0));

  // warm bulb in a small shade
  b.add('bulb', new THREE.SphereGeometry(0.05, 8, 6), M(0, C.roofY + 0.01, 1.55));
  b.add('metal', new THREE.CylinderGeometry(0.075, 0.055, 0.05, 8), M(0, C.roofY + 0.055, 1.55));

  // handrails
  for (const sgn of [-1, 1]) {
    const g = new THREE.CylinderGeometry(0.018, 0.018, Z1 - Z0 - 0.2, 6);
    g.rotateX(Math.PI / 2);
    b.add('metal', g, M(sgn * (FW - 0.085), C.roofY - 0.12, mid(Z0, Z1)));
  }
  {
    const g2 = new THREE.CylinderGeometry(0.018, 0.018, 2 * FW - 0.1, 6);
    b.add('metal', g2, M(0, C.roofY - 0.12, Z0 + 0.06, 0, 0, Math.PI / 2));
  }

  // sliding door, slid back outside the opening
  {
    const dz = mid(C.doorZ1 + 0.06, C.doorZ1 + 0.06 + (C.doorZ1 - C.doorZ0));
    b.add('panel', box(0.05, HEAD - C.floorY, C.doorZ1 - C.doorZ0, 1), M(FW + 0.20, mid(C.floorY, HEAD), dz));
    const g = new THREE.PlaneGeometry(C.doorZ1 - C.doorZ0 - 0.16, HEAD - SILL - 0.06);
    g.rotateY(-Math.PI / 2);
    b.add('glass', g, M(FW + 0.17, mid(SILL, HEAD), dz));
    b.add('metal', box(0.02, 0.02, C.doorZ1 - C.doorZ0, 0.5), M(FW + 0.17, HEAD - 0.04, dz));
    b.add('metal', box(0.03, 0.12, 0.03, 0.4), M(FW + 0.17, mid(SILL, HEAD), dz - 0.1));
  }



  // fare tray on the dash
  if (!REAL) {
    b.add('metal', box(0.26, 0.02, 0.18, 0.3), M(-0.02, 1.13, -1.14));
    b.add('metal', box(0.26, 0.05, 0.01, 0.3), M(-0.02, 1.15, -1.05));
  }

  // ================= Egyptian microbus kit, all merged into the existing cabin meshes
  {
    // 1. curtain gathered on the right, over the sliding-door window
    b.add('curtain', box(0.006, 0.78, 0.34, 0.6), M(FW - 0.030, 1.46, 1.70));
    for (let i = 0; i < 8; i++) {
      const zz = 1.525 + i * 0.0475;
      b.add('curtain', box(0.011, 0.75, 0.032, 0.5), M(FW - 0.046 - (i % 2) * 0.009, 1.46, zz, 0, 0, 0));
    }
    b.add('metal', box(0.012, 0.012, 0.86, 0.3), M(FW - 0.05, 1.845, 1.47));
    b.add('metal', box(0.012, 0.012, 0.36, 0.3), M(FW - 0.042, 1.812, 1.70));
    b.add('headliner', box(0.014, 0.014, 0.86, 0.3), M(FW - 0.05, 1.845, 1.47));
    b.add('metal', box(0.03, 0.05, 0.03, 0.3), M(FW - 0.05, 1.80, 1.09));
    b.add('metal', box(0.03, 0.05, 0.03, 0.3), M(FW - 0.05, 1.80, 1.86));

    // 2. misbaha (prayer beads) hanging off the centre mirror
    {
      const top = new V3(0.175, 1.945, -1.050);
      for (let i = 0; i < 11; i++) {
        const t = i / 10;
        const bx = top.x + Math.sin(t * 2.4) * 0.042, by = top.y - 0.030 - t * 0.165, bz = top.z + 0.012;
        b.add('metal', new THREE.SphereGeometry(0.0085, 7, 6), M(bx, by, bz));
      }
      b.add('metal', new THREE.SphereGeometry(0.0095, 7, 6), M(top.x, top.y - 0.205, top.z + 0.01));
      b.add('dark', new THREE.CylinderGeometry(0.0016, 0.0016, 0.18, 4), M(top.x + 0.012, top.y - 0.10, top.z + 0.004, 0, 0, 0.14));
    }

    // 3. small oriental rug on the dash
    {
      const g = new THREE.PlaneGeometry(0.50, 0.20);
      g.rotateX(-Math.PI / 2);
      b.add('fabricB', g, M(0.02, 1.148, -1.175, 0, -0.06, 0));
      b.add('fabricR', box(0.50, 0.004, 0.016, 0.4), M(0.02, 1.150, -1.268, 0, -0.06, 0));
      b.add('fabricR', box(0.50, 0.004, 0.016, 0.4), M(0.02, 1.150, -1.084, 0, -0.06, 0));
    }

    // 4. windscreen stickers: tried twice, read as cards floating in the street -> dropped

    // 5. clip-on fan: removed (read as a grey disc floating in the air)

    // 6. plastic flower in a cup on the dash corner
    {
      b.add('vinyl', new THREE.CylinderGeometry(0.032, 0.026, 0.075, 8), M(0.690, 1.190, -1.100));
      b.add('metal', new THREE.CylinderGeometry(0.004, 0.004, 0.10, 4), M(0.690, 1.255, -1.100, 0, 0, 0.10));
      for (let i = 0; i < 5; i++) {
        const a = i * 1.257;
        b.add('bulb', box(0.026, 0.006, 0.040, 0.3), M(0.690 + Math.cos(a) * 0.022, 1.305 + Math.sin(a) * 0.008, -1.100 + Math.sin(a) * 0.022, a, 0, 0));
      }
      b.add('fabricR', new THREE.SphereGeometry(0.011, 6, 5), M(0.690, 1.308, -1.100));
    }
  }

  // dark cap over the dash top (its own material, so the pillars can stay light)
  MATS.dashCap = new THREE.MeshLambertMaterial({ map: cabinTex('carpet', 1, 1), color: 0x4e4942, vertexColors: true });
  b.add('dashCap', box(1.50, 0.022, 0.34, 0.5), M(0, 1.148, -1.135));
  b.add('dashCap', box(1.50, 0.030, 0.05, 0.4), M(0, 1.132, -1.315, 0, 0.5, 0));   // chamfered front lip
  b.add('dashCap', box(1.50, 0.028, 0.04, 0.4), M(0, 1.126, -0.965, 0, -0.6, 0));  // chamfer at the screen edge

  const key1 = new V3(0.85, 0.35, -0.40).normalize();
  b.build(van, (g) => {
    bakeInto(g, key1, 0.62, new V3(-0.2, 0.1, -1).normalize(), 0.20, 0.30, { floorL: 0.48 });
    const p = g.attributes.position, col = g.attributes.color, NRM = g.attributes.normal;
    const OPEN = [
      [0.76, 0.62, 1.86, 0.70, 0.80],    // door: x fixed, z0..z1, y centre, y half
      [0.0, -1.44, -1.44, 1.52, 0.40],   // windshield: z fixed, x centre, x half, y half
      [-0.76, 0.45, 3.06, 0.40, 0.42],   // left window band
      [0.76, 0.45, 3.06, 0.40, 0.42]
    ];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let best = 99, bk = 0;
      for (let k = 0; k < OPEN.length; k++) {
        const o = OPEN[k];
        let d;
        if (k < 2) {
          const along = k === 0 ? clamp(z, o[1], o[2]) : clamp(x, -o[3], o[3]);
          const dy = Math.abs(y - (k === 0 ? 1.15 : 1.52)) - (k === 0 ? 0.78 : 0.40);
          d = Math.hypot(Math.abs(x - o[0]) + (k === 0 ? Math.abs(z - along) : 0), Math.max(0, dy));
        } else {
          d = Math.hypot(Math.abs(x - o[0]), Math.max(0, Math.abs(y - 1.15) - 0.30));
        }
        if (d < best) { best = d; bk = k; }
      }
      // the point on that opening this vertex faces
      let ox, oy, oz;
      if (bk === 0) { ox = 0.76; oy = 1.15; oz = clamp(z, 0.62, 1.86); }
      else if (bk === 1) { ox = clamp(x, -1.44, 1.44); oy = 1.52; oz = -1.44; }
      else if (bk === 2) { ox = -0.76; oy = 1.15; oz = clamp(z, 0.45, 3.06); }
      else { ox = 0.76; oy = 1.15; oz = clamp(z, 0.45, 3.06); }
      const dx = ox - x, dy2 = oy - y, dz2 = oz - z;
      const dl = Math.hypot(dx, dy2, dz2) || 0.001;
      const facing = Math.max(0, (NRM.getX(i) * dx + NRM.getY(i) * dy2 + NRM.getZ(i) * dz2) / dl);
      const near = Math.max(0, 1 - dl / 2.8);
      const wf = 0.58 * facing + 0.42 * near;          // window light: faces that can see an opening
      let l = 1.12 + 0.22 * wf;
      if (y > 1.92) l *= 1 + clamp((x + 0.76) / 1.52, 0, 1) * 0.46 - 0.04;   // headliner: brighter to the right window
      else if (y > 0.95) l *= 1 + (y - 0.95) * 0.30;                          // window band: light falls from above
      // junction AO: 35% at every cabin edge, fading out over 15 cm
      const dEdge = Math.min(
        C.halfW - Math.abs(x), y - C.floorY, C.roofY - y,
        z - C.front, C.rear - z,
        Math.abs(z + 1.05) * (Math.abs(x) > 0.42 ? 1.0 : 1.7));
      l *= 1 - 0.35 * Math.max(0, 1 - Math.max(0, dEdge) / 0.15);
      l = Math.max(0.60, l);                           // nothing below the light floor
      if (y > 0.95 && y < 1.35 && z < -0.95) l *= 1 - 0.12 * clamp((z + 1.36) / 0.42, 0, 1) * clamp((1.35 - y) / 0.25, 0, 1);
      // the dash top stays dark: a real microbus has a dark cap over a light cabin
      if (y > 1.00 && y < 1.32 && z < -0.88 && !(x > -0.66 && x < -0.16)) l *= 0.42;
      const wm = 0.12 * Math.exp(-Math.min((x - 0.10) ** 2 + (y - 2.06) ** 2 + (z + 0.86) ** 2,
                                           x * x + (y - C.roofY) ** 2 + (z - 1.55) ** 2) / 3.4);
      col.setXYZ(i, col.getX(i) * l * (1 + wm * 1.30), col.getY(i) * l * (1 + wm * 1.10), col.getZ(i) * l * (1 + wm * 0.80));
    }
    col.needsUpdate = true;
  });

  // instrument cluster
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 128;
  const gx = cv.getContext('2d');
  gx.fillStyle = '#1d2228'; gx.fillRect(0, 0, 320, 128);
  for (const [cx, r] of [[92, 52], [214, 40]]) {
    gx.strokeStyle = '#2b3138'; gx.lineWidth = 5; gx.beginPath(); gx.arc(cx, 64, r, 0, Math.PI * 2); gx.stroke();
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.78 + i / 10 * Math.PI * 1.44;
      gx.strokeStyle = i > 7 ? '#b6402c' : '#8f9aa6'; gx.lineWidth = 2.5;
      gx.beginPath(); gx.moveTo(cx + Math.cos(a) * (r - 12), 64 + Math.sin(a) * (r - 12));
      gx.lineTo(cx + Math.cos(a) * (r - 4), 64 + Math.sin(a) * (r - 4)); gx.stroke();
    }
    gx.strokeStyle = '#e8b23a'; gx.lineWidth = 3; gx.beginPath(); gx.moveTo(cx, 64);
    const a2 = Math.PI * 1.35; gx.lineTo(cx + Math.cos(a2) * (r - 14), 64 + Math.sin(a2) * (r - 14)); gx.stroke();
    gx.fillStyle = '#e8b23a'; gx.beginPath(); gx.arc(cx, 64, 4, 0, 7); gx.fill();
  }
  gx.fillStyle = '#7bd88f'; gx.fillRect(272, 34, 14, 8);
  gx.fillStyle = '#d8a13a'; gx.fillRect(272, 50, 14, 8);
  gx.fillStyle = '#b6402c'; gx.fillRect(272, 66, 14, 8);
  const gTex = new THREE.CanvasTexture(cv); gTex.colorSpace = THREE.SRGBColorSpace;
  const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), new THREE.MeshBasicMaterial({ map: gTex }));
  cluster.position.set(-0.42, 1.105, -1.062);
  cluster.rotation.set(-0.16, 0, 0);
  cluster.visible = false;
  van.add(cluster);

  addCabinExtras();
  hang = null;
}

let FAN = null, TASSEL = null;
function addCabinExtras() {
  const warm = new THREE.PointLight(0xffe0bd, 1.05, 3.6, 2);
  warm.position.set(0, CAB.roofY - 0.14, 1.45);
  van.add(warm);
  const warm2 = new THREE.PointLight(0xffe8cc, 0.5, 2.4, 2);
  warm2.position.set(0, CAB.roofY - 0.12, -0.55);
  van.add(warm2);
  // ceiling fan (one merged mesh)
  const parts = [];
  const hub = new THREE.CylinderGeometry(0.05, 0.05, 0.055, 8);
  parts.push({ g: hub, m: new THREE.Matrix4(), c: new THREE.Color(0x2a2c30) });
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094;
    const bl = new THREE.BoxGeometry(0.30, 0.008, 0.075);
    const m = new THREE.Matrix4().compose(new V3(Math.cos(a) * 0.17, 0, Math.sin(a) * 0.17), new Q().setFromEuler(new THREE.Euler(0, -a, 0)), new V3(1, 1, 1));
    parts.push({ g: bl, m, c: new THREE.Color(0x3a3d42) });
  }
  FAN = new THREE.Mesh(mergeColored(parts), new THREE.MeshBasicMaterial({ vertexColors: true }));
  FAN.position.set(0, CAB.roofY - 0.08, 0.35);
  van.add(FAN);
  // tassel hanging from the mirror stem
  const tparts = [];
  const cord = new THREE.CylinderGeometry(0.003, 0.003, 0.115, 4);
  tparts.push({ g: cord, m: new THREE.Matrix4().makeTranslation(0, -0.058, 0), c: new THREE.Color(0x1a1c20) });
  const bead = new THREE.SphereGeometry(0.014, 6, 5);
  tparts.push({ g: bead, m: new THREE.Matrix4().makeTranslation(0, -0.120, 0), c: new THREE.Color(0xd8b24a) });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const st = new THREE.CylinderGeometry(0.0028, 0.0018, 0.085, 3);
    const m = new THREE.Matrix4().compose(
      new V3(Math.cos(a) * 0.009, -0.170, Math.sin(a) * 0.009),
      new Q().setFromEuler(new THREE.Euler(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12)),
      new V3(1, 1, 1));
    tparts.push({ g: st, m, c: new THREE.Color(i % 2 ? 0xa83030 : 0xc9a24a) });
  }
  TASSEL = new THREE.Mesh(mergeColored(tparts), new THREE.MeshBasicMaterial({ vertexColors: true }));
  TASSEL.position.set(0.34, CAB.roofY - 0.06, -0.80);
  van.add(TASSEL);
}

// ---------------------------------------------------------------- sign atlas (canvas, real Arabic shaping)
const SHOPS = [
  ['بقالة الحاج سيد', '#f4f2ea', '#8a1b12'], ['فرن العيش البلدي', '#f6e7b4', '#3b2a12'],
  ['صيدلية النصر', '#0f5a3c', '#f6f2e6'], ['مطعم وكافيه الأمانة', '#8f1c16', '#f7eccf'],
  ['سباكة وكهرباء', '#f2f2f2', '#173a6b'], ['موبايلات الصفا', '#123a63', '#eef4fb'],
  ['حلاق رجالي', '#f3efe4', '#1c1c1c'], ['جزارة الحسين', '#c2171a', '#fff8ec'],
  ['كشري التحرير', '#f0b21c', '#231a0c'], ['عصير فريش', '#1f6b34', '#f4f7e9'],
  ['مكتبة الطالب', '#e9e4d6', '#243b55'], ['بيت الكبدة', '#7a1410', '#f6dfa8'],
  ['سوبر ماركت الرحمة', '#f5f4ef', '#1f6b34'], ['ورشة سمكرة ودوكو', '#dcdcdc', '#2b2b2b'],
  ['مواد بناء', '#8a6a3a', '#f7f1e2'], ['جزم وشنط', '#3a2b6b', '#f2eeff'],
  ['مخبز الفلاح', '#f7e9c0', '#6b3a12'], ['مطعم أسماك', '#0e4f6b', '#f0fbff'],
  ['قطع غيار', '#2c2c2c', '#f2c94c'], ['دكة العيش', '#f3e2b8', '#7a3a12'],
  ['قهوة البلد', '#5a3a1e', '#f5e6c8'], ['مطاحن وبقالة', '#f2efe6', '#9c1c14'],
  ['مشغل خياطة', '#6b1f3a', '#f7e8ef'], ['توكيل سيارات', '#e8eef5', '#14213d'],
  ['عطارة', '#1f5a3a', '#eef7ee'], ['فول وطعمية', '#f0c020', '#3b2a10'],
  ['مطعم مشويات', '#8a1010', '#ffe9c9'], ['لوازم مدرسية', '#f4f4f4', '#0f4c81'],
  ['كهرباء المنزل', '#2b3a55', '#f0f4fa'], ['مياه معدنية', '#1b6fa8', '#eef7ff'],
  ['جزارة وفراخ', '#b81d1d', '#fff2e2'], ['كوبري البلد', '#3a3a3a', '#f2d24c']
];
let atlasTex = null;
const ATLAS_COLS = 4, ATLAS_ROWS = 8;
function makeAtlas() {
  const W = 2048, H = 1024, cw = W / ATLAS_COLS, ch = H / ATLAS_ROWS;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = '#888'; x.fillRect(0, 0, W, H);
  SHOPS.forEach((s, i) => {
    const cx = (i % ATLAS_COLS) * cw, cy = Math.floor(i / ATLAS_COLS) * ch;
    x.save(); x.translate(cx, cy);
    x.fillStyle = s[1]; x.fillRect(0, 0, cw, ch);
    x.strokeStyle = 'rgba(0,0,0,.28)'; x.lineWidth = 6; x.strokeRect(3, 3, cw - 6, ch - 6);
    x.strokeStyle = s[2]; x.globalAlpha = 0.35; x.lineWidth = 2; x.strokeRect(14, 14, cw - 28, ch - 28); x.globalAlpha = 1;
    x.fillStyle = s[2];
    x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '700 58px Cairo, sans-serif';
    x.fillText(s[0], cw / 2, ch / 2 + 4, cw - 46);
    x.restore();
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  atlasTex = t;
  return t;
}
function signQuad(w, h, cell, flip) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  const cu = 1 / ATLAS_COLS, cvv = 1 / ATLAS_ROWS;
  const u0 = (cell % ATLAS_COLS) * cu, v0 = 1 - (Math.floor(cell / ATLAS_COLS) + 1) * cvv;
  for (let i = 0; i < uv.count; i++) {
    const u = flip ? 1 - uv.getX(i) : uv.getX(i);   // a plane turned +90° reads the atlas backwards
    uv.setXY(i, u0 + u * cu, v0 + uv.getY(i) * cvv);
  }
  return g;
}

// ---------------------------------------------------------------- street
const street = new THREE.Group();
scene.add(street);
const BLOCK = 40, BLOCKS = 3;
const blocks = [];
let streetDist = 0;

// ---------------------------------------------------------------- vehicles (procedural, flat-shaded)
const VPAINT = [0x8f2f2f, 0x2f4f7c, 0xd9d3c6, 0x3b6b4a, 0xb8a06a, 0x6d6f74, 0x8a4b2a, 0x2f6f8f];
function vehParts(kind, tone) {
  const P = [];
  const paint = VPAINT[(tone === undefined ? 0 : tone) % VPAINT.length];
  const add = (mat, col, g, dx, dy, dz, ry = 0, rx = 0, rz = 0) => {
    const m = new THREE.Matrix4().compose(new V3(dx, dy, dz), new Q().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1));
    P.push({ mat, col, g, m });
  };
  const GLASS = 0x2f3a44, TYRE = 0x1b1e22, HUB = 0x8d939a;
  const wheel = (x, y, z, r, w) => {
    const g = new THREE.CylinderGeometry(r, r, w, 12); g.rotateZ(Math.PI / 2);
    add('dark', TYRE, g, x, y, z);
    const h = new THREE.CylinderGeometry(r * 0.52, r * 0.52, w + 0.012, 10); h.rotateZ(Math.PI / 2);
    add('metal', HUB, h, x, y, z);
  };
  if (kind === 'tuk') {
    add('body', paint, box(0.92, 0.52, 1.55, 0.5), 0, 0.56, 0.05);
    add('awning', 0xd8d2c4, box(1.02, 0.05, 1.62, 0.5), 0, 1.40, 0.05);
    add('metal', 0x9aa0a6, box(0.94, 0.44, 0.05, 0.5), 0, 1.12, 0.80);
    add('metal', 0x9aa0a6, box(0.05, 0.44, 1.45, 0.5), -0.47, 1.12, 0.05);
    add('metal', 0x9aa0a6, box(0.05, 0.44, 1.45, 0.5), 0.47, 1.12, 0.05);
    add('body', paint, box(0.86, 0.58, 0.34, 0.5), 0, 0.94, -0.66);
    add('glass', GLASS, new THREE.PlaneGeometry(0.70, 0.42), 0, 1.14, -0.83);
    add('seat', 0x8a4b3a, box(0.72, 0.12, 0.42, 0.5), 0, 0.64, 0.48);
    add('dark', 0x14161a, box(0.10, 0.34, 0.10, 0.5), 0, 0.86, -0.80);
    wheel(0, 0.20, -0.74, 0.20, 0.10);
    wheel(-0.45, 0.22, 0.55, 0.22, 0.12);
    wheel(0.45, 0.22, 0.55, 0.22, 0.12);
  } else if (kind === 'car') {
    add('body', paint, box(1.70, 0.44, 3.86, 0.5), 0, 0.60, 0);            // lower body
    add('body', paint, box(1.64, 0.30, 2.00, 0.5), 0, 0.94, 0.06);          // shoulder
    add('glass', GLASS, box(1.58, 0.34, 1.74, 0.5), 0, 1.10, 0.06);         // greenhouse
    add('body', paint, box(1.58, 0.09, 1.60, 0.5), 0, 1.28, 0.06);          // roof
    add('dark', 0x14181c, box(1.72, 0.09, 3.88, 0.5), 0, 0.395, 0);         // rocker
    add('metal', 0xa8adb3, box(1.74, 0.07, 0.16, 0.5), 0, 0.50, -1.90);     // bumpers
    add('metal', 0xa8adb3, box(1.74, 0.07, 0.16, 0.5), 0, 0.50, 1.90);
    for (const s of [-1, 1]) {
      add('dark', 0x14181c, box(0.02, 0.36, 0.02, 0.4), s * 0.852, 0.76, -0.34);   // door seams
      add('dark', 0x14181c, box(0.02, 0.36, 0.02, 0.4), s * 0.852, 0.76, 0.92);
      add('metal', 0xa8adb3, box(0.03, 0.05, 0.15, 0.4), s * 0.858, 0.90, -0.06);  // handles
      add('bulb', 0xffe9c2, box(0.28, 0.11, 0.03, 0.4), s * 0.60, 0.72, -1.945);   // head lamps
      add('body', 0x8c2b26, box(0.26, 0.10, 0.03, 0.4), s * 0.62, 0.78, 1.945);    // tail lamps
    }
    wheel(-0.79, 0.31, -1.24, 0.31, 0.17); wheel(0.79, 0.31, -1.24, 0.31, 0.17);
    wheel(-0.79, 0.31, 1.24, 0.31, 0.17); wheel(0.79, 0.31, 1.24, 0.31, 0.17);
  } else if (kind === 'truck') {
    add('body', paint, box(1.90, 1.10, 1.90, 0.5), 0, 1.02, -1.35);
    add('glass', GLASS, box(1.80, 0.50, 0.10, 0.5), 0, 1.42, -2.26);
    add('glass', GLASS, box(0.06, 0.44, 0.9, 0.5), -0.93, 1.42, -1.35);
    add('glass', GLASS, box(0.06, 0.44, 0.9, 0.5), 0.93, 1.42, -1.35);
    add('metal', 0x8b8f95, box(1.94, 0.16, 2.90, 0.6), 0, 0.72, 0.70);
    for (const sd of [-1, 1]) add('metal', 0x8b8f95, box(0.07, 0.42, 2.90, 0.6), sd * 0.94, 0.98, 0.70);
    add('metal', 0x8b8f95, box(1.94, 0.42, 0.07, 0.6), 0, 0.98, 2.12);
    add('carton', 0xb59a6a, box(1.5, 0.55, 2.4, 0.6), 0, 1.05, 0.60);
    add('wood', 0x8a6a3a, box(1.3, 0.40, 1.0, 0.5), 0, 1.52, 0.20);
    add('dark', 0x14181c, box(1.70, 0.28, 4.10, 0.5), 0, 0.42, 0);
    wheel(-0.88, 0.36, -1.45, 0.36, 0.22); wheel(0.88, 0.36, -1.45, 0.36, 0.22);
    wheel(-0.88, 0.36, 1.35, 0.36, 0.22); wheel(0.88, 0.36, 1.35, 0.36, 0.22);
  } else {
    // minibus: one body shell, three window panes a side, doors, lights
    add('body', paint, box(1.90, 1.42, 4.60, 0.5), 0, 1.13, 0);             // shell 0.42..1.84
    add('dark', 0x14181c, box(1.92, 0.16, 4.62, 0.5), 0, 0.50, 0);          // skirt
    add('body', paint, box(1.94, 0.12, 4.62, 0.5), 0, 1.02, 0);             // waist line
    add('body', 0xe6e0d2, box(1.955, 0.05, 4.62, 0.5), 0, 0.90, 0);         // cream stripe
    add('body', paint, box(1.86, 0.10, 4.62, 0.5), 0, 1.88, 0);             // roof lip
    for (let i = 0; i < 3; i++) {
      for (const s of [-1, 1]) {
        add('glass', GLASS, box(0.03, 0.52, 1.02, 0.5), s * 0.958, 1.50, -1.10 + i * 1.12);
      }
    }
    add('glass', GLASS, box(1.62, 0.56, 0.03, 0.5), 0, 1.50, -2.315);       // windscreen
    add('glass', GLASS, box(1.60, 0.50, 0.03, 0.5), 0, 1.50, 2.315);        // rear window
    add('dark', 0x14181c, box(1.92, 0.90, 0.02, 0.4), 0.0, 0.95, -2.31);    // front panel seam
    for (const s of [-1, 1]) {
      add('dark', 0x14181c, box(0.02, 1.05, 0.02, 0.4), s * 0.952, 1.05, 0.55);   // sliding door outline
      add('dark', 0x14181c, box(0.02, 0.06, 1.30, 0.4), s * 0.952, 0.62, -0.10);
      add('metal', 0xa8adb3, box(0.03, 0.05, 0.18, 0.4), s * 0.958, 1.10, 0.42);  // handle
      add('bulb', 0xffe9c2, box(0.30, 0.13, 0.03, 0.4), s * 0.62, 0.66, -2.315);
      add('body', 0x8c2b26, box(0.26, 0.12, 0.03, 0.4), s * 0.64, 0.72, 2.315);
    }
    add('metal', 0x8b8f95, box(1.96, 0.11, 0.22, 0.6), 0, 0.56, -2.32);
    add('metal', 0x8b8f95, box(1.96, 0.11, 0.22, 0.6), 0, 0.56, 2.32);
    add('dark', 0x14181c, box(1.80, 0.24, 4.40, 0.5), 0, 0.44, 0);
    wheel(-0.88, 0.34, -1.50, 0.34, 0.20); wheel(0.88, 0.34, -1.50, 0.34, 0.20);
    wheel(-0.88, 0.34, 1.50, 0.34, 0.20); wheel(0.88, 0.34, 1.50, 0.34, 0.20);
  }
  return P;
}
function mergeColored(parts) {
  let vc = 0, ic = 0;
  for (const p of parts) { vc += p.g.attributes.position.count; ic += p.g.index ? p.g.index.count : p.g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3), col = new Float32Array(vc * 3);
  const idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  const v = new V3(), nm = new THREE.Matrix3();
  for (const p of parts) {
    const P = p.g.attributes.position, N = p.g.attributes.normal;
    nm.getNormalMatrix(p.m);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(p.m);
      pos[(vo + i) * 3] = v.x; pos[(vo + i) * 3 + 1] = v.y; pos[(vo + i) * 3 + 2] = v.z;
      if (N) v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); else v.set(0, 1, 0);
      nor[(vo + i) * 3] = v.x; nor[(vo + i) * 3 + 1] = v.y; nor[(vo + i) * 3 + 2] = v.z;
      col[(vo + i) * 3] = p.c.r; col[(vo + i) * 3 + 1] = p.c.g; col[(vo + i) * 3 + 2] = p.c.b;
    }
    if (p.g.index) { const gi = p.g.index.array; for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo; io += gi.length; }
    else { for (let i = 0; i < P.count; i++) idx[io + i] = i + vo; io += P.count; }
    vo += P.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}
function shadeColored(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, c = geo.attributes.color;
  const k1 = new V3(0.65, 0.55, -0.52).normalize(), k2 = new V3(-0.55, 0.35, -0.76).normalize();
  const nv = new V3();
  for (let i = 0; i < p.count; i++) {
    nv.set(n.getX(i), n.getY(i), n.getZ(i)).normalize();
    let l = 0.66 + Math.max(0, nv.dot(k1)) * 0.34 + Math.max(0, nv.dot(k2)) * 0.18;
    l = clamp(l, 0.5, 1.18);
    c.setXYZ(i, c.getX(i) * l, c.getY(i) * l, c.getZ(i) * l);
  }
  return geo;
}
const TRAFFIC = [];
function buildTraffic(kind, x, z, speed, dir, tone) {
  const parts = vehParts(kind, tone);
  const base = new THREE.Matrix4().makeRotationY(dir > 0 ? Math.PI : 0).setPosition(x, 0, 0);
  const g = mergeColored(parts.map(p => ({ g: p.g, m: new THREE.Matrix4().multiplyMatrices(base, p.m), c: new THREE.Color(p.col) })));
  shadeColored(g);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }));
  mesh.frustumCulled = false;
  const grp = new THREE.Group();
  grp.add(mesh);
  scene.add(grp);
  const t = { grp, speed, dir, z };
  TRAFFIC.push(t);
  return t;
}
let VEH_MAT = null;
function placeVehicles(idx) {
  const list = idx === 1
    ? [['tuk', -2.15, -17, 0.07, 3], ['car', 2.16, 13, -0.06, 0], ['car', -2.16, -12, 0.05, 4]]
    : (idx === 0 ? [['car', -2.16, -13, 0.06, 1], ['tuk', 2.12, 4, -0.08, 7], ['bus', 2.14, -22, -0.05, 2]]
      : [['bus', -2.14, 14, 0.05, 2], ['car', 2.16, -12, -0.06, 1]]);
  const parts = [];
  for (const [k, px, pz, ry, tone] of list) {
    const base = new THREE.Matrix4().makeRotationY(ry).setPosition(px, 0, pz);
    for (const p of vehParts(k, tone)) parts.push({ g: p.g, m: new THREE.Matrix4().multiplyMatrices(base, p.m), c: new THREE.Color(p.col) });
  }
  if (!parts.length) return null;
  if (!VEH_MAT) VEH_MAT = new THREE.MeshBasicMaterial({ vertexColors: true });
  const g = mergeColored(parts);
  shadeColored(g);
  const mesh = new THREE.Mesh(g, VEH_MAT);
  mesh.frustumCulled = false;
  return mesh;
}

function makeBlock(idx) {
  const g = new THREE.Group();
  const b = new Batcher();
  const _rand = Math.random;
  if (SEED) { let a = (+SEED) * 7919 + idx * 104729 + 1; Math.random = () => { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296; }; }
  const station = idx === 1;
  const stSgn = 1, stZ0 = -7, stZ1 = 5;
  const PAVE = 0.152;
  const M = (x, y, z, ry = 0, rx = 0, rz = 0) => new THREE.Matrix4().compose(
    new V3(x, y, z), new Q().setFromEuler(new THREE.Euler(rx, ry, rz)), new V3(1, 1, 1));

  // road + pavements + kerbs
  b.add('asphalt', plane(6.6, BLOCK, 2.6, 1, 1, 8, 64), M(0, 0.001, 0, 0, -Math.PI / 2));
  for (const sgn of [-1, 1]) {
    b.add('paving', plane(2.9, BLOCK, 1.2, 1, 1, 10, 80), M(sgn * 4.75, 0.152, 0, 0, -Math.PI / 2));
    b.add('paving', box(2.9, 0.16, BLOCK, 1.2), M(sgn * 4.75, 0.07, 0));
    // kerb made of separate stones: each one its own height and lean, a few cracked or sunk
    for (let kz = -BLOCK / 2; kz < BLOCK / 2 - 0.1; kz += 2.0) {
      const dz = Math.min(2.0, BLOCK / 2 - kz);
      const broken = Math.random() < 0.10;
      const h = broken ? 0.09 : 0.17 + rnd(-0.013, 0.013);
      b.add('paving', box(0.30, h, dz - 0.035, 0.6),
        M(sgn * 3.31 + rnd(-0.006, 0.006), h / 2 + 0.01, kz + dz / 2, rnd(-0.012, 0.012)));
      b.add('paving', box(0.24, 0.045, dz - 0.06, 0.6), M(sgn * 3.45, 0.176, kz + dz / 2));
      if (broken) b.add('road', box(0.28, 0.02, dz * 0.7, 0.6), M(sgn * 3.31, 0.026, kz + dz * 0.55));
    }
  }
  // worn, dashed centre line (paint gone in places)
  for (let lz = -BLOCK / 2 + 1.2; lz < BLOCK / 2 - 2.4; lz += 6.4) {
    if (Math.random() < 0.15) continue;
    b.add('paving', plane(0.135, 2.9, 1), M(rnd(-0.06, 0.06), 0.013, lz + 1.45, rnd(-0.013, 0.013), -Math.PI / 2));
  }
  // resurfacing patches, potholes, gutter drains, staining at the kerb
  for (let i = 0; i < 4; i++) {
    const px = rnd(-2.9, 2.9), pz = rnd(-BLOCK / 2 + 2, BLOCK / 2 - 2);
    if (Math.random() < 0.6) {
      b.add('road', plane(rnd(1.0, 2.4), rnd(0.9, 2.0), 1.4), M(px, 0.007, pz, rnd(-0.3, 0.3), -Math.PI / 2));
    } else {
      b.add('road', new THREE.CircleGeometry(rnd(0.14, 0.3), 8), M(px, 0.008, pz, rnd(0, 3), -Math.PI / 2));
    }
  }
  for (const sgn of [-1, 1]) {
    b.add('panel', box(0.46, 0.03, 0.66, 0.6), M(sgn * 3.02, 0.022, rnd(-BLOCK / 2 + 3, BLOCK / 2 - 3)));
    b.add('road', plane(0.5, rnd(2, 6), 1.2), M(sgn * 2.95, 0.006, rnd(-BLOCK / 2 + 3, BLOCK / 2 - 3), 0, -Math.PI / 2));
  }

  // buildings
  const awnList = [];
  for (const sgn of [-1, 1]) {
    let z = -BLOCK / 2;
    let prevW = 0, prevF = 0;
    while (z < BLOCK / 2 - 3) {
      let w = 5 + Math.random() * 6;                       // 5 .. 11 m frontage
      if (Math.abs(w - prevW) < 1.2) w = clamp(w + 1.7, 5, 11);
      let floors = 4 + Math.floor(Math.random() * 6);      // 4 .. 9 floors
      if (floors === prevF) floors = floors >= 9 ? 8 : floors + 1;
      prevW = w; prevF = floors;
      const gh = 3.5, fh = 2.9;
      const h = gh + floors * fh;
      const zc = z + w / 2;
      if (station && sgn === stSgn && zc + w / 2 > stZ0 - 1.5 && zc - w / 2 < stZ1 + 1.5) {
        // set-back building behind the petrol station forecourt
        b.add('plaster', box(6, 11, w, 2.2), M(sgn * 12.2, 5.5, zc));
        b.add('facade1', new THREE.PlaneGeometry(w, 7), M(sgn * 9.15, 5.6, zc, sgn > 0 ? -Math.PI / 2 : Math.PI / 2));
        z += w + 0.35;
        continue;
      }
      const face = sgn * 6.0;
      const mat = Math.random() < 0.5 ? 'brick' : 'plaster';
      const depth = 7;
      const mtile = mat === 'brick' ? 1.6 : 2.2;
      const sw0 = w - 0.7, rcy = 2.58, rec = 1.2;
      const ryF = sgn > 0 ? -Math.PI / 2 : Math.PI / 2;
      const cant = rnd(0.40, 0.80);            // the upper floors lean out over the shop
      const rev = 0.11;                        // window recess depth
      const mf = face - sgn * (cant - rev);    // mass face: glass sits on it
      const uf = mf - sgn * rev;               // outer face of the facade skin
      const skX = uf + sgn * rev / 2;

      // upper mass, set back behind the skin so every window has a real reveal
      b.add(mat, box(depth + cant - rev, h - gh, w, mtile),
        M(face + sgn * (depth - cant + rev) / 2, gh + (h - gh) / 2, zc));
      // soffit under the overhang
      b.add(mat, box(cant, 0.18, w, 1.2), M(face - sgn * cant / 2, gh - 0.09, zc));
      // ground floor: two piers + a lintel, so the shop has a real opening, plus a deep back wall
      b.add(mat, box(rec, gh, 0.35, mtile), M(face + sgn * rec / 2, gh / 2, zc - sw0 / 2 - 0.175));
      b.add(mat, box(rec, gh, 0.35, mtile), M(face + sgn * rec / 2, gh / 2, zc + sw0 / 2 + 0.175));
      b.add(mat, box(rec, gh - rcy, sw0, mtile), M(face + sgn * rec / 2, rcy + (gh - rcy) / 2, zc));
      b.add('panel', box(0.3, gh, sw0, 2.0), M(face + sgn * (rec + 0.15), gh / 2, zc));
      b.add('panel', box(rec, 0.07, sw0, 2.0), M(face + sgn * rec / 2, rcy - 0.035, zc));
      // ---- shopfront: a rolling shutter, or an open shop with a real recess and goods ----
      const sw = w - 0.7;
      const ry = sgn > 0 ? -Math.PI / 2 : Math.PI / 2;
      // hash per shopfront instead of a raw draw: still 15% closed, but never a run of
      // shutters in a row (the seeded RNG clustered them)
      if (hash3(Math.round(zc * 13.7) + (sgn > 0 ? 91 : 0), 7.3, 1.7) < 0.15) {
        const drop = hash3(Math.round(zc * 5.1), 2.9, 4.4) < 0.42 ? rnd(1.1, 1.9) : 2.55;
        b.add('shutter', plane(sw, drop, 0.5), M(face - sgn * 0.06, 2.6 - drop / 2, zc, ry));
        b.add('metal', box(0.08, 0.13, sw, 0.6), M(face - sgn * 0.10, 2.6 - drop, zc));
        b.add('road', plane(sw, Math.max(0.2, 2.5 - drop), 0.5), M(face - sgn * 0.05, Math.max(0.2, 2.5 - drop) / 2 + 0.08, zc, ry));
        b.add('carton', box(0.42, 0.36, 0.36, 0.4), M(face - sgn * 0.45, PAVE + 0.18, zc + rnd(-sw / 3, sw / 3), rnd(-0.4, 0.4)));
      } else {
        for (const side of [-1, 1])
          b.add('plaster', box(rec, 2.6, 0.07, 1.2), M(face + sgn * rec / 2, 1.32, zc + side * sw / 2));
        b.add('panel', box(0.52, 0.10, sw, 0.8), M(face - sgn * 0.10, 2.36, zc));         // lintel trim
        b.add('panel', plane(sw * 0.92, 0.34, 0.7), M(face + sgn * 0.30, 2.30, zc, ry));  // strip light under it
        b.add('panel', plane(sw * 0.60, 0.26, 0.7), M(face + sgn * 0.62, 1.78, zc, ry));  // second lamp deeper in
        b.add('wood', box(0.5, 0.9, sw * 0.8, 0.6), M(face + sgn * 0.30, PAVE + 0.45, zc)); // counter
        for (let sh2 = 0; sh2 < 3; sh2++) {                                               // shelves of stock
          const yy = 0.98 + sh2 * 0.5;
          b.add('wood', box(0.4, 0.05, sw * 0.92, 0.6), M(face + sgn * 0.72, yy, zc));
          for (let gi = 0; gi < 9; gi++) {
            if (Math.random() < 0.05) continue;
            const gm = Math.random();
            const sm = gm < 0.22 ? 'carton' : gm < 0.44 ? 'awning' : gm < 0.62 ? 'sign' : gm < 0.80 ? 'wood' : 'panel';
            b.add(sm, box(rnd(0.18, 0.30), rnd(0.16, 0.32), rnd(0.15, 0.26), 0.45),
              M(face + sgn * 0.72, yy + 0.16, zc - sw * 0.44 + gi * (sw * 0.88 / 8), rnd(-0.18, 0.18)));
          }
        }
        b.add('carton', box(0.4, 0.34, 0.34, 0.4), M(face - sgn * 0.75, PAVE + 0.17, zc + rnd(-sw / 3, sw / 3), rnd(-0.4, 0.4)));
      }
      // ---- upper facade: a skin with real openings; the glass sits 11 cm inside ----
      const nW = Math.max(1, Math.round(w / 2.6));
      const ww = Math.min(1.25, (w - 0.7) / nW - 0.42);
      const gapW = (w - nW * ww) / (nW + 1);
      const shutPat = Math.random();                       // per-building shutter habit
      for (let f = 0; f < floors; f++) {
        const fy = gh + f * fh;
        const y0 = fy + 0.95, wh = 1.35;
        b.add(mat, box(rev, 0.95, w, mtile), M(skX, fy + 0.475, zc));                    // spandrel below
        b.add(mat, box(rev, fh - 0.95 - wh, w, mtile), M(skX, y0 + wh + (fh - 0.95 - wh) / 2, zc)); // band above
        for (let i = 0; i <= nW; i++)                                                     // piers between openings
          b.add(mat, box(rev, wh, gapW, mtile), M(skX, y0 + wh / 2, zc - w / 2 + i * (ww + gapW) + gapW / 2));
        for (let i = 0; i < nW; i++) {
          const wz = zc - w / 2 + gapW + i * (ww + gapW) + ww / 2;
          b.add('road', plane(ww, wh, 0.8), M(mf - sgn * 0.01, y0 + wh / 2, wz, ryF));    // glass in the reveal
          if (Math.random() < shutPat * 0.8) {                                            // wooden shutters, half open
            b.add('wood', box(0.035, wh * 0.5, ww * 0.44, 0.4), M(uf - sgn * 0.035, y0 + wh * 0.26, wz - ww * 0.25));
            b.add('wood', box(0.035, wh * 0.5, ww * 0.44, 0.4), M(uf - sgn * 0.035, y0 + wh * 0.26, wz + ww * 0.25));
          }
        }
        b.add('plaster', box(0.10, 0.10, w, 1.2), M(uf - sgn * 0.05, fy + 0.30, zc));      // floor band
        if (Math.random() < 0.38)                                                          // split AC box
          b.add('panel', box(0.34, 0.40, 0.62, 0.5), M(uf - sgn * 0.26, fy + 1.95, zc + rnd(-w / 3, w / 3)));
      }
      // cable run along the facade
      b.add('metal', box(0.035, 0.035, w, 0.5), M(uf - sgn * 0.20, 3.62, zc));
      // ---- balconies that actually stick out (0.6-0.9 m, 1 m rail, 10 cm thick) ----
      const bpat = Math.floor(Math.random() * 3);        // 0 every floor, 1 alternate, 2 one side only
      const bd = rnd(0.62, 0.92);
      for (let f = 0; f < floors; f++) {
        if (bpat === 1 && f % 2) continue;
        if (bpat === 2 && f % 3 === 1) continue;
        if (Math.random() < 0.16) continue;
        const by = gh + f * fh + 0.02;
        const bw = bpat === 2 ? w * 0.46 : w - 0.9;
        const bz = bpat === 2 ? zc + (Math.random() < 0.5 ? -1 : 1) * (w - bw) / 2 : zc;
        const bx = uf - sgn * bd / 2;
        b.add(mat, box(bd, 0.13, bw, 1.4), M(bx, by + 0.065, bz));                        // slab
        b.add(mat, box(0.10, 0.92, bw, 1.4), M(uf - sgn * (bd - 0.05), by + 0.56, bz));    // balustrade
        b.add('metal', box(0.13, 0.06, bw + 0.06, 0.6), M(uf - sgn * (bd - 0.05), by + 1.05, bz)); // handrail
        for (const s2 of [-1, 1]) {
          b.add(mat, box(bd, 0.92, 0.10, 1.4), M(bx, by + 0.56, bz + s2 * (bw / 2 - 0.05)));
          b.add('metal', box(bd, 0.06, 0.12, 0.6), M(bx, by + 1.05, bz + s2 * (bw / 2 - 0.05)));
        }
        if (Math.random() < 0.30)                                                         // roofed balcony
          b.add(mat, box(bd + 0.14, 0.10, bw + 0.14, 1.4), M(bx, by + fh - 0.20, bz));
        if (Math.random() < 0.42) {                                                       // washing on the rail
          for (let li = 0; li < 3; li++) {
            if (Math.random() < 0.3) continue;
            const lw = rnd(0.16, 0.34), lh = rnd(0.26, 0.50);
            b.add(li === 1 ? 'carton' : 'fabricR', box(0.02, lh, lw, 0.4),
              M(uf - sgn * (bd - 0.10), by + 0.55 - lh / 2, bz - bw / 2 + 0.3 + li * ((bw - 0.6) / 3), 0, 0, 0.05));
          }
        }
      }
      // ---- roof: parapet of its own height, stair head, tanks on stands, rebar ----
      const ph = rnd(0.32, 1.15);
      b.add(mat, box(0.12, ph, w, 1.2), M(mf - sgn * 0.06, h + ph / 2, zc));
      for (const s2 of [-1, 1])
        b.add(mat, box(depth + cant - rev, ph, 0.12, 1.2),
          M(face + sgn * (depth - cant + rev) / 2, h + ph / 2, zc + s2 * (w / 2 - 0.06)));
      b.add(mat, box(0.12, ph, w, 1.2), M(face + sgn * (depth - 0.06), h + ph / 2, zc));
      const shz = zc + rnd(-w / 5, w / 5);
      b.add(mat, box(2.2, 2.3, 2.6, 1.6), M(face + sgn * depth * 0.40, h + 1.15, shz));   // stair head
      b.add(mat, box(2.4, 0.12, 2.8, 1.6), M(face + sgn * depth * 0.40, h + 2.36, shz));
      const nt = Math.random() < 0.5 ? 2 : 1;
      for (let t = 0; t < nt; t++) {
        const tx = face + sgn * rnd(1.4, depth - 1.8), tz = zc + rnd(-w / 2 + 1, w / 2 - 1);
        b.add('metal', box(0.92, 0.06, 0.92, 0.6), M(tx, h + 0.36, tz));
        for (const s2 of [-1, 1]) b.add('metal', box(0.07, 0.36, 0.07, 0.4), M(tx + s2 * 0.30, h + 0.18, tz));
        b.add('metal', new THREE.CylinderGeometry(0.40, 0.40, 0.82, 8), M(tx, h + 0.82, tz));
      }
      if (Math.random() < 0.55) for (let i = 0; i < 4; i++)
        b.add('metal', new THREE.CylinderGeometry(0.012, 0.012, 0.85, 3), M(mf - sgn * 0.20, h + 0.42, zc - w / 2 + 0.5 + i * 0.5));
      if (Math.random() < 0.5) b.add('metal', new THREE.CylinderGeometry(0.32, 0.32, 0.06, 10), M(face + sgn * 2.4, h + 1.6, zc + rnd(-2, 2), 0, 0.9, 0));
      // ---- awning over the pavement, 1.2-1.8 m out, with the shade it throws ----
      if (Math.random() < 0.5) {
        const ap = rnd(1.2, 1.8), aw = w - 0.9;
        const ag = new THREE.PlaneGeometry(ap, aw);
        const auv = ag.attributes.uv;
        for (let k = 0; k < auv.count; k++) auv.setXY(k, auv.getX(k) * 2.4, auv.getY(k) * (aw / 0.55));
        ag.rotateX(-Math.PI / 2);
        ag.rotateZ(sgn * 0.20);
        b.add('awning', ag, M(face - sgn * ap / 2, 2.70, zc));
        b.add('metal', box(0.04, 0.04, aw, 0.6), M(face - sgn * (ap - 0.06), 2.44, zc));
        const ax0 = Math.min(face, face - sgn * ap), ax1 = Math.max(face, face - sgn * ap);
        awnList.push({ lo: ax0, hi: ax1, wall: face, z0: zc - aw / 2, z1: zc + aw / 2 });
      }
      // sign board
      const cell = (Math.random() * SHOPS.length) | 0;
      b.add('sign', signQuad(w - 0.5, 1.0, cell, sgn < 0), M(face - sgn * 0.08, 3.05, zc, sgn > 0 ? -Math.PI / 2 : Math.PI / 2));
      z += w + 0.35;
    }
  }

  // ---- petrol station (one block only) ----
  if (station) {
    const sx = stSgn * 6.6, cz = (stZ0 + stZ1) / 2, czw = stZ1 - stZ0;
    // forecourt slab
    b.add('paving', plane(6.4, czw, 1.2), M(sx, PAVE + 0.02, cz, 0, -Math.PI / 2));
    // canopy
    b.add('panel', box(6.0, 0.22, czw - 0.6, 1.4), M(sx, 4.15, cz));
    b.add('sign', signQuad(czw - 1.0, 0.85, 7, stSgn < 0), M(sx - stSgn * 3.02, 4.05, cz, -Math.PI / 2 * stSgn));
    for (const dz of [-1, 1]) {
      b.add('metal', box(0.28, 4.0, 0.28, 0.8), M(sx - stSgn * 2.3, 2.0, cz + dz * (czw / 2 - 1.4)));
      b.add('metal', box(0.28, 4.0, 0.28, 0.8), M(sx + stSgn * 2.3, 2.0, cz + dz * (czw / 2 - 1.4)));
    }
    // pumps
    for (const dz of [-1.6, 1.6]) {
      const px = sx - stSgn * 0.4;
      b.add('metal', box(0.62, 0.12, 0.55, 0.6), M(px, PAVE + 0.06, cz + dz));
      b.add('metal', box(0.52, 1.45, 0.44, 0.6), M(px, PAVE + 0.78, cz + dz));
      b.add('panel', box(0.56, 0.42, 0.46, 0.5), M(px, PAVE + 1.68, cz + dz));
      b.add('sign', signQuad(0.5, 0.34, 3, stSgn < 0), M(px - stSgn * 0.24, PAVE + 1.68, cz + dz, -Math.PI / 2 * stSgn));
    }
    // attendant's booth at the back
    b.add('metal', box(1.5, 2.3, 2.0, 1), M(sx + stSgn * 2.4, PAVE + 1.15, cz - czw / 2 + 1.4));
    b.add('panel', box(1.7, 0.14, 2.2, 1), M(sx + stSgn * 2.4, PAVE + 2.36, cz - czw / 2 + 1.4));
    b.add('sign', signQuad(1.5, 0.55, 5), M(sx + stSgn * 2.4, PAVE + 2.1, cz - czw / 2 + 1.4 + 1.02, 0));
  }

  // ---- kiosk on the pavement ----
  {
    for (const sgn of [-1, 1]) {
      if (Math.random() > 0.55) continue;
      const kz = -BLOCK / 2 + 6 + Math.random() * (BLOCK - 14);
      const kx = sgn * 4.55;
      const P0 = PAVE;
      // open wooden stand (no solid box: it read as a blank grey cube)
      for (const dx of [-0.55, 0.55]) for (const dz of [-0.78, 0.78])
        b.add('wood', box(0.09, 2.15, 0.09, 0.5), M(kx + dx, P0 + 1.07, kz + dz));
      b.add('wood', box(1.28, 0.09, 1.74, 0.5), M(kx, P0 + 0.99, kz));                 // counter top
      b.add('wood', box(1.28, 0.08, 1.74, 0.5), M(kx, P0 + 2.10, kz));                 // top shelf
      b.add('panel', box(1.24, 0.92, 0.06, 0.6), M(kx, P0 + 0.50, kz + sgn * 0.82));   // back panel
      b.add('metal', box(1.24, 0.04, 0.06, 0.5), M(kx, P0 + 0.44, kz - sgn * 0.80));   // rail
      for (let k = 0; k < 4; k++) {
        b.add(k % 2 ? 'carton' : 'wood', box(0.18, 0.20, 0.26, 0.3), M(kx - 0.45 + k * 0.30, P0 + 1.13, kz + rnd(-0.45, 0.45), rnd(-0.3, 0.3)));
        b.add('carton', box(0.16, 0.22, 0.22, 0.3), M(kx - 0.45 + k * 0.30, P0 + 2.26, kz + rnd(-0.45, 0.45), rnd(-0.3, 0.3)));
      }
      b.add('sign', signQuad(1.25, 0.40, (Math.random() * SHOPS.length) | 0, sgn < 0), M(kx - sgn * 0.62, P0 + 1.80, kz, -Math.PI / 2 * sgn));
            // crate of bottles beside it
      b.add('wood', box(0.42, 0.28, 0.34, 0.4), M(kx - sgn * 0.2, P0 + 0.14, kz + 1.15, 0.2));
    }
  }

  // overhead wires strung across the street, and café chairs on the pavement
  for (let wz = -BLOCK / 2 + 5; wz < BLOCK / 2 - 4; wz += 11) {
    b.add('metal', box(6.4, 0.022, 0.022, 0.5), M(0, 6.3 + rnd(-0.35, 0.35), wz + rnd(-1.5, 1.5), rnd(-0.04, 0.04)));
    if (Math.random() < 0.5) b.add('metal', box(6.2, 0.018, 0.018, 0.5), M(0, 6.05 + rnd(-0.3, 0.3), wz + rnd(-2, 2), rnd(-0.05, 0.05)));
  }
  for (const sgn of [-1, 1]) {
    if (Math.random() > 0.6) continue;
    const cz = rnd(-BLOCK / 2 + 4, BLOCK / 2 - 4), cx = sgn * 4.75;
    for (let ci = 0; ci < 3; ci++) {
      const ox = cx + sgn * rnd(-0.25, 0.25), oz = cz + ci * 0.72 - 0.72;
      b.add('wood', box(0.40, 0.05, 0.40, 0.4), M(ox, PAVE + 0.44, oz, rnd(-0.3, 0.3)));     // seat
      b.add('wood', box(0.40, 0.42, 0.045, 0.4), M(ox + sgn * 0.18, PAVE + 0.66, oz, rnd(-0.3, 0.3))); // back
      for (const dx of [-0.15, 0.15]) for (const dz of [-0.15, 0.15])
        b.add('metal', box(0.03, 0.44, 0.03, 0.4), M(ox + dx, PAVE + 0.22, oz + dz));
    }
    b.add('wood', box(0.44, 0.04, 0.44, 0.4), M(cx + sgn * 0.5, PAVE + 0.44, cz + 1.5));       // small table
    b.add('metal', box(0.06, 0.42, 0.06, 0.4), M(cx + sgn * 0.5, PAVE + 0.22, cz + 1.5));
  }

  // kerbside clutter
  if (false && PROP_LIST.length) {
    for (const sgn of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const z = -BLOCK / 2 + 3.5 + i * 7.6 + rnd(-1.4, 1.4);
        const x = sgn * (3.9 + rnd(0, 1.05));
        const A = PROP_LIST[(Math.random() * PROP_LIST.length) | 0];
        b.add(A.mat, A.geo.clone(), M(x, PAVE, z, rnd(0, 6.283))); 
        if (Math.random() < 0.55) {
          const B = PROP_LIST[(Math.random() * PROP_LIST.length) | 0];
          b.add(B.mat, B.geo.clone(), M(x + rnd(-0.55, 0.55), PAVE, z + rnd(-0.55, 0.55), rnd(0, 6.283)));
        }
      }
    }
  } else for (const sgn of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const z = -BLOCK / 2 + 3 + i * 5.4 + rnd(-1.2, 1.2);
      const x = sgn * (3.75 + rnd(0, 1.3));
      const kind = (Math.random() * 5) | 0;
      if (kind === 0) {           // stacked crates
        const n = 1 + ((Math.random() * 3) | 0);
        for (let k = 0; k < n; k++) b.add('wood', box(0.52, 0.32, 0.40, 0.5), M(x, PAVE + 0.16 + k * 0.33, z, rnd(-0.2, 0.2)));
      } else if (kind === 1) {    // cartons
        b.add('carton', box(0.46, 0.36, 0.40, 0.5), M(x, PAVE + 0.18, z, rnd(-0.4, 0.4)));
        if (Math.random() < 0.6) b.add('carton', box(0.40, 0.30, 0.36, 0.5), M(x + 0.06, PAVE + 0.51, z + 0.04, rnd(-0.5, 0.5)));
      } else if (kind === 2) {    // barrel
        b.add('wood', new THREE.CylinderGeometry(0.29, 0.29, 0.86, 10), M(x, PAVE + 0.43, z));
        b.add('metal', box(0.60, 0.05, 0.60, 0.5), M(x, PAVE + 0.84, z));
      } else if (kind === 3) {    // cafe chair + tiny table
        b.add('wood', box(0.42, 0.05, 0.42, 0.5), M(x, PAVE + 0.45, z));
        b.add('wood', box(0.42, 0.44, 0.05, 0.5), M(x, PAVE + 0.68, z + 0.19));
        for (const dx of [-0.17, 0.17]) for (const dz of [-0.17, 0.17])
          b.add('metal', box(0.03, 0.45, 0.03, 0.4), M(x + dx, PAVE + 0.22, z + dz));
        if (Math.random() < 0.5) b.add('wood', new THREE.CylinderGeometry(0.26, 0.26, 0.04, 10), M(x + 0.75, PAVE + 0.72, z));
      } else {                    // sacks
        b.add('carton', box(0.44, 0.30, 0.36, 0.5), M(x, PAVE + 0.15, z, rnd(-0.6, 0.6)));
        b.add('carton', box(0.40, 0.26, 0.34, 0.5), M(x + 0.5, PAVE + 0.13, z + 0.3, rnd(-0.6, 0.6)));
      }
    }
  }
  // street furniture: poles + wires
  for (const sgn of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const z = -BLOCK / 2 + 6 + i * 13 + rnd(-1, 1);
      b.add('metal', new THREE.CylinderGeometry(0.06, 0.075, 6.2, 6), M(sgn * 3.5, 3.1, z));
      b.add('metal', box(0.06, 0.06, 1.1), M(sgn * 3.5, 6.1, z - 0.5 * sgn));
      b.add('metal', box(0.34, 0.09, 0.18), M(sgn * 3.5, 6.02, z - 1.0 * sgn));
    }
  }
  const key1 = new V3(0.65, 0.55, -0.52).normalize();
  const key2 = new V3(-0.55, 0.35, -0.76).normalize();
  b.build(g, (geo, name) => {
    if (name === 'sign') bakeInto(geo, key1, 0.10, key2, 0.06, 0.96, { floorL: 0.9, neutral: true });
    else if (name === 'lamp') return;
    else if (name === 'road') bakeInto(geo, key1, 0.30, key2, 0.16, 0.74, { floorL: 0.64, jitter: 0.08 });
    else if (name === 'panel') bakeInto(geo, key1, 0.34, key2, 0.18, 0.66, { floorL: 0.95, jitter: 0.02, neutral: true, tint: [1.0, 0.87, 0.64] });
    else if (name === 'asphalt' || name === 'paving') {
      // the sun is up and to the right, so the right-hand buildings drop their
      // shadow across the asphalt: bright warm kerb on one side, cool shade on the other
      bakeInto(geo, key1, 0.46, key2, 0.18, 1.06, {
        floorL: 0.62, jitter: name === 'asphalt' ? 0.012 : 0.01,
        tint: name === 'paving' ? [0.78, 0.77, 0.74] : undefined,
        awningShade: name === 'paving' ? awnList : null,
        groundShade: { x0: -1.2, x1: 2.0, min: 0.50 }
      });
    } else bakeInto(geo, key1, 0.78, key2, 0.22, 0.38, { floorL: 0.36, jitter: 0.035, perBuilding: true });
  });
  const veh = placeVehicles(idx);
  if (veh) g.add(veh);
  Math.random = _rand;
  return g;
}

// ---------------------------------------------------------------- people
const PEOPLE = ['m01', 'm07', 'm09', 'f14', 'm15'];
const CLIP_FILES = {
  m: { walk: 'a_m_walk.glb', idle: 'a_m_idle.glb', sit: 'a_m_sitdown.glb', stand: 'a_m_standup.glb' },
  f: { walk: 'a_f_walk.glb', idle: 'a_f_idle.glb', sit: 'a_f_sitdown.glb', stand: 'a_f_standup.glb' }
};
const ANIM = { m: {}, f: {} };
const gltfLoader = new GLTFLoader();

// ---------------------------------------------------------------- street props (Poly Haven, CC0)
const PROP_LIST = [];
const PROP_FILES = {
  barrel: ['Barrel_01.glb', 0.92, 'wood'],
  box:    ['cardboard_box_01.glb', 0.52, 'carton'],
  chair:  ['WoodenChair_01.glb', 0.95, 'wood'],
  table:  ['WoodenTable_01.glb', 0.76, 'wood'],
  crate:  ['CheeseBox_01.glb', 0.36, 'wood'],
  stool:  ['folding_wooden_stool.glb', 0.46, 'wood']
};
function triCount(g) { return (g.index ? g.index.count : g.attributes.position.count) / 3; }
function clusterDecimate(geo, cell) {
  const p = geo.attributes.position, u = geo.attributes.uv;
  const src = geo.index ? geo.index.array : null;
  const cnt = src ? src.length : p.count;
  const map = new Map(), verts = [], uvs = [], outIdx = [];
  const remap = new Int32Array(p.count);
  const kx = 1 / cell;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = Math.round(x * kx) + ',' + Math.round(y * kx) + ',' + Math.round(z * kx);
    let v = map.get(k);
    if (v === undefined) {
      v = verts.length / 3; map.set(k, v);
      verts.push(x, y, z);
      uvs.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    remap[i] = v;
  }
  const seen = new Set();
  const push = (a, b, c) => {
    a = remap[a]; b = remap[b]; c = remap[c];
    if (a === b || b === c || a === c) return;
    const s = a < b ? (b < c ? a + ',' + b + ',' + c : (a < c ? a + ',' + c + ',' + b : c + ',' + a + ',' + b))
                    : (a < c ? b + ',' + a + ',' + c : (b < c ? b + ',' + c + ',' + a : c + ',' + b + ',' + a));
    if (seen.has(s)) return;
    seen.add(s);
    outIdx.push(a, b, c);
  };
  for (let i = 0; i < cnt; i += 3) push(src ? src[i] : i, src ? src[i + 1] : i + 1, src ? src[i + 2] : i + 2);
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  out.setIndex(outIdx);
  out.computeVertexNormals();
  return out;
}
function decimateTo(geo, target) {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
  let cell = size * 0.012, best = geo;
  for (let it = 0; it < 14; it++) {
    const g = clusterDecimate(geo, cell);
    if (triCount(g) <= target) return g;
    best = g; cell *= 1.35;
  }
  return best;
}
function prepProp(root, targetH) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse(m => {
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    for (const k in g.attributes) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    parts.push(g);
  });
  if (!parts.length) return null;
  const geo = decimateTo(mergeGeos(parts), 1000);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const s = targetH / Math.max(0.001, bb.max.y - bb.min.y);
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  geo.applyMatrix4(new THREE.Matrix4().makeScale(s, s, s)
    .multiply(new THREE.Matrix4().makeTranslation(-cx, -bb.min.y, -cz)));
  return geo;
}
async function loadProps() {
  await Promise.all(Object.entries(PROP_FILES).map(([k, [f, h, mat]]) => new Promise(res => {
    gltfLoader.load('assets/props/' + f, g => {
      const geo = prepProp(g.scene, h);
      if (geo) { PROP_LIST.push({ geo, mat, h });  }
      res();
    }, undefined, () => res());
  })));
}
const humanSrc = {};
const BONES = ['Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2', 'Bip01 Neck', 'Bip01 Head',
  'Bip01 L Thigh', 'Bip01 L Calf', 'Bip01 L Foot', 'Bip01 R Thigh', 'Bip01 R Calf', 'Bip01 R Foot',
  'Bip01 L Clavicle', 'Bip01 R Clavicle', 'Bip01 L UpperArm', 'Bip01 L Forearm', 'Bip01 L Hand',
  'Bip01 R UpperArm', 'Bip01 R Forearm', 'Bip01 R Hand'];
const AX = new V3(1, 0, 0), AY = new V3(0, 1, 0), AZ = new V3(0, 0, 1);

function findBone(root, name) {
  return root.getObjectByName(name) || root.getObjectByName(name.replace(/ /g, '_')) || null;
}

let _fb = null;
function fallbackPerson() {
  if (_fb) return _fb;
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0x5b6470 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.62, 4, 8), mat);
  body.position.y = 0.98; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), mat);
  head.position.y = 1.52; g.add(head);
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.86, 8), mat);
  legs.position.y = 0.43; g.add(legs);
  _fb = { scene: g, animations: [] };
  return _fb;
}



function clusterPerson(geo, cell) {
  const pos = geo.attributes.position;
  if (!pos || pos.count < 400) return geo;
  const key = new Map();
  const rep = new Int32Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = Math.round(v.x / cell) + ',' + Math.round(v.y / cell) + ',' + Math.round(v.z / cell);
    let r = key.get(k);
    if (r === undefined) { r = i; key.set(k, r); }
    rep[i] = r;
  }
  const idx = geo.index ? geo.index.array : null;
  const n = idx ? idx.length : pos.count;
  const out = [];
  for (let i = 0; i < n; i += 3) {
    const a = rep[idx ? idx[i] : i], b = rep[idx ? idx[i + 1] : i + 1], c = rep[idx ? idx[i + 2] : i + 2];
    if (a === b || b === c || a === c) continue;
    out.push(a, b, c);
  }
  if (out.length < 60) return geo;
  // compact
  const remap = new Int32Array(pos.count).fill(-1);
  let next = 0;
  for (const i of out) if (remap[i] < 0) remap[i] = next++;
  const ng = new THREE.BufferGeometry();
  for (const name in geo.attributes) {
    const src = geo.attributes[name];
    const arr = new Float32Array(next * src.itemSize);
    for (let i = 0; i < pos.count; i++) {
      const r = remap[i];
      if (r < 0) continue;
      for (let k = 0; k < src.itemSize; k++) arr[r * src.itemSize + k] = src.array[i * src.itemSize + k];
    }
    ng.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize));
  }
  ng.setIndex(out.map(i => remap[i]));
  return ng;
}

const HUMAN_ATLAS = new Map();
function humanAtlas(meshes) {
  const maps = [];
  for (const m of meshes) {
    const mp = m.material && m.material.map;
    if (!mp || !mp.image) return null;
    maps.push(mp);
  }
  if (maps.length > 4) return null;
  const key = maps.map(x => x.uuid).join('|');
  const hit = HUMAN_ATLAS.get(key);
  if (hit) return hit;
  const Q = 512, S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#c8a184'; ctx.fillRect(0, 0, S, S);
  const slots = [];
  for (let i = 0; i < maps.length; i++) {
    const ox = (i % 2) * Q, oy = ((i / 2) | 0) * Q;
    try { ctx.drawImage(maps[i].image, ox, oy, Q, Q); } catch (e) { return null; }
    slots.push([ox / S, oy / S]);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = maps[0].colorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  const rec = { tex, slots };
  HUMAN_ATLAS.set(key, rec);
  return rec;
}
// merge a person's 3 skinned meshes into 1 draw call, keeping every texture in a shared atlas
function mergeHumanSkins(obj) {
  const meshes = [];
  obj.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  if (meshes.length < 2) return;
  const sk = meshes[0].skeleton;
  const b0 = sk.bones[0];
  for (const m of meshes) if (!m.skeleton || m.skeleton.bones[0] !== b0) return;
  const atlas = humanAtlas(meshes);
  const A = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'];
  let vc = 0, ic = 0;
  for (const m of meshes) {
    const g = m.geometry;
    vc += g.attributes.position.count;
    ic += g.index ? g.index.count : g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  for (const a of A) {
    const size = meshes[0].geometry.attributes[a] ? meshes[0].geometry.attributes[a].itemSize : 0;
    if (size) geo.setAttribute(a, new THREE.BufferAttribute(new Float32Array(vc * size), size));
  }
  const col = new THREE.BufferAttribute(new Float32Array(vc * 3), 3);
  const idx = new Uint32Array(ic);
  let vo = 0, io = 0, at = 0;
  for (let mi = 0; mi < meshes.length; mi++) {
    const m = meshes[mi];
    const g = m.geometry, n = g.attributes.position.count;
    const slot = atlas ? atlas.slots[mi] : [0, 0];
    const us = atlas ? 0.5 : 1;
    for (const a of A) {
      const src = g.attributes[a], dst = geo.attributes[a];
      if (!src || !dst) continue;
      dst.array.set(src.array.subarray(0, n * src.itemSize), vo * src.itemSize);
    }
    if (atlas && geo.attributes.uv) {
      const uv = geo.attributes.uv.array;
      for (let i = 0; i < n; i++) {
        uv[(vo + i) * 2] = uv[(vo + i) * 2] * us + slot[0];
        uv[(vo + i) * 2 + 1] = uv[(vo + i) * 2 + 1] * us + slot[1];
      }
    }
    const c = (m.material && m.material.color) ? m.material.color : new THREE.Color(0x888888);
    for (let i = 0; i < n; i++) { col.array[(vo + i) * 3] = c.r; col.array[(vo + i) * 3 + 1] = c.g; col.array[(vo + i) * 3 + 2] = c.b; }
    if (g.index) { const gi = g.index.array; for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo; io += gi.length; }
    else { for (let i = 0; i < n; i++) idx[io + i] = i + vo; io += n; }
    at = Math.max(at, (m.material && m.material.alphaTest) || 0);
    vo += n;
  }
  geo.setAttribute('color', col);
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (atlas) mat.map = atlas.tex;
  if (at > 0) mat.alphaTest = at;
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.bind(sk, meshes[0].bindMatrix);
  geo.computeBoundingSphere();
  mesh.frustumCulled = true;
  const parent = meshes[0].parent;
  for (const m of meshes) { if (m.parent) m.parent.remove(m); }
  parent.add(mesh);
}

class Human {
  constructor(src, clips) {
    this.clips = clips || null;
    this.obj = skClone(src.scene);
    this.obj.traverse(o => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.frustumCulled = false;
        const m = o.material;
        const nm = (m.name || '');
        const tint = new THREE.Color(1, 1, 1);
        if (nm.indexOf('head') >= 0) {
          const t = Math.random();
          tint.setRGB(0.90 + t * 0.16, 0.86 + t * 0.15, 0.82 + t * 0.14);
        }
        if (nm.indexOf('body') >= 0) {
          const SHIRT = [0xffffff, 0xefe7d4, 0xa8bfd6, 0x6d7f96, 0xd9c27a, 0x9c6f4e, 0x4a5a48, 0x7a3b3b, 0x2e3440, 0xb9a3c9, 0x3f6f7a, 0xc98a6b, 0x5b6b8c];
          tint.setHex(SHIRT[(Math.random() * SHIRT.length) | 0]);
        }
        if (nm.indexOf('opacity') >= 0 && m.map) {
          m.map.generateMipmaps = false;
          m.map.minFilter = THREE.LinearFilter;
          m.map.needsUpdate = true;
        }
        if (nm.indexOf('opacity') >= 0 && m.map) tint.multiplyScalar(0.45);
        o.material = new THREE.MeshLambertMaterial({
          map: m.map || null, color: tint,
          alphaTest: Math.max(m.alphaTest || 0, m.transparent ? 0.5 : 0, nm.indexOf('opacity') >= 0 ? 0.62 : 0), transparent: false, side: m.side
        });
      }
    });
    this.obj.scale.setScalar(0.965 + Math.random() * 0.07);
    mergeHumanSkins(this.obj);
    this.bones = {};
    this.rest = {};
    for (const n of BONES) {
      const bn = findBone(this.obj, n);
      if (bn) { this.bones[n] = bn; this.rest[n] = bn.quaternion.clone(); }
    }
    this.obj.updateMatrixWorld(true);
    this.pw = {};
    for (const n in this.bones) {
      const p = this.bones[n].parent;
      const q = new Q(); p.getWorldQuaternion(q);
      this.pw[n] = q.invert();
    }
    this.walk = 0; this.sit = 0; this.phase = 0; this.pay = 0;
    this.tmp = new Q();
    this.mixer = new THREE.AnimationMixer(this.obj);
    this.actions = {};
    this.act = null;
    const set = this.clips || {};
    for (const k in set) {
      if (!set[k]) continue;
      const a = this.mixer.clipAction(set[k]);
      a.enabled = true;
      this.actions[k] = a;
    }
  }
  setAction(name, once) {
    if (this.act === name || !this.actions[name]) return;
    const a = this.actions[name];
    const prev = this.actions[this.act];
    a.reset();
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    a.clampWhenFinished = !!once;
    a.setEffectiveTimeScale(1);
    a.setEffectiveWeight(1);
    a.play();
    if (prev && prev !== a) prev.crossFadeTo(a, 0.22, false);
    this.act = name;
  }
  set(name, axis, angle, out) {
    const bn = this.bones[name];
    if (!bn) return;
    const ax = axis.clone().applyQuaternion(this.pw[name]).normalize();
    const d = new Q().setFromAxisAngle(ax, angle);
    out[name] = out[name] ? out[name].multiply(d) : this.rest[name].clone().multiply(d);
  }
  applyCrouch(cr) {
    if (cr < 0.01) return;
    const d = (name, ang) => {
      const bn = this.bones[name]; if (!bn) return;
      const ax = AX.clone().applyQuaternion(this.pw[name]).normalize();
      bn.quaternion.multiply(new Q().setFromAxisAngle(ax, ang));
    };
    d('Bip01 Spine', 0.34 * cr);
    d('Bip01 Spine1', 0.10 * cr);
    d('Bip01 Neck', -0.34 * cr);
    d('Bip01 L Thigh', 0.62 * cr);
    d('Bip01 R Thigh', 0.62 * cr);
    d('Bip01 L Calf', -1.05 * cr);
    d('Bip01 R Calf', -1.05 * cr);
  }
  pose(sit, walk, phase, pay, crouch) {
    const q = {};
    const s = sit, w = walk, cr = crouch || 0;
    const sw = Math.sin(phase), cw = Math.cos(phase);
    this.set('Bip01 Pelvis', AX, 0.05 * cr + 0.02 * s, q);
    this.set('Bip01 Spine', AX, 0.46 * cr + 0.12 * s - 0.03 * w, q);
    this.set('Bip01 Spine1', AX, 0.10 * cr + 0.05 * s, q);
    this.set('Bip01 Neck', AX, -0.46 * cr - 0.10 * s, q);
    this.set('Bip01 Head', AX, -0.10 * cr, q);
    this.set('Bip01 Head', AY, 0.30 * pay, q);
    const th = 0.46 * w * sw, th2 = -0.46 * w * sw;
    this.set('Bip01 L Thigh', AX, lerp(th + 0.80 * cr, 1.46, s), q);
    this.set('Bip01 R Thigh', AX, lerp(th2 + 0.80 * cr, 1.46, s), q);
    this.set('Bip01 L Calf', AX, lerp(-1.25 * cr - Math.max(0, -sw) * 0.70 * w - 0.04, -1.50, s), q);
    this.set('Bip01 R Calf', AX, lerp(-1.25 * cr - Math.max(0, sw) * 0.70 * w - 0.04, -1.50, s), q);
    this.set('Bip01 L Foot', AX, lerp(0.32 * cr + 0.10 * w * cw, 0.10, s), q);
    this.set('Bip01 R Foot', AX, lerp(0.32 * cr - 0.10 * w * cw, 0.10, s), q);
    // arms down at the sides
    this.set('Bip01 L UpperArm', AZ, -1.24 + 0.16 * cr, q);
    this.set('Bip01 R UpperArm', AZ, 1.24 - 0.16 * cr, q);
    this.set('Bip01 L UpperArm', AX, -0.34 * w * sw - 0.30 * s, q);
    this.set('Bip01 R UpperArm', AX, 0.34 * w * sw - 0.30 * s - 1.05 * pay, q);
    this.set('Bip01 L Forearm', AY, 0.22 + 0.10 * s, q);
    this.set('Bip01 R Forearm', AY, -0.22 - 0.10 * s - 0.35 * pay, q);
    for (const n in q) this.bones[n].quaternion.copy(q[n]);
    this.obj.position.y = -0.40 * s - 0.44 * cr;
  }
}

// banknote held by the payer
let noteTex = null;
function makeNote() {
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 64;
  const x = cv.getContext('2d');
  x.fillStyle = '#8e5aa6'; x.fillRect(0, 0, 128, 64);
  x.fillStyle = '#b98ac9'; x.fillRect(4, 4, 120, 56);
  x.fillStyle = '#3a2246'; x.font = '700 22px Cairo, sans-serif'; x.textAlign = 'center';
  x.fillText('١٠ جنيهات', 64, 28); x.font = '400 13px Cairo, sans-serif'; x.fillText('مصر', 64, 48);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; noteTex = t; return t;
}

const SEATS = [
  { x: -0.54, z: 0.98, y: 0.82 }, { x: -0.14, z: 0.98, y: 0.82 }, { x: 0.48, z: 0.98, y: 0.82 },
  { x: -0.54, z: 1.52, y: 0.82 }, { x: -0.14, z: 1.52, y: 0.82 }, { x: 0.48, z: 1.52, y: 0.82 },
  { x: -0.54, z: 2.06, y: 0.82 }, { x: -0.14, z: 2.06, y: 0.82 }, { x: 0.48, z: 2.06, y: 0.82 },
  { x: -0.54, z: 2.60, y: 0.82 }, { x: -0.14, z: 2.60, y: 0.82 }, { x: 0.48, z: 2.60, y: 0.82 },
  { x: 0.26, z: 0.42, y: 0.85 }, { x: 0.60, z: 0.42, y: 0.85 }
];
const seatUsed = SEATS.map(() => false);
const people = [];
const PAY_SPOT = new V3(0.60, 0, 0.70);

class Rider {
  constructor(model, fromOutside) {
    let src = humanSrc[model];
    if (!src) src = humanSrc[PEOPLE.find(n => humanSrc[n])];
    if (!src) src = fallbackPerson();
    this.h = new Human(src, ANIM[model.charAt(0) === 'f' ? 'f' : 'm']);
    this.h.obj.position.set(0, 0, 0);
    this.human = this.h;
    this.group = new THREE.Group();
    this.group.add(this.h.obj);
    van.add(this.group);
    this.state = 'walk';
    this.path = [];
    this.speed = 1.35;
    this.seat = -1;
    this.sitW = 0; this.walkW = 1; this.payW = 0; this.crouchW = 0; this.phase = 0;
    this.angry = false;
    this.note = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.075), new THREE.MeshBasicMaterial({ map: noteTex, side: THREE.DoubleSide, transparent: true }));
    this.note.visible = false;
    const hand = this.h.bones['Bip01 R Hand'];
    if (hand) { hand.add(this.note); this.note.position.set(0.06, 0, 0); this.note.rotation.set(Math.PI / 2, 0, 0); }
    this.fare = 10;
    this.standT = 0;
    this.dodger = false;
    this.dodgerFired = false;
  }
  place(x, z, face) { this.group.position.set(x, 0, z); this.group.rotation.y = face; }
  walkTo(pts) { this.path = pts.slice(); }
  update(dt) {
    const p = this.group.position;
    if (this.state === 'walk' || this.state === 'leave' || this.state === 'toSeat') {
      if (this.path.length) {
        const t = this.path[0];
        const dx = t.x - p.x, dz = t.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.06) {
          this.path.shift();
          if (!this.path.length) {
            if (this.state === 'toSeat') { this.state = 'sit'; this.takeSeat(); }
            else if (this.state === 'walk') {
              if (this.dodger) {
                this.state = 'toSeat';
                const seat = freeSeat();
                this.seat = seat;
                if (seat >= 0) {
                  const s2 = SEATS[seat];
                  this.walkTo([{ x: 0.58, z: s2.z + 0.30 }, { x: s2.x + 0.10, z: s2.z + 0.10 }, { x: s2.x, z: s2.z }]);
                } else this.dead = true;
              } else {
                this.state = 'pay'; this.note.visible = true; this.group.rotation.y = -Math.PI * 0.45;
                Voice.play('fare');
              }
            }
            else if (this.state === 'leave') { this.dead = true; }
          }
        } else if (this.standT <= 0) {
          const step = Math.min(d, this.speed * dt);
          p.x += dx / d * step; p.z += dz / d * step;
          this.group.rotation.y = Math.atan2(dx, dz);
          this.phase += dt * 6.6;
        }
        this.walkW = lerp(this.walkW, 1, dt * 8);
        this.payW = lerp(this.payW, 0, dt * 8);
        this.sitW = lerp(this.sitW, 0, dt * 6);
        const inside = (p.x < 0.95 && p.z > -0.6 && p.z < 3.3);
        this.crouchW = lerp(this.crouchW, inside ? 1 : 0, dt * 5);
      } else {
        this.walkW = lerp(this.walkW, 0, dt * 8);
      }
    } else if (this.state === 'pay') {
      this.walkW = lerp(this.walkW, 0, dt * 8);
      this.payW = lerp(this.payW, 1, dt * 6);
      this.sitW = lerp(this.sitW, 0, dt * 6);
    } else if (this.state === 'sit') {
      this.walkW = lerp(this.walkW, 0, dt * 8);
      this.payW = lerp(this.payW, 0, dt * 6);
      this.sitW = lerp(this.sitW, 1, dt * 5);
    }
    let want = this.state === 'sit' ? 'sit' : (this.state === 'pay' ? 'idle' : 'walk');
    if (this.standT > 0) { this.standT -= dt; want = 'stand'; }
    if (this.h.actions && this.h.actions[want]) {
      this.h.setAction(want, want === 'sit' || want === 'stand');
      this.h.mixer.update(dt);
      this.h.applyCrouch(0);
    } else {
      this.h.pose(this.sitW, this.walkW, this.phase, this.payW, this.crouchW);
    }
    if (this.state === 'sit') {
      const s = SEATS[this.seat];
      this.group.position.x = lerp(this.group.position.x, s.x, dt * 6);
      this.group.position.z = lerp(this.group.position.z, s.z - 0.02, dt * 6);
      if (this.h.actions.sit) {
        this.h.obj.position.y = lerp(this.h.obj.position.y, -0.20, dt * 6);
        this.h.obj.position.z = lerp(this.h.obj.position.z, 0.44 * this.sitW, dt * 6);
      } else {
        this.h.obj.position.y = -0.42 * this.sitW;
      }
    }
    const onFloor = (p.x < 0.95 && p.z > -0.75 && p.z < 3.4);
    this.group.position.y = lerp(this.group.position.y, onFloor ? CAB.floorY : 0, dt * 8);
  }
  takeSeat() {
    const s = SEATS[this.seat];
    this.group.position.set(s.x, CAB.floorY, s.z - 0.02);
    this.group.rotation.y = Math.PI;
  }
  leave() {
    if (this.seat >= 0) { seatUsed[this.seat] = false; this.seat = -1; }
    const doorZ = (CAB.doorZ0 + CAB.doorZ1) / 2;
    Voice.play('getoff');
    if (this.state === 'sit' && this.h.actions && this.h.actions.stand) {
      this.standT = 1.9;
      this.h.setAction('stand', true);
    }
    this.state = 'leave';
    this.walkTo([
      { x: 0.42, z: doorZ }, { x: 0.62, z: doorZ }, { x: 1.4, z: doorZ + 0.2 }, { x: 3.0, z: doorZ + 0.6 }, { x: 4.6, z: doorZ + 1.0 }
    ]);
  }
}

function freeSeat() {
  const i = seatUsed.findIndex(u => !u);
  if (i < 0) return -1;
  seatUsed[i] = true;
  return i;
}

// ---------------------------------------------------------------- audio (synthesised, no assets)
const Audio1 = {
  ctx: null, hornOsc: null, engOsc: null, engGain: null, on: false, duckF: 1,
  start() {
    if (this.on) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC(); this.on = true;
    const g = this.ctx.createGain(); g.gain.value = 0.0; g.connect(this.ctx.destination);
    const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 46;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
    o.connect(f); f.connect(g); o.start();
    this.engOsc = o; this.engGain = g;
  },
  engine(v) {
    if (!this.on) return;
    const t = this.ctx.currentTime;
    this.engOsc.frequency.setTargetAtTime(42 + v * 8.5, t, 0.15);
    this.engGain.gain.setTargetAtTime((0.012 + v * 0.012) * this.duckF, t, 0.2);
  },
  duck(sec) {
    if (!this.on) return;
    const t = this.ctx.currentTime;
    this.duckF = 0.28;
    this.engGain.gain.setTargetAtTime(0.012 * 0.28, t, 0.06);
    clearTimeout(this._dt);
    this._dt = setTimeout(() => { this.duckF = 1; if (this.on) this.engGain.gain.setTargetAtTime(0.02, this.ctx.currentTime, 0.18); }, (sec || 2) * 1000);
  },
  horn() {
    if (!this.on) return;
    const t = this.ctx.currentTime;
    const g = this.ctx.createGain(); g.connect(this.ctx.destination);
    g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.02);
    g.gain.setValueAtTime(0.16, t + 0.28); g.gain.linearRampToValueAtTime(0, t + 0.42);
    for (const fr of [392, 494]) {
      const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = fr;
      o.connect(g); o.start(t); o.stop(t + 0.45);
    }
  }
};

// ---------------------------------------------------------------- game state
const LINES = [
  { name: 'سيدي جابر — محطة الرمل', stops: [{ name: 'سيدي جابر', d: 0 }, { name: 'سبورتنج', d: 132 }, { name: 'كليوباترا', d: 264 }, { name: 'محطة الرمل', d: 396 }] },
  { name: 'محطة مصر — سيدي جابر', stops: [{ name: 'محطة مصر', d: 0 }, { name: 'المنشية', d: 150 }, { name: 'العطارين', d: 300 }, { name: 'محطة الرمل', d: 460 }, { name: 'لوران', d: 620 }, { name: 'سيدي جابر', d: 780 }] }
];
let STOPS = LINES[0].stops;
const G = {
  mode: 'stop', stop: 0, dist: 0, v: 0, money: 0, fare: 10,
  camYaw: 0.0, camPitch: -0.20, dragging: false, px: 0, py: 0,
  wait: 0, called: false, boarding: 0, event: null, done: false, t: 0, look: -0.60, lastDrag: -9,
  line: 0, tripMoney: 0, dayMoney: 0, dayTrips: 0, events: []
};

const ui = {
  stop: $('#stopName'), money: $('#money'), say: $('#say'),
  right: $('#bRight'), left: $('#bLeft'), route: $('#route'), foot: $('#foot')
};
function say(txt, who) {
  ui.say.innerHTML = (who ? '<span class="who">' + who + ':</span> ' : '') + txt;
  ui.say.classList.add('on');
  clearTimeout(say._t);
  say._t = setTimeout(() => ui.say.classList.remove('on'), 4200);
}
function setBtns(rl, ra, ll, la, rDis, lDis) {
  ui.right.textContent = rl; ui.right.onclick = ra ? () => { Audio1.start(); ra(); } : null;
  ui.left.textContent = ll; ui.left.onclick = la ? () => { Audio1.start(); la(); } : null;
  ui.right.disabled = !!rDis; ui.left.disabled = !!lDis;
}
let mapMax = 1;
function buildMap() {
  const box = document.getElementById('mdots');
  if (!box) return;
  mapMax = STOPS[STOPS.length - 1].d || 1;
  box.innerHTML = STOPS.map((s, i) => '<i class="mdot" data-i="' + i + '" style="bottom:' + (14 + (s.d / mapMax) * 130) + 'px"></i>').join('');
  updateMap();
}
function updateMap() {
  const van = document.getElementById('mvan');
  if (!van) return;
  const p = clamp(G.dist / (mapMax || 1), 0, 1);
  van.style.bottom = (14 + p * 130) + 'px';
  const dots = document.querySelectorAll('#mdots .mdot');
  for (let i = 0; i < dots.length; i++) dots[i].className = 'mdot' + (i < G.stop ? ' done' : i === G.stop ? ' on' : '');
}
function updateHud() {
  const s = STOPS[Math.min(G.stop + (G.mode === 'stop' ? 0 : 1), STOPS.length - 1)];
  ui.stop.innerHTML = '<small>' + (G.mode === 'stop' ? 'الوقفة' : 'الوقفة الجاية') + '</small><span>' + s.name + '</span>';
  ui.money.innerHTML = '<b>' + G.money + '</b> جنيه';
  ui.route.innerHTML = STOPS.map((_, i) => '<i class="dot ' + (i < G.stop ? 'done' : i === G.stop ? 'on' : '') + '"></i>').join('');
  updateMap();
}

function spawnRiders(n) {
  for (let i = 0; i < n; i++) {
    const model = pickModel();
    const r = new Rider(model);
    r.dodger = Math.random() < 0.34 && !G.dodgerQueued;
    if (r.dodger) G.dodgerQueued = true;
    const dz = rnd(-1.6, 1.6);
    const doorZ = (CAB.doorZ0 + CAB.doorZ1) / 2 + dz;
    r.place(4.3 + i * 0.6, doorZ, Math.PI);
    r.walkTo([
      { x: 2.6, z: doorZ }, { x: 1.45, z: doorZ + 0.1 }, { x: 1.00, z: doorZ },
      { x: 0.62, z: doorZ - 0.1 }, { x: 0.55, z: 0.30 },
      r.dodger ? { x: 0.58, z: 0.42 } : { x: PAY_SPOT.x, z: PAY_SPOT.z + i * 0.30 }
    ]);
    people.push(r);
    G.boarding++;
  }
}

const PEDS = [];
function spawnPeds(n) {
  for (let i = 0; i < n; i++) {
    const model = pickModel();
    const src = humanSrc[model];
    if (!src) continue;
    const h = new Human(src, ANIM[model.charAt(0) === 'f' ? 'f' : 'm']);
    const sgn = Math.random() < 0.5 ? -1 : 1;
    const x = sgn * (4.25 + Math.random() * 0.85);
    const z = -24 + Math.random() * 46;
    h.obj.position.set(x, 0.152, z);
    const dir = Math.random() < 0.5 ? 1 : -1;
    h.obj.rotation.y = dir > 0 ? 0 : Math.PI;
    scene.add(h.obj);
    if (h.actions.walk) { h.actions.walk.play(); h.act = 'walk'; }
    PEDS.push({ h, x, z, dir, speed: 0.75 + Math.random() * 0.55 });
  }
}
function spawnStanders(spots) {
  for (const sp of spots) {
    const model = pickModel();
    const src = humanSrc[model];
    if (!src) continue;
    const h = new Human(src, ANIM[model.charAt(0) === 'f' ? 'f' : 'm']);
    h.obj.position.set(sp.x, 0.152, sp.z);
    h.obj.rotation.y = sp.ry;
    scene.add(h.obj);
    const idle = h.actions.idle || h.actions.walk;
    if (idle) { idle.play(); h.act = 'idle'; }
    PEDS.push({ h, x: sp.x, z: sp.z, dir: 0, speed: 0, ry: sp.ry, fixed: true });
  }
}
function updatePeds(dt) {
  const scroll = (G.mode === 'drive' ? G.v : 0) * dt;
  for (const p of PEDS) {
    p.z += scroll + p.dir * p.speed * dt;
    if (!p.fixed) {
      if (p.z > 24) { p.z = -26; p.dir = 1; }
      if (p.z < -26) { p.z = 24; p.dir = -1; }
    }
    // keep walkers out of the van's envelope and off the camera
    const dxc = p.x - CAB.cam.x, dzc = p.z - CAB.cam.z;
    if (Math.abs(p.x) < 3.55) { p.x = Math.sign(p.x || 1) * (4.35 + Math.random() * 0.55); }
    if (Math.hypot(dxc, dzc) < 2.1) { p.z = CAB.cam.z + (dzc >= 0 ? 1 : -1) * 2.6; }
    p.h.obj.position.set(p.x, 0.152, p.z);
    p.h.obj.rotation.y = p.fixed ? p.ry : (p.dir > 0 ? 0 : Math.PI);
    if (p.h.mixer) p.h.mixer.update(dt);
  }
}

function seedRiders(n) {
  for (let k = 0; k < n; k++) {
    const seat = freeSeat();
    if (seat < 0) return;
    const r = new Rider(pickModel(), false);
    r.seat = seat;
    r.state = 'sit';
    r.sitW = 1; r.walkW = 0; r.payW = 0;
    r.takeSeat();
    if (r.h.actions && r.h.actions.sit) {
      const a = r.h.actions.sit;
      a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play();
      a.time = a.getClip().duration;
      r.h.act = 'sit';
      r.h.mixer.update(0);
    }
    people.push(r);
  }
}

function collect(r) {
  if (!r || r.state !== 'pay') return;
  Voice.play('thanks');
  r.note.visible = false;
  G.money += r.fare;
  G.boarding--;
  ui.money.classList.remove('flash'); void ui.money.offsetWidth; ui.money.classList.add('flash');
  const seat = freeSeat();
  r.seat = seat;
  r.state = 'toSeat';
  const doorZ = (CAB.doorZ0 + CAB.doorZ1) / 2;
  if (seat >= 0) {
    const s = SEATS[seat];
    const pts = s.z < 0 ? [{ x: 0.50, z: 0.10 }, { x: s.x, z: s.z + 0.34 }, { x: s.x, z: s.z }]
      : [{ x: 0.55, z: 0.30 }, { x: 0.20, z: 0.62 }, { x: 0.20, z: s.z + 0.34 }, { x: s.x, z: s.z + 0.20 }, { x: s.x, z: s.z }];
    r.walkTo(pts);
  } else {
    r.leave();
  }
  updateHud();
}

function callOut() {
  G.called = true;
  say('الرمل… الرمل… يا رمل!', 'التباع');
  Voice.play('callout');
  const maxR = Math.max(2, QUALITY[QNAME].riders);
  spawnRiders(Math.random() < 0.4 ? 2 : Math.min(maxR, 3));
  setBtns('مستني الركاب…', () => {
    const p = people.find(x => x.state === 'pay');
    if (p) collect(p);
  }, 'كمّل', depart, true, false);
}

function depart() {
  if (G.mode !== 'stop') return;
  G.mode = 'drive';
  G.called = false;
  G.wait = 0;
  setBtns('كلاكس', () => Audio1.horn(), 'كمّل', depart, false, true);
  say('كمّل يا أسطى… ' + STOPS[G.stop + 1].name + ' على طول', '');
  updateHud();
}

// ---------------------------------------------------------------- incidents
function planEvents() {
  const end = STOPS[STOPS.length - 1].d;
  const kinds = ['fare', 'exit', 'checkpoint', 'dodger'];
  const picks = [];
  const n = 3;
  for (let i = 0; i < n; i++) {
    const at = end * (0.22 + i * 0.27) + rnd(-15, 15);
    picks.push({ at, kind: kinds[(Math.random() * kinds.length) | 0], done: false });
  }
  G.events = picks;
}
function seated() { return people.filter(p => p.state === 'sit'); }

function fireEvent(ev, forced) {
  const pool = seated();
  if (!pool.length && ev.kind !== 'checkpoint' && !forced) { ev.done = true; return; }
  const r = forced || (pool.length ? pool[(Math.random() * pool.length) | 0] : null);
  ev.done = true;
  if (ev.kind === 'fare' && r) {
    G.event = { kind: 'fare', rider: r };
    say('أنا معايا خمسة بس يا أسطى… الأجرة خمسة ولا إيه؟', 'راكب');
    setBtns('خد الخمسة', () => {
      G.money += 5; r.fare = 0;
      say('ماشي يا عم، ربنا يكرمك.', '');
      ui.money.classList.remove('flash'); void ui.money.offsetWidth; ui.money.classList.add('flash');
      updateHud(); endEvent();
    }, 'عشرة زي ما اتفقنا', () => {
      G.money += 10; r.angry = true;
      say('خد عشرة… بس بلاش تزعّق.', 'راكب');
      ui.money.classList.remove('flash'); void ui.money.offsetWidth; ui.money.classList.add('flash');
      updateHud(); endEvent();
    }, false, false);
  } else if (ev.kind === 'checkpoint') {
    G.event = { kind: 'checkpoint' };
    G.v = Math.min(G.v, 6);
    say('كمين قدام… عسكري بيشاور لك.', '');
    Voice.play('checkpoint');
    setBtns('اقف له', () => {
      G.forceStop = true;
      G.money = Math.max(0, G.money - 5);
      say('خمسة جنيه ومشينا.', '');
      updateHud();
      setTimeout(() => { G.event = null; G.forceStop = false; if (G.mode === 'drive') setBtns('كلاكس', () => Audio1.horn(), 'كمّل', depart, false, false); }, 2200);
    }, 'كمّل وانت محترم', () => {
      Voice.play('respect');
      if (Math.random() < 0.4) {
        G.money = Math.max(0, G.money - 15);
        say('لحقك… غرامة ١٥ جنيه.', '');
        updateHud();
      } else {
        say('عدّينا. مفيش حاجة.', '');
      }
      endEvent();
    }, false, false);
  } else if (ev.kind === 'dodger' && r) {
    G.event = { kind: 'dodger', rider: r };
    say('الراكب ده قعد من غير ما يدفع.', '');
    Voice.play('money');
    setBtns('روح له وخد الأجرة', () => {
      G.money += 10;
      say('دفع وهو مكسوف.', '');
      updateHud(); endEvent();
    }, 'سامحه', () => {
      say('سيبه، ربنا يكرمك.', '');
      endEvent();
    }, false, false);
  } else {
    G.event = { kind: 'exit', rider: r };
    say('نزّلني عند الفكة دي يا أسطى، أنا قربت.', 'راكبة');
    Voice.play('change');
    setBtns('نزّلها هنا', () => {
      G.forceStop = true;
      G.event.leaving = true;
      say('استنى بس…', '');
    }, 'الوقفة الجاية', () => {
      say('ماشي، الوقفة الجاية.', '');
      G.money += 2;
      updateHud(); endEvent();
    }, false, false);
  }
}
function endEvent() {
  G.event = null;
  G.forceStop = false;
  if (G.mode === 'drive') setBtns('كلاكس', () => Audio1.horn(), 'كمّل', depart, false, false);
  else if (G.mode === 'stop' && G.stop >= STOPS.length - 1) setBtns('خلص المشوار', () => finish(), 'كمّل', () => finish(), false, false);
  else if (G.mode === 'stop') setBtns('نادي على الوقفة', callOut, 'كمّل', depart, false, false);
}

function arrive() {
  G.mode = 'stop';
  G.v = 0;
  G.stop++;
  G.called = false;
  G.boarding = 0;
  updateHud();
  if (G.stop >= STOPS.length - 1) {
    say('آخر المشوار. ' + G.money + ' جنيه في الجيب.', '');
    setBtns('خلص المشوار', () => finish(), 'كمّل', () => finish(), false, false);
  } else {
    say('وقفة ' + STOPS[G.stop].name, '');
    setBtns('نادي على الوقفة', callOut, 'كمّل', depart, false, false);
  }
}
function finish() {
  G.done = true;
  const trip = G.money - G.tripStart;
  G.dayTrips++;
  const last = G.line >= LINES.length - 1;
  $('#end').style.display = 'flex';
  $('#end h2').textContent = last ? 'خلص اليوم' : 'خلص المشوار';
  $('#endTxt').innerHTML = 'المشوار ده: <b>' + trip + '</b> جنيه<br>النهارده كله: <b>' + G.money + '</b> جنيه في ' + G.dayTrips + ' مشوار';
  const btn = $('#again');
  btn.textContent = last ? 'من الأول' : 'الخط التاني';
  btn.onclick = last ? () => location.reload() : () => startLine(G.line + 1);
}

function startLine(i) {
  G.line = i;
  STOPS = LINES[i].stops;
  buildMap();
  seatUsed.fill(false); people.length = 0;
  G.stop = 0; G.dist = 0; G.v = 0; G.mode = 'stop'; G.done = false;
  G.event = null; G.called = false; G.boarding = 0; G.dodgerQueued = false;
  G.forceStop = false;
  G.tripStart = G.money;
  for (const r of people) van.remove(r.group);
  people.length = 0;
  seatUsed.fill(false);
  planEvents();
  $('#end').style.display = 'none';
  updateHud();
  setBtns('نادي على الوقفة', callOut, 'كمّل', depart, false, false);
  say('خط ' + LINES[i].name + ' — ' + STOPS.length + ' وقفات', '');
  G.look = -0.60; G.lastDrag = -9;
}

// ---------------------------------------------------------------- input
canvas.addEventListener('pointerdown', e => { G.dragging = true; G.px = e.clientX; G.py = e.clientY; Audio1.start(); });
canvas.addEventListener('pointermove', e => {
  if (!G.dragging) return;
  const dx = e.clientX - G.px, dy = e.clientY - G.py;
  G.px = e.clientX; G.py = e.clientY;
  G.camYaw = clamp(G.camYaw - dx * 0.0042, -2.7, 1.15);
  G.look = G.camYaw; G.lastDrag = G.t;
  G.camPitch = clamp(G.camPitch - dy * 0.0032, -0.52, 0.42);
});
canvas.addEventListener('pointerup', () => G.dragging = false);
canvas.addEventListener('pointercancel', () => G.dragging = false);
$('#again').onclick = () => location.reload();

// ---------------------------------------------------------------- loop
let CAMMODE = 0;
const RIDE_CAM = new V3(0.10, 1.88, 3.00);
let last = performance.now(), fpsAcc = 0, fpsN = 0, fpsShown = 0, statT = 0;
let STEER = 0;
function placeCam(dt) {
  const sway = Math.min(1, G.v / 9.6);
  if (CAMMODE === 1) {
    camera.position.set(RIDE_CAM.x, RIDE_CAM.y + Math.sin(G.t * 8.1) * 0.006 * sway, RIDE_CAM.z);
    if (G.t - G.lastDrag > 2.5) G.look = lerp(G.look, G.camYaw, dt * 1.6);
    camera.rotation.set(-0.10 + G.camPitch * 0.6, G.look, 0, 'YXZ');
  } else {
    camera.position.set(
      CAB.cam.x + Math.sin(G.t * 11.3) * 0.0035 * sway,
      CAB.cam.y + Math.sin(G.t * 8.1) * 0.006 * sway,
      CAB.cam.z
    );
    const paying = people.some(r => r.state === 'pay');
    if (paying && G.t - G.lastDrag > 1.2) G.look = lerp(G.look, -1.30, dt * 2.2);
    else if (!paying && G.t - G.lastDrag > 2.5) G.look = lerp(G.look, G.camYaw, dt * 1.2);
    camera.rotation.set(G.camPitch + Math.sin(G.t * 7.7) * 0.004 * sway, G.look, Math.sin(G.t * 5.3) * 0.004 * sway, 'YXZ');
  }
}
function ensureDriver() {
  if (!DRIVER) return;
  DRIVER.obj.visible = true;
  DRIVER.heads.forEach(o => { o.visible = CAMMODE === 1; });
  // the model's shell stays hidden in every in-cab camera: the exterior roof reads as a white tile grid from inside
  if (window.__shellMeshes) window.__shellMeshes.forEach(o => { o.visible = false; });
  DRIVER.solve(STEER);
  if (CAMSCREEN) CAMSCREEN.visible = true;
  if (WHEEL) WHEEL.visible = true;
}
function setCamMode(m) {
  CAMMODE = m ? 1 : 0;
  G.camYaw = 0; G.look = 0; G.camPitch = CAMMODE ? -0.10 : -0.20; G.lastDrag = -9;
  ensureDriver();
  const b = document.getElementById('camBtn');
  if (b) b.textContent = CAMMODE ? 'كاميرا: الركاب' : 'كاميرا: السواق';
  // snap the camera to the exact frame for the new mode and draw it at once,
  // so no stale or half-moved frame is ever shown after a switch
  G.lastDrag = 1e9;
  placeCam(1 / 60);
  if (renderer && scene && camera) renderer.render(scene, camera);
}
document.addEventListener('click', (e) => {
  const t = e.target;
  if (t && t.closest && t.closest('#camBtn')) { e.preventDefault(); setCamMode(CAMMODE ? 0 : 1); }
}, true);

// the imported van model renders its inner faces black from the driver seat: one thin sliver at the
// roof line reads as a black wedge across the right window. Hide the shell, the model's own seat
// blocks and that sliver; keep the wheel, the dials and the trim (they are still used).
let __shellTrimmed = false;
function tintCeiling() {
  if (window.__ceilTinted) return;
  window.__ceilTinted = true;
  const touched = new Set();
  const jobs = [];
  scene.traverse(o => {
    if (!o.isMesh || !o.geometry || !o.visible) return;
    const P = o.geometry.attributes.position;
    if (!P) return;
    let hi = false;
    for (let i = 0; i < P.count; i++) if (P.getY(i) > 1.95) { hi = true; break; }
    if (hi) { jobs.push(o); touched.add(o.material); }
  });
  // give every mesh sharing a touched material a white colour attribute, so enabling vertex colours is safe
  scene.traverse(o => {
    if (!o.isMesh || !o.geometry || !touched.has(o.material)) return;
    const g = o.geometry, P = g.attributes.position;
    if (!g.attributes.color) {
      const a = new Float32Array(P.count * 3).fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
  });
  for (const o of jobs) {
    const g = o.geometry, P = g.attributes.position, C = g.attributes.color;
    for (let i = 0; i < P.count; i++) {
      const y = P.getY(i);
      if (y <= 1.95) continue;
      const k = 0.85 + 0.35 * clamp((P.getX(i) + 0.76) / 1.52, 0, 1);   // -15% at the left wall, +20% at the right window
      C.setXYZ(i, C.getX(i) * k, C.getY(i) * k, C.getZ(i) * k);
    }
    C.needsUpdate = true;
  }
  for (const m of touched) { if (m && !m.vertexColors) { m.vertexColors = true; m.needsUpdate = true; } }
}

function trimCabShell() {
  const cm = scene.getObjectByName('cabinMerged');
  const root = cm ? cm.parent : null; if (!root) return;
  const skip = new Set(Object.values(MATS));
  let n = 0;
  root.traverse(m => {
    if (!(m.isMesh || m.isSkinnedMesh)) return;
    if (skip.has(m.material)) return;
    const vc = m.geometry && m.geometry.attributes.position ? m.geometry.attributes.position.count : 0;
    let hide = vc > 10000 || (vc >= 1800 && vc <= 2600);
    if (!hide) {
      const bb = new THREE.Box3().setFromObject(m), c = bb.getCenter(new THREE.Vector3());
      if (c.y > 1.90 && c.z < -0.50 && c.x > 0.20) hide = true;
    }
    if (hide || NOCAB) { m.visible = false; n++; m.userData.big = vc > 20000; (window.__shellMeshes = window.__shellMeshes || []).push(m); }
  });
  window.__shellHidden = n;
}

function tick(now) {
  if (!__shellTrimmed) { __shellTrimmed = true; try { trimCabShell(); } catch (e) {} try { tintCeiling(); } catch (e) {} }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  G.t += dt;

  // driving
  if (G.mode === 'drive' && !G.done) {
    const stopD = STOPS[Math.min(G.stop + 1, STOPS.length - 1)].d;
    const remain = stopD - G.dist;
    if (G.forceStop) {
      G.v = Math.max(0, G.v - 4.2 * dt);
      if (G.v < 0.15 && G.event && G.event.leaving && !G.event.gone) {
        G.event.gone = true;
        G.event.rider.leave();
        say('على راحتك.', '');
        setTimeout(() => { if (G.event) { G.event = null; G.forceStop = false; setBtns('كلاكس', () => Audio1.horn(), 'كمّل', depart, false, false); } }, 2600);
      }
    } else if (!G.event) {
      const brake = G.v * G.v / (2 * 3.1) + 1.2;
      G.v = remain < brake ? Math.max(0.9, G.v - 3.1 * dt) : Math.min(9.6, G.v + 1.75 * dt);
      G.dist += G.v * dt;
      if (G.dist >= stopD - 0.06) { G.dist = stopD; arrive(); }
      for (const ev of G.events) if (!ev.done && G.dist > ev.at) fireEvent(ev);
    }
    Audio1.engine(G.v / 9.6);
    updateMap();
  } else {
    Audio1.engine(0);
  }

  // street scroll
  const d = G.dist;
  const backView = Math.abs(G.look) > 1.2;
  for (let i = 0; i < blocks.length; i++) {
    const z = ((i * BLOCK + d) % (BLOCK * BLOCKS)) - 80;
    blocks[i].position.z = z;
    // a block's geometry is centred on its origin: it only leaves the view
    // once its whole 40 m length is behind the camera (z - BLOCK/2 > 0.6).
    // Hiding it earlier punched a hole in the street right in front of the van.
    blocks[i].visible = backView || (z - BLOCK / 2) < 0.6;
  }
  for (const t of TRAFFIC) {
    t.z += t.speed * dt;
    if (t.z > 26) t.z = -52 - Math.random() * 20;
    if (t.z < -96) t.z = 22;
    t.grp.children[0].position.z = t.z;
  }
  updatePeds(dt);
  if (FAN) FAN.rotation.y += dt * 7.5;
  if (TASSEL) { TASSEL.rotation.z = Math.sin(G.t * 1.9) * 0.14; TASSEL.rotation.x = Math.sin(G.t * 1.3 + 1) * 0.07; }

  // a fare-dodger just sat down
  if (!G.event && G.mode === 'drive') {
    const d = people.find(r => r.dodger && r.state === 'sit' && !r.dodgerFired);
    if (d) { d.dodgerFired = true; fireEvent({ kind: 'dodger', done: false }, d); }
  }
  // riders
  for (let i = people.length - 1; i >= 0; i--) {
    const r = people[i];
    r.update(dt);
    if (r.dead) {
      van.remove(r.group);
      if (r.seat >= 0) { seatUsed[r.seat] = false; r.seat = -1; }
      people.splice(i, 1);
    }
  }

  if (G.mode === 'stop' && G.called && !G.event) {
    const paying = people.some(r => r.state === 'pay');
    ui.right.textContent = paying ? 'خد الأجرة' : 'مستني الركاب…';
    ui.right.disabled = !paying;
  }
  // driver hands: the wheel turns as the van works the road
  if (WHEEL) {
    STEER = Math.sin(G.dist * 0.42) * 0.20 + Math.sin(G.t * 0.83) * 0.055;
    WHEEL.rotation.z = STEER;
    if (DRIVER) { DRIVER.solve(STEER); placeFists(); }
  }
  // camera
  if (DRIVER && !DRIVER.obj.visible) ensureDriver();
  placeCam(dt);

  renderer.render(scene, camera);

  // stats
  fpsAcc += dt; fpsN++;
  if (now - statT > 400) {
    statT = now;
    fpsShown = Math.round(fpsN / fpsAcc);
    fpsAcc = 0; fpsN = 0;
    const inf = renderer.info.render;
    ui.foot.textContent = 'مثلثات ' + inf.triangles.toLocaleString('en') + ' · دراو ' + inf.calls + ' · ' + fpsShown + ' ف/ث';
  }
  window.__dbg9 = { scene, camera, THREE, G, MATS, TEX, Audio1, people, Voice };
  shrinkTextures(1024);
  setTimeout(() => {
    const near = PEDS.map(p => ({ d: Math.hypot(p.x - CAB.cam.x, p.z - CAB.cam.z), x: +p.x.toFixed(2), z: +p.z.toFixed(2), fixed: !!p.fixed }))
      .sort((a, b) => a.d - b.d).slice(0, 5);
    console.log('PEDS_NEAR ' + JSON.stringify(near));
  }, 2000);
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- boot
const bar = $('#bar i');
let prog = 0;
const bump = (p) => { prog += p; bar.style.width = Math.min(100, prog) + '%'; };
async function boot() {
  makeAtlas();
  makePosters();
  makeNote();
  Voice.preload();
  await loadSky();
  await loadTex(); bump(30);
  makeMats();
  makeStreetAtlas();
  MATS.sign = new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true });
  loadCabinModel();
  buildCabin(); bump(15); scene.add(makeBlobShadow());
  buildDriver();
  await loadProps();
  for (let i = 0; i < BLOCKS; i++) { const b = makeBlock(i); street.add(b); blocks.push(b); }
  // moving traffic: tuk-tuks and cars in the near lane, oncoming lorries in the far one
  buildTraffic('tuk', 2.25, -16, -2.6, 0, 7);
  buildTraffic('car', 2.35, -44, -1.4, 0, 1);
  buildTraffic('car', -2.30, -30, 6.4, Math.PI, 0);
  buildTraffic('tuk', -2.25, -96, 7.2, Math.PI, 3);
  bump(20);
  const clipJobs = [];
  for (const g of ['m', 'f']) for (const k in CLIP_FILES[g]) {
    clipJobs.push(new Promise(res => {
      gltfLoader.load('assets/people/' + CLIP_FILES[g][k], gl => {
        const cl = gl.animations && gl.animations[0];
        if (cl) { cl.tracks = cl.tracks.filter(t => t.name.indexOf('MotionExtractionHelper') < 0); ANIM[g][k] = cl; }
        res();
      }, undefined, () => res());
    }));
  }
  await Promise.all(clipJobs);
  await Promise.all(PEOPLE.map(n => new Promise(res => {
    gltfLoader.load('assets/people/' + n + '.glb', g => { g.scene.traverse(o => { if (o.isMesh && o.geometry) o.geometry = clusterPerson(o.geometry, 0.016); }); humanSrc[n] = g; bump(8); res(); }, undefined, () => { bump(8); res(); });
  })));
  buildDriverBody();
  G.tripStart = 0;
  buildMap();
  planEvents();
  seedRiders(+(new URLSearchParams(location.search).get('r') || 8));
  spawnPeds(0);
  spawnStanders([
    { x: 4.65, z: -5.2, ry: -Math.PI / 2 },   // waiting at the station
    { x: 4.95, z: -4.1, ry: -Math.PI / 2 },
    { x: 4.30, z: -6.4, ry: -Math.PI / 2 },
    { x: -4.60, z: 9.5, ry: Math.PI / 2 },    // vendor by his stand
    { x: -4.90, z: 15.0, ry: Math.PI / 2 }
  ]);
  updateHud();
  setBtns('نادي على الوقفة', callOut, 'كمّل', depart, false, false);
  say('خط ' + LINES[0].name + ' — نادي على الناس.', '');
  $('#load').classList.add('hide');
  if (location.search.indexOf('demo') >= 0) setTimeout(() => callOut(), 600);
  const cm = location.search.match(/cam=([-\d.,]+)/);
  if (cm) {
    const a = cm[1].split(',').map(Number);
    CAB.cam.set(a[0], a[1], a[2]);
    G.camYaw = a[3]; G.camPitch = a[4]; G.look = a[3]; G.lastDrag = 1e9;
  }
  requestAnimationFrame(tick);
}
boot();
