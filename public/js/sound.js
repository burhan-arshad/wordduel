// Lightweight synthesized sound effects (no audio files, no network).
import { ls } from './ui.js';
let ctx = null;
let enabled = true;
let muted = ls.get('wd_sfx_muted') === '1';

function ac() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}
document.addEventListener('pointerdown', () => ac(), { once: true, passive: true });

function tone(freq, start, dur, type = 'sine', vol = 0.12) {
  const c = ac();
  if (!c || c.state !== 'running') return;
  const t0 = c.currentTime + start;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
const play = (fn) => () => { if (enabled && !muted) fn(); };

export const sfx = {
  correct: play(() => { tone(660, 0, 0.14, 'triangle'); tone(880, 0.1, 0.2, 'triangle'); }),
  wrong: play(() => { tone(220, 0, 0.18, 'sawtooth', 0.07); tone(150, 0.12, 0.25, 'sawtooth', 0.07); }),
  turn: play(() => { tone(659, 0, 0.16, 'triangle', 0.22); tone(880, 0.14, 0.2, 'triangle', 0.22); tone(1175, 0.3, 0.32, 'triangle', 0.22); }),
  hint: play(() => { tone(740, 0, 0.12, 'sine'); tone(988, 0.12, 0.2, 'sine'); }),
  chat: play(() => tone(880, 0, 0.08, 'sine', 0.06)),
  drop: play(() => { tone(300, 0, 0.08, 'triangle', 0.14); tone(180, 0.07, 0.1, 'sine', 0.14); }),
  tick: play(() => tone(700, 0, 0.05, 'square', 0.05)),
  go: play(() => { tone(880, 0, 0.12, 'triangle', 0.18); tone(1320, 0.1, 0.22, 'triangle', 0.18); }),
  start: play(() => { [392, 523, 659].forEach((f, i) => tone(f, i * 0.09, 0.18, 'triangle')); }),
  win: play(() => { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3, 'triangle', 0.14)); }),
  lose: play(() => { [392, 330, 262].forEach((f, i) => tone(f, i * 0.16, 0.3, 'sine', 0.1)); }),
};
export const setSfxEnabled = (v) => { enabled = v; };
export const isSfxMuted = () => muted;
export const setSfxMuted = (v) => { muted = v; ls.set('wd_sfx_muted', v ? '1' : '0'); };
