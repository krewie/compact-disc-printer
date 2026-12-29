import { unionBounds } from '../engine/scene';
import { PATTERNS } from '../engine/patterns';
import { uid } from './album';
import { newLinkedText, newShape, newText, solid } from './factory';
import type { GradientStop, GroupLayer, Layer, Paint, PatternKind, PatternLayer, ShapeLayer, TextLayer, TextStyle, TracklistLayer } from './types';

/** An even gradient, or stops given as [offset, colour, alpha]. */
export const gradient = (angle: number, ...stops: (string | [number, string, number?])[]): Paint => ({
  type: 'linear', angle,
  stops: stops.map((s, i): GradientStop => (typeof s === 'string' ? { offset: i / (stops.length - 1), color: s } : { offset: s[0], color: s[1], ...(s[2] === undefined ? {} : { alpha: s[2] }) })),
});

const DEFAULTS: Record<PatternKind, [count: number, weight: number, fill: Paint]> = {
  floor: [14, 0.35, solid('#ff4fd8')], checker: [10, 0, solid('#2b0b57')], grid: [12, 0.2, solid('#39e6e6')], tiles: [8, 0, solid('#2b0b57')],
  sun: [6, 0.5, gradient(90, '#ffe66d', '#ff5fa2', '#c13cff')], lines: [90, 0.4, solid('#000000')], dots: [24, 0.9, solid('#ff4f9a')],
  stars: [24, 4, solid('#ffffff')], triangle: [1, 1.2, solid('#39e6e6')], zigzag: [5, 1.4, solid('#ffd23f')], palm: [9, 0, solid('#1a0636')],
  column: [5, 0, solid('#ffffff')], city: [12, 0.5, solid('#120a2e')],
};
export function newPattern(pattern: PatternKind, x: number, y: number, w: number, h: number, extra: Partial<PatternLayer> = {}): PatternLayer {
  const [count, weight, fill] = DEFAULTS[pattern];
  return {
    id: uid(), name: PATTERNS[pattern].name, x, y, w, h, rot: 0, flipX: false, flipY: false, opacity: 1, blend: 'normal', visible: true, locked: false,
    type: 'pattern', pattern, count, weight, fill, ...extra,
  };
}
export const box = (x: number, y: number, w: number, h: number, fill: Paint | string | null, extra: Partial<ShapeLayer> = {}): ShapeLayer =>
  ({ ...newShape('rect', x, y, w, h), fill: typeof fill === 'string' ? solid(fill) : fill, ...extra });
const disc = (x: number, y: number, d: number, fill: Paint | null, extra: Partial<ShapeLayer> = {}): ShapeLayer => ({ ...newShape('ellipse', x, y, d, d), fill, ...extra });

export function groupOf(name: string, children: Layer[]): GroupLayer {
  const b = unionBounds(children);
  return { id: uid(), name, type: 'group', children, x: b.x, y: b.y, w: b.w, h: b.h, rot: 0, flipX: false, flipY: false, opacity: 1, blend: 'normal', visible: true, locked: false };
}
export const font = (family: string, weight = 400, italic = false) => ({ family, weight, italic });

export const BACKGROUNDS: { name: string; fill: Paint }[] = [
  { name: 'Sunset', fill: gradient(90, '#1a0a3c', '#6a1b9a', '#ff4f9a', '#ffb36b') },
  { name: 'Pink sky', fill: gradient(90, '#7ee8fa', '#c9b6ff', '#ff9ad5') },
  { name: 'Lagoon', fill: gradient(90, '#0b3866', '#12a4b5', '#a8f5e0') },
  { name: 'Peach', fill: gradient(60, '#ffd3a5', '#fd6585') },
  { name: 'Midnight', fill: gradient(90, '#05051a', '#1b1464', '#5b2a86') },
  { name: 'Cotton candy', fill: gradient(35, '#a1ffe8', '#fbc2eb', '#a6c1ee') },
  { name: 'Old desktop', fill: solid('#008080') },
  { name: 'Paper', fill: solid('#f7f1e3') },
];

type Type = TextLayer | TracklistLayer;
const reset = (l: Type) => { delete l.outline; delete l.shadow; delete l.fillInk; };
/** Each changes only colour, outline and shadow. The font and the words stay. */
export const TEXT_STYLES: { name: string; apply: (l: Type) => void }[] = [
  { name: 'Chrome', apply: (l) => { reset(l); l.fillInk = true; l.fill = gradient(90, [0, '#123a9c'], [0.2, '#58b7ff'], [0.47, '#f4fdff'], [0.5, '#3a0d52'], [0.62, '#a8328f'], [0.85, '#ffb3e3'], [1, '#ffffff']); l.outline = { color: '#1a0a3c', width: 0.3 }; } },
  { name: 'Sunset', apply: (l) => { reset(l); l.fillInk = true; l.fill = gradient(90, '#fff27a', '#ff6b9d', '#a62bff'); l.shadow = { dx: 0.5, dy: 0.5, blur: 0, color: '#1a0a3c', opacity: 1 }; } },
  { name: 'Neon', apply: (l) => { reset(l); l.fill = solid('#fff4fd'); l.outline = { color: '#ff4fd8', width: 0.2 }; l.shadow = { dx: 0, dy: 0, blur: 4, color: '#ff2bd6', opacity: 1 }; } },
  { name: 'Colour split', apply: (l) => { reset(l); l.fill = solid('#eaffff'); l.outline = { color: '#19d3e6', width: 0.15 }; l.shadow = { dx: 0.7, dy: 0, blur: 0, color: '#ff2a6d', opacity: 1 }; } },
  { name: 'Laser', apply: (l) => { reset(l); l.fill = solid('#12062e'); l.outline = { color: '#39f3ff', width: 0.35 }; } },
  { name: 'Hard shadow', apply: (l) => { reset(l); l.fill = solid('#ffffff'); l.shadow = { dx: 1, dy: 1, blur: 0, color: '#12a4b5', opacity: 1 }; } },
  { name: 'Plain', apply: (l) => { reset(l); l.fill = solid(l.fill.type === 'solid' ? l.fill.color : '#111111'); } },
];

const GREY = '#c6c6c6', NAVY = gradient(0, '#0a0a80', '#1b8ad0');
/** A raised or pressed panel with two-tone edges. */
export function bevel(x: number, y: number, w: number, h: number, fill: Paint | string = GREY, pressed = false, t = 0.3): Layer[] {
  const [light, dark] = pressed ? ['#6e6e6e', '#ffffff'] : ['#ffffff', '#4a4a4a'];
  return [box(x, y, w, h, dark, { name: 'Shade' }), box(x, y, w - t, h - t, light, { name: 'Light' }), box(x + t, y + t, w - 2 * t, h - 2 * t, fill, { name: 'Panel' })];
}
const PIXEL: Partial<TextStyle> = { font: font('DotGothic16'), lineHeight: 1.2 };
function button(label: string, x: number, y: number, w: number, h: number, size = 7): Layer[] {
  return [...bevel(x, y, w, h), newText(x, y, w, h, { ...PIXEL, name: label, text: label, size, align: 'center', valign: 'middle' })];
}
/** A desktop window of ordinary layers. `body` receives the space inside it. */
export function retroWindow(x: number, y: number, w: number, h: number, title: Partial<TextLayer>, body: (x: number, y: number, w: number, h: number) => Layer[] = () => [], inside: Paint | string = '#ffffff', bar: Paint = NAVY): GroupLayer {
  const b = 4.6, m = 0.9;
  const keys = [0, 1, 2].map((i) => x + w - m - 0.6 - (3 - i) * 3.7);
  const inner = [x + m + 0.3, y + m + b + 0.9, w - 2 * m - 0.6, h - 2 * m - b - 1.2] as const;
  return groupOf('Window', [
    ...bevel(x, y, w, h), box(x + m, y + m, w - 2 * m, b, bar, { name: 'Title bar' }),
    newText(x + m + 1, y + m, w - 2 * m - 14, b, { ...PIXEL, name: 'Window title', size: 7, fill: solid('#ffffff'), valign: 'middle', ...title }),
    ...keys.flatMap((k) => bevel(k, y + m + 0.7, 3.4, 3.2, GREY, false, 0.2)),
    box(keys[0] + 0.9, y + m + 2.7, 1.3, 0.4, '#111111', { name: 'Minimise' }),
    box(keys[1] + 0.9, y + m + 1.4, 1.6, 1.6, null, { name: 'Maximise', outline: { color: '#111111', width: 0.25 } }),
    ...[45, -45].map((rot): Layer => ({ ...newShape('line', keys[2] + 0.6, y + m + 1.8, 2.2, 1), name: 'Close', rot, outline: { color: '#111111', width: 0.35 } })),
    ...bevel(inner[0] - 0.3, inner[1] - 0.3, inner[2] + 0.6, inner[3] + 0.6, inside, true), ...body(...inner),
  ]);
}
export const messageBox = (x: number, y: number, w: number, h: number, title: Partial<TextLayer>, message: Partial<TextLayer>): GroupLayer =>
  retroWindow(x, y, w, h, title, (ix, iy, iw, ih) => [
    disc(ix + 2.5, iy + ih / 2 - 7, 8, solid('#ffd23f'), { name: 'Icon', outline: { color: '#111111', width: 0.25 } }),
    newText(ix + 2.5, iy + ih / 2 - 7, 8, 8, { ...PIXEL, name: 'Icon mark', text: '!', size: 15, align: 'center', valign: 'middle' }),
    newText(ix + 13, iy + 1, iw - 15, ih - 9, { ...PIXEL, name: 'Message', size: 9, valign: 'middle', ...message }),
    ...button('OK', ix + iw / 2 - 8, iy + ih - 7, 16, 5.4),
  ], GREY);
function player(): Layer {
  return retroWindow(0, 0, 58, 26, { text: 'プレーヤー' }, (x, y, w) => [
    box(x + 2, y + 2, w - 4, 7.5, '#0a1f14', { name: 'Display' }),
    newText(x + 3, y + 2, w - 6, 7.5, { name: 'Display text', font: font('VT323'), text: '▶ 03:45  STEREO', size: 14, fill: solid('#5dffa0'), valign: 'middle' }),
    ...['|◀', '▶', '■', '▶|'].flatMap((t, i) => button(t, x + 2 + i * 9.5, y + 11.5, 8.5, 5.4, 6)),
  ], GREY);
}

/** Uses the album's label, or an invented one until it is filled in. */
const labelText = (extra: Partial<TextLayer>, x: number, y: number, w: number, h: number) =>
  newLinkedText('label', x, y, w, h, { name: 'Label name', align: 'center', valign: 'middle', ...extra, link: { fields: ['label'], separator: ' ', active: true, sample: 'MIRAGE PLAZA' } });
export const LABELS: { name: string; make: (ink: string) => GroupLayer }[] = [
  { name: 'Setting sun', make: (ink) => groupOf('Label logo', [newPattern('sun', 6, 0, 14, 14, { fill: solid(ink), count: 4, weight: 0.6 }), labelText({ font: font('Orbitron', 800), size: 7, fill: solid(ink), tracking: 60 }, 0, 15, 26, 7)]) },
  { name: 'Globe', make: (ink) => {
    const o = { color: ink, width: 0.45 };
    return groupOf('Label logo', [disc(0, 0, 14, null, { outline: o }), { ...newShape('ellipse', 3.6, 0, 6.8, 14), fill: null, outline: o },
      ...[3.5, 7, 10.5].map((y): Layer => { const half = Math.sqrt(49 - (y - 7) ** 2); return { ...newShape('line', 7 - half, y - 0.5, half * 2, 1), outline: o }; }),
      labelText({ font: font('Playfair Display', 700, true), size: 10, fill: solid(ink), align: 'left' }, 16, 2, 34, 10)]);
  } },
  { name: 'Triangle', make: (ink) => groupOf('Label logo', [newPattern('triangle', 5, 0, 16, 14, { fill: solid(ink), weight: 1.1 }), disc(10.6, 7, 4.8, solid(ink)), labelText({ font: font('Oswald', 700), size: 8, fill: solid(ink), tracking: 80 }, 0, 15, 26, 7)]) },
  { name: 'Seal', make: (ink) => groupOf('Label logo', [box(0, 0, 13, 13, ink, { radius: 1.6, name: 'Seal' }), newText(0, 0, 13, 13, { name: 'Seal mark', text: '夢音', vertical: true, font: font('Shippori Mincho', 800), size: 16, lineHeight: 1, align: 'center', valign: 'middle', fill: solid('#ffffff') }), labelText({ font: font('Shippori Mincho', 800), size: 9, fill: solid(ink), align: 'left' }, 15, 2, 34, 9)]) },
];

const linked = (field: 'price' | 'catalog', sample: string) => ({ text: '', link: { fields: [field], separator: ' ', active: true, sample } });
export const priceBox = (x: number, y: number, w: number, ink: string, paper: string): GroupLayer => groupOf('Price', [
  box(x, y, w, 9, paper, { name: 'Price frame', outline: { color: ink, width: 0.3 } }),
  box(x, y, w * 0.27, 9, ink, { name: 'Price tab' }),
  newText(x, y, w * 0.27, 9, { name: 'Price label', text: '定価', font: font('Noto Sans JP', 700), size: 7.5, align: 'center', valign: 'middle', fill: solid(paper) }),
  newText(x + w * 0.29, y + 0.5, w * 0.7, 5.2, { name: 'Price', ...linked('price', '¥2,500'), font: font('Noto Sans JP', 700), size: 11, lineHeight: 1.1, align: 'center', valign: 'middle', fill: solid(ink) }),
  newText(x + w * 0.29, y + 5.5, w * 0.7, 3, { name: 'Tax', text: '（税込）', font: font('Noto Sans JP'), size: 5, lineHeight: 1.1, align: 'center', valign: 'middle', fill: solid(ink) }),
]);
export const OBI_PARTS: { name: string; make: (ink: string) => Layer }[] = [
  { name: 'Price', make: (ink) => priceBox(0, 0, 34, ink, '#ffffff') },
  { name: 'Catalogue number', make: (ink) => groupOf('Catalogue number', [box(0, 0, 30, 6.5, null, { outline: { color: ink, width: 0.3 }, name: 'Frame' }), newText(0.5, 0, 29, 6.5, { name: 'Catalogue number', ...linked('catalog', 'MPZ-0095'), font: font('Oswald', 700), size: 10, tracking: 60, align: 'center', valign: 'middle', fill: solid(ink) })]) },
  { name: 'Stereo', make: (ink) => groupOf('Stereo', [box(0, 0, 24, 6, ink, { radius: 3, name: 'Badge' }), newText(0, 0, 24, 6, { name: 'Stereo', text: 'STEREO', font: font('Orbitron', 800), size: 7.5, tracking: 100, align: 'center', valign: 'middle', fill: solid('#ffffff') })]) },
  { name: 'Limited edition', make: () => groupOf('Limited edition', [disc(0, 0, 18, solid('#e8262a'), { name: 'Sticker' }), newText(1, 1, 16, 16, { name: 'Sticker text', text: '初回\n限定盤', font: font('Noto Sans JP', 700), size: 11, lineHeight: 1.1, align: 'center', valign: 'middle', fill: solid('#ffffff') })]) },
  { name: 'Slogan', make: (ink) => newText(0, 0, 14, 80, { name: 'Slogan', text: '永遠に続く、\n午前三時のショッピングモール。', vertical: true, font: font('Shippori Mincho', 800), size: 11, lineHeight: 1.6, valign: 'middle', fill: solid(ink) }) },
  { name: 'Small print', make: (ink) => newText(0, 0, 36, 10, { name: 'Small print', text: 'このCDを権利者の許諾なく賃貸業に使用すること、\n無断で複製・放送することを禁じます。', font: font('Noto Sans JP'), size: 4.5, lineHeight: 1.5, valign: 'middle', fill: solid(ink) }) },
];

const SIZES: Record<PatternKind, [number, number]> = {
  floor: [120, 50], checker: [120, 50], grid: [60, 60], tiles: [48, 48], sun: [56, 56], lines: [120, 120], dots: [60, 60], stars: [70, 50],
  triangle: [40, 35], zigzag: [50, 7], palm: [44, 60], column: [20, 80], city: [120, 40],
};
export const PATTERN_KINDS = Object.keys(PATTERNS) as PatternKind[];
export const kitPattern = (k: PatternKind): Layer => newPattern(k, 0, 0, ...SIZES[k], k === 'lines' ? { opacity: 0.35 } : {});
export const WINDOWS: { name: string; make: () => Layer }[] = [
  { name: 'Window', make: () => retroWindow(0, 0, 70, 50, { text: '無題' }) },
  { name: 'Pink window', make: () => retroWindow(0, 0, 70, 50, { text: 'ａｅｓｔｈｅｔｉｃ' }, undefined, gradient(90, '#a1ffe8', '#fbc2eb'), gradient(0, '#ff6ec7', '#a66bff')) },
  { name: 'Message', make: () => messageBox(0, 0, 62, 30, { text: 'エラー' }, { text: '現実が見つかりません。' }) },
  { name: 'Player', make: player },
];
