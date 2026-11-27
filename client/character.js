// Personagem humano estilizado (procedural) + armas 3D + braços em 1ª pessoa.
// Modelo olha para -Z, pés em y = 0, altura ~1,8 m.
import * as THREE from 'three';

const matCache = new Map();
function mat(color, rough = 0.7, metal = 0) {
  const key = `${color}|${rough}|${metal}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    matCache.set(key, m);
  }
  return m;
}

const geoCache = new Map();
function cached(key, make) {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g;
}
const SPH = () => cached('sph', () => new THREE.SphereGeometry(1, 20, 14));
const BOX = () => cached('box', () => new THREE.BoxGeometry(1, 1, 1));
const CYL = () => cached('cyl', () => new THREE.CylinderGeometry(1, 1, 1, 14));

function mesh(geo, material, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(geo, material);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

// Membro (cápsula) entre dois pontos
function limb(a, b, r, material) {
  const len = Math.max(0.001, a.distanceTo(b));
  const geo = new THREE.CapsuleGeometry(r, len, 4, 10);
  const m = new THREE.Mesh(geo, material);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = true;
  m.userData.ownGeo = true;
  return m;
}

// ---------- armas ----------
const GUN = {
  metal: 0x2b2f36,
  black: 0x16181b,
  tan: 0xc9a36b,
  olive: 0x4b5a3e,
  wood: 0x8a5a33,
  orange: 0xe07a2a,
};

// Origem = empunhadura; cano aponta para -Z.
// userData: muzzle, rightHand, leftHand (pontos locais)
export function createGun(type) {
  const g = new THREE.Group();
  const add = (sx, sy, sz, x, y, z, color, kind = 'box') => {
    const geo = kind === 'cyl' ? CYL() : BOX();
    const m = mesh(geo, mat(color, 0.45, color === GUN.metal || color === GUN.black ? 0.6 : 0), sx, kind === 'cyl' ? sz : sy, kind === 'cyl' ? sy : sz, x, y, z);
    if (kind === 'cyl') m.rotation.x = Math.PI / 2;
    g.add(m);
    return m;
  };
  const u = g.userData;
  if (type === 'pistol') {
    add(0.035, 0.045, 0.2, 0, 0.06, -0.07, GUN.metal); // ferrolho
    add(0.033, 0.03, 0.17, 0, 0.025, -0.06, GUN.black); // armação
    add(0.032, 0.11, 0.045, 0, -0.03, 0.0, GUN.black).rotation.x = 0.25; // cabo
    add(0.012, 0.012, 0.03, 0, 0.09, -0.15, GUN.black);
    u.muzzle = new THREE.Vector3(0, 0.06, -0.18);
    u.rightHand = new THREE.Vector3(0, -0.03, 0.01);
    u.leftHand = new THREE.Vector3(-0.025, -0.04, -0.005);
  } else if (type === 'smg') {
    add(0.05, 0.07, 0.32, 0, 0.04, -0.1, GUN.olive);
    add(0.02, 0.02, 0.12, 0, 0.05, -0.31, GUN.black, 'cyl');
    add(0.035, 0.18, 0.04, 0, -0.08, -0.1, GUN.black); // pente longo
    add(0.035, 0.1, 0.04, 0, -0.04, 0.02, GUN.black).rotation.x = 0.2;
    add(0.03, 0.03, 0.18, 0, 0.05, 0.14, GUN.metal); // coronha retrátil
    add(0.025, 0.03, 0.07, 0, 0.1, -0.08, GUN.black); // mira
    u.muzzle = new THREE.Vector3(0, 0.05, -0.38);
    u.rightHand = new THREE.Vector3(0, -0.03, 0.02);
    u.leftHand = new THREE.Vector3(0, -0.05, -0.12);
  } else if (type === 'shotgun') {
    add(0.055, 0.07, 0.3, 0, 0.04, -0.05, GUN.metal);
    add(0.022, 0.022, 0.55, 0, 0.065, -0.45, GUN.black, 'cyl'); // cano
    add(0.02, 0.02, 0.45, 0, 0.03, -0.4, GUN.metal, 'cyl'); // tubo
    add(0.05, 0.05, 0.16, 0, 0.03, -0.4, GUN.wood); // telha (pump)
    add(0.045, 0.1, 0.25, 0, -0.01, 0.2, GUN.wood).rotation.x = -0.15; // coronha
    add(0.035, 0.09, 0.04, 0, -0.04, 0.03, GUN.wood);
    u.muzzle = new THREE.Vector3(0, 0.065, -0.73);
    u.rightHand = new THREE.Vector3(0, -0.03, 0.03);
    u.leftHand = new THREE.Vector3(0, -0.01, -0.4);
  } else if (type === 'sniper') {
    add(0.055, 0.08, 0.5, 0, 0.03, -0.12, GUN.orange);
    add(0.02, 0.02, 0.6, 0, 0.05, -0.65, GUN.black, 'cyl');
    add(0.03, 0.03, 0.08, 0, 0.05, -0.95, GUN.black, 'cyl'); // freio
    add(0.032, 0.032, 0.32, 0, 0.13, -0.12, GUN.black, 'cyl'); // luneta
    add(0.04, 0.04, 0.05, 0, 0.13, -0.29, GUN.black, 'cyl');
    add(0.04, 0.04, 0.05, 0, 0.13, 0.05, GUN.black, 'cyl');
    add(0.035, 0.1, 0.045, 0, -0.05, 0.03, GUN.black).rotation.x = 0.2;
    add(0.05, 0.12, 0.28, 0, 0.0, 0.25, GUN.orange); // coronha
    add(0.03, 0.06, 0.06, 0, -0.06, -0.15, GUN.black); // pente
    u.muzzle = new THREE.Vector3(0, 0.05, -0.99);
    u.rightHand = new THREE.Vector3(0, -0.04, 0.03);
    u.leftHand = new THREE.Vector3(0, -0.02, -0.33);
  } else if (type === 'lmg') {
    add(0.07, 0.1, 0.5, 0, 0.04, -0.1, GUN.olive); // corpo
    add(0.028, 0.028, 0.5, 0, 0.05, -0.6, GUN.black, 'cyl'); // cano grosso
    add(0.05, 0.05, 0.12, 0, 0.05, -0.38, GUN.metal, 'cyl'); // luva do cano
    add(0.14, 0.14, 0.12, -0.06, -0.08, -0.08, GUN.olive, 'cyl').rotation.z = Math.PI / 2; // caixa de munição redonda
    add(0.035, 0.1, 0.045, 0, -0.04, 0.03, GUN.black).rotation.x = 0.2;
    add(0.06, 0.1, 0.25, 0, 0.02, 0.26, GUN.black); // coronha
    add(0.012, 0.3, 0.012, 0.05, -0.12, -0.6, GUN.black).rotation.z = 0.4; // bipé
    add(0.012, 0.3, 0.012, -0.05, -0.12, -0.6, GUN.black).rotation.z = -0.4;
    u.muzzle = new THREE.Vector3(0, 0.05, -0.86);
    u.rightHand = new THREE.Vector3(0, -0.03, 0.03);
    u.leftHand = new THREE.Vector3(0, -0.02, -0.36);
  } else if (type === 'dmr') {
    add(0.05, 0.08, 0.45, 0, 0.03, -0.1, 0x8a5a33); // madeira
    add(0.018, 0.018, 0.5, 0, 0.05, -0.55, GUN.black, 'cyl');
    add(0.028, 0.028, 0.22, 0, 0.12, -0.1, GUN.black, 'cyl'); // luneta curta
    add(0.035, 0.035, 0.04, 0, 0.12, -0.22, GUN.black, 'cyl');
    add(0.03, 0.12, 0.05, 0, -0.07, -0.12, GUN.black); // pente
    add(0.035, 0.1, 0.045, 0, -0.04, 0.03, 0x8a5a33).rotation.x = 0.2;
    add(0.05, 0.11, 0.25, 0, 0.0, 0.24, 0x8a5a33);
    u.muzzle = new THREE.Vector3(0, 0.05, -0.8);
    u.rightHand = new THREE.Vector3(0, -0.04, 0.03);
    u.leftHand = new THREE.Vector3(0, -0.01, -0.32);
  } else if (type === 'revolver') {
    add(0.035, 0.035, 0.22, 0, 0.07, -0.13, GUN.metal, 'cyl'); // cano
    add(0.06, 0.06, 0.07, 0, 0.05, -0.02, GUN.metal, 'cyl'); // tambor
    add(0.035, 0.05, 0.08, 0, 0.06, 0.03, GUN.metal);
    add(0.035, 0.11, 0.045, 0, -0.03, 0.05, 0x8a5a33).rotation.x = 0.35; // cabo de madeira
    u.muzzle = new THREE.Vector3(0, 0.07, -0.25);
    u.rightHand = new THREE.Vector3(0, -0.03, 0.05);
    u.leftHand = new THREE.Vector3(-0.025, -0.04, 0.035);
  } else {
    // fuzil AR
    add(0.055, 0.08, 0.42, 0, 0.04, -0.1, GUN.metal); // receptor
    add(0.06, 0.07, 0.22, 0, 0.04, -0.38, GUN.tan); // guarda-mão
    add(0.018, 0.018, 0.22, 0, 0.05, -0.58, GUN.black, 'cyl');
    add(0.035, 0.15, 0.06, 0, -0.08, -0.12, GUN.tan).rotation.x = -0.25; // pente curvo
    add(0.035, 0.1, 0.045, 0, -0.04, 0.02, GUN.black).rotation.x = 0.2;
    add(0.05, 0.09, 0.22, 0, 0.02, 0.22, GUN.tan); // coronha
    add(0.02, 0.035, 0.18, 0, 0.1, -0.12, GUN.black); // trilho / mira
    u.muzzle = new THREE.Vector3(0, 0.05, -0.7);
    u.rightHand = new THREE.Vector3(0, -0.03, 0.02);
    u.leftHand = new THREE.Vector3(0, -0.01, -0.36);
  }
  return g;
}

// ---------- humano estilo anime (cel-shading + contorno) ----------
const SKINS = [0xffe0c8, 0xf6cfae, 0xe3b08a, 0xb57a52, 0x7a4a2e];
const HAIRS = [0x1d1a24, 0x3b5bdb, 0xff6fa8, 0xff8a2a, 0xf2f2f2, 0x5a3a2a, 0x2fbf9f, 0xc8323c];
const EYES = [0x2f6fe0, 0x2fbf6f, 0xc8323c, 0x8a4fff, 0xe0a020, 0x3a2a1a];
const JACKETS = [0x23293a, 0x1d1d22, 0x2f4f3a, 0x6b1f2f, 0xe8e8ee, 0x274a63, 0x3a2a5a];
const SHIRTS = [0xffffff, 0xf2c14e, 0x9fd9b6, 0xff7a7a, 0x9cc9ef];
const PANTS = [0x1f2228, 0x2c3a55, 0x4a4d52, 0x3a2f28];

function hashInt(n) {
  let h = Math.imul(n | 0, 2654435761);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return h >>> 0;
}

let toonRamp = null;
function ramp() {
  if (toonRamp) return toonRamp;
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  toonRamp = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  toonRamp.minFilter = toonRamp.magFilter = THREE.NearestFilter;
  toonRamp.needsUpdate = true;
  return toonRamp;
}
const toonCache = new Map();
function toon(color) {
  if (!toonCache.has(color)) toonCache.set(color, new THREE.MeshToonMaterial({ color, gradientMap: ramp() }));
  return toonCache.get(color);
}
const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x14121a, side: THREE.BackSide });
// casca invertida um pouco maior = contorno preto de desenho
function outlined(geo, material, sx, sy, sz, x, y, z, w = 0.012) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const m = new THREE.Mesh(geo, material);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  const o = new THREE.Mesh(geo, OUTLINE);
  o.scale.set(sx + w, sy + w, sz + w);
  g.add(m, o);
  return g;
}
function limbOutlined(a, b, r, material) {
  const len = Math.max(0.001, a.distanceTo(b));
  const geo = new THREE.CapsuleGeometry(r, len, 4, 12);
  const g = new THREE.Group();
  g.position.copy(a).add(b).multiplyScalar(0.5);
  g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  m.userData.ownGeo = true;
  const o = new THREE.Mesh(geo, OUTLINE);
  o.scale.setScalar(1.12);
  g.add(m, o);
  return g;
}

// tronco orgânico (torno): cintura fina, peito largo, ombros arredondados
const TORSO = () => cached('torso', () => {
  const pts = [[0.0, 0], [0.15, 0.0], [0.16, 0.06], [0.14, 0.16], [0.15, 0.26], [0.18, 0.36], [0.19, 0.42], [0.16, 0.48], [0.07, 0.53], [0.0, 0.54]];
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 20);
});

export function createCharacter(seed = 1) {
  const h = hashInt(seed + 7);
  const pick = (arr, k) => arr[(h >>> k) % arr.length];
  const look = {
    skin: pick(SKINS, 0), hair: pick(HAIRS, 3), eye: pick(EYES, 6), jacket: pick(JACKETS, 9), shirt: pick(SHIRTS, 12),
    pants: pick(PANTS, 15), style: (h >>> 18) % 3, backpack: ((h >>> 21) & 1) === 1,
  };
  const M = {
    skin: toon(look.skin), hair: toon(look.hair), jacket: toon(look.jacket), shirt: toon(look.shirt), pants: toon(look.pants),
    shoe: toon(0xf4f4f4), sole: toon(0x2a2a2a), white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    iris: new THREE.MeshBasicMaterial({ color: look.eye }), pupil: new THREE.MeshBasicMaterial({ color: 0x0d0b12 }),
    belt: toon(0x2a2018), mouth: new THREE.MeshBasicMaterial({ color: 0x8a3b3b }), pack: toon(0x6b4f2f),
    blush: new THREE.MeshBasicMaterial({ color: 0xff9aa8, transparent: true, opacity: 0.45 }),
  };

  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0.095 * s, 0.93, 0);
    hip.add(outlined(new THREE.CapsuleGeometry(0.085, 0.3, 6, 12), M.pants, 1, 1, 1, 0, -0.21, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.44, 0);
    knee.add(outlined(new THREE.CapsuleGeometry(0.07, 0.28, 6, 12), M.pants, 1, 1, 1, 0, -0.19, 0));
    knee.add(outlined(SPH(), M.shoe, 0.075, 0.06, 0.15, 0, -0.42, -0.05, 0.01)); // tênis
    knee.add(mesh(SPH(), M.sole, 0.078, 0.025, 0.155, 0, -0.455, -0.05));
    hip.add(knee);
    body.add(hip);
    legs.push({ hip, knee });
  }

  const upper = new THREE.Group();
  upper.position.set(0, 0.98, 0);
  body.add(upper);
  upper.add(outlined(SPH(), M.pants, 0.17, 0.11, 0.12, 0, -0.03, 0));
  upper.add(outlined(TORSO(), M.jacket, 1, 1, 0.68, 0, -0.04, 0, 0.03));
  const vneck = mesh(cached('shirtV', () => new THREE.CircleGeometry(0.11, 3)), M.shirt, 0.9, 1.6, 1, 0, 0.3, -0.125);
  vneck.rotation.set(0, Math.PI, Math.PI / 2);
  upper.add(vneck);
  const belt = mesh(cached('belt', () => new THREE.TorusGeometry(0.155, 0.018, 6, 20)), M.belt, 1, 1, 0.68, 0, 0.04, 0);
  belt.rotation.x = Math.PI / 2;
  upper.add(belt);
  if (look.backpack) upper.add(outlined(SPH(), M.pack, 0.15, 0.18, 0.08, 0, 0.27, 0.15));
  upper.add(mesh(CYL(), M.skin, 0.05, 0.1, 0.05, 0, 0.55, 0));
  const head = new THREE.Group();
  head.position.set(0, 0.7, 0);
  upper.add(head);
  head.add(outlined(SPH(), M.skin, 0.125, 0.14, 0.13, 0, 0, 0, 0.012));
  head.add(mesh(SPH(), M.skin, 0.085, 0.07, 0.085, 0, -0.075, -0.035)); // queixo afinado
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(0.048 * s, 0.0, -0.118);
    eye.add(mesh(SPH(), M.white, 0.03, 0.038, 0.01, 0, 0, 0));
    eye.add(mesh(SPH(), M.iris, 0.024, 0.032, 0.01, 0, -0.004, -0.004));
    eye.add(mesh(SPH(), M.pupil, 0.012, 0.018, 0.01, 0, -0.004, -0.007));
    eye.add(mesh(SPH(), M.white, 0.008, 0.009, 0.005, 0.009 * s, 0.012, -0.011));
    eye.add(mesh(SPH(), M.white, 0.004, 0.004, 0.005, -0.008 * s, -0.016, -0.011));
    eye.add(mesh(BOX(), M.pupil, 0.064, 0.007, 0.01, 0, 0.037, -0.002)); // cílio
    eye.rotation.y = -0.25 * s;
    head.add(eye);
    const brow = mesh(BOX(), M.hair, 0.045, 0.008, 0.01, 0.05 * s, 0.058, -0.122);
    brow.rotation.z = -0.18 * s;
    head.add(brow);
    head.add(mesh(SPH(), M.blush, 0.022, 0.01, 0.005, 0.07 * s, -0.04, -0.112));
    head.add(mesh(SPH(), M.skin, 0.018, 0.03, 0.02, 0.123 * s, -0.01, 0.0));
  }
  head.add(mesh(SPH(), M.skin, 0.008, 0.012, 0.01, 0, -0.035, -0.128));
  head.add(mesh(BOX(), M.mouth, 0.03, 0.006, 0.01, 0, -0.07, -0.118));
  const cone = cached('cone', () => new THREE.ConeGeometry(1, 1, 8));
  const capGeo = cached('hairCap', () => new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6));
  const cap = outlined(capGeo, M.hair, 0.137, 0.15, 0.143, 0, 0.012, 0.008, 0.012);
  cap.rotation.x = -0.3;
  head.add(cap);
  for (let k = -3; k <= 3; k++) {
    const bang = outlined(cone, M.hair, 0.035, 0.11, 0.025, k * 0.033, 0.07, -0.118, 0.006);
    bang.rotation.set(-0.35, 0, Math.PI + k * 0.12);
    head.add(bang);
  }
  const spikes = look.style === 0 ? 9 : look.style === 1 ? 5 : 7;
  for (let k = 0; k < spikes; k++) {
    const a = (k / spikes) * Math.PI * 1.2 - Math.PI * 0.1;
    const len = look.style === 0 ? 0.16 : 0.12;
    const sp = outlined(cone, M.hair, 0.045, len, 0.045, Math.cos(a) * 0.1, 0.06 + Math.sin(a) * 0.03, 0.04 + Math.sin(a) * 0.06, 0.008);
    sp.rotation.set(0.9 + Math.sin(a) * 0.4, 0, -Math.cos(a) * 1.1);
    head.add(sp);
  }
  if (look.style === 1) {
    const tail = outlined(cone, M.hair, 0.06, 0.3, 0.06, 0, -0.1, 0.16, 0.01);
    tail.rotation.x = 2.7;
    head.add(tail);
  }

  const arms = new THREE.Group();
  arms.position.set(0, 0.44, 0);
  upper.add(arms);
  const backGun = new THREE.Group();
  backGun.position.set(0.0, 0.29, look.backpack ? 0.24 : 0.15);
  backGun.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.55, 0.83, 0).normalize());
  upper.add(backGun);

  root.userData = { body, legs, upper, head, arms, backGun, M, look, weapon: null, phase: Math.random() * 10, deadT: 0 };
  setCharacterWeapon(root, 'ar');
  return root;
}

// 2 ossos: devolve posição do cotovelo
function solveElbow(shoulder, target, l1, l2, pole) {
  const d = target.clone().sub(shoulder);
  let dist = d.length();
  dist = Math.min(dist, l1 + l2 - 0.001);
  dist = Math.max(dist, Math.abs(l1 - l2) + 0.001);
  const dn = d.clone().normalize();
  const a = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist))));
  const n = new THREE.Vector3().crossVectors(dn, pole).normalize();
  const upperDir = dn.clone().applyAxisAngle(n, a); // gira em direção ao "pole" (cotovelo para baixo/fora)
  return shoulder.clone().add(upperDir.multiplyScalar(l1));
}

const GUN_POS = {
  ar: new THREE.Vector3(0.13, -0.17, -0.3),
  smg: new THREE.Vector3(0.13, -0.15, -0.28),
  shotgun: new THREE.Vector3(0.13, -0.17, -0.28),
  sniper: new THREE.Vector3(0.13, -0.16, -0.3),
  pistol: new THREE.Vector3(0.06, -0.1, -0.45),
  revolver: new THREE.Vector3(0.06, -0.1, -0.45),
  lmg: new THREE.Vector3(0.14, -0.2, -0.28),
  dmr: new THREE.Vector3(0.13, -0.16, -0.3),
};

export function setCharacterWeapon(model, type) {
  const u = model.userData;
  if (u.weapon === type) return;
  u.weapon = type;
  for (const c of [...u.arms.children]) {
    u.arms.remove(c);
    c.traverse((o) => { if (o.userData.ownGeo) o.geometry.dispose(); });
  }
  const gun = createGun(type);
  gun.position.copy(GUN_POS[type] || GUN_POS.ar);
  u.arms.add(gun);
  u.gun = gun;
  gun.updateMatrix();
  const L1 = 0.27;
  const L2 = 0.27;
  for (const [side, hand] of [[1, gun.userData.rightHand], [-1, gun.userData.leftHand]]) {
    const shoulder = new THREE.Vector3(0.2 * side, 0, 0);
    const target = hand.clone().applyMatrix4(gun.matrix);
    const elbow = solveElbow(shoulder, target, L1, L2, new THREE.Vector3(0.5 * side, -1, 0.2).normalize());
    u.arms.add(limbOutlined(shoulder, elbow, 0.055, u.M.jacket));
    const wrist = elbow.clone().lerp(target, 0.86);
    u.arms.add(limbOutlined(elbow, wrist, 0.046, u.M.jacket));
    u.arms.add(outlined(SPH(), u.M.skin, 0.042, 0.05, 0.045, target.x, target.y, target.z, 0.008));
    u.arms.add(outlined(SPH(), u.M.jacket, 0.075, 0.07, 0.075, shoulder.x, shoulder.y + 0.01, shoulder.z, 0.01)); // ombro
  }
  u.backGun.clear();
  const back = createGun(type === 'sniper' ? 'ar' : 'sniper');
  back.scale.setScalar(0.9);
  u.backGun.add(back);
}

// vel: {fwd, side} em m/s no referencial do personagem
export function animateCharacter(model, dt, fwd, side, pitch, inAir, alive, seated = false) {
  const u = model.userData;
  if (!alive) {
    u.deadT = Math.min(1, u.deadT + dt * 2.5);
    const k = u.deadT * u.deadT;
    u.body.rotation.x = (Math.PI / 2) * k;
    u.body.position.y = 0.12 * k;
    return;
  }
  u.deadT = 0;
  u.body.rotation.x = 0;
  if (seated) {
    // sentado na moto: coxas para frente, joelhos dobrados
    for (let i = 0; i < 2; i++) {
      u.legs[i].hip.rotation.set(1.35, 0, (i === 0 ? -1 : 1) * 0.18);
      u.legs[i].knee.rotation.x = -1.5;
    }
    u.body.position.y = 0;
    u.upper.rotation.set(-0.25, 0, 0);
    u.arms.rotation.x = 0.2;
    u.head.rotation.x = 0.15;
    return;
  }
  const speed = Math.hypot(fwd, side);
  const amt = Math.min(1, speed / 6);
  const dir = fwd < -0.3 ? -1 : 1;
  u.phase += dt * (2 + speed * 1.7) * dir;
  const sw = Math.sin(u.phase);
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? sw : -sw;
    const L = u.legs[i];
    if (inAir) {
      L.hip.rotation.x = i === 0 ? 0.6 : -0.1;
      L.knee.rotation.x = i === 0 ? -1.0 : -0.5;
    } else {
      L.hip.rotation.x = s * 0.65 * amt;
      L.knee.rotation.x = -Math.max(0, Math.sin(u.phase + (i === 0 ? 1.2 : 1.2 + Math.PI))) * 1.1 * amt - 0.05;
    }
    L.hip.rotation.y = 0;
    L.hip.rotation.z = side ? Math.sign(side) * 0.1 * amt * (i === 0 ? 1 : -1) : 0;
  }
  u.body.position.y = inAir ? 0 : Math.abs(Math.cos(u.phase)) * 0.05 * amt;
  const p = Math.max(-1.2, Math.min(1.2, pitch));
  u.upper.rotation.x = p * 0.25;
  u.upper.rotation.y = Math.sin(u.phase) * 0.08 * amt;
  u.arms.rotation.x = p * 0.75;
  u.head.rotation.x = p * 0.5;
  // respiração
  const t = performance.now() / 1000;
  u.upper.position.y = 0.98 + Math.sin(t * 2) * 0.006;
}

export function gunMuzzleWorld(model, out) {
  const gun = model.userData.gun;
  return gun.localToWorld(out.copy(gun.userData.muzzle));
}

// ---------- 1ª pessoa ----------
export function createViewmodel() {
  const g = new THREE.Group();
  const guns = {};
  const sleeve = mat(0x23293a, 0.75);
  const skin = mat(0xe0ac86, 0.6);
  const glove = mat(0x222222, 0.7);
  for (const t of ['ar', 'smg', 'shotgun', 'sniper', 'pistol', 'lmg', 'dmr', 'revolver']) {
    const holder = new THREE.Group();
    const gun = createGun(t);
    gun.traverse((o) => { o.castShadow = false; });
    holder.add(gun);
    gun.updateMatrix();
    const rh = gun.userData.rightHand.clone().applyMatrix4(gun.matrix);
    const lh = gun.userData.leftHand.clone().applyMatrix4(gun.matrix);
    const parts = [
      limb(rh, new THREE.Vector3(0.09, -0.16, 0.32), 0.045, sleeve),
      limb(lh, new THREE.Vector3(-0.25, -0.22, 0.15), 0.042, sleeve),
      mesh(SPH(), glove, 0.04, 0.045, 0.05, rh.x, rh.y, rh.z),
      mesh(SPH(), glove, 0.04, 0.045, 0.05, lh.x, lh.y, lh.z),
      mesh(CYL(), skin, 0.035, 0.03, 0.035, rh.x + 0.02, rh.y - 0.02, rh.z + 0.1),
    ];
    for (const p of parts) { p.castShadow = false; holder.add(p); }
    holder.visible = false;
    holder.userData.gun = gun;
    g.add(holder);
    guns[t] = holder;
  }
  g.userData.guns = guns;
  return g;
}
