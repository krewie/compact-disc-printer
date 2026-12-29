import type { AssetMeta, ImageLayer } from '../model/types';
import { sanitizeSvg } from '../io/svg';
import { applyEffects, hasEffects } from './effects';

interface Runtime { blob: Blob; preview: ImageBitmap | HTMLCanvasElement }
const assets = new Map<string, Runtime>();
const adjusted = new Map<string, HTMLCanvasElement>();
const PREVIEW = 1600;
export const MAX_IMAGE_BYTES = 200 * 1024 * 1024;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];

export async function sha256(data: ArrayBuffer | Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const d = await crypto.subtle.digest('SHA-256', data as BufferSource);
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Web Crypto is missing on plain-http LAN addresses. Assets are only de-duplicated by this, not secured.
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let i = 0; i < bytes.length; i++) h[i & 3] = Math.imul(h[i & 3] ^ bytes[i] ^ i, 0x01000193) >>> 0;
  return h.map((n) => n.toString(16).padStart(8, '0')).join('') + bytes.length.toString(16).padStart(32, '0');
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Decodes the original, turned upright by its EXIF orientation. SVGs are drawn at the requested pixel width. */
export async function decode(blob: Blob, svgSize?: { w: number; h: number }): Promise<HTMLCanvasElement | ImageBitmap> {
  if (blob.type !== 'image/svg+xml') return createImageBitmap(blob, { imageOrientation: 'from-image' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const w = svgSize?.w ?? img.naturalWidth, h = svgSize?.h ?? img.naturalHeight;
    const c = makeCanvas(w, h);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function addAsset(input: Blob, name: string, library = false): Promise<{ meta: AssetMeta; notes: string[] }> {
  const notes: string[] = [];
  let blob = input;
  if (/\.svg$/i.test(name) && blob.type !== 'image/svg+xml') blob = new Blob([blob], { type: 'image/svg+xml' });
  if (!IMAGE_TYPES.includes(blob.type)) throw new Error(`${name} is not a JPEG, PNG, WebP or SVG image.`);
  if (blob.size > MAX_IMAGE_BYTES) throw new Error(`${name} is larger than 200 MB.`);
  if (blob.type === 'image/svg+xml') {
    const clean = sanitizeSvg(await blob.text());
    if (clean.removed.length) notes.push(`Removed unsafe content from ${name}: ${clean.removed.join(', ')}.`);
    blob = new Blob([clean.svg], { type: 'image/svg+xml' });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const sha = await sha256(bytes);
  const { width, height } = await loadAsset(sha, blob.type, bytes, name);
  return { meta: { sha, name, mime: blob.type, width, height, size: blob.size, library }, notes };
}

/** Keeps the original bytes and builds the smaller preview that the editor draws. */
export async function loadAsset(sha: string, mime: string, bytes: Uint8Array, name: string): Promise<{ width: number; height: number }> {
  // The Blob copies the bytes, so the asset survives the user moving or deleting the file on disk.
  const blob = new Blob([bytes as BlobPart], { type: mime });
  let full: ImageBitmap | HTMLCanvasElement;
  try { full = await decode(blob); } catch { throw new Error(`${name} could not be read as an image. The file may be damaged.`); }
  const { width, height } = full;
  if (assets.has(sha)) return { width, height };
  const fit = PREVIEW / Math.max(width, height);
  let preview: ImageBitmap | HTMLCanvasElement = full;
  if (mime === 'image/svg+xml') preview = await decode(blob, { w: width * fit, h: height * fit });
  else if (fit < 1) {
    preview = makeCanvas(width * fit, height * fit);
    const g = preview.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(full, 0, 0, preview.width, preview.height);
    (full as ImageBitmap).close();
  }
  assets.set(sha, { blob, preview });
  return { width, height };
}

export const assetBlob = (sha: string) => assets.get(sha)?.blob;

type Look = Pick<ImageLayer, 'adjust' | 'effects'>;
const isAdjusted = ({ adjust: a }: Look) => !!a && (a.brightness !== 0 || a.contrast !== 0 || a.saturation !== 0);
/** Names the processed version of a picture, or is empty when the original is used as it is. */
export const lookKey = (l: Look) => (isAdjusted(l) || hasEffects(l.effects) ? JSON.stringify([isAdjusted(l) ? l.adjust : null, hasEffects(l.effects) ? l.effects : null]) : '');

/** Colours first, then effects. The source stays untouched. */
export function applyLook(src: CanvasImageSource, w: number, h: number, l: Look): HTMLCanvasElement {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: hasEffects(l.effects) })!;
  const a = l.adjust;
  if (isAdjusted(l)) g.filter = `brightness(${1 + a!.brightness / 100}) contrast(${1 + a!.contrast / 100}) saturate(${1 + a!.saturation / 100})`;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  if (hasEffects(l.effects)) {
    const data = g.getImageData(0, 0, c.width, c.height);
    applyEffects(data.data, c.width, c.height, l.effects!);
    g.putImageData(data, 0, 0);
  }
  return c;
}

export function previewImage(l: ImageLayer): CanvasImageSource | null {
  const a = assets.get(l.asset);
  if (!a) return null;
  const look = lookKey(l);
  if (!look) return a.preview;
  const key = `${l.asset}|${look}`;
  let c = adjusted.get(key);
  if (!c) {
    // Drops the oldest, so that dragging a slider does not rebuild the other pictures.
    if (adjusted.size >= 24) adjusted.delete(adjusted.keys().next().value!);
    // Small pictures are enlarged first, or dots and lines would be coarser than in print.
    const k = hasEffects(l.effects) ? PREVIEW / Math.max(a.preview.width, a.preview.height) : 1;
    c = applyLook(a.preview, a.preview.width * k, a.preview.height * k, l);
  } else adjusted.delete(key);
  adjusted.set(key, c);
  return c;
}

const tones = new Map<string, number>();
/** Average brightness of a picture as it is shown, 0 to 1, or null when it is missing. */
export function imageTone(l: ImageLayer): number | null {
  const key = `${l.asset}|${lookKey(l)}`, known = tones.get(key);
  if (known !== undefined) return known;
  const src = previewImage(l);
  if (!src) return null;
  const n = 24, g = makeCanvas(n, n).getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, n, n);
  g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, n, n);
  const d = g.getImageData(0, 0, n, n).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  const tone = sum / (n * n * 255);
  tones.set(key, tone);
  return tone;
}

const thumbs = new Map<string, string>();
export function thumbnail(sha: string): string {
  let t = thumbs.get(sha);
  const a = assets.get(sha);
  if (!t && a) {
    const k = 96 / Math.max(a.preview.width, a.preview.height);
    const c = makeCanvas(a.preview.width * k, a.preview.height * k);
    c.getContext('2d')!.drawImage(a.preview, 0, 0, c.width, c.height);
    thumbs.set(sha, (t = c.toDataURL()));
  }
  return t ?? '';
}
