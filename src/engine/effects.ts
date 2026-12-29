import type { Effects } from '../model/types';

export const hasEffects = (e?: Effects) => !!e && Object.values(e).some((v) => v !== undefined && v !== 0);
/** Pictures with these are too noisy to compress without loss. */
export const isNoisy = (e?: Effects) => !!(e?.grain || e?.tape);

export const EFFECT_PRESETS: { name: string; effects: Effects }[] = [
  { name: 'VHS', effects: { tape: 0.5, shift: 3, scanlines: { count: 240, amount: 0.3 }, grain: 0.15 } },
  { name: 'Broken tape', effects: { tape: 1, shift: 12, scanlines: { count: 180, amount: 0.4 }, grain: 0.3 } },
  { name: 'Pink and teal', effects: { duotone: ['#0b4f6c', '#ff9ad5'], grain: 0.08 } },
  { name: 'Sunset', effects: { duotone: ['#2b0b57', '#ffb36b'], grain: 0.08 } },
  { name: 'Night drive', effects: { duotone: ['#07051f', '#ff4fd8'], scanlines: { count: 200, amount: 0.25 }, shift: 4 } },
  { name: 'Halftone', effects: { halftone: { cells: 110 } } },
  { name: 'Manga dots', effects: { duotone: ['#3a1078', '#ffe3f4'], halftone: { cells: 90 } } },
  { name: 'Old computer', effects: { dither: { cells: 220, levels: 4 } } },
  { name: 'Two-colour pixels', effects: { duotone: ['#1b1464', '#7dffea'], dither: { cells: 180, levels: 2 } } },
];

const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21].map((v) => (v + 0.5) / 64);
/** The same cell always gives the same value from 0 to 1, so the noise on paper is the noise on screen. */
function noise(x: number, y: number) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Noise that changes gradually along one line. */
function drift(v: number, seed: number) {
  const i = Math.floor(v), f = v - i, s = f * f * (3 - 2 * f);
  return (noise(i, seed) * (1 - s) + noise(i + 1, seed) * s) * 2 - 1;
}
const COS = Float32Array.from({ length: 1025 }, (_, i) => Math.cos((i / 1024) * 2 * Math.PI));
const wave = (v: number) => COS[((v - Math.floor(v)) * 1024) | 0];
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Applies the effects to RGBA pixels in place. All sizes follow the longest side, whatever the resolution. */
export function applyEffects(px: Uint8ClampedArray, w: number, h: number, e: Effects) {
  const long = Math.max(w, h), grey = !!e.duotone;
  if (grey) for (let i = 0; i < px.length; i += 4) px[i] = px[i + 1] = px[i + 2] = px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114;

  if (e.dither) {
    const size = Math.max(1, long / e.dither.cells), steps = e.dither.levels - 1;
    const cols = Math.ceil(w / size), rows = Math.ceil(h / size);
    const sum = new Float64Array(cols * rows * 5);
    const col = Int32Array.from({ length: w }, (_, x) => Math.min(cols - 1, Math.floor((x + 0.5) / size)));
    const row = (y: number) => Math.min(rows - 1, Math.floor((y + 0.5) / size));
    for (let y = 0, i = 0; y < h; y++) for (let x = 0, r = row(y) * cols; x < w; x++, i += 4) {
      const k = (r + col[x]) * 5, a = px[i + 3];
      sum[k] += px[i] * a; sum[k + 1] += px[i + 1] * a; sum[k + 2] += px[i + 2] * a; sum[k + 3] += a; sum[k + 4]++;
    }
    const cell = new Uint8ClampedArray(cols * rows * 4);
    for (let c = 0; c < cols * rows; c++) {
      const k = c * 5, a = sum[k + 3], t = BAYER[(Math.floor(c / cols) % 8) * 8 + ((c % cols) % 8)];
      for (let j = 0; j < 3; j++) cell[c * 4 + j] = a ? (Math.min(steps, Math.floor((sum[k + j] / a / 255) * steps + t)) / steps) * 255 : 0;
      cell[c * 4 + 3] = sum[k + 4] && a / sum[k + 4] > 127 ? 255 : 0;
    }
    for (let y = 0, i = 0; y < h; y++) for (let x = 0, r = row(y) * cols; x < w; x++, i += 4) {
      const k = (r + col[x]) * 4;
      px[i] = cell[k]; px[i + 1] = cell[k + 1]; px[i + 2] = cell[k + 2]; px[i + 3] = cell[k + 3];
    }
  }

  if (e.halftone) {
    const f = e.halftone.cells / long, sharp = Math.max(1, 0.45 / f);
    // Each ink has its own screen angle, as in offset printing. One ink uses 45°.
    const angles = (grey ? [45, 45, 45] : [15, 75, 0]).map((a) => [Math.cos((a * Math.PI) / 180) * f, Math.sin((a * Math.PI) / 180) * f]);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      for (let j = 0; j < 3; j++) {
        if (j && grey) { px[i + j] = px[i]; continue; }
        const [c, s] = angles[j];
        const dot = 0.5 - (wave((x + 0.5) * c + (y + 0.5) * s) + wave((y + 0.5) * c - (x + 0.5) * s)) * 0.25;
        // At 0 and 1 the dots close up or vanish completely.
        px[i + j] = ((px[i + j] / 255) * 1.04 - 0.02 - (1 - dot)) * sharp * 255 + 127.5;
      }
    }
  }

  if (e.duotone) {
    const [a, b] = e.duotone.map(channels);
    for (let i = 0; i < px.length; i += 4) { const v = px[i] / 255; for (let j = 0; j < 3; j++) px[i + j] = a[j] + (b[j] - a[j]) * v; }
  }

  if (e.tape || e.shift) {
    const tape = e.tape ?? 0, split = ((e.shift ?? 0) / 1000) * long, smear = Math.round(tape * 0.018 * long);
    const line = new Uint8ClampedArray(w * 4), red = new Float32Array(w), blue = new Float32Array(w);
    const at = (x: number) => Math.max(0, Math.min(w - 1, Math.round(x))) * 4;
    for (let y = 0, o = 0; y < h; y++, o += w * 4) {
      line.set(px.subarray(o, o + w * 4));
      // Tape has about 480 picture lines, and everything in one of them moves together.
      const v = Math.floor((y / long) * 480), place = (v / 480) * (long / h);
      let offset = 0, damage = 0;
      if (tape) {
        for (const [centre, size] of [[0.17, 0.012], [0.58, 0.008], [0.93, 0.035]]) damage = Math.max(damage, 1 - Math.abs(place - centre) / size);
        offset = (drift(v / 26, 1) * 0.004 + drift(v / 3, 2) * 0.0015 + damage * drift(v / 2, 3) * 0.05) * tape * long;
        // Tape stores colour far more coarsely than brightness, so it trails to the right.
        let r = 0, b = 0;
        const n = smear + 1;
        for (let x = -smear; x < w; x++) {
          const k = at(x), old = at(x - n), luma = (i: number) => line[i] * 0.299 + line[i + 1] * 0.587 + line[i + 2] * 0.114;
          if (x === -smear) { r = (line[0] - luma(0)) * n; b = (line[2] - luma(0)) * n; }
          else { r += line[k] - luma(k) - line[old] + luma(old); b += line[k + 2] - luma(k) - line[old + 2] + luma(old); }
          if (x >= 0) { red[x] = r / n; blue[x] = b / n; }
        }
      }
      for (let x = 0; x < w; x++) {
        const i = o + x * 4, g = at(x + offset), r = at(x + offset - split), b = at(x + offset + split);
        if (tape) {
          const y0 = (k: number) => line[k] * 0.299 + line[k + 1] * 0.587 + line[k + 2] * 0.114;
          px[i] = y0(r) + red[r / 4];
          px[i + 2] = y0(b) + blue[b / 4];
          px[i + 1] = y0(g) - (0.299 * red[g / 4] + 0.114 * blue[g / 4]) / 0.587;
          if (damage > 0 && noise(Math.floor((x / long) * 160), v * 7 + 5) > 1 - 0.3 * damage * tape) px[i] = px[i + 1] = px[i + 2] = 235;
        } else { px[i] = line[r]; px[i + 1] = line[g + 1]; px[i + 2] = line[b + 2]; }
        px[i + 3] = Math.max(line[r + 3], line[g + 3], line[b + 3]);
      }
    }
  }

  if (e.scanlines || e.grain) {
    const lines = e.scanlines, grain = (e.grain ?? 0) * 150, f = lines ? lines.count / long : 0, fine = 1600 / long;
    for (let y = 0, i = 0; y < h; y++) {
      const dark = lines ? 1 - lines.amount * (0.5 + 0.5 * wave((y + 0.5) * f)) : 1, gy = Math.floor(y * fine);
      for (let x = 0; x < w; x++, i += 4) {
        const add = grain ? (noise(Math.floor(x * fine), gy) - 0.5) * grain : 0;
        px[i] = px[i] * dark + add; px[i + 1] = px[i + 1] * dark + add; px[i + 2] = px[i + 2] * dark + add;
      }
    }
  }
}
