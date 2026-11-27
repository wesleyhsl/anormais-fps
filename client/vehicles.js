// Modelos de veículos dirigíveis. Frente = -Z, chão em y = 0.
import * as THREE from 'three';

const cache = new Map();
function mat(color, rough = 0.5, metal = 0.2) {
  const k = `${color}|${rough}|${metal}`;
  if (!cache.has(k)) cache.set(k, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
  return cache.get(k);
}
function part(geo, m, x, y, z, rx = 0, ry = 0, rz = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = true;
  return o;
}
function rbox(w, h, d, r = 0.12) {
  // caixa com cantos arredondados (extrusão de retângulo arredondado)
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -d / 2);
  g.rotateY(Math.PI / 2); // extrusão ao longo do comprimento (z)
  return g;
}

const CAR_COLORS = [0xd94b3b, 0x2f6fe0, 0xf2c14e, 0x1f1f24, 0xf4f4f4, 0x3faf6f];

export function createCar(seed = 0) {
  const g = new THREE.Group();
  const paint = mat(CAR_COLORS[seed % CAR_COLORS.length], 0.25, 0.5);
  const glass = mat(0x1b2a3a, 0.05, 0.8);
  const dark = mat(0x18191c, 0.7, 0.1);
  const chrome = mat(0xcfd3d8, 0.2, 1);
  g.add(part(rbox(4.2, 0.7, 1.9, 0.25), paint, 0, 0.75, 0));
  g.add(part(rbox(2.3, 0.6, 1.65, 0.3), paint, 0, 1.35, 0.25));
  g.add(part(rbox(2.15, 0.48, 1.7, 0.25), glass, 0, 1.36, 0.25));
  g.add(part(new THREE.BoxGeometry(1.75, 0.18, 0.12), dark, 0, 0.5, -2.12)); // grade
  g.add(part(new THREE.BoxGeometry(1.75, 0.18, 0.12), dark, 0, 0.5, 2.12));
  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 18);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.3, 10);
  const wheels = [];
  for (const [x, z] of [[-0.9, -1.35], [0.9, -1.35], [-0.9, 1.35], [0.9, 1.35]]) {
    const w = new THREE.Group();
    w.position.set(x, 0.36, z);
    w.add(part(wheelGeo, dark, 0, 0, 0, 0, 0, Math.PI / 2));
    w.add(part(rimGeo, chrome, 0, 0, 0, 0, 0, Math.PI / 2));
    g.add(w);
    wheels.push(w);
  }
  const lightGeo = new THREE.BoxGeometry(0.4, 0.14, 0.05);
  const head = new THREE.MeshBasicMaterial({ color: 0xfff6d0 });
  const tail = new THREE.MeshBasicMaterial({ color: 0xd8241b });
  for (const s of [-1, 1]) {
    g.add(part(lightGeo, head, s * 0.62, 0.82, -2.17));
    g.add(part(lightGeo, tail, s * 0.62, 0.82, 2.17));
  }
  g.userData = { wheels, type: 'car' };
  return g;
}

export function createMoto(seed = 0) {
  const g = new THREE.Group();
  const paint = mat(CAR_COLORS[(seed + 2) % CAR_COLORS.length], 0.3, 0.5);
  const dark = mat(0x18191c, 0.6, 0.2);
  const chrome = mat(0xcfd3d8, 0.2, 1);
  const wheelGeo = new THREE.TorusGeometry(0.3, 0.09, 10, 20);
  const wheels = [];
  for (const z of [-0.75, 0.75]) {
    const w = new THREE.Group();
    w.position.set(0, 0.39, z);
    w.add(part(wheelGeo, dark, 0, 0, 0, 0, Math.PI / 2, 0));
    w.add(part(new THREE.CylinderGeometry(0.08, 0.08, 0.14, 8), chrome, 0, 0, 0, 0, 0, Math.PI / 2));
    g.add(w);
    wheels.push(w);
  }
  g.add(part(rbox(1.1, 0.35, 0.36, 0.12), paint, 0, 0.75, -0.05)); // tanque/corpo
  g.add(part(new THREE.BoxGeometry(0.3, 0.1, 0.7), dark, 0, 0.93, 0.35)); // banco
  g.add(part(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 8), chrome, 0, 0.75, -0.62, 0.45)); // garfo
  g.add(part(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 8), dark, 0, 1.12, -0.72, 0, 0, Math.PI / 2)); // guidão
  g.add(part(new THREE.CylinderGeometry(0.05, 0.07, 0.6, 8), chrome, 0.18, 0.45, 0.35, Math.PI / 2 - 0.2)); // escape
  g.add(part(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff6d0 }), 0, 1.0, -0.85));
  g.userData = { wheels, type: 'moto' };
  return g;
}

export function spinWheels(model, speed, dt) {
  const r = model.userData.type === 'car' ? 0.36 : 0.39;
  for (const w of model.userData.wheels) w.rotation.x -= (speed / r) * dt;
}
