import type { Rect } from '../engine/path';
import { edgeLayers, newBackLine, isEarlierLink, newBarcode, newImage, newLinkedText, newShape, newText, newTracklist, solid, surfaceOf, walk } from './factory';
import { bleedRect, getGeometry } from './geometry';
import { box, font, gradient, groupOf, LABELS, messageBox, newPattern, priceBox, retroWindow, TEXT_STYLES } from './kit';
import { shiftLayer } from './migrate';
import type { Album, AssetMeta, Effects, FontRef, Layer, Paint, Project, SurfaceId, TextLayer, TracklistLayer } from './types';

/** Everything a style decides. Sizes start generous, and `fitText` shrinks what is too long. */
export interface Template {
  id: string; name: string; note: string;
  /** Treatment of the user's own picture. */
  look: Effects;
  /** Words that show the design before there are album details. The dialog can also put the title and tracks in the album. */
  sample?: Partial<Album>;
  front(c: Ctx): Layer[];
  back: { fill: (c: Ctx) => Layer[]; head: Partial<TextLayer>; list: Partial<TracklistLayer>; ink: string; panel?: Paint; label: number };
  edge: Partial<TextLayer>;
  obi: { paper: Paint; ink: string; accent: string; onAccent: string; title: Partial<TextLayer>; slogan: string; decor?: (r: Rect) => Layer[] };
  disc: { fill: (c: Ctx) => Layer[]; title: Partial<TextLayer>; ink: string };
}
interface Ctx {
  a: Album; w: number; h: number; full: Rect;
  /** Left and right limits that keep a strip off the spines. */
  across: { x: number; w: number }; picture: AssetMeta | null;
  /** The user's picture in a frame, or the drawing that stands in for it. */
  photo(r: Rect, otherwise: Layer[]): Layer[];
}

/** Stands where a picture goes. A picture that is dropped on it takes its place and gets the template's look. */
const pictureFrame = (r: Rect, fill: string, look: Effects): Layer => box(r.x, r.y, r.w, r.h, fill, { name: 'Picture', placeholder: look });
const locked = (l: Layer): Layer => ({ ...l, locked: true });
const paint = (r: Rect, fill: Paint | string, name = 'Background') => locked(box(r.x, r.y, r.w, r.h, fill, { name }));
const title = (x: number, y: number, w: number, h: number, extra: Partial<TextLayer>) => newLinkedText('title', x, y, w, h, { name: 'Album title', align: 'center', valign: 'middle', lineHeight: 1.1, ...extra });
const artist = (x: number, y: number, w: number, h: number, extra: Partial<TextLayer>) => newLinkedText('artist', x, y, w, h, { name: 'Artist', align: 'center', valign: 'middle', ...extra });
/** The Japanese title, or the ordinary one until there is a Japanese one. */
const jpTitle = (x: number, y: number, w: number, h: number, extra: Partial<TextLayer>) =>
  newText(x, y, w, h, { name: 'Japanese title', text: '', align: 'center', valign: 'middle', link: { fields: ['titleJp', 'title'], separator: ' ', active: true, first: true }, ...extra });
const styled = (l: TextLayer, name: string): TextLayer => { TEXT_STYLES.find((s) => s.name === name)!.apply(l); return l; };
const lines = (r: Rect, count: number, opacity: number) => locked(newPattern('lines', r.x, r.y, r.w, r.h, { count, opacity }));

const SUNSET = gradient(90, '#170836', '#5b1a8a', '#ff4f9a', '#ffb36b');
const sunsetScene = (r: Rect, columns = 14): Layer[] => {
  const horizon = r.y + r.h * 0.62, d = Math.min(r.w, r.h) * 0.5;
  return [
    box(r.x, r.y, r.w, r.h * 0.62 + 0.1, SUNSET, { name: 'Sky' }),
    newPattern('stars', r.x, r.y, r.w, r.h * 0.3, { count: 30, weight: r.w / 45 }),
    newPattern('sun', r.x + r.w / 2 - d / 2, horizon - d * 0.8, d, d),
    box(r.x, horizon, r.w, r.h * 0.38, gradient(90, '#2b0b57', '#0b0422'), { name: 'Ground' }),
    newPattern('floor', r.x, horizon, r.w, r.h * 0.38, { count: columns, weight: r.w / 300, fill: gradient(90, '#ff9ae8', '#22e0ff') }),
  ];
};
const nightScene = (r: Rect): Layer[] => [
  box(r.x, r.y, r.w, r.h, gradient(90, '#04041a', '#1a1452', '#6a2a7e'), { name: 'Sky' }),
  { ...newShape('ellipse', r.x + r.w * 0.56, r.y + r.h * 0.19, r.w * 0.17, r.w * 0.17), name: 'Moon', fill: solid('#ffe9c9'), shadow: { dx: 0, dy: 0, blur: 9, color: '#ffb0e0', opacity: 0.9 } },
  newPattern('city', r.x, r.y + r.h * 0.36, r.w, r.h * 0.5, { count: 14, fill: solid('#2a1c5e'), weight: 0, name: 'Far skyline' }),
  box(r.x, r.y + r.h * 0.55, r.w, r.h * 0.4, '#ffb765', { name: 'Window light' }),
  newPattern('city', r.x, r.y + r.h * 0.47, r.w, r.h * 0.53, { count: 9, fill: solid('#0b0724'), weight: 0.32 }),
];

const NIGHT = '#0a0908', GOLD = '#c9a463';
/** Warm black and white, like an old print. */
const NOIR: Effects = { duotone: [NIGHT, '#f6e8c8'], grain: 0.08 };

export const TEMPLATES: Template[] = [
  {
    id: 'sunset', name: 'Sunset drive', note: 'Striped sun, neon grid and a brush-script title',
    look: { duotone: ['#2b0b57', '#ffb36b'], grain: 0.08 },
    front: (c) => [
      ...c.photo(c.full, sunsetScene(c.full)),
      newPattern('palm', -4, c.h * 0.24, 46, 78), newPattern('palm', c.w - 38, c.h * 0.34, 40, 66, { flipX: true }),
      styled(title(8, 8, c.w - 16, 34, { font: font('Mr Dafoe'), size: 58, lineHeight: 0.95, rot: -5 }), 'Chrome'),
      artist(12, c.h - 18, c.w - 24, 9, { font: font('Orbitron', 800), size: 13, tracking: 240, fill: solid('#ffffff') }),
    ],
    back: {
      fill: (c) => [paint(c.full, gradient(90, '#170836', '#3a1270', '#0b0422')), locked(newPattern('floor', c.full.x, c.h * 0.7, c.full.w, c.full.y + c.full.h - c.h * 0.7, { count: 16, weight: 0.3, opacity: 0.55, fill: gradient(90, '#ff4fd8', '#22e0ff') }))],
      head: { font: font('Mr Dafoe'), size: 24, fill: solid('#ff9ad5') }, list: { font: font('Orbitron', 500), size: 9, fill: solid('#ffffff') }, ink: '#ffb3e3', label: 0,
    },
    edge: { font: font('Orbitron', 800), fill: solid('#ffffff'), tracking: 60 },
    obi: { paper: gradient(90, '#ff4f9a', '#ff8a5c'), ink: '#ffffff', accent: '#1a0a3c', onAccent: '#ffd23f', title: { font: font('Reggae One'), size: 44 }, slogan: '夕陽のハイウェイを、\nどこまでも。' },
    disc: { fill: (c) => c.photo(c.full, sunsetScene(c.full, 12)), title: { font: font('Mr Dafoe'), size: 30, fill: solid('#ffffff') }, ink: '#ffffff' },
  },
  {
    id: 'mall', name: 'Mallsoft', note: 'Pastel arcade with columns, a checker floor and a serif title',
    look: { duotone: ['#1f6f78', '#ffd6ec'], halftone: { cells: 150 } },
    front: (c) => {
      const f = c.full, floor = c.h * 0.68;
      const r = { x: c.w / 2 - 31, y: 34, w: 62, h: 44 };
      return [
        paint(f, gradient(90, '#aef3ea', '#e6dcff', '#ffc4e6')),
        box(f.x, floor, f.w, f.y + f.h - floor, '#fff4fb', { name: 'Floor' }),
        newPattern('checker', f.x, floor, f.w, f.y + f.h - floor, { count: 9, fill: gradient(90, '#ffc4e6', '#ff7dbb') }),
        ...c.photo(r, [
          box(r.x, r.y, r.w, r.h, gradient(90, '#3fb8c4', '#ffd1ec'), { name: 'Sky' }),
          newPattern('sun', r.x + 17, r.y + 8, 28, 28, { fill: gradient(90, '#fff3b0', '#ff7dbb') }),
          newPattern('palm', r.x + 2, r.y + 8, 24, 36, { fill: solid('#1f6f78') }), newPattern('palm', r.x + 40, r.y + 14, 20, 30, { fill: solid('#1f6f78'), flipX: true }),
        ]),
        box(r.x, r.y, r.w, r.h, null, { name: 'Frame', outline: { color: '#ffffff', width: 1.6 } }),
        ...[8, c.w - 24].map((x): Layer => newPattern('column', x, 30, 16, 62, { shadow: { dx: 0.8, dy: 0.8, blur: 2, color: '#a04c86', opacity: 0.35 } })),
        jpTitle(10, 7, c.w - 20, 20, { font: font('Shippori Mincho', 800), size: 40, fill: solid('#1f6f78') }),
        title(12, c.h - 25, c.w - 24, 12, { font: font('Playfair Display', 700, true), size: 23, fill: solid('#7a2460') }),
        artist(12, c.h - 13, c.w - 24, 7, { font: font('Playfair Display', 400), size: 10, tracking: 200, fill: solid('#7a2460') }),
      ];
    },
    back: {
      fill: (c) => [paint(c.full, gradient(90, '#aef3ea', '#ffd3ec')), locked(newPattern('checker', c.full.x, c.h * 0.74, c.full.w, c.full.y + c.full.h - c.h * 0.74, { count: 10, fill: solid('#ffffff'), opacity: 0.7 }))],
      head: { font: font('Playfair Display', 700, true), size: 17, fill: solid('#7a2460') }, list: { font: font('Shippori Mincho', 800), size: 9.5, fill: solid('#1c4f56') }, ink: '#7a2460', label: 1,
    },
    edge: { font: font('Playfair Display', 700), fill: solid('#7a2460'), tracking: 40 },
    obi: { paper: solid('#fff7fb'), ink: '#1f6f78', accent: '#ff7dbb', onAccent: '#ffffff', title: { font: font('Shippori Mincho', 800), size: 46 }, slogan: '閉店後の館内に流れる、\nやさしい音楽。' },
    disc: { fill: (c) => [paint(c.full, gradient(90, '#aef3ea', '#ffc4e6')), newPattern('checker', 0, 78, 120, 42, { count: 9, fill: solid('#ff7dbb') })], title: { font: font('Playfair Display', 700, true), size: 22, fill: solid('#7a2460') }, ink: '#7a2460' },
  },
  {
    id: 'late', name: 'Late night lo-fi', note: 'City lights, tape wear and small quiet type',
    look: { tape: 0.45, shift: 3, scanlines: { count: 240, amount: 0.3 }, grain: 0.2 },
    front: (c) => [
      ...c.photo(c.full, nightScene(c.full)),
      box(c.full.x, c.h * 0.55, c.full.w, c.full.y + c.full.h - c.h * 0.55, gradient(90, [0, '#04041a', 0], [0.45, '#04041a', 0.8], [1, '#04041a', 0.9]), { name: 'Shade' }), lines(c.full, 110, 0.28),
      newText(8, 8, 50, 8, { name: 'Tape display', font: font('VT323'), text: 'PLAY ▶', size: 22, fill: solid('#ffffff'), valign: 'middle' }),
      newText(c.w - 48, 8, 40, 8, { name: 'Tape counter', font: font('VT323'), text: 'SP 0:03:00', size: 18, align: 'right', fill: solid('#ffffff'), valign: 'middle' }),
      jpTitle(8, c.h - 42, c.w - 16, 16, { font: font('DotGothic16'), size: 34, align: 'left', fill: solid('#ffffff'), shadow: { dx: 0.6, dy: 0, blur: 0, color: '#ff2a6d', opacity: 1 } }),
      title(8, c.h - 25, c.w - 16, 8, { font: font('VT323'), size: 19, align: 'left', tracking: 60, fill: solid('#9ff4ff') }),
      artist(8, c.h - 16, c.w - 16, 7, { font: font('VT323'), size: 15, align: 'left', tracking: 60, fill: solid('#ffffff') }),
    ],
    back: {
      fill: (c) => [...c.photo(c.full, [paint(c.full, gradient(90, '#04041a', '#1a1452', '#2c1650'))]), locked(box(c.full.x, c.full.y, c.full.w, c.full.h, { type: 'linear', angle: 90, stops: [{ offset: 0, color: '#04041a', alpha: 0.72 }, { offset: 1, color: '#04041a', alpha: 0.5 }] }, { name: 'Shade' })), lines(c.full, 110, 0.25)],
      head: { font: font('DotGothic16'), size: 15, fill: solid('#ff9ad5') }, list: { font: font('DotGothic16'), size: 9.5, fill: solid('#e9fbff') }, ink: '#9ff4ff', label: 3,
    },
    edge: { font: font('DotGothic16'), fill: solid('#ffffff') },
    obi: { paper: solid('#0b0724'), ink: '#ffffff', accent: '#ff4fa0', onAccent: '#ffffff', title: { font: font('DotGothic16'), size: 42 }, slogan: '午前三時、\n眠れない街のための音楽。', decor: (r) => [newPattern('stars', r.x, r.y, r.w, r.h, { count: 40, weight: 2, opacity: 0.5 })] },
    disc: { fill: (c) => [...c.photo(c.full, nightScene(c.full)), lines(c.full, 110, 0.28)], title: { font: font('DotGothic16'), size: 20, fill: solid('#ffffff') }, ink: '#ffffff' },
  },
  {
    id: 'city', name: '80s Japanese CD', note: 'Cream paper, bold stripes and a red obi with a price',
    look: {},
    front: (c) => {
      const f = c.full, r = { x: 12, y: 32, w: c.w - 24, h: 62 };
      return [
        paint(f, '#f7f1e3'),
        ...['#e8262a', '#ff8a1f', '#ffc928', '#19a7b8'].map((color, i) => box(f.x, 78 + i * 5, f.w, 5, color, { name: 'Stripe' })),
        ...c.photo(r, [
          box(r.x, r.y, r.w, r.h, gradient(90, '#2f9fe0', '#bfeaf5'), { name: 'Sky' }),
          { ...newShape('ellipse', r.x + 58, r.y + 8, 22, 22), name: 'Sun', fill: solid('#fff6c9') },
          newPattern('city', r.x, r.y + 24, r.w, 28, { count: 13, fill: solid('#ffffff'), weight: 0.6 }),
          box(r.x, r.y + 51, r.w, 11, gradient(90, '#0f6ea8', '#19a7b8'), { name: 'Sea' }),
          newPattern('palm', r.x + 3, r.y + 7, 32, 55, { fill: solid('#0c4a46') }),
        ]),
        box(r.x, r.y, r.w, r.h, null, { name: 'Frame', outline: { color: '#ffffff', width: 1.2 } }),
        jpTitle(10, 6, c.w - 20, 17, { font: font('RocknRoll One', 400, true), size: 38, fill: solid('#e8262a') }),
        title(10, 23, c.w - 20, 7, { font: font('Oswald', 700), size: 13, tracking: 260, fill: solid('#1d2a5b') }),
        artist(10, c.h - 17, c.w - 20, 10, { font: font('Pacifico'), size: 19, fill: solid('#1d2a5b') }),
      ];
    },
    back: {
      fill: (c) => [paint(c.full, '#f7f1e3'), ...['#e8262a', '#ff8a1f', '#ffc928', '#19a7b8'].map((color, i) => locked(box(c.across.x, c.h * 0.6 + i * 2.2, c.across.w, 2.2, color, { name: 'Stripe' })))],
      head: { font: font('RocknRoll One', 400, true), size: 15, fill: solid('#e8262a') }, list: { font: font('Noto Sans JP', 700), size: 8.5, fill: solid('#1d2a5b') }, ink: '#1d2a5b', label: 2,
    },
    edge: { font: font('Noto Sans JP', 700), fill: solid('#1d2a5b') },
    obi: { paper: solid('#e8262a'), ink: '#ffffff', accent: '#ffffff', onAccent: '#e8262a', title: { font: font('RocknRoll One'), size: 44 }, slogan: '都会の風が恋しくなる、\n珠玉のシティ・サウンド。', decor: (r) => ['#ff8a1f', '#ffc928', '#19a7b8'].map((color, i) => box(r.x, 12 + i * 1.1, r.w, 1.15, color, { name: 'Stripe' })) },
    disc: { fill: (c) => [paint(c.full, '#f7f1e3'), ...['#e8262a', '#ff8a1f', '#ffc928', '#19a7b8'].map((color, i) => box(0, 74 + i * 5, 120, 5, color, { name: 'Stripe' }))], title: { font: font('Oswald', 700), size: 20, tracking: 60, fill: solid('#e8262a') }, ink: '#1d2a5b' },
  },
  {
    id: 'desktop', name: 'Desktop dream', note: 'Old computer windows with pixel type',
    look: { dither: { cells: 200, levels: 4 } },
    front: (c) => {
      const f = c.full;
      const link = (first: 'title' | 'artist') => ({ text: '', link: { fields: [first], separator: ' ', active: true } });
      return [
        paint(f, gradient(90, '#0a8f94', '#1b6fae', '#b06ad6')), newPattern('grid', f.x, f.y, f.w, f.h, { count: 21, weight: 0.12, opacity: 0.35, fill: solid('#ffffff') }),
        retroWindow(24, 12, c.w - 34, 66, link('artist'), (x, y, w, h) => c.photo({ x, y, w, h }, sunsetScene({ x, y, w, h }, 12)), '#000000'),
        messageBox(8, 66, 72, 34, { text: 'お知らせ' }, { text: '', link: { fields: ['titleJp', 'title'], separator: ' ', active: true, first: true }, size: 17 }),
        box(f.x, c.h - 9, f.w, 9 + f.y + f.h - c.h, '#c6c6c6', { name: 'Taskbar' }), box(f.x, c.h - 9, f.w, 0.3, '#ffffff', { name: 'Taskbar edge' }),
        newText(4, c.h - 8.3, 22, 5, { name: 'Start', text: '■ スタート', font: font('DotGothic16'), size: 9, lineHeight: 1.1, valign: 'middle' }),
        title(28, c.h - 8.3, c.w - 54, 5, { font: font('DotGothic16'), size: 9, lineHeight: 1.1, align: 'left' }),
        newText(c.w - 24, c.h - 8.3, 20, 5, { name: 'Clock', text: '3:00 AM', font: font('DotGothic16'), size: 9, lineHeight: 1.1, align: 'right', valign: 'middle' }),
      ];
    },
    back: {
      fill: (c) => [paint(c.full, gradient(90, '#0a8f94', '#1b6fae', '#b06ad6'))],
      head: { font: font('DotGothic16'), size: 9, fill: solid('#ffffff') }, list: { font: font('DotGothic16'), size: 9, fill: solid('#111111') }, ink: '#ffffff', panel: solid('#ffffff'), label: 1,
    },
    edge: { font: font('DotGothic16'), fill: solid('#ffffff') },
    obi: { paper: solid('#c6c6c6'), ink: '#0a0a80', accent: '#0a0a80', onAccent: '#ffffff', title: { font: font('DotGothic16'), size: 42 }, slogan: '接続しています…\nしばらくお待ちください。' },
    disc: { fill: (c) => [paint(c.full, gradient(90, '#0a8f94', '#1b6fae', '#b06ad6')), newPattern('grid', 0, 0, 120, 120, { count: 20, weight: 0.12, opacity: 0.35, fill: solid('#ffffff') })], title: { font: font('Press Start 2P'), size: 13, fill: solid('#ffffff') }, ink: '#ffffff' },
  },
  {
    id: 'signal', name: 'Signal lost', note: 'Test-card bars, broken tape and heavy fullwidth letters',
    look: { tape: 1, shift: 10, scanlines: { count: 180, amount: 0.35 }, grain: 0.25 },
    front: (c) => {
      const f = c.full, bars = ['#e9e9e9', '#e8e337', '#38dfe4', '#36d95a', '#e645dc', '#e53a3a', '#3047e0'];
      return [
        paint(f, '#0a0a0f'),
        ...c.photo(f, [...bars.map((color, i) => box(f.x + (i * f.w) / 7, f.y, f.w / 7 + 0.05, f.h * 0.68, color, { name: 'Bar' })),
          ...[...bars].reverse().map((color, i) => box(f.x + (i * f.w) / 7, f.y + f.h * 0.68, f.w / 7 + 0.05, f.h * 0.07, i % 2 ? '#0a0a0f' : color, { name: 'Bar' }))]),
        box(f.x, 40, f.w, 34, '#0a0a0f', { name: 'Title strip' }), lines(f, 100, 0.25),
        styled(jpTitle(7, 42, c.w - 14, 22, { font: font('Dela Gothic One'), size: 44, wide: true }), 'Colour split'),
        title(8, 64, c.w - 16, 8, { font: font('VT323'), size: 17, tracking: 120, fill: solid('#38dfe4') }),
        artist(8, c.h - 17, c.w - 16, 8, { font: font('VT323'), size: 18, tracking: 80, align: 'left', fill: solid('#ffffff') }),
        newText(c.w - 50, c.h - 17, 42, 8, { name: 'Channel', text: 'CH 03  無信号', font: font('DotGothic16'), size: 12, align: 'right', valign: 'middle', fill: solid('#ffffff') }),
      ];
    },
    back: {
      fill: (c) => [paint(c.full, '#0a0a0f'), ...['#e9e9e9', '#e8e337', '#38dfe4', '#36d95a', '#e645dc', '#e53a3a', '#3047e0'].map((color, i) => locked(box(c.across.x + (i * c.across.w) / 7, c.h * 0.615, c.across.w / 7, 3, color, { name: 'Bar' }))), lines(c.full, 100, 0.25)],
      head: { font: font('Dela Gothic One'), size: 14, fill: solid('#ffffff') }, list: { font: font('VT323'), size: 12.5, fill: solid('#e9e9e9'), lineHeight: 1.25 }, ink: '#38dfe4', label: 2,
    },
    edge: { font: font('Dela Gothic One'), fill: solid('#ffffff') },
    obi: { paper: solid('#e8e337'), ink: '#0a0a0f', accent: '#0a0a0f', onAccent: '#e8e337', title: { font: font('Dela Gothic One'), size: 42 }, slogan: '放送は終了しました。\n音楽だけが残りました。' },
    disc: { fill: (c) => [paint(c.full, '#0a0a0f'), ...['#e9e9e9', '#e8e337', '#38dfe4', '#36d95a', '#e645dc', '#e53a3a', '#3047e0'].map((color, i) => box((i * 120) / 7, 76, 120 / 7 + 0.05, 44, color, { name: 'Bar' })), lines(c.full, 100, 0.25)], title: { font: font('Dela Gothic One'), size: 18, fill: solid('#ffffff') }, ink: '#ffffff' },
  },
  {
    id: 'minuit', name: 'Minuit', note: 'Black and gold, with a tall title up the side, a framed picture and the tracks in a row',
    look: NOIR,
    sample: {
      title: 'Minuit', titleJp: '真夜中', artist: '[Artist name]',
      tracks: ['Avenue Déserte', 'Fourrure', 'Dernière Cigarette', 'L’Étoile', 'Personne ne Vient'].map((title, i) => ({ id: `minuit-${i + 1}`, disc: 1, number: i + 1, title, artist: '', duration: null })),
    },
    front: (c) => {
      const { w, h } = c, left = w * 0.049, right = w * 0.95;
      const frame = { x: w * 0.242, y: h * 0.05, w: w * 0.708, h: h * 0.799 };
      const long = h * 0.77, tall = w * 0.166;
      const small: Partial<TextLayer> = { font: font('Bodoni Moda', 500), size: 5.4, tracking: 180, lineHeight: 1.2, caps: true, fill: solid('#cfc4b0') };
      return [
        paint(c.full, NIGHT),
        ...c.photo(frame, [pictureFrame(frame, '#3a342a', NOIR)]),
        title(w * 0.123 - long / 2, h * 0.45 - tall / 2, long, tall, { font: font('Bodoni Moda Display'), size: 67.5, tracking: 11, lineHeight: 1, rot: -90, caps: true, fill: solid(GOLD) }),
        { ...newTracklist(left, h * 0.866, right - left, h * 0.056), name: 'Tracks in a row', inline: true, numbers: false, durations: false, font: font('Bodoni Moda', 500, true), size: 7.7, lineHeight: 1.2, fill: solid(GOLD) },
        artist(left, h * 0.922, (right - left) * 0.5, h * 0.024, { ...small, align: 'left' }),
        newText(left + (right - left) * 0.5, h * 0.922, (right - left) * 0.5, h * 0.024, { name: 'Place and time', text: 'Paris, minuit passé', valign: 'middle', ...small, align: 'right' }),
      ];
    },
    back: {
      fill: (c) => [paint(c.full, NIGHT)],
      head: { font: font('Bodoni Moda', 400, true), size: 18, fill: solid(GOLD) }, list: { font: font('Bodoni Moda', 500), size: 10, fill: solid('#e6dcc8') }, ink: GOLD, label: 1,
    },
    edge: { font: font('Bodoni Moda', 700), fill: solid(GOLD), tracking: 120, caps: true },
    obi: { paper: solid(GOLD), ink: NIGHT, accent: NIGHT, onAccent: GOLD, title: { font: font('Shippori Mincho', 800), size: 44 }, slogan: '真夜中を過ぎた街に、\nもう誰も来ない。' },
    disc: { fill: (c) => [paint(c.full, NIGHT)], title: { font: font('Bodoni Moda Display'), size: 34, tracking: 40, caps: true, fill: solid(GOLD) }, ink: GOLD },
  },
];

const context = (p: Project, a: Album, id: SurfaceId, picture: AssetMeta | null, look: Effects): Ctx => {
  const g = getGeometry(p, id), page = id === 'booklet-outside';
  const w = page ? p.profile.front.w : g.w;
  const full = { ...bleedRect(g), w: w + 2 * g.bleed };
  const panel = id === 'rear' ? g.regions.find((r) => r.id === 'panel')! : full;
  return {
    a, w, h: g.h, full, across: { x: panel.x, w: panel.w }, picture,
    photo: (r, otherwise) => (picture ? [{ ...newImage(picture, r.x, r.y, r.w, r.h), ...(Object.keys(look).length ? { effects: structuredClone(look) } : {}) }] : otherwise.length > 1 ? [groupOf('Scene', otherwise)] : otherwise),
  };
};

function rear(t: Template, p: Project, c: Ctx): Layer[] {
  const g = getGeometry(p, 'rear'), r = g.regions.find((x) => x.id === 'panel')!;
  const code = [...walk(surfaceOf(p, 'rear').layers)].find((l) => l.type === 'barcode');
  const { head, list, ink, panel, label } = t.back;
  const x = r.x + 8, w = r.w - 16, bottom = r.y + r.h, listH = r.h - 62, many = c.a.tracks.length > 11;
  const headLink = { fields: ['artist', 'title'] as const, separator: '  –  ' };
  const top = panel
    ? retroWindow(x - 2, r.y + 13, w + 4, listH + 8, { text: '', link: { fields: [...headLink.fields], separator: headLink.separator, active: true } }, undefined, panel)
    : newText(x, r.y + 7.5, w - 20, 7, { name: 'Heading', text: '', link: { fields: [...headLink.fields], separator: headLink.separator, active: true }, valign: 'middle', lineHeight: 1.1, ...head });
  const logo = LABELS[label].make(ink);
  const room = (code ? 90 : w) - logo.w;
  const small: Partial<TextLayer> = { font: font('Noto Sans JP'), size: 6, lineHeight: 1.4, valign: 'bottom', fill: solid(ink) };
  return [
    ...t.back.fill(c), top,
    { ...newTracklist(x + (panel ? 2 : 0), r.y + (panel ? 21 : 18.5), w - (panel ? 4 : 0), listH - (panel ? 1.5 : 0)), columns: many ? 2 : 1, ...list },
    shiftLayer(logo, x, bottom - 9 - logo.h),
    newLinkedText('credits', x + logo.w + 5, bottom - 30, room - 8, 10, { name: 'Credits', ...small }),
    newLinkedText('copyright', x + logo.w + 5, bottom - 19, room - 8, 10, { name: 'Copyright', ...small }),
    ...(code?.type === 'barcode' ? [newBarcode(code.digits, r.x + r.w - 6 - 37.29, bottom - 38.5)] : []),
  ];
}

function obi(t: Template, p: Project): Layer[] {
  const g = getGeometry(p, 'obi'), b = bleedRect(g), { paper, ink, accent, onAccent, title: style, slogan, decor } = t.obi;
  const [back, spine, front] = ['obi-back', 'obi-spine', 'obi-front'].map((id) => g.regions.find((r) => r.id === id)!);
  const v: Partial<TextLayer> = { vertical: true, align: 'left', valign: 'middle', fill: solid(ink), lineHeight: 1.15, ...style };
  const h = g.h, inner = front.w - 7, x = front.x + 3.5;
  const jp = { text: '', link: { fields: ['titleJp', 'title'] as ('titleJp' | 'title')[], separator: ' ', active: true, first: true } };
  const by = { text: '', link: { fields: ['artistJp', 'artist'] as ('artistJp' | 'artist')[], separator: ' ', active: true, first: true } };
  return [
    paint(b, paper, 'Paper'), ...(decor?.(b) ?? []),
    box(b.x, b.y, b.w, 12 + g.bleed, accent, { name: 'Top band' }),
    newLinkedText('catalog', x, 4, inner, 6, { name: 'Catalogue number', font: font('Oswald', 700), size: 10, lineHeight: 1.1, tracking: 60, align: 'center', valign: 'middle', fill: solid(onAccent) }),
    newText(x + inner * 0.4, 16, inner * 0.6, h - 35, { name: 'Japanese title', ...jp, ...v, wide: true }),
    newText(x + inner * 0.2, 16, inner * 0.2, h - 35, { name: 'Artist', ...by, ...v, size: 13, wide: true }),
    newText(x, 16, inner * 0.2, h - 35, { name: 'Slogan', text: slogan, vertical: true, align: 'left', valign: 'middle', font: font('Noto Sans JP', 700), size: 6.5, lineHeight: 1.35, fill: solid(ink) }),
    priceBox(x, h - 14, Math.min(34, inner), ink === '#ffffff' ? '#111111' : ink, '#ffffff'),
    newText(spine.x + 1, 16, spine.w - 2, h * 0.52, { name: 'Obi spine title', ...jp, ...v, size: 17, wide: true }),
    newText(spine.x + 1, 18 + h * 0.52, spine.w - 2, h * 0.48 - 24, { name: 'Obi spine artist', ...by, ...v, size: 10, align: 'right', wide: true }),
    newText(back.x + 3.5, 16, back.w - 7, h - 36, { name: 'Notice', text: 'この帯は大切に保管してください。\n紛失しても夢は続きます。', vertical: true, valign: 'middle', font: font('Noto Sans JP'), size: 6.5, lineHeight: 1.7, fill: solid(ink) }),
    newLinkedText('label', back.x + 3.2, h - 16, back.w - 6.4, 10, { name: 'Label', font: font('Noto Sans JP', 700), size: 6.5, lineHeight: 1.2, align: 'center', valign: 'middle', fill: solid(ink) }),
  ];
}

function discFace(t: Template, c: Ctx, p: Project): Layer[] {
  const { fill, title: style, ink } = t.disc;
  const small: Partial<TextLayer> = { font: (style.font as FontRef), size: 8, align: 'center', valign: 'middle', fill: solid(ink) };
  const top = 60 - p.disc.outer / 2;
  return [
    ...fill(c), title(26, top + 11, 68, 17, style), artist(24, top + 29, 72, 6, { ...small, size: 10 }),
    newLinkedText('catalog', 12, 56, 26, 8, { name: 'Catalogue number', ...small }),
    newText(82, 56, 26, 8, { name: 'Stereo', text: 'STEREO', ...small }),
  ];
}

/** New layers for every piece in use. Edge texts keep their words, direction and visibility. */
export function buildTemplate(t: Template, p: Project, a: Album, picture: AssetMeta | null): Partial<Record<SurfaceId, Layer[]>> {
  const c = (id: SurfaceId) => context(p, a, id, picture, t.look);
  const out: Partial<Record<SurfaceId, Layer[]>> = {};
  if (p.frontMode === 'single') out.front = t.front(c('front'));
  else {
    const cover = c('booklet-outside'), w = p.profile.front.w;
    const clip = (l: Layer, id: string): Layer => ({ ...l, clip: id });
    out['booklet-outside'] = [
      ...t.back.fill(cover).map((l) => clip(l, 'page-4')),
      clip(newLinkedText('credits', 12, 20, w - 24, 80, { name: 'Credits', align: 'center', valign: 'middle', font: font('Noto Sans JP'), size: 8, lineHeight: 1.6, fill: solid(t.back.ink) }), 'page-4'),
      ...t.front(cover).map((l) => clip(shiftLayer(l, w, 0), 'page-1')),
    ];
  }
  const old = surfaceOf(p, 'rear').layers.filter((l): l is TextLayer => l.type === 'text' && !!l.edge);
  const keep = (e: TextLayer): TextLayer => {
    const was = old.find((l) => l.edge === e.edge);
    return { ...e, ...(was ? { text: was.text, link: isEarlierLink(was) ? e.link : was.link, rot: was.rot, visible: was.visible, align: was.align } : {}) };
  };
  const edges = (edgeLayers(p) as TextLayer[]).map((e): TextLayer => ({ ...keep(e), tracking: 0, ...t.edge }));
  const panel = getGeometry(p, 'rear').regions.find((r) => r.id === 'panel')!;
  // Below the label logo and the small print.
  const line: TextLayer = { ...keep(newBackLine(panel)), x: panel.x + 8, y: panel.y + panel.h - 8, h: 4.5, size: 8, tracking: 0, font: t.edge.font!, fill: solid(t.back.ink) };
  out.rear = [...rear(t, p, c('rear')), ...edges, line];
  if (p.useObi) out.obi = obi(t, p);
  if (p.useDisc) out.disc = discFace(t, c('disc'), p);
  return out;
}

const SAMPLE: Partial<Album> = { title: 'Album title', titleJp: 'アルバム名', artist: 'Artist', artistJp: 'アーティスト', catalog: 'ABC-0001' };
/** True while the album has neither a title nor tracks, so that a template's own words can start it. */
export const isBlank = (a: Album) => !a.title.trim() && !a.titleJp.trim() && !a.tracks.length;
/** Stands in for details that are still empty, in previews and when sizing text. */
export const withSamples = (a: Album, own: Partial<Album> = {}): Album => ({
  ...a, ...Object.fromEntries(Object.entries({ ...SAMPLE, ...own }).filter(([k]) => k !== 'tracks' && !(a[k as 'title']).trim() && !(k === 'titleJp' && a.title.trim()) && !(k === 'artistJp' && a.artist.trim()))),
  tracks: a.tracks.length ? a.tracks : own.tracks ?? ['夜明け', 'Plaza', 'ネオン', 'Escalator', '雨音', 'Closing time'].map((title, i) => ({ id: `sample-${i}`, disc: 1, number: i + 1, title, artist: '', duration: 150 + i * 23 })),
});
