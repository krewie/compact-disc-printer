import { fontsSettled } from '../engine/fonts';
import { rectPath, transformPath } from '../engine/path';
import { drawSurface, type Painter } from '../engine/scene';
import { layoutBlock } from '../engine/text';
import { bleedRect, discRing } from '../model/geometry';
import type { Project } from '../model/types';
import { externalMarks, type ExportOptions, type Placed, type Sheet } from './plan';

export const INK = { type: 'solid', color: '#000000' } as const;
export const label = (p: Painter, text: string, x: number, y: number, w: number, size = 7, align: 'left' | 'center' = 'left', rot = 0) => {
  const t = layoutBlock({ text, w, h: 20, size, align, tracking: 0, lineHeight: 1.35, valign: 'top', vertical: false, font: { family: 'Inter', weight: 400, italic: false }, fill: INK });
  const c = Math.cos((rot * Math.PI) / 180), s = Math.sin((rot * Math.PI) / 180);
  p.fill(transformPath(t.path, [c, s, -s, c, x, y]), INK, { x: 0, y: 0, w, h: 20 });
};
export const line = (p: Painter, [x1, y1, x2, y2]: number[], dash?: number[], width = 0.1) => p.stroke([['M', x1, y1], ['L', x2, y2]], '#000000', width, dash);

export function onItem(p: Painter, i: Placed, draw: () => void) {
  p.save();
  p.concat(i.rot === 180 ? [-1, 0, 0, -1, i.x + i.geometry.w, i.y + i.geometry.h] : [1, 0, 0, 1, i.x, i.y]);
  draw();
  p.restore();
}

export function drawOutline(p: Painter, project: Project, i: Placed) {
  const g = i.geometry;
  onItem(p, i, () => {
    if (g.id === 'disc') {
      p.stroke(g.trim, '#000000', 0.1);
      p.stroke(discRing(project.disc.inner, project.disc.outer), '#000000', 0.1, [1, 1]);
    } else p.stroke(g.trim, '#000000', 0.15);
    for (const f of g.folds) line(p, [f.x1, f.y1, f.x2, f.y2], [2, 1.5]);
    for (const k of g.keepouts) if (!k.cut) p.stroke(rectPath(k.x, k.y, k.w, k.h), '#000000', 0.1, [0.5, 0.5]);
    for (const r of g.regions) {
      const a = r.textAngle ?? 0;
      const w = a % 180 ? r.h : r.w, h = a % 180 ? r.w : r.h;
      const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180);
      const lx = -w / 2, ly = r.kind === 'edge' ? -1.5 : -h / 4;
      label(p, r.kind === 'edge' ? `${r.name}, reads this way →` : r.name, r.x + r.w / 2 + c * lx - s * ly, r.y + r.h / 2 + s * lx + c * ly, w, r.kind === 'edge' ? 6 : 10, 'center', a);
    }
  });
}

/** Draws one sheet. The PDF and the paper preview both use this. */
export function drawSheet(p: Painter, project: Project, sheet: Sheet, mode: ExportOptions['mode']) {
  for (const i of sheet.items) {
    const g = i.geometry;
    if (mode === 'outline') { drawOutline(p, project, i); continue; }
    onItem(p, i, () => {
      const b = bleedRect(g);
      p.save();
      if (g.id === 'disc') p.clip(discRing(project.disc.inner, project.disc.outer), true);
      else p.clip(rectPath(b.x, b.y, b.w, b.h));
      // An isolated group keeps blend modes from reacting to the empty page, as on the canvas.
      p.group(1, 'normal', (art) => drawSurface(art, project, i.surface));
      p.restore();
      if (mode !== 'cutting') return;
      const m = externalMarks(g);
      m.trim.forEach((t) => line(p, t));
      m.fold.forEach((t) => line(p, t, [0.8, 0.6]));
    });
  }
}

/** The cut path of an intricate piece, on its own page and in the same place as its artwork. */
export const needsGuide = (sheet: Sheet, mode: ExportOptions['mode']) => mode === 'cutting' && sheet.items.some((i) => i.geometry.intricate);
export function drawGuide(p: Painter, project: Project, sheet: Sheet, margin: number) {
  for (const i of sheet.items) if (i.geometry.intricate) drawOutline(p, project, i);
  label(p, 'Cutting guide. The shape is in the same place as on the previous page. Print it on a separate sheet.', margin + 3, margin + 1, sheet.w - 2 * margin - 6);
}

export async function warmLabels() {
  layoutBlock({ text: '→', w: 9, h: 9, size: 7, align: 'left', tracking: 0, lineHeight: 1, valign: 'top', vertical: false, font: { family: 'Inter', weight: 400, italic: false }, fill: INK });
  await fontsSettled();
}
