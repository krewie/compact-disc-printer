export type Cmd =
  | ['M', number, number]
  | ['L', number, number]
  | ['Q', number, number, number, number]
  | ['C', number, number, number, number, number, number]
  | ['Z'];
export type Path = Cmd[];
export interface Rect { x: number; y: number; w: number; h: number }
/** Affine matrix in canvas order: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];

export const rectPath = (x: number, y: number, w: number, h: number): Path => [
  ['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z'],
];

const K = 0.5522847498;

export function ellipsePath(cx: number, cy: number, rx: number, ry: number): Path {
  return [
    ['M', cx + rx, cy],
    ['C', cx + rx, cy + K * ry, cx + K * rx, cy + ry, cx, cy + ry],
    ['C', cx - K * rx, cy + ry, cx - rx, cy + K * ry, cx - rx, cy],
    ['C', cx - rx, cy - K * ry, cx - K * rx, cy - ry, cx, cy - ry],
    ['C', cx + K * rx, cy - ry, cx + rx, cy - K * ry, cx + rx, cy],
    ['Z'],
  ];
}

export function roundRectPath(x: number, y: number, w: number, h: number, radius: number): Path {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (r === 0) return rectPath(x, y, w, h);
  const k = r * (1 - K);
  return [
    ['M', x + r, y], ['L', x + w - r, y],
    ['C', x + w - k, y, x + w, y + k, x + w, y + r], ['L', x + w, y + h - r],
    ['C', x + w, y + h - k, x + w - k, y + h, x + w - r, y + h], ['L', x + r, y + h],
    ['C', x + k, y + h, x, y + h - k, x, y + h - r], ['L', x, y + r],
    ['C', x, y + k, x + k, y, x + r, y], ['Z'],
  ];
}

export function transformPath(path: Path, m: Matrix): Path {
  return path.map((cmd) => {
    const out: (string | number)[] = [cmd[0]];
    for (let i = 1; i < cmd.length; i += 2) {
      const x = cmd[i] as number;
      const y = cmd[i + 1] as number;
      out.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
    }
    return out as unknown as Cmd;
  });
}

export function pathBounds(path: Path): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const cmd of path) {
    for (let i = 1; i < cmd.length; i += 2) {
      x0 = Math.min(x0, cmd[i] as number); x1 = Math.max(x1, cmd[i] as number);
      y0 = Math.min(y0, cmd[i + 1] as number); y1 = Math.max(y1, cmd[i + 1] as number);
    }
  }
  return x0 === Infinity ? { x: 0, y: 0, w: 0, h: 0 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

export const apply = (m: Matrix, x: number, y: number): [number, number] =>
  [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

export const rad = (deg: number) => (deg * Math.PI) / 180;

export function rotatePoint(x: number, y: number, cx: number, cy: number, deg: number): [number, number] {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
}

/** Maps a layer's own box (0,0,w,h) to surface millimetres. */
export function boxMatrix(b: { x: number; y: number; w: number; h: number; rot: number; flipX?: boolean; flipY?: boolean }): Matrix {
  const c = Math.cos(rad(b.rot)), s = Math.sin(rad(b.rot));
  const fx = b.flipX ? -1 : 1, fy = b.flipY ? -1 : 1;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return multiply([c, s, -s, c, cx, cy], [fx, 0, 0, fy, (-fx * b.w) / 2, (-fy * b.h) / 2]);
}
