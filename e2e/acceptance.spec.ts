import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sjb from '../src/profiles/sjb-standard.json' with { type: 'json' };
import { comparePage, download, exportPdf, fixture, openExample, piece, project, readPdf, start } from './helpers';

const near = (a: number, b: number, tol = 0.1) => Math.abs(a - b) <= tol;
const hasLine = (lines: number[][], f: (l: number[]) => boolean) => lines.some(f);
const useCase = async (page: Page, name: string) => {
  await page.getByRole('button', { name: /^Case:/ }).click();
  await page.getByRole('radio', { name: new RegExp(name) }).check();
  await page.getByRole('button', { name: 'Change to this case' }).click();
};
const keepArt = (name: string, r: { pdf: string; app: string }) => {
  mkdirSync('test-results/compare', { recursive: true });
  for (const k of ['pdf', 'app'] as const) writeFileSync(`test-results/compare/${name}-${k}.png`, Buffer.from(r[k].split(',')[1], 'base64'));
};

for (const [name, size, folds] of [['Standard', [150, 118], [6.5, 143.5]], ['Super Jewel Box', [152.4, 131.2], [7.2, 145.2]]] as const) {
  test(`1. physical dimensions, ${name}`, async ({ page }) => {
    await start(page);
    await openExample(page);
    if (name !== 'Standard') await useCase(page, name);
    await piece(page, 'Back and spines');
    const at = async (zoom: string) => {
      await page.getByLabel('Zoom', { exact: true }).selectOption(zoom);
      return readPdf(await exportPdf(page, async (d) => { await d.getByLabel('Front').uncheck(); await d.getByLabel('Obi').uncheck(); }));
    };
    const [small] = await at('25');
    const [large] = await at('200');
    for (const p of [small, large]) {
      expect([p.w, p.h].map(Math.round).sort()).toEqual([210, 297]);
      const vertical = p.lines.filter((l) => near(l[0], l[2], 1e-6) && near(Math.abs(l[1] - l[3]), 4, 0.001)).map((l) => l[0]);
      const horizontal = p.lines.filter((l) => near(l[1], l[3], 1e-6) && near(Math.abs(l[0] - l[2]), 4, 0.001)).map((l) => l[1]);
      const x0 = Math.min(...vertical), y0 = Math.min(...horizontal);
      expect(Math.max(...vertical) - x0).toBeCloseTo(size[0], 2);
      expect(Math.max(...horizontal) - y0).toBeCloseTo(size[1], 2);
      for (const f of folds) expect(vertical.some((x) => near(x - x0, f, 0.01))).toBe(true);
    }
    expect(small.content).toBe(large.content);
  });
}

test('1. calibration lines are 100 mm', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const [p] = await readPdf(await download(page, () => page.getByRole('button', { name: 'Scale check' }).click()));
  expect(hasLine(p.lines, (l) => near(l[2] - l[0], 100, 0.001) && near(l[1], l[3], 0.001))).toBe(true);
  expect(hasLine(p.lines, (l) => near(l[3] - l[1], 100, 0.001) && near(l[0], l[2], 0.001))).toBe(true);
});

test('2. the outline test reproduces the case data and standard mode has two spines', async ({ page }) => {
  await start(page);
  expect((await project(page)).surfaces.find((s: any) => s.id === 'rear').layers.filter((l: any) => l.edge && l.edge !== 'panel')).toHaveLength(2);
  await useCase(page, 'Super Jewel Box');
  expect((await project(page)).surfaces.find((s: any) => s.id === 'rear').layers.filter((l: any) => l.edge && l.edge !== 'panel')).toHaveLength(4);
  await expect(page.getByRole('button', { name: /to check/ })).toBeVisible();
  const [p] = await readPdf(await exportPdf(page, async (d) => { await d.getByRole('radio', { name: /Outline test/ }).check(); await d.getByLabel('Front').uncheck(); }));
  const drawn = [...p.lines.flatMap((l) => [[l[0], l[1]], [l[2], l[3]]]), ...p.curves];
  const cut = (sjb.rears[0].outline as (string | number)[][]).filter((c) => c.length > 1).map((c) => c.slice(-2) as number[]);
  const x0 = Math.min(...drawn.map((d) => d[0])), y0 = Math.min(...drawn.map((d) => d[1]));
  for (const [x, y] of cut) expect(drawn.some((d) => near(d[0] - x0, x, 0.01) && near(d[1] - y0, y, 0.01)), `${x}, ${y}`).toBe(true);
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  expect((await project(page)).profile.id).toBe('standard');
});

test('3. two placements of one photo stay independent', async ({ page }) => {
  await start(page);
  const add = (f: string | { name: string; mimeType: string; buffer: Buffer }) => page.locator('.addbar input[type=file]').setInputFiles(f as never);
  await add(fixture('cover-a.png'));
  await expect(page.getByTestId('layer-row')).toHaveCount(1);
  await page.keyboard.press('Control+d');
  await expect(page.getByTestId('layer-row')).toHaveCount(2);
  await add({ name: 'logo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><circle cx="5" cy="5" r="3"/></svg>') });
  await expect(page.getByTestId('layer-row')).toHaveCount(3);
  await expect(page.getByText(/Removed unsafe content from logo.svg/)).toBeVisible();
  const front = async () => (await project(page)).surfaces[0].layers;
  const before = await front();
  expect(before[0].asset).toBe(before[1].asset);

  // Crop the upper copy on the canvas.
  await page.getByTestId('layer-row').nth(1).click();
  await page.getByRole('button', { name: 'Crop…' }).click();
  const box = (await page.getByTestId('stage').boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.wheel(0, -500);
  await page.mouse.down(); await page.mouse.move(cx + 40, cy + 25, { steps: 5 }); await page.mouse.up();
  await page.getByRole('button', { name: 'Done' }).click();
  const cropped = await front();
  expect(cropped[1].crop).not.toEqual(before[1].crop);
  expect(cropped[0]).toEqual(before[0]);

  await page.keyboard.press('Control+z');
  expect(await front()).toEqual(before);
  await page.keyboard.press('Control+y');
  expect(await front()).toEqual(cropped);

  // Reorder, lock and hide.
  await page.getByTestId('layer-row').nth(0).dragTo(page.getByTestId('layer-row').nth(2), { targetPosition: { x: 80, y: 30 } });
  expect((await front()).map((l: any) => l.id)).toEqual([before[2].id, before[0].id, before[1].id]);
  await page.getByRole('button', { name: 'Lock logo' }).click();
  await page.getByTestId('layer-row').filter({ hasText: 'logo' }).click();
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('layer-row')).toHaveCount(3);
  await page.getByRole('button', { name: 'Hide logo' }).click();
  expect((await front())[0]).toMatchObject({ locked: true, visible: false });
  const original = await page.evaluate(async (sha) => (await (await import('/src/engine/assets.ts' as string)).assetBlob(sha).arrayBuffer()).byteLength, before[0].asset);
  expect(original).toBe(readFileSync(fixture('cover-a.png')).length);
});

test('3. a drag is one undo step, arrows nudge and typing keeps its own undo', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Rectangle' }).click();
  const x = async () => (await project(page)).surfaces[0].layers[0].x as number;
  const x0 = await x();
  const box = (await page.getByTestId('stage').boundingBox())!;
  const cx = box.x + box.width / 2 + 10, cy = box.y + box.height / 2 + 10;
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.keyboard.down('Alt');
  await page.mouse.move(cx + 60, cy + 13, { steps: 12 }); await page.mouse.up(); await page.keyboard.up('Alt');
  const moved = await x();
  expect(moved).toBeGreaterThan(x0 + 5);
  await page.keyboard.press('ArrowRight'); expect(await x()).toBeCloseTo(moved + 0.1, 6);
  await page.keyboard.press('Shift+ArrowRight'); expect(await x()).toBeCloseTo(moved + 1.1, 6);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
  expect(await x()).toBeCloseTo(x0, 6);
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowDown');
  const y = async () => (await project(page)).surfaces[0].layers[0].y as number;
  const low = await y();
  for (let i = 0; i < 60; i++) await page.keyboard.press('Control+z');
  expect(await y()).toBeCloseTo(low - 6, 6);
});

test('4. a saved project reopens in a clean browser and exports the same pages', async ({ page, browser }) => {
  await start(page);
  await openExample(page);
  const before = await project(page);
  const file = await download(page, () => page.getByRole('button', { name: 'Save', exact: true }).click());
  const pdf = await readPdf(await exportPdf(page));
  const other = await browser.newContext({ baseURL: 'http://localhost:5188' });
  const fresh = await other.newPage();
  await start(fresh);
  await fresh.locator('.topbar input[type=file]').setInputFiles({ name: 'x.cdpack', mimeType: 'application/octet-stream', buffer: file });
  await expect(fresh.locator('.title')).toHaveValue(before.name);
  expect(await project(fresh)).toEqual(before);
  const again = await readPdf(await exportPdf(fresh));
  expect(again.map((p) => p.content)).toEqual(pdf.map((p) => p.content));
  await other.close();
});

test('5. album import', async ({ page }) => {
  await start(page);
  await page.getByRole('tab', { name: 'Album' }).click();
  await page.locator('input[type=file][accept=".flac,.mp3"]').setInputFiles(['b ten.flac', 'broken.mp3', 'c two.mp3', 'a one.flac'].map(fixture));
  const dialog = page.getByRole('dialog', { name: 'Import album' });
  await expect(dialog.getByText('broken.mp3 could not be read')).toBeVisible();
  await expect(dialog.getByText('c two.mp3 has no title tag')).toBeVisible();
  await dialog.getByRole('button', { name: /^Cover,/ }).first().click();
  await dialog.getByRole('button', { name: 'Import 3 tracks' }).click();
  let p = await project(page);
  expect(p.album).toMatchObject({ title: '東京の夜', artist: '東京楽団', year: '2024' });
  expect(p.album.tracks.map((t: any) => [t.number, t.title, Math.round(t.duration)])).toEqual([[1, '夜明け', 3], [2, 'c two', 2], [10, 'Tenth', 4]]);
  expect(Object.keys(p.assets)).toHaveLength(2);
  expect(p.surfaces[0].layers).toHaveLength(1);

  await page.getByLabel('Right spine text').fill('Mine');
  await page.getByLabel('Title', { exact: true }).first().fill('Changed');
  await expect(page.getByLabel('Left spine text')).toHaveValue(/Changed/);
  await expect(page.getByLabel('Right spine text')).toHaveValue('Mine');
  await page.getByTestId('edge-right').getByRole('button', { name: /Relink/ }).click();
  await expect(page.getByLabel('Right spine text')).toHaveValue(/Changed/);
  p = await project(page);
  expect(JSON.stringify(p)).not.toContain('audio/');
});

test('edges and the back panel line fill in from the album and stay readable', async ({ page }) => {
  await start(page);
  await useCase(page, 'Super Jewel Box');
  await piece(page, 'Back and spines');
  await page.locator('.addbar input[type=file]').setInputFiles(fixture('cover-a.png'));
  await page.getByRole('tab', { name: 'Album' }).click();
  await page.getByLabel('Artist', { exact: true }).first().fill('Luxury Elite');
  await page.getByLabel('Title', { exact: true }).first().fill('Noir');
  await expect(page.getByTestId('edge-panel')).toContainText('Appears once catalogue number is filled in');
  await page.getByLabel('Catalogue number', { exact: true }).fill('LUX-017');
  await expect(page.getByLabel('Left edge text')).toHaveValue('Luxury Elite  –  Noir');
  await expect(page.getByLabel('Back panel text')).toHaveValue('Luxury Elite – LUX-017');
  const rear = async () => (await project(page)).surfaces.find((s: any) => s.id === 'rear').layers;
  // The first picture still fills the whole back, behind the generated texts.
  expect((await rear())[0]).toMatchObject({ type: 'image', x: -3, y: -3 });
  const issuesOf = () => page.evaluate(async () => {
    const { checkProject } = await import('/src/model/checks.ts' as string);
    return checkProject((await import('/src/state/store.ts' as string)).useStore.getState().project).filter((i: any) => i.surface === 'rear' && !/ppi/.test(i.text)).map((i: any) => i.text);
  });
  expect(await issuesOf()).toEqual([]);
  const r = await comparePage(page, await exportPdf(page), 1);
  keepArt('back-line', r);
  expect(r.mean).toBeLessThan(3);

  // A dark photo and a cover from an earlier version: widely spaced edges with the number, a black left edge, no back line.
  await page.evaluate(async () => {
    const load = (m: string) => import(/* @vite-ignore */ m);
    const { addAsset, makeCanvas } = await load('/src/engine/assets.ts');
    const { edit } = await load('/src/state/store.ts');
    const c = makeCanvas(1870, 1620), g = c.getContext('2d')!;
    g.fillStyle = '#222'; g.fillRect(0, 0, c.width, c.height);
    const { meta } = await addAsset(await new Promise<Blob>((ok) => c.toBlob((x: Blob | null) => ok(x!))), 'dark.png');
    edit((p: any) => {
      p.assets[meta.sha] = meta;
      const s = p.surfaces.find((x: any) => x.id === 'rear');
      s.layers = s.layers.filter((l: any) => l.edge !== 'panel');
      s.layers[0].asset = meta.sha;
      for (const l of s.layers) if (l.edge) {
        l.fill = { type: 'solid', color: l.edge === 'left' ? '#111111' : '#aaaaaa' };
        l.tracking = l.edge === 'left' ? 0 : 500;
        l.link.fields = l.edge === 'left' ? ['title', 'catalog'] : ['artist', 'title', 'catalog'];
      }
    });
  });
  const lines = () => page.evaluate(async () => {
    const { layoutOf } = await import('/src/engine/scene.ts' as string);
    const p = (await import('/src/state/store.ts' as string)).useStore.getState().project;
    return p.surfaces.find((s: any) => s.id === 'rear').layers.filter((l: any) => l.edge).map((l: any) => { const t = layoutOf(l, p.album); return [t.lines, t.overflow]; });
  });
  // Even before the wording changes, the spaced text stays on one line inside its edge.
  expect(await lines()).toEqual(Array(4).fill([1, false]));
  expect(await issuesOf()).toEqual([]);
  await page.getByRole('button', { name: 'Use the usual texts' }).click();
  await expect(page.getByRole('button', { name: 'Use the usual texts' })).toBeHidden();
  for (const n of ['Left', 'Right', 'Top', 'Bottom']) await expect(page.getByLabel(`${n} edge text`)).toHaveValue('Luxury Elite  –  Noir');
  await expect(page.getByLabel('Back panel text')).toHaveValue('Luxury Elite – LUX-017');
  expect((await rear()).filter((l: any) => l.edge).map((l: any) => l.fill.color)).toEqual(Array(5).fill('#aaaaaa'));
  const after = await comparePage(page, await exportPdf(page), 1);
  keepArt('usual-texts', after);
  expect(after.mean).toBeLessThan(3);
  // New text on the dark photo starts out white.
  await page.locator('.addbar').getByRole('button', { name: 'Album title' }).click();
  expect((await rear()).at(-1)).toMatchObject({ name: 'Album title', fill: { color: '#ffffff' } });
});

test('a new Super Jewel Box back lays itself out from the album details', async ({ page }) => {
  await start(page);
  await useCase(page, 'Super Jewel Box');
  await piece(page, 'Back and spines');
  await page.getByRole('tab', { name: 'Album' }).click();
  for (const [k, v] of [['Artist', 'Luxury Elite'], ['Title', 'Noir'], ['Catalogue number', 'LUX-017']]) await page.getByLabel(k, { exact: true }).first().fill(v);
  await page.getByRole('button', { name: 'Paste list…' }).click();
  await page.getByRole('dialog').locator('textarea').fill(['arrival', 'empire', 'high-rise', 'corrupt', 'evil', 'beat', 'innercity', 'lounge', 'raindrops', 'fog', 'thrill', 'tessellation', 'future', 'billboard', 'desire', 'dreaming', 'sunrise', 'action', 'jetblue', 'seafoam'].join('\n'));
  await page.getByRole('button', { name: 'Use 20 tracks' }).click();
  const dark = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1880; c.height = 1630; const g = c.getContext('2d')!; g.fillStyle = '#262626'; g.fillRect(0, 0, c.width, c.height); return c.toDataURL().split(',')[1]; });
  await page.locator('.addbar input[type=file]').setInputFiles({ name: 'dark.png', mimeType: 'image/png', buffer: Buffer.from(dark, 'base64') });
  const rear = async () => (await project(page)).surfaces.find((s: any) => s.id === 'rear').layers;
  await expect.poll(async () => (await rear())[0].type).toBe('image');
  expect((await rear()).slice(1).map((l: any) => l.fill.color)).toEqual(Array(6).fill('#ffffff'));
  await expect(page.getByRole('button', { name: 'Use the usual texts' })).toBeHidden();
  await page.locator('.addbar').getByRole('button', { name: 'Tracklist' }).click();
  expect(await rear()).toHaveLength(7);
  const issues = await page.evaluate(async () => {
    const { checkProject } = await import('/src/model/checks.ts' as string);
    return checkProject((await import('/src/state/store.ts' as string)).useStore.getState().project).filter((i: any) => i.surface === 'rear').map((i: any) => i.text);
  });
  expect(issues).toEqual([]);
  const r = await comparePage(page, await exportPdf(page), 1, 200);
  keepArt('new-back', r);
  expect(r.mean).toBeLessThan(3);
});

test('6. booklet pages and a vertical Japanese obi', async ({ page }) => {
  await start(page);
  await openExample(page);
  await page.getByLabel('Type').selectOption('booklet');
  await page.evaluate(async () => {
    const { edit } = await import('/src/state/store.ts' as string);
    const { newText, surfaceOf } = await import('/src/model/factory.ts' as string);
    edit((p: any) => {
      for (const [id, n, x] of [['booklet-outside', 4, 40], ['booklet-outside', 1, 160], ['booklet-inside', 2, 40], ['booklet-inside', 3, 160]]) surfaceOf(p, id).layers.push(newText(x, 50, 40, 30, { text: String(n), size: 60 }));
      const obi = surfaceOf(p, 'obi').layers.find((l: any) => l.name === 'Obi text');
      obi.text = '「東京の夜。」\nTokyo Night';
    });
  });
  const pdf = await exportPdf(page);
  const pages = await readPdf(pdf);
  expect(pages).toHaveLength(3);
  for (const p of pages.slice(0, 2)) {
    expect([p.w, p.h].map(Math.round)).toEqual([297, 210]);
    const x = p.lines.filter((l) => near(l[0], l[2], 1e-6) && near(Math.abs(l[1] - l[3]), 4, 0.001)).map((l) => l[0]);
    expect(Math.min(...x)).toBeCloseTo(28.5, 2); expect(Math.max(...x)).toBeCloseTo(268.5, 2);
    expect(x.some((v) => near(v, 148.5, 0.01))).toBe(true);
  }
  for (const i of [0, 1, 2]) {
    const r = await comparePage(page, pdf, i);
    keepArt(`booklet-${i + 1}`, r);
    expect(r.mean, `page ${i + 1}`).toBeLessThan(3);
    expect(r.far, `page ${i + 1}`).toBeLessThan(0.012);
  }
  const layout = await page.evaluate(async () => {
    const { layoutText } = await import('/src/engine/text.ts' as string);
    const { useStore } = await import('/src/state/store.ts' as string);
    const p = useStore.getState().project;
    const l = p.surfaces.find((s: any) => s.id === 'obi').layers.find((x: any) => x.name === 'Obi text');
    const { path, missing, overflow, lines } = layoutText(l, p.album);
    return { missing, overflow, lines, size: path.length };
  });
  expect(layout).toMatchObject({ missing: [], overflow: false, lines: 2 });
});

test('7. disc mask', async ({ page }) => {
  await start(page);
  await page.getByLabel('Inner in mm').fill('119'); await page.keyboard.press('Enter');
  await expect(page.getByText(/inner diameter must be smaller/)).toBeVisible();
  expect((await project(page)).disc).toEqual({ inner: 23, outer: 118 });
  await piece(page, 'Disc');
  await page.locator('.addbar input[type=file]').setInputFiles(fixture('cover-a.png'));
  await expect(page.getByTestId('layer-row')).toHaveCount(1);
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const png = await download(page, () => page.getByRole('button', { name: 'Download disc PNG' }).click());
  const r = await page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, mid = img.width / 2, k = 25.4 / 300 * (1417 / (120 / 25.4 * 300)) ** -1;
    let outside = 0, hole = 0, gaps = 0;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const mm = Math.hypot(x + 0.5 - mid, y + 0.5 - mid) * k, a = d[(y * c.width + x) * 4 + 3];
      if (mm > 59.1 && a) outside++;
      if (mm < 11.4 && a) hole++;
      if (mm > 11.6 && mm < 58.9 && a < 255) gaps++;
    }
    return { w: img.width, h: img.height, outside, hole, gaps };
  }, png.toString('base64'));
  expect(r).toEqual({ w: 1417, h: 1417, outside: 0, hole: 0, gaps: 0 });
});

test('8. the PDF matches the screen for blends, gradients, shadows and Japanese text', async ({ page }) => {
  await start(page);
  await page.locator('.addbar input[type=file]').setInputFiles(fixture('cover-a.png'));
  await expect(page.getByTestId('layer-row')).toHaveCount(1);
  await page.evaluate(async () => {
    const { edit } = await import('/src/state/store.ts' as string);
    const { newShape, newText } = await import('/src/model/factory.ts' as string);
    const shape = (t: string, x: number, y: number, w: number, h: number, extra: object) => ({ ...newShape(t, x, y, w, h), ...extra });
    const grad = (a: string, b: string, alpha = 1) => ({ type: 'linear', angle: 30, stops: [{ offset: 0, color: a, alpha }, { offset: 0.4, color: '#22cc88' }, { offset: 1, color: b }] });
    edit((p: any) => {
      p.surfaces[0].layers.push(
        shape('rect', 10, 10, 50, 40, { fill: grad('#ff0000', '#0000ff'), rot: 20 }),
        shape('ellipse', 40, 20, 50, 40, { fill: { type: 'solid', color: '#ffdd00' }, opacity: 0.5 }),
        shape('rect', 20, 60, 30, 30, { fill: { type: 'solid', color: '#ff8844' }, blend: 'multiply' }),
        shape('rect', 40, 70, 30, 30, { fill: { type: 'solid', color: '#4488ff' }, blend: 'screen' }),
        shape('ellipse', 60, 60, 40, 40, { fill: { type: 'radial', stops: [{ offset: 0, color: '#ffffff' }, { offset: 1, color: '#220044', alpha: 0.2 }] }, blend: 'overlay', opacity: 0.9 }),
        newText(60, 8, 55, 20, { text: '東京の夜 Blend', size: 18, fill: grad('#ffffff', '#ffee00', 0.6), shadow: { dx: 1, dy: 1, blur: 2, color: '#000000', opacity: 0.6 } }),
        shape('rect', 0, 0, 120, 120, { name: 'Hidden', fill: { type: 'solid', color: '#00ff00' }, visible: false }),
      );
      Object.assign(p.surfaces[0].layers[0], { adjust: { brightness: 20, contrast: 10, saturation: -40 } });
    });
  });
  const pdf = await exportPdf(page);
  const r = await comparePage(page, pdf, 0, 150);
  keepArt('effects', r);
  expect(r.mean).toBeLessThan(2);
  expect(r.far).toBeLessThan(0.006);
  // Text stays outlines: no fonts, and only the photo and the shadow are images.
  const raw = pdf.toString('latin1');
  expect(raw).not.toContain('/Font');
});

test('8. a 600 px image across 120 mm warns at 127 ppi', async ({ page }) => {
  await start(page);
  await page.locator('.addbar input[type=file]').setInputFiles(fixture('cover-a.png'));
  await page.getByLabel('W in mm').fill('120'); await page.keyboard.press('Enter');
  await expect(page.getByTestId('ppi')).toHaveText('127 ppi');
  await page.getByRole('button', { name: /to check/ }).click();
  await page.getByRole('button', { name: /127 ppi is very low/ }).click();
  await expect(page.getByTestId('layer-row').first()).toHaveClass(/selected/);
});

test('9. autosave, a corrupt file and no network traffic', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (r) => { if (!/^(http:\/\/localhost:5188|data:|blob:)/.test(r.url()) || r.method() !== 'GET') outside.push(`${r.method()} ${r.url()}`); });
  await start(page);
  await openExample(page);
  await expect(page.getByText('Autosaved')).toBeVisible();
  const before = await project(page);
  await page.reload();
  await expect(page.locator('.title')).toHaveValue(before.name);
  expect(await project(page)).toEqual(before);
  await page.locator('.topbar input[type=file]').setInputFiles({ name: 'bad.cdpack', mimeType: '', buffer: Buffer.from('PK\u0003\u0004 nonsense') });
  await expect(page.getByText(/not a project file, or the file is damaged/)).toBeVisible();
  expect(await project(page)).toEqual(before);
  await exportPdf(page);
  expect(outside).toEqual([]);
});

test('C. groups, alignment, distribution and copying to another piece', async ({ page }) => {
  await start(page);
  for (const n of ['Rectangle', 'Ellipse', 'Rectangle']) await page.locator('.addbar').getByRole('button', { name: n }).click();
  const layers = async (i = 0) => (await project(page)).surfaces[i].layers;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'Align left' }).click();
  expect(new Set((await layers()).map((l: any) => +l.x.toFixed(4))).size).toBe(1);
  await page.keyboard.press('Control+g');
  expect(await layers()).toMatchObject([{ type: 'group', children: [{}, {}, {}] }]);
  await page.getByLabel('X in mm').fill('10'); await page.keyboard.press('Enter');
  expect((await layers())[0].children[0].x).toBeCloseTo(10, 4);
  await page.getByTestId('layer-row').first().click();
  await page.evaluate(async () => { const s = await import('/src/state/store.ts' as string); s.copySelected(); s.showSurface('disc'); s.pasteLayers(); });
  expect((await layers(5))[0].type).toBe('group');
  await page.getByRole('button', { name: 'Ungroup' }).click();
  expect(await layers(5)).toHaveLength(3);
});

test('B. an added font travels inside the saved project', async ({ page, browser }) => {
  await start(page);
  await page.locator('.addbar').getByRole('button', { name: 'Album title' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add font…' }).click();
  await (await chooser).setFiles('node_modules/@expo-google-fonts/inter/900Black/Inter_900Black.ttf');
  await expect.poll(async () => (await project(page)).fonts.length).toBe(1);
  const font = (await project(page)).fonts[0];
  expect(font).toMatchObject({ weight: 900, embeddable: true });
  const file = await download(page, () => page.getByRole('button', { name: 'Save', exact: true }).click());
  const other = await browser.newContext({ baseURL: 'http://localhost:5188' });
  const fresh = await other.newPage();
  await start(fresh);
  await fresh.locator('.topbar input[type=file]').setInputFiles({ name: 'x.cdpack', mimeType: '', buffer: file });
  await expect.poll(async () => (await project(fresh)).fonts.length).toBe(1);
  expect(await fresh.evaluate(async (f) => (await import('/src/engine/fonts.ts' as string)).isMissing(f), font)).toBe(false);
  await other.close();
});
