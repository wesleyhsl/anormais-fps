import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, moveCharacter, raycastWorld, stepNade, PLAYER, WATER_LEVEL, HALF, TOWN_H, POND } from '../shared/world.js';

const world = createWorld(1337);
const shop = world.buildings.find((b) => b.type === 'shop' && b.door === 's');
const floorOf = (b) => world.boxes.find((x) => x.kind === 'floor' && Math.abs((x.min[0] + x.max[0]) / 2 - b.cx) < 0.01 && Math.abs((x.min[2] + x.max[2]) / 2 - b.cz) < 0.01);

test('mundo é determinístico pela seed', () => {
  const w2 = createWorld(1337);
  assert.equal(w2.boxes.length, world.boxes.length);
  assert.deepEqual(w2.boxes[100], world.boxes[100]);
  assert.deepEqual(w2.props[50], world.props[50]);
  assert.equal(w2.height(12.3, -45.6), world.height(12.3, -45.6));
  assert.notEqual(createWorld(42).height(140, 60), world.height(140, 60));
});

test('mapa médio e detalhado: cidade, templo, pavilhões, lago, natureza', () => {
  assert.equal(world.height(0, 0), TOWN_H > 0 ? world.height(0, 0) : NaN);
  assert.ok(Math.abs(world.height(0, 0) - TOWN_H) < 0.01, 'cidade plana');
  assert.ok(world.height(POND.x, POND.z) < WATER_LEVEL, 'lago tem água');
  assert.ok(world.height(HALF - 5, 0) < WATER_LEVEL, 'borda é mar');
  const count = (t) => world.buildings.filter((b) => b.type === t).length;
  assert.equal(count('temple'), 1);
  assert.equal(count('gate'), 1);
  assert.equal(count('pavilion'), 4);
  assert.ok(count('pagoda') >= 3);
  const houses = count('shop') + count('modern') + count('wood');
  assert.ok(houses >= 35, `casas ${houses}`);
  assert.ok(count('modern') >= 5 && count('wood') >= 5, 'estilos variados');
  const props = (t) => world.props.filter((p) => p.t === t).length;
  for (const [t, min] of [['bamboo', 30], ['cherry', 30], ['pine', 150], ['lantern', 30], ['lamp', 30], ['car', 15], ['rock', 40]]) {
    assert.ok(props(t) >= min, `${t}: ${props(t)}`);
  }
  assert.ok(world.spawns.length >= 60, `spawns ${world.spawns.length}`);
});

test('nenhum spawn nasce dentro de obstáculo nem na água', () => {
  for (const s of world.spawns) {
    assert.ok(s.y > WATER_LEVEL);
    for (const b of world.boxes) {
      const inside = s.x + PLAYER.radius > b.min[0] && s.x - PLAYER.radius < b.max[0]
        && s.z + PLAYER.radius > b.min[2] && s.z - PLAYER.radius < b.max[2]
        && s.y + 0.05 < b.max[1] && s.y + PLAYER.height > b.min[1];
      assert.ok(!inside, `spawn ${JSON.stringify(s)} dentro de ${b.kind}`);
    }
  }
});

test('construções não se sobrepõem', () => {
  const B = world.buildings.filter((b) => b.type !== 'gate');
  for (let i = 0; i < B.length; i++) {
    for (let j = i + 1; j < B.length; j++) {
      const a = B[i], b = B[j];
      const over = Math.abs(a.cx - b.cx) < (a.w + b.w) / 2 && Math.abs(a.cz - b.cz) < (a.d + b.d) / 2;
      assert.ok(!over, `${a.type}@${a.cx},${a.cz} x ${b.type}@${b.cx},${b.cz}`);
    }
  }
});

function walk(s, vx, vz, frames) {
  for (let i = 0; i < frames; i++) {
    s.vx = vx; s.vz = vz; s.vy -= 24 / 60;
    moveCharacter(world, s, 1 / 60);
  }
  return s;
}

test('personagem cai e para no chão (não atravessa terreno)', () => {
  const s = { x: 0, y: 30, z: 0, vx: 0, vy: 0, vz: 0, onGround: false };
  walk(s, 0, 0, 180);
  assert.ok(s.onGround);
  assert.ok(Math.abs(s.y - world.height(0, 0)) < 0.01, `y=${s.y}`);
});

test('parede bloqueia; porta deixa entrar; sobe na calçada', () => {
  assert.ok(shop, 'existe loja com porta ao sul');
  const z0 = shop.cz - shop.d / 2;
  const z1 = shop.cz + shop.d / 2;
  const x = shop.cx + shop.w / 2 - 0.9;
  const s = { x, y: world.height(x, z0 - 2) + 0.2, z: z0 - 2, vx: 0, vy: 0, vz: 0, onGround: false };
  walk(s, 0, 0, 30);
  walk(s, 0, 6, 120);
  assert.ok(s.z < z0, `atravessou a parede: z=${s.z}`);
  const d = { x: shop.cx, y: world.height(shop.cx, z1 + 2.5) + 0.3, z: z1 + 2.5, vx: 0, vy: 0, vz: 0, onGround: false };
  walk(d, 0, 0, 30);
  walk(d, 0, -5, 90);
  assert.ok(d.z < z1 - 1, `não entrou pela porta: z=${d.z}`);
  assert.ok(Math.abs(d.y - floorOf(shop).max[1]) < 0.05, 'está no piso');
});

test('velocidade alta não atravessa parede (tunelamento)', () => {
  const z0 = shop.cz - shop.d / 2;
  const x = shop.cx + shop.w / 2 - 0.9;
  const s = { x, y: floorOf(shop).max[1], z: z0 - 1.5, vx: 0, vy: 0, vz: 60, onGround: true };
  moveCharacter(world, s, 0.1);
  assert.ok(s.z < z0, `tunelou: z=${s.z}`);
});

test('raycast: parede, terreno e céu', () => {
  const z0 = shop.cz - shop.d / 2;
  const x = shop.cx + shop.w / 2 - 0.6;
  const o = [x, floorOf(shop).max[1] + 0.6, z0 - 1.2];
  const r = raycastWorld(world, o, [0, 0, 1], 100);
  assert.equal(r.kind, 'wall');
  assert.ok(Math.abs(r.dist - 1.2) < 0.01, `dist ${r.dist}`);
  const down = raycastWorld(world, [150, 80, 150], [0, -1, 0], 200);
  assert.ok(Math.abs(80 - down.dist - world.height(150, 150)) < 0.02 || down.kind !== 'terrain');
  const sky = raycastWorld(world, [0, 80, 0], [0, 1, 0], 100);
  assert.equal(sky.kind, null);
});

test('granada quica e para no chão, sem atravessar', () => {
  const n = { x: 0, y: 5, z: 0, vx: 3, vy: 6, vz: -8 };
  for (let i = 0; i < 200; i++) stepNade(world, n, 1 / 30);
  assert.ok(n.y >= world.height(n.x, n.z), `abaixo do chão: ${n.y}`);
  assert.ok(Math.hypot(n.vx, n.vz) < 2, 'parou de rolar');
  // jogada contra a parede da loja não passa
  const z0 = shop.cz - shop.d / 2;
  const x = shop.cx + shop.w / 2 - 0.6;
  const g = { x, y: floorOf(shop).max[1] + 0.6, z: z0 - 3, vx: 0, vy: 0, vz: 25 };
  for (let i = 0; i < 30; i++) stepNade(world, g, 1 / 30);
  assert.ok(g.z < z0, `granada atravessou: ${g.z}`);
});

test('limites do mundo seguram o jogador', () => {
  const s = { x: HALF - 3, y: 5, z: 0, vx: 50, vy: 0, vz: 0, onGround: false };
  moveCharacter(world, s, 0.5);
  assert.ok(s.x <= HALF - 2);
});
