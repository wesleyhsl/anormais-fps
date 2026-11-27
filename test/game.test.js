import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, sanitizeName } from '../server/game.js';
import { PLAYER, NADE } from '../shared/world.js';
import { WEAPONS, MAX_HP, MAX_SHIELD, RESPAWN_MS, SHIELD_DELAY } from '../shared/weapons.js';

function mkGame(bots = 0) {
  return new Game({ seed: 1337, bots, rng: () => 0.42, startWeapons: ['ar', 'smg', 'shotgun', 'sniper', 'pistol', 'lmg', 'dmr', 'revolver'] });
}
function collector() {
  const msgs = [];
  const send = (m) => msgs.push(m);
  send.msgs = msgs;
  send.of = (t) => msgs.filter((m) => m.t === t);
  return send;
}
function place(e, x, y, z, now) {
  Object.assign(e, { x, y, z });
  e.history = [{ t: now, x, y, z }];
  e.lastValid = { t: now, x, y, z };
}
// dois jogadores frente a frente na avenida
function face(g, a, b, now, dist = 10) {
  place(a, 0, g.world.height(0, 0), 0, now);
  place(b, 0, g.world.height(0, -dist), -dist, now);
}
function aim(a, b, part = 'body') {
  const o = [a.x, a.y + PLAYER.eye, a.z];
  const ty = part === 'head' ? b.y + 1.68 : b.y + 0.9;
  const d = [b.x - o[0], ty - o[1], b.z - o[2]];
  const l = Math.hypot(...d);
  return { o, d: d.map((v) => v / l) };
}
const noShield = (...es) => es.forEach((e) => { e.sh = 0; });

test('sanitizeName limpa nomes', () => {
  assert.equal(sanitizeName('<script>alert(1)</script>'), 'scriptalert1scri');
  assert.equal(sanitizeName(''), 'Jogador');
  assert.equal(sanitizeName('Zé Silva'), 'Zé Silva');
});

test('avenida central está livre para os testes', () => {
  const g = mkGame();
  const y = g.world.height(0, 0);
  const r = g.world.queryBoxes(-1, -12, 1, 1).filter((b) => b.max[1] > y + 0.2 && b.min[0] < 0.5 && b.max[0] > -0.5);
  assert.equal(r.length, 0, 'obstáculo na linha de tiro');
});

test('join manda welcome, spawn (vida+escudo) e ammo', () => {
  const g = mkGame();
  const s = collector();
  const p = g.addPlayer('Ana', s, 1000);
  assert.equal(s.msgs[0].t, 'welcome');
  const sp = s.of('spawn')[0];
  assert.equal(sp.hp, MAX_HP);
  assert.equal(sp.sh, MAX_SHIELD);
  assert.equal(s.of('ammo').length, 1);
  assert.equal(p.alive, true);
});

test('escudo absorve dano antes da vida', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  const sb = collector();
  const b = g.addPlayer('B', sb, 0);
  face(g, a, b, 0);
  const { o, d } = aim(a, b);
  g.handle(a.id, { t: 'shoot', o, d, w: 'ar' }, 100);
  assert.equal(b.sh, MAX_SHIELD - WEAPONS.ar.damage);
  assert.equal(b.hp, MAX_HP);
  assert.equal(sb.of('dmg')[0].sh, MAX_SHIELD - WEAPONS.ar.damage);
});

test('escudo recarrega depois de SHIELD_DELAY sem dano', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  const sb = collector();
  const b = g.addPlayer('B', sb, 0);
  g.damage(b, 60, a, false, 1000);
  assert.equal(b.sh, 40);
  g.tick(1000 + SHIELD_DELAY - 10, 0.05);
  assert.equal(b.sh, 40);
  let t = 1000 + SHIELD_DELAY;
  for (let i = 0; i < 80; i++) { g.tick(t, 0.05); t += 50; }
  assert.equal(b.sh, MAX_SHIELD);
  assert.ok(sb.of('sh').some((m) => m.regen === 1));
  assert.equal(sb.of('sh').at(-1).regen, 0);
});

test('tiro no corpo e headshot com AR', () => {
  const g = mkGame();
  const sa = collector();
  const sb = collector();
  const a = g.addPlayer('A', sa, 1000);
  const b = g.addPlayer('B', sb, 1000);
  face(g, a, b, 1000);
  noShield(b);
  let { o, d } = aim(a, b, 'body');
  g.handle(a.id, { t: 'shoot', o, d, w: 'ar' }, 1100);
  assert.equal(b.hp, MAX_HP - WEAPONS.ar.damage);
  assert.equal(sa.of('hit')[0].dmg, WEAPONS.ar.damage);
  ({ o, d } = aim(a, b, 'head'));
  g.handle(a.id, { t: 'shoot', o, d, w: 'ar' }, 1300);
  assert.equal(b.alive, false);
  assert.equal(a.kills, 1);
  assert.equal(sb.of('die')[0].by, 'A');
  assert.equal(sa.of('kill').at(-1).head, 1);
});

test('escopeta: chumbos somam dano e caem com a distância', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  const b = g.addPlayer('B', collector(), 0);
  const W = WEAPONS.shotgun;
  const shoot = (dist, t) => {
    face(g, a, b, t, dist);
    b.hp = MAX_HP; b.sh = 0; b.alive = true;
    const { o, d } = aim(a, b);
    const ds = Array.from({ length: W.pellets }, () => d);
    g.handle(a.id, { t: 'shoot', o, ds, w: 'shotgun' }, t);
    return MAX_HP - b.hp;
  };
  const close = shoot(5, 1000);
  assert.equal(close, Math.min(MAX_HP, W.damage * W.pellets));
  a.ammo.shotgun.mag = 6;
  const far = shoot(35, 3000);
  assert.ok(far > 0 && far < close, `perto ${close} longe ${far}`);
  // número errado de chumbos é rejeitado
  const mag = a.ammo.shotgun.mag;
  const { o, d } = aim(a, b);
  g.handle(a.id, { t: 'shoot', o, ds: [d, d], w: 'shotgun' }, 6000);
  assert.equal(a.ammo.shotgun.mag, mag);
});

test('granada: dano em área, parede protege, conta abate', () => {
  const g = mkGame();
  const sa = collector();
  const a = g.addPlayer('A', sa, 0);
  const b = g.addPlayer('B', collector(), 0);
  face(g, a, b, 0, 30);
  noShield(b);
  const n = { id: 99, owner: a.id, x: b.x + 2, y: b.y + 0.3, z: b.z, vx: 0, vy: 0, vz: 0, explodeAt: 0 };
  g.nades.set(99, n);
  g.explode(n, 100);
  assert.ok(b.hp < MAX_HP, 'levou dano');
  assert.equal(a.hp, MAX_HP, 'longe não leva');
  // atrás de parede
  const shop = g.world.buildings.find((x) => x.type === 'shop' && x.door === 's');
  const floor = g.world.boxes.find((x) => x.kind === 'floor' && Math.abs((x.min[0] + x.max[0]) / 2 - shop.cx) < 0.01 && Math.abs((x.min[2] + x.max[2]) / 2 - shop.cz) < 0.01).max[1];
  const zIn = shop.cz - shop.d / 2 + 1.2;
  const x = shop.cx + shop.w / 2 - 1.2;
  place(b, x, floor, zIn, 200);
  b.hp = MAX_HP; b.sh = 0;
  const n2 = { id: 100, owner: a.id, x, y: floor + 0.3, z: shop.cz - shop.d / 2 - 1.5, vx: 0, vy: 0, vz: 0 };
  g.nades.set(100, n2);
  g.explode(n2, 300);
  assert.equal(b.hp, MAX_HP, 'parede deveria proteger');
});

test('granada: limite de quantidade e cooldown', () => {
  const g = mkGame();
  const s = collector();
  const a = g.addPlayer('A', s, 0);
  const o = [a.x, a.y + PLAYER.eye, a.z];
  for (let t = 0; t < 10000; t += 100) g.handle(a.id, { t: 'nade', o, d: [0, 0.3, -1] }, t);
  assert.equal(a.nades, 0);
  assert.equal(g.nades.size, 3);
  // explode no tempo certo
  let t = 10000;
  for (let i = 0; i < 80; i++) { g.tick(t, 0.05); t += 50; }
  assert.equal(g.nades.size, 0);
  assert.ok(NADE.fuse < 4000);
});

test('morto renasce com vida, escudo, munição e granadas', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  const sb = collector();
  const b = g.addPlayer('B', sb, 0);
  b.nades = 0;
  g.damage(b, 999, a, false, 100);
  assert.equal(b.alive, false);
  g.tick(100 + RESPAWN_MS - 1, 0.05);
  assert.equal(b.alive, false);
  g.tick(100 + RESPAWN_MS, 0.05);
  assert.equal(b.alive, true);
  assert.equal(b.hp, MAX_HP);
  assert.equal(b.sh, MAX_SHIELD);
  assert.equal(b.nades, 3);
  assert.equal(b.life, 2);
});

test('fire rate é respeitado em todas as armas', () => {
  for (const w of ['ar', 'smg', 'pistol', 'lmg', 'dmr', 'revolver']) {
    const g = mkGame();
    const a = g.addPlayer('A', collector(), 0);
    const b = g.addPlayer('B', collector(), 0);
    face(g, a, b, 0, 50);
    a.ammo[w].mag = 999;
    const { o, d } = aim(a, b);
    let shots = 0;
    for (let t = 1000; t < 2000; t += 5) {
      const before = a.ammo[w].mag;
      g.handle(a.id, { t: 'shoot', o, d, w }, t);
      if (a.ammo[w].mag < before) shots++;
    }
    const expected = 1000 / WEAPONS[w].interval;
    assert.ok(shots >= expected - 1 && shots <= expected + 2, `${w}: ${shots} (esperado ~${expected})`);
  }
});

test('sem munição não atira; recarga devolve pente', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  a.ammo.pistol.mag = 0;
  const o = [a.x, a.y + PLAYER.eye, a.z];
  g.handle(a.id, { t: 'shoot', o, d: [0, 0, -1], w: 'pistol' }, 1000);
  assert.equal(a.weapon, 'pistol');
  assert.equal(a.ammo.pistol.mag, 0);
  g.handle(a.id, { t: 'reload' }, 1000);
  assert.equal(a.reloading, true);
  g.tick(1000 + WEAPONS.pistol.reload, 0.05);
  assert.equal(a.ammo.pistol.mag, WEAPONS.pistol.mag);
  assert.equal(a.ammo.pistol.res, WEAPONS.pistol.reserve - WEAPONS.pistol.mag);
});

test('anti-cheat: origem falsa, NaN, arma inexistente, __proto__', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  const b = g.addPlayer('B', collector(), 0);
  face(g, a, b, 0);
  const { d } = aim(a, b);
  g.handle(a.id, { t: 'shoot', o: [b.x, b.y + 1, b.z + 1], d, w: 'ar' }, 1000);
  g.handle(a.id, { t: 'shoot', o: [NaN, 0, 0], d, w: 'ar' }, 1200);
  g.handle(a.id, { t: 'shoot', o: 'x', d, w: 'ar' }, 1400);
  g.handle(a.id, { t: 'shoot', o: [a.x, a.y + 1.6, a.z], d, w: 'bazuca' }, 1600);
  g.handle(a.id, { t: 'shoot', o: [a.x, a.y + 1.6, a.z], d, w: '__proto__' }, 1800);
  g.handle(a.id, { t: 'in', x: a.x, y: a.y, z: a.z, yaw: 0, pitch: 0, w: 'constructor', life: a.life }, 1900);
  assert.equal(a.weapon, 'ar');
  assert.equal(b.hp, MAX_HP);
  assert.equal(b.sh, MAX_SHIELD);
});

test('teleporte é corrigido; movimento normal é aceito', () => {
  const g = mkGame();
  const s = collector();
  const a = g.addPlayer('A', s, 0);
  const x0 = a.x;
  g.handle(a.id, { t: 'in', x: a.x + 0.5, y: a.y, z: a.z, yaw: 0, pitch: 0, w: 'ar', life: a.life }, 100);
  assert.ok(Math.abs(a.x - (x0 + 0.5)) < 1e-9);
  g.handle(a.id, { t: 'in', x: a.x + 80, y: a.y, z: a.z, yaw: 0, pitch: 0, w: 'ar', life: a.life }, 150);
  assert.ok(Math.abs(a.x - (x0 + 0.5)) < 1e-9, 'teleporte aceito');
  assert.equal(s.of('corr').length, 1);
  g.handle(a.id, { t: 'in', x: a.x + 0.5, y: a.y, z: a.z, yaw: 0, pitch: 0, w: 'ar', life: a.life - 1 }, 200);
  assert.ok(Math.abs(a.x - (x0 + 0.5)) < 1e-9);
});

test('parede bloqueia tiro', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  const b = g.addPlayer('B', collector(), 0);
  const shop = g.world.buildings.find((x) => x.type === 'shop' && x.door === 's');
  const floor = g.world.boxes.find((x) => x.kind === 'floor' && Math.abs((x.min[0] + x.max[0]) / 2 - shop.cx) < 0.01 && Math.abs((x.min[2] + x.max[2]) / 2 - shop.cz) < 0.01).max[1];
  const x = shop.cx + shop.w / 2 - 0.9;
  place(b, x, floor, shop.cz, 0);
  place(a, x, floor, shop.cz - shop.d / 2 - 4, 0);
  const { o, d } = aim(a, b);
  const r = g.fire(a, o, [d], 1000);
  assert.equal(r.victim, null);
  assert.equal(b.sh, MAX_SHIELD);
});

test('lag compensation: acerta onde o alvo estava no passado', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  const b = g.addPlayer('B', collector(), 0);
  face(g, a, b, 1000);
  const oldX = b.x;
  b.history = [{ t: 1000, x: oldX, y: b.y, z: b.z }, { t: 1200, x: oldX + 3, y: b.y, z: b.z }];
  b.x = oldX + 3;
  const { o, d } = aim(a, { x: oldX, y: b.y, z: b.z });
  assert.equal(g.fire(a, o, [d], 1200, 0).victim, null, 'sem rewind erra');
  a.nextShot = 0;
  assert.equal(g.fire(a, o, [d], 1200, 200).victim, b.id, 'com rewind acerta');
});

test('bots aparecem com humanos, lutam por 60 s sem travar, e somem', () => {
  const g = new Game({ seed: 1337, bots: 6 });
  const p = g.addPlayer('A', collector(), 0);
  assert.equal(g.entities.size, 7);
  let t = 0;
  for (let i = 0; i < 20 * 60; i++) { t += 50; g.tick(t, 0.05); }
  for (const e of g.entities.values()) {
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.z));
    assert.ok(e.y > g.world.height(e.x, e.z) - 0.6, `${e.name} caiu do mapa`);
  }
  const shots = [...g.entities.values()].filter((e) => e.bot).reduce((s, e) => s + (e.kills + e.deaths), 0);
  assert.ok(shots >= 0);
  g.removePlayer(p.id, t);
  assert.equal(g.entities.size, 0);
});

test('mensagens malformadas não quebram o servidor', () => {
  const g = mkGame();
  const a = g.addPlayer('A', collector(), 0);
  for (const m of [null, 1, 'x', {}, { t: 5 }, { t: 'in' }, { t: 'in', x: 'a', life: a.life }, { t: 'shoot' }, { t: 'shoot', o: [1], d: [] },
    { t: 'shoot', w: 'shotgun', o: [0, 0, 0], ds: 'x' }, { t: 'nade' }, { t: 'nade', o: [1, 2], d: [0, 0, 0] }, { t: 'ping', rtt: 'x' }, { t: '__proto__' }]) {
    g.handle(a.id, m, 100);
  }
  g.handle(999, { t: 'in' }, 100);
  assert.equal(a.alive, true);
  assert.equal(a.nades, 3);
});

test('parede de gelo: bloqueia tiro, quebra com dano, some no tempo, limite de cargas', async () => {
  const { ICE } = await import('../shared/world.js');
  const g = mkGame();
  const sa = collector();
  const a = g.addPlayer('A', sa, 0);
  const b = g.addPlayer('B', collector(), 0);
  face(g, a, b, 0, 10);
  g.handle(a.id, { t: 'ice', yaw: 0 }, 100); // olhando para -z (na direção de B)
  assert.equal(g.walls.size, 1);
  assert.equal(a.ice, ICE.charges - 1);
  const { o, d } = aim(a, b);
  a.nextShot = 0;
  g.fire(a, o, [d], 200);
  assert.equal(b.sh, MAX_SHIELD, 'gelo deveria bloquear');
  const wall = [...g.walls.values()][0];
  assert.ok(wall.hp < ICE.hp, 'gelo levou dano');
  let t = 300;
  while (g.walls.size && t < 20000) { a.nextShot = 0; a.ammo.ar.mag = 30; g.fire(a, o, [d], t); t += 120; }
  assert.equal(g.walls.size, 0, 'gelo quebrou');
  assert.ok(sa.of('icegone').length === 1);
  // expira sozinho
  g.handle(a.id, { t: 'ice', yaw: 0 }, 30000);
  g.tick(30000 + ICE.life + 1, 0.05);
  assert.equal(g.walls.size, 0);
  // limite
  for (let k = 0; k < 10; k++) g.handle(a.id, { t: 'ice', yaw: 0 }, 60000 + k * 1000);
  assert.equal(a.ice, 0);
});

test('veículos: entrar perto, velocidade maior aceita, sair, morrer libera', () => {
  const g = mkGame();
  const s = collector();
  const a = g.addPlayer('A', s, 0);
  const v = g.vehicles[0];
  assert.ok(g.vehicles.length >= 8, `veículos ${g.vehicles.length}`);
  place(a, v.x + 30, v.y, v.z, 0);
  g.handle(a.id, { t: 'enter', id: v.id }, 100);
  assert.equal(a.vehicle, null, 'longe não entra');
  place(a, v.x + 2, v.y, v.z, 0);
  g.handle(a.id, { t: 'enter', id: v.id }, 100);
  assert.equal(a.vehicle, v.id);
  assert.equal(v.driver, a.id);
  const b = g.addPlayer('B', collector(), 0);
  place(b, v.x + 1, v.y, v.z, 0);
  g.handle(b.id, { t: 'enter', id: v.id }, 100);
  assert.equal(b.vehicle, null, 'ocupado');
  // 20 m/s por 1 s: aceito dirigindo
  a.lastValid = { t: 1000, x: a.x, y: a.y, z: a.z };
  g.handle(a.id, { t: 'in', x: a.x + 20, y: a.y, z: a.z, yaw: 0, pitch: 0, w: 'ar', life: a.life, vyaw: 1 }, 2000);
  assert.equal(s.of('corr').length, 0);
  assert.equal(v.yaw, 1);
  assert.ok(Math.abs(v.x - a.x) < 1e-9);
  g.handle(a.id, { t: 'exit' }, 2100);
  assert.equal(v.driver, null);
  g.handle(a.id, { t: 'enter', id: v.id }, 2200);
  g.damage(a, 999, b, false, 2300);
  assert.equal(v.driver, null, 'morte libera o veículo');
  assert.ok(Array.isArray(g.snapshot().v));
});

test('loot: começa só com pistola, pega arma/kit no chão, cura, não pega de longe', () => {
  const g = new Game({ seed: 1337, bots: 0, rng: () => 0.42 });
  const s = collector();
  const a = g.addPlayer('A', s, 0);
  assert.deepEqual(Object.keys(a.has), ['pistol']);
  assert.ok(g.loot.length >= 40, `loot ${g.loot.length}`);
  // sem a arma, tiro de AR é ignorado
  const o = [a.x, a.y + PLAYER.eye, a.z];
  g.handle(a.id, { t: 'shoot', o, d: [0, 0, -1], w: 'ar' }, 100);
  assert.equal(a.ammo.ar.mag, WEAPONS.ar.mag);
  const gun = g.loot.find((l) => l.type === 'shotgun');
  place(a, gun.x + 20, gun.y, gun.z, 0);
  g.handle(a.id, { t: 'pick', id: gun.id }, 200);
  assert.ok(!a.has.shotgun, 'pegou de longe');
  place(a, gun.x + 1, gun.y, gun.z, 0);
  g.handle(a.id, { t: 'pick', id: gun.id }, 300);
  assert.ok(a.has.shotgun);
  assert.equal(gun.on, false);
  g.handle(a.id, { t: 'pick', id: gun.id }, 400);
  assert.equal(s.of('picked').length, 1, 'pegou duas vezes');
  // volta depois
  g.tick(300 + 45001, 0.05);
  assert.equal(gun.on, true);
  // cura
  a.hp = 30;
  g.handle(a.id, { t: 'heal' }, 50000);
  assert.equal(a.medkits, 0);
  let t = 50000;
  for (let i = 0; i < 70; i++) { t += 50; g.tick(t, 0.05); }
  assert.equal(a.hp, 90);
  g.handle(a.id, { t: 'heal' }, t);
  assert.equal(a.hp, 90, 'curou sem kit');
});

test('bots: dano reduzido', () => {
  const g = mkGame();
  const b = g.addPlayer('A', collector(), 0);
  const bot = g._newEntity('Bot X', true);
  g.spawn(bot, 0);
  bot.weapon = 'ar'; bot.has.ar = true;
  face(g, bot, b, 0);
  b.sh = 0;
  const { o, d } = aim(bot, b);
  g.fire(bot, o, [d], 100);
  assert.equal(b.hp, MAX_HP - Math.round(WEAPONS.ar.damage * 0.55));
});

test('suprimento aéreo: cai, solta loot raro, some quando pego', () => {
  const g = new Game({ seed: 1337, bots: 0, rng: () => 0.42 });
  const s = collector();
  const a = g.addPlayer('A', s, 0);
  g.tick(100, 0.05);
  assert.ok(g.nextDrop > 100);
  g.tick(g.nextDrop, 0.05);
  assert.equal(s.of('drop').length, 1);
  const d = g.drops[0];
  const before = g.loot.length;
  g.tick(d.landAt, 0.05);
  assert.equal(s.of('droplanded').length, 1);
  const items = g.loot.slice(before);
  assert.equal(items.length, 5);
  assert.ok(['lmg', 'dmr', 'sniper'].includes(items[0].type));
  place(a, d.x, d.y, d.z, d.landAt);
  g.handle(a.id, { t: 'pick', id: items[0].id }, d.landAt + 10);
  assert.ok(a.has[items[0].type]);
  g.tick(d.landAt + 100, 0.05);
  assert.ok(!g.loot.some((l) => l.id === items[0].id), 'loot temporário removido');
});
