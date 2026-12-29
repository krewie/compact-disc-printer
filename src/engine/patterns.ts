import type { PatternKind, PatternLayer } from '../model/types';
import { ellipsePath, rectPath, type Path } from './path';

/** What a control changes, with its lowest and highest value. */
type Control = [label: string, min: number, max: number, step: number, unit?: string];
export const PATTERNS: Record<PatternKind, { name: string; count?: Control; weight?: Control }> = {
  floor: { name: 'Grid floor', count: ['Columns', 4, 40, 1], weight: ['Line', 0.05, 3, 0.05, ' mm'] },
  checker: { name: 'Checker floor', count: ['Columns', 4, 40, 1] },
  grid: { name: 'Flat grid', count: ['Columns', 2, 80, 1], weight: ['Line', 0.05, 3, 0.05, ' mm'] },
  tiles: { name: 'Checkerboard', count: ['Columns', 2, 60, 1] },
  sun: { name: 'Striped sun', count: ['Stripes', 1, 16, 1], weight: ['Gaps', 0.1, 0.9, 0.05] },
  lines: { name: 'Scanlines', count: ['Lines', 4, 300, 1], weight: ['Thickness', 0.05, 0.95, 0.05] },
  dots: { name: 'Fading dots', count: ['Columns', 4, 60, 1], weight: ['Dot size', 0.1, 1, 0.05] },
  stars: { name: 'Sparkles', count: ['Stars', 1, 300, 1], weight: ['Size', 0.3, 12, 0.1, ' mm'] },
  triangle: { name: 'Triangle', weight: ['Border', 0, 12, 0.1, ' mm'] },
  zigzag: { name: 'Zigzag', count: ['Peaks', 1, 30, 1], weight: ['Line', 0.1, 10, 0.1, ' mm'] },
  palm: { name: 'Palm tree', count: ['Leaves', 5, 13, 1] },
  city: { name: 'Skyline', count: ['Buildings', 3, 40, 1], weight: ['Lit windows', 0, 1, 0.05] },
  column: { name: 'Column', count: ['Flutes', 2, 12, 1] },
};

type Pt = [number, number];
const area = (p: Pt[]) => p.reduce((s, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return s + x * b - a * y; }, 0);
/** All shapes wind the same way, so that overlapping ones join instead of cancelling out. */
function poly(out: Path, points: Pt[]) {
  if (points.length < 3) return;
  const p = area(points) < 0 ? [...points].reverse() : points;
  p.forEach(([x, y], i) => out.push([i ? 'L' : 'M', x, y]));
  out.push(['Z']);
}
/** Cuts a convex shape to the frame. */
function inBox(points: Pt[], w: number, h: number): Pt[] {
  const sides: [(p: Pt) => number][] = [[(p) => p[0]], [(p) => w - p[0]], [(p) => p[1]], [(p) => h - p[1]]];
  let now = points;
  for (const [dist] of sides) {
    const next: Pt[] = [];
    now.forEach((a, i) => {
      const b = now[(i + 1) % now.length], da = dist(a), db = dist(b);
      if (da >= 0) next.push(a);
      if (da >= 0 !== db >= 0) { const t = da / (da - db); next.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    });
    now = next;
  }
  return now;
}
/** Repeatable numbers from 0 to 1, so that a drawing never changes between screen and paper. */
function random(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

const DEPTH = 40;
const make: Record<PatternKind, (w: number, h: number, n: number, t: number) => Path> = {
  // The horizon is the top edge. A point at depth d sits at height h / d.
  floor(w, h, n, t) {
    const out: Path = [], tile = w / n, step = 4 / n;
    for (let i = -n * 8; i <= n * 8; i++) poly(out, inBox([[w / 2 + i * tile - t / 2, h], [w / 2 + i * tile + t / 2, h], [w / 2, 0]], w, h));
    for (let d = 1; d < DEPTH; d += step) poly(out, inBox([[0, h / d - t / d], [w, h / d - t / d], [w, h / d], [0, h / d]], w, h));
    out.push(...rectPath(0, 0, w, Math.min(t / 3, h)));
    return out;
  },
  checker(w, h, n) {
    const out: Path = [], tile = w / n, step = 4 / n;
    for (let k = 0, d = 1; d < DEPTH / 2; k++, d += step) {
      const far = d + step, reach = Math.min(200, Math.ceil((w * far) / 2 / tile));
      for (let i = -reach; i < reach; i++) {
        if ((i + k) & 1) continue;
        const x = (c: number, z: number) => w / 2 + (c * tile) / z;
        poly(out, inBox([[x(i, d), h / d], [x(i + 1, d), h / d], [x(i + 1, far), h / far], [x(i, far), h / far]], w, h));
      }
    }
    return out;
  },
  grid(w, h, n, t) {
    const out: Path = [], s = (w - t) / n;
    for (let i = 0; i <= n; i++) out.push(...rectPath(i * s, 0, t, h));
    for (let y = 0; y + t <= h + 1e-6; y += s) out.push(...rectPath(0, y, w, t));
    return out;
  },
  tiles(w, h, n) {
    const out: Path = [], s = w / n;
    for (let y = 0; y * s < h - 1e-6; y++) for (let x = y & 1; x < n; x += 2) out.push(...rectPath(x * s, y * s, s, Math.min(s, h - y * s)));
    return out;
  },
  sun(w, h, n, t) {
    const out: Path = [];
    const band = (a: number, b: number) => {
      const left: Pt[] = [], right: Pt[] = [];
      for (let i = 0; i <= 40; i++) {
        const y = a + ((b - a) * i) / 40, half = Math.sqrt(Math.max(0, 1 - (2 * y - 1) ** 2)) / 2;
        left.push([(0.5 - half) * w, y * h]); right.push([(0.5 + half) * w, y * h]);
      }
      poly(out, [...right, ...left.reverse()]);
    };
    const top = 0.42, s = (1 - top) / n;
    band(0, top);
    // The gaps widen toward the bottom of the sun.
    for (let i = 0; i < n; i++) band(top + s * (i + t * (0.35 + (0.65 * (i + 1)) / n)), top + s * (i + 1));
    return out;
  },
  lines(w, h, n, t) {
    const out: Path = [];
    for (let i = 0; i < n; i++) out.push(...rectPath(0, (i * h) / n, w, (t * h) / n));
    return out;
  },
  dots(w, h, n, t) {
    const out: Path = [], s = w / n, rows = Math.max(1, Math.floor(h / s));
    for (let y = 0; y < rows; y++) {
      const r = (s / 2) * t * ((y + 1) / rows);
      for (let x = 0; x < n; x++) out.push(...ellipsePath((x + 0.5) * s, (y + 0.5) * s, r, r));
    }
    return out;
  },
  stars(w, h, n, t) {
    const out: Path = [], r = random(4242);
    for (let i = 0; i < n; i++) {
      const size = Math.min(w, h, t * (0.25 + 0.75 * r() ** 3)) / 2;
      const x = size + r() * (w - 2 * size), y = size + r() * (h - 2 * size), k = size * 0.1;
      out.push(['M', x, y - size], ['Q', x + k, y - k, x + size, y], ['Q', x + k, y + k, x, y + size], ['Q', x - k, y + k, x - size, y], ['Q', x - k, y - k, x, y - size], ['Z']);
    }
    return out;
  },
  triangle(w, h, _n, t) {
    const outer: Pt[] = [[w / 2, 0], [w, h], [0, h]];
    const out: Path = [];
    poly(out, outer);
    const a = Math.hypot(w / 2, h), inradius = (w * h) / (w + 2 * a);
    if (t > 0 && t < inradius) {
      const cy = h - inradius, k = 1 - t / inradius;
      // The hole winds the other way.
      const hole = outer.map(([x, y]): Pt => [w / 2 + (x - w / 2) * k, cy + (y - cy) * k]).reverse();
      hole.forEach(([x, y], i) => out.push([i ? 'L' : 'M', x, y]));
      out.push(['Z']);
    }
    return out;
  },
  zigzag(w, h, n, t) {
    const line = Math.min(t, h * 0.9), top: Pt[] = [], bottom: Pt[] = [];
    for (let i = 0; i <= n * 2; i++) { const x = (i * w) / (n * 2), y = i % 2 ? 0 : h - line; top.push([x, y]); bottom.push([x, y + line]); }
    const out: Path = [];
    poly(out, [...top, ...bottom.reverse()]);
    return out;
  },
  palm(w, h, n) {
    const out: Path = [], X = (x: number) => x * w, Y = (y: number) => y * h;
    const crown: Pt = [0.52, 0.27];
    const left: Pt[] = [], right: Pt[] = [];
    for (let i = 0; i <= 24; i++) {
      const u = i / 24, x = 0.4 + (crown[0] - 0.4) * (1 - (1 - u) ** 2), y = 1 - (1 - crown[1]) * u;
      const half = 0.03 - 0.016 * u + (i % 2 ? 0.003 : 0);
      left.push([X(x - half), Y(y)]); right.push([X(x + half), Y(y)]);
    }
    poly(out, [...left, ...right.reverse()]);
    for (let i = 0; i < n; i++) {
      // Leaves fan from the lower left over the top to the lower right, and droop at the tip.
      const a = Math.PI * (1.12 - (1.24 * i) / (n - 1)), reach = 0.4 + 0.07 * Math.sin(i * 2.4);
      const tip: Pt = [crown[0] + Math.cos(a) * reach * 0.97, crown[1] - Math.sin(a) * reach * 0.62 + 0.13 + 0.05 * Math.abs(Math.cos(a))];
      const bend: Pt = [crown[0] + Math.cos(a) * reach * 0.62, crown[1] - Math.sin(a) * reach * 0.66 - 0.06];
      const at = (t: number): Pt => [0, 1].map((k) => (1 - t) ** 2 * crown[k] + 2 * t * (1 - t) * bend[k] + t * t * tip[k]) as Pt;
      const steps = 11, dir = Math.cos(a) < 0 ? -1 : 1;
      for (let j = 0; j < steps; j++) {
        // Each leaf is a row of blades hanging from its rib.
        const [x0, y0] = at(j / steps), [x1, y1] = at((j + 1.25) / (steps + 0.25));
        const len = 0.105 * Math.sin(Math.PI * Math.min(1, 0.22 + (0.72 * (j + 1)) / steps));
        poly(out, [[X(x0), Y(y0 - 0.006)], [X(x1), Y(y1 - 0.004)], [X(x1 + dir * 0.012), Y(y1 + len)], [X(x0 + (x1 - x0) * 0.3), Y(y0 + 0.012)]]);
      }
    }
    return out;
  },
  city(w, h, n, t) {
    const out: Path = [], r = random(77 + n), widths = Array.from({ length: n }, () => 0.6 + r());
    const total = widths.reduce((a, b) => a + b, 0), cell = Math.min((w / n) * 0.22, h / 14);
    let x = 0;
    for (const k of widths) {
      const bw = (k / total) * w, top = h * (0.62 * r() ** 1.3), cols = Math.floor(bw / cell / 1.15) - 1;
      // A hair of overlap hides the seams between neighbours.
      out.push(...rectPath(x, top, Math.min(bw + 0.02, w - x), h - top));
      const pad = (bw - cols * cell) / 2;
      for (let y = top + cell; y + cell < h; y += cell * 1.3) for (let c = 0; c < cols; c++) {
        if (r() > t) continue;
        const wx = x + pad + (c + 0.2) * cell, ww = cell * 0.6, hh = cell * 0.65;
        // Windows wind the other way, so what is behind shows through.
        out.push(['M', wx, y], ['L', wx, y + hh], ['L', wx + ww, y + hh], ['L', wx + ww, y], ['Z']);
      }
      x += bw;
    }
    return out;
  },
  column(w, h, n) {
    const out: Path = [];
    const slab = (inset: number, y: number, hh: number) => out.push(...rectPath(inset * w, y * h, (1 - 2 * inset) * w, hh * h));
    slab(0, 0, 0.035); slab(0.05, 0.042, 0.02); slab(0.1, 0.069, 0.02);
    slab(0.1, 0.91, 0.02); slab(0.05, 0.937, 0.022); slab(0, 0.966, 0.034);
    const room = 0.68 * w, s = room / n;
    for (let i = 0; i < n; i++) out.push(...rectPath(0.16 * w + (i + 0.12) * s, 0.098 * h, s * 0.76, 0.803 * h));
    return out;
  },
};

const cache = new Map<string, Path>();
/** The drawing in the layer's own frame. Everything but outlines stays inside it. */
export function patternPath(l: Pick<PatternLayer, 'pattern' | 'w' | 'h' | 'count' | 'weight'>): Path {
  const key = [l.pattern, l.w, l.h, l.count, l.weight].join();
  let p = cache.get(key);
  if (!p) {
    if (cache.size > 200) cache.clear();
    cache.set(key, (p = make[l.pattern](l.w, l.h, Math.max(l.pattern === 'palm' ? 2 : 1, Math.round(l.count)), l.weight)));
  }
  return p;
}
