import { activeSurfaces, getGeometry } from '../model/geometry';
import type { Geometry, Project, SurfaceId } from '../model/types';

export const PAPERS = { A4: [210, 297], Letter: [215.9, 279.4], A3: [297, 420] } as const;
export type Paper = keyof typeof PAPERS;
export type ExportMode = 'cutting' | 'artwork' | 'outline';
export interface ExportOptions {
  mode: ExportMode; pieces: SurfaceId[]; paper: Paper; orientation: 'auto' | 'portrait' | 'landscape'; margin: number;
  flip: 'short' | 'long';
}
export interface Placed { surface: SurfaceId; geometry: Geometry; x: number; y: number; rot: 0 | 180 }
export interface Sheet { w: number; h: number; items: Placed[]; note?: string }

/** Crop marks sit 1 mm outside the bleed and are 4 mm long. */
export const MARK_GAP = 1, MARK_LEN = 4;
export const extent = (g: Geometry, mode: ExportMode) => (mode === 'artwork' ? g.bleed : mode === 'outline' ? 1 : g.bleed + MARK_GAP + MARK_LEN);

export const defaultOptions = (p: Project): ExportOptions => ({
  mode: 'cutting', pieces: activeSurfaces(p), paper: 'A4', orientation: 'auto', margin: 5, flip: 'short',
});

const GAP = 4;

/** Places each piece at its true size. Pieces that cannot fit are returned as errors and are never scaled. */
export function planSheets(p: Project, o: ExportOptions): { sheets: Sheet[]; errors: string[] } {
  const [pw, ph] = PAPERS[o.paper];
  const errors: string[] = [], sheets: Sheet[] = [];
  const all = activeSurfaces(p).filter((s) => o.pieces.includes(s)).map((s) => getGeometry(p, s));
  const size = (g: Geometry) => { const e = extent(g, o.mode); return { w: g.w + 2 * e, h: g.h + 2 * e }; };
  const orientations = ([['portrait', pw, ph], ['landscape', ph, pw]] as const).filter(([n]) => o.orientation === 'auto' || o.orientation === n);
  const fits = (g: Geometry, w: number, h: number) => { const s = size(g); return s.w <= w - 2 * o.margin + 1e-6 && s.h <= h - 2 * o.margin + 1e-6; };

  const ok = all.filter((g) => {
    if (orientations.some(([, w, h]) => fits(g, w, h))) return true;
    const s = size(g);
    const other = o.orientation !== 'auto' && ([[pw, ph], [ph, pw]].some(([w, h]) => fits(g, w, h)));
    const paper = (Object.keys(PAPERS) as Paper[]).find((k) => k !== o.paper && ([PAPERS[k], [...PAPERS[k]].reverse()] as [number, number][]).some(([w, h]) => fits(g, w, h)));
    const fix = other ? `Choose ${o.orientation === 'portrait' ? 'landscape' : 'portrait'} or automatic orientation` : paper ? `Choose ${paper} paper or smaller margins` : 'Use smaller margins';
    errors.push(`${g.name} needs ${s.w.toFixed(1)} × ${s.h.toFixed(1)} mm with its bleed and marks, which does not fit ${o.paper} with ${o.margin} mm margins. ${fix}. It was not shrunk.`);
    return false;
  });

  // Booklet sides are centred, one to a sheet, so that both sides line up when the paper is turned over.
  const booklet = ok.filter((g) => g.id.startsWith('booklet'));
  for (const g of booklet) {
    const [, w, h] = orientations.find(([, ow, oh]) => fits(g, ow, oh))!;
    const landscape = w > h;
    const upright = landscape ? o.flip === 'short' : o.flip === 'long';
    const rot = g.id === 'booklet-inside' && !upright ? 180 : 0;
    sheets.push({ w, h, items: [{ surface: g.id, geometry: g, x: (w - g.w) / 2, y: (h - g.h) / 2, rot }], note: g.id === 'booklet-inside' ? 'Side 2' : 'Side 1' });
  }

  let rest = ok.filter((g) => !g.id.startsWith('booklet'));
  while (rest.length) {
    let best: { sheet: Sheet; left: Geometry[] } | null = null;
    for (const [, w, h] of orientations) {
      const sheet: Sheet = { w, h, items: [] };
      const left: Geometry[] = [];
      let x = o.margin, y = o.margin, row = 0;
      for (const g of rest) {
        const s = size(g), e = extent(g, o.mode);
        if (x > o.margin && x + s.w > w - o.margin + 1e-6) { x = o.margin; y += row + GAP; row = 0; }
        if (x + s.w > w - o.margin + 1e-6 || y + s.h > h - o.margin + 1e-6) { left.push(g); continue; }
        sheet.items.push({ surface: g.id, geometry: g, x: x + e, y: y + e, rot: 0 });
        x += s.w + GAP;
        row = Math.max(row, s.h);
      }
      if (!best || sheet.items.length > best.sheet.items.length) best = { sheet, left };
    }
    centre(best!.sheet, o);
    sheets.push(best!.sheet);
    rest = best!.left;
  }
  return { sheets, errors };
}

function centre(s: Sheet, o: ExportOptions) {
  const box = s.items.map((i) => { const e = extent(i.geometry, o.mode); return [i.x - e, i.y - e, i.x + i.geometry.w + e, i.y + i.geometry.h + e]; });
  const min = (k: number) => Math.min(...box.map((b) => b[k])), max = (k: number) => Math.max(...box.map((b) => b[k]));
  const dx = (s.w - (max(2) - min(0))) / 2 - min(0), dy = (s.h - (max(3) - min(1))) / 2 - min(1);
  for (const i of s.items) { i.x += dx; i.y += dy; }
}

/** Short trim ticks at the corners and dashed fold ticks, all outside the bleed. */
export function externalMarks(g: Geometry): { trim: [number, number, number, number][]; fold: [number, number, number, number][] } {
  const a = g.bleed + MARK_GAP, z = a + MARK_LEN;
  const trim: [number, number, number, number][] = [];
  for (const x of [0, g.w]) trim.push([x, -z, x, -a], [x, g.h + a, x, g.h + z]);
  for (const y of [0, g.h]) trim.push([-z, y, -a, y], [g.w + a, y, g.w + z, y]);
  const fold = g.folds.flatMap((f): [number, number, number, number][] =>
    f.x1 === f.x2 ? [[f.x1, -z, f.x1, -a], [f.x1, g.h + a, f.x1, g.h + z]] : [[-z, f.y1, -a, f.y1], [g.w + a, f.y1, g.w + z, f.y1]]);
  return { trim, fold };
}
