import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkDigit, eanModules, normalizeEan } from '../src/engine/ean13';
import { pathBounds } from '../src/engine/path';
import { layerBounds } from '../src/engine/scene';
import { applyEffects, EFFECT_PRESETS } from '../src/engine/effects';
import { patternPath, PATTERNS } from '../src/engine/patterns';
import { breakUnits, verticalUnits, spreadRows } from '../src/engine/text';
import { jpegInfo, discPixels, PT_PER_MM, withPixelDensity } from '../src/export/pdf';
import { defaultOptions, externalMarks, planSheets } from '../src/export/plan';
import { validateProject } from '../src/io/validate';
import { displayText, formatDuration, fullwidth, linkedText, mergeTracks, parseDuration, parseNumber, parseTracklist, sortTracks } from '../src/model/album';
import { newImage, newProject, newText, surfaceOf, usualTexts } from '../src/model/factory';
import { discError, getGeometry, PROFILES } from '../src/model/geometry';
import { kitPattern, LABELS, OBI_PARTS, PATTERN_KINDS, WINDOWS } from '../src/model/kit';
import { buildTemplate, TEMPLATES } from '../src/model/templates';
import { changeCase, setFrontMode } from '../src/model/migrate';
import type { Track } from '../src/model/types';

const track = (number: number | null, source: string, extra: Partial<Track> = {}): Track => ({ id: source, disc: 1, number, title: source, artist: '', duration: 60, source, ...extra });

describe('geometry', () => {
  it('has the documented standard sizes', () => {
    const p = newProject();
    expect(getGeometry(p, 'front')).toMatchObject({ w: 120, h: 120 });
    const rear = getGeometry(p, 'rear');
    expect(rear).toMatchObject({ w: 150, h: 118 });
    expect(rear.folds.map((f) => f.x1)).toEqual([6.5, 143.5]);
    expect(rear.regions.find((r) => r.id === 'panel')!.w).toBe(137);
    expect(rear.regions.filter((r) => r.kind === 'edge')).toHaveLength(2);
  });
  it('has four edges and the cited outer size for the Super Jewel Box', () => {
    const p = newProject(PROFILES[1]);
    const rear = getGeometry(p, 'rear');
    expect(rear.regions.filter((r) => r.kind === 'edge')).toHaveLength(4);
    expect(p.profile.sources.every((s) => s.url.startsWith('https://') && s.supplier)).toBe(true);
    expect(getGeometry(p, 'front')).toMatchObject({ w: 121, h: 120 });
  });
  it('matches the second supplier\'s vector drawing within 0.25 mm', () => {
    // Corner points read from the Digi Pres PDF, in mm.
    const other = [[7.29, 120.05], [7.29, 122.08], [11.24, 126.04], [14.27, 126.04], [14.27, 131.03], [109.61, 131.03], [129.07, 129.04], [129.07, 113.96], [152.23, 113.96], [152.23, 17.13], [129.07, 17.13], [129.07, 2.06], [109.53, 0.06], [14.27, 0.06], [14.27, 5.05], [11.26, 5.05], [7.29, 9.03], [7.29, 11.04], [0.1, 11.04], [0.1, 120.05]];
    const ours = PROFILES[1].rears[0].outline.filter((c) => c.length > 1).map((c) => c.slice(-2) as number[]);
    expect(ours).toHaveLength(other.length);
    for (const [x, y] of other) expect(ours.some(([a, b]) => Math.hypot(a - x, b - y) < 0.25), `${x}, ${y}`).toBe(true);
  });
  it('keeps edge text off the locking area and slanted flap ends', () => {
    const p = newProject(PROFILES[1]), g = getGeometry(p, 'rear');
    for (const l of surfaceOf(p, 'rear').layers) {
      const b = layerBounds(l);
      for (const k of g.keepouts) expect(b.x < k.x + k.w && k.x < b.x + b.w && b.y < k.y + k.h && k.y < b.y + b.h, `${l.name} / ${k.name}`).toBe(false);
    }
  });
  it.each(PROFILES.flatMap((p) => p.rears.map((r) => [r.name, r] as const)))('is consistent: %s', (_n, r) => {
    const b = pathBounds(r.outline);
    expect([b.x, b.y, b.w, b.h].map((v) => +v.toFixed(3))).toEqual([0, 0, r.w, r.h]);
    for (const q of r.regions) { expect(q.x).toBeGreaterThanOrEqual(0); expect(q.x + q.w).toBeLessThanOrEqual(r.w + 1e-6); expect(q.y + q.h).toBeLessThanOrEqual(r.h + 1e-6); }
  });
  it('rejects impossible disc diameters', () => {
    expect(discError(23, 118)).toBeNull();
    expect(discError(118, 23)).toMatch(/smaller/);
    expect(discError(0, 118)).toMatch(/more than 0/);
    expect(discError(23, 121)).toMatch(/120/);
  });
});

describe('case changes', () => {
  it('keeps the original, adds the two new edges and keeps edited text', () => {
    const p = newProject();
    const left = surfaceOf(p, 'rear').layers[0];
    if (left.type === 'text') { left.text = 'Mine'; left.link!.active = false; }
    const before = structuredClone(p);
    const s = changeCase(p, PROFILES[1]);
    expect(p).toEqual(before);
    const edges = surfaceOf(s, 'rear').layers.filter((l) => l.type === 'text' && l.edge && l.edge !== 'panel');
    expect(edges).toHaveLength(4);
    expect(edges[0]).toMatchObject({ text: 'Mine', edge: 'left' });
    expect(surfaceOf(changeCase(s, PROFILES[0]), 'rear').layers).toHaveLength(4);
  });
  it('fills in the edges and the back panel line from the album', () => {
    const album = { ...newProject().album, artist: 'Luxury Elite', title: 'Noir', catalog: 'LUX-017' };
    const texts = (p: ReturnType<typeof newProject>, a = album) => Object.fromEntries(surfaceOf(p, 'rear').layers.flatMap((l) => (l.type === 'text' ? [[l.edge, displayText(l, a)]] : [])));
    const edge = 'Luxury Elite  –  Noir', panel = 'Luxury Elite – LUX-017';
    const sjb = { left: edge, right: edge, top: edge, bottom: edge, panel };
    expect(texts(newProject(PROFILES[1]))).toEqual(sjb);
    expect(texts(changeCase(newProject(), PROFILES[1]))).toEqual(sjb);
    expect(texts(changeCase(newProject(PROFILES[1]), PROFILES[0]))).toEqual({ left: edge, right: edge, panel });
    expect(texts(newProject(), { ...album, catalog: ' ' }).panel).toBe('');
  });
  it('starts the Super Jewel Box back with centred, spaced edges and a two-column tracklist', () => {
    const made = changeCase(newProject(), PROFILES[1]), direct = newProject(PROFILES[1]);
    for (const p of [made, direct]) {
      const layers = surfaceOf(p, 'rear').layers, edge = (id: string) => layers.find((l) => l.type === 'text' && l.edge === id)!;
      for (const id of ['top', 'right', 'bottom']) {
        const r = getGeometry(p, 'rear').regions.find((x) => x.id === id)!, l = edge(id);
        expect(l).toMatchObject({ align: 'center', tracking: 500, size: 8.5 });
        expect([l.x + l.w / 2, l.y + l.h / 2].map((v) => +v.toFixed(3))).toEqual([r.x + r.w / 2, r.y + r.h / 2].map((v) => +v.toFixed(3)));
      }
      expect(edge('left')).toMatchObject({ align: 'left', tracking: 0, size: 7 });
      expect(layers.filter((l) => l.type === 'tracklist')).toMatchObject([{ columns: 2, durations: false, numbers: true }]);
    }
  });
  it('keeps the back panel line at the same distance from the bottom left corner', () => {
    const corner = (p: ReturnType<typeof newProject>) => {
      const r = getGeometry(p, 'rear').regions.find((x) => x.id === 'panel')!, l = surfaceOf(p, 'rear').layers.find((x) => x.type === 'text' && x.edge === 'panel')!;
      return [l.x - r.x, r.y + r.h - l.y].map((v) => +v.toFixed(3));
    };
    expect(corner(changeCase(newProject(), PROFILES[1]))).toEqual(corner(newProject()));
  });
  it('leaves a project from before the back panel line as it was', () => {
    const p = newProject(PROFILES[1]), rear = surfaceOf(p, 'rear');
    rear.layers = rear.layers.filter((l) => l.type === 'text' && l.edge !== 'panel');
    for (const l of rear.layers) if (l.type === 'text') { l.align = 'left'; l.tracking = 0; }
    const left = rear.layers.find((l) => l.type === 'text' && l.edge === 'left')!;
    if (left.type === 'text') left.link!.fields = ['title', 'catalog'];
    rear.layers.push(newText(1, 80, 5, 36, { text: 'Luxury Elite - Noir' }), newText(14, 115, 40, 6, { text: 'Luxury Elite - LUX-017' }));
    const file = JSON.parse(JSON.stringify(p));
    expect(validateProject(structuredClone(file))).toEqual(file);
    const again = surfaceOf(changeCase(p, PROFILES[1]), 'rear').layers;
    expect(again).toHaveLength(6);
    for (const l of again) expect(l).toMatchObject({ align: 'left', tracking: 0 });
    expect(again.find((l) => l.id === left.id)).toMatchObject({ link: { fields: ['title', 'catalog'] } });
    // Asked to, it takes today's wording. Hand-made labels and typed words stay.
    const right = rear.layers.find((l) => l.type === 'text' && l.edge === 'right')!, top = rear.layers.find((l) => l.type === 'text' && l.edge === 'top')!;
    if (right.type === 'text') right.fill = { type: 'solid', color: '#aaaaaa' };
    if (top.type === 'text') { top.text = 'Mine'; top.link!.active = false; }
    const usual = usualTexts(p, '#ffffff'), now = surfaceOf(usual, 'rear').layers;
    expect(now).toHaveLength(7);
    expect(now.slice(4, 6)).toEqual(rear.layers.slice(4, 6));
    expect(now[0]).toMatchObject({ link: { fields: ['artist', 'title'] }, fill: { color: '#aaaaaa' } });
    expect(now.find((l) => l.id === top.id)).toMatchObject({ text: 'Mine', link: { active: false } });
    expect(now[6]).toMatchObject({ edge: 'panel', fill: { color: '#aaaaaa' } });
    expect(usualTexts(usual, '#ffffff')).toEqual(usual);
  });
  it('resizes full backgrounds to the new bleed', () => {
    const p = newProject();
    surfaceOf(p, 'rear').layers.unshift(newImage({ sha: 'a', name: 'x.jpg', mime: 'image/jpeg', width: 10, height: 10, size: 1, library: false }, -3, -3, 156, 124));
    expect(surfaceOf(changeCase(p, PROFILES[1]), 'rear').layers[0]).toMatchObject({ x: -3, y: -3, w: 158.4, h: 137.2 });
  });
  it('copies the front to booklet page 1 once', () => {
    const p = newProject();
    surfaceOf(p, 'front').layers.push(newText(10, 10, 50, 10));
    const b = setFrontMode(p, 'booklet');
    expect(surfaceOf(b, 'booklet-outside').layers[0].x).toBe(130);
    expect(surfaceOf(setFrontMode(b, 'booklet'), 'booklet-outside').layers).toHaveLength(1);
  });
});

describe('tracks', () => {
  it('sorts 1, 2, 10 by number, then unnumbered files in natural order', () => {
    const t = sortTracks([track(10, 'x'), track(null, 'song 10.mp3'), track(1, 'z'), track(null, 'song 9.mp3'), track(2, 'y'), track(1, 'd2', { disc: 2 })]);
    expect(t.map((x) => x.source)).toEqual(['z', 'y', 'x', 'song 9.mp3', 'song 10.mp3', 'd2']);
  });
  it('reads 2/12', () => { expect(parseNumber('2/12')).toBe(2); expect(parseNumber('')).toBeNull(); });
  it('keeps manual edits on reimport unless told otherwise', () => {
    const mine = [track(1, 'a', { title: 'Mine', edited: true }), track(2, 'b')];
    const next = [track(1, 'a', { title: 'Tag' }), track(2, 'b', { title: 'New' }), track(3, 'c')];
    expect(mergeTracks(mine, next, false).map((t) => t.title)).toEqual(['Mine', 'New', 'c']);
    expect(mergeTracks(mine, next, true).map((t) => t.title)).toEqual(['Tag', 'New', 'c']);
  });
  it('parses pasted lists', () => {
    const t = parseTracklist('1. Night train 3:45\n02 Second - 1:02:03\n99 Luftballons\nDisc 2\nOpener');
    expect(t.map((x) => [x.disc, x.number, x.title, x.duration])).toEqual([[1, 1, 'Night train', 225], [1, 2, 'Second', 3723], [1, 3, '99 Luftballons', null], [2, 1, 'Opener', null]]);
  });
  it('formats durations', () => { expect(formatDuration(3723)).toBe('1:02:03'); expect(formatDuration(59.7)).toBe('1:00'); expect(parseDuration('4:5')).toBeNull(); });
  it('joins linked fields and skips empty ones', () => {
    const album = { ...newProject().album, artist: 'A', catalog: 'C' };
    expect(linkedText({ fields: ['artist', 'title', 'catalog'], separator: ' – ', active: true }, album)).toBe('A – C');
  });
});

describe('barcode', () => {
  it('computes and checks the check digit', () => {
    expect(checkDigit('400638133393')).toBe(1);
    expect(normalizeEan('400638133393')).toEqual({ digits: '4006381333931' });
    expect(normalizeEan('4006381333932')).toHaveProperty('error');
  });
  it('encodes 95 modules', () => {
    expect(eanModules('4006381333931')).toBe('10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101');
  });
});

describe('text breaking', () => {
  it('keeps Japanese punctuation off line starts and brackets off line ends', () => {
    expect(breakUnits('東京の夜。「港」')).toEqual(['東', '京', 'の', '夜。', '「港」']);
    expect(breakUnits('two words')).toEqual(['two ', 'words']);
    expect(breakUnits('Ｎｅｏｎ\u3000夜店')).toEqual(['Ｎｅｏｎ', '\u3000', '夜', '店']);
  });
  it('orients vertical units', () => {
    expect(verticalUnits('夜。CD 12曲2026').map((u) => u.kind)).toEqual(['upright', 'upright', 'turned', 'turned', 'together', 'upright', 'turned']);
  });
});

describe('sheet planning', () => {
  const p = newProject();
  it('puts front and back on one A4 sheet at true size', () => {
    const { sheets, errors } = planSheets(p, { ...defaultOptions(p), pieces: ['front', 'rear'] });
    expect(errors).toEqual([]);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toMatchObject({ w: 210, h: 297 });
  });
  it('explains a piece that does not fit and never shrinks it', () => {
    const b = setFrontMode(p, 'booklet');
    const r = planSheets(b, { ...defaultOptions(b), pieces: ['booklet-outside'], orientation: 'portrait' });
    expect(r.sheets).toEqual([]);
    expect(r.errors[0]).toMatch(/landscape.*not shrunk/);
  });
  it('centres both booklet sides so they register, and turns side 2 for a long-edge flip', () => {
    const b = setFrontMode(p, 'booklet');
    const plan = (flip: 'short' | 'long') => planSheets(b, { ...defaultOptions(b), pieces: ['booklet-outside', 'booklet-inside'], flip }).sheets;
    for (const s of plan('short')) { expect(s.items[0].x * 2 + 240).toBeCloseTo(297); expect(s.items[0].y * 2 + 120).toBeCloseTo(210); expect(s.items[0].rot).toBe(0); }
    expect(plan('long').map((s) => s.items[0].rot)).toEqual([0, 180]);
  });
  it('orders booklet pages 4-1 outside and 2-3 inside', () => {
    expect(getGeometry(p, 'booklet-outside').regions.map((r) => r.name)).toEqual(['Page 4', 'Page 1']);
    expect(getGeometry(p, 'booklet-inside').regions.map((r) => r.name)).toEqual(['Page 2', 'Page 3']);
  });
  it('keeps marks outside the bleed', () => {
    const g = getGeometry(p, 'rear');
    for (const [x1, y1, x2, y2] of [...externalMarks(g).trim, ...externalMarks(g).fold]) {
      const out = (x: number, y: number) => x < -g.bleed || y < -g.bleed || x > g.w + g.bleed || y > g.h + g.bleed;
      expect(out(x1, y1) && out(x2, y2)).toBe(true);
    }
  });
  it('converts units', () => { expect(210 * PT_PER_MM).toBeCloseTo(595.276, 2); expect(discPixels(300)).toBe(1417); expect(discPixels(600)).toBe(2835); });
});

describe('files', () => {
  it('accepts a real project and rejects damaged ones', () => {
    const p = JSON.parse(JSON.stringify(newProject()));
    expect(validateProject(p)).toBe(p);
    const broken = (f: (q: any) => void) => { const q = structuredClone(p); f(q); return () => validateProject(q); };
    expect(broken((q) => { q.surfaces[3].layers[0].x = 'NaN'; })).toThrow(/damaged/);
    expect(broken((q) => { q.surfaces.pop(); })).toThrow(/damaged/);
    expect(broken((q) => { q.formatVersion = 99; })).toThrow(/newer version/);
    expect(broken((q) => { q.disc = { inner: 118, outer: 23 }; })).toThrow(/damaged/);
    expect(broken((q) => { q.profile.sources[0].url = 'javascript:alert(1)'; })).toThrow(/damaged/);
  });
  it('writes PNG density after the header', () => {
    const png = new Uint8Array(readFileSync('tests/fixtures/cover-a.png'));
    const out = withPixelDensity(png, 300);
    expect(String.fromCharCode(...out.subarray(37, 41))).toBe('pHYs');
    expect(new DataView(out.buffer).getUint32(41)).toBe(11811);
  });
  it('refuses to treat other data as JPEG', () => { expect(jpegInfo(new Uint8Array([1, 2, 3]))).toBeNull(); });
});

describe('vaporwave tools', () => {
  it('writes fullwidth letters without touching Japanese', () => {
    expect(fullwidth('Ab 1!夜')).toBe('Ａｂ\u3000１！夜');
  });
  it('shows the first filled field, or the sample', () => {
    const l = newText(0, 0, 1, 1, { link: { fields: ['titleJp', 'title'], separator: ' ', active: true, first: true, sample: '見本' } });
    const album = newProject().album;
    expect(displayText(l, album)).toBe('見本');
    expect(displayText(l, { ...album, title: 'Plaza' })).toBe('Plaza');
    expect(displayText(l, { ...album, title: 'Plaza', titleJp: '広場' })).toBe('広場');
  });
  it('opens version 1 projects and fills in the new album fields', () => {
    const old = JSON.parse(JSON.stringify(newProject()));
    old.formatVersion = 1;
    for (const k of ['titleJp', 'artistJp', 'price']) delete old.album[k];
    expect(validateProject(old)).toMatchObject({ formatVersion: 2, album: { titleJp: '', artistJp: '', price: '' } });
  });
  it.each(PATTERN_KINDS)('draws %s inside its frame at both ends of its controls', (pattern) => {
    const { count, weight } = PATTERNS[pattern];
    for (const [c, t] of [[count?.[1] ?? 1, weight?.[1] ?? 1], [count?.[2] ?? 1, weight?.[2] ?? 1]]) {
      const path = patternPath({ pattern, w: 60, h: 40, count: c, weight: t }), b = pathBounds(path);
      expect(path.length).toBeGreaterThan(0);
      expect(path.flat().every((v) => typeof v === 'string' || Number.isFinite(v))).toBe(true);
      expect(Math.min(b.x, b.y)).toBeGreaterThan(-0.01);
      expect(b.x + b.w).toBeLessThan(60.01); expect(b.y + b.h).toBeLessThan(40.01);
    }
  });
  it('makes valid projects from every kit part and template', () => {
    const a = { sha: 'a'.repeat(64), name: 'x.jpg', mime: 'image/jpeg', width: 10, height: 10, size: 1, library: false };
    const check = (fill: (p: ReturnType<typeof newProject>) => void) => { const p = newProject(); fill(p); expect(() => validateProject(JSON.parse(JSON.stringify(p)))).not.toThrow(); };
    check((p) => { surfaceOf(p, 'front').layers = [...PATTERN_KINDS.map(kitPattern), ...WINDOWS.map((w) => w.make()), ...OBI_PARTS.map((o) => o.make('#111111')), ...LABELS.map((o) => o.make('#111111'))]; });
    for (const t of TEMPLATES) for (const mode of ['single', 'booklet'] as const) for (const picture of [null, a]) check((p) => {
      p.useObi = true; p.frontMode = mode; if (picture) p.assets[a.sha] = a;
      const made = buildTemplate(t, p, p.album, picture);
      expect(Object.keys(made)).toHaveLength(4);
      for (const [id, layers] of Object.entries(made)) surfaceOf(p, id as 'front').layers = layers;
    });
  });
  it('spreads titles over as few rows as fit, of about the same length', () => {
    expect(spreadRows([10, 10, 10], 40, 2)).toEqual([[0, 1, 2]]);
    expect(spreadRows([10, 10, 10, 10], 40, 2)).toEqual([[0, 1], [2, 3]]);
    expect(spreadRows([50, 5], 40, 2)).toEqual([[0], [1]]);
    expect(spreadRows([], 40, 2)).toEqual([]);
  });
  it('keeps spine wording when a template is applied', () => {
    const p = newProject(), left = surfaceOf(p, 'rear').layers[0];
    if (left.type === 'text') { left.text = 'Mine'; left.link!.active = false; left.visible = false; }
    const made = buildTemplate(TEMPLATES[0], p, p.album, null).rear!.filter((l) => l.type === 'text' && l.edge && l.edge !== 'panel');
    expect(made).toHaveLength(2);
    expect(made[0]).toMatchObject({ text: 'Mine', edge: 'left', visible: false });
  });
  it.each(EFFECT_PRESETS)('$name gives the same picture every time and stays opaque', ({ effects }) => {
    const make = (n: number) => { const d = new Uint8ClampedArray(n * n * 4); for (let i = 0; i < n * n; i++) d.set([(i % n) * 255 / n, 90, (i / n) * 255 / n, 255], i * 4); applyEffects(d, n, n, effects); return d; };
    const a = make(800);
    expect(a).toEqual(make(800));
    expect(a.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
    // The preview and the larger print version have the same overall tone.
    const mean = (d: Uint8ClampedArray) => d.reduce((s, v) => s + v, 0) / d.length;
    expect(Math.abs(mean(a) - mean(make(1200)))).toBeLessThan(4);
  });
});
