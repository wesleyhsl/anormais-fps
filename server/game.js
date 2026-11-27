// Lógica do jogo no servidor (autoritativo: tiros, dano, escudo, munição, granadas, respawn, bots).
import {
  createWorld, moveCharacter, raycastWorld, rayAABB, hitboxes, dirFromAngles, anglesTo,
  stepNade, NADE, PLAYER, WATER_LEVEL, HALF, mulberry32, ICE, iceWallBox, VEHICLES,
} from '../shared/world.js';
import { PROTOCOL_VERSION } from '../shared/version.js';
import {
  WEAPONS, WEAPON_ORDER, freshAmmo, damageAt, MAX_HP, MAX_SHIELD, SHIELD_DELAY, SHIELD_REGEN,
  NADES_START, NADE_COOLDOWN, RESPAWN_MS, INTERP_MS,
} from '../shared/weapons.js';

const BOT_NAMES = ['Kenji', 'Mei', 'Rafa', 'Duda', 'Takeshi', 'Bia', 'Lucas', 'Yuki', 'Caio', 'Nina'];
const BOT_WEAPONS = ['ar', 'smg', 'shotgun', 'ar'];
const MAX_SPEED = 12;
const HISTORY_MS = 1000;

const round2 = (v) => Math.round(v * 100) / 100;

export function sanitizeName(name) {
  const s = String(name ?? '').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16);
  return s || 'Jogador';
}

function normalize(d) {
  if (!Array.isArray(d) || d.length !== 3 || !d.every(Number.isFinite)) return null;
  const l = Math.hypot(d[0], d[1], d[2]);
  if (l < 1e-6) return null;
  return [d[0] / l, d[1] / l, d[2] / l];
}

export class Game {
  constructor({ seed = 1337, bots = 6, maxPlayers = 16, rng = Math.random, startWeapons = ['pistol'] } = {}) {
    this.startWeapons = startWeapons;
    this.world = createWorld(seed);
    this.seed = seed;
    this.entities = new Map();
    this.nades = new Map();
    this.nextId = 1;
    this.nextNade = 1;
    this.targetBots = bots;
    this.maxPlayers = maxPlayers;
    this.rng = rng;
    this.botRng = mulberry32(seed * 7 + 3);
    this.metaDirty = true;
    this.walls = new Map();
    this.nextWall = 1;
    this.loot = this.world.lootSpots.map((s, i) => ({ id: i + 1, type: s.type, x: s.x, y: s.y, z: s.z, on: true, back: 0 }));
    this.nextLootId = this.loot.length + 1;
    this.nextDrop = null;
    this.drops = [];
    this.nextDropId = 1;
    this.vehicles = this.world.vehicleSpots.map((s, i) => ({ id: i + 1, type: s.type, x: s.x, y: s.y, z: s.z, yaw: s.yaw, driver: null }));
  }

  // ---------- paredes de gelo ----------
  _onIce(e, m, now) {
    if (!e.alive || e.ice <= 0 || e.vehicle || !Number.isFinite(m.yaw)) return;
    if (now < (e.nextIce || 0)) return;
    const box = iceWallBox(this.world, e.x, e.y, e.z, m.yaw);
    const id = this.nextWall++;
    box.wallId = id;
    e.ice--;
    e.nextIce = now + 500;
    this.walls.set(id, { id, box, hp: ICE.hp, until: now + ICE.life });
    this.world.addDyn('ice' + id, box);
    this.broadcast({ t: 'ice', id, min: box.min.map(round2), max: box.max.map(round2) });
    e.send({ t: 'icecount', n: e.ice });
  }

  _removeWall(id) {
    if (!this.walls.delete(id)) return;
    this.world.removeDyn('ice' + id);
    this.broadcast({ t: 'icegone', id });
  }

  // ---------- suprimento aéreo ----------
  static DROP_EVERY = 100000;
  static DROP_FALL = 8000;

  _spawnLoot(type, x, y, z, temp) {
    const it = { id: this.nextLootId++, type, x, y, z, on: true, back: 0, temp };
    this.loot.push(it);
    this.broadcast({ t: 'lootset', id: it.id, on: 1, type, p: [round2(x), round2(y), round2(z)] });
    return it;
  }

  startDrop(now) {
    const sp = this.world.spawns[Math.floor(this.rng() * Math.min(45, this.world.spawns.length))];
    const d = { id: this.nextDropId++, x: sp.x, y: sp.y, z: sp.z, landAt: now + Game.DROP_FALL, landed: false };
    this.drops.push(d);
    this.broadcast({ t: 'drop', id: d.id, p: [round2(d.x), round2(d.y), round2(d.z)], ms: Game.DROP_FALL });
    return d;
  }

  _landDrop(d) {
    d.landed = true;
    const rare = ['lmg', 'dmr', 'sniper'];
    const gun = rare[Math.floor(this.rng() * rare.length)];
    const items = [gun, 'medkit', 'medkit', 'armor', 'ice'];
    items.forEach((t, i) => {
      const a = (i / items.length) * Math.PI * 2;
      this._spawnLoot(t, d.x + Math.cos(a) * 1.6, d.y, d.z + Math.sin(a) * 1.6, true);
    });
    this.broadcast({ t: 'droplanded', id: d.id });
  }

  // ---------- loot e cura ----------
  _inv(e) {
    e.send({ t: 'inv', has: Object.keys(e.has), med: e.medkits, ice: e.ice, a: e.ammo });
  }

  _onPick(e, m, now) {
    if (!e.alive || e.vehicle) return;
    const it = this.loot.find((l) => l.id === m.id);
    if (!it || !it.on) return;
    if (Math.hypot(it.x - e.x, it.z - e.z) > 2.6 || Math.abs(it.y - e.y) > 2.5) return;
    const t = it.type;
    if (WEAPONS[t]) {
      if (e.has[t]) e.ammo[t].res = Math.min(WEAPONS[t].reserve * 2, e.ammo[t].res + WEAPONS[t].mag * 2);
      else { e.has[t] = true; e.ammo[t] = { mag: WEAPONS[t].mag, res: WEAPONS[t].reserve }; }
    } else if (t === 'medkit') {
      if (e.medkits >= 5) return;
      e.medkits++;
    } else if (t === 'armor') {
      if (e.sh >= MAX_SHIELD) return;
      e.sh = MAX_SHIELD;
      e.send({ t: 'sh', sh: e.sh, regen: 0 });
    } else if (t === 'ice') {
      e.ice = Math.min(ICE.charges + 3, e.ice + 2);
    }
    it.on = false;
    it.back = it.temp ? Infinity : now + 45000;
    this.broadcast({ t: 'lootset', id: it.id, on: 0 });
    e.send({ t: 'picked', type: t });
    this._inv(e);
  }

  _onHeal(e, now) {
    if (!e.alive || e.medkits <= 0 || e.hp >= MAX_HP || e.healUntil > now) return;
    e.medkits--;
    e.healUntil = now + 3000;
    e.healLeft = 60;
    e.send({ t: 'healing', ms: 3000 });
    this._inv(e);
  }

  // ---------- veículos ----------
  _onEnter(e, m) {
    if (!e.alive || e.vehicle) return;
    const v = this.vehicles.find((x) => x.id === m.id);
    if (!v || v.driver) return;
    if (Math.hypot(v.x - e.x, v.z - e.z) > 4.5) return;
    v.driver = e.id;
    e.vehicle = v.id;
    e.x = v.x; e.y = v.y; e.z = v.z;
    e.lastValid = { t: e.lastValid?.t ?? 0, x: v.x, y: v.y, z: v.z };
    e.send({ t: 'entered', id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw });
  }

  _exitVehicle(e) {
    if (!e.vehicle) return;
    const v = this.vehicles.find((x) => x.id === e.vehicle);
    if (v) v.driver = null;
    e.vehicle = null;
    e.send({ t: 'exited' });
  }

  // ---------- entidades ----------
  _newEntity(name, bot, send) {
    const id = this.nextId++;
    const e = {
      id, name, bot, send: send || (() => {}),
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: true,
      yaw: 0, pitch: 0, hp: MAX_HP, sh: MAX_SHIELD, alive: false, kills: 0, deaths: 0,
      weapon: 'ar', ammo: freshAmmo(), reloadUntil: 0, reloading: false, nextShot: 0,
      nades: NADES_START, nextNade: 0, lastDamage: 0, lastShSend: 0, ice: ICE.charges, vehicle: null, has: {}, medkits: 1, healUntil: 0, healLeft: 0,
      history: [], respawnAt: 0, rtt: 100, life: 0, lastValid: null, corrections: 0,
      ai: bot ? { target: null, retarget: 0, seenAt: 0, enemy: null, strafe: 1, strafeT: 0, stuck: 0, lastPos: null } : null,
    };
    this.entities.set(id, e);
    this.metaDirty = true;
    return e;
  }

  humanCount() {
    let n = 0;
    for (const e of this.entities.values()) if (!e.bot) n++;
    return n;
  }

  addPlayer(name, send, now) {
    if (this.humanCount() >= this.maxPlayers) return null;
    const e = this._newEntity(sanitizeName(name), false, send);
    e.send({ t: 'welcome', id: e.id, seed: this.seed, v: PROTOCOL_VERSION });
    e.send({ t: 'loot', list: this.loot.filter((l) => l.on).map((l) => [l.id, l.type, round2(l.x), round2(l.y), round2(l.z)]) });
    for (const w of this.walls.values()) e.send({ t: 'ice', id: w.id, min: w.box.min.map(round2), max: w.box.max.map(round2) });
    this.spawn(e, now);
    this.balanceBots(now);
    return e;
  }

  removePlayer(id, now) {
    const e = this.entities.get(id);
    if (e) this._exitVehicle(e);
    if (this.entities.delete(id)) {
      this.metaDirty = true;
      this.balanceBots(now);
    }
  }

  balanceBots(now) {
    const humans = this.humanCount();
    const want = humans === 0 ? 0 : Math.max(0, Math.min(this.targetBots, this.maxPlayers - humans));
    const bots = [...this.entities.values()].filter((e) => e.bot);
    while (bots.length < want) {
      const used = new Set(bots.map((b) => b.name));
      const free = BOT_NAMES.filter((n) => !used.has('Bot ' + n));
      const b = this._newEntity('Bot ' + (free[0] || 'Recruta' + bots.length), true);
      b.weapon = BOT_WEAPONS[b.id % BOT_WEAPONS.length];
      this.spawn(b, now);
      bots.push(b);
    }
    while (bots.length > want) {
      const b = bots.pop();
      this.entities.delete(b.id);
      this.metaDirty = true;
    }
  }

  pickSpawn() {
    const sp = this.world.spawns;
    let best = sp[0];
    let bestScore = -Infinity;
    for (let k = 0; k < 12; k++) {
      const s = sp[Math.floor(this.rng() * sp.length)];
      let minD = Infinity;
      for (const e of this.entities.values()) {
        if (!e.alive) continue;
        minD = Math.min(minD, Math.hypot(e.x - s.x, e.z - s.z));
      }
      const score = Math.min(minD, 90) + this.rng() * 10;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  spawn(e, now) {
    this._exitVehicle(e);
    const s = this.pickSpawn();
    e.x = s.x; e.y = s.y; e.z = s.z;
    e.ice = ICE.charges;
    e.medkits = 1;
    e.healUntil = 0;
    e.has = {};
    if (e.bot) e.has[e.weapon] = true;
    else for (const w of this.startWeapons) e.has[w] = true;
    if (!e.bot) e.weapon = this.startWeapons.includes(e.weapon) ? e.weapon : this.startWeapons[0];
    e.vx = e.vy = e.vz = 0;
    e.hp = MAX_HP;
    e.sh = MAX_SHIELD;
    e.alive = true;
    e.ammo = freshAmmo();
    e.nades = NADES_START;
    e.reloading = false;
    e.reloadUntil = 0;
    e.nextShot = 0;
    e.life++;
    e.history = [{ t: now, x: e.x, y: e.y, z: e.z }];
    e.lastValid = { t: now, x: e.x, y: e.y, z: e.z };
    e.yaw = this.rng() * Math.PI * 2;
    e.send({ t: 'spawn', x: e.x, y: e.y, z: e.z, yaw: e.yaw, life: e.life, hp: e.hp, sh: e.sh, nades: e.nades, ice: e.ice });
    e.send({ t: 'ammo', a: e.ammo });
    this._inv(e);
  }

  _pushHistory(e, now) {
    e.history.push({ t: now, x: e.x, y: e.y, z: e.z });
    while (e.history.length > 2 && e.history[0].t < now - HISTORY_MS) e.history.shift();
  }

  positionAt(e, t) {
    const h = e.history;
    if (!h.length || t >= h[h.length - 1].t) return { x: e.x, y: e.y, z: e.z };
    if (t <= h[0].t) return h[0];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1];
      const b = h[i];
      if (t >= a.t && t <= b.t) {
        const f = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
      }
    }
    return { x: e.x, y: e.y, z: e.z };
  }

  // ---------- mensagens ----------
  handle(id, msg, now) {
    const e = this.entities.get(id);
    if (!e || e.bot || !msg || typeof msg.t !== 'string') return;
    switch (msg.t) {
      case 'in': return this._onInput(e, msg, now);
      case 'shoot': return this._onShoot(e, msg, now);
      case 'nade': return this._onNade(e, msg, now);
      case 'reload': return this._startReload(e, now);
      case 'ice': return this._onIce(e, msg, now);
      case 'enter': return this._onEnter(e, msg);
      case 'exit': return this._exitVehicle(e);
      case 'pick': return this._onPick(e, msg, now);
      case 'heal': return this._onHeal(e, now);
      case 'ping':
        if (Number.isFinite(msg.rtt)) e.rtt = Math.max(0, Math.min(1000, msg.rtt));
        e.send({ t: 'pong', c: msg.c });
        return;
      default:
    }
  }

  _correct(e) {
    e.corrections++;
    e.send({ t: 'corr', x: e.x, y: e.y, z: e.z, life: e.life });
  }

  _setWeapon(e, w) {
    if (typeof w === 'string' && Object.hasOwn(WEAPONS, w) && w !== e.weapon && e.has[w]) {
      e.weapon = w;
      e.reloading = false;
    }
  }

  _onInput(e, m, now) {
    if (!e.alive || m.life !== e.life) return;
    const { x, y, z, yaw, pitch } = m;
    if (![x, y, z, yaw, pitch].every(Number.isFinite)) return;
    this._setWeapon(e, m.w);
    e.yaw = yaw;
    e.pitch = Math.max(-1.55, Math.min(1.55, pitch));
    const lv = e.lastValid;
    const dt = Math.max(0, (now - lv.t) / 1000);
    const horiz = Math.hypot(x - lv.x, z - lv.z);
    const ground = this.world.height(x, z);
    const outOfBounds = Math.abs(x) > HALF || Math.abs(z) > HALF;
    const veh = e.vehicle ? this.vehicles.find((v) => v.id === e.vehicle) : null;
    const maxSpeed = veh ? VEHICLES[veh.type].maxSpeed + 2 : MAX_SPEED;
    if (horiz > maxSpeed * dt + 1.5 || y < ground - 2 || y > ground + 40 || outOfBounds) {
      this._correct(e);
      return;
    }
    e.x = x; e.y = y; e.z = z;
    if (veh) {
      veh.x = x; veh.y = y; veh.z = z;
      if (Number.isFinite(m.vyaw)) veh.yaw = m.vyaw;
    }
    e.lastValid = { t: now, x, y, z };
    this._pushHistory(e, now);
  }

  _startReload(e, now) {
    const W = WEAPONS[e.weapon];
    const a = e.ammo[e.weapon];
    if (!e.alive || e.reloading || a.mag >= W.mag || a.res <= 0) return;
    e.reloading = true;
    // -150 ms: compensa a latência (o cliente começa antes de o servidor saber)
    e.reloadUntil = now + W.reload - 150;
  }

  _onShoot(e, m, now) {
    if (!e.alive) return;
    if (typeof m.w !== 'string' || !Object.hasOwn(WEAPONS, m.w)) return;
    const W = WEAPONS[m.w];
    if (!e.has[m.w]) return; // não tem essa arma
    const o = m.o;
    if (!Array.isArray(o) || o.length !== 3 || !o.every(Number.isFinite)) return;
    let dirs;
    if (W.pellets) {
      if (!Array.isArray(m.ds) || m.ds.length !== W.pellets) return;
      dirs = m.ds.map(normalize);
    } else {
      dirs = [normalize(m.d)];
    }
    if (dirs.some((d) => !d)) return;
    // todos os chumbos precisam sair num cone razoável (anti-cheat)
    for (const d of dirs) if (d[0] * dirs[0][0] + d[1] * dirs[0][1] + d[2] * dirs[0][2] < 0.9) return;
    const eye = [e.x, e.y + PLAYER.eye, e.z];
    if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
    this._setWeapon(e, m.w);
    this.fire(e, o, dirs, now, Math.min(e.rtt / 2 + INTERP_MS, 350));
  }

  // Dispara (humanos e bots). dirs: lista de direções normalizadas.
  fire(e, o, dirs, now, rewindMs = 0) {
    if (!Array.isArray(dirs[0])) dirs = [dirs];
    const W = WEAPONS[e.weapon];
    const a = e.ammo[e.weapon];
    if (e.reloading || a.mag <= 0) return null;
    if (now < e.nextShot - W.interval * 0.6) return null; // tolera jitter
    e.nextShot = Math.max(now, e.nextShot) + W.interval;
    a.mag--;

    const t = now - rewindMs;
    const targets = [];
    for (const v of this.entities.values()) {
      if (v === e || !v.alive) continue;
      const p = this.positionAt(v, t);
      targets.push({ v, hb: hitboxes(p.x, p.y, p.z) });
    }
    const ends = [];
    const dmgBy = new Map();
    let firstVictim = null;
    let firstHead = false;
    for (const d of dirs) {
      const wh = raycastWorld(this.world, o, d, W.range);
      let best = wh.dist;
      let victim = null;
      let head = false;
      for (const { v, hb } of targets) {
        const th = rayAABB(o, d, hb.head.min, hb.head.max, best);
        if (th < best) { best = th; victim = v; head = true; }
        const tb = rayAABB(o, d, hb.body.min, hb.body.max, best);
        if (tb < best) { best = tb; victim = v; head = false; }
      }
      ends.push([o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best].map(round2));
      if (!victim && wh.box && wh.box.kind === 'ice') {
        const wall = this.walls.get(wh.box.wallId);
        if (wall) {
          wall.hp -= damageAt(W, best, false);
          if (wall.hp <= 0) this._removeWall(wall.id);
        }
      }
      if (victim) {
        const cur = dmgBy.get(victim) || { dmg: 0, head: false };
        cur.dmg += damageAt(W, best, head);
        cur.head ||= head;
        dmgBy.set(victim, cur);
        if (!firstVictim) { firstVictim = victim; firstHead = head; }
      }
    }
    this.broadcast({ t: 'shot', id: e.id, o: o.map(round2), e: ends, w: e.weapon, hit: dmgBy.size ? 1 : 0 }, e.id);
    e.send({ t: 'ammo', a: e.ammo });
    for (const [v, r] of dmgBy) this.damage(v, e.bot ? Math.round(r.dmg * 0.55) : r.dmg, e, r.head, now, e.weapon);
    if (a.mag === 0 && e.bot) this._startReload(e, now);
    return { victim: firstVictim ? firstVictim.id : null, head: firstHead, total: [...dmgBy.values()].reduce((s, r) => s + r.dmg, 0) };
  }

  _onNade(e, m, now) {
    if (!e.alive || e.nades <= 0 || now < e.nextNade) return;
    const d = normalize(m.d);
    const o = m.o;
    if (!d || !Array.isArray(o) || o.length !== 3 || !o.every(Number.isFinite)) return;
    const eye = [e.x, e.y + PLAYER.eye, e.z];
    if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 2.5) return;
    this.throwNade(e, o, d, now);
  }

  throwNade(e, o, d, now) {
    e.nades--;
    e.nextNade = now + NADE_COOLDOWN;
    const id = this.nextNade++;
    const n = {
      id, owner: e.id, x: o[0] + d[0] * 0.5, y: o[1] + d[1] * 0.5, z: o[2] + d[2] * 0.5,
      vx: d[0] * NADE.speed, vy: d[1] * NADE.speed + 3, vz: d[2] * NADE.speed, explodeAt: now + NADE.fuse,
    };
    this.nades.set(id, n);
    this.broadcast({ t: 'nade', id, owner: e.id, p: [n.x, n.y, n.z].map(round2), v: [n.vx, n.vy, n.vz].map(round2) });
    e.send({ t: 'nades', n: e.nades });
    return n;
  }

  explode(n, now) {
    this.nades.delete(n.id);
    this.broadcast({ t: 'boom', id: n.id, p: [n.x, n.y, n.z].map(round2) });
    const owner = this.entities.get(n.owner);
    for (const v of [...this.entities.values()]) {
      if (!v.alive) continue;
      const cx = v.x, cy = v.y + 1.0, cz = v.z;
      const dist = Math.hypot(cx - n.x, cy - n.y, cz - n.z);
      if (dist > NADE.radius) continue;
      const dir = [(cx - n.x) / (dist || 1), (cy - n.y) / (dist || 1), (cz - n.z) / (dist || 1)];
      if (dist > 0.2 && raycastWorld(this.world, [n.x, n.y + 0.05, n.z], dir, dist).dist < dist - 0.3) continue; // atrás de parede
      let dmg = Math.round(NADE.damage * (1 - dist / NADE.radius));
      if (owner === v) dmg = Math.round(dmg * 0.5);
      if (dmg > 0) this.damage(v, dmg, owner || v, false, now, 'nade');
    }
  }

  damage(v, dmg, attacker, head, now, weapon = 'ar') {
    if (!v.alive) return;
    const toShield = Math.min(v.sh, dmg);
    v.sh -= toShield;
    v.hp = Math.max(0, v.hp - (dmg - toShield));
    v.lastDamage = now;
    v.send({ t: 'dmg', hp: v.hp, sh: Math.round(v.sh), from: [round2(attacker.x), round2(attacker.y), round2(attacker.z)] });
    if (attacker !== v) attacker.send({ t: 'hit', head: head ? 1 : 0, kill: v.hp <= 0 ? 1 : 0, dmg });
    if (v.bot && v.ai && attacker !== v) v.ai.enemy = attacker.id;
    if (v.hp <= 0) {
      this._exitVehicle(v);
      v.alive = false;
      v.deaths++;
      if (attacker !== v) attacker.kills++;
      v.respawnAt = now + RESPAWN_MS;
      v.send({ t: 'die', by: attacker.name });
      this.broadcast({ t: 'kill', k: attacker.name, v: v.name, w: weapon, head: head ? 1 : 0 });
      this.metaDirty = true;
    }
  }

  broadcast(msg, exceptId = -1) {
    for (const e of this.entities.values()) if (e.id !== exceptId) e.send(msg);
  }

  // ---------- loop ----------
  tick(now, dt) {
    for (const e of this.entities.values()) {
      if (!e.alive) {
        if (now >= e.respawnAt) this.spawn(e, now);
        continue;
      }
      if (e.reloading && now >= e.reloadUntil) {
        const W = WEAPONS[e.weapon];
        const a = e.ammo[e.weapon];
        const take = Math.min(W.mag - a.mag, a.res);
        a.mag += take;
        a.res -= take;
        e.reloading = false;
        e.send({ t: 'ammo', a: e.ammo });
      }
      if (e.sh < MAX_SHIELD && now - e.lastDamage >= SHIELD_DELAY) {
        e.sh = Math.min(MAX_SHIELD, e.sh + SHIELD_REGEN * dt);
        if (now - e.lastShSend > 250 || e.sh >= MAX_SHIELD) {
          e.lastShSend = now;
          e.send({ t: 'sh', sh: Math.round(e.sh), regen: e.sh < MAX_SHIELD ? 1 : 0 });
        }
      }
      if (e.bot) this._botThink(e, now, dt);
    }
    for (const w of [...this.walls.values()]) if (now >= w.until) this._removeWall(w.id);
    if (this.humanCount() > 0) {
      if (this.nextDrop === null) this.nextDrop = now + 45000;
      if (now >= this.nextDrop) {
        this.nextDrop = now + Game.DROP_EVERY;
        this.startDrop(now);
      }
    }
    for (const d of this.drops) if (!d.landed && now >= d.landAt) this._landDrop(d);
    this.drops = this.drops.filter((d) => !d.landed || now < d.landAt + 60000);
    this.loot = this.loot.filter((l) => !(l.temp && !l.on));
    for (const l of this.loot) {
      if (!l.on && now >= l.back) {
        l.on = true;
        this.broadcast({ t: 'lootset', id: l.id, on: 1, type: l.type, p: [round2(l.x), round2(l.y), round2(l.z)] });
      }
    }
    for (const e of this.entities.values()) {
      if (e.alive && e.healUntil && e.healLeft > 0) {
        const amt = Math.min(e.healLeft, 20 * dt, MAX_HP - e.hp);
        e.hp += amt;
        e.healLeft -= amt;
        if (now >= e.healUntil || e.hp >= MAX_HP) { e.healLeft = 0; e.healUntil = 0; e.hp = Math.round(e.hp); }
        e.send({ t: 'hp', hp: Math.round(e.hp) });
      }
    }
    for (const n of [...this.nades.values()]) {
      stepNade(this.world, n, dt);
      if (now >= n.explodeAt) this.explode(n, now);
    }
    if (this.metaDirty) {
      this.metaDirty = false;
      this.broadcast({ t: 'meta', list: this.meta() });
    }
    this.broadcast(this.snapshot());
  }

  meta() {
    return [...this.entities.values()].map((e) => ({ id: e.id, name: e.name, kills: e.kills, deaths: e.deaths, bot: e.bot ? 1 : 0 }));
  }

  snapshot() {
    const p = [];
    for (const e of this.entities.values()) {
      p.push([e.id, round2(e.x), round2(e.y), round2(e.z), round2(e.yaw), round2(e.pitch), e.alive ? 1 : 0, WEAPON_ORDER.indexOf(e.weapon)]);
    }
    const v = this.vehicles.map((x) => [x.id, x.type === 'car' ? 0 : 1, round2(x.x), round2(x.y), round2(x.z), round2(x.yaw), x.driver || 0]);
    return { t: 's', p, v };
  }

  // ---------- IA dos bots ----------
  _visible(from, to) {
    const o = [from.x, from.y + PLAYER.eye, from.z];
    const dx = to.x - o[0];
    const dy = to.y + 1.2 - o[1];
    const dz = to.z - o[2];
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.01) return true;
    const d = [dx / dist, dy / dist, dz / dist];
    return raycastWorld(this.world, o, d, dist).dist >= dist - 0.05;
  }

  _botThink(b, now, dt) {
    const ai = b.ai;
    const r = this.botRng;
    if (now >= ai.retarget) {
      ai.retarget = now + 400;
      let best = null;
      let bestD = 70;
      for (const v of this.entities.values()) {
        if (v === b || !v.alive) continue;
        const dd = Math.hypot(v.x - b.x, v.z - b.z);
        if (dd < bestD && this._visible(b, v)) {
          bestD = dd;
          best = v;
        }
      }
      const prev = ai.enemy;
      ai.enemy = best ? best.id : null;
      if (best && prev !== best.id) ai.seenAt = now;
    }
    const enemy = ai.enemy != null ? this.entities.get(ai.enemy) : null;
    const W = WEAPONS[b.weapon];
    const wantRange = W.pellets ? 8 : 22;

    let wishX = 0;
    let wishZ = 0;
    let speed = 5;
    if (enemy && enemy.alive) {
      const dx = enemy.x - b.x;
      const dz = enemy.z - b.z;
      const dist = Math.hypot(dx, dz);
      const ang = anglesTo(dx, enemy.y + 1.3 - (b.y + PLAYER.eye), dz);
      b.yaw = ang.yaw;
      b.pitch = ang.pitch;
      if (now >= ai.strafeT) {
        ai.strafe = r() < 0.5 ? -1 : 1;
        ai.strafeT = now + 600 + r() * 900;
      }
      const fx = dx / (dist || 1);
      const fz = dz / (dist || 1);
      const approach = dist > wantRange + 5 ? 1 : dist < wantRange - 5 ? -1 : 0;
      wishX = -fz * ai.strafe + fx * approach;
      wishZ = fx * ai.strafe + fz * approach;
      speed = 4.5;
      // reação lenta, rajadas curtas com pausa, mira imprecisa
      const burst = (now + b.id * 337) % 1600 < 650;
      if (now - ai.seenAt > 1100 && burst && dist < W.range * 0.7) {
        const err = 0.055 + dist * 0.0015;
        const o = [b.x, b.y + PLAYER.eye, b.z];
        const n = W.pellets || 1;
        const dirs = [];
        const yaw0 = b.yaw + (r() - 0.5) * 2 * err;
        const pitch0 = b.pitch + (r() - 0.5) * 2 * err;
        for (let k = 0; k < n; k++) {
          const sp = n > 1 ? W.spread : 0;
          dirs.push(dirFromAngles(yaw0 + (r() - 0.5) * 2 * sp, pitch0 + (r() - 0.5) * 2 * sp));
        }
        this.fire(b, o, dirs, now, 0);
      }
    } else {
      if (!ai.target || Math.hypot(ai.target.x - b.x, ai.target.z - b.z) < 3 || now > ai.target.until) {
        const sp = this.world.spawns[Math.floor(r() * this.world.spawns.length)];
        ai.target = { x: sp.x, z: sp.z, until: now + 25000 };
      }
      const dx = ai.target.x - b.x;
      const dz = ai.target.z - b.z;
      const dist = Math.hypot(dx, dz) || 1;
      wishX = dx / dist;
      wishZ = dz / dist;
      b.yaw = Math.atan2(-dx, -dz);
      b.pitch = 0;
      if (ai.lastPos && Math.hypot(b.x - ai.lastPos.x, b.z - ai.lastPos.z) < 0.05) {
        ai.stuck += dt;
        if (ai.stuck > 1.2) {
          ai.target = null;
          ai.stuck = 0;
          if (b.onGround) b.vy = 8;
        }
      } else ai.stuck = 0;
      ai.lastPos = { x: b.x, z: b.z };
    }
    const wl = Math.hypot(wishX, wishZ) || 1;
    const inWater = b.y + 0.9 < WATER_LEVEL;
    if (inWater) speed = 4;
    b.vx = (wishX / wl) * speed;
    b.vz = (wishZ / wl) * speed;
    if (inWater) {
      const target = b.y + 1.3 < WATER_LEVEL ? 1.5 : -0.5;
      b.vy += (target - b.vy) * Math.min(1, 4 * dt);
    } else {
      b.vy -= 24 * dt;
    }
    moveCharacter(this.world, b, dt);
    this._pushHistory(b, now);
  }
}
