import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { comparePage, download, exportPdf, fixture, openExample, project, start } from './helpers';

const layers = async (page: Page, surface = 0) => (await project(page)).surfaces[surface].layers;
const same = async (page: Page, name: string, pages: number[], mean = 3, far = 0.012, ppi = 100) => {
  const pdf = await exportPdf(page);
  for (const i of pages) {
    const r = await comparePage(page, pdf, i, ppi);
    mkdirSync('test-results/compare', { recursive: true });
    for (const k of ['pdf', 'app'] as const) writeFileSync(`test-results/compare/${name}-${i + 1}-${k}.png`, Buffer.from(r[k].split(',')[1], 'base64'));
    expect(r.mean, `${name} page ${i + 1}`).toBeLessThan(mean);
    expect(r.far, `${name} page ${i + 1}`).toBeLessThan(far);
  }
  return pdf;
};
const checks = (page: Page) => page.evaluate(async () => {
  const { checkProject } = await import('/src/model/checks.ts' as string);
  const { useStore } = await import('/src/state/store.ts' as string);
  return checkProject(useStore.getState().project).filter((i: any) => i.surface && i.level !== 'info').map((i: any) => i.text);
});

for (const [name, picture] of [['Sunset drive', false], ['Mallsoft', true], ['Late night lo-fi', true], ['80s Japanese CD', false], ['Desktop dream', true], ['Signal lost', false], ['Minuit', true]] as const) {
  test(`template ${name} fills every piece, has no warnings and prints as shown`, async ({ page }) => {
    await start(page);
    await openExample(page);
    const before = await project(page);
    await page.getByRole('button', { name: 'Templates', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Templates' });
    await dialog.getByRole('button', { name, exact: true }).click();
    if (picture) await dialog.getByRole('button', { name: 'Harbour at night.jpg' }).click();
    await dialog.getByRole('button', { name: `Use ${name}` }).click();
    await expect(dialog).toBeHidden();
    const after = await project(page);
    for (const i of [0, 3, 4, 5]) expect(after.surfaces[i].layers).not.toEqual(before.surfaces[i].layers);
    expect(await checks(page)).toEqual([]);
    await same(page, name, [0, 1], 4, 0.02);
    await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
    expect(await project(page)).toEqual(before);
  });
}

test('long names are shrunk to fit a template', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'start from a template' }).click();
  const dialog = page.getByRole('dialog', { name: 'Templates' });
  await dialog.getByLabel('Title', { exact: true }).fill('The Extraordinarily Long Evening at the Abandoned Shopping Centre');
  await dialog.getByLabel('Artist', { exact: true }).fill('Department Store Orchestra');
  await dialog.getByLabel('Catalogue number').fill('MPZ-0095');
  await dialog.getByRole('button', { name: 'Add an obi' }).click();
  for (const n of ['Sunset drive', 'Mallsoft', 'Late night lo-fi', '80s Japanese CD', 'Desktop dream', 'Signal lost', 'Minuit']) {
    if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'Templates', exact: true }).click();
    await dialog.getByRole('button', { name: n, exact: true }).click();
    await dialog.getByRole('button', { name: `Use ${n}` }).click();
    await expect(dialog).toBeHidden();
    expect(await checks(page), n).toEqual([]);
  }
});

test('effects leave the original alone and match in print', async ({ page }) => {
  await start(page);
  await page.locator('.addbar input[type=file]').setInputFiles(fixture('cover-a.png'));
  await expect(page.getByTestId('layer-row')).toHaveCount(1);
  const plain = await layers(page);
  for (const n of ['VHS', 'Halftone', 'Old computer', 'Pink and teal']) {
    await page.getByRole('button', { name: n, exact: true }).click();
    expect((await layers(page))[0].asset).toBe(plain[0].asset);
    await same(page, `effect ${n}`, [0], 6, 0.03, 300);
  }
  await page.getByLabel('Scanlines').check();
  expect((await layers(page))[0].effects).toMatchObject({ grain: 0.08, scanlines: { count: 240, amount: 0.3 }, duotone: ['#0b4f6c', '#ff9ad5'] });
  await page.getByRole('button', { name: 'Remove all' }).click();
  expect(await layers(page)).toEqual(plain);
});

test('italic slants Japanese, across and down, and fullwidth keeps the words', async ({ page }) => {
  await start(page);
  await page.evaluate(async () => {
    const { addLayers } = await import('/src/state/store.ts' as string);
    const { newText } = await import('/src/model/factory.ts' as string);
    const t = { font: { family: 'Shippori Mincho', weight: 800, italic: false }, size: 30 };
    addLayers([newText(80, 8, 30, 90, { ...t, name: 'Down', text: '夜の街 CD', vertical: true })]);
    addLayers([newText(8, 8, 70, 40, { ...t, name: 'Across', text: '夜の街 Hall' })]);
  });
  // How far the upper half of each 口 sits to the right of its lower half.
  const lean = () => page.evaluate(async () => {
    const { layoutText } = await import('/src/engine/text.ts' as string);
    const { fontsSettled } = await import('/src/engine/fonts.ts' as string);
    const { useStore } = await import('/src/state/store.ts' as string);
    const p = useStore.getState().project;
    const all = () => p.surfaces[0].layers.map((l: any) => layoutText({ ...l, text: '口' }, p.album));
    all(); await fontsSettled();
    return all().map((t: any) => {
      const points = t.path.filter((c: any) => c.length > 2).map((c: any) => c.slice(-2)), mid = points.reduce((s: number, q: any) => s + q[1], 0) / points.length;
      const mean = (side: any[]) => side.reduce((s, q) => s + q[0], 0) / side.length;
      return mean(points.filter((q: any) => q[1] < mid)) - mean(points.filter((q: any) => q[1] >= mid));
    });
  });
  const [down, across] = await lean();
  for (const n of ['Down', 'Across']) {
    await page.getByTestId('layer-row').filter({ hasText: n }).click();
    await page.getByRole('button', { name: 'Italic', exact: true }).click();
  }
  const [down2, across2] = await lean();
  expect(down2).toBeGreaterThan(down + 0.5);
  expect(across2).toBeGreaterThan(across + 0.5);
  await page.getByRole('button', { name: 'Chrome', exact: true }).click();
  await page.getByRole('button', { name: 'Ｆｕｌｌｗｉｄｔｈ' }).click();
  expect((await layers(page))[1]).toMatchObject({ text: '夜の街 Hall', wide: true, fillInk: true, font: { italic: true, weight: 800 } });
  await same(page, 'italic', [0]);
});

test('kit parts land on the piece and survive saving', async ({ page }) => {
  await start(page);
  await page.getByRole('tab', { name: 'Kit' }).click();
  const names = ['Grid floor', 'Checker floor', 'Striped sun', 'Palm tree', 'Skyline', 'Pink window', 'Player', 'Price', 'Globe'];
  for (const n of names) await page.locator('.kit button', { hasText: new RegExp(`^${n}$`) }).click();
  await page.locator('.kit button', { hasText: /^Pink sky$/ }).click();
  const now = await layers(page);
  expect(now).toHaveLength(names.length + 1);
  expect(now[0].name).toBe('Pink sky');
  await page.getByRole('tab', { name: 'Album' }).click();
  await page.getByLabel('Price', { exact: true }).fill('¥3,000');
  await page.getByLabel('Price', { exact: true }).blur();
  await same(page, 'kit', [0], 4, 0.02);
  const before = await project(page);
  const file = await download(page, () => page.getByRole('button', { name: 'Save', exact: true }).click());
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await page.locator('.topbar input[type=file]').setInputFiles({ name: 'x.cdpack', mimeType: '', buffer: file });
  await expect.poll(async () => (await project(page)).album.price).toBe('¥3,000');
  expect(await project(page)).toEqual(before);
});
