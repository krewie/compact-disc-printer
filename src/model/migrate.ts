import { pathBounds, rectPath, transformPath, boxMatrix } from '../engine/path';
import { newEdgeText, surfaceOf } from './factory';
import { bleedRect, getGeometry } from './geometry';
import type { CaseProfile, Geometry, Layer, Project, SurfaceId, TextLayer } from './types';

function shift(l: Layer, dx: number, dy: number): Layer {
  const moved = { ...l, x: l.x + dx, y: l.y + dy };
  return moved.type === 'group' ? { ...moved, children: moved.children.map((c) => shift(c, dx, dy)) } : moved;
}
export { shift as shiftLayer };

/** True while an edge text still has the spacing and alignment that it was made with. */
const asMade = (l: TextLayer, g: Geometry) => {
  const r = g.regions.find((e) => e.id === l.edge), made = r && newEdgeText(r, g.keepouts);
  return !!made && made.tracking === l.tracking && made.align === l.align;
};

function refit(layers: Layer[], from: Geometry, to: Geometry): Layer[] {
  const panel = (g: Geometry) => g.regions.find((r) => r.id === 'panel') ?? { x: 0, y: 0, w: g.w, h: g.h };
  const a = panel(from), b = panel(to);
  const dx = b.x + b.w / 2 - a.x - a.w / 2, dy = b.y + b.h / 2 - a.y - a.h / 2;
  const out: Layer[] = [];
  for (const l of layers) {
    if (l.type === 'text' && l.edge === 'panel') { out.push(shift(l, b.x - a.x, b.y + b.h - a.y - a.h)); continue; }
    if (l.type === 'text' && l.edge) {
      const r = to.regions.find((e) => e.id === l.edge);
      if (r) { const { x, y, w, h, rot, size, tracking, align } = newEdgeText(r, to.keepouts); out.push({ ...l, ...(asMade(l, from) ? { tracking, align } : {}), ...(l.link?.active ? { size } : {}), x, y, w, h, rot: l.rot === rot || (l.rot + 180) % 360 === (rot + 360) % 360 ? l.rot : rot }); }
      continue;
    }
    const box = l.type === 'group' ? null : pathBounds(transformPath(rectPath(0, 0, l.w, l.h), boxMatrix(l)));
    // Backgrounds are resized to the new bleed. Their crop is relative, so pictures are not stretched.
    if (box && l.rot === 0 && box.x <= 0.05 && box.y <= 0.05 && box.x + box.w >= from.w - 0.05 && box.y + box.h >= from.h - 0.05) out.push({ ...l, ...bleedRect(to) });
    else out.push(shift(l, dx, dy));
  }
  // New edges look like the ones that are already there.
  const like = layers.find((l): l is TextLayer => l.type === 'text' && !!l.edge && l.edge !== 'panel');
  const style = like && { font: like.font, lineHeight: like.lineHeight, fill: like.fill, ...(asMade(like, from) ? {} : { tracking: like.tracking, align: like.align }) };
  for (const r of to.regions) if (r.kind === 'edge' && r.textAngle !== undefined && to.id === 'rear' && !from.regions.some((f) => f.id === r.id)) out.push({ ...newEdgeText(r, to.keepouts), ...style });
  return out;
}

/** Returns a copy of the project laid out for another case. The input is untouched, so undo restores it. */
export function changeCase(p: Project, profile: CaseProfile, rearShape = profile.rears[0].id): Project {
  const spine = p.obi.spine === p.profile.spineThickness ? profile.spineThickness : p.obi.spine;
  const next: Project = { ...p, profile, rearShape, obi: { ...p.obi, spine }, fitConfirmed: false };
  const pieces: SurfaceId[] = ['front', 'rear', 'booklet-outside', 'booklet-inside'];
  next.surfaces = p.surfaces.map((s) => (pieces.includes(s.id)
    ? { ...s, layers: refit(s.layers, getGeometry(p, s.id), getGeometry(next, s.id)) } : s));
  return next;
}

/** Copies the single front to page 1 the first time the booklet is switched on. */
export function setFrontMode(p: Project, frontMode: Project['frontMode']): Project {
  const outside = surfaceOf(p, 'booklet-outside');
  if (frontMode === 'single' || outside.layers.length) return { ...p, frontMode };
  const w = p.profile.front.w;
  const fresh = (l: Layer): Layer => {
    const c = { ...shift(l, w, 0), id: `${l.id}-b` };
    return c.type === 'group' ? { ...c, children: c.children.map((k) => ({ ...k, id: `${k.id}-b` })) } : { ...c, clip: 'page-1' };
  };
  return { ...p, frontMode, surfaces: p.surfaces.map((s) => (s.id === 'booklet-outside' ? { ...s, layers: surfaceOf(p, 'front').layers.map(fresh) } : s)) };
}
