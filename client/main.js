import * as THREE from 'three';
import {
  createWorld, moveCharacter, raycastWorld, rayAABB, hitboxes, dirFromAngles, stepNade,
  PLAYER, WATER_LEVEL, HALF, GRID_RES, NADE,
} from '/shared/world.js';
import { WEAPONS, WEAPON_ORDER, freshAmmo, MAX_HP, MAX_SHIELD, NADES_START, INTERP_MS } from '/shared/weapons.js';
import { createCharacter, setCharacterWeapon, animateCharacter, gunMuzzleWorld, createViewmodel, createGun } from './character.js';
import { buildScenery, buildMinimapBase } from './scenery.js';
import { createCar, createMoto, spinWheels } from './vehicles.js';
import { VEHICLES, ICE } from '/shared/world.js';
import { PROTOCOL_VERSION } from '/shared/version.js';
import * as sfx from './audio.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
const ui = {
  menu: $('menu'), name: $('name'), play: $('play'), status: $('status'),
  hud: $('hud'), hpnum: $('hpnum'), hpfill: $('hpfill'), shfill: $('shfill'), mag: $('mag'), res: $('res'),
  weaponname: $('weaponname'), reloadtxt: $('reloadtxt'), slots: $('slots'), nadecount: $('nadecount'),
  killfeed: $('killfeed'), hitmarker: $('hitmarker'), dmgnum: $('dmgnum'), dmgflash: $('dmgflash'),
  scope: $('scope'), crosshair: $('crosshair'), underwater: $('underwater'), toast: $('toast'),
  scoreboard: $('scoreboard'), scorebody: $('scorebody'), death: $('death'), killer: $('killer'),
  fps: $('fps'), ping: $('ping'), minimap: $('minimap'), mousehint: $('mousehint'),
};

// ---------- renderer / cena ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const SKY = new THREE.Color(0xcfe9f7);
const WATER_FOG = new THREE.Color(0x1c6f9c);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fd0f0);
scene.fog = new THREE.Fog(SKY.clone(), 120, 520);

const BASE_FOV = 72;
const camera = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.05, 2000);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xd8f0ff, 0x6a7a55, 0.9));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera;
sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 400;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(-0.45, 1, -0.35).normalize();

// pós-processamento: brilho (bloom) suave em lanternas, faróis e explosões
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.35, 0.5, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let useComposer = true;

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// ---------- mundo ----------
let world = null;
let minimapBase = null;
let skyParts = null;

function buildWorld(seed) {
  world = createWorld(seed);
  skyParts = buildScenery(world, scene);
  minimapBase = buildMinimapBase(world);
  scene.background = SKY.clone();
}

// ---------- estado ----------
const me = { x: 0, y: 10, z: 0, vx: 0, vy: 0, vz: 0, onGround: false };
const st = {
  id: null, life: 0, alive: false, hp: MAX_HP, sh: MAX_SHIELD, nades: NADES_START,
  weapon: 'pistol', ammo: freshAmmo(), has: new Set(['pistol']), medkits: 1, healEnd: 0, reloading: false, reloadEnd: 0, nextShot: 0, lastShotTime: 0,
  yaw: 0, pitch: 0, firing: false, ads: false, thirdPerson: true, playing: false, rtt: 100,
  wasInWater: false, recoil: 0, shake: 0, dragging: false,
};
const keys = {};
const metaMap = new Map();
const recentShooters = new Map(); // id -> {x,z,t}

let myChar = createCharacter(0);
scene.add(myChar);

const VM = { x: 0.2, y: -0.2, z: -0.38, adsX: 0, adsY: -0.12 };
const viewmodel = createViewmodel();
viewmodel.position.set(VM.x, VM.y, VM.z);
camera.add(viewmodel);
const muzzleLight = new THREE.PointLight(0xffc266, 0, 8);
scene.add(muzzleLight);

function updateGunModels() {
  const guns = viewmodel.userData.guns;
  for (const k in guns) guns[k].visible = k === st.weapon;
  setCharacterWeapon(myChar, st.weapon);
}
updateGunModels();

// vitrine do menu (personagem girando)
const showcase = createCharacter(3);
showcase.position.set(0, 500, 0);
scene.add(showcase);

// ---------- remotos ----------
const remotes = new Map();

function makeNameTag(text) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 28px Segoe UI, sans-serif';
  g.textAlign = 'center';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,.75)';
  g.strokeText(text, 128, 42);
  g.fillStyle = '#ffffff';
  g.fillText(text, 128, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
  sp.scale.set(1.5, 0.375, 1);
  sp.position.y = 2.15;
  return sp;
}

function getRemote(id) {
  let r = remotes.get(id);
  if (!r) {
    const model = createCharacter(id);
    scene.add(model);
    r = { id, model, buf: [], tag: null, tagName: '', lastPos: null };
    remotes.set(id, r);
  }
  const meta = metaMap.get(id);
  const nm = meta ? meta.name : '';
  if (nm && nm !== r.tagName) {
    if (r.tag) { r.model.remove(r.tag); r.tag.material.map.dispose(); r.tag.material.dispose(); }
    r.tag = makeNameTag(nm);
    r.tagName = nm;
    r.model.add(r.tag);
  }
  return r;
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.model);
  if (r.tag) { r.tag.material.map.dispose(); r.tag.material.dispose(); }
  remotes.delete(id);
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function remoteStateAt(r, t) {
  const b = r.buf;
  if (!b.length) return null;
  if (t <= b[0].t) return b[0];
  if (t >= b[b.length - 1].t) return b[b.length - 1];
  for (let i = b.length - 1; i > 0; i--) {
    if (t >= b[i - 1].t) {
      const A = b[i - 1];
      const B = b[i];
      if (!A.alive || !B.alive) return B;
      const f = (t - A.t) / (B.t - A.t || 1);
      return {
        x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f, z: A.z + (B.z - A.z) * f,
        yaw: lerpAngle(A.yaw, B.yaw, f), pitch: A.pitch + (B.pitch - A.pitch) * f, alive: true, w: B.w,
      };
    }
  }
  return b[b.length - 1];
}

// ---------- efeitos ----------
const effects = [];
const tracerMat = new THREE.LineBasicMaterial({ color: 0xfff1a8, transparent: true, opacity: 0.9 });
const puffGeo = new THREE.SphereGeometry(0.08, 6, 4);
const ballGeo = new THREE.SphereGeometry(1, 16, 12);

// Pools: nada é criado/destruído durante o tiro (evita travadas)
const tracerPool = [];
for (let i = 0; i < 48; i++) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
  const line = new THREE.Line(g, tracerMat);
  line.visible = false;
  line.frustumCulled = false;
  scene.add(line);
  tracerPool.push({ line, life: 0 });
}
let tracerIdx = 0;
function addTracer(from, to) {
  const t = tracerPool[tracerIdx++ % tracerPool.length];
  const a = t.line.geometry.attributes.position;
  a.setXYZ(0, from.x, from.y, from.z);
  a.setXYZ(1, to.x, to.y, to.z);
  a.needsUpdate = true;
  t.line.visible = true;
  t.life = 0.05;
}

const puffPool = [];
for (let i = 0; i < 40; i++) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xd8d0c0, transparent: true });
  const m = new THREE.Mesh(puffGeo, mat);
  m.visible = false;
  scene.add(m);
  puffPool.push({ m, mat, life: 0 });
}
let puffIdx = 0;
function addPuff(p, color = 0xd8d0c0) {
  const f = puffPool[puffIdx++ % puffPool.length];
  f.m.position.copy(p);
  f.mat.color.setHex(color);
  f.m.visible = true;
  f.life = 0.35;
}

function updatePools(dt) {
  for (const t of tracerPool) if (t.life > 0) { t.life -= dt; if (t.life <= 0) t.line.visible = false; }
  for (const f of puffPool) {
    if (f.life <= 0) continue;
    f.life -= dt;
    const k = 1 - f.life / 0.35;
    f.m.scale.setScalar(0.5 + k * 3);
    f.mat.opacity = Math.max(0, 1 - k);
    if (f.life <= 0) f.m.visible = false;
  }
}

// luz de explosão fixa (criar luz nova recompila todos os shaders = travada)
const boomLight = new THREE.PointLight(0xffa040, 0, 25);
scene.add(boomLight);

function addExplosion(p) {
  const fire = new THREE.MeshBasicMaterial({ color: 0xffa13a, transparent: true });
  const f = new THREE.Mesh(ballGeo, fire);
  f.position.copy(p);
  f.scale.setScalar(0.5);
  scene.add(f);
  effects.push({ obj: f, life: 0.4, max: 0.4, grow: 9, mat: fire });
  for (let k = 0; k < 8; k++) {
    const smoke = new THREE.MeshBasicMaterial({ color: 0x555555, transparent: true, opacity: 0.8 });
    const s = new THREE.Mesh(ballGeo, smoke);
    s.position.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3));
    s.scale.setScalar(0.6);
    scene.add(s);
    effects.push({ obj: s, life: 1.4, max: 1.4, grow: 3.5, mat: smoke, rise: 1.2 });
  }
  boomLight.position.copy(p).y += 1;
  boomLight.intensity = 40;
  const dist = p.distanceTo(camera.position);
  sfx.playBoom(1 / (1 + dist / 25));
  st.shake = Math.max(st.shake, Math.max(0, 1 - dist / 25) * 0.6);
}

function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.life -= dt;
    if (e.grow) {
      const k = 1 - e.life / e.max;
      e.obj.scale.setScalar(0.5 + k * e.grow);
      e.mat.opacity = Math.max(0, 1 - k);
    }
    if (e.rise) e.obj.position.y += e.rise * dt;
    if (e.life <= 0) {
      scene.remove(e.obj);
      if (e.geo) e.geo.dispose();
      if (e.mat) e.mat.dispose();
      effects.splice(i, 1);
    }
  }
}

// granadas
const nades = new Map();
const nadeMat = new THREE.MeshStandardMaterial({ color: 0x3d4a3a, roughness: 0.6 });
const nadeGeo = new THREE.SphereGeometry(0.12, 10, 8);

// paredes de gelo
const iceWalls = new Map();
const iceMat = new THREE.MeshStandardMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.78, roughness: 0.08, metalness: 0.1, emissive: 0x3a7fa8, emissiveIntensity: 0.25 });
const iceSpikeGeo = new THREE.ConeGeometry(0.25, 0.6, 5);
function addIceWall(id, min, max) {
  const g = new THREE.Group();
  const w = max[0] - min[0], h = max[1] - min[1], d = max[2] - min[2];
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), iceMat);
  body.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  body.castShadow = true;
  g.add(body);
  const alongX = w > d;
  for (let k = 0; k < 6; k++) {
    const sp = new THREE.Mesh(iceSpikeGeo, iceMat);
    const f = (k + 0.5) / 6 - 0.5;
    sp.position.set(body.position.x + (alongX ? f * w : 0), max[1] + 0.2, body.position.z + (alongX ? 0 : f * d));
    sp.rotation.z = (Math.random() - 0.5) * 0.6;
    g.add(sp);
  }
  scene.add(g);
  iceWalls.set(id, g);
  if (world) world.addDyn('ice' + id, { min, max, kind: 'ice', vis: false });
  sfx.playShield();
}
function removeIceWall(id) {
  const g = iceWalls.get(id);
  if (!g) return;
  scene.remove(g);
  g.children[0].geometry.dispose();
  iceWalls.delete(id);
  if (world) world.removeDyn('ice' + id);
  addPuff(g.children[0].position, 0xdff6ff);
}

// veículos
const vehicles = new Map(); // id -> {model, type, buf:[], driver}
const drive = { id: null, type: null, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, speed: 0, onGround: true };
function getVehicle(id, typeIdx) {
  let v = vehicles.get(id);
  if (!v) {
    const type = typeIdx === 0 ? 'car' : 'moto';
    const model = type === 'car' ? createCar(id) : createMoto(id);
    scene.add(model);
    v = { id, type, model, buf: [], driver: 0, last: null };
    vehicles.set(id, v);
  }
  return v;
}
function nearestVehicle() {
  let best = null;
  let bd = 4;
  for (const v of vehicles.values()) {
    if (v.driver) continue;
    const d = Math.hypot(v.model.position.x - me.x, v.model.position.z - me.z);
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}

// ---------- suprimento aéreo ----------
const drops = new Map();
function makeCrate() {
  const g = new THREE.Group();
  const crate = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x3f6fb5, roughness: 0.6 });
  const band = new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.4, metalness: 0.3 });
  crate.add(new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 1.4), wood));
  for (const y of [-0.35, 0.35]) crate.add(new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.12, 1.45), band));
  crate.add(new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 1.45), band));
  crate.children.forEach((m) => { m.castShadow = true; });
  crate.position.y = 0.5;
  g.add(crate);
  const chute = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(2.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.2),
    new THREE.MeshStandardMaterial({ color: 0xff6a3d, roughness: 0.8, side: THREE.DoubleSide }));
  canopy.position.y = 5.5;
  chute.add(canopy);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff });
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    chute.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a) * 2.4, 5.6, Math.sin(a) * 2.4)]), lineMat));
  }
  g.add(chute);
  // coluna de fumaça vermelha
  const smoke = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.4, 40, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.25, depthWrite: false }));
  smoke.position.y = 20;
  g.add(smoke);
  g.userData = { chute, smoke };
  return g;
}
function updateDrops(now) {
  for (const [id, d] of drops) {
    const k = Math.min(1, (now - d.start) / d.ms);
    d.model.position.set(d.x, d.y + (1 - k) * 90, d.z);
    d.model.userData.chute.visible = k < 1;
    d.model.userData.smoke.visible = k >= 1;
    d.model.rotation.y = (1 - k) * 4;
    if (k >= 1 && now - d.start - d.ms > 60000) { scene.remove(d.model); drops.delete(id); }
  }
}

// ---------- loot no chão ----------
const LOOT_NAMES = { ar: 'Fuzil AR', smg: 'Submetralhadora', shotgun: 'Escopeta', sniper: 'Sniper', pistol: 'Pistola', lmg: 'Metralhadora', dmr: 'Rifle DMR', revolver: 'Revólver', medkit: 'Kit médico', armor: 'Colete (escudo)', ice: 'Gelo +2' };
const LOOT_COLORS = { lmg: 0xffb02e, dmr: 0x9b59ff, revolver: 0x3fa9ff, ar: 0x9b59ff, smg: 0x3fa9ff, shotgun: 0x3fa9ff, sniper: 0xffb02e, medkit: 0x4cff7a, armor: 0x3fd0ff, ice: 0xbfeaff };
const lootItems = new Map();
const ringGeo = new THREE.RingGeometry(0.45, 0.6, 28);
const beamGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8, 1, true);
function lootModel(type) {
  const g = new THREE.Group();
  const inner = new THREE.Group();
  g.add(inner);
  if (WEAPONS[type]) {
    const gun = createGun(type);
    gun.scale.setScalar(1.4);
    gun.rotation.y = Math.PI / 2;
    inner.add(gun);
  } else if (type === 'medkit') {
    inner.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.35), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4 })));
    const red = new THREE.MeshBasicMaterial({ color: 0xe0302a });
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.02), red); a.position.z = 0.18; inner.add(a);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.02), red); b.position.z = 0.18; inner.add(b);
  } else if (type === 'armor') {
    const m = new THREE.MeshStandardMaterial({ color: 0x2f6fe0, roughness: 0.6 });
    inner.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.25, 4, 10), m));
    inner.scale.set(1.2, 1, 0.6);
  } else {
    inner.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), iceMat));
  }
  inner.position.y = 0.55;
  const col = LOOT_COLORS[type] || 0xffffff;
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  g.add(ring);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25, depthWrite: false }));
  beam.position.y = 1.1;
  g.add(beam);
  g.userData.inner = inner;
  return g;
}
function addLoot(id, type, x, y, z) {
  if (lootItems.has(id)) return;
  const model = lootModel(type);
  model.position.set(x, y, z);
  scene.add(model);
  lootItems.set(id, { id, type, x, y, z, model });
}
function removeLoot(id) {
  const l = lootItems.get(id);
  if (!l) return;
  scene.remove(l.model);
  lootItems.delete(id);
}
function nearestLoot() {
  let best = null;
  let bd = 2.4;
  for (const l of lootItems.values()) {
    const d = Math.hypot(l.x - me.x, l.z - me.z);
    if (d < bd && Math.abs(l.y - me.y) < 2.2) { bd = d; best = l; }
  }
  return best;
}
function updateLoot(now) {
  const t = now / 1000;
  for (const l of lootItems.values()) {
    const d2 = (l.x - me.x) ** 2 + (l.z - me.z) ** 2;
    l.model.visible = d2 < 120 * 120;
    if (!l.model.visible) continue;
    l.model.userData.inner.rotation.y = t * 1.5;
    l.model.userData.inner.position.y = 0.55 + Math.sin(t * 2 + l.id) * 0.08;
  }
}

let hitTimer = null;
let dmgTimer = null;
function showHitmarker(head, kill, dmg) {
  ui.hitmarker.style.color = kill ? '#ff4d4d' : head ? '#ffcc33' : '#ffffff';
  ui.hitmarker.classList.add('show');
  clearTimeout(hitTimer);
  hitTimer = setTimeout(() => ui.hitmarker.classList.remove('show'), 120);
  if (dmg) {
    ui.dmgnum.textContent = dmg;
    ui.dmgnum.style.color = head ? '#ffcc33' : '#ffffff';
    ui.dmgnum.classList.add('show');
    clearTimeout(dmgTimer);
    dmgTimer = setTimeout(() => ui.dmgnum.classList.remove('show'), 250);
  }
}

let flashTimer = null;
function flashDamage() {
  ui.dmgflash.classList.add('show');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => ui.dmgflash.classList.remove('show'), 80);
}

let toastTimer = null;
function toast(text, ms = 1500) {
  ui.toast.textContent = text;
  ui.toast.classList.add('show');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => ui.toast.classList.remove('show'), ms);
}

function addKillfeed(k, v, w, head) {
  const div = document.createElement('div');
  const myName = metaMap.get(st.id)?.name;
  if (k === myName || v === myName) div.className = 'me';
  const kSpan = document.createElement('b');
  kSpan.textContent = k;
  const mid = document.createElement('span');
  const wname = w === 'nade' ? 'Granada' : WEAPONS[w]?.short || w;
  mid.textContent = `  [${wname}]${head ? ' ✛' : ''}  `;
  if (head) mid.className = 'hs';
  const vSpan = document.createElement('b');
  vSpan.textContent = v;
  div.append(kSpan, mid, vSpan);
  ui.killfeed.appendChild(div);
  while (ui.killfeed.children.length > 5) ui.killfeed.firstChild.remove();
  setTimeout(() => div.remove(), 6000);
}

// ---------- HUD ----------
const ICONS = {
  ar: 'M2 10h34l2-3h10v3h10v4H44l-2 2v6h-5l-2-6h-6l-2 8h-6l1-8H8l-6 3z',
  smg: 'M6 9h30v-2h6v2h14v4H42l-2 2v8h-5v-8h-6l-2 9h-6l2-9H6z',
  shotgun: 'M2 11h40l2-2h14v4H44l-4 2H24l-2 6h-6l1-6H8l-6 4z',
  sniper: 'M0 11h20V8h14v3h26v3H34l-2 2v5h-4l-2-5h-6l-3 7h-6l2-7H4l-4 3z',
  pistol: 'M14 7h32v6H32l-2 2v9h-7l1-9h-4l-2-2h-4z',
  lmg: 'M0 10h40V7h8v3h12v4H44l-2 2-8 6h-6l2-8h-6l-2 8h-6l1-8H6l-6 3z',
  dmr: 'M0 11h22V7h12v4h26v3H34l-2 2v6h-5l-2-6h-5l-3 6h-6l2-6H4l-4 3z',
  revolver: 'M8 8h36v5H30v3l-1 8h-7l1-8h-5l-4-2-6 0z',
};

function buildSlots() {
  ui.slots.innerHTML = '';
  for (const k of WEAPON_ORDER) {
    const d = document.createElement('div');
    d.className = 'slot';
    d.dataset.w = k;
    d.innerHTML = `<span class="k">${WEAPONS[k].slot}</span><svg viewBox="0 0 60 26"><path d="${ICONS[k]}"/></svg><span class="n"></span>`;
    ui.slots.appendChild(d);
  }
}
buildSlots();

function updateHud() {
  const W = WEAPONS[st.weapon];
  const a = st.ammo[st.weapon];
  ui.hpnum.textContent = Math.round(st.hp + st.sh);
  ui.hpfill.style.width = `${(st.hp / 200) * 100}%`;
  ui.shfill.style.width = `${(st.sh / 200) * 100}%`;
  ui.mag.textContent = a.mag;
  ui.res.textContent = a.res;
  ui.weaponname.textContent = W.name;
  ui.reloadtxt.classList.toggle('hidden', !st.reloading);
  ui.nadecount.textContent = `x${st.nades}`;
  $('icecount').textContent = `x${st.ice ?? ICE.charges}`;
  $('medcount').textContent = `x${st.medkits}`;
  for (const el of ui.slots.children) {
    const k = el.dataset.w;
    el.classList.toggle('on', k === st.weapon);
    el.classList.toggle('locked', !st.has.has(k));
    el.querySelector('.n').textContent = st.ammo[k].mag + st.ammo[k].res;
  }
}

function renderScoreboard() {
  const rows = [...metaMap.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  ui.scorebody.innerHTML = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    if (r.id === st.id) tr.className = 'me';
    else if (r.bot) tr.className = 'bot';
    for (const val of [r.name, r.kills, r.deaths]) {
      const td = document.createElement('td');
      td.textContent = val;
      tr.appendChild(td);
    }
    ui.scorebody.appendChild(tr);
  }
}

function drawMinimap(now) {
  if (!minimapBase) return;
  const g = ui.minimap.getContext('2d');
  const S = 200;
  const R = 70; // metros mostrados do centro à borda
  const px = (me.x + HALF) / GRID_RES;
  const pz = (me.z + HALF) / GRID_RES;
  const scale = S / 2 / (R / GRID_RES);
  g.save();
  g.fillStyle = '#2b9fd8';
  g.fillRect(0, 0, S, S);
  g.translate(S / 2, S / 2);
  g.rotate(st.yaw); // mapa gira com o jogador (frente = cima)
  g.scale(scale, scale);
  g.imageSmoothingEnabled = false;
  g.drawImage(minimapBase, -px, -pz);
  // inimigos que atiraram há pouco
  g.fillStyle = '#ff3b3b';
  for (const [id, s] of recentShooters) {
    if (now - s.t > 2500) { recentShooters.delete(id); continue; }
    g.beginPath();
    g.arc((s.x - me.x) / GRID_RES, (s.z - me.z) / GRID_RES, 3 / scale * 1.4, 0, Math.PI * 2);
    g.fill();
  }
  for (const d of drops.values()) {
    g.fillStyle = '#ffcc33';
    g.strokeStyle = '#000';
    g.lineWidth = 0.4;
    const s = 6 / scale;
    g.fillRect((d.x - me.x) / GRID_RES - s / 2, (d.z - me.z) / GRID_RES - s / 2, s, s);
    g.strokeRect((d.x - me.x) / GRID_RES - s / 2, (d.z - me.z) / GRID_RES - s / 2, s, s);
  }
  g.restore();
  // eu (seta no centro)
  g.fillStyle = '#ffcc33';
  g.strokeStyle = '#000';
  g.beginPath();
  g.moveTo(S / 2, S / 2 - 9);
  g.lineTo(S / 2 + 6, S / 2 + 7);
  g.lineTo(S / 2, S / 2 + 3);
  g.lineTo(S / 2 - 6, S / 2 + 7);
  g.closePath();
  g.fill();
  g.stroke();
  const compass = $('compass');
  const cx = Math.sin(st.yaw) * 88;
  const cy = -Math.cos(st.yaw) * 88;
  compass.style.left = `${100 + cx}px`;
  compass.style.top = `${92 + cy}px`;
}

// ---------- rede ----------
let ws = null;
let lastInputSend = 0;
let lastPing = 0;

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function connect(name) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}`);
  ui.status.textContent = 'Conectando…';
  ui.play.disabled = true;
  ws.onopen = () => send({ t: 'join', name });
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    onMessage(m);
  };
  ws.onclose = () => {
    st.playing = false;
    st.alive = false;
    ui.menu.classList.remove('hidden');
    ui.hud.classList.add('hidden');
    ui.death.classList.add('hidden');
    ui.status.textContent = 'Desconectado do servidor.';
    ui.play.disabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    for (const id of [...remotes.keys()]) removeRemote(id);
  };
  ws.onerror = () => { ui.status.textContent = 'Erro de conexão.'; };
}

function onMessage(m) {
  const now = performance.now();
  switch (m.t) {
    case 'welcome':
      if (m.v !== PROTOCOL_VERSION) {
        ui.status.textContent = 'Servidor desatualizado! Feche o servidor (Ctrl+C) e rode "npm start" de novo.';
        ws.onclose = null;
        ws.close();
        ui.play.disabled = false;
        return;
      }
      st.id = m.id;
      if (!world) buildWorld(m.seed);
      scene.remove(myChar);
      myChar = createCharacter(m.id);
      scene.add(myChar);
      updateGunModels();
      st.playing = true;
      ui.menu.classList.add('hidden');
      ui.hud.classList.remove('hidden');
      ui.status.textContent = '';
      ui.play.disabled = false;
      break;
    case 'full':
      ui.status.textContent = 'Servidor cheio.';
      break;
    case 'spawn':
      me.x = m.x; me.y = m.y; me.z = m.z; me.vx = me.vy = me.vz = 0;
      st.yaw = m.yaw; st.pitch = 0;
      st.life = m.life; st.hp = m.hp; st.sh = m.sh; st.nades = m.nades; st.ice = m.ice; st.alive = true;
      drive.id = null;
      st.ammo = freshAmmo(); st.reloading = false; st.nextShot = 0; st.has = new Set(['pistol']); st.healEnd = 0;
      if (st.weapon !== 'pistol') { st.weapon = 'pistol'; updateGunModels(); }
      ui.death.classList.add('hidden');
      updateHud();
      break;
    case 'corr':
      if (m.life === st.life) { me.x = m.x; me.y = m.y; me.z = m.z; me.vx = me.vy = me.vz = 0; }
      break;
    case 'ammo':
      if (!st.reloading && now - st.lastShotTime > 400) { st.ammo = m.a; updateHud(); }
      break;
    case 'nades':
      st.nades = m.n;
      updateHud();
      break;
    case 'sh':
      st.sh = m.sh;
      if (m.regen) toast('ESCUDO RECARREGANDO', 600);
      else { sfx.playShield(); ui.toast.classList.remove('show'); }
      updateHud();
      break;
    case 'meta':
      metaMap.clear();
      for (const e of m.list) metaMap.set(e.id, e);
      for (const id of [...remotes.keys()]) if (!metaMap.has(id)) removeRemote(id);
      for (const id of remotes.keys()) getRemote(id);
      if (!ui.scoreboard.classList.contains('hidden')) renderScoreboard();
      break;
    case 's': {
      const seen = new Set();
      for (const e of m.p) {
        const [id, x, y, z, yaw, pitch, alive, w] = e;
        if (id === st.id) continue;
        seen.add(id);
        const r = getRemote(id);
        r.buf.push({ t: now, x, y, z, yaw, pitch, alive: !!alive, w: WEAPON_ORDER[w] || 'ar' });
        while (r.buf.length > 30) r.buf.shift();
      }
      for (const id of [...remotes.keys()]) if (!seen.has(id)) removeRemote(id);
      for (const [id, type, x, y, z, yaw, driver] of m.v || []) {
        const v = getVehicle(id, type);
        v.driver = driver;
        v.buf.push({ t: now, x, y, z, yaw });
        while (v.buf.length > 20) v.buf.shift();
      }
      break;
    }
    case 'ice': addIceWall(m.id, m.min, m.max); break;
    case 'icegone': removeIceWall(m.id); break;
    case 'icecount': st.ice = m.n; updateHud(); break;
    case 'drop': {
      const model = makeCrate();
      scene.add(model);
      drops.set(m.id, { x: m.p[0], y: m.p[1], z: m.p[2], start: now, ms: m.ms, model });
      const dist = Math.round(Math.hypot(m.p[0] - me.x, m.p[2] - me.z));
      toast(`📦 SUPRIMENTO CAINDO a ${dist} m — veja no minimapa!`, 4000);
      sfx.playShield();
      break;
    }
    case 'droplanded': sfx.playBoom(0.15); break;
    case 'loot': for (const [id, type, x, y, z] of m.list) addLoot(id, type, x, y, z); break;
    case 'lootset':
      if (m.on) addLoot(m.id, m.type, ...m.p);
      else removeLoot(m.id);
      break;
    case 'picked': toast(`+ ${LOOT_NAMES[m.type] || m.type}`, 1200); sfx.playReload(); break;
    case 'inv':
      st.has = new Set(m.has); st.medkits = m.med; st.ice = m.ice;
      if (!st.reloading && performance.now() - st.lastShotTime > 400) st.ammo = m.a;
      updateHud();
      break;
    case 'hp': st.hp = m.hp; updateHud(); break;
    case 'healing': st.healEnd = performance.now() + m.ms; toast('CURANDO…', m.ms); break;
    case 'entered': {
      const v = vehicles.get(m.id);
      drive.id = m.id;
      drive.type = v ? v.type : 'car';
      Object.assign(drive, { x: m.x, y: m.y, z: m.z, vx: 0, vy: 0, vz: 0, yaw: m.yaw, speed: 0 });
      st.yaw = m.yaw;
      st.ads = false;
      break;
    }
    case 'exited':
      if (drive.id) {
        // sai pelo lado esquerdo
        me.x = drive.x + Math.cos(drive.yaw) * -1.8;
        me.z = drive.z - Math.sin(drive.yaw) * -1.8;
        me.y = Math.max(world.height(me.x, me.z), drive.y) + 0.3;
        me.vx = me.vy = me.vz = 0;
      }
      drive.id = null;
      break;
    case 'shot': {
      const o = new THREE.Vector3(...m.o);
      const r = remotes.get(m.id);
      const from = r ? gunMuzzleWorld(r.model, new THREE.Vector3()) : o;
      for (const e of m.e) {
        const end = new THREE.Vector3(...e);
        addTracer(from, end);
        if (!m.hit) addPuff(end);
      }
      recentShooters.set(m.id, { x: m.o[0], z: m.o[2], t: now });
      const dist = Math.hypot(o.x - me.x, o.y - me.y, o.z - me.z);
      sfx.playShot(m.w, 1 / (1 + dist / 18));
      break;
    }
    case 'nade': {
      const mesh = new THREE.Mesh(nadeGeo, nadeMat);
      mesh.castShadow = true;
      scene.add(mesh);
      nades.set(m.id, { mesh, n: { x: m.p[0], y: m.p[1], z: m.p[2], vx: m.v[0], vy: m.v[1], vz: m.v[2] } });
      if (m.owner === st.id) sfx.playThrow();
      break;
    }
    case 'boom': {
      const n = nades.get(m.id);
      if (n) { scene.remove(n.mesh); nades.delete(m.id); }
      addExplosion(new THREE.Vector3(...m.p));
      break;
    }
    case 'hit':
      showHitmarker(m.head, m.kill, m.dmg);
      if (m.kill) sfx.playKill();
      else sfx.playHit(m.head);
      break;
    case 'dmg':
      st.hp = m.hp;
      st.sh = m.sh;
      flashDamage();
      sfx.playHurt();
      updateHud();
      break;
    case 'die':
      st.alive = false;
      st.firing = false;
      st.ads = false;
      ui.killer.textContent = m.by;
      ui.death.classList.remove('hidden');
      break;
    case 'kill':
      addKillfeed(m.k, m.v, m.w, m.head);
      break;
    case 'pong':
      st.rtt = Math.round(now - m.c);
      ui.ping.textContent = st.rtt;
      break;
    default:
  }
}

// ---------- entrada ----------
const isLocked = () => document.pointerLockElement === canvas;

function tryLock() {
  sfx.initAudio();
  if (isLocked()) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch { /* navegador sem pointer lock: usa arrastar/setas */ }
}

ui.play.addEventListener('click', () => {
  sfx.initAudio();
  const name = ui.name.value.trim() || 'Jogador';
  try { localStorage.setItem('anormais-name', name); } catch { /* sem storage */ }
  tryLock(); // precisa ser dentro do clique (gesto do usuário)
  connect(name);
});
ui.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') ui.play.click(); });
try { ui.name.value = localStorage.getItem('anormais-name') || ''; } catch { /* sem storage */ }

document.addEventListener('pointerlockchange', () => {
  if (!isLocked()) {
    st.firing = false;
    st.ads = false;
  }
});

function look(dx, dy) {
  const sens = 0.0022 * (camera.fov / BASE_FOV);
  st.yaw -= dx * sens;
  st.pitch -= dy * sens;
  st.pitch = Math.max(-1.45, Math.min(1.45, st.pitch));
}

document.addEventListener('mousemove', (e) => {
  if (!st.playing) return;
  // travado: sempre gira. Livre: gira enquanto arrasta com o mouse.
  if (isLocked() || st.dragging) look(e.movementX || 0, e.movementY || 0);
});

canvas.addEventListener('mousedown', (e) => {
  if (!st.playing) return;
  sfx.initAudio();
  if (!isLocked()) tryLock();
  st.dragging = true;
  if (e.button === 0) {
    st.firing = true;
    tryShoot(performance.now());
  } else if (e.button === 2) {
    st.ads = true;
  }
});
window.addEventListener('mouseup', (e) => {
  st.dragging = false;
  if (e.button === 0) st.firing = false;
  if (e.button === 2) st.ads = false;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  st.firing = false;
  st.dragging = false;
});

canvas.addEventListener('wheel', (e) => {
  if (!st.playing) return;
  e.preventDefault();
  const owned = WEAPON_ORDER.filter((k) => st.has.has(k));
  const i = owned.indexOf(st.weapon);
  const n = WEAPON_ORDER.length;
  switchWeapon(owned[(i + (e.deltaY > 0 ? 1 : -1) + owned.length) % owned.length]);
}, { passive: false });

function switchWeapon(w) {
  if (w === st.weapon || !WEAPONS[w] || !st.has.has(w)) return;
  st.weapon = w;
  st.reloading = false;
  st.ads = false;
  st.nextShot = Math.max(st.nextShot, performance.now() + 250);
  updateGunModels();
  updateHud();
}

const GAME_KEYS = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
document.addEventListener('keydown', (e) => {
  if (!st.playing || document.activeElement === ui.name) return;
  if (GAME_KEYS.has(e.code)) e.preventDefault();
  if (e.code === 'Tab') {
    renderScoreboard();
    ui.scoreboard.classList.remove('hidden');
    return;
  }
  if (e.repeat) { keys[e.code] = true; return; }
  keys[e.code] = true;
  const slot = { Digit1: 'ar', Digit2: 'smg', Digit3: 'shotgun', Digit4: 'sniper', Digit5: 'pistol', Digit6: 'lmg', Digit7: 'dmr', Digit8: 'revolver' }[e.code];
  if (slot) switchWeapon(slot);
  if (e.code === 'KeyE') { const l = nearestLoot(); if (l) send({ t: 'pick', id: l.id }); }
  if (e.code === 'KeyH' && st.medkits > 0 && st.hp < MAX_HP) send({ t: 'heal' });
  if (e.code === 'KeyR') startReload(performance.now());
  if (e.code === 'KeyV') st.thirdPerson = !st.thirdPerson;
  if (e.code === 'KeyG') throwNade();
  if (e.code === 'KeyQ' && st.alive && !drive.id && st.ice > 0) send({ t: 'ice', yaw: st.yaw });
  if (e.code === 'KeyF' && st.alive) {
    if (drive.id) send({ t: 'exit' });
    else {
      const v = nearestVehicle();
      if (v) send({ t: 'enter', id: v.id });
    }
  }
});
document.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'Tab') ui.scoreboard.classList.add('hidden');
});

// ---------- armas ----------
function startReload(now) {
  const W = WEAPONS[st.weapon];
  const a = st.ammo[st.weapon];
  if (!st.alive || st.reloading || a.mag >= W.mag || a.res <= 0) return;
  st.reloading = true;
  st.reloadEnd = now + W.reload;
  send({ t: 'reload' });
  sfx.playReload();
  updateHud();
}

// direção da mira: do olho até o ponto que a câmera mira (funciona em 1ª e 3ª pessoa)
function aimDir(range) {
  const eye = [me.x, me.y + PLAYER.eye, me.z];
  let dir = dirFromAngles(st.yaw, st.pitch);
  if (st.thirdPerson && world) {
    const co = [camera.position.x, camera.position.y, camera.position.z];
    const aim = raycastWorld(world, co, dir, range);
    let tDist = aim.dist;
    for (const r of remotes.values()) {
      const s = remoteStateAt(r, performance.now() - INTERP_MS);
      if (!s || !s.alive) continue;
      const hb = hitboxes(s.x, s.y, s.z);
      tDist = Math.min(tDist, rayAABB(co, dir, hb.head.min, hb.head.max, tDist), rayAABB(co, dir, hb.body.min, hb.body.max, tDist));
    }
    const tp = [co[0] + dir[0] * tDist, co[1] + dir[1] * tDist, co[2] + dir[2] * tDist];
    const d = [tp[0] - eye[0], tp[1] - eye[1], tp[2] - eye[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    if (l > 1) dir = [d[0] / l, d[1] / l, d[2] / l];
  }
  return { eye, dir };
}

function currentSpread() {
  const W = WEAPONS[st.weapon];
  let spread = W.spread;
  const moving = Math.hypot(me.vx, me.vz) > 1.5 || !me.onGround;
  if (moving) spread += W.moveSpread;
  if (W.scope && !st.ads) spread = Math.max(spread, W.hipSpread);
  else if (st.ads && !W.pellets) spread *= 0.5;
  return spread + st.recoil * 0.3;
}

function jitter(dir, spread) {
  const d = [dir[0] + (Math.random() - 0.5) * 2 * spread, dir[1] + (Math.random() - 0.5) * 2 * spread, dir[2] + (Math.random() - 0.5) * 2 * spread];
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

const _mz = new THREE.Vector3();
function tryShoot(now) {
  if (!st.alive || st.reloading || !world || drive.id) return;
  const W = WEAPONS[st.weapon];
  const a = st.ammo[st.weapon];
  if (now < st.nextShot) return;
  if (a.mag <= 0) {
    sfx.playEmpty();
    st.firing = false;
    startReload(now);
    return;
  }
  st.nextShot = now + W.interval;
  st.lastShotTime = now;
  a.mag--;

  const { eye, dir } = aimDir(W.range);
  const spread = currentSpread();
  const dirs = [];
  if (W.pellets) {
    const center = jitter(dir, spread * 0.15);
    for (let k = 0; k < W.pellets; k++) dirs.push(jitter(center, W.spread));
    send({ t: 'shoot', o: eye, ds: dirs, w: st.weapon });
  } else {
    dirs.push(jitter(dir, spread));
    send({ t: 'shoot', o: eye, d: dirs[0], w: st.weapon });
  }

  // visual local
  const muzzle = st.thirdPerson ? gunMuzzleWorld(myChar, _mz) : viewmodel.userData.guns[st.weapon].userData.gun.localToWorld(_mz.copy(viewmodel.userData.guns[st.weapon].userData.gun.userData.muzzle));
  const rt = now - INTERP_MS;
  for (const d of dirs) {
    const wh = raycastWorld(world, eye, d, W.range);
    let dist = wh.dist;
    let hitPlayer = false;
    for (const r of remotes.values()) {
      const s = remoteStateAt(r, rt);
      if (!s || !s.alive) continue;
      const hb = hitboxes(s.x, s.y, s.z);
      const t1 = Math.min(rayAABB(eye, d, hb.head.min, hb.head.max, dist), rayAABB(eye, d, hb.body.min, hb.body.max, dist));
      if (t1 < dist) { dist = t1; hitPlayer = true; }
    }
    const end = new THREE.Vector3(eye[0] + d[0] * dist, eye[1] + d[1] * dist, eye[2] + d[2] * dist);
    addTracer(muzzle.clone(), end);
    if (!hitPlayer && dist < W.range) addPuff(end, end.y < WATER_LEVEL + 0.05 ? 0xffffff : 0xd8d0c0);
  }

  st.pitch = Math.min(1.45, st.pitch + W.recoil * (st.ads ? 0.6 : 1));
  st.yaw += (Math.random() - 0.5) * W.recoil * 0.6;
  st.recoil = Math.min(0.06, st.recoil + W.recoil);
  viewmodel.position.z = VM.z + 0.05;
  muzzleLight.position.copy(muzzle);
  muzzleLight.intensity = 8;
  sfx.playShot(st.weapon, 1);
  if (!W.auto) st.firing = false;
  if (a.mag === 0) setTimeout(() => startReload(performance.now()), 200);
  updateHud();
}

function throwNade() {
  if (!st.alive || st.nades <= 0 || !world) return;
  const { eye, dir } = aimDir(60);
  send({ t: 'nade', o: eye, d: dir });
}

// ---------- loop ----------
let lastT = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;
let lastShield = 0;

function updateLocal(dt, now) {
  const inWater = me.y + 0.9 < WATER_LEVEL;
  if (inWater !== st.wasInWater) {
    if (inWater) sfx.playSplash();
    st.wasInWater = inWater;
  }
  // setas giram a câmera (alternativa ao mouse)
  const turn = (keys.ArrowLeft ? 1 : 0) - (keys.ArrowRight ? 1 : 0);
  const tilt = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
  st.yaw += turn * 2.4 * dt;
  st.pitch = Math.max(-1.45, Math.min(1.45, st.pitch + tilt * 1.6 * dt));
  if (!st.alive) return;
  if (drive.id) { updateDriving(dt, now); return; }
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const sinY = Math.sin(st.yaw);
  const cosY = Math.cos(st.yaw);
  let wx = -sinY * f + cosY * s;
  let wz = -cosY * f - sinY * s;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }
  let speed = inWater ? 4 : (keys.ShiftLeft || keys.ShiftRight) && f > 0 && !st.ads ? 8.2 : 5.6;
  if (st.ads && !inWater) speed *= 0.6;
  const accel = me.onGround || inWater ? 14 : 3;
  const k = Math.min(1, accel * dt);
  me.vx += (wx * speed - me.vx) * k;
  me.vz += (wz * speed - me.vz) * k;
  if (inWater) {
    const target = keys.Space ? 4 : keys.KeyC ? -3 : me.y + 1.3 < WATER_LEVEL ? 1.5 : -0.5;
    me.vy += (target - me.vy) * Math.min(1, 4 * dt);
  } else {
    me.vy -= 24 * dt;
    if (me.onGround && keys.Space) {
      me.vy = 7.5;
      me.onGround = false;
    }
  }
  moveCharacter(world, me, dt);

  if (st.reloading && now >= st.reloadEnd) {
    const W = WEAPONS[st.weapon];
    const a = st.ammo[st.weapon];
    const take = Math.min(W.mag - a.mag, a.res);
    a.mag += take;
    a.res -= take;
    st.reloading = false;
    updateHud();
  }
  if (st.firing && WEAPONS[st.weapon].auto) tryShoot(now);

  if (now - lastInputSend > 50) {
    lastInputSend = now;
    send({ t: 'in', x: +me.x.toFixed(3), y: +me.y.toFixed(3), z: +me.z.toFixed(3), yaw: +st.yaw.toFixed(3), pitch: +st.pitch.toFixed(3), w: st.weapon, life: st.life });
  }
}

function updateDriving(dt, now) {
  const V = VEHICLES[drive.type];
  const thr = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const steer = (keys.KeyA ? 1 : 0) - (keys.KeyD ? 1 : 0);
  if (thr > 0) drive.speed += V.accel * dt;
  else if (thr < 0) drive.speed -= (drive.speed > 0 ? V.accel * 1.8 : V.accel * 0.6) * dt;
  else drive.speed -= Math.sign(drive.speed) * Math.min(Math.abs(drive.speed), 4 * dt);
  if (keys.Space) drive.speed -= Math.sign(drive.speed) * Math.min(Math.abs(drive.speed), 20 * dt);
  drive.speed = Math.max(-6, Math.min(V.maxSpeed, drive.speed));
  const turnRate = (drive.type === 'moto' ? 2.4 : 1.8) * Math.min(1, Math.abs(drive.speed) / 6);
  drive.yaw += steer * turnRate * Math.sign(drive.speed || 1) * dt;
  const grip = Math.min(1, (drive.type === 'moto' ? 9 : 5.5) * dt * (keys.Space ? 0.35 : 1));
  drive.vx += (-Math.sin(drive.yaw) * drive.speed - drive.vx) * grip;
  drive.vz += (-Math.cos(drive.yaw) * drive.speed - drive.vz) * grip;
  drive.steer = steer;
  drive.accel = thr;
  drive.vy -= 24 * dt;
  const before = Math.hypot(drive.vx, drive.vz);
  moveCharacter(world, drive, dt, V);
  // bateu em algo: perde velocidade
  if (before > 1 && Math.hypot(drive.vx, drive.vz) < before * 0.7) {
    if (Math.abs(drive.speed) > 10) st.shake = Math.max(st.shake, 0.4);
    drive.speed *= -0.25;
  }
  if (drive.y + 0.5 < WATER_LEVEL) drive.speed *= 0.9; // afunda na água
  me.x = drive.x; me.y = drive.y; me.z = drive.z;
  me.vx = drive.vx; me.vz = drive.vz; me.onGround = true;
  if (now - lastInputSend > 50) {
    lastInputSend = now;
    send({ t: 'in', x: +me.x.toFixed(3), y: +me.y.toFixed(3), z: +me.z.toFixed(3), yaw: +st.yaw.toFixed(3), pitch: +st.pitch.toFixed(3), w: st.weapon, life: st.life, vyaw: +drive.yaw.toFixed(3) });
  }
}

function updateVehicles(dt, now) {
  const rt = now - INTERP_MS;
  for (const v of vehicles.values()) {
    let x, y, z, yaw;
    if (drive.id === v.id) ({ x, y, z, yaw } = drive);
    else {
      const b = v.buf;
      if (!b.length) continue;
      let s = b[b.length - 1];
      for (let i = b.length - 1; i > 0; i--) {
        if (rt >= b[i - 1].t && rt <= b[i].t) {
          const A = b[i - 1], B = b[i];
          const f = (rt - A.t) / (B.t - A.t || 1);
          s = { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f, z: A.z + (B.z - A.z) * f, yaw: lerpAngle(A.yaw, B.yaw, f) };
          break;
        }
      }
      ({ x, y, z, yaw } = s);
    }
    const sp = v.last ? Math.hypot(x - v.last.x, z - v.last.z) / Math.max(dt, 1e-3) : 0;
    v.last = { x, z };
    v.model.position.set(x, y, z);
    // inclinação: rampa do terreno + rolagem na curva + "empinada" ao acelerar
    const L = v.type === 'car' ? 1.4 : 0.75;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const onTerrain = Math.abs(y - world.height(x, z)) < 0.3;
    const slope = onTerrain ? Math.atan2(world.height(x + fx * L, z + fz * L) - world.height(x - fx * L, z - fz * L), 2 * L) : 0;
    const mine = drive.id === v.id;
    const steer = mine ? drive.steer || 0 : 0;
    const accel = mine ? drive.accel || 0 : 0;
    const spd = Math.min(1, sp / 20);
    const rollT = v.type === 'moto' ? steer * spd * 0.45 : -steer * spd * 0.06;
    const pitchT = slope + accel * spd * (v.type === 'car' ? 0.03 : 0.06);
    v.tiltX = (v.tiltX || 0) + (pitchT - (v.tiltX || 0)) * Math.min(1, dt * 6);
    v.tiltZ = (v.tiltZ || 0) + (rollT - (v.tiltZ || 0)) * Math.min(1, dt * 6);
    v.model.rotation.set(v.tiltX, yaw, v.tiltZ, 'YXZ');
    spinWheels(v.model, sp, dt);
    if (mine && v.type === 'moto') {
      myChar.rotation.set(v.tiltX, yaw, v.tiltZ, 'YXZ');
    }
  }
  // aviso para entrar
  const near = !drive.id && st.alive ? nearestVehicle() : null;
  const nl = !drive.id && st.alive ? nearestLoot() : null;
  if (nl) toast(`E — pegar ${LOOT_NAMES[nl.type]}`, 300);
  else if (near) toast(`F — dirigir ${VEHICLES[near.type].name}`, 300);
}

const _eye = new THREE.Vector3();
function updateCamera(dt, now) {
  const eye = _eye.set(me.x, me.y + PLAYER.eye, me.z);
  const W = WEAPONS[st.weapon];
  const scoped = st.ads && W.scope && st.alive;
  const targetFov = st.ads && st.alive ? (st.thirdPerson && !W.scope ? W.adsFov + 8 : W.adsFov) : BASE_FOV;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 16);
  camera.updateProjectionMatrix();
  const shakeX = (Math.random() - 0.5) * st.shake * 0.1;
  const shakeY = (Math.random() - 0.5) * st.shake * 0.1;
  st.shake = Math.max(0, st.shake - dt * 1.5);
  camera.rotation.set(st.pitch + shakeY, st.yaw + shakeX, 0, 'YXZ');

  const driving = !!drive.id;
  const third = (st.thirdPerson || driving) && !scoped;
  if (third) {
    // câmera sobre o ombro direito; dirigindo: atrás e acima do veículo
    const back = dirFromAngles(st.yaw, st.pitch);
    const right = [Math.cos(st.yaw), 0, -Math.sin(st.yaw)];
    const dist = driving ? 6.5 : st.ads ? 1.6 : 2.6;
    const side = driving ? 0 : st.ads ? 0.55 : 0.6;
    const up = driving ? 1.2 : 0.3;
    const off = [-back[0] * dist + right[0] * side, -back[1] * dist + up, -back[2] * dist + right[2] * side];
    const ol = Math.hypot(off[0], off[1], off[2]);
    const od = [off[0] / ol, off[1] / ol, off[2] / ol];
    const hit = raycastWorld(world, [eye.x, eye.y, eye.z], od, ol);
    const d = Math.max(0.2, hit.dist - 0.25);
    camera.position.set(eye.x + od[0] * d, eye.y + od[1] * d, eye.z + od[2] * d);
  } else {
    camera.position.copy(eye);
  }
  myChar.visible = (third || !st.alive) && !(driving && drive.type === 'car');
  viewmodel.visible = !third && st.alive && !scoped;
  ui.scope.classList.toggle('hidden', !scoped);
  ui.crosshair.classList.toggle('hidden', scoped);
  ui.mousehint.classList.toggle('hidden', isLocked() || !st.playing);

  // mira abre com o espalhamento
  const gap = 6 + currentSpread() * 400;
  const ch = ui.crosshair.children;
  ch[0].style.transform = `translateY(${-gap + 6}px)`;
  ch[1].style.transform = `translateY(${gap - 6}px)`;
  ch[2].style.transform = `translateX(${-gap + 6}px)`;
  ch[3].style.transform = `translateX(${gap - 6}px)`;

  // meu personagem
  myChar.position.set(me.x, me.y + (driving ? 0.05 : 0), me.z);
  myChar.rotation.y = driving ? drive.yaw : st.yaw;
  const sinY = Math.sin(st.yaw), cosY = Math.cos(st.yaw);
  const fwd = -me.vx * sinY - me.vz * cosY;
  const sideV = me.vx * cosY - me.vz * sinY;
  animateCharacter(myChar, dt, driving ? 0 : fwd, driving ? 0 : sideV, st.pitch, !driving && !me.onGround && me.y + 0.9 >= WATER_LEVEL, st.alive, driving);

  // viewmodel
  const sp = Math.hypot(me.vx, me.vz);
  const t = now / 1000;
  const bob = me.onGround ? Math.sin(t * 9) * 0.008 * Math.min(1, sp / 6) : 0;
  const tx = st.ads ? VM.adsX : VM.x;
  const ty = st.ads ? VM.adsY : VM.y;
  viewmodel.position.x += (tx - viewmodel.position.x) * Math.min(1, dt * 14);
  viewmodel.position.y += (ty + bob - viewmodel.position.y) * Math.min(1, dt * 14);
  viewmodel.position.z += (VM.z - viewmodel.position.z) * Math.min(1, dt * 12);
  st.recoil = Math.max(0, st.recoil - dt * 0.12);
  muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 160);

  // embaixo d'água
  const under = camera.position.y < WATER_LEVEL;
  scene.fog.color.copy(under ? WATER_FOG : SKY);
  scene.fog.near = under ? 1 : 120;
  scene.fog.far = under ? 40 : 520;
  ui.underwater.style.opacity = under ? 1 : 0;

  sun.position.set(me.x + SUN_DIR.x * 150, me.y + SUN_DIR.y * 150, me.z + SUN_DIR.z * 150);
  sun.target.position.set(me.x, me.y, me.z);
  if (skyParts) {
    skyParts.sky.position.copy(camera.position);
    skyParts.clouds.rotation.y += dt * 0.004;
  }
}

function updateRemotes(dt, now) {
  const rt = now - INTERP_MS;
  for (const r of remotes.values()) {
    const s = remoteStateAt(r, rt);
    if (!s) { r.model.visible = false; continue; }
    let inCar = false;
    let onMoto = false;
    for (const v of vehicles.values()) {
      if (v.driver !== r.id) continue;
      if (v.type === 'car') inCar = true;
      else onMoto = true;
    }
    r.model.visible = !inCar;
    r.model.position.set(s.x, s.y, s.z);
    r.model.rotation.y = s.yaw;
    let fwd = 0;
    let side = 0;
    if (r.lastPos && dt > 0) {
      const vx = (s.x - r.lastPos.x) / dt;
      const vz = (s.z - r.lastPos.z) / dt;
      const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw);
      fwd = Math.max(-10, Math.min(10, -vx * sn - vz * cs));
      side = Math.max(-10, Math.min(10, vx * cs - vz * sn));
    }
    r.lastPos = { x: s.x, z: s.z };
    setCharacterWeapon(r.model, s.w);
    animateCharacter(r.model, dt, fwd, side, s.pitch, false, s.alive, onMoto);
    if (r.tag) r.tag.visible = s.alive;
  }
}

function updateNades(dt) {
  for (const n of nades.values()) {
    stepNade(world, n.n, dt);
    n.mesh.position.set(n.n.x, n.n.y, n.n.z);
    n.mesh.rotation.x += dt * 8;
  }
}

// Qualidade automática: se o FPS ficar baixo, reduz resolução e sombras
let qAcc = 0, qFrames = 0, quality = 2;
function autoQuality(dt) {
  qAcc += dt;
  qFrames++;
  if (qAcc < 3) return;
  const fps = qFrames / qAcc;
  qAcc = 0;
  qFrames = 0;
  if (fps < 40 && quality > 0) {
    quality--;
    if (quality === 1) { renderer.setPixelRatio(1); useComposer = false; }
    if (quality === 0) {
      renderer.setPixelRatio(0.75);
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      scene.fog.far = 380;
      camera.far = 600;
      camera.updateProjectionMatrix();
    }
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
}

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const rawDt = Math.min(0.25, (now - lastT) / 1000);
  const dt = Math.min(0.05, rawDt);
  lastT = now;
  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.5) {
    ui.fps.textContent = Math.round(fpsFrames / fpsAcc);
    fpsAcc = 0;
    fpsFrames = 0;
  }
  showcase.visible = !st.playing;
  if (world && st.playing) {
    // física em passos fixos: mesma velocidade com FPS alto ou baixo
    for (let rem = rawDt; rem > 1e-6; rem -= 1 / 60) updateLocal(Math.min(1 / 60, rem), now);
    updateCamera(dt, now);
    updateRemotes(dt, now);
    updateNades(rawDt);
    updateEffects(rawDt);
    updatePools(rawDt);
    updateVehicles(dt, now);
    updateLoot(now);
    updateDrops(now);
    boomLight.intensity = Math.max(0, boomLight.intensity - rawDt * 160);
    autoQuality(rawDt);
    drawMinimap(now);
    if (now - lastPing > 2000) {
      lastPing = now;
      send({ t: 'ping', c: now, rtt: st.rtt });
    }
    if (st.sh !== lastShield) lastShield = st.sh;
  } else {
    const t = now / 1000;
    // de frente para a câmera (que está em -Z); st.showcaseYaw fixa o ângulo (debug)
    showcase.rotation.y = st.showcaseYaw ?? Math.sin(t * 0.6) * 0.8;
    animateCharacter(showcase, dt, 0, 0, 0, false, true);
    camera.fov = 40;
    camera.updateProjectionMatrix();
    camera.position.set(0.4, 501.25, -3.4);
    camera.lookAt(1.0, 501.0, 0);
    viewmodel.visible = false;
    myChar.visible = false;
    sun.position.set(-40, 560, -60);
    sun.target.position.set(0, 500, 0);
  }
  if (useComposer) composer.render();
  else renderer.render(scene, camera);
}
requestAnimationFrame(frame);

// Exposto para testes automáticos no navegador
window.__anormais = { st, me, remotes, keys, camera, showcase, get world() { return world; }, get myChar() { return myChar; } };
