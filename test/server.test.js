// Teste de ponta a ponta: servidor real + 2 clientes WebSocket.
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startServer } from '../server/server.js';
import { PLAYER } from '../shared/world.js';

function client(port) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const msgs = [];
  const waiters = [];
  ws.on('message', (data) => {
    const m = JSON.parse(data.toString());
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.res(m); }
  });
  return {
    ws, msgs,
    open: () => new Promise((r) => ws.once('open', r)),
    send: (m) => ws.send(JSON.stringify(m)),
    wait: (pred, ms = 3000) => new Promise((res, rej) => {
      const found = msgs.find(pred);
      if (found) return res(found);
      const w = { pred, res };
      waiters.push(w);
      setTimeout(() => rej(new Error('timeout esperando mensagem')), ms);
    }),
  };
}

test('servidor: arquivos, segurança de caminho e partida online', async (t) => {
  const srv = await startServer({ port: 0, bots: 0, quiet: true, startWeapons: ['ar', 'pistol'] });
  t.after(() => srv.close());
  const base = `http://localhost:${srv.port}`;

  // arquivos estáticos
  let r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Anormais FPS/);
  r = await fetch(base + '/shared/world.js');
  assert.equal(r.status, 200);
  r = await fetch(base + '/vendor/three/build/three.module.js');
  assert.equal(r.status, 200);
  r = await fetch(base + '/health');
  assert.equal((await r.json()).ok, true);
  // travessia de diretório bloqueada
  for (const p of ['/..%2fpackage.json', '/shared/..%2f..%2fpackage.json', '/%2e%2e/server/server.js', '/vendor/three/..%2f..%2f..%2fpackage.json']) {
    r = await fetch(base + p);
    assert.notEqual(r.status, 200, `vazou: ${p}`);
  }

  // dois jogadores
  const a = client(srv.port);
  const b = client(srv.port);
  await Promise.all([a.open(), b.open()]);
  a.send({ t: 'join', name: 'Alfa' });
  b.send({ t: 'join', name: 'Beta' });
  const wa = await a.wait((m) => m.t === 'welcome');
  const wb = await b.wait((m) => m.t === 'welcome');
  assert.notEqual(wa.id, wb.id);
  await a.wait((m) => m.t === 'meta' && m.list.length === 2);
  await a.wait((m) => m.t === 's' && m.p.length === 2);

  // posiciona os dois na praça via servidor e B leva tiro de A
  const g = srv.game;
  const ea = g.entities.get(wa.id);
  const eb = g.entities.get(wb.id);
  const y = g.world.height(0, 0);
  const now = Date.now();
  Object.assign(ea, { x: 0, y, z: 0, lastValid: { t: now, x: 0, y, z: 0 } });
  Object.assign(eb, { x: 0, y: g.world.height(0, -8), z: -8, history: [], lastValid: { t: now, x: 0, y, z: -8 } });
  eb.history = [{ t: now - 2000, x: 0, y: eb.y, z: -8 }, { t: now + 5000, x: 0, y: eb.y, z: -8 }];
  eb.sh = 0;
  eb.hp = 50;
  const o = [0, y + PLAYER.eye, 0];
  const d = [0, (eb.y + 1.68) - o[1], -8];
  const l = Math.hypot(...d);
  a.send({ t: 'shoot', o, d: d.map((v) => v / l), w: 'ar' });
  const hit = await a.wait((m) => m.t === 'hit');
  assert.equal(hit.head, 1);
  assert.equal(hit.kill, 1);
  const die = await b.wait((m) => m.t === 'die');
  assert.equal(die.by, 'Alfa');
  await b.wait((m) => m.t === 'kill' && m.k === 'Alfa' && m.v === 'Beta');
  await b.wait((m) => m.t === 'spawn' && m.life === 2, 5000);

  // ping/pong
  a.send({ t: 'ping', c: 123, rtt: 40 });
  const pong = await a.wait((m) => m.t === 'pong');
  assert.equal(pong.c, 123);

  // lixo não derruba
  a.ws.send('{{{não é json');
  a.ws.send(JSON.stringify({ t: 'shoot', o: 'x' }));
  a.send({ t: 'ping', c: 7 });
  await a.wait((m) => m.t === 'pong' && m.c === 7);

  // saída
  b.ws.close();
  await a.wait((m) => m.t === 'meta' && m.list.length === 1);
  a.ws.close();
});
