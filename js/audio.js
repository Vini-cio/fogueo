// Every sound is synthesised with WebAudio: no audio files to download.

let ctx = null;
let noiseBuf = null;

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function noise(t, dur, f0, f1, gain, type = 'lowpass') {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = type;
  filt.frequency.setValueAtTime(f0, t);
  filt.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(filt).connect(g).connect(ctx.destination);
  src.start(t, Math.random() * 0.2, dur + 0.05);
}

function tone(t, dur, f0, f1, gain, type = 'sine') {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const SOUNDS = {
  shot(t) {
    noise(t, 0.22, 6000, 300, 0.9);
    tone(t, 0.16, 140, 40, 0.8, 'triangle');
    noise(t + 0.02, 0.35, 1200, 200, 0.15, 'bandpass');
  },
  empty(t) { tone(t, 0.04, 1800, 1500, 0.25, 'square'); },
  reload(t) {
    noise(t, 0.05, 3000, 2000, 0.4, 'highpass');
    noise(t + 0.35, 0.06, 2500, 1500, 0.5, 'highpass');
    tone(t + 0.36, 0.05, 600, 500, 0.15, 'square');
  },
  hit(t) { tone(t, 0.12, 1400, 1300, 0.35, 'triangle'); },
  head(t) {
    tone(t, 0.1, 1700, 1700, 0.35, 'triangle');
    tone(t + 0.08, 0.22, 2300, 2250, 0.35, 'triangle');
  },
  beep(t) { tone(t, 0.15, 880, 880, 0.3, 'square'); },
  go(t) { tone(t, 0.4, 1320, 1320, 0.35, 'square'); },
  end(t) {
    [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.12, 0.3, f, f, 0.3, 'triangle'));
  },
  join(t) { tone(t, 0.12, 660, 990, 0.25, 'triangle'); },
  hurt(t) {
    noise(t, 0.18, 900, 120, 0.9);
    tone(t, 0.25, 110, 45, 0.9, 'sine');
    tone(t + 0.02, 0.18, 320, 180, 0.2, 'sawtooth');
  },
  dead(t) {
    noise(t, 0.4, 1500, 80, 1);
    tone(t, 0.9, 220, 40, 0.6, 'sawtooth');
    tone(t + 0.15, 1.2, 70, 30, 0.8, 'sine');
  },
  respawn(t) {
    [392, 523, 784].forEach((f, i) => tone(t + i * 0.08, 0.2, f, f * 1.01, 0.25, 'triangle'));
  },
  kill(t) {
    tone(t, 0.12, 880, 880, 0.3, 'square');
    tone(t + 0.1, 0.12, 1175, 1175, 0.3, 'square');
    tone(t + 0.2, 0.3, 1568, 1568, 0.3, 'square');
  },
  heart(t) {
    tone(t, 0.12, 60, 45, 0.9, 'sine');
    tone(t + 0.18, 0.12, 55, 40, 0.7, 'sine');
  },
};

export function sfx(name) {
  if (!ctx || ctx.state !== 'running' || !SOUNDS[name]) return;
  SOUNDS[name](ctx.currentTime + 0.005);
}

export function buzz(pattern) {
  if (navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch (e) { /* not allowed yet */ }
  }
}
