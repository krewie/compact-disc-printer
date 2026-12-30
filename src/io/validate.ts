import { PATTERNS } from '../engine/patterns';
import { FORMAT_VERSION, type Project } from '../model/types';

class Invalid extends Error {}
type Obj = Record<string, unknown>;
const fail = (where: string): never => { throw new Invalid(`The project file is damaged: ${where} is not valid.`); };
const obj = (v: unknown, w: string): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : fail(w));
const list = (v: unknown, w: string, max = 5000): unknown[] => (Array.isArray(v) && v.length <= max ? v : fail(w));
const text = (v: unknown, w: string, max = 100_000) => (typeof v === 'string' && v.length <= max ? v : fail(w));
const number = (v: unknown, w: string, lo = -1e5, hi = 1e5) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : fail(w));
const oneOf = (v: unknown, w: string, options: readonly unknown[]) => (options.includes(v) ? v : fail(w));
const bool = (v: unknown, w: string) => (typeof v === 'boolean' ? v : fail(w));
const colour = (v: unknown, w: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : fail(w));
const FIELDS = ['artist', 'title', 'catalog', 'label', 'year', 'credits', 'copyright', 'titleJp', 'artistJp', 'price'];
const SHA = /^[0-9a-f]{64}$/;
const sha = (v: unknown, w: string) => (typeof v === 'string' && SHA.test(v) ? v : fail(w));

function paint(v: unknown, w: string) {
  const p = obj(v, w);
  oneOf(p.type, w, ['solid', 'linear', 'radial']);
  if (p.type === 'solid') { colour(p.color, w); return; }
  if (p.type === 'linear') number(p.angle, w);
  const stops = list(p.stops, w, 32);
  if (stops.length < 2) fail(w);
  for (const s of stops) {
    const o = obj(s, w);
    number(o.offset, w, 0, 1); colour(o.color, w);
    if (o.alpha !== undefined) number(o.alpha, w, 0, 1);
  }
}

function effects(v: unknown, w: string) {
  const e = obj(v, w);
  if (e.duotone !== undefined) { if (list(e.duotone, w, 2).length !== 2) fail(w); for (const c of e.duotone as unknown[]) colour(c, w); }
  if (e.dither !== undefined) { const d = obj(e.dither, w); number(d.cells, w, 8, 2000); number(d.levels, w, 2, 32); }
  if (e.halftone !== undefined) number(obj(e.halftone, w).cells, w, 8, 1000);
  if (e.shift !== undefined) number(e.shift, w, -100, 100);
  if (e.tape !== undefined) number(e.tape, w, 0, 1);
  if (e.scanlines !== undefined) { const s = obj(e.scanlines, w); number(s.count, w, 8, 2000); number(s.amount, w, 0, 1); }
  if (e.grain !== undefined) number(e.grain, w, 0, 1);
}

function layer(v: unknown, depth: number, ids: Set<string>) {
  const l = obj(v, 'a layer');
  const w = `layer ${typeof l.name === 'string' ? `“${l.name.slice(0, 40)}”` : ''}`;
  if (depth > 20) fail(w);
  const id = text(l.id, w, 100);
  if (ids.has(id)) fail(w);
  ids.add(id);
  text(l.name, w, 1000);
  for (const k of ['x', 'y', 'rot'] as const) number(l[k], w);
  number(l.w, w, 0); number(l.h, w, 0); number(l.opacity, w, 0, 1);
  for (const k of ['flipX', 'flipY', 'visible', 'locked'] as const) bool(l[k], w);
  oneOf(l.blend, w, ['normal', 'multiply', 'screen', 'overlay']);
  if (l.clip !== undefined) text(l.clip, w, 100);
  if (l.outline !== undefined) { const o = obj(l.outline, w); colour(o.color, w); number(o.width, w, 0, 1000); }
  if (l.shadow !== undefined) { const s = obj(l.shadow, w); colour(s.color, w); number(s.dx, w); number(s.dy, w); number(s.blur, w, 0, 1000); number(s.opacity, w, 0, 1); }
  switch (l.type) {
    case 'group': for (const c of list(l.children, w)) layer(c, depth + 1, ids); break;
    case 'image': {
      sha(l.asset, w);
      const c = obj(l.crop, w);
      number(c.fx, w); number(c.fy, w); number(c.zoom, w, 1e-4, 1e4);
      if (l.adjust !== undefined) { const a = obj(l.adjust, w); for (const k of ['brightness', 'contrast', 'saturation']) number(a[k], w, -100, 200); }
      if (l.effects !== undefined) effects(l.effects, w);
      break;
    }
    case 'text':
    case 'tracklist': {
      const f = obj(l.font, w);
      text(f.family, w, 200); number(f.weight, w, 1, 1000); bool(f.italic, w);
      number(l.size, w, 0.1, 2000); number(l.tracking, w); number(l.lineHeight, w, 0.1, 20);
      oneOf(l.align, w, ['left', 'center', 'right']);
      paint(l.fill, w);
      for (const k of ['wide', 'caps', 'fillInk', 'inline']) if (l[k] !== undefined) bool(l[k], w);
      if (l.type === 'tracklist') { oneOf(l.columns, w, [1, 2]); for (const k of ['numbers', 'artists', 'durations'] as const) bool(l[k], w); break; }
      text(l.text, w); bool(l.vertical, w); oneOf(l.valign, w, ['top', 'middle', 'bottom']);
      if (l.link !== undefined) {
        const k = obj(l.link, w);
        for (const x of list(k.fields, w, 20)) oneOf(x, w, FIELDS);
        if (k.first !== undefined) bool(k.first, w);
        if (k.needs !== undefined) oneOf(k.needs, w, FIELDS);
        if (k.sample !== undefined) text(k.sample, w, 1000);
        text(k.separator, w, 100); bool(k.active, w);
      }
      break;
    }
    case 'rect': case 'ellipse': case 'line': if (l.fill !== null) paint(l.fill, w); number(l.radius, w, 0); if (l.placeholder !== undefined) effects(l.placeholder, w); break;
    case 'pattern': oneOf(l.pattern, w, Object.keys(PATTERNS)); paint(l.fill, w); number(l.count, w, 1, 400); number(l.weight, w, 0, 50); break;
    case 'barcode': if (!/^\d{13}$/.test(text(l.digits, w, 13))) fail(w); break;
    default: fail(w);
  }
}

function path(v: unknown, w: string) {
  const arity: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6, Z: 0 };
  for (const c of list(v, w)) {
    const cmd = list(c, w, 7);
    if (arity[String(cmd[0])] !== cmd.length - 1) fail(w);
    cmd.slice(1).forEach((n) => number(n, w));
  }
}

/** Checks the structure of an imported project before any of it reaches the editor. */
export function validateProject(v: unknown): Project {
  const p = obj(v, 'the project');
  number(p.formatVersion, 'the format version');
  if ((p.formatVersion as number) > FORMAT_VERSION) throw new Invalid('This project was made with a newer version of the app. Update the app, then open it again.');
  text(p.id, 'the project id', 100); text(p.name, 'the project name', 1000);
  const a = obj(p.album, 'the album');
  // Version 1 had no Japanese names or price.
  if ((p.formatVersion as number) < 2) { for (const k of ['titleJp', 'artistJp', 'price']) a[k] ??= ''; p.formatVersion = FORMAT_VERSION; }
  for (const k of FIELDS) text(a[k], `album ${k}`);
  for (const t of list(a.tracks, 'the tracks')) {
    const o = obj(t, 'a track');
    text(o.id, 'a track', 100); number(o.disc, 'a disc number'); text(o.title, 'a track title'); text(o.artist, 'a track artist');
    if (o.number !== null) number(o.number, 'a track number');
    if (o.duration !== null) number(o.duration, 'a duration', 0, 1e6);
  }
  const c = obj(p.profile, 'the case profile');
  text(c.id, 'the case profile', 100); text(c.name, 'the case profile', 200); number(c.version, 'the case profile');
  oneOf(c.status, 'the case profile', ['documented', 'provisional']); text(c.statusNote, 'the case profile');
  number(c.spineThickness, 'the case profile', 0, 100);
  for (const s of list(c.sources, 'the case sources', 50)) { const o = obj(s, 'a case source'); for (const k of ['supplier', 'url', 'revision', 'note']) text(o[k], 'a case source', 2000); if (!/^https:\/\//.test(o.url as string)) fail('a case source'); }
  const f = obj(c.front, 'the front size'); number(f.w, 'the front size', 10, 1000); number(f.h, 'the front size', 10, 1000);
  const rears = list(c.rears, 'the rear shapes', 50);
  if (!rears.length) fail('the rear shapes');
  for (const r of rears) {
    const o = obj(r, 'a rear shape'), w = 'a rear shape';
    text(o.id, w, 100); text(o.name, w, 200); number(o.w, w, 10, 1000); number(o.h, w, 10, 1000); path(o.outline, w); bool(o.intricate, w);
    for (const x of list(o.folds, w, 50)) { const q = obj(x, w); for (const k of ['x1', 'y1', 'x2', 'y2']) number(q[k], w); }
    for (const x of [...list(o.regions, w, 50), ...list(o.keepouts, w, 50)]) { const q = obj(x, w); text(q.name, w, 200); for (const k of ['x', 'y', 'w', 'h']) number(q[k], w); }
    for (const x of o.regions as Obj[]) { text(x.id, w, 100); oneOf(x.kind, w, ['panel', 'edge']); if (x.textAngle !== undefined) number(x.textAngle, w); }
    for (const x of list(o.dimensions, w, 100)) { const q = obj(x, w); text(q.name, w, 200); text(q.value, w, 200); oneOf(q.status, w, ['drawing', 'convention', 'assumed']); }
  }
  text(p.rearShape, 'the rear shape', 100); number(p.bleed, 'the bleed', 0, 20);
  oneOf(p.frontMode, 'the front mode', ['single', 'booklet']); bool(p.useObi, 'the obi setting'); bool(p.useDisc, 'the disc setting'); bool(p.fitConfirmed, 'the fit record');
  const o = obj(p.obi, 'the obi'); for (const k of ['front', 'spine', 'back', 'height']) number(o[k], 'the obi size', 0.1, 500);
  const d = obj(p.disc, 'the disc'); number(d.inner, 'the disc size', 0.1, 120); number(d.outer, 'the disc size', 0.1, 120);
  if ((d.inner as number) >= (d.outer as number)) fail('the disc size');
  const ids = new Set<string>();
  const surfaces = list(p.surfaces, 'the surfaces', 6).map((s) => {
    const q = obj(s, 'a surface');
    for (const l of list(q.layers, 'the layers')) layer(l, 0, ids);
    return oneOf(q.id, 'a surface', ['front', 'booklet-outside', 'booklet-inside', 'rear', 'obi', 'disc']);
  });
  if (new Set(surfaces).size !== 6) fail('the surfaces');
  for (const [key, m] of Object.entries(obj(p.assets, 'the images'))) {
    const q = obj(m, 'an image');
    if (sha(q.sha, 'an image') !== key) fail('an image');
    text(q.name, 'an image', 1000); oneOf(q.mime, 'an image', ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']);
    number(q.width, 'an image', 1); number(q.height, 'an image', 1); number(q.size, 'an image', 0, 1e9); bool(q.library, 'an image');
  }
  for (const m of list(p.fonts, 'the fonts', 200)) {
    const q = obj(m, 'a font');
    sha(q.sha, 'a font'); text(q.family, 'a font', 200); text(q.fileName, 'a font', 500); number(q.weight, 'a font', 1, 1000); bool(q.italic, 'a font'); bool(q.embeddable, 'a font');
  }
  return v as Project;
}
