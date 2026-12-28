import type { Rect } from '../engine/path';
import { layerBounds } from '../engine/scene';
import { safeRect } from '../model/geometry';
import type { Geometry, Layer } from '../model/types';

export interface SnapTargets { x: number[]; y: number[] }
export function snapTargets(g: Geometry, others: Layer[]): SnapTargets {
  const x = [-g.bleed, 0, g.w / 2, g.w, g.w + g.bleed], y = [-g.bleed, 0, g.h / 2, g.h, g.h + g.bleed];
  const add = (r: Rect, centre = true) => { x.push(r.x, r.x + r.w); y.push(r.y, r.y + r.h); if (centre) { x.push(r.x + r.w / 2); y.push(r.y + r.h / 2); } };
  for (const r of g.regions) { add(r); if (r.kind === 'panel') add(safeRect(r), false); }
  for (const l of others) if (l.visible) add(layerBounds(l));
  return { x, y };
}

/** The smallest shift that puts one of `points` on a target, or null when none is near. */
export function nearest(points: number[], targets: number[], reach: number): { d: number; at: number } | null {
  let best: { d: number; at: number } | null = null;
  for (const p of points) for (const t of targets) {
    const d = t - p;
    if (Math.abs(d) <= reach && (!best || Math.abs(d) < Math.abs(best.d) - 1e-9)) best = { d, at: t };
  }
  return best;
}
