import { addAsset, makeCanvas } from '../engine/assets';
import { parseTracklist } from '../model/album';
import { newBarcode, newImage, newLinkedText, newProject, newShape, newText, newTracklist, solid, surfaceOf } from '../model/factory';
import { bleedRect, getGeometry } from '../model/geometry';
import type { AssetMeta, Project, TextLayer } from '../model/types';

/** An original drawing of a harbour at night, made in code so that the repository ships no artwork files. */
async function nightPicture(): Promise<AssetMeta> {
  const W = 2000, H = 1700;
  const c = makeCanvas(W, H), g = c.getContext('2d')!;
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sky = g.createLinearGradient(0, 0, 0, H);
  for (const [o, v] of [[0, '#0d1b2e'], [0.45, '#1f4a5f'], [0.62, '#e39a5b'], [0.64, '#17313f'], [1, '#081019']] as const) sky.addColorStop(o, v);
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f6e3c0'; g.beginPath(); g.arc(1640, 480, 110, 0, 7); g.fill();
  for (let i = 0; i < 160; i++) { g.globalAlpha = 0.2 + r() * 0.6; g.fillRect(r() * W, r() * H * 0.45, 3, 3); }
  g.globalAlpha = 1;
  for (let x = -20; x < W;) {
    const w = 50 + r() * 130, h = 90 + r() * 420, top = H * 0.635 - h;
    g.fillStyle = r() > 0.5 ? '#0b1722' : '#12222f'; g.fillRect(x, top, w, h);
    g.fillStyle = '#f3c37a';
    for (let wy = top + 18; wy < H * 0.62; wy += 26) for (let wx = x + 10; wx < x + w - 14; wx += 22) if (r() > 0.68) g.fillRect(wx, wy, 9, 12);
    x += w + (r() > 0.7 ? 26 : 0);
  }
  for (let i = 0; i < 420; i++) { const y = H * 0.645 + r() ** 1.6 * H * 0.35; g.globalAlpha = 0.1 + r() * 0.35; g.fillStyle = r() > 0.4 ? '#e9a765' : '#6fa3b0'; g.fillRect(r() * W, y, 20 + r() * 130, 2 + (y / H) * 4); }
  g.globalAlpha = 1;
  const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/jpeg', 0.9));
  return (await addAsset(blob, 'Harbour at night.jpg')).meta;
}
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40" width="100" height="40"><g fill="none" stroke="#f6e3c0" stroke-width="5"><circle cx="20" cy="20" r="15"/><path d="M40 35V5l20 30V5M70 5h25M82 5v30"/></g></svg>';

export async function demoProject(): Promise<Project> {
  const p = newProject();
  const night = await nightPicture();
  const logo = { ...(await addAsset(new Blob([LOGO], { type: 'image/svg+xml' }), 'Label logo.svg')).meta, library: true };
  p.name = 'Example: Harbour Lights';
  p.assets = { [night.sha]: night, [logo.sha]: logo };
  p.album = {
    artist: 'The Paper Lanterns', title: 'Harbour Lights', catalog: 'PLN-001', label: 'Example Records', year: '2026',
    titleJp: '港の灯り', artistJp: '', price: '',
    credits: 'Written and recorded by The Paper Lanterns', copyright: '℗ © 2026 Example Records. A fictional album.',
    tracks: parseTracklist('1. Last ferry 4:12\n2. Neon rain 3:38\n3. 東京の夜 5:04\n4. Paper boats 2:57\n5. Signal lamp 4:41\n6. Low tide 3:20\n7. Breakwater 6:15\n8. First train home 4:33'),
  };
  p.useObi = true;
  const cream = solid('#f6e3c0');
  const back = surfaceOf(p, 'rear');
  back.layers = back.layers.filter((l) => l.type !== 'tracklist');
  const put = (id: Parameters<typeof getGeometry>[1], ...layers: Project['surfaces'][number]['layers']) => surfaceOf(p, id).layers.unshift(...layers);
  const full = (id: Parameters<typeof getGeometry>[1]) => { const b = bleedRect(getGeometry(p, id)); return [b.x, b.y, b.w, b.h] as const; };
  const title = { font: { family: 'Oswald', weight: 700, italic: false }, fill: cream };
  put('front', { ...newImage(night, ...full('front')), locked: true },
    newLinkedText('title', 8, 8, 104, 18, { name: 'Album title', size: 38, lineHeight: 1.05, ...title }),
    newLinkedText('artist', 8, 25, 104, 8, { name: 'Artist', size: 14, fill: cream }));
  const shade = { ...newShape('rect', ...full('rear')), name: 'Shade', fill: { type: 'linear' as const, angle: 90, stops: [{ offset: 0, color: '#081019', alpha: 0.85 }, { offset: 1, color: '#081019', alpha: 0.45 }] } };
  put('rear', { ...newImage(night, ...full('rear')), crop: { fx: 0.5, fy: 0.55, zoom: 1.1 }, locked: true }, { ...shade, locked: true },
    { ...newTracklist(16, 11, 118, 62), size: 11, fill: cream },
    newImage(logo, 16, 96, 25, 10),
    newLinkedText('copyright', 46, 99, 46, 8, { name: 'Copyright', size: 6.5, fill: cream, valign: 'bottom' }),
    newBarcode('4006381333931', 98, 80));
  for (const l of surfaceOf(p, 'rear').layers) if (l.type === 'text' && l.edge) l.fill = cream;
  const jp: Partial<TextLayer> = { vertical: true, font: { family: 'Shippori Mincho', weight: 400, italic: false }, align: 'left', valign: 'middle' };
  put('obi', { ...newShape('rect', ...full('obi')), name: 'Paper', fill: solid('#d8432b') },
    newText(38, 8, 28, 104, { ...jp, name: 'Obi text', text: '東京の夜。\n「港の灯り」 CD 12曲', size: 24, lineHeight: 1.5, fill: cream }),
    newText(21, 6, 8.4, 108, { ...jp, name: 'Obi spine', text: '港の灯り  Harbour Lights', size: 13, fill: cream, lineHeight: 1.2 }));
  put('disc', newImage(night, 0, 0, 120, 120), newLinkedText('title', 25, 17, 70, 10, { name: 'Album title', size: 20, align: 'center', ...title }));
  return p;
}
