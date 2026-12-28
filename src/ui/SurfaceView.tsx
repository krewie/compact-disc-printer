import { useEffect, useRef } from 'react';
import { makeCanvas } from '../engine/assets';
import { CanvasPainter, toPath2D } from '../engine/canvasPainter';
import type { Rect } from '../engine/path';
import { drawSurface } from '../engine/scene';
import { discRing, getGeometry } from '../model/geometry';
import type { Project, SurfaceId } from '../model/types';
import { useStore } from '../state/store';

/** Draws the finished piece, clipped to its cut line, onto a canvas `scale` pixels per mm. */
export function renderFinished(project: Project, id: SurfaceId, scale: number, crop?: Rect): HTMLCanvasElement {
  const g = getGeometry(project, id), r = crop ?? { x: 0, y: 0, w: g.w, h: g.h };
  const out = makeCanvas(r.w * scale, r.h * scale);
  const art = makeCanvas(out.width, out.height);
  const clip = id === 'disc' ? discRing(project.disc.inner, project.disc.outer) : g.trim;
  for (const c of [out, art]) c.getContext('2d')!.setTransform(scale, 0, 0, scale, -r.x * scale, -r.y * scale);
  const o = out.getContext('2d')!, a = art.getContext('2d')!;
  if (id === 'disc') { o.fillStyle = '#dcdfe3'; o.fill(toPath2D(discRing(15, 120)), 'evenodd'); }
  o.fillStyle = '#ffffff';
  o.fill(toPath2D(clip), id === 'disc' ? 'evenodd' : 'nonzero');
  const p = new CanvasPainter(a);
  p.clip(clip, id === 'disc');
  drawSurface(p, project, id);
  o.setTransform(1, 0, 0, 1, 0, 0);
  o.drawImage(art, 0, 0);
  return out;
}

export function SurfaceView({ project, id, width, crop, title }: { project: Project; id: SurfaceId; width: number; crop?: Rect; title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const epoch = useStore((s) => s.epoch);
  const g = getGeometry(project, id), r = crop ?? { x: 0, y: 0, w: g.w, h: g.h };
  useEffect(() => {
    const t = setTimeout(() => {
      const c = renderFinished(project, id, (width * (window.devicePixelRatio || 1)) / r.w, crop);
      const el = ref.current;
      if (!el) return;
      el.width = c.width; el.height = c.height;
      el.getContext('2d')!.drawImage(c, 0, 0);
    }, 60);
    return () => clearTimeout(t);
  }, [project, id, width, crop?.x, crop?.y, crop?.w, crop?.h, epoch]);
  return <canvas ref={ref} role="img" aria-label={title ?? g.name} style={{ width, height: (width * r.h) / r.w }} />;
}
