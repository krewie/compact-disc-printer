import { EAN_TOTAL_MODULES } from '../engine/ean13';
import { isMissing } from '../engine/fonts';
import { boxMatrix, pathBounds, transformPath, type Rect } from '../engine/path';
import { imagePlacement, layerBounds, layoutOf } from '../engine/scene';
import { walk, surfaceOf } from './factory';
import { activeSurfaces, getGeometry, safeRect } from './geometry';
import type { ImageLayer, Layer, Project, SurfaceId } from './types';

export interface Issue { level: 'info' | 'warn' | 'severe'; surface?: SurfaceId; layer?: string; text: string }

/** Pixels per printed inch after crop and scale, or null for vector sources. */
export function effectivePpi(l: ImageLayer, p: Project): number | null {
  const a = p.assets[l.asset];
  if (!a || a.mime === 'image/svg+xml') return null;
  return a.width / (imagePlacement(l, a.width, a.height).w / 25.4);
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const inside = (a: Rect, b: Rect, slack = 0.05) => a.x >= b.x - slack && a.y >= b.y - slack && a.x + a.w <= b.x + b.w + slack && a.y + a.h <= b.y + b.h + slack;

export function checkProject(p: Project): Issue[] {
  const out: Issue[] = [];
  if (!p.fitConfirmed && p.profile.status === 'provisional') {
    out.push({ level: 'info', text: `${p.profile.name}: provisional measurements. Print an outline test before using photo paper.` });
  }
  if (!p.fitConfirmed && p.profile.status !== 'provisional' && getGeometry(p, 'rear').intricate) {
    out.push({ level: 'info', text: `${p.profile.name}: not tried in your case yet. Print an outline test, then confirm the fit in the Case window.` });
  }
  for (const f of p.fonts) if (isMissing(f)) out.push({ level: 'severe', text: `The font ${f.family} (${f.fileName}) is missing. Add it again under Fonts, or text will use another font.` });

  for (const id of activeSurfaces(p)) {
    const g = getGeometry(p, id);
    const visible = (layers: Layer[]): Layer[] => layers.flatMap((l) => (!l.visible ? [] : l.type === 'group' ? visible(l.children) : [l]));
    for (const l of visible(surfaceOf(p, id).layers)) {
      const add = (level: Issue['level'], text: string) => out.push({ level, surface: id, layer: l.id, text: `${l.name}: ${text}` });
      const b = layerBounds(l);
      if (!overlaps(b, { x: 0, y: 0, w: g.w, h: g.h })) { add('warn', 'is outside the piece and will not print.'); continue; }
      if (l.type === 'image') {
        if (!p.assets[l.asset]) { add('severe', 'the image file is missing.'); continue; }
        const a = p.assets[l.asset], q = imagePlacement(l, a.width, a.height);
        const gap = q.x > 0.05 || q.y > 0.05 || q.x + q.w < l.w - 0.05 || q.y + q.h < l.h - 0.05;
        if (gap && b.w >= g.w * 0.97 && b.h >= g.h * 0.97) add('warn', 'the picture does not fill its frame, so white paper may show. Crop it and choose Fill.');
        const ppi = effectivePpi(l, p);
        if (ppi !== null && ppi < 149.5) add('severe', `${Math.round(ppi)} ppi is very low and will look blurred. Use a larger image or make it smaller.`);
        else if (ppi !== null && ppi < 299.5) add('warn', `${Math.round(ppi)} ppi is below the recommended 300 ppi.`);
      }
      if ((l.type === 'image' || (l.type === 'rect' && l.fill)) && id !== 'disc' && !l.clip) {
        const covers = b.w >= g.w * 0.97 && b.h >= g.h * 0.97;
        const short = [b.x + g.bleed, b.y + g.bleed, g.w + g.bleed - b.x - b.w, g.h + g.bleed - b.y - b.h].some((d) => d > 0.05);
        if (covers && short) add('warn', `does not reach the ${g.bleed} mm bleed, so white paper may show at the cut edge.`);
      }
      if (l.type === 'rect' && l.placeholder) add('info', 'still waits for a picture and prints as a plain rectangle.');
      if (l.type === 'barcode' && l.w / EAN_TOTAL_MODULES < 0.263) add('warn', 'is smaller than 80% of the standard size and may not scan.');
      if (l.type === 'barcode') for (const k of g.keepouts) if (overlaps(b, k)) add('warn', `touches ${k.name.toLowerCase()}.`);
      const t = layoutOf(l, p.album);
      if (!t || t.pending || l.type === 'barcode') continue;
      if (t.missing.length) add('severe', `no installed font has ${t.missing.slice(0, 8).join(' ')}. Choose or add another font.`);
      if (t.overflow) add('warn', 'the text does not fit its frame. Enlarge the frame or use smaller type.');
      if (!t.path.length) continue;
      const ink = pathBounds(transformPath(t.path, boxMatrix(l)));
      const near = g.regions.filter((r) => overlaps(ink, r));
      if (near.length > 1 && (l as { edge?: string }).edge) add('warn', 'crosses a fold.');
      else if (id !== 'disc' && near.length && !near.some((r) => inside(ink, safeRect(r), 0.3))) add('warn', 'is close to a cut or fold and may be trimmed.');
      if (id === 'disc') {
        const cx = (x: number, y: number) => Math.hypot(x - 60, y - 60);
        const far = Math.max(cx(ink.x, ink.y), cx(ink.x + ink.w, ink.y), cx(ink.x, ink.y + ink.h), cx(ink.x + ink.w, ink.y + ink.h));
        const close = Math.hypot(Math.max(ink.x - 60, 0, 60 - ink.x - ink.w), Math.max(ink.y - 60, 0, 60 - ink.y - ink.h));
        if (far > p.disc.outer / 2 || close < p.disc.inner / 2) add('warn', 'may run outside the printable ring.');
      }
      for (const k of g.keepouts) if (overlaps(ink, k)) add('warn', `touches ${k.name.toLowerCase()}.`);
    }
  }
  return out;
}

/** Layers on the back that end up outside the cut path under another case. */
export function misfits(p: Project): { surface: SurfaceId; name: string; id: string }[] {
  return activeSurfaces(p).flatMap((id) => {
    const g = getGeometry(p, id);
    return [...walk(surfaceOf(p, id).layers)].filter((l) => l.type !== 'group').filter((l) => {
      const b = layerBounds(l);
      const background = b.w >= g.w * 0.9 && b.h >= g.h * 0.9;
      const m = g.bleed;
      return background
        ? b.x > -m + 0.05 || b.y > -m + 0.05 || b.x + b.w < g.w + m - 0.05 || b.y + b.h < g.h + m - 0.05
        : !inside(b, { x: -m, y: -m, w: g.w + 2 * m, h: g.h + 2 * m });
    }).map((l) => ({ surface: id, name: l.name, id: l.id }));
  });
}
