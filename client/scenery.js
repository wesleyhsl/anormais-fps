// Monta todo o visual do mapa a partir do mundo compartilhado.
// Geometria estática é mesclada em pedaços (chunks) por material para poucas draw calls
// e para o frustum culling funcionar.
import * as THREE from 'three';
import {
  GRID_N, GRID_RES, HALF, WATER_LEVEL, TOWN_H, COLORS, POND, SIDEWALK, townDistance, mulberry32,
} from '/shared/world.js';

// ---------- construtor de malhas mescladas ----------
const CHUNK = 80;
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _nm = new THREE.Matrix3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

const templates = new Map();
function tpl(key, make) {
  let g = templates.get(key);
  if (!g) {
    g = make();
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.normal) g.computeVertexNormals();
    templates.set(key, g);
  }
  return g;
}

class Batch {
  constructor() {
    this.chunks = new Map();
  }
  _chunk(x, z) {
    const k = `${Math.floor((x + HALF) / CHUNK)},${Math.floor((z + HALF) / CHUNK)}`;
    let c = this.chunks.get(k);
    if (!c) {
      c = { pos: [], nor: [], col: [] };
      this.chunks.set(k, c);
    }
    return c;
  }
  add(geo, matrix, color, shadeJitter = 0) {
    _m.copy(matrix);
    _nm.getNormalMatrix(_m);
    _p.setFromMatrixPosition(_m);
    const c = this._chunk(_p.x, _p.z);
    const p = geo.attributes.position;
    const n = geo.attributes.normal;
    _c.set(color);
    if (shadeJitter) _c.offsetHSL(0, 0, (Math.random() - 0.5) * shadeJitter);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(_m);
      _n.fromBufferAttribute(n, i).applyMatrix3(_nm).normalize();
      c.pos.push(_v.x, _v.y, _v.z);
      c.nor.push(_n.x, _n.y, _n.z);
      c.col.push(_c.r, _c.g, _c.b);
    }
  }
  build(material, scene, shadows = true) {
    for (const c of this.chunks.values()) {
      if (!c.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(c.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c.col, 3));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material);
      m.castShadow = shadows;
      m.receiveShadow = shadows;
      scene.add(m);
    }
    this.chunks.clear();
  }
}

function mtx(x, y, z, sx, sy, sz, ry = 0, rx = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  _v.set(x, y, z);
  return _m.compose(_v, _q, _s).clone();
}

const G = {
  box: () => tpl('box', () => new THREE.BoxGeometry(1, 1, 1)),
  cyl: (seg = 12) => tpl('cyl' + seg, () => new THREE.CylinderGeometry(1, 1, 1, seg)),
  cone: (seg = 8) => tpl('cone' + seg, () => new THREE.ConeGeometry(1, 1, seg)),
  ico: () => tpl('ico', () => new THREE.IcosahedronGeometry(1, 1)),
  sph: () => tpl('sph', () => new THREE.SphereGeometry(1, 14, 10)),
  dode: () => tpl('dode', () => new THREE.DodecahedronGeometry(1, 0)),
  roof: () => tpl('roof', () => roofGeometry(false)),
  roofUnder: () => tpl('roofUnder', () => roofGeometry(true)),
};

// Telhado oriental: caimento em 4 águas com beiral levantado nas pontas.
// Unitário: x,z em [-1,1], y em [0,1].
function roofGeometry(under) {
  const N = 14;
  const pos = [];
  const idx = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const u = (i / N) * 2 - 1;
      const v = (j / N) * 2 - 1;
      const m = Math.max(Math.abs(u), Math.abs(v));
      let y = Math.pow(1 - m, 1.25) * 0.88 + 0.12;
      y += 0.22 * Math.pow(m, 7); // beiral curvado para cima
      y += 0.25 * Math.pow(Math.abs(u * v), 5); // pontas levantadas
      pos.push(u, under ? y - 0.1 : y, v);
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + 1;
      const c = a + N + 1;
      const d = c + 1;
      if (under) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- materiais ----------
// Ruído procedural em espaço de mundo: quebra as cores chapadas sem precisar de UVs.
function addGrain(material, strength) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos;
float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float gr = n3(vWPos * 2.3) * 0.55 + n3(vWPos * 9.0) * 0.3 + n3(vWPos * 0.35) * 0.15;
diffuseColor.rgb *= 1.0 + (gr - 0.5) * ${strength.toFixed(2)};`);
  };
}
const MAT = {
  main: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }),
  glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
};
addGrain(MAT.main, 0.22);

// Telhado de duas águas (prisma). Unitário: x,z em [-1,1], cumeeira ao longo de z.
function gableGeometry() {
  const s = new THREE.Shape();
  s.moveTo(-1, 0);
  s.lineTo(1, 0);
  s.lineTo(0, 1);
  s.lineTo(-1, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 2, bevelEnabled: false });
  g.translate(0, 0, -1);
  return g;
}

// ---------- peças ----------
function boxMinMax(B, min, max, color, jitter = 0) {
  B.add(G.box(), mtx((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2, max[0] - min[0], max[1] - min[1], max[2] - min[2]), color, jitter);
}

function roof(B, cx, cz, y, w, d, h, color, overhang = 1.2) {
  const sx = w / 2 + overhang;
  const sz = d / 2 + overhang;
  B.add(G.roof(), mtx(cx, y, cz, sx, h, sz), color);
  const under = new THREE.Color(color).multiplyScalar(0.55).getHex();
  B.add(G.roofUnder(), mtx(cx, y, cz, sx, h, sz), under);
  // cumeeira e enfeites dourados
  const ridgeLen = Math.max(0.5, Math.abs(w - d) + 0.6);
  const alongX = w >= d;
  B.add(G.box(), mtx(cx, y + h * 1.0 + 0.05, cz, alongX ? ridgeLen : 0.25, 0.22, alongX ? 0.25 : ridgeLen), color);
  for (const s of [-1, 1]) {
    const ex = alongX ? cx + s * ridgeLen / 2 : cx;
    const ez = alongX ? cz : cz + s * ridgeLen / 2;
    B.add(G.cone(6), mtx(ex, y + h + 0.3, ez, 0.12, 0.5, 0.12, 0, alongX ? 0 : s * 0.5, alongX ? -s * 0.5 : 0), COLORS.gold);
  }
  // pontas douradas nos cantos do beiral
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    B.add(G.sph(), mtx(cx + a * sx * 0.98, y + 0.62 * h, cz + b * sz * 0.98, 0.12, 0.12, 0.12), COLORS.gold);
  }
}

function lanternBall(B, Gl, x, y, z, s = 1) {
  Gl.add(G.sph(), mtx(x, y, z, 0.22 * s, 0.28 * s, 0.22 * s), 0xff3b2a);
  B.add(G.cyl(8), mtx(x, y + 0.29 * s, z, 0.1 * s, 0.06 * s, 0.1 * s), COLORS.gold);
  B.add(G.cyl(8), mtx(x, y - 0.29 * s, z, 0.1 * s, 0.06 * s, 0.1 * s), COLORS.gold);
}

function decorateShell(B, Gl, b) {
  furnish(B, Gl, b);
  const { cx, cz, w, d, h, base } = b;
  const yt = base + h;
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  // pilares vermelhos nos cantos
  for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
    B.add(G.cyl(12), mtx(px, base + h / 2, pz, 0.24, h, 0.24), COLORS.red);
    B.add(G.box(), mtx(px, base + 0.15, pz, 0.6, 0.3, 0.6), COLORS.darkStone);
  }
  // faixas vermelhas (viga no topo e entre andares)
  const bands = [yt - 0.25];
  if (h > 5.5) bands.push(base + 3.3);
  for (const by of bands) {
    B.add(G.box(), mtx(cx, by, z0 - 0.05, w + 0.1, 0.3, 0.12), COLORS.red);
    B.add(G.box(), mtx(cx, by, z1 + 0.05, w + 0.1, 0.3, 0.12), COLORS.red);
    B.add(G.box(), mtx(x0 - 0.05, by, cz, 0.12, 0.3, d + 0.1), COLORS.red);
    B.add(G.box(), mtx(x1 + 0.05, by, cz, 0.12, 0.3, d + 0.1), COLORS.red);
  }
  // rodapé de pedra
  B.add(G.box(), mtx(cx, base + 0.2, z0 - 0.06, w, 0.4, 0.14), COLORS.darkStone);
  B.add(G.box(), mtx(cx, base + 0.2, z1 + 0.06, w, 0.4, 0.14), COLORS.darkStone);
  B.add(G.box(), mtx(x0 - 0.06, base + 0.2, cz, 0.14, 0.4, d), COLORS.darkStone);
  B.add(G.box(), mtx(x1 + 0.06, base + 0.2, cz, 0.14, 0.4, d), COLORS.darkStone);
  // molduras das janelas e porta
  for (const o of b.openings) {
    const out = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[o.side];
    const fx = o.side === 'n' || o.side === 's';
    const px = fx ? o.c : (o.side === 'w' ? x0 : x1) + out[0] * 0.06;
    const pz = fx ? (o.side === 'n' ? z0 : z1) + out[1] * 0.06 : o.c;
    const ry = fx ? 0 : Math.PI / 2;
    const hw = o.hw;
    const hh = (o.y1 - o.y0) / 2;
    const cy = (o.y0 + o.y1) / 2;
    const frame = o.door ? COLORS.red : COLORS.darkRed;
    const put = (ox, oy, sx, sy) => {
      const lx = fx ? px + ox : px;
      const lz = fx ? pz : pz + ox;
      B.add(G.box(), mtx(lx, oy, lz, sx, sy, 0.12, ry), frame);
    };
    put(-hw - 0.08, cy, 0.16, hh * 2 + 0.16);
    put(hw + 0.08, cy, 0.16, hh * 2 + 0.16);
    put(0, o.y1 + 0.08, hw * 2 + 0.32, 0.16);
    if (!o.door) {
      put(0, o.y0 - 0.06, hw * 2 + 0.4, 0.12); // peitoril
      put(0, cy, 0.05, hh * 2); // treliça
      put(0, cy, hw * 2, 0.05);
    } else {
      // placa e lanternas na porta
      const sx = fx ? px : px + out[0] * 0.1;
      const sz = fx ? pz + out[1] * 0.1 : pz;
      B.add(G.box(), mtx(sx, o.y1 + 0.6, sz, fx ? 1.8 : 0.1, 0.55, fx ? 0.1 : 1.8), COLORS.darkRed);
      B.add(G.box(), mtx(sx + out[0] * 0.03, o.y1 + 0.6, sz + out[1] * 0.03, fx ? 1.5 : 0.08, 0.35, fx ? 0.08 : 1.5), COLORS.gold);
      for (const s of [-1, 1]) {
        const lx = fx ? o.c + s * (hw + 0.7) : px + out[0] * 0.5;
        const lz = fx ? pz + out[1] * 0.5 : o.c + s * (hw + 0.7);
        lanternBall(B, Gl, lx, o.y1 + 0.1, lz, 0.9);
      }
    }
  }
  // telhado(s)
  const rh = Math.min(w, d) * 0.28;
  roof(B, cx, cz, yt + 0.1, w, d, rh, b.roof, 1.3);
  if (b.tiers >= 2) {
    const w2 = w * 0.6, d2 = d * 0.6;
    const y2 = yt + rh * 0.55;
    B.add(G.box(), mtx(cx, y2 + 0.8, cz, w2, 1.6, d2), COLORS.red);
    roof(B, cx, cz, y2 + 1.6, w2, d2, rh * 0.8, b.roof, 1.0);
  }
}

function openingFrames(B, b, color, lattice) {
  const { cx, cz, w, d } = b;
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  for (const o of b.openings) {
    const out = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[o.side];
    const fx = o.side === 'n' || o.side === 's';
    const px = fx ? o.c : (o.side === 'w' ? x0 : x1) + out[0] * 0.06;
    const pz = fx ? (o.side === 'n' ? z0 : z1) + out[1] * 0.06 : o.c;
    const ry = fx ? 0 : Math.PI / 2;
    const hh = (o.y1 - o.y0) / 2;
    const cy = (o.y0 + o.y1) / 2;
    const put = (ox, oy, sx, sy, col = color) => B.add(G.box(), mtx(fx ? px + ox : px, oy, fx ? pz : pz + ox, sx, sy, 0.1, ry), col);
    put(-o.hw - 0.06, cy, 0.12, hh * 2 + 0.12);
    put(o.hw + 0.06, cy, 0.12, hh * 2 + 0.12);
    put(0, o.y1 + 0.06, o.hw * 2 + 0.24, 0.12);
    if (!o.door) {
      put(0, o.y0 - 0.05, o.hw * 2 + 0.3, 0.1);
      if (lattice) put(0, cy, 0.05, hh * 2);
    }
  }
}

function decorateModern(B, Gl, b) {
  furnish(B, Gl, b);
  const { cx, cz, w, d, h, base } = b;
  const yt = base + h;
  const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  openingFrames(B, b, 0x3a3f45, false);
  // laje entre andares e platibanda no topo
  ring(B, cx, cz, w, d, base + 3.3, 0.25, 0.15, 0xbfc3c7);
  B.add(G.box(), mtx(cx, yt + 0.3, cz, w + 0.3, 0.2, d + 0.3), 0xbfc3c7); // laje do telhado
  B.add(G.box(), mtx(cx, yt + 0.6, z0, w + 0.3, 0.6, 0.2), 0xd0d3d6);
  B.add(G.box(), mtx(cx, yt + 0.6, z1, w + 0.3, 0.6, 0.2), 0xd0d3d6);
  B.add(G.box(), mtx(x0, yt + 0.6, cz, 0.2, 0.6, d + 0.3), 0xd0d3d6);
  B.add(G.box(), mtx(x1, yt + 0.6, cz, 0.2, 0.6, d + 0.3), 0xd0d3d6);
  // ar-condicionado e caixa d'água no telhado
  B.add(G.box(), mtx(cx - w * 0.2, yt + 0.75, cz, 1.2, 0.8, 0.8), 0x9aa0a6);
  B.add(G.cyl(12), mtx(cx + w * 0.2, yt + 1.1, cz + d * 0.15, 0.7, 1.4, 0.7), 0x4f7fb0);
  // varanda no lado da porta + toldo colorido
  const out = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] }[b.door];
  const fx = b.door === 'n' || b.door === 's';
  const bx = fx ? cx : (out[0] < 0 ? x0 : x1) + out[0] * 0.9;
  const bz = fx ? (out[1] < 0 ? z0 : z1) + out[1] * 0.9 : cz;
  const bw = fx ? w * 0.6 : 1.8, bd = fx ? 1.8 : d * 0.6;
  B.add(G.box(), mtx(bx, base + 3.35, bz, bw, 0.2, bd), 0xbfc3c7);
  Gl.add(G.box(), mtx(bx + out[0] * 0.85, base + 3.9, bz + out[1] * 0.85, fx ? bw : 0.06, 0.8, fx ? 0.06 : bd), 0x9fd3e6); // vidro
  const awning = [0xd94b3b, 0x2f8f6a, 0xf2c14e, 0x2f6fe0][Math.abs(Math.round(cx + cz)) % 4];
  const ax = fx ? cx : (out[0] < 0 ? x0 : x1) + out[0] * 0.6;
  const az = fx ? (out[1] < 0 ? z0 : z1) + out[1] * 0.6 : cz;
  B.add(G.box(), mtx(ax, base + 2.75, az, fx ? 2.6 : 1.2, 0.12, fx ? 1.2 : 2.6, 0, fx ? out[1] * -0.25 : 0, fx ? 0 : out[0] * 0.25), awning);
  ring(B, cx, cz, w, d, base + 0.2, 0.4, 0.08, 0x6b6f75);
}

function decorateWood(B, Gl, b) {
  furnish(B, Gl, b);
  const { cx, cz, w, d, h, base } = b;
  const yt = base + h;
  openingFrames(B, b, 0x5a3a22, true);
  // tábuas horizontais
  for (let y = base + 0.5; y < yt; y += 0.55) ring(B, cx, cz, w, d, y, 0.05, 0.04, 0x6e4a2c);
  // pilares de canto
  for (const [px, pz] of [[cx - w / 2, cz - d / 2], [cx + w / 2, cz - d / 2], [cx - w / 2, cz + d / 2], [cx + w / 2, cz + d / 2]]) {
    B.add(G.box(), mtx(px, base + h / 2, pz, 0.3, h, 0.3), 0x5a3a22);
  }
  // telhado de duas águas com beiral
  const alongZ = d >= w;
  const rw = (alongZ ? w : d) / 2 + 0.7;
  const rl = (alongZ ? d : w) / 2 + 0.7;
  B.add(tpl('gable', gableGeometry), mtx(cx, yt, cz, rw, Math.min(w, d) * 0.4, rl, alongZ ? 0 : Math.PI / 2), b.roof);
  // chaminé
  B.add(G.box(), mtx(cx + w * 0.25, yt + 1.4, cz + d * 0.2, 0.6, 1.8, 0.6), 0x8d6e63);
  ring(B, cx, cz, w, d, base + 0.15, 0.3, 0.08, 0x4e3420); // rodapé
}

// faixa em volta das 4 paredes (por fora), sem atravessar o interior
function ring(B, cx, cz, w, d, y, hgt, t, color) {
  B.add(G.box(), mtx(cx, y, cz - d / 2 - t / 2, w + 2 * t, hgt, t), color);
  B.add(G.box(), mtx(cx, y, cz + d / 2 + t / 2, w + 2 * t, hgt, t), color);
  B.add(G.box(), mtx(cx - w / 2 - t / 2, y, cz, t, hgt, d), color);
  B.add(G.box(), mtx(cx + w / 2 + t / 2, y, cz, t, hgt, d), color);
}

// ---------- móveis (só visual) ----------
function furnish(B, Gl, b) {
  const r = mulberry32(Math.floor(b.cx * 131 + b.cz * 977) | 0);
  const t = 0.3;
  const ix0 = b.cx - b.w / 2 + t, ix1 = b.cx + b.w / 2 - t;
  const iz0 = b.cz - b.d / 2 + t, iz1 = b.cz + b.d / 2 - t;
  const y = b.base;
  const back = { n: 's', s: 'n', e: 'w', w: 'e' }[b.door];
  const WOOD = [0x8a5a33, 0x6e4a2c, 0xb08050][Math.floor(r() * 3)];
  const FAB = [0xc8323c, 0x2f6fe0, 0x3faf6f, 0xe0a020, 0x8a4fff][Math.floor(r() * 5)];
  // tapete
  B.add(G.box(), mtx(b.cx, y + 0.01, b.cz, (ix1 - ix0) * 0.45, 0.02, (iz1 - iz0) * 0.45), FAB);
  // mesa com 2 cadeiras
  const tx = b.cx + (r() - 0.5) * (b.w * 0.25), tz = b.cz + (r() - 0.5) * (b.d * 0.25);
  B.add(G.box(), mtx(tx, y + 0.75, tz, 1.3, 0.07, 0.8), WOOD);
  for (const [a, c] of [[-0.55, -0.32], [0.55, -0.32], [-0.55, 0.32], [0.55, 0.32]]) B.add(G.box(), mtx(tx + a, y + 0.37, tz + c, 0.07, 0.74, 0.07), WOOD);
  for (const sgn of [-1, 1]) {
    const cz = tz + sgn * 0.75;
    B.add(G.box(), mtx(tx, y + 0.45, cz, 0.45, 0.06, 0.45), WOOD);
    B.add(G.box(), mtx(tx, y + 0.72, cz + sgn * 0.2, 0.45, 0.5, 0.05), WOOD);
    for (const [a, c] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) B.add(G.box(), mtx(tx + a, y + 0.22, cz + c, 0.05, 0.44, 0.05), WOOD);
  }
  B.add(G.cyl(10), mtx(tx + 0.3, y + 0.86, tz, 0.08, 0.16, 0.08), 0xf4f4f4); // vaso
  B.add(G.ico(), mtx(tx + 0.3, y + 1.0, tz, 0.12, 0.12, 0.12), 0x3faf6f);
  // cama encostada na parede do fundo
  const alongX = back === 'n' || back === 's';
  const bx = alongX ? ix0 + 1.3 : (back === 'w' ? ix0 + 1.05 : ix1 - 1.05);
  const bz = alongX ? (back === 'n' ? iz0 + 1.05 : iz1 - 1.05) : iz0 + 1.3;
  const bw = alongX ? 2.0 : 1.4, bd = alongX ? 1.4 : 2.0;
  B.add(G.box(), mtx(bx, y + 0.25, bz, bw, 0.5, bd), WOOD);
  B.add(G.box(), mtx(bx, y + 0.55, bz, bw - 0.1, 0.12, bd - 0.1), 0xf2f2f2);
  B.add(G.box(), mtx(bx, y + 0.63, bz, alongX ? bw * 0.55 : bw - 0.12, 0.05, alongX ? bd - 0.12 : bd * 0.55), FAB);
  // estante na lateral
  const side = alongX ? (r() < 0.5 ? 'w' : 'e') : (r() < 0.5 ? 'n' : 's');
  const sx = side === 'w' ? ix0 + 0.22 : side === 'e' ? ix1 - 0.22 : b.cx + b.w * 0.2;
  const sz = side === 'n' ? iz0 + 0.22 : side === 's' ? iz1 - 0.22 : b.cz + b.d * 0.2;
  const sAlongX = side === 'n' || side === 's';
  B.add(G.box(), mtx(sx, y + 0.9, sz, sAlongX ? 1.4 : 0.4, 1.8, sAlongX ? 0.4 : 1.4), WOOD);
  for (let k = 0; k < 3; k++) {
    for (let j = 0; j < 4; j++) {
      const off = (j - 1.5) * 0.3;
      B.add(G.box(), mtx(sx + (sAlongX ? off : 0), y + 0.45 + k * 0.5, sz + (sAlongX ? 0 : off), sAlongX ? 0.2 : 0.3, 0.3, sAlongX ? 0.3 : 0.2), [0xc8323c, 0x2f6fe0, 0xf2c14e, 0x3faf6f][(j + k) % 4]);
    }
  }
  // luminária no teto
  Gl.add(G.sph(), mtx(b.cx, y + Math.min(b.h, 3.2) - 0.35, b.cz, 0.2, 0.12, 0.2), 0xfff3c4);
}

function decoratePavilion(B, Gl, b) {
  const { cx, cz, w, d, h, base } = b;
  const top = base + h;
  for (const [px, pz] of b.pillars) {
    B.add(G.cyl(12), mtx(px, base + h / 2, pz, 0.22, h, 0.22), COLORS.red);
    B.add(G.cyl(12), mtx(px, base + 0.1, pz, 0.32, 0.2, 0.32), COLORS.gold);
  }
  // vigas
  B.add(G.box(), mtx(cx, top - 0.2, cz - d / 2 + 0.5, w - 0.6, 0.35, 0.25), COLORS.red);
  B.add(G.box(), mtx(cx, top - 0.2, cz + d / 2 - 0.5, w - 0.6, 0.35, 0.25), COLORS.red);
  B.add(G.box(), mtx(cx - w / 2 + 0.5, top - 0.2, cz, 0.25, 0.35, d - 0.6), COLORS.red);
  B.add(G.box(), mtx(cx + w / 2 - 0.5, top - 0.2, cz, 0.25, 0.35, d - 0.6), COLORS.red);
  B.add(G.box(), mtx(cx, top + 0.2, cz, w, 0.4, d), COLORS.darkRed);
  // lanternas sob o beiral
  const along = b.door === 'e' || b.door === 'w';
  for (let k = -1; k <= 1; k += 2) {
    const fx = b.door === 'e' ? cx + w / 2 + 0.3 : b.door === 'w' ? cx - w / 2 - 0.3 : cx + k * w / 4;
    const fz = along ? cz + k * d / 4 : b.door === 's' ? cz + d / 2 + 0.3 : cz - d / 2 - 0.3;
    B.add(G.cyl(6), mtx(fx, top - 0.5, fz, 0.02, 0.6, 0.02), 0x222222);
    lanternBall(B, Gl, fx, top - 1.0, fz, 1.1);
  }
  roof(B, cx, cz, top + 0.4, w, d, 1.6, b.roof, 1.5);
  B.add(G.box(), mtx(cx, top + 2.3, cz, w * 0.55, 1.0, d * 0.55), COLORS.red);
  roof(B, cx, cz, top + 2.8, w * 0.55, d * 0.55, 1.3, b.roof, 1.1);
}

function decoratePagoda(B, Gl, b) {
  const { cx, cz, w, base, tiers, h } = b;
  let y = base;
  for (let i = 0; i < tiers; i++) {
    const s = w * (1 - i * 0.16);
    y += h;
    for (const a of [-1, 1]) for (const c of [-1, 1]) B.add(G.cyl(10), mtx(cx + a * s / 2, y - h / 2, cz + c * s / 2, 0.22, h, 0.22), COLORS.red);
    roof(B, cx, cz, y, s, s, s * 0.22, b.roof, 1.4);
    for (const a of [-1, 1]) lanternBall(B, Gl, cx + a * (s / 2 + 0.8), y - 0.2, cz + s / 2 + 0.8, 0.8);
  }
  // pináculo
  const top = y + w * 0.22 * (1 - (tiers - 1) * 0.16) + 0.2;
  B.add(G.cyl(8), mtx(cx, top + 1.2, cz, 0.08, 2.4, 0.08), COLORS.gold);
  for (let k = 0; k < 4; k++) B.add(G.sph(), mtx(cx, top + 0.4 + k * 0.45, cz, 0.22 - k * 0.03, 0.12, 0.22 - k * 0.03), COLORS.gold);
}

function decorateGate(B, Gl, b) {
  const { cx, cz, w, h, base } = b;
  const span = w - 2;
  for (const s of [-1, 1]) {
    for (const k of [span / 2, span / 2 - 4.5]) {
      B.add(G.cyl(12), mtx(cx + s * k, base + h / 2, cz, 0.3, h, 0.3), COLORS.red);
      B.add(G.box(), mtx(cx + s * k, base + 0.3, cz, 0.9, 0.6, 0.9), COLORS.darkStone);
    }
  }
  B.add(G.box(), mtx(cx, base + h - 0.6, cz, 2.4, 1.0, 0.3), COLORS.gold); // placa
  roof(B, cx, cz, base + h + 0.7, span + 2, 1.4, 1.0, b.roof, 0.9);
}

// ---------- props ----------
function addProp(B, Gl, p) {
  const r = mulberry32(Math.floor(p.x * 73 + p.z * 1931) | 0);
  switch (p.t) {
    case 'bamboo': {
      const n = p.n || 8;
      const rad = p.small ? 0.4 : 0.6 + n * 0.12;
      for (let k = 0; k < n; k++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * rad;
        const x = p.x + Math.cos(a) * d;
        const z = p.z + Math.sin(a) * d;
        const y = p.small ? p.y : p.y;
        const hgt = p.small ? 2.8 + r() * 1.2 : 5 + r() * 3.5;
        const lean = (r() - 0.5) * 0.15;
        const col = r() < 0.5 ? 0x7cae3f : 0x8cbf4a;
        B.add(G.cyl(6), mtx(x, y + hgt / 2, z, 0.055, hgt, 0.055, a, lean, lean), col);
        for (let s = 1; s < hgt / 1.2; s++) B.add(G.cyl(6), mtx(x, y + s * 1.2, z, 0.065, 0.05, 0.065, a, lean, lean), 0x5d8a2e);
        // folhas: lâminas finas saindo dos nós e caindo para fora
        const levels = p.small ? 2 : 4;
        for (let l = 0; l < levels; l++) {
          const ly = y + hgt * (0.55 + l * 0.12);
          const blades = 4 + Math.floor(r() * 3);
          for (let bl = 0; bl < blades; bl++) {
            const ba = r() * Math.PI * 2;
            const len = 0.5 + r() * 0.35;
            const droop = 1.0 + r() * 0.6; // inclinação para fora/baixo
            const lx = x + Math.sin(ba) * len * 0.45;
            const lz = z + Math.cos(ba) * len * 0.45;
            const col = r() < 0.5 ? 0x4f9a35 : 0x6cb33f;
            B.add(G.cone(4), mtx(lx, ly - len * 0.15, lz, 0.07, len, 0.02, ba, droop), col);
          }
        }
      }
      break;
    }
    case 'cherry': {
      const s = p.s || 1;
      B.add(G.cyl(8), mtx(p.x, p.y + 1.5 * s, p.z, 0.2 * s, 3 * s, 0.2 * s, 0, 0.05), 0x5a3a2a);
      B.add(G.cyl(6), mtx(p.x + 0.5 * s, p.y + 2.6 * s, p.z, 0.09 * s, 1.4 * s, 0.09 * s, 0, 0, -0.8), 0x5a3a2a);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + r();
        const d = (0.8 + r() * 0.6) * s;
        const col = r() < 0.5 ? 0xf4a7c0 : r() < 0.5 ? 0xf7c4d4 : 0xe98aab;
        B.add(G.ico(), mtx(p.x + Math.cos(a) * d, p.y + (3.4 + r() * 0.8) * s, p.z + Math.sin(a) * d, (1.1 + r() * 0.5) * s, (0.8 + r() * 0.3) * s, (1.1 + r() * 0.5) * s), col, 0.05);
      }
      B.add(G.ico(), mtx(p.x, p.y + 4.3 * s, p.z, 1.3 * s, 0.9 * s, 1.3 * s), 0xf7c4d4);
      break;
    }
    case 'pine': {
      const s = p.s || 1;
      B.add(G.cyl(7), mtx(p.x, p.y + 1.2 * s, p.z, 0.22 * s, 2.4 * s, 0.22 * s), 0x5b3d26);
      for (let k = 0; k < 3; k++) {
        const col = k % 2 ? 0x2f6b3a : 0x2a5f34;
        B.add(G.cone(8), mtx(p.x, p.y + (2.6 + k * 1.5) * s, p.z, (2.0 - k * 0.5) * s, 2.6 * s, (2.0 - k * 0.5) * s, r() * 3), col, 0.06);
      }
      break;
    }
    case 'lantern': {
      const y = p.y;
      B.add(G.cyl(8), mtx(p.x, y + 2.1, p.z, 0.09, 4.2, 0.09), COLORS.darkRed);
      B.add(G.box(), mtx(p.x, y + 0.15, p.z, 0.35, 0.3, 0.35), COLORS.darkStone);
      const ax = -Math.sin(p.r) * 0.6;
      const az = -Math.cos(p.r) * 0.6;
      B.add(G.box(), mtx(p.x + ax / 2, y + 4.1, p.z + az / 2, 0.08, 0.08, 0.7, p.r), COLORS.darkRed);
      B.add(G.cyl(6), mtx(p.x + ax, y + 3.85, p.z + az, 0.015, 0.4, 0.015), 0x222222);
      lanternBall(B, Gl, p.x + ax, y + 3.45, p.z + az, 1.1);
      break;
    }
    case 'lamp': {
      const y = p.y;
      B.add(G.cyl(8), mtx(p.x, y + 2.5, p.z, 0.08, 5, 0.08), 0x444a50);
      const ax = -Math.sin(p.r) * 0.9;
      const az = -Math.cos(p.r) * 0.9;
      B.add(G.box(), mtx(p.x + ax / 2, y + 5, p.z + az / 2, 0.08, 0.08, 1.0, p.r), 0x444a50);
      B.add(G.box(), mtx(p.x + ax, y + 4.92, p.z + az, 0.35, 0.12, 0.5, p.r), 0x333333);
      Gl.add(G.box(), mtx(p.x + ax, y + 4.85, p.z + az, 0.28, 0.04, 0.4, p.r), 0xfff3c4);
      break;
    }
    case 'stoneLantern': {
      const y = p.y;
      B.add(G.box(), mtx(p.x, y + 0.2, p.z, 0.8, 0.4, 0.8), COLORS.stone);
      B.add(G.cyl(8), mtx(p.x, y + 0.9, p.z, 0.15, 1.0, 0.15), COLORS.stone);
      B.add(G.box(), mtx(p.x, y + 1.6, p.z, 0.6, 0.5, 0.6), COLORS.stone);
      Gl.add(G.box(), mtx(p.x, y + 1.6, p.z, 0.62, 0.25, 0.3), 0xffd27a);
      B.add(G.cone(4), mtx(p.x, y + 2.1, p.z, 0.6, 0.5, 0.6, Math.PI / 4), COLORS.darkStone);
      break;
    }
    case 'car': {
      const y = p.y;
      const ry = p.r;
      const c = p.c;
      const add = (geo, lx, ly, lz, sx, sy, sz, col, rx = 0, rz = 0) => {
        const cs = Math.cos(ry), sn = Math.sin(ry);
        B.add(geo, mtx(p.x + lx * cs + lz * sn, y + ly, p.z - lx * sn + lz * cs, sx, sy, sz, ry, rx, rz), col);
      };
      add(G.box(), 0, 0.6, 0, 1.85, 0.6, 4.3, c);
      add(G.box(), 0, 1.15, 0.2, 1.65, 0.55, 2.2, c);
      add(G.box(), 0, 1.15, 0.2, 1.68, 0.4, 2.0, 0x1d2b3a); // vidros
      add(G.box(), 0, 1.15, -0.9, 1.5, 0.4, 0.05, 0x1d2b3a);
      add(G.box(), 0, 0.42, -2.16, 1.7, 0.2, 0.06, 0x222222); // para-choque
      add(G.box(), 0, 0.42, 2.16, 1.7, 0.2, 0.06, 0x222222);
      for (const [wx, wz] of [[-0.88, -1.35], [0.88, -1.35], [-0.88, 1.35], [0.88, 1.35]]) {
        add(G.cyl(12), wx, 0.33, wz, 0.33, 0.25, 0.33, 0x151515, 0, Math.PI / 2);
        add(G.cyl(8), wx * 1.04, 0.33, wz, 0.18, 0.26, 0.18, 0xb0b0b0, 0, Math.PI / 2);
      }
      const cs = Math.cos(ry), sn = Math.sin(ry);
      for (const s of [-1, 1]) {
        const lx = s * 0.65;
        Gl.add(G.box(), mtx(p.x + lx * cs - 2.16 * sn, y + 0.7, p.z - lx * sn - 2.16 * cs, 0.35, 0.12, 0.05, ry), 0xfff6d0);
        Gl.add(G.box(), mtx(p.x + lx * cs + 2.16 * sn, y + 0.7, p.z - lx * sn + 2.16 * cs, 0.35, 0.12, 0.05, ry), 0xd8241b);
      }
      break;
    }
    case 'bench': {
      const ry = p.r;
      const cs = Math.cos(ry), sn = Math.sin(ry);
      const at = (lx, lz) => [p.x + lx * cs + lz * sn, p.z - lx * sn + lz * cs];
      for (const k of [-0.15, 0, 0.15]) {
        const [x, z] = at(0, k);
        B.add(G.box(), mtx(x, p.y + 0.45, z, 1.8, 0.05, 0.12, ry), COLORS.wood);
      }
      const [bx, bz] = at(0, 0.28);
      B.add(G.box(), mtx(bx, p.y + 0.75, bz, 1.8, 0.3, 0.05, ry), COLORS.wood);
      for (const lx of [-0.8, 0.8]) {
        const [x, z] = at(lx, 0);
        B.add(G.box(), mtx(x, p.y + 0.22, z, 0.06, 0.45, 0.5, ry), 0x333333);
      }
      break;
    }
    case 'barrel': {
      B.add(G.cyl(12), mtx(p.x, p.y + 0.5, p.z, 0.35, 1.0, 0.35), p.c);
      for (const y of [0.2, 0.8]) B.add(G.cyl(12), mtx(p.x, p.y + y, p.z, 0.36, 0.06, 0.36), 0x2a2a2a);
      break;
    }
    case 'rock': {
      const s = p.s;
      B.add(G.dode(), mtx(p.x, p.y + s * 0.4, p.z, s, s * 0.8, s * 0.9, p.r, r() * 0.4), r() < 0.5 ? 0x8d8d86 : 0x7a7b75, 0.06);
      break;
    }
    default:
  }
}

// ---------- céu ----------
function buildSky(scene) {
  const geo = new THREE.SphereGeometry(1400, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { top: { value: new THREE.Color(0x3f9ee6) }, horizon: { value: new THREE.Color(0xd6eefa) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 horizon; varying vec3 vP; void main(){ float h = clamp(vP.y * 1.6, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.7)), 1.0); }',
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);

  // nuvens estilizadas
  const clouds = new THREE.Group();
  const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xdfe9f2, emissiveIntensity: 0.35, fog: false });
  const ball = new THREE.IcosahedronGeometry(1, 2);
  const r = mulberry32(99);
  for (let k = 0; k < 22; k++) {
    const g = new THREE.Group();
    const a = r() * Math.PI * 2;
    const d = 380 + r() * 450;
    g.position.set(Math.cos(a) * d, 130 + r() * 90, Math.sin(a) * d);
    const n = 5 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(ball, cm);
      const s = 18 + r() * 22;
      m.position.set((i - n / 2) * 16 + r() * 8, r() * 10, r() * 16);
      m.scale.set(s * 1.3, s * 0.75, s);
      g.add(m);
    }
    g.lookAt(0, g.position.y, 0);
    clouds.add(g);
  }
  scene.add(clouds);

  // montanhas distantes no horizonte
  const mm = new THREE.MeshStandardMaterial({ color: 0x7f9fb3, roughness: 1, flatShading: true });
  const cone = new THREE.ConeGeometry(1, 1, 6);
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2 + r() * 0.1;
    const d = 700 + r() * 150;
    const m = new THREE.Mesh(cone, mm);
    const h = 60 + r() * 120;
    m.scale.set(90 + r() * 80, h, 90 + r() * 80);
    m.position.set(Math.cos(a) * d, h / 2 - 15, Math.sin(a) * d);
    m.rotation.y = r() * 3;
    scene.add(m);
  }
  return { sky, clouds };
}

// ---------- montagem ----------
export function buildScenery(world, scene) {
  // terreno
  const n = GRID_N;
  const pos = new Float32Array(n * n * 3);
  const col = new Float32Array(n * n * 3);
  const c = new THREE.Color();
  const grass = new THREE.Color(0x6fae4a);
  const grass2 = new THREE.Color(0x8cc05a);
  const sand = new THREE.Color(0xd9c89a);
  const rock = new THREE.Color(0x8a8a80);
  const paving = new THREE.Color(0xc9c1b3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      const x = i * GRID_RES - HALF;
      const z = j * GRID_RES - HALF;
      const h = world.heights[k];
      pos[k * 3] = x;
      pos[k * 3 + 1] = h;
      pos[k * 3 + 2] = z;
      const noise = (Math.sin(x * 0.31) * Math.cos(z * 0.27) + Math.sin(x * 0.07 + z * 0.05)) * 0.25 + 0.5;
      c.copy(grass).lerp(grass2, noise);
      if (h < WATER_LEVEL + 0.9) c.copy(sand);
      if (h > 14) c.lerp(rock, Math.min(1, (h - 14) / 6));
      const td = townDistance(x, z);
      if (td < 1 && Math.hypot(x - POND.x, z - POND.z) > POND.r + 2) c.copy(paving).offsetHSL(0, 0, (noise - 0.5) * 0.05);
      else if (td < 6) c.lerp(paving, 0.5);
      // parque com grama
      if (x > 10 && x < 52 && z > 10 && z < 52 && Math.hypot(x - POND.x, z - POND.z) > POND.r + 1) c.copy(grass2);
      col.set([c.r, c.g, c.b], k * 3);
    }
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let p = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      idx[p++] = a; idx[p++] = a + n; idx[p++] = a + 1;
      idx[p++] = a + 1; idx[p++] = a + n; idx[p++] = a + n + 1;
    }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  tg.setIndex(new THREE.BufferAttribute(idx, 1));
  tg.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  addGrain(terrainMat, 0.35);
  const terrain = new THREE.Mesh(tg, terrainMat);
  terrain.receiveShadow = true;
  scene.add(terrain);

  // grama e flores (instanciadas, sem sombra para ficar leve)
  const grng = mulberry32(world.seed ^ 0x7f4a7c15);
  const blade = new THREE.ConeGeometry(0.07, 0.55, 3);
  blade.translate(0, 0.27, 0);
  const grassMesh = new THREE.InstancedMesh(blade, new THREE.MeshLambertMaterial({ color: 0xffffff }), 14000);
  const flower = new THREE.IcosahedronGeometry(0.08, 0);
  const flowerMesh = new THREE.InstancedMesh(flower, new THREE.MeshLambertMaterial({ color: 0xffffff }), 2500);
  const tm = new THREE.Matrix4();
  const tq = new THREE.Quaternion();
  const ts = new THREE.Vector3();
  const tp = new THREE.Vector3();
  const tc = new THREE.Color();
  let gi = 0, fi = 0;
  for (let k = 0; k < 60000 && (gi < 14000 || fi < 2500); k++) {
    const x = (grng() - 0.5) * HALF * 1.7;
    const z = (grng() - 0.5) * HALF * 1.7;
    const hgt = world.height(x, z);
    if (hgt < WATER_LEVEL + 1 || hgt > 13) continue;
    const td = townDistance(x, z);
    const park = x > 12 && x < 50 && z > 12 && z < 50 && Math.hypot(x - POND.x, z - POND.z) > POND.r + 1.5;
    if (td < 4 && !park) continue;
    if (!world.foot.every((f) => x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1)) continue;
    const clump = 3 + Math.floor(grng() * 4);
    for (let c = 0; c < clump && gi < 14000; c++) {
      tp.set(x + (grng() - 0.5) * 0.8, 0, z + (grng() - 0.5) * 0.8);
      tp.y = world.height(tp.x, tp.z) - 0.02;
      tq.setFromEuler(new THREE.Euler((grng() - 0.5) * 0.5, grng() * 6, (grng() - 0.5) * 0.5));
      const sc = 0.6 + grng() * 0.8;
      ts.set(sc, sc * (0.8 + grng() * 0.6), sc);
      tm.compose(tp, tq, ts);
      grassMesh.setMatrixAt(gi, tm);
      tc.setHSL(0.25 + grng() * 0.06, 0.55, 0.32 + grng() * 0.12);
      grassMesh.setColorAt(gi, tc);
      gi++;
    }
    if (grng() < 0.12 && fi < 2500) {
      tp.set(x, world.height(x, z) + 0.3, z);
      ts.setScalar(0.8 + grng() * 0.6);
      tm.compose(tp, tq.identity(), ts);
      flowerMesh.setMatrixAt(fi, tm);
      tc.set([0xffffff, 0xffe066, 0xff8fb3, 0xb38cff, 0xff6b4a][Math.floor(grng() * 5)]);
      flowerMesh.setColorAt(fi, tc);
      fi++;
    }
  }
  grassMesh.count = gi;
  flowerMesh.count = fi;
  grassMesh.receiveShadow = true;
  scene.add(grassMesh, flowerMesh);

  const B = new Batch();
  const Gl = new Batch();

  // caixas de colisão visíveis
  for (const b of world.boxes) {
    if (!b.vis) continue;
    boxMinMax(B, b.min, b.max, b.color, b.kind === 'crate' ? 0.06 : 0);
    if (b.kind === 'crate') {
      // ripas do caixote
      const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, cz = (b.min[2] + b.max[2]) / 2;
      const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
      B.add(G.box(), mtx(cx, cy, cz, sx + 0.04, 0.12, sz + 0.04), 0x7a5228);
      B.add(G.box(), mtx(cx, b.max[1] - 0.06, cz, sx + 0.04, 0.12, sz + 0.04), 0x7a5228);
    }
  }

  // ruas, faixas e faixas de pedestre
  const ROAD_Y = TOWN_H + 0.02;
  for (const r of world.roads) {
    const len = r.a1 - r.a0;
    const mid = (r.a0 + r.a1) / 2;
    if (r.axis === 'z') B.add(G.box(), mtx(r.c, ROAD_Y - 0.05, mid, r.hw * 2, 0.1, len), COLORS.asphalt);
    else B.add(G.box(), mtx(mid, ROAD_Y - 0.05, r.c, len, 0.1, r.hw * 2), COLORS.asphalt);
  }
  const crossings = (r, a) => world.roads.some((o) => o.axis !== r.axis && Math.abs(a - o.c) < o.hw + SIDEWALK + 0.5);
  for (const r of world.roads) {
    for (let a = r.a0 + 1.5; a < r.a1 - 1.5; a += 5) {
      if (crossings(r, a) || crossings(r, a + 2.5)) continue;
      const x = r.axis === 'z' ? r.c : a + 1.25;
      const z = r.axis === 'z' ? a + 1.25 : r.c;
      B.add(G.box(), mtx(x, ROAD_Y + 0.005, z, r.axis === 'z' ? 0.18 : 2.5, 0.02, r.axis === 'z' ? 2.5 : 0.18), 0xf2f2f2);
    }
    if (r.main) {
      for (const s of [-1, 1]) {
        const off = r.c + s * (r.hw - 0.4);
        for (let a = r.a0; a < r.a1; a += 10) {
          const e = Math.min(a + 10, r.a1);
          const ok = !world.roads.some((o) => o.axis !== r.axis && a < o.c + o.hw && e > o.c - o.hw);
          if (!ok) continue;
          const x = r.axis === 'z' ? off : (a + e) / 2;
          const z = r.axis === 'z' ? (a + e) / 2 : off;
          B.add(G.box(), mtx(x, ROAD_Y + 0.005, z, r.axis === 'z' ? 0.15 : e - a, 0.02, r.axis === 'z' ? e - a : 0.15), 0xf2c14e);
        }
      }
    }
    // faixas de pedestre antes de cada cruzamento
    for (const o of world.roads) {
      if (o.axis === r.axis || o.c < r.a0 || o.c > r.a1) continue;
      for (const s of [-1, 1]) {
        const a = o.c + s * (o.hw + 1.6);
        for (let k = -r.hw + 0.6; k < r.hw - 0.4; k += 1.0) {
          const x = r.axis === 'z' ? r.c + k : a;
          const z = r.axis === 'z' ? a : r.c + k;
          B.add(G.box(), mtx(x, ROAD_Y + 0.006, z, r.axis === 'z' ? 0.5 : 2.4, 0.02, r.axis === 'z' ? 2.4 : 0.5), 0xf2f2f2);
        }
      }
    }
  }

  // construções
  for (const b of world.buildings) {
    if (b.type === 'pavilion') decoratePavilion(B, Gl, b);
    else if (b.type === 'pagoda') decoratePagoda(B, Gl, b);
    else if (b.type === 'gate') decorateGate(B, Gl, b);
    else if (b.type === 'modern') decorateModern(B, Gl, b);
    else if (b.type === 'wood') decorateWood(B, Gl, b);
    else decorateShell(B, Gl, b);
  }
  for (const pr of world.props) addProp(B, Gl, pr);

  B.build(MAT.main, scene, true);
  Gl.build(MAT.glow, scene, false);

  // água (mar e lago)
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 3000),
    new THREE.MeshStandardMaterial({ color: 0x2b9fd8, transparent: true, opacity: 0.8, roughness: 0.12, metalness: 0.2 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_LEVEL;
  water.receiveShadow = true;
  scene.add(water);
  const under = water.clone();
  under.rotation.x = Math.PI / 2;
  scene.add(under);

  return buildSky(scene);
}

// Base do minimapa (canvas 1 px = 1 célula da grade)
export function buildMinimapBase(world) {
  const n = GRID_N;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d');
  const img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const h = world.heights[y * n + x];
      const o = (y * n + x) * 4;
      const wx = x * GRID_RES - HALF;
      const wz = y * GRID_RES - HALF;
      let col;
      if (h < WATER_LEVEL) col = [52, 152, 214];
      else if (townDistance(wx, wz) < 1) col = [200, 192, 178];
      else if (h > 14) col = [140, 140, 132];
      else col = [104, 166, 82];
      img.data.set([...col, 255], o);
    }
  }
  g.putImageData(img, 0, 0);
  const toPx = (v) => (v + HALF) / GRID_RES;
  g.fillStyle = '#4a4d55';
  for (const r of world.roads) {
    if (r.axis === 'z') g.fillRect(toPx(r.c - r.hw), toPx(r.a0), (r.hw * 2) / GRID_RES, (r.a1 - r.a0) / GRID_RES);
    else g.fillRect(toPx(r.a0), toPx(r.c - r.hw), (r.a1 - r.a0) / GRID_RES, (r.hw * 2) / GRID_RES);
  }
  for (const b of world.buildings) {
    g.fillStyle = b.type === 'pavilion' || b.type === 'pagoda' || b.type === 'temple' || b.type === 'gate' ? '#c8322b' : '#f1e6cf';
    g.fillRect(toPx(b.cx - b.w / 2), toPx(b.cz - b.d / 2), b.w / GRID_RES, b.d / GRID_RES);
  }
  g.fillStyle = '#2f6b3a';
  for (const p of world.props) {
    if (p.t === 'pine' || p.t === 'bamboo') g.fillRect(toPx(p.x) - 0.5, toPx(p.z) - 0.5, 1.2, 1.2);
    else if (p.t === 'cherry') { g.fillStyle = '#f4a7c0'; g.fillRect(toPx(p.x) - 0.6, toPx(p.z) - 0.6, 1.4, 1.4); g.fillStyle = '#2f6b3a'; }
  }
  return cv;
}
