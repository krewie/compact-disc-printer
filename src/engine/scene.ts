import { getGeometry, regionWithBleed } from '../model/geometry';
import { surfaceOf } from '../model/factory';
import type { Album, Blend, Geometry, ImageLayer, Layer, Paint, Project, Shadow, SurfaceId } from '../model/types';
import { eanBars, EAN_TOTAL_MODULES } from './ean13';
import { boxMatrix, ellipsePath, pathBounds, rectPath, roundRectPath, transformPath, type Matrix, type Path, type Rect } from './path';
import { patternPath } from './patterns';
import { layoutBlock, layoutText, layoutTracklist, PT, type TextLayout } from './text';

/** Drawing operations shared by the screen and the PDF, so both come from the same scene. Units are mm. */
export interface Painter {
  save(): void;
  restore(): void;
  concat(m: Matrix): void;
  clip(path: Path, evenOdd?: boolean): void;
  fill(path: Path, paint: Paint, box: Rect, evenOdd?: boolean): void;
  stroke(path: Path, color: string, width: number, dash?: number[]): void;
  image(layer: ImageLayer, x: number, y: number, w: number, h: number): void;
  group(opacity: number, blend: Blend, draw: (p: Painter) => void): void;
  shadow(s: Shadow, box: Rect, draw: (p: Painter) => void): void;
}

/** Where the whole source image falls, in the frame's own coordinates. */
export function imagePlacement(l: ImageLayer, iw: number, ih: number): Rect {
  const scale = Math.max(l.w / iw, l.h / ih) * l.crop.zoom;
  const w = iw * scale, h = ih * scale;
  return { x: l.w / 2 - l.crop.fx * w, y: l.h / 2 - l.crop.fy * h, w, h };
}
/** Moves the crop so that the picture covers the frame, along each axis where it is large enough to. */
export function clampCrop(l: ImageLayer, iw: number, ih: number) {
  const r = imagePlacement(l, iw, ih);
  const hold = (f: number, frame: number, size: number) => (size < frame - 1e-6 ? f : Math.min(1 - frame / 2 / size, Math.max(frame / 2 / size, f)));
  l.crop.fx = hold(l.crop.fx, l.w, r.w);
  l.crop.fy = hold(l.crop.fy, l.h, r.h);
}
export const fitZoom = (l: { w: number; h: number }, iw: number, ih: number) => Math.min(l.w / iw, l.h / ih) / Math.max(l.w / iw, l.h / ih);

export const isGenerated = (l: Layer) => l.type === 'text' || l.type === 'tracklist' || l.type === 'barcode';
export function layoutOf(l: Layer, album: Album): TextLayout | null {
  if (l.type === 'text') return layoutText(l, album);
  if (l.type === 'tracklist') return layoutTracklist(l, album);
  if (l.type === 'barcode') return barcodeText(l.digits, l.w, l.h);
  return null;
}

function barcodeText(digits: string, w: number, h: number): TextLayout {
  const x = w / EAN_TOTAL_MODULES;
  const part = (text: string, from: number, width: number) => {
    const t = layoutBlock({
      text, w: width * x, h: 9 * x, valign: 'middle', vertical: false, align: 'center', tracking: 40, lineHeight: 1,
      font: { family: 'Inter', weight: 400, italic: false }, size: (8.4 * x) / PT, fill: { type: 'solid', color: '#000000' },
    });
    return { ...t, path: transformPath(t.path, [1, 0, 0, 1, from * x, h - 10 * x]) };
  };
  const parts = [part(digits[0], 1, 9), part(digits.slice(1, 7), 15, 40), part(digits.slice(7), 62, 40)];
  return { path: parts.flatMap((p) => p.path), missing: [], overflow: false, pending: parts.some((p) => p.pending), lines: 1 };
}

export function layerBounds(l: Layer): Rect {
  if (l.type === 'group') return unionBounds(l.children);
  return pathBounds(transformPath(rectPath(0, 0, l.w, l.h), boxMatrix(l)));
}
export function unionBounds(layers: Layer[]): Rect {
  if (!layers.length) return { x: 0, y: 0, w: 0, h: 0 };
  return pathBounds(layers.flatMap((l) => { const b = layerBounds(l); return rectPath(b.x, b.y, b.w, b.h); }));
}

const BLACK: Paint = { type: 'solid', color: '#000000' };
const WHITE: Paint = { type: 'solid', color: '#ffffff' };

function drawContent(p: Painter, l: Layer, project: Project, g: Geometry) {
  if (l.type === 'group') { for (const c of l.children) drawLayer(p, c, project, g); return; }
  p.save();
  p.concat(boxMatrix(l));
  const frame = { x: 0, y: 0, w: l.w, h: l.h };
  switch (l.type) {
    case 'image': {
      const a = project.assets[l.asset];
      if (!a) break;
      const r = imagePlacement(l, a.width, a.height);
      p.save();
      p.clip(rectPath(0, 0, l.w, l.h));
      p.image(l, r.x, r.y, r.w, r.h);
      p.restore();
      if (l.outline) p.stroke(rectPath(0, 0, l.w, l.h), l.outline.color, l.outline.width);
      break;
    }
    case 'text':
    case 'tracklist': {
      const t = layoutOf(l, project.album)!;
      // Twice the width, because the fill covers the inner half of the stroke.
      if (l.outline) p.stroke(t.path, l.outline.color, l.outline.width * 2);
      if (l.fillInk && l.fill.type !== 'solid') for (const part of t.parts ?? [t.path]) p.fill(part, l.fill, pathBounds(part));
      else p.fill(t.path, l.fill, frame);
      break;
    }
    case 'pattern': {
      const path = patternPath(l);
      p.fill(path, l.fill, frame);
      if (l.outline) p.stroke(path, l.outline.color, l.outline.width);
      break;
    }
    case 'barcode':
      p.fill(rectPath(0, 0, l.w, l.h), WHITE, frame);
      p.fill(eanBars(l.digits, l.w, l.h), BLACK, frame);
      p.fill(layoutOf(l, project.album)!.path, BLACK, frame);
      break;
    case 'line':
      p.stroke([['M', 0, l.h / 2], ['L', l.w, l.h / 2]], l.outline?.color ?? '#111111', l.outline?.width ?? 0.4);
      break;
    default: {
      const path = l.type === 'rect' ? roundRectPath(0, 0, l.w, l.h, l.radius) : ellipsePath(l.w / 2, l.h / 2, l.w / 2, l.h / 2);
      if (l.fill) p.fill(path, l.fill, frame);
      if (l.outline) p.stroke(path, l.outline.color, l.outline.width);
    }
  }
  p.restore();
}

export function drawLayer(p: Painter, l: Layer, project: Project, g: Geometry) {
  if (!l.visible) return;
  const region = l.clip ? g.regions.find((r) => r.id === l.clip) : undefined;
  const body = (q: Painter) => {
    if (l.shadow) q.shadow(l.shadow, layerBounds(l), (s) => drawContent(s, l, project, g));
    drawContent(q, l, project, g);
  };
  p.save();
  if (region) { const r = regionWithBleed(g, region); p.clip(rectPath(r.x, r.y, r.w, r.h)); }
  if (l.opacity < 1 || l.blend !== 'normal') p.group(l.opacity, l.blend, body);
  else body(p);
  p.restore();
}

export function drawSurface(p: Painter, project: Project, id: SurfaceId, hide?: Set<string>) {
  const g = getGeometry(project, id);
  for (const l of surfaceOf(project, id).layers) if (!hide?.has(l.id)) drawLayer(p, l, project, g);
}

/** Gradient end points for a box, with 0° running left to right and angles going clockwise. */
export function gradientLine(angle: number, b: Rect): [number, number, number, number] {
  const a = (angle * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const half = (Math.abs(b.w * c) + Math.abs(b.h * s)) / 2;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return [cx - c * half, cy - s * half, cx + c * half, cy + s * half];
}
export const gradientRadius = (b: Rect) => Math.hypot(b.w, b.h) / 2;
