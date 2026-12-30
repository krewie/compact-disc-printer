import { expect, test, type Page } from '@playwright/test';
import { comparePage, exportPdf, fixture, project, start } from './helpers';

const use = async (page: Page, change: (dialog: ReturnType<Page['getByRole']>) => Promise<void> = async () => {}) => {
  await page.getByRole('button', { name: 'start from a template' }).click();
  const dialog = page.getByRole('dialog', { name: 'Templates' });
  await dialog.getByRole('button', { name: 'Minuit', exact: true }).click();
  await change(dialog);
  await dialog.getByRole('button', { name: 'Use Minuit' }).click();
  await expect(dialog).toBeHidden();
};

test('Minuit starts an empty album, and a dropped picture takes the place of the rectangle', async ({ page }) => {
  await start(page);
  await use(page);
  const made = await project(page);
  expect(made.album.title).toBe('Minuit');
  expect(made.album.tracks.map((t: any) => t.title)).toEqual(['Avenue Déserte', 'Fourrure', 'Dernière Cigarette', 'L’Étoile', 'Personne ne Vient']);
  const frame = made.surfaces[0].layers.find((l: any) => l.placeholder);
  expect(frame).toMatchObject({ type: 'rect', name: 'Picture' });
  const pdf = await exportPdf(page), r = await comparePage(page, pdf, 0);
  expect(r.mean).toBeLessThan(3);
  expect(r.far).toBeLessThan(0.012);

  await page.locator('.addbar input[type=file]').setInputFiles(fixture('cover-a.png'));
  await expect.poll(async () => (await project(page)).surfaces[0].layers.find((l: any) => l.id === frame.id).type).toBe('image');
  const filled = (await project(page)).surfaces[0].layers;
  expect(filled).toHaveLength(made.surfaces[0].layers.length);
  expect(filled.find((l: any) => l.id === frame.id)).toMatchObject({ x: frame.x, y: frame.y, w: frame.w, h: frame.h, effects: frame.placeholder });
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  expect(await project(page)).toEqual(made);
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  expect((await project(page)).album.title).toBe('');
});

test('Minuit leaves album details alone when asked, or when there are some', async ({ page }) => {
  await start(page);
  await use(page, (d) => d.getByLabel(/Start the album/).uncheck());
  expect((await project(page)).album).toMatchObject({ title: '', tracks: [] });
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)' }).click();
  await use(page, async (d) => { await d.getByLabel('Title', { exact: true }).fill('Plaza'); await expect(d.getByLabel(/Start the album/)).toBeHidden(); });
  expect((await project(page)).album).toMatchObject({ title: 'Plaza', tracks: [] });
});
