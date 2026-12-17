// Generates three ORIGINAL instrumental loops (synthesized sine/triangle pads) so the project ships with
// music that has no third-party copyright. Run: npm run music:generate
import { writeFileSync, mkdirSync } from 'node:fs';
const SR = 22050;
const out = new URL('../public/music/', import.meta.url);
mkdirSync(out, { recursive: true });
const hz = (m) => 440 * 2 ** ((m - 69) / 12);

function render({ bpm, bars, chords, melody, wave, lead }) {
  const beat = 60 / bpm, total = Math.floor(SR * beat * 4 * bars);
  const buf = new Float32Array(total);
  const osc = (f, t, kind) => kind === 'tri' ? 2 / Math.PI * Math.asin(Math.sin(2 * Math.PI * f * t)) : Math.sin(2 * Math.PI * f * t);
  chords.forEach((chord, bar) => {
    const start = Math.floor(bar * 4 * beat * SR), len = Math.floor(4 * beat * SR);
    for (let i = 0; i < len && start + i < total; i++) {
      const t = i / SR, env = Math.min(1, t / 0.4) * Math.min(1, (len / SR - t) / 0.6);
      let v = 0;
      for (const n of chord) v += osc(hz(n), t, wave) * 0.12;
      buf[start + i] += v * env;
    }
  });
  melody.forEach(([note, startBeat, durBeats]) => {
    const start = Math.floor(startBeat * beat * SR), len = Math.floor(durBeats * beat * SR);
    for (let i = 0; i < len && start + i < total; i++) {
      const t = i / SR, env = Math.min(1, t / 0.02) * Math.exp(-2.2 * t / (len / SR));
      buf[start + i] += osc(hz(note), t, lead) * 0.16 * env;
    }
  });
  // fade the loop edges so it loops without a click
  const fade = Math.floor(SR * 0.05);
  for (let i = 0; i < fade; i++) { buf[i] *= i / fade; buf[total - 1 - i] *= i / fade; }
  return buf;
}
function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.max(-1, Math.min(1, s)) * 32000, i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
const tracks = {
  'ambient-drift': { bpm: 70, bars: 8, wave: 'sine', lead: 'tri',
    chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60], [50, 53, 57], [52, 56, 59]],
    melody: [[76, 0, 2], [72, 4, 2], [69, 8, 3], [71, 12, 2], [76, 16, 2], [74, 20, 2], [72, 24, 3], [71, 28, 3]] },
  'night-pulse': { bpm: 96, bars: 8, wave: 'tri', lead: 'sine',
    chords: [[50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 49, 52], [50, 53, 57], [46, 50, 53], [43, 46, 50], [45, 49, 52]],
    melody: [[69, 0, 1], [72, 1, 1], [74, 2, 2], [72, 4, 1], [69, 5, 1], [65, 6, 2], [67, 8, 1], [70, 9, 1], [72, 10, 2], [70, 12, 1], [67, 13, 1], [64, 14, 2]] },
  'sunrise-keys': { bpm: 84, bars: 8, wave: 'sine', lead: 'tri',
    chords: [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62], [53, 57, 60], [55, 59, 62]],
    melody: [[79, 0, 1], [76, 1, 1], [72, 2, 2], [74, 4, 1], [76, 5, 1], [79, 6, 2], [77, 8, 1], [74, 9, 1], [71, 10, 2], [72, 12, 4]] },
};
for (const [name, cfg] of Object.entries(tracks)) {
  const file = new URL(`${name}.wav`, out);
  writeFileSync(file, wav(render(cfg)));
  console.log('wrote', file.pathname);
}
