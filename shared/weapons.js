// Armas compartilhadas (cliente prevê, servidor valida).
export const WEAPONS = {
  ar: {
    name: 'Fuzil AR', short: 'AR', slot: 1,
    damage: 28, headMult: 3.5, interval: 105, mag: 30, reserve: 120, reload: 2100,
    auto: true, range: 250, spread: 0.006, moveSpread: 0.03, adsFov: 52, recoil: 0.011,
  },
  smg: {
    name: 'Submetralhadora', short: 'SMG', slot: 2,
    damage: 19, headMult: 2.5, interval: 70, mag: 35, reserve: 140, reload: 1800,
    auto: true, range: 120, spread: 0.012, moveSpread: 0.015, adsFov: 58, recoil: 0.007,
  },
  shotgun: {
    name: 'Escopeta', short: 'ESC', slot: 3,
    damage: 13, headMult: 1.6, interval: 850, mag: 6, reserve: 30, reload: 2400,
    auto: false, range: 45, spread: 0.06, moveSpread: 0.01, adsFov: 62, recoil: 0.06,
    pellets: 9, falloffStart: 8, falloffEnd: 40,
  },
  sniper: {
    name: 'Sniper', short: 'SNP', slot: 4,
    damage: 95, headMult: 2.5, interval: 1300, mag: 5, reserve: 20, reload: 3000,
    auto: false, range: 400, spread: 0.0004, moveSpread: 0.06, hipSpread: 0.07,
    adsFov: 18, recoil: 0.05, scope: true,
  },
  pistol: {
    name: 'Pistola', short: 'PST', slot: 5,
    damage: 24, headMult: 3, interval: 160, mag: 12, reserve: 60, reload: 1400,
    auto: false, range: 150, spread: 0.008, moveSpread: 0.02, adsFov: 60, recoil: 0.02,
  },
};

Object.assign(WEAPONS, {
  lmg: {
    name: 'Metralhadora', short: 'LMG', slot: 6,
    damage: 22, headMult: 2.5, interval: 90, mag: 80, reserve: 160, reload: 4000,
    auto: true, range: 220, spread: 0.014, moveSpread: 0.045, adsFov: 55, recoil: 0.009,
  },
  dmr: {
    name: 'Rifle DMR', short: 'DMR', slot: 7,
    damage: 48, headMult: 2.3, interval: 320, mag: 10, reserve: 40, reload: 2300,
    auto: false, range: 320, spread: 0.002, moveSpread: 0.03, adsFov: 35, recoil: 0.03,
  },
  revolver: {
    name: 'Revólver', short: 'REV', slot: 8,
    damage: 52, headMult: 2.2, interval: 550, mag: 6, reserve: 30, reload: 2200,
    auto: false, range: 120, spread: 0.006, moveSpread: 0.015, adsFov: 60, recoil: 0.06,
  },
});

export const WEAPON_ORDER = ['ar', 'smg', 'shotgun', 'sniper', 'pistol', 'lmg', 'dmr', 'revolver'];

export function freshAmmo() {
  const a = {};
  for (const k of WEAPON_ORDER) a[k] = { mag: WEAPONS[k].mag, res: WEAPONS[k].reserve };
  return a;
}

// Dano de um projétil a uma distância (queda da escopeta)
export function damageAt(W, dist, head) {
  let dmg = W.damage * (head ? W.headMult : 1);
  if (W.falloffStart !== undefined) {
    const k = Math.min(1, Math.max(0, (dist - W.falloffStart) / (W.falloffEnd - W.falloffStart)));
    dmg *= 1 - 0.65 * k;
  }
  return Math.round(dmg);
}

export const MAX_HP = 100;
export const MAX_SHIELD = 100;
export const SHIELD_DELAY = 5000; // ms sem levar dano para o escudo recarregar
export const SHIELD_REGEN = 25; // por segundo
export const NADES_START = 3;
export const NADE_COOLDOWN = 900;
export const RESPAWN_MS = 3000;
export const INTERP_MS = 100;
export const TICK_MS = 50;
