// Sons sintetizados (sem arquivos externos).
let ctx = null;
let noiseBuf = null;
let master = null;

export function initAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function env(gainNode, t, peak, decay) {
  gainNode.gain.setValueAtTime(0.0001, t);
  gainNode.gain.exponentialRampToValueAtTime(peak, t + 0.005);
  gainNode.gain.exponentialRampToValueAtTime(0.0001, t + decay);
}

export function playShot(weapon, volume = 1) {
  if (!ctx || volume < 0.01) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  const P = {
    sniper: [2500, 0.5, 120], shotgun: [1800, 0.35, 90], pistol: [4200, 0.12, 170], smg: [4600, 0.09, 190],
  }[weapon] || [3200, 0.16, 160];
  filt.frequency.value = P[0];
  const g = ctx.createGain();
  const decay = P[1];
  env(g, t, 0.9 * volume, decay);
  src.connect(filt).connect(g).connect(master);
  src.start(t);
  src.stop(t + decay + 0.05);
  // "soco" grave
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(P[2], t);
  o.frequency.exponentialRampToValueAtTime(40, t + 0.12);
  const og = ctx.createGain();
  env(og, t, 0.8 * volume, 0.14);
  o.connect(og).connect(master);
  o.start(t);
  o.stop(t + 0.2);
}

function beep(freq, dur, vol, type = 'square', when = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  env(g, t, vol, dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export function playHit(head) {
  if (head) {
    beep(1800, 0.18, 0.25, 'triangle');
    beep(2400, 0.2, 0.15, 'triangle', 0.03);
  } else {
    beep(900, 0.06, 0.15, 'square');
  }
}

export function playKill() {
  beep(660, 0.12, 0.2, 'triangle');
  beep(990, 0.18, 0.2, 'triangle', 0.1);
}

export function playHurt() {
  beep(180, 0.15, 0.25, 'sawtooth');
}

export function playEmpty() {
  beep(2000, 0.03, 0.1, 'square');
}

export function playReload() {
  beep(500, 0.05, 0.1, 'square');
  beep(700, 0.05, 0.1, 'square', 0.15);
}

export function playBoom(volume = 1) {
  if (!ctx || volume < 0.01) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(1200, t);
  filt.frequency.exponentialRampToValueAtTime(120, t + 0.6);
  const g = ctx.createGain();
  env(g, t, 1.2 * volume, 0.6);
  src.connect(filt).connect(g).connect(master);
  src.start(t);
  src.stop(t + 0.62);
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(90, t);
  o.frequency.exponentialRampToValueAtTime(30, t + 0.5);
  const og = ctx.createGain();
  env(og, t, 1.0 * volume, 0.5);
  o.connect(og).connect(master);
  o.start(t);
  o.stop(t + 0.55);
}

export function playThrow() {
  beep(300, 0.08, 0.08, 'triangle');
}

export function playShield() {
  beep(520, 0.12, 0.08, 'sine');
  beep(780, 0.15, 0.08, 'sine', 0.08);
}

export function playSplash() {
  if (!ctx) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.value = 800;
  const g = ctx.createGain();
  env(g, t, 0.4, 0.4);
  src.connect(filt).connect(g).connect(master);
  src.start(t);
  src.stop(t + 0.45);
}
