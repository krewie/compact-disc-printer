import { zlibSync } from 'fflate';
import { PDFDocument, PDFName, type PDFContext, type PDFRef } from 'pdf-lib';
import { applyLook, assetBlob, decode, lookKey, makeCanvas } from '../engine/assets';
import { CanvasPainter, type ImageSource } from '../engine/canvasPainter';
import { hasEffects, isNoisy } from '../engine/effects';
import { fontsSettled } from '../engine/fonts';
import { PdfPainter, type PdfImages } from '../engine/pdfPainter';
import { drawSurface, imagePlacement, layoutOf } from '../engine/scene';
import { surfaceOf, walk } from '../model/factory';
import { DISC_SIZE, discError, discRing, getGeometry } from '../model/geometry';
import type { ImageLayer, Project, SurfaceId } from '../model/types';
import { planSheets, type ExportOptions } from './plan';
import { drawGuide, drawSheet, label, line, needsGuide, onItem, warmLabels } from './sheet';

export const PT_PER_MM = 72 / 25.4;

const variantKey = (l: ImageLayer) => `${l.asset}|${lookKey(l)}`;
const imageLayers = (p: Project, pieces: SurfaceId[]) =>
  pieces.flatMap((s) => [...walk(surfaceOf(p, s).layers)]).filter((l): l is ImageLayer => l.type === 'image' && l.visible);

/** Text layout is synchronous but fonts load on first use, so lay out until nothing is still loading. */
export async function settleFonts(p: Project, pieces: SurfaceId[]) {
  for (let i = 0; i < 5; i++) {
    let pending = false;
    for (const s of pieces) for (const l of walk(surfaceOf(p, s).layers)) if (layoutOf(l, p.album)?.pending) pending = true;
    if (!pending) return;
    await fontsSettled();
  }
}

/** Reads the parts of a JPEG header that decide whether its bytes can go into a PDF untouched. */
export function jpegInfo(b: Uint8Array): { width: number; height: number; components: number; plain: boolean } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
  let plain = true;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    const len = v.getUint16(i + 2);
    if (m === 0xe2 && tag(i + 4, 11) === 'ICC_PROFILE') plain = false;
    if (m === 0xee && tag(i + 4, 5) === 'Adobe') plain = false;
    if (m === 0xe1 && tag(i + 4, 4) === 'Exif') {
      const t = i + 10, le = tag(t, 2) === 'II';
      const ifd = t + v.getUint32(t + 4, le);
      if (ifd + 2 < b.length) {
        for (let k = 0; k < v.getUint16(ifd, le) && ifd + 14 + k * 12 < b.length; k++) {
          const e = ifd + 2 + k * 12;
          if (v.getUint16(e, le) === 0x0112 && v.getUint16(e + 8, le) !== 1) plain = false;
        }
      }
    }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      return { height: v.getUint16(i + 5), width: v.getUint16(i + 7), components: b[i + 9], plain: plain && b[i + 4] === 8 };
    }
    i += 2 + len;
  }
  return null;
}

function embedCanvas(ctx: PDFContext, c: HTMLCanvasElement): PDFRef {
  const { width, height } = c;
  const px = c.getContext('2d')!.getImageData(0, 0, width, height).data;
  const colour = new Uint8Array(width * height * 3), alpha = new Uint8Array(width * height);
  let opaque = true;
  for (let i = 0, j = 0, k = 0; i < px.length; i += 4, k++) {
    colour[j++] = px[i]; colour[j++] = px[i + 1]; colour[j++] = px[i + 2];
    alpha[k] = px[i + 3];
    if (px[i + 3] !== 255) opaque = false;
  }
  const image = (data: Uint8Array, space: string, extra: object) => ctx.register(ctx.stream(zlibSync(data, { level: 6 }), {
    Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: space, BitsPerComponent: 8, Filter: 'FlateDecode', ...extra,
  } as never));
  return image(colour, 'DeviceRGB', opaque ? {} : { SMask: image(alpha, 'DeviceGray', {}) });
}

const isOpaque = (c: HTMLCanvasElement) => {
  const px = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) return false;
  return true;
};
/** Grain hardly shrinks without loss, so opaque noisy pictures become high-quality JPEGs. */
async function embedJpeg(ctx: PDFContext, c: HTMLCanvasElement): Promise<PDFRef | null> {
  if (!isOpaque(c)) return null;
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95));
  return blob && ctx.register(ctx.stream(new Uint8Array(await blob.arrayBuffer()), {
    Type: 'XObject', Subtype: 'Image', Width: c.width, Height: c.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode',
  } as never));
}

/** Decodes the original at full size, never the preview. SVGs are drawn at 600 ppi for their largest use. */
async function fullImage(p: Project, l: ImageLayer, uses: ImageLayer[]): Promise<HTMLCanvasElement | ImageBitmap | null> {
  const blob = assetBlob(l.asset), a = p.assets[l.asset];
  if (!blob || !a) return null;
  let size: { w: number; h: number } | undefined;
  if (a.mime === 'image/svg+xml') {
    const mm = Math.max(...uses.filter((u) => u.asset === l.asset).map((u) => imagePlacement(u, a.width, a.height).w));
    const w = Math.min((mm / 25.4) * 600, 8000, (8000 * a.width) / a.height);
    size = { w, h: (w * a.height) / a.width };
  }
  const img = await decode(blob, size);
  if (!lookKey(l)) return img;
  // Effects are drawn at 2400 to 4800 pixels, so that their edges are sharp and very large photos do not run out of memory.
  const long = Math.max(img.width, img.height);
  const k = hasEffects(l.effects) ? Math.min(4800, Math.max(2400, long)) / long : 1;
  const out = applyLook(img, img.width * k, img.height * k, l);
  if (!(img instanceof HTMLCanvasElement)) img.close();
  return out;
}

async function embedImages(ctx: PDFContext, p: Project, uses: ImageLayer[]): Promise<PdfImages> {
  const refs = new Map<string, PDFRef>();
  for (const l of uses) {
    const key = variantKey(l);
    if (refs.has(key)) continue;
    const blob = assetBlob(l.asset);
    if (!blob) throw new Error(`The image for ${l.name} is missing. Replace it or delete the layer, then export again.`);
    if (blob.type === 'image/jpeg' && !lookKey(l)) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const info = jpegInfo(bytes);
      if (info?.plain && info.components === 3) {
        refs.set(key, ctx.register(ctx.stream(bytes, {
          Type: 'XObject', Subtype: 'Image', Width: info.width, Height: info.height, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode',
        } as never)));
        continue;
      }
    }
    const img = (await fullImage(p, l, uses))!;
    let c = img as HTMLCanvasElement;
    if (!(img instanceof HTMLCanvasElement)) { c = makeCanvas(img.width, img.height); c.getContext('2d')!.drawImage(img, 0, 0); img.close(); }
    refs.set(key, (isNoisy(l.effects) && await embedJpeg(ctx, c)) || embedCanvas(ctx, c));
  }
  return { ref: (l) => refs.get(variantKey(l)), fromCanvas: (c) => embedCanvas(ctx, c) };
}

type Draw = (p: PdfPainter) => void;
const NO_IMAGES: PdfImages = { ref: () => undefined, fromCanvas: () => { throw new Error('No images here'); } };

function addPage(doc: PDFDocument, w: number, h: number, images: PdfImages, draw: Draw) {
  const ctx = doc.context;
  const page = doc.addPage([w * PT_PER_MM, h * PT_PER_MM]);
  const painter = new PdfPainter(ctx, images);
  painter.raw(`${[PT_PER_MM, 0, 0, -PT_PER_MM, 0, h * PT_PER_MM].map((v) => +v.toFixed(8)).join(' ')} cm`);
  draw(painter);
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(painter.ops.join('\n'))));
  page.node.set(PDFName.of('Resources'), painter.resources());
  page.node.set(PDFName.of('Group'), ctx.obj({ S: 'Transparency', CS: 'DeviceRGB', I: true }));
}

export async function buildPdf(project: Project, o: ExportOptions): Promise<Uint8Array> {
  const { sheets, errors } = planSheets(project, o);
  if (errors.length) throw new Error(errors.join('\n'));
  if (!sheets.length) throw new Error('Choose at least one piece to export.');
  if (o.pieces.includes('disc')) { const e = discError(project.disc.inner, project.disc.outer); if (e) throw new Error(e); }
  await settleFonts(project, o.pieces);
  await warmLabels();
  const doc = await PDFDocument.create();
  doc.setTitle(project.name);
  doc.setCreator('Compact Disc Printer');
  // Asks viewers to preselect Actual size in their print dialog.
  doc.catalog.getOrCreateViewerPreferences().setPrintScaling('None' as never);
  const placed = sheets.flatMap((s) => s.items.map((i) => i.surface));
  const images = o.mode === 'outline' ? NO_IMAGES : await embedImages(doc.context, project, imageLayers(project, placed));

  for (const sheet of sheets) {
    addPage(doc, sheet.w, sheet.h, images, (p) => drawSheet(p, project, sheet, o.mode));
    if (needsGuide(sheet, o.mode)) addPage(doc, sheet.w, sheet.h, NO_IMAGES, (p) => drawGuide(p, project, sheet, o.margin));
  }
  return doc.save();
}

export async function buildCalibration(paper: [number, number]): Promise<Uint8Array> {
  await warmLabels();
  const doc = await PDFDocument.create();
  doc.catalog.getOrCreateViewerPreferences().setPrintScaling('None' as never);
  const [w, h] = paper;
  addPage(doc, w, h, NO_IMAGES, (p) => {
    label(p, 'Print scale check', 25, 25, 160, 18);
    label(p, 'Print this page at Actual size or 100%, with Fit to page turned off. Measure both lines with a ruler. Each must be 100 mm long. If they are not, change the scale in the print dialog and try again on plain paper.', 25, 36, 150, 9);
    const x = 50, y = 80;
    line(p, [x, y, x + 100, y], undefined, 0.2);
    line(p, [x, y, x, y + 100], undefined, 0.2);
    for (let i = 0; i <= 100; i += 5) {
      const n = i % 10 ? 2 : i % 50 ? 3.5 : 5;
      line(p, [x + i, y, x + i, y - n], undefined, 0.15);
      line(p, [x, y + i, x - n, y + i], undefined, 0.15);
    }
    label(p, '100 mm across', x, y + 3, 100, 9, 'center');
    label(p, '100 mm down', x + 7, y, 100, 9, 'center', 90);
    label(p, 'Measured across: ________ mm        Measured down: ________ mm', 25, 200, 160, 9);
  });
  return doc.save();
}

/** Two sheets with matching corner letters. A on side 2 must land behind A on side 1. */
export async function buildDuplexTest(project: Project, o: ExportOptions): Promise<Uint8Array> {
  await warmLabels();
  const { sheets, errors } = planSheets({ ...project, frontMode: 'booklet' }, { ...o, mode: 'cutting', pieces: ['booklet-outside', 'booklet-inside'] });
  if (errors.length) throw new Error(errors.join('\n'));
  const doc = await PDFDocument.create();
  doc.catalog.getOrCreateViewerPreferences().setPrintScaling('None' as never);
  sheets.forEach((sheet, side) => {
    const i = sheet.items[0], g = i.geometry;
    addPage(doc, sheet.w, sheet.h, NO_IMAGES, (p) => onItem(p, i, () => {
      p.stroke(g.trim, '#000000', 0.15);
      line(p, [g.w / 2, 0, g.w / 2, g.h], [2, 1.5]);
      const letters = side === 0 ? ['A', 'B', 'C', 'D'] : ['B', 'A', 'D', 'C'];
      const at = [[4, 4], [g.w - 24, 4], [4, g.h - 14], [g.w - 24, g.h - 14]];
      letters.forEach((t, k) => label(p, t, at[k][0], at[k][1], 20, 22, k % 2 ? 'center' : 'left'));
      g.regions.forEach((r) => label(p, r.name, r.x, 45, r.w, 20, 'center'));
      label(p, `Side ${side + 1}. Print on both sides, flipped on the ${o.flip} edge. Hold the sheet to a light: the letters and the outline must match.`, g.w / 2 + 10, 65, g.w / 2 - 20, 8, 'center');
    }));
  });
  return doc.save();
}

/** Full-size originals for canvas output, such as the disc PNG. */
async function fullSource(p: Project, pieces: SurfaceId[]): Promise<ImageSource> {
  const uses = imageLayers(p, pieces);
  const map = new Map<string, CanvasImageSource>();
  for (const l of uses) {
    if (map.has(variantKey(l))) continue;
    const img = await fullImage(p, l, uses);
    if (!img) throw new Error(`The image for ${l.name} is missing. Replace it or delete the layer, then export again.`);
    map.set(variantKey(l), img);
  }
  return (l) => map.get(variantKey(l)) ?? null;
}

export const discPixels = (ppi: number) => Math.round((DISC_SIZE / 25.4) * ppi);

export async function buildDiscPng(p: Project, ppi: 300 | 600): Promise<Uint8Array> {
  const err = discError(p.disc.inner, p.disc.outer);
  if (err) throw new Error(err);
  await settleFonts(p, ['disc']);
  const source = await fullSource(p, ['disc']);
  const n = discPixels(ppi);
  const c = makeCanvas(n, n);
  const g = c.getContext('2d')!;
  const k = n / getGeometry(p, 'disc').w;
  g.setTransform(k, 0, 0, k, 0, 0);
  const painter = new CanvasPainter(g, source);
  painter.clip(discRing(p.disc.inner, p.disc.outer), true);
  drawSurface(painter, p, 'disc');
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('The browser could not create the PNG. Try 300 ppi.');
  return withPixelDensity(new Uint8Array(await blob.arrayBuffer()), ppi);
}

/** Adds a pHYs chunk after IHDR so that other programs open the PNG at 120 mm. */
export function withPixelDensity(png: Uint8Array, ppi: number): Uint8Array {
  const chunk = new Uint8Array(21);
  const v = new DataView(chunk.buffer);
  const ppm = Math.round(ppi / 0.0254);
  v.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4);
  v.setUint32(8, ppm); v.setUint32(12, ppm); chunk[16] = 1;
  let crc = ~0;
  for (const b of chunk.subarray(4, 17)) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  v.setUint32(17, ~crc >>> 0);
  const out = new Uint8Array(png.length + 21);
  out.set(png.subarray(0, 33)); out.set(chunk, 33); out.set(png.subarray(33), 54);
  return out;
}
