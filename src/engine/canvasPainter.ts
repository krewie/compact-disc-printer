import type { Blend, GradientStop, ImageLayer, Paint, Shadow } from '../model/types';
import { makeCanvas, previewImage } from './assets';
import type { Matrix, Path, Rect } from './path';
import { gradientLine, gradientRadius, type Painter } from './scene';

const paths = new WeakMap<Path, Path2D>();
export function toPath2D(path: Path): Path2D {
  let out = paths.get(path);
  if (out) return out;
  out = new Path2D();
  for (const c of path) {
    if (c[0] === 'M') out.moveTo(c[1], c[2]);
    else if (c[0] === 'L') out.lineTo(c[1], c[2]);
    else if (c[0] === 'Q') out.quadraticCurveTo(c[1], c[2], c[3], c[4]);
    else if (c[0] === 'C') out.bezierCurveTo(c[1], c[2], c[3], c[4], c[5], c[6]);
    else out.closePath();
  }
  paths.set(path, out);
  return out;
}

export function rgba(color: string, alpha = 1): string {
  const n = parseInt(color.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
}
const addStops = (g: CanvasGradient, stops: GradientStop[]) => {
  for (const s of [...stops].sort((a, b) => a.offset - b.offset)) g.addColorStop(Math.min(1, Math.max(0, s.offset)), rgba(s.color, s.alpha ?? 1));
};

export type ImageSource = (l: ImageLayer) => CanvasImageSource | null;
const fromPreview: ImageSource = (l) => previewImage(l.asset, l.adjust);

export class CanvasPainter implements Painter {
  constructor(private g: CanvasRenderingContext2D, private source: ImageSource = fromPreview) {
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
  }
  save() { this.g.save(); }
  restore() { this.g.restore(); }
  concat(m: Matrix) { this.g.transform(...m); }
  clip(path: Path, evenOdd = false) { this.g.clip(toPath2D(path), evenOdd ? 'evenodd' : 'nonzero'); }
  fill(path: Path, paint: Paint, b: Rect, evenOdd = false) {
    const g = this.g;
    if (paint.type === 'solid') g.fillStyle = paint.color;
    else {
      const [x0, y0, x1, y1] = paint.type === 'linear' ? gradientLine(paint.angle, b) : [0, 0, 0, 0];
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const grad = paint.type === 'linear' ? g.createLinearGradient(x0, y0, x1, y1) : g.createRadialGradient(cx, cy, 0, cx, cy, gradientRadius(b));
      addStops(grad, paint.stops);
      g.fillStyle = grad;
    }
    g.fill(toPath2D(path), evenOdd ? 'evenodd' : 'nonzero');
  }
  stroke(path: Path, color: string, width: number, dash: number[] = []) {
    if (width <= 0) return;
    this.g.strokeStyle = color;
    this.g.lineWidth = width;
    this.g.lineJoin = 'round';
    this.g.setLineDash(dash);
    this.g.stroke(toPath2D(path));
  }
  image(l: ImageLayer, x: number, y: number, w: number, h: number) {
    const img = this.source(l);
    if (img) this.g.drawImage(img, x, y, w, h);
  }

  private offscreen(draw: (p: Painter) => void): HTMLCanvasElement {
    const c = makeCanvas(this.g.canvas.width, this.g.canvas.height);
    const o = c.getContext('2d')!;
    o.setTransform(this.g.getTransform());
    draw(new CanvasPainter(o, this.source));
    return c;
  }
  group(opacity: number, blend: Blend, draw: (p: Painter) => void) {
    const c = this.offscreen(draw);
    this.g.save();
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.globalAlpha = opacity;
    this.g.globalCompositeOperation = blend === 'normal' ? 'source-over' : blend;
    this.g.drawImage(c, 0, 0);
    this.g.restore();
  }
  shadow(s: Shadow, _box: Rect, draw: (p: Painter) => void) {
    const c = this.offscreen(draw);
    const o = c.getContext('2d')!;
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = 'source-in';
    o.fillStyle = s.color;
    o.fillRect(0, 0, c.width, c.height);
    const t = this.g.getTransform();
    const scale = Math.hypot(t.a, t.b);
    this.g.save();
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    if (s.blur > 0) this.g.filter = `blur(${(s.blur / 2) * scale}px)`;
    this.g.globalAlpha = s.opacity;
    this.g.drawImage(c, t.a * s.dx + t.c * s.dy, t.b * s.dx + t.d * s.dy);
    this.g.restore();
  }
}
