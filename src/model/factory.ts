import { uid } from './album';
import { getGeometry, PROFILES } from './geometry';
import {
  FORMAT_VERSION, type AlbumField, type AssetMeta, type BarcodeLayer, type CaseProfile, type ImageLayer, type Keepout, type Layer,
  type Project, type Region, type ShapeLayer, type SurfaceId, type TextLayer, type TextStyle, type TracklistLayer,
} from './types';

const SURFACES: SurfaceId[] = ['front', 'booklet-outside', 'booklet-inside', 'rear', 'obi', 'disc'];
/** The colour that new text starts in. */
export const PLAIN_INK = '#111111';
export const solid = (color: string) => ({ type: 'solid', color }) as const;

const base = (name: string, x: number, y: number, w: number, h: number, rot = 0) => ({
  id: uid(), name, x, y, w, h, rot, flipX: false, flipY: false,
  opacity: 1, blend: 'normal' as const, visible: true, locked: false,
});

const style = (size: number): TextStyle => ({
  font: { family: 'Inter', weight: 400, italic: false }, size, tracking: 0, lineHeight: 1.25, align: 'left', fill: solid(PLAIN_INK),
});

export function newText(x: number, y: number, w: number, h: number, extra: Partial<TextLayer> = {}): TextLayer {
  return { ...base('Text', x, y, w, h), ...style(14), type: 'text', text: 'Text', valign: 'top', vertical: false, ...extra };
}

export function newLinkedText(field: AlbumField, x: number, y: number, w: number, h: number, extra: Partial<TextLayer> = {}) {
  return newText(x, y, w, h, { text: '', link: { fields: [field], separator: ' ', active: true }, ...extra });
}

export function newShape(type: ShapeLayer['type'], x: number, y: number, w: number, h: number): ShapeLayer {
  const line = type === 'line';
  return {
    ...base({ rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line' }[type], x, y, w, line ? 1 : h), type, radius: 0,
    fill: line ? null : solid('#d8432b'), ...(line ? { outline: { color: '#111111', width: 0.4 } } : {}),
  };
}

export function newImage(asset: AssetMeta, x: number, y: number, w: number, h: number): ImageLayer {
  return { ...base(asset.name.replace(/\.[^.]+$/, '') || 'Image', x, y, w, h), type: 'image', asset: asset.sha, crop: { fx: 0.5, fy: 0.5, zoom: 1 } };
}

/** The picture that takes a placeholder's place: same frame, name, stacking and look. */
export function fillPlaceholder(l: ShapeLayer, asset: AssetMeta): ImageLayer {
  const { type: _type, fill: _fill, radius: _radius, placeholder, ...frame } = l;
  const { id: _id, ...image } = newImage(asset, l.x, l.y, l.w, l.h);
  return { ...image, ...frame, ...(placeholder && Object.keys(placeholder).length ? { effects: structuredClone(placeholder) } : {}) };
}

export const newTracklist = (x: number, y: number, w: number, h: number): TracklistLayer => ({
  ...base('Tracklist', x, y, w, h), ...style(9), lineHeight: 1.5, type: 'tracklist',
  columns: 1, numbers: true, artists: false, durations: true,
});

export const newBarcode = (digits: string, x: number, y: number): BarcodeLayer =>
  ({ ...base('Barcode', x, y, 37.29, 25.93), type: 'barcode', digits });

/** The longest part of an edge that no keep-out area touches. */
function freeSpan(r: Region, keepouts: Keepout[]): Region {
  const along = r.w > r.h ? 'x' : 'y', size = r.w > r.h ? 'w' : 'h';
  const end = r[along] + r[size];
  const hit = keepouts.filter((k) => k.x < r.x + r.w - 0.01 && k.x + k.w > r.x + 0.01 && k.y < r.y + r.h - 0.01 && k.y + k.h > r.y + 0.01)
    .sort((a, b) => a[along] - b[along]);
  let best = { at: r[along], len: 0 }, at = r[along];
  for (const k of [...hit, { [along]: end, [size]: 0 } as unknown as Keepout]) {
    // On a tie the later span wins, because the drawing puts the left edge's text there.
    if (k[along] - at >= best.len) best = { at, len: k[along] - at };
    at = Math.max(at, k[along] + k[size]);
  }
  // Text sits in the middle of the edge where there is enough room on both sides.
  const mid = r[along] + r[size] / 2, half = Math.min(mid - best.at, best.at + best.len - mid);
  if (half * 2 >= 60) best = { at: mid - half, len: half * 2 };
  return { ...r, [along]: best.at, [size]: best.len };
}

/** Text for one case edge, in its longest free part and turned the way the case is read. */
export function newEdgeText(region: Region, keepouts: Keepout[] = []): TextLayer {
  const r = freeSpan(region, keepouts);
  const short = Math.max(r.w, r.h) < 60;
  const angle = r.textAngle ?? 90;
  const upright = angle % 180 === 0;
  const w = (upright ? r.w : r.h) - (short ? 3 : 6);
  const h = (upright ? r.h : r.w) - (Math.min(r.w, r.h) < 6 ? 1 : 1.5);
  return newText(r.x + r.w / 2 - w / 2, r.y + r.h / 2 - h / 2, w, h, {
    name: r.name, rot: angle, edge: r.id, size: short ? 7 : 8.5, tracking: short ? 0 : 500, align: short ? 'left' : 'center', lineHeight: 1.1, valign: 'middle', text: '',
    link: { fields: ['artist', 'title'], separator: '  –  ', active: true },
  });
}

/** Two columns across the upper part of the back panel. Empty until there are tracks. */
export const newBackTracklist = (panel: Region): TracklistLayer =>
  ({ ...newTracklist(panel.x + 7, panel.y + 6, Math.min(115, panel.w - 14), panel.h - 48), columns: 2, durations: false });
/** Layers that a background picture goes behind. */
export const isGeneratedText = (l: Layer) => (l.type === 'text' && !!l.edge) || l.type === 'tracklist';

/** Artist and catalogue number at the bottom left of the back panel. */
export function newBackLine(panel: Region): TextLayer {
  return newText(panel.x + 7, panel.y + panel.h - 11.6, 90, 6, {
    name: 'Catalogue line', edge: panel.id, size: 10, lineHeight: 1.1, valign: 'middle', text: '',
    link: { fields: ['artist', 'catalog'], separator: ' – ', active: true, needs: 'catalog' },
  });
}

export const isPlain = (l: TextStyle) => l.fill.type === 'solid' && l.fill.color === PLAIN_INK;
/** Edge wording that earlier versions generated, with the catalogue number that now has its own line. */
export const isEarlierLink = (l: TextLayer) => !!l.link?.active && ['artist,title,catalog', 'title,catalog'].includes(l.link.fields.join());

/** Brings the generated texts of the back to today's layout. Words typed by hand, hidden texts and chosen styles stay. */
export function usualTexts(p: Project, ink: string): Project {
  const g = getGeometry(p, 'rear'), rear = surfaceOf(p, 'rear').layers;
  const old = rear.filter((l): l is TextLayer => l.type === 'text' && !!l.edge);
  const like = old.find((l) => !isPlain(l));
  const look = (l: TextLayer): TextLayer => (!isPlain(l) ? l : like ? { ...l, font: like.font, fill: like.fill } : { ...l, fill: solid(ink) });
  const fresh = g.regions.map((r) => (r.kind === 'edge' ? newEdgeText(r, g.keepouts) : newBackLine(r)));
  const kept = rear.map((l) => (l.type !== 'text' || !l.edge ? l : look(isEarlierLink(l) && l.edge !== 'panel' ? { ...l, link: { ...l.link!, fields: ['artist', 'title'] } } : l)));
  const added = fresh.filter((f) => !old.some((l) => l.edge === f.edge)).map(look);
  return { ...p, surfaces: p.surfaces.map((s) => (s.id === 'rear' ? { ...s, layers: [...kept, ...added] } : s)) };
}

export function edgeLayers(p: Project): Layer[] {
  const g = getGeometry(p, 'rear');
  return g.regions.filter((r) => r.kind === 'edge').map((r) => newEdgeText(r, g.keepouts));
}

export function newProject(profile: CaseProfile = PROFILES[0]): Project {
  const p: Project = {
    formatVersion: FORMAT_VERSION, id: uid(), name: 'Untitled album',
    album: { artist: '', title: '', catalog: '', label: '', year: '', credits: '', copyright: '', titleJp: '', artistJp: '', price: '', tracks: [] },
    profile, rearShape: profile.rears[0].id, bleed: profile.bleed,
    frontMode: 'single', useObi: false, useDisc: true,
    obi: { front: 40, spine: profile.spineThickness, back: 20, height: 120 },
    disc: { inner: 23, outer: 118 },
    surfaces: SURFACES.map((id) => ({ id, layers: [] })), assets: {}, fonts: [], fitConfirmed: false,
  };
  const panel = getGeometry(p, 'rear').regions.find((r) => r.kind === 'panel')!;
  p.surfaces.find((s) => s.id === 'rear')!.layers = [...edgeLayers(p), newBackLine(panel), newBackTracklist(panel)];
  return p;
}

export const surfaceOf = (p: Project, id: SurfaceId) => p.surfaces.find((s) => s.id === id)!;

export function* walk(layers: Layer[]): Generator<Layer> {
  for (const l of layers) {
    yield l;
    if (l.type === 'group') yield* walk(l.children);
  }
}
export function findLayer(layers: Layer[], id: string): Layer | undefined {
  for (const l of walk(layers)) if (l.id === id) return l;
}
