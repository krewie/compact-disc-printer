import { readFileSync } from 'node:fs';
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { expect, type Page } from '@playwright/test';

export const MM = 72 / 25.4;
export const fixture = (n: string) => `tests/fixtures/${n}`;

export async function start(page: Page) {
  // The native save dialog cannot be driven by a test, so use the download path that Firefox takes.
  await page.addInitScript(() => { delete (window as any).showSaveFilePicker; });
  await page.goto('/');
  await expect(page.getByTestId('stage')).toBeVisible();
}
/** Tests run against the dev server, so they can reach the same module instances as the app. */
export const project = (page: Page) => page.evaluate(async () => JSON.parse(JSON.stringify((await import('/src/state/store.ts' as string)).useStore.getState().project)));
export const piece = (page: Page, name: string) => page.locator('.piece', { hasText: name }).first().click();
export const openExample = async (page: Page) => { await page.getByRole('button', { name: 'open the example project' }).click(); await expect(page.locator('.title')).toHaveValue(/Harbour/); };

export async function download(page: Page, click: () => Promise<void>): Promise<Buffer> {
  const wait = page.waitForEvent('download');
  await click();
  return readFileSync((await (await wait).path())!);
}
export async function exportPdf(page: Page, choose: (dialog: ReturnType<Page['getByRole']>) => Promise<void> = async () => {}): Promise<Buffer> {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await choose(dialog);
  const pdf = await download(page, () => dialog.getByRole('button', { name: 'Download PDF' }).click());
  await dialog.getByRole('button', { name: 'Close' }).click();
  return pdf;
}

export interface PageInfo { w: number; h: number; content: string; lines: number[][]; curves: number[][] }
/** Reads page sizes and every top-level path point, in mm from the top left. */
export async function readPdf(data: Buffer): Promise<PageInfo[]> {
  const doc = await PDFDocument.load(data);
  return doc.getPages().map((p) => {
    const { width, height } = p.getSize();
    const c = p.node.lookup(PDFName.of('Contents'));
    const streams = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
    const content = streams.map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString('latin1')).join('\n');
    let m = [1, 0, 0, 1, 0, 0], stack: number[][] = [], args: number[] = [], at = [0, 0];
    const lines: number[][] = [], curves: number[][] = [];
    const map = (x: number, y: number) => [(m[0] * x + m[2] * y + m[4]) / MM, (height - (m[1] * x + m[3] * y + m[5])) / MM];
    for (const t of content.split(/\s+/)) {
      if (/^-?[\d.]+$/.test(t)) { args.push(+t); continue; }
      if (t === 'q') stack.push(m);
      else if (t === 'Q') m = stack.pop()!;
      else if (t === 'cm') { const [a, b, cc, d, e, f] = args.slice(-6); m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * cc + m[2] * d, m[1] * cc + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; }
      else if (t === 'm') at = map(args[0], args[1]);
      else if (t === 'l') { const to = map(args[0], args[1]); lines.push([...at, ...to]); at = to; }
      else if (t === 'c') { at = map(args[4], args[5]); curves.push(at); }
      args = [];
    }
    return { w: width / MM, h: height / MM, content, lines, curves };
  });
}

/** Renders a PDF page with PDF.js and the same sheet with the app, then returns how far apart they are. */
export async function comparePage(page: Page, pdf: Buffer, index: number, ppi = 100) {
  return page.evaluate(async ({ b64, index, ppi }) => {
    const load = (m: string) => import(/* @vite-ignore */ m);
    const pdfjs = await load('/node_modules/pdfjs-dist/build/pdf.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.mjs';
    const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }).promise;
    const pg = await doc.getPage(index + 1);
    const vp = pg.getViewport({ scale: ppi / 72 });
    const make = () => { const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height); const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return [c, g] as const; };
    const [a, ag] = make(), [b, bg] = make();
    await pg.render({ canvas: a, canvasContext: ag, viewport: vp }).promise;
    const { useStore } = await load('/src/state/store.ts');
    const { planSheets, defaultOptions } = await load('/src/export/plan.ts');
    const { drawSheet } = await load('/src/export/sheet.ts');
    const { CanvasPainter } = await load('/src/engine/canvasPainter.ts');
    const p = useStore.getState().project, o = { ...defaultOptions(p) };
    o.pieces = o.pieces.filter((x: string) => x !== 'disc');
    const sheet = planSheets(p, o).sheets[index];
    // White paper first, then the artwork on a layer of its own.
    const art = document.createElement('canvas'); art.width = b.width; art.height = b.height;
    const g = art.getContext('2d')!; const k = b.width / sheet.w; g.setTransform(k, 0, 0, k, 0, 0);
    drawSheet(new CanvasPainter(g), p, sheet, 'cutting');
    bg.drawImage(art, 0, 0);
    const x = ag.getImageData(0, 0, a.width, a.height).data, y = bg.getImageData(0, 0, a.width, a.height).data;
    let sum = 0, far = 0;
    for (let i = 0; i < x.length; i += 4) { const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])); sum += d; if (d > 48) far++; }
    return { mean: sum / (x.length / 4), far: far / (x.length / 4), pdf: a.toDataURL(), app: b.toDataURL() };
  }, { b64: pdf.toString('base64'), index, ppi });
}
