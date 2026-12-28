import standard from '../profiles/standard.json';
import sjb from '../profiles/sjb-standard.json';
import { ellipsePath, rectPath, type Path, type Rect } from '../engine/path';
import type { CaseProfile, Geometry, Project, RearShape, Region, SurfaceId } from './types';

export const PROFILES = [standard, sjb] as unknown as CaseProfile[];
export const DISC_SIZE = 120;

export const rearShape = (p: Pick<Project, 'profile' | 'rearShape'>): RearShape =>
  p.profile.rears.find((r) => r.id === p.rearShape) ?? p.profile.rears[0];

/** The one source of physical measurements for the editor, snapping, checks and export. */
export function getGeometry(p: Project, id: SurfaceId): Geometry {
  const { w, h } = p.profile.front;
  const base = { id, intricate: false, keepouts: [], bleed: p.bleed };
  const page = (n: string, x: number): Region => ({ id: `page-${n}`, name: `Page ${n}`, kind: 'panel', x, y: 0, w, h });
  switch (id) {
    case 'front':
      return { ...base, name: 'Front', w, h, trim: rectPath(0, 0, w, h), folds: [],
        regions: [{ id: 'panel', name: 'Front', kind: 'panel', x: 0, y: 0, w, h }] };
    case 'booklet-outside':
    case 'booklet-inside': {
      const outside = id === 'booklet-outside';
      return { ...base, name: outside ? 'Booklet outside' : 'Booklet inside', w: w * 2, h, trim: rectPath(0, 0, w * 2, h),
        folds: [{ x1: w, y1: 0, x2: w, y2: h }],
        regions: outside ? [page('4', 0), page('1', w)] : [page('2', 0), page('3', w)] };
    }
    case 'rear': {
      const r = rearShape(p);
      return { ...base, name: 'Back and spines', w: r.w, h: r.h, trim: r.outline, intricate: r.intricate,
        folds: r.folds, regions: r.regions, keepouts: r.keepouts };
    }
    case 'obi': {
      const { back, spine, front, height } = p.obi;
      const total = back + spine + front;
      return { ...base, name: 'Obi', w: total, h: height, trim: rectPath(0, 0, total, height),
        folds: [{ x1: back, y1: 0, x2: back, y2: height }, { x1: back + spine, y1: 0, x2: back + spine, y2: height }],
        regions: [
          { id: 'obi-back', name: 'Rear flap', kind: 'panel', x: 0, y: 0, w: back, h: height },
          { id: 'obi-spine', name: 'Obi spine', kind: 'edge', x: back, y: 0, w: spine, h: height, textAngle: 90 },
          { id: 'obi-front', name: 'Front band', kind: 'panel', x: back + spine, y: 0, w: front, h: height },
        ] };
    }
    case 'disc':
      return { ...base, name: 'Disc', w: DISC_SIZE, h: DISC_SIZE, bleed: 0, folds: [],
        trim: ellipsePath(60, 60, 60, 60),
        regions: [{ id: 'panel', name: 'Disc', kind: 'panel', x: 0, y: 0, w: DISC_SIZE, h: DISC_SIZE }] };
  }
}

export function discRing(inner: number, outer: number): Path {
  return [...ellipsePath(60, 60, outer / 2, outer / 2), ...ellipsePath(60, 60, inner / 2, inner / 2)];
}

export function discError(inner: number, outer: number): string | null {
  if (!Number.isFinite(inner) || !Number.isFinite(outer)) return 'Enter both diameters as numbers.';
  if (inner <= 0) return 'The inner diameter must be more than 0 mm.';
  if (outer > DISC_SIZE) return 'The outer diameter cannot be more than 120 mm.';
  if (inner >= outer) return 'The inner diameter must be smaller than the outer diameter.';
  return null;
}

/** Surfaces the user can edit for the current project settings, in tab order. */
export function activeSurfaces(p: Project): SurfaceId[] {
  return [
    ...(p.frontMode === 'booklet' ? (['booklet-outside', 'booklet-inside'] as const) : (['front'] as const)),
    'rear', ...(p.useObi ? (['obi'] as const) : []), ...(p.useDisc ? (['disc'] as const) : []),
  ];
}

export const bleedRect = (g: Geometry): Rect => ({ x: -g.bleed, y: -g.bleed, w: g.w + 2 * g.bleed, h: g.h + 2 * g.bleed });

/** A region grown into the bleed on every side where it touches the edge of the piece. */
export function regionWithBleed(g: Geometry, r: Rect): Rect {
  const e = 0.01, b = g.bleed;
  const l = r.x <= e ? b : 0, t = r.y <= e ? b : 0;
  const rt = r.x + r.w >= g.w - e ? b : 0, bt = r.y + r.h >= g.h - e ? b : 0;
  return { x: r.x - l, y: r.y - t, w: r.w + l + rt, h: r.h + t + bt };
}

export const safeRect = (r: Region): Rect => {
  const m = r.kind === 'edge' ? 0.75 : 3;
  return { x: r.x + m, y: r.y + m, w: Math.max(0, r.w - 2 * m), h: Math.max(0, r.h - 2 * m) };
};
