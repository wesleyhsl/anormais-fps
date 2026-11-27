// Mundo compartilhado entre cliente e servidor.
// Determinístico a partir de uma seed: cliente e servidor geram o mesmo mapa.
// O mapa é uma "Vila Bambu": cidade com avenida principal, templo no fim da
// avenida, pavilhões com telhado verde, parque com lago, estacionamento,
// colinas com pinheiros/bambu e um pagode no morro.

export const WORLD_SIZE = 480;
export const HALF = WORLD_SIZE / 2;
export const GRID_RES = 2;
export const GRID_N = WORLD_SIZE / GRID_RES + 1;
export const WATER_LEVEL = 0;
export const TOWN_H = 1.2;
export const TOWN_EXTENT = 105;

export const PLAYER = {
  radius: 0.35,
  height: 1.8,
  eye: 1.62,
  step: 0.55,
};

// Ruas: N-S (variam em x) e L-O (variam em z). hw = meia largura.
export const ROADS_NS = [{ c: -60, hw: 4.5 }, { c: 0, hw: 7, main: true }, { c: 60, hw: 4.5 }];
export const ROADS_EW = [{ c: -60, hw: 4.5 }, { c: 0, hw: 7, main: true }, { c: 60, hw: 4.5 }];
export const SIDEWALK = 3;
export const POND = { x: 31, z: 31, r: 13 };
export const TEMPLE_Z = -132;

// ---------- aleatoriedade determinística ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(ix, iz, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function valueNoise(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

function fbm(x, z, seed) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    sum += amp * valueNoise(x * freq, z * freq, seed + o * 101);
    amp *= 0.5;
    freq *= 2;
  }
  return sum / 0.9375;
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Distância até a área plana da cidade (0 = dentro).
export function townDistance(x, z) {
  const ax = Math.abs(x);
  const tx = Math.max(0, ax - (TOWN_EXTENT + 3));
  let tz;
  if (z < 0) tz = Math.max(0, -z - (ax < 45 ? 152 : TOWN_EXTENT + 3));
  else tz = Math.max(0, z - (TOWN_EXTENT + 3));
  return Math.hypot(tx, tz);
}

export const PAGODA_HILL = { x: 120, z: -150 };

function rawHeight(x, z, seed) {
  let h = (fbm(x / 110, z / 110, seed) - 0.22) * 32;
  const hd = (x - PAGODA_HILL.x) ** 2 + (z - PAGODA_HILL.z) ** 2;
  h += 16 * Math.exp(-hd / (2 * 32 * 32));
  const town = smoothstep(32, 0, townDistance(x, z));
  h = h * (1 - town) + TOWN_H * town;
  const pd = Math.hypot(x - POND.x, z - POND.z);
  h = h + (-2.6 - h) * smoothstep(POND.r + 3, POND.r - 3, pd);
  const edge = smoothstep(0.8, 0.97, Math.hypot(x, z) / HALF);
  h = h * (1 - edge) - 10 * edge;
  return h;
}

// ---------- paletas ----------
export const COLORS = {
  red: 0xc8322b,
  darkRed: 0x8e1f1b,
  green: 0x2f8f6a,
  teal: 0x2c7d78,
  terracotta: 0xb5553b,
  gold: 0xe3b23c,
  stone: 0x8d8d86,
  darkStone: 0x5f6064,
  plaster: [0xf3ead8, 0xefe2c8, 0xe9e4da, 0xf6efe1, 0xe7d7bf],
  wood: 0x8a5a33,
  crate: 0xb07a3c,
  asphalt: 0x3e4148,
  sidewalk: 0xb9b2a5,
  carColors: [0xd94b3b, 0x3b6fd9, 0xf2f2f2, 0x222428, 0xf2c14e, 0x4caf7a, 0x9aa0a6],
};

// ---------- mundo ----------
function box(minX, minY, minZ, maxX, maxY, maxZ, kind, color, vis = true) {
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ], kind, color, vis };
}

export function createWorld(seed = 1337) {
  seed |= 0;
  const heights = new Float32Array(GRID_N * GRID_N);
  for (let j = 0; j < GRID_N; j++) {
    for (let i = 0; i < GRID_N; i++) {
      heights[j * GRID_N + i] = rawHeight(i * GRID_RES - HALF, j * GRID_RES - HALF, seed);
    }
  }
  function height(x, z) {
    let gx = (x + HALF) / GRID_RES;
    let gz = (z + HALF) / GRID_RES;
    gx = Math.min(GRID_N - 1.0001, Math.max(0, gx));
    gz = Math.min(GRID_N - 1.0001, Math.max(0, gz));
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const fx = gx - i;
    const fz = gz - j;
    const a = heights[j * GRID_N + i];
    const b = heights[j * GRID_N + i + 1];
    const c = heights[(j + 1) * GRID_N + i];
    const d = heights[(j + 1) * GRID_N + i + 1];
    return a * (1 - fx) * (1 - fz) + b * fx * (1 - fz) + c * (1 - fx) * fz + d * fx * fz;
  }

  const rng = mulberry32(seed ^ 0x9e3779b9);
  const rr = (a, b) => a + rng() * (b - a);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  const boxes = [];
  const buildings = [];
  const props = [];
  const foot = []; // pegadas ocupadas {x0,z0,x1,z1}
  const roads = [];

  const occupy = (x0, z0, x1, z1) => foot.push({ x0, z0, x1, z1 });
  function isFree(x, z, pad = 0) {
    for (const f of foot) {
      if (x > f.x0 - pad && x < f.x1 + pad && z > f.z0 - pad && z < f.z1 + pad) return false;
    }
    return true;
  }
  function areaFree(x0, z0, x1, z1, pad = 0) {
    for (const f of foot) {
      if (x1 + pad > f.x0 && x0 - pad < f.x1 && z1 + pad > f.z0 && z0 - pad < f.z1) return false;
    }
    return true;
  }
  function maxHeight(x0, z0, x1, z1) {
    let hi = -Infinity;
    for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) hi = Math.max(hi, height(x0 + ((x1 - x0) * a) / 4, z0 + ((z1 - z0) * b) / 4));
    return hi;
  }
  function minHeight(x0, z0, x1, z1) {
    let lo = Infinity;
    for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) lo = Math.min(lo, height(x0 + ((x1 - x0) * a) / 4, z0 + ((z1 - z0) * b) / 4));
    return lo;
  }
  function prop(t, x, z, extra = {}) {
    const p = { t, x, y: height(x, z), z, r: 0, s: 1, ...extra };
    props.push(p);
    if (t === 'cherry') occupy(x - 0.6, z - 0.6, x + 0.6, z + 0.6);
    return p;
  }

  // ---------- ruas e calçadas ----------
  const E = TOWN_EXTENT;
  const CURB = TOWN_H + 0.15;
  for (const r of ROADS_NS) {
    const z0 = r.main ? -112 : -E;
    roads.push({ axis: 'z', c: r.c, hw: r.hw, a0: z0, a1: E, main: !!r.main });
  }
  for (const r of ROADS_EW) roads.push({ axis: 'x', c: r.c, hw: r.hw, a0: -E, a1: E, main: !!r.main });

  // segmentos de calçada, cortados nos cruzamentos
  function segments(a0, a1, cuts) {
    const out = [];
    let cur = a0;
    for (const [c0, c1] of cuts.sort((p, q) => p[0] - q[0])) {
      if (c0 > cur) out.push([cur, Math.min(c0, a1)]);
      cur = Math.max(cur, c1);
    }
    if (cur < a1) out.push([cur, a1]);
    return out;
  }
  for (const r of roads) {
    const cross = roads.filter((o) => o.axis !== r.axis).map((o) => [o.c - o.hw, o.c + o.hw]);
    for (const side of [-1, 1]) {
      const p0 = side < 0 ? r.c - r.hw - SIDEWALK : r.c + r.hw;
      const p1 = p0 + SIDEWALK;
      for (const [a, b] of segments(r.a0, r.a1, cross)) {
        if (r.axis === 'z') boxes.push(box(p0, TOWN_H - 1, a, p1, CURB, b, 'curb', COLORS.sidewalk));
        else boxes.push(box(a, TOWN_H - 1, p0, b, CURB, p1, 'curb', COLORS.sidewalk));
      }
    }
  }

  // ---------- construções ----------
  // Casca com porta e janelas. door: 'n' | 's' | 'e' | 'w' (n = -z)
  function addShell(cx, cz, w, d, h, door, style = {}) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const base = Math.max(maxHeight(x0, z0, x1, z1), CURB) + 0.05;
    const t = 0.3;
    const yt = base + h;
    const y0 = base - 3;
    const wall = style.wall ?? pick(COLORS.plaster);
    const openings = [];
    const sides = {
      n: { along: 'x', a0: x0, a1: x1, p0: z0, p1: z0 + t },
      s: { along: 'x', a0: x0, a1: x1, p0: z1 - t, p1: z1 },
      w: { along: 'z', a0: z0 + t, a1: z1 - t, p0: x0, p1: x0 + t },
      e: { along: 'z', a0: z0 + t, a1: z1 - t, p0: x1 - t, p1: x1 },
    };
    for (const [name, sd] of Object.entries(sides)) {
      const ops = [];
      const len = sd.a1 - sd.a0;
      const mid = (sd.a0 + sd.a1) / 2;
      if (name === door) ops.push({ c: mid, hw: 0.95, y0: base, y1: base + 2.5, door: true });
      const n = Math.max(1, Math.floor((len - 2) / 4));
      for (let k = 0; k < n; k++) {
        const c = sd.a0 + ((k + 0.5) * len) / n;
        if (!(name === door && Math.abs(c - mid) < 2.3)) ops.push({ c, hw: 0.65, y0: base + 1.1, y1: base + 2.1 });
        if (h > 5.5) ops.push({ c, hw: 0.65, y0: base + 3.9, y1: base + 5.0 });
      }
      ops.sort((p, q) => p.c - q.c || p.y0 - q.y0);
      const mk = (a0, a1, ya, yb) => {
        if (a1 - a0 < 0.01 || yb - ya < 0.01) return;
        if (sd.along === 'x') boxes.push(box(a0, ya, sd.p0, a1, yb, sd.p1, 'wall', wall));
        else boxes.push(box(sd.p0, ya, a0, sd.p1, yb, a1, 'wall', wall));
      };
      // colunas por posição: agrupa aberturas com o mesmo c
      const cols = [];
      for (const o of ops) {
        const last = cols[cols.length - 1];
        if (last && Math.abs(last.c - o.c) < 0.01) last.ops.push(o);
        else cols.push({ c: o.c, hw: o.hw, ops: [o] });
      }
      let cur = sd.a0;
      for (const col of cols) {
        const hw = Math.max(...col.ops.map((o) => o.hw));
        mk(cur, col.c - hw, y0, yt);
        // faixa da coluna: preenche entre as aberturas
        let y = y0;
        for (const o of col.ops.sort((p, q) => p.y0 - q.y0)) {
          mk(col.c - hw, col.c + hw, y, o.y0);
          y = o.y1;
          openings.push({ side: name, c: col.c, hw: o.hw, y0: o.y0, y1: o.y1, door: !!o.door });
        }
        mk(col.c - hw, col.c + hw, y, yt);
        cur = col.c + hw;
      }
      mk(cur, sd.a1, y0, yt);
    }
    boxes.push(box(x0, yt, z0, x1, yt + 0.3, z1, 'roofslab', wall, false));
    boxes.push(box(x0 + t, y0, z0 + t, x1 - t, base, z1 - t, 'floor', 0x9c7b5a));
    // degrau na porta (sobe da calçada)
    const b = { type: style.type || 'shop', cx, cz, w, d, h, base, door, wall, roof: style.roof ?? pick([COLORS.green, COLORS.teal, COLORS.terracotta]), tiers: style.tiers || 1, openings };
    buildings.push(b);
    occupy(x0, z0, x1, z1);
    // área livre na frente da porta (nada aleatório bloqueia a entrada)
    const ap = { n: [cx - 1.5, z0 - 3, cx + 1.5, z0], s: [cx - 1.5, z1, cx + 1.5, z1 + 3], w: [x0 - 3, cz - 1.5, x0, cz + 1.5], e: [x1, cz - 1.5, x1 + 3, cz + 1.5] }[door];
    occupy(...ap);
    return b;
  }

  function addPavilion(cx, cz, w, d, front) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const ground = Math.max(maxHeight(x0, z0, x1, z1), CURB);
    const base = ground + 0.9;
    boxes.push(box(x0, ground - 3, z0, x1, base, z1, 'platform', COLORS.stone));
    // degraus na frente
    const sw = 4;
    const stepBox = {
      e: [x1, ground - 1, cz - sw / 2, x1 + 1.2, ground + 0.45, cz + sw / 2],
      w: [x0 - 1.2, ground - 1, cz - sw / 2, x0, ground + 0.45, cz + sw / 2],
      n: [cx - sw / 2, ground - 1, z0 - 1.2, cx + sw / 2, ground + 0.45, z0],
      s: [cx - sw / 2, ground - 1, z1, cx + sw / 2, ground + 0.45, z1 + 1.2],
    }[front];
    boxes.push(box(...stepBox, 'step', COLORS.darkStone));
    const ph = 3.4;
    const top = base + ph;
    const pillars = [];
    const along = front === 'e' || front === 'w' ? 'z' : 'x';
    const n = 4;
    for (let k = 0; k < n; k++) {
      const f = -0.5 + (k + 0.5) / n;
      for (const s of [-1, 1]) {
        let px, pz;
        if (along === 'z') { px = cx + s * (w / 2 - 0.5); pz = cz + f * (d - 1); }
        else { px = cx + f * (w - 1); pz = cz + s * (d / 2 - 0.5); }
        pillars.push([px, pz]);
        boxes.push(box(px - 0.2, base, pz - 0.2, px + 0.2, top, pz + 0.2, 'pillar', COLORS.red, false));
      }
    }
    // parede de fundo
    const back = { e: 'w', w: 'e', n: 's', s: 'n' }[front];
    const t = 0.3;
    const bw = {
      w: [x0 + 0.3, base, z0 + 0.3, x0 + 0.3 + t, top, z1 - 0.3],
      e: [x1 - 0.3 - t, base, z0 + 0.3, x1 - 0.3, top, z1 - 0.3],
      n: [x0 + 0.3, base, z0 + 0.3, x1 - 0.3, top, z0 + 0.3 + t],
      s: [x0 + 0.3, base, z1 - 0.3 - t, x1 - 0.3, top, z1 - 0.3],
    }[back];
    boxes.push(box(...bw, 'wall', 0xf1e6cf));
    boxes.push(box(x0, top, z0, x1, top + 0.4, z1, 'roofslab', COLORS.red, false));
    buildings.push({ type: 'pavilion', cx, cz, w, d, h: ph, base, door: front, roof: COLORS.green, tiers: 2, pillars, openings: [] });
    occupy(x0 - 1.3, z0 - 1.3, x1 + 1.3, z1 + 1.3);
  }

  function addPagoda(cx, cz, size, tiers) {
    const ground = maxHeight(cx - size / 2, cz - size / 2, cx + size / 2, cz + size / 2);
    let y = ground;
    const tierH = 2.8;
    for (let i = 0; i < tiers; i++) {
      const s = size * (1 - i * 0.16);
      boxes.push(box(cx - s / 2, i === 0 ? y - 3 : y, cz - s / 2, cx + s / 2, y + tierH, cz + s / 2, 'wall', i === 0 ? 0xf1e6cf : COLORS.red));
      y += tierH;
    }
    buildings.push({ type: 'pagoda', cx, cz, w: size, d: size, h: tierH, base: ground, tiers, roof: COLORS.green, openings: [] });
    occupy(cx - size / 2 - 1, cz - size / 2 - 1, cx + size / 2 + 1, cz + size / 2 + 1);
  }

  function addGate(cx, cz, span) {
    const g = Math.max(height(cx, cz), CURB);
    const ph = 6;
    for (const s of [-1, 1]) {
      for (const k of [span / 2, span / 2 - 4.5]) {
        const px = cx + s * k;
        boxes.push(box(px - 0.3, g - 1, cz - 0.3, px + 0.3, g + ph, cz + 0.3, 'pillar', COLORS.red, false));
      }
    }
    boxes.push(box(cx - span / 2 - 1, g + ph, cz - 0.4, cx + span / 2 + 1, g + ph + 0.7, cz + 0.4, 'beam', COLORS.red));
    boxes.push(box(cx - span / 2 - 0.5, g + ph - 1.4, cz - 0.25, cx + span / 2 + 0.5, g + ph - 1.0, cz + 0.25, 'beam', COLORS.darkRed));
    buildings.push({ type: 'gate', cx, cz, w: span + 2, d: 1.6, h: ph, base: g, roof: COLORS.green, tiers: 1, openings: [] });
  }

  function addLowWall(x0, z0, x1, z1, h = 2.2) {
    const g = Math.max(maxHeight(x0, z0, x1, z1), TOWN_H);
    boxes.push(box(x0, g - 2, z0, x1, g + h, z1, 'lowwall', 0xe9e0cf));
    boxes.push(box(x0 - 0.15, g + h, z0 - 0.15, x1 + 0.15, g + h + 0.25, z1 + 0.15, 'walltop', COLORS.green));
  }

  // ---------- templo no fim da avenida ----------
  addGate(0, -108, 16);
  addShell(0, TEMPLE_Z, 26, 16, 7, 's', { type: 'temple', wall: 0xf3e9d6, roof: COLORS.green, tiers: 2 });
  addPagoda(-28, -128, 8, 3);
  addPagoda(28, -128, 8, 3);
  addLowWall(-42, -112.3, -10, -111.7);
  addLowWall(10, -112.3, 42, -111.7);
  addLowWall(-42.3, -150, -41.7, -112.3);
  addLowWall(41.7, -150, 42.3, -112.3);
  addLowWall(-42.3, -150.6, 42.3, -150);
  for (const s of [-1, 1]) {
    for (const z of [-116, -124]) prop('stoneLantern', s * 10, z);
    prop('cherry', s * 36, -118, { s: 1.1 });
    prop('cherry', s * 34, -144, { s: 1.0 });
    prop('bamboo', s * 18, -146, { n: 9 });
  }
  occupy(-42, -112, 42, -108); // pátio frontal livre de lixo aleatório

  // ---------- quarteirões ----------
  function intervals(rs) {
    const sorted = rs.slice().sort((a, b) => a.c - b.c);
    const out = [];
    let cur = -E;
    for (const r of sorted) {
      out.push([cur, r.c - r.hw - SIDEWALK]);
      cur = r.c + r.hw + SIDEWALK;
    }
    out.push([cur, E]);
    return out;
  }
  const XI = intervals(ROADS_NS);
  const ZI = intervals(ROADS_EW);

  function fillShops(bx0, bz0, bx1, bz1) {
    const mx = (bx0 + bx1) / 2;
    const mz = (bz0 + bz1) / 2;
    for (const [li, lj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const lx0 = li ? mx : bx0, lx1 = li ? bx1 : mx;
      const lz0 = lj ? mz : bz0, lz1 = lj ? bz1 : mz;
      const lw = lx1 - lx0, ld = lz1 - lz0;
      if (rng() < 0.18) {
        // pátio com árvores e caixotes
        prop(rng() < 0.5 ? 'cherry' : 'bamboo', (lx0 + lx1) / 2, (lz0 + lz1) / 2, { n: 7, s: 0.9 });
        continue;
      }
      const w = Math.round(lw - rr(4, 7));
      const d = Math.round(ld - rr(4, 7));
      // porta virada para a rua (borda do quarteirão que não é a borda da cidade)
      const xs = li ? 'e' : 'w';
      const zs = lj ? 's' : 'n';
      const xEdge = li ? bx1 : bx0;
      const zEdge = lj ? bz1 : bz0;
      const xOk = Math.abs(Math.abs(xEdge) - E) > 1;
      const zOk = Math.abs(Math.abs(zEdge) - E) > 1;
      let door = xOk && (!zOk || rng() < 0.5) ? xs : zs;
      if (!xOk && !zOk) door = xs;
      const cx = door === xs ? (li ? lx1 - w / 2 - 1.5 : lx0 + w / 2 + 1.5) : (lx0 + lx1) / 2;
      const cz = door === zs ? (lj ? lz1 - d / 2 - 1.5 : lz0 + d / 2 + 1.5) : (lz0 + lz1) / 2;
      const h = rng() < 0.55 ? rr(6.2, 7.5) : rr(4, 4.8);
      // estilos variados: loja oriental, prédio moderno, casa de madeira
      const roll = rng();
      if (roll < 0.5) addShell(cx, cz, w, d, h, door);
      else if (roll < 0.8) addShell(cx, cz, w, d, rr(6.5, 7.8), door, { type: 'modern', wall: pick([0xe8e8e4, 0xd9dde2, 0xf2e3c9, 0xc9d8d2, 0xe6cfc4]) });
      else addShell(cx, cz, w, d, rr(4, 4.6), door, { type: 'wood', wall: pick([0x9a6a43, 0x8a5c39, 0xa9784e]), roof: pick([COLORS.terracotta, 0x4a4f57]) });
    }
    // becos: caixotes e barris
    for (let k = 0; k < 6; k++) {
      const x = rr(bx0 + 1, bx1 - 1);
      const z = rr(bz0 + 1, bz1 - 1);
      if (!isFree(x, z, 1.2)) continue;
      if (rng() < 0.5) {
        const s = 1.2;
        const g = height(x, z);
        boxes.push(box(x - s / 2, g - 0.5, z - s / 2, x + s / 2, g + s, z + s / 2, 'crate', COLORS.crate));
        if (rng() < 0.35) boxes.push(box(x - s / 2 + 0.1, g + s, z - s / 2 + 0.1, x + s / 2 - 0.1, g + 2 * s - 0.2, z + s / 2 - 0.1, 'crate', 0xa06a30));
        occupy(x - s / 2, z - s / 2, x + s / 2, z + s / 2);
      } else {
        addBarrel(x, z);
      }
    }
  }

  function addBarrel(x, z) {
    const g = height(x, z);
    boxes.push(box(x - 0.35, g - 0.3, z - 0.35, x + 0.35, g + 1.0, z + 0.35, 'barrel', 0x3b6fb6, false));
    prop('barrel', x, z, { c: pick([0x3b6fb6, 0xc8322b, 0x4a8a3c]) });
    occupy(x - 0.35, z - 0.35, x + 0.35, z + 0.35);
  }

  function addCar(x, z, alongZ) {
    const g = Math.max(height(x, z), TOWN_H);
    const L = 4.3, W = 1.9;
    const hx = alongZ ? W / 2 : L / 2;
    const hz = alongZ ? L / 2 : W / 2;
    boxes.push(box(x - hx, g - 0.3, z - hz, x + hx, g + 1.0, z + hz, 'car', 0, false));
    boxes.push(box(x - hx * (alongZ ? 0.9 : 0.55), g + 1.0, z - hz * (alongZ ? 0.55 : 0.9), x + hx * (alongZ ? 0.9 : 0.55), g + 1.55, z + hz * (alongZ ? 0.55 : 0.9), 'car', 0, false));
    prop('car', x, z, { y: g, r: alongZ ? 0 : Math.PI / 2, c: pick(COLORS.carColors) });
    occupy(x - hx, z - hz, x + hx, z + hz);
  }

  function addBench(x, z, r) {
    const g = height(x, z);
    const alongX = Math.abs(Math.sin(r)) < 0.5;
    const hx = alongX ? 0.9 : 0.3, hz = alongX ? 0.3 : 0.9;
    boxes.push(box(x - hx, g - 0.2, z - hz, x + hx, g + 0.5, z + hz, 'bench', 0, false));
    prop('bench', x, z, { r });
  }

  for (let i = 0; i < XI.length; i++) {
    for (let j = 0; j < ZI.length; j++) {
      const [bx0, bx1] = XI[i];
      const [bz0, bz1] = ZI[j];
      if (j === 0 && (i === 1 || i === 2)) {
        // pavilhões dos dois lados da avenida (como no print)
        const front = i === 1 ? 'e' : 'w';
        const px = i === 1 ? bx1 - 7.5 : bx0 + 7.5;
        for (const pz of [bz0 + 10, bz1 - 10]) addPavilion(px, pz, 11, 15, front);
        const gx = i === 1 ? bx0 + 9 : bx1 - 9;
        prop('bamboo', gx, (bz0 + bz1) / 2, { n: 14 });
        prop('cherry', gx, bz0 + 6, { s: 1.1 });
        prop('cherry', gx, bz1 - 6, { s: 1.1 });
        occupy(gx - 3, (bz0 + bz1) / 2 - 3, gx + 3, (bz0 + bz1) / 2 + 3);
      } else if (i === 2 && j === 2) {
        // parque com lago
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          const rad = POND.r + 6 + rng() * 2;
          const x = POND.x + Math.cos(a) * rad;
          const z = POND.z + Math.sin(a) * rad;
          if (x < bx0 + 2 || x > bx1 - 2 || z < bz0 + 2 || z > bz1 - 2) continue;
          if (k % 3 === 0) addBench(x, z, a + Math.PI / 2);
          else prop('cherry', x, z, { s: rr(0.9, 1.2) });
        }
        prop('bamboo', bx0 + 4, bz1 - 4, { n: 10 });
        occupy(POND.x - POND.r, POND.z - POND.r, POND.x + POND.r, POND.z + POND.r);
      } else if (i === 0 && j === 3) {
        // estacionamento
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 6; c++) {
            if (rng() < 0.35) continue;
            addCar(bx0 + 5 + c * 5.5, bz0 + 7 + r * 11, true);
          }
        }
      } else if (rng() < 0.12) {
        // jardim de bambu e pedras
        prop('bamboo', (bx0 + bx1) / 2, (bz0 + bz1) / 2, { n: 18 });
        for (let k = 0; k < 4; k++) addRock(rr(bx0 + 3, bx1 - 3), rr(bz0 + 3, bz1 - 3), rr(0.8, 1.6));
        addBench(bx0 + 4, bz0 + 4, 0);
      } else {
        fillShops(bx0, bz0, bx1, bz1);
      }
    }
  }

  function addRock(x, z, s) {
    if (!isFree(x, z, s)) return;
    const g = height(x, z);
    boxes.push(box(x - s * 0.8, g - 1, z - s * 0.8, x + s * 0.8, g + s * 1.1, z + s * 0.8, 'rock', COLORS.stone, false));
    prop('rock', x, z, { s, r: rng() * 6 });
    occupy(x - s, z - s, x + s, z + s);
  }

  // ---------- móveis urbanos ----------
  for (const r of roads) {
    const step = r.main ? 12 : 22;
    for (let a = r.a0 + 6; a < r.a1 - 3; a += step) {
      // não colocar no meio de cruzamentos
      const crossing = roads.some((o) => o.axis !== r.axis && Math.abs(a - o.c) < o.hw + SIDEWALK + 1);
      if (crossing) continue;
      for (const s of [-1, 1]) {
        const off = r.c + s * (r.hw + SIDEWALK - 0.6);
        const x = r.axis === 'z' ? off : a;
        const z = r.axis === 'z' ? a : off;
        if (!isFree(x, z, 0.5)) continue;
        const type = r.main ? 'lantern' : 'lamp';
        const g = CURB;
        boxes.push(box(x - 0.12, g - 1, z - 0.12, x + 0.12, g + (r.main ? 4.2 : 5), z + 0.12, 'pole', 0, false));
        prop(type, x, z, { y: g, r: r.axis === 'z' ? (s < 0 ? -Math.PI / 2 : Math.PI / 2) : (s < 0 ? 0 : Math.PI) });
        // vasos de bambu entre as lanternas da avenida
        if (r.main && r.axis === 'z') {
          const pz = a + step / 2;
          if (pz < r.a1 - 3 && isFree(x, pz, 0.8) && !roads.some((o) => o.axis !== r.axis && Math.abs(pz - o.c) < o.hw + SIDEWALK + 1)) {
            boxes.push(box(x - 0.6, g - 0.5, pz - 0.6, x + 0.6, g + 0.55, pz + 0.6, 'planter', COLORS.darkStone));
            prop('bamboo', x, pz, { y: g + 0.55, n: 5, small: true });
            occupy(x - 0.6, pz - 0.6, x + 0.6, pz + 0.6);
          }
        }
      }
    }
  }
  // carros estacionados nas ruas
  let cars = 0;
  for (let k = 0; k < 400 && cars < 16; k++) {
    const r = pick(roads.filter((o) => !o.main || rng() < 0.4));
    const a = rr(r.a0 + 8, r.a1 - 8);
    if (roads.some((o) => o.axis !== r.axis && Math.abs(a - o.c) < o.hw + SIDEWALK + 4)) continue;
    const s = rng() < 0.5 ? -1 : 1;
    const off = r.c + s * (r.hw - 1.3);
    const x = r.axis === 'z' ? off : a;
    const z = r.axis === 'z' ? a : off;
    if (!isFree(x, z, 3)) continue;
    addCar(x, z, r.axis === 'z');
    cars++;
  }

  // ---------- pagode no morro e casas rurais ----------
  addPagoda(PAGODA_HILL.x, PAGODA_HILL.z, 9, 4);
  let houses = 0;
  for (let k = 0; k < 3000 && houses < 12; k++) {
    const cx = rr(-HALF * 0.72, HALF * 0.72);
    const cz = rr(-HALF * 0.72, HALF * 0.72);
    if (townDistance(cx, cz) < 30) continue;
    const w = Math.round(rr(7, 10));
    const d = Math.round(rr(7, 10));
    const lo = minHeight(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2);
    const hi = maxHeight(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2);
    if (lo < WATER_LEVEL + 1.5 || hi - lo > 0.6) continue;
    if (!areaFree(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 10)) continue;
    addShell(cx, cz, w, d, rr(3.8, 4.5), pick(['n', 's', 'e', 'w']), { type: 'wood', wall: pick([0x9a6a43, 0x8a5c39, 0xa9784e]), roof: pick([COLORS.terracotta, 0x4a4f57]) });
    houses++;
  }

  // ---------- natureza fora da cidade ----------
  for (let k = 0; k < 6000 && props.filter((p) => p.t === 'pine').length < 260; k++) {
    const x = rr(-HALF * 0.85, HALF * 0.85);
    const z = rr(-HALF * 0.85, HALF * 0.85);
    if (townDistance(x, z) < 12) continue;
    const g = height(x, z);
    if (g < WATER_LEVEL + 1.5) continue;
    if (!isFree(x, z, 2.5)) continue;
    const roll = rng();
    const t = g > 9 || roll < 0.6 ? 'pine' : roll < 0.8 ? 'cherry' : 'bambooR';
    if (t === 'bambooR') {
      prop('bamboo', x, z, { n: 10 + Math.floor(rng() * 8) });
      occupy(x - 2, z - 2, x + 2, z + 2);
      continue;
    }
    const s = rr(0.85, 1.35);
    boxes.push(box(x - 0.25 * s, g - 1, z - 0.25 * s, x + 0.25 * s, g + 4 * s, z + 0.25 * s, 'trunk', 0, false));
    prop(t, x, z, { s, trunk: true });
    occupy(x - 0.4, z - 0.4, x + 0.4, z + 0.4);
  }
  for (let k = 0; k < 200; k++) {
    const x = rr(-HALF * 0.85, HALF * 0.85);
    const z = rr(-HALF * 0.85, HALF * 0.85);
    if (townDistance(x, z) < 10 || height(x, z) < WATER_LEVEL + 1) continue;
    addRock(x, z, rr(0.7, 2.2));
  }
  // árvores do parque / templo precisam de tronco sólido
  for (const p of props) {
    if (p.t === 'cherry' && !p.trunk) {
      p.trunk = true;
      const s = p.s;
      boxes.push(box(p.x - 0.25 * s, p.y - 1, p.z - 0.25 * s, p.x + 0.25 * s, p.y + 3 * s, p.z + 0.25 * s, 'trunk', 0, false));
      foot.push({ x0: p.x - 0.4, z0: p.z - 0.4, x1: p.x + 0.4, z1: p.z + 0.4 });
    }
  }

  // ---------- grade espacial ----------
  const CELL = 12;
  const CELLS = Math.ceil(WORLD_SIZE / CELL);
  const grid = new Array(CELLS * CELLS);
  for (let i = 0; i < grid.length; i++) grid[i] = [];
  const cellOf = (v) => Math.min(CELLS - 1, Math.max(0, Math.floor((v + HALF) / CELL)));
  boxes.forEach((b, idx) => {
    for (let cz = cellOf(b.min[2]); cz <= cellOf(b.max[2]); cz++) {
      for (let cx = cellOf(b.min[0]); cx <= cellOf(b.max[0]); cx++) grid[cz * CELLS + cx].push(idx);
    }
  });
  const stamp = new Uint32Array(boxes.length);
  let stampId = 0;
  function queryBoxes(minX, minZ, maxX, maxZ, out = []) {
    out.length = 0;
    stampId++;
    for (let cz = cellOf(minZ); cz <= cellOf(maxZ); cz++) {
      for (let cx = cellOf(minX); cx <= cellOf(maxX); cx++) {
        for (const idx of grid[cz * CELLS + cx]) {
          if (stamp[idx] !== stampId) {
            stamp[idx] = stampId;
            out.push(boxes[idx]);
          }
        }
      }
    }
    for (const b of dyn.values()) {
      if (b.max[0] >= minX && b.min[0] <= maxX && b.max[2] >= minZ && b.min[2] <= maxZ) out.push(b);
    }
    return out;
  }
  // caixas dinâmicas (paredes de gelo)
  const dyn = new Map();
  const addDyn = (id, b) => dyn.set(id, b);
  const removeDyn = (id) => dyn.delete(id);

  // ---------- spawns ----------
  const spawns = [];
  const srng = mulberry32(seed ^ 0x51ed270b);
  function standY(x, z) {
    let g = height(x, z);
    const near = queryBoxes(x - 1, z - 1, x + 1, z + 1);
    for (const b of near) {
      const over = x + PLAYER.radius > b.min[0] && x - PLAYER.radius < b.max[0] && z + PLAYER.radius > b.min[2] && z - PLAYER.radius < b.max[2];
      if (!over) continue;
      if (b.max[1] - g > PLAYER.step) return null; // obstáculo alto
      g = Math.max(g, b.max[1]);
    }
    return g;
  }
  for (let tries = 0; tries < 30000 && spawns.length < 70; tries++) {
    const inTown = spawns.length < 45;
    const x = inTown ? (srng() - 0.5) * 2 * (E - 3) : (srng() - 0.5) * HALF * 1.5;
    const z = inTown ? (srng() - 0.5) * 2 * (E - 3) : (srng() - 0.5) * HALF * 1.5;
    if (!inTown && townDistance(x, z) < 20) continue;
    if (height(x, z) < WATER_LEVEL + 0.8) continue;
    if (!isFree(x, z, 1.2)) continue;
    let ok = true;
    for (const dx of [-0.9, 0, 0.9]) for (const dz of [-0.9, 0, 0.9]) if (standY(x + dx, z + dz) === null) ok = false;
    if (!ok) continue;
    spawns.push({ x, y: standY(x, z) + 0.02, z });
  }

  // ---------- vagas de veículos dirigíveis (na rua, junto ao meio-fio) ----------
  const vehicleSpots = [];
  const vrng = mulberry32(seed ^ 0x2545f491);
  for (let k = 0; k < 2000 && vehicleSpots.length < 14; k++) {
    const r = roads[Math.floor(vrng() * roads.length)];
    const a = r.a0 + 10 + vrng() * (r.a1 - r.a0 - 20);
    if (roads.some((o) => o.axis !== r.axis && Math.abs(a - o.c) < o.hw + SIDEWALK + 5)) continue;
    const s = vrng() < 0.5 ? -1 : 1;
    const off = r.c + s * (r.hw - 2.6);
    const x = r.axis === 'z' ? off : a;
    const z = r.axis === 'z' ? a : off;
    if (!isFree(x, z, 3)) continue;
    if (vehicleSpots.some((v) => Math.hypot(v.x - x, v.z - z) < 8)) continue;
    const yaw = r.axis === 'z' ? (s < 0 ? 0 : Math.PI) : (s < 0 ? Math.PI / 2 : -Math.PI / 2);
    vehicleSpots.push({ type: vehicleSpots.length % 2 ? 'moto' : 'car', x, y: height(x, z), z, yaw });
  }

  // ---------- loot (dentro das casas e espalhado) ----------
  const lootSpots = [];
  const lrng = mulberry32(seed ^ 0x6b43a9b5);
  const LOOT_TABLE = ['ar', 'smg', 'shotgun', 'sniper', 'medkit', 'medkit', 'armor', 'ice', 'ar', 'smg', 'shotgun', 'medkit', 'revolver', 'dmr', 'revolver'];
  const pickLoot = () => LOOT_TABLE[Math.floor(lrng() * LOOT_TABLE.length)];
  for (const b of buildings) {
    if (!['shop', 'modern', 'wood', 'temple'].includes(b.type)) continue;
    const n = b.type === 'temple' ? 4 : 1 + Math.floor(lrng() * 2);
    for (let k = 0; k < n; k++) {
      const x = b.cx + (lrng() - 0.5) * (b.w - 2.5);
      const z = b.cz + (lrng() - 0.5) * (b.d - 2.5);
      lootSpots.push({ type: pickLoot(), x, y: b.base + 0.05, z });
    }
  }
  for (const s of spawns) {
    if (lrng() < 0.45) lootSpots.push({ type: pickLoot(), x: s.x + 1.5, y: s.y, z: s.z });
  }

  return { seed, heights, height, boxes, buildings, props, roads, spawns, queryBoxes, foot, addDyn, removeDyn, vehicleSpots, lootSpots };
}

export const VEHICLES = {
  car: { name: 'Carro', maxSpeed: 24, accel: 12, radius: 1.0, height: 1.5, step: 0.6, seats: 1 },
  moto: { name: 'Moto', maxSpeed: 28, accel: 16, radius: 0.55, height: 1.5, step: 0.6, seats: 1 },
};

export const ICE = { width: 4.2, thick: 0.5, height: 2.7, hp: 350, life: 20000, charges: 3, dist: 2.2 };

// Caixa da parede de gelo na frente do jogador (alinhada ao eixo mais próximo)
export function iceWallBox(world, x, y, z, yaw) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const alongX = Math.abs(fz) >= Math.abs(fx); // olhando para ±z → parede ao longo de x
  const cx = x + fx * ICE.dist;
  const cz = z + fz * ICE.dist;
  const g = Math.max(world.height(cx, cz), y - 0.5);
  const hw = alongX ? ICE.width / 2 : ICE.thick / 2;
  const hd = alongX ? ICE.thick / 2 : ICE.width / 2;
  return { min: [cx - hw, g - 0.3, cz - hd], max: [cx + hw, g + ICE.height, cz + hd], kind: 'ice', color: 0xbfeaff, vis: false };
}

// ---------- física do personagem ----------
function overlapXZ(s, b, R) {
  return s.x + R > b.min[0] && s.x - R < b.max[0] && s.z + R > b.min[2] && s.z - R < b.max[2];
}

const _near = [];
export function moveCharacter(world, s, dt, dims = PLAYER) {
  const R = dims.radius;
  const H = dims.height;
  const STEP = dims.step;
  const wasGround = s.onGround;
  const dist = Math.hypot(s.vx, s.vy, s.vz) * dt;
  const n = Math.min(40, Math.max(1, Math.ceil(dist / 0.2)));
  const h = dt / n;
  const pad = R + dist + 1;
  const near = world.queryBoxes(s.x - pad, s.z - pad, s.x + pad, s.z + pad, _near);
  s.onGround = false;

  for (let i = 0; i < n; i++) {
    s.x += s.vx * h;
    for (const b of near) {
      if (!overlapXZ(s, b, R)) continue;
      if (!(s.y < b.max[1] && s.y + H > b.min[1])) continue;
      if (b.max[1] - s.y <= STEP) continue;
      if (s.vx > 0) s.x = b.min[0] - R - 1e-4;
      else if (s.vx < 0) s.x = b.max[0] + R + 1e-4;
      else s.x = s.x < (b.min[0] + b.max[0]) / 2 ? b.min[0] - R - 1e-4 : b.max[0] + R + 1e-4;
      s.vx = 0;
    }
    s.z += s.vz * h;
    for (const b of near) {
      if (!overlapXZ(s, b, R)) continue;
      if (!(s.y < b.max[1] && s.y + H > b.min[1])) continue;
      if (b.max[1] - s.y <= STEP) continue;
      if (s.vz > 0) s.z = b.min[2] - R - 1e-4;
      else if (s.vz < 0) s.z = b.max[2] + R + 1e-4;
      else s.z = s.z < (b.min[2] + b.max[2]) / 2 ? b.min[2] - R - 1e-4 : b.max[2] + R + 1e-4;
      s.vz = 0;
    }
    const lim = HALF - 2;
    if (s.x < -lim) { s.x = -lim; s.vx = 0; }
    if (s.x > lim) { s.x = lim; s.vx = 0; }
    if (s.z < -lim) { s.z = -lim; s.vz = 0; }
    if (s.z > lim) { s.z = lim; s.vz = 0; }

    const prevY = s.y;
    s.y += s.vy * h;
    if (s.vy > 0) {
      for (const b of near) {
        if (!overlapXZ(s, b, R)) continue;
        if (b.min[1] >= prevY + H - 0.01 && b.min[1] < s.y + H) {
          s.y = b.min[1] - H;
          s.vy = 0;
        }
      }
    }
    const fall = Math.max(0, prevY - s.y);
    let ground = world.height(s.x, s.z);
    for (const b of near) {
      if (!overlapXZ(s, b, R)) continue;
      const top = b.max[1];
      if (top > ground && top <= s.y + STEP + fall) ground = top;
    }
    if (s.y <= ground) {
      s.y = ground;
      if (s.vy < 0) s.vy = 0;
      s.onGround = true;
    } else if ((wasGround || s.onGround) && s.vy <= 0 && s.y - ground < 0.35) {
      s.y = ground;
      s.vy = 0;
      s.onGround = true;
    }
  }
  return s;
}

// ---------- raycast ----------
export function rayAABB(o, d, min, max, maxDist) {
  let tmin = 0;
  let tmax = maxDist;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (o[k] < min[k] || o[k] > max[k]) return Infinity;
    } else {
      const inv = 1 / d[k];
      let t1 = (min[k] - o[k]) * inv;
      let t2 = (max[k] - o[k]) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin;
}

const _rayList = [];
export function raycastWorld(world, o, d, maxDist) {
  let best = maxDist;
  let hitKind = null;
  let hitBox = null;
  const ex = o[0] + d[0] * maxDist;
  const ez = o[2] + d[2] * maxDist;
  const list = world.queryBoxes(Math.min(o[0], ex), Math.min(o[2], ez), Math.max(o[0], ex), Math.max(o[2], ez), _rayList);
  for (const b of list) {
    const t = rayAABB(o, d, b.min, b.max, best);
    if (t < best) {
      best = t;
      hitKind = b.kind;
      hitBox = b;
    }
  }
  const stepLen = 0.5;
  let prevT = 0;
  for (let t = stepLen; t <= best + stepLen; t += stepLen) {
    const tt = Math.min(t, best);
    const y = o[1] + d[1] * tt;
    if (y < world.height(o[0] + d[0] * tt, o[2] + d[2] * tt)) {
      let lo = prevT;
      let hi = tt;
      for (let k = 0; k < 12; k++) {
        const mid = (lo + hi) / 2;
        if (o[1] + d[1] * mid < world.height(o[0] + d[0] * mid, o[2] + d[2] * mid)) hi = mid;
        else lo = mid;
      }
      if (hi < best) {
        best = hi;
        hitKind = 'terrain';
      }
      break;
    }
    prevT = tt;
    if (tt >= best) break;
  }
  if (hitKind === 'terrain') hitBox = null;
  return { dist: best, kind: hitKind, box: hitBox };
}

// ---------- granada ----------
const _nadeList = [];
export const NADE = { gravity: 20, fuse: 2500, radius: 7, damage: 110, speed: 19, r: 0.12 };

// Avança a granada n (x,y,z,vx,vy,vz) por dt com quiques.
export function stepNade(world, n, dt) {
  const steps = Math.max(1, Math.ceil((Math.hypot(n.vx, n.vy, n.vz) * dt) / 0.15));
  const h = dt / steps;
  const R = NADE.r;
  for (let i = 0; i < steps; i++) {
    n.vy -= NADE.gravity * h;
    for (const k of ['x', 'y', 'z']) {
      const vk = 'v' + k;
      const prev = n[k];
      n[k] += n[vk] * h;
      const near = world.queryBoxes(n.x - 1, n.z - 1, n.x + 1, n.z + 1, _nadeList);
      let hitBox = false;
      for (const b of near) {
        if (n.x + R > b.min[0] && n.x - R < b.max[0] && n.y + R > b.min[1] && n.y - R < b.max[1] && n.z + R > b.min[2] && n.z - R < b.max[2]) hitBox = true;
      }
      if (hitBox) n[k] = prev; // volta para fora da caixa
      let hitGround = false;
      const g = world.height(n.x, n.z) + R;
      if (n.y < g) {
        n.y = g;
        hitGround = k === 'y';
      }
      if (hitBox || hitGround) {
        n[vk] = -n[vk] * 0.35;
        n.vx *= 0.75;
        n.vz *= 0.75;
      }
    }
  }
  return n;
}

// ---------- direção ----------
export function dirFromAngles(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

export function anglesTo(dx, dy, dz) {
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return { yaw, pitch };
}

// Hitboxes de um humano (pos = pés)
export function hitboxes(x, y, z) {
  return {
    body: { min: [x - 0.32, y, z - 0.32], max: [x + 0.32, y + 1.48, z + 0.32] },
    head: { min: [x - 0.19, y + 1.48, z - 0.19], max: [x + 0.19, y + 1.86, z + 0.19] },
  };
}
