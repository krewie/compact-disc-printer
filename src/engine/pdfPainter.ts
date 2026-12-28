import { PDFName, type PDFContext, type PDFDict, type PDFRef } from 'pdf-lib';
import type { Blend, GradientStop, ImageLayer, Paint, Shadow } from '../model/types';
import { makeCanvas } from './assets';
import { CanvasPainter } from './canvasPainter';
import type { Matrix, Path, Rect } from './path';
import { gradientLine, gradientRadius, type Painter } from './scene';

export const num = (n: number) => String(+n.toFixed(4));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export function pathOps(path: Path): string {
  const out: string[] = [];
  let x = 0, y = 0;
  for (const c of path) {
    if (c[0] === 'M' || c[0] === 'L') { out.push(`${num(c[1])} ${num(c[2])} ${c[0] === 'M' ? 'm' : 'l'}`); [x, y] = [c[1], c[2]]; }
    else if (c[0] === 'Q') {
      const [, qx, qy, ex, ey] = c;
      out.push(`${[x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey].map(num).join(' ')} c`);
      [x, y] = [ex, ey];
    } else if (c[0] === 'C') { out.push(`${c.slice(1).map((v) => num(v as number)).join(' ')} c`); [x, y] = [c[5], c[6]]; }
    else out.push('h');
  }
  return out.join('\n');
}

/** Shared by every page of one document: embedded images by variant, plus raw image creation. */
export interface PdfImages {
  ref(l: ImageLayer): PDFRef | undefined;
  fromCanvas(c: HTMLCanvasElement): PDFRef;
}
const HUGE = 5000;

export class PdfPainter implements Painter {
  readonly ops: string[] = [];
  private res: Record<string, Record<string, PDFRef>> = {};
  private count = 0;
  constructor(private ctx: PDFContext, private images: PdfImages, private ppi = 300) {}

  private add(kind: string, ref: PDFRef): string {
    const name = `${kind[0]}${this.count++}`;
    (this.res[kind] ??= {})[name] = ref;
    return `/${name}`;
  }
  resources(): PDFDict { return this.ctx.obj(this.res as never) as unknown as PDFDict; }
  raw(op: string) { this.ops.push(op); }

  save() { this.raw('q'); }
  restore() { this.raw('Q'); }
  concat(m: Matrix) { this.raw(`${m.map((v) => String(+v.toFixed(7))).join(' ')} cm`); }
  clip(path: Path, evenOdd = false) { this.raw(`${pathOps(path)}\n${evenOdd ? 'W*' : 'W'} n`); }

  fill(path: Path, paint: Paint, b: Rect, evenOdd = false) {
    if (!path.length) return;
    if (paint.type === 'solid') {
      this.raw(`${rgb(paint.color).map(num).join(' ')} rg\n${pathOps(path)}\n${evenOdd ? 'f*' : 'f'}`);
      return;
    }
    const stops = [...paint.stops].sort((x, y) => x.offset - y.offset);
    this.save();
    this.clip(path, evenOdd);
    if (stops.some((s) => (s.alpha ?? 1) < 1)) {
      const mask = new PdfPainter(this.ctx, this.images);
      mask.raw(`${mask.add('Shading', this.shading(paint, stops, b, 'gray'))} sh`);
      const g = mask.toForm('DeviceGray');
      this.raw(`${this.add('ExtGState', this.ctx.register(this.ctx.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: g } })))} gs`);
    }
    this.raw(`${this.add('Shading', this.shading(paint, stops, b, 'rgb'))} sh`);
    this.restore();
  }

  private shading(paint: Exclude<Paint, { type: 'solid' }>, stops: GradientStop[], b: Rect, space: 'rgb' | 'gray'): PDFRef {
    const value = (s: GradientStop) => (space === 'rgb' ? rgb(s.color) : [s.alpha ?? 1]);
    const all = [{ ...stops[0], offset: 0 }, ...stops, { ...stops[stops.length - 1], offset: 1 }];
    const pairs = all.slice(1).map((s, i) => [all[i], s] as const).filter(([a, z]) => z.offset - a.offset > 1e-6);
    const Function = {
      FunctionType: 3, Domain: [0, 1], Bounds: pairs.slice(1).map(([a]) => a.offset), Encode: pairs.flatMap(() => [0, 1]),
      Functions: pairs.map(([a, z]) => ({ FunctionType: 2, Domain: [0, 1], C0: value(a), C1: value(z), N: 1 })),
    };
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const Coords = paint.type === 'linear' ? gradientLine(paint.angle, b) : [cx, cy, 0, cx, cy, gradientRadius(b)];
    return this.ctx.register(this.ctx.obj({
      ShadingType: paint.type === 'linear' ? 2 : 3, ColorSpace: space === 'rgb' ? 'DeviceRGB' : 'DeviceGray',
      Coords, Extend: [true, true], Function,
    } as never));
  }

  stroke(path: Path, color: string, width: number, dash: number[] = []) {
    if (width <= 0 || !path.length) return;
    this.raw(`${rgb(color).map(num).join(' ')} RG ${num(width)} w 1 j [${dash.map(num).join(' ')}] 0 d\n${pathOps(path)}\nS`);
  }

  image(l: ImageLayer, x: number, y: number, w: number, h: number) {
    const ref = this.images.ref(l);
    if (ref) this.place(ref, x, y, w, h);
  }
  private place(ref: PDFRef, x: number, y: number, w: number, h: number) {
    // Image space is y up while the document is y down, hence the negative height.
    this.raw(`q ${[w, 0, 0, -h, x, y + h].map(num).join(' ')} cm ${this.add('XObject', ref)} Do Q`);
  }

  toForm(space = 'DeviceRGB'): PDFRef {
    return this.ctx.register(this.ctx.flateStream(this.ops.join('\n'), {
      Type: 'XObject', Subtype: 'Form', BBox: [-HUGE, -HUGE, HUGE, HUGE], Resources: this.resources(),
      Group: { S: 'Transparency', CS: space, I: true, K: false },
    } as never));
  }
  group(opacity: number, blend: Blend, draw: (p: Painter) => void) {
    const inner = new PdfPainter(this.ctx, this.images, this.ppi);
    draw(inner);
    const BM = blend[0].toUpperCase() + blend.slice(1);
    const gs = this.ctx.register(this.ctx.obj({ Type: 'ExtGState', ca: opacity, CA: opacity, BM: PDFName.of(BM) } as never));
    this.raw(`q ${this.add('ExtGState', gs)} gs ${this.add('XObject', inner.toForm())} Do Q`);
  }

  /** Blur has no PDF equivalent, so only the shadow becomes pixels. The artwork above it stays vector. */
  shadow(s: Shadow, box: Rect, draw: (p: Painter) => void) {
    const pad = s.blur * 1.6 + 1;
    const x = box.x - pad + s.dx, y = box.y - pad + s.dy, w = box.w + pad * 2, h = box.h + pad * 2;
    const k = Math.min(this.ppi / 25.4, 6000 / Math.max(w, h));
    const c = makeCanvas(w * k, h * k);
    const g = c.getContext('2d')!;
    g.setTransform(c.width / w, 0, 0, c.height / h, (-x * c.width) / w, (-y * c.height) / h);
    new CanvasPainter(g).shadow(s, box, draw);
    this.place(this.images.fromCanvas(c), x, y, w, h);
  }
}
