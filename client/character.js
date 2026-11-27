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

// ---------- humano ----------
const SKINS = [0xf1c9a5, 0xe0ac86, 0xc68a62, 0x8d5a3b, 0x5e3a26];
const HAIRS = [0x1b1612, 0x3b2617, 0x6b4223, 0xd6b25e, 0x9b2f23, 0x2f4fbf];
const JACKETS = [0x23293a, 0x1d1d22, 0x4b5a3e, 0x5d2430, 0x5a5f66, 0x274a63];
const SHIRTS = [0x9fd9b6, 0xeeeeee, 0xf2c14e, 0x9cc9ef, 0xe07a7a];
const PANTS = [0x1f2228, 0x2c3a55, 0x7a6a4f, 0x4a4d52];

function hashInt(n) {
  let h = Math.imul(n | 0, 2654435761);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return h >>> 0;
}

export function createCharacter(seed = 1) {
  const h = hashInt(seed + 7);
  const pick = (arr, k) => arr[(h >>> k) % arr.length];
  const look = {
    skin: pick(SKINS, 0), hair: pick(HAIRS, 3), jacket: pick(JACKETS, 6), shirt: pick(SHIRTS, 9),
    pants: pick(PANTS, 12), style: (h >>> 15) % 3, backpack: ((h >>> 18) & 1) === 1,
  };
  const M = {
    skin: mat(look.skin, 0.6), hair: mat(look.hair, 0.8), jacket: mat(look.jacket, 0.75),
    shirt: mat(look.shirt, 0.8), pants: mat(look.pants, 0.85), shoe: mat(0x2a2a2a, 0.6),
    sole: mat(0xeeeeee, 0.6), white: mat(0xffffff, 0.3), eye: mat(0x1a1410, 0.2),
    belt: mat(0x3a2a1a, 0.5), mouth: mat(0x8a3b3b, 0.6), pack: mat(0x6b4f2f, 0.8),
  };

  const root = new THREE.Group();
  const body = new THREE.Group(); // balanço do corpo
  root.add(body);

  // pernas: pivô no quadril, joelho filho
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(0.1 * s, 0.95, 0);
    hip.add(mesh(new THREE.CapsuleGeometry(0.085, 0.32, 4, 10), M.pants, 1, 1, 1, 0, -0.22, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.45, 0);
    knee.add(mesh(new THREE.CapsuleGeometry(0.07, 0.3, 4, 10), M.pants, 1, 1, 1, 0, -0.2, 0));
    // tênis
    knee.add(mesh(BOX(), M.shoe, 0.12, 0.09, 0.27, 0, -0.41, -0.05));
    knee.add(mesh(BOX(), M.sole, 0.125, 0.03, 0.28, 0, -0.46, -0.05));
    hip.add(knee);
    body.add(hip);
    legs.push({ hip, knee });
  }

  // parte de cima (gira com a mira)
  const upper = new THREE.Group();
  upper.position.set(0, 0.98, 0);
  body.add(upper);
  const U = (m) => { m.position.y -= 0.98; upper.add(m); return m; };
  U(mesh(BOX(), M.pants, 0.32, 0.16, 0.2, 0, 0.98, 0)); // quadril
  U(mesh(BOX(), M.belt, 0.33, 0.045, 0.21, 0, 1.05, 0));
  U(mesh(new THREE.CapsuleGeometry(0.16, 0.24, 6, 14), M.jacket, 1.12, 1, 0.68, 0, 1.25, 0)); // tronco
  U(mesh(BOX(), M.shirt, 0.16, 0.36, 0.06, 0, 1.24, -0.1)); // camiseta por baixo do casaco aberto
  U(mesh(BOX(), M.jacket, 0.07, 0.07, 0.05, -0.11, 1.45, -0.08)); // gola
  U(mesh(BOX(), M.jacket, 0.07, 0.07, 0.05, 0.11, 1.45, -0.08));
  if (look.backpack) {
    U(mesh(BOX(), M.pack, 0.28, 0.34, 0.14, 0, 1.25, 0.17));
    U(mesh(BOX(), M.pack, 0.04, 0.4, 0.02, -0.1, 1.27, -0.105));
    U(mesh(BOX(), M.pack, 0.04, 0.4, 0.02, 0.1, 1.27, -0.105));
  }
  // pescoço e cabeça
  U(mesh(CYL(), M.skin, 0.055, 0.1, 0.055, 0, 1.53, 0));
  const head = new THREE.Group();
  head.position.set(0, 1.66 - 0.98, 0);
  upper.add(head);
  head.add(mesh(SPH(), M.skin, 0.105, 0.125, 0.11, 0, 0, 0));
  head.add(mesh(SPH(), M.skin, 0.075, 0.06, 0.07, 0, -0.07, -0.025)); // queixo
  for (const s of [-1, 1]) {
    head.add(mesh(SPH(), M.white, 0.022, 0.016, 0.01, 0.042 * s, 0.015, -0.1));
    head.add(mesh(SPH(), M.eye, 0.012, 0.014, 0.008, 0.042 * s, 0.015, -0.107));
    const brow = mesh(BOX(), M.hair, 0.04, 0.009, 0.01, 0.043 * s, 0.045, -0.103);
    brow.rotation.z = -0.15 * s;
    head.add(brow);
    head.add(mesh(SPH(), M.skin, 0.018, 0.03, 0.02, 0.105 * s, 0.0, 0.0)); // orelhas
  }
  head.add(mesh(SPH(), M.skin, 0.014, 0.022, 0.02, 0, -0.01, -0.112)); // nariz
  head.add(mesh(BOX(), M.mouth, 0.035, 0.007, 0.01, 0, -0.055, -0.1));
  // cabelo
  const capGeo = cached('hairCap', () => new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55));
  const cap = mesh(capGeo, M.hair, 0.115, 0.135, 0.122, 0, 0.01, 0.006);
  cap.rotation.x = -0.25;
  head.add(cap);
  if (look.style === 0) {
    // franja + mechas
    for (let k = -2; k <= 2; k++) {
      const strand = mesh(SPH(), M.hair, 0.035, 0.05, 0.03, k * 0.035, 0.07, -0.095);
      strand.rotation.z = k * 0.2;
      head.add(strand);
    }
  } else if (look.style === 1) {
    // rabo de cavalo
    head.add(mesh(SPH(), M.hair, 0.05, 0.09, 0.05, 0, -0.02, 0.13));
    head.add(mesh(SPH(), M.hair, 0.04, 0.1, 0.04, 0, -0.12, 0.14));
  } else {
    // espetado
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const spike = mesh(cached('cone', () => new THREE.ConeGeometry(1, 1, 8)), M.hair, 0.03, 0.08, 0.03, Math.cos(a) * 0.06, 0.12, Math.sin(a) * 0.06);
      spike.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6);
      head.add(spike);
    }
  }

  // braços + arma (recriados quando troca de arma)
  const arms = new THREE.Group();
  arms.position.set(0, 1.42 - 0.98, 0); // pivô nos ombros
  upper.add(arms);
  // arma nas costas (detalhe)
  const backGun = new THREE.Group();
  backGun.position.set(0.0, 1.27 - 0.98, look.backpack ? 0.28 : 0.17);
  // cano apontando para cima-direita, deitado nas costas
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
    u.arms.add(limb(shoulder, elbow, 0.058, u.M.jacket));
    const wrist = elbow.clone().lerp(target, 0.86);
    u.arms.add(limb(elbow, wrist, 0.048, u.M.jacket));
    u.arms.add(mesh(SPH(), u.M.skin, 0.042, 0.05, 0.045, target.x, target.y, target.z));
    u.arms.add(mesh(SPH(), u.M.jacket, 0.075, 0.07, 0.075, shoulder.x, shoulder.y + 0.01, shoulder.z)); // ombro
  }
  u.backGun.clear();
  const back = createGun(type === 'sniper' ? 'ar' : 'sniper');
  back.scale.setScalar(0.9);
  u.backGun.add(back);
}

// vel: {fwd, side} em m/s no referencial do personagem
export function animateCharacter(model, dt, fwd, side, pitch, inAir, alive) {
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
  for (const t of ['ar', 'smg', 'shotgun', 'sniper', 'pistol']) {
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
