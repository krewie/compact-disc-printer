import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CanvasPainter, toPath2D } from '../engine/canvasPainter';
import { cssFamily } from '../engine/fonts';
import { apply, boxMatrix, rectPath, rotatePoint, type Rect } from '../engine/path';
import { clampCrop, drawSurface, fitZoom, imagePlacement, layerBounds, unionBounds } from '../engine/scene';
import { PT } from '../engine/text';
import { displayText } from '../model/album';
import { findLayer, surfaceOf } from '../model/factory';
import { bleedRect, discRing, getGeometry, safeRect } from '../model/geometry';
import type { Geometry, ImageLayer, Layer } from '../model/types';
import {
  currentLayers, endCrop, endGesture, isLocked, live, moveDraft, patchCrop, patchLayers, rotateDraft,
  scaleDraft, select, selectedIds, selectedLayers, startCrop, topSelected, useStore, type View,
} from '../state/store';
import { nearest, snapTargets, type SnapTargets } from './snap';

const RULER = 20;
const COLORS = { trim: '#d4145a', fold: '#0a7cc4', bleed: '#e0861a', safe: '#1b9a59', select: '#2463eb' };
const get = useStore.getState, set = useStore.setState;

export function fitView(g: Geometry, w: number, h: number): View {
  const pad = 36, m = g.bleed + 2;
  const zoom = Math.max(0.3, Math.min((w - RULER - pad * 2) / (g.w + 2 * m), (h - RULER - pad * 2) / (g.h + 2 * m)));
  return { zoom, x: RULER + (w - RULER - g.w * zoom) / 2, y: RULER + (h - RULER - g.h * zoom) / 2 };
}
/** 100% shows a CSS millimetre, 96 pixels per inch. */
export const CSS_MM = 96 / 25.4;
const stageSize = { w: 800, h: 600 };
export function zoomTo(zoom: number, px = stageSize.w / 2, py = stageSize.h / 2) {
  const { views, surface } = get();
  const v = views[surface];
  if (!v) return;
  const z = Math.min(60, Math.max(0.3, zoom));
  set({ views: { ...views, [surface]: { zoom: z, x: px - ((px - v.x) * z) / v.zoom, y: py - ((py - v.y) * z) / v.zoom } } });
}
export function zoomFit() {
  const { views, surface, project } = get();
  set({ views: { ...views, [surface]: fitView(getGeometry(project, surface), stageSize.w, stageSize.h) } });
}
export const viewCentre = () => {
  const { views, surface } = get();
  const v = views[surface];
  return v ? { x: (stageSize.w / 2 - v.x) / v.zoom, y: (stageSize.h / 2 - v.y) / v.zoom } : { x: 60, y: 60 };
};
let stageElement: HTMLElement | null = null;
/** Converts a pointer position to millimetres on the current piece, or undefined outside the canvas. */
export function clientToMm(cx: number, cy: number): { x: number; y: number } | undefined {
  const { views, surface } = get(), v = views[surface], r = stageElement?.getBoundingClientRect();
  if (!v || !r || cx < r.left || cy < r.top || cx > r.right || cy > r.bottom) return undefined;
  return { x: (cx - r.left - v.x) / v.zoom, y: (cy - r.top - v.y) / v.zoom };
}

function localPoint(l: Layer, x: number, y: number): [number, number] {
  const [a, b] = rotatePoint(x, y, l.x + l.w / 2, l.y + l.h / 2, -l.rot);
  return [a - l.x, b - l.y];
}
function hits(l: Layer, x: number, y: number, slack: number): boolean {
  if (!l.visible) return false;
  if (l.type === 'group') return l.children.some((c) => hits(c, x, y, slack));
  const [a, b] = localPoint(l, x, y);
  const s = l.type === 'line' ? slack : 0;
  return a >= -s && b >= -s && a <= l.w + s && b <= l.h + s;
}
const topHit = (layers: Layer[], x: number, y: number, slack: number) => [...layers].reverse().find((l) => !l.locked && hits(l, x, y, slack));

type Handle = { hx: -1 | 0 | 1; hy: -1 | 0 | 1 } | 'rotate';
interface Box { cx: number; cy: number; w: number; h: number; rot: number }
function selectionBox(layers: Layer[]): Box | null {
  if (!layers.length) return null;
  if (layers.length === 1 && layers[0].type !== 'group') { const l = layers[0]; return { cx: l.x + l.w / 2, cy: l.y + l.h / 2, w: l.w, h: l.h, rot: l.rot }; }
  const b = unionBounds(layers);
  return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, rot: 0 };
}
function handlesFor(layers: Layer[]): Exclude<Handle, 'rotate'>[] {
  if (layers.length !== 1 || layers[0].type === 'group' || layers[0].type === 'barcode') return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([hx, hy]) => ({ hx, hy })) as never;
  if (layers[0].type === 'line') return [{ hx: -1, hy: 0 }, { hx: 1, hy: 0 }];
  return [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]].map(([hx, hy]) => ({ hx, hy })) as never;
}
const handleAt = (b: Box, h: { hx: number; hy: number }): [number, number] => rotatePoint(b.cx + (h.hx * b.w) / 2, b.cy + (h.hy * b.h) / 2, b.cx, b.cy, b.rot);
const rotateAt = (b: Box, zoom: number): [number, number] => rotatePoint(b.cx, b.cy - b.h / 2 - 22 / zoom, b.cx, b.cy, b.rot);

type Drag =
  | { kind: 'pan'; px: number; py: number; view: View }
  | { kind: 'move'; x: number; y: number; start: Layer[]; box: Rect; targets: SnapTargets; moved: boolean }
  | { kind: 'resize'; handle: { hx: number; hy: number }; dx: number; dy: number; box: Box; start: Layer[]; targets: SnapTargets }
  | { kind: 'rotate'; box: Box; start: Layer[]; from: number }
  | { kind: 'marquee'; x: number; y: number; to: { x: number; y: number }; add: string[] }
  | { kind: 'crop'; x: number; y: number; start: ImageLayer }
  | { kind: 'crop-scale'; start: ImageLayer; dist: number };

export function resizeLayer(l: Layer, box: Box, h: { hx: number; hy: number }, px: number, py: number, keepRatio: boolean) {
  const [lx, ly] = rotatePoint(px, py, box.cx, box.cy, -box.rot).map((v, i) => v - (i ? box.cy : box.cx));
  const ax = (-h.hx * box.w) / 2, ay = (-h.hy * box.h) / 2;
  let w = h.hx ? Math.max(1, h.hx * (lx - ax)) : box.w, hh = h.hy ? Math.max(1, h.hy * (ly - ay)) : box.h;
  if (keepRatio && h.hx && h.hy) { const k = Math.max(w / box.w, hh / box.h); w = box.w * k; hh = box.h * k; }
  const [cx, cy] = rotatePoint(box.cx + ax + (h.hx * w) / 2, box.cy + ay + (h.hy * hh) / 2, box.cx, box.cy, box.rot);
  l.w = w; l.h = hh; l.x = cx - w / 2; l.y = cy - hh / 2;
}

export function Stage() {
  const host = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLCanvasElement>(null), art = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const space = useRef(false);
  const lines = useRef<{ x?: number; y?: number }>({});
  const [size, setSize] = useState(stageSize);
  const [cursor, setCursor] = useState('default');
  const s = useStore();
  const g = getGeometry(s.project, s.surface);
  const view = s.views[s.surface];

  useLayoutEffect(() => {
    stageElement = host.current;
    const ro = new ResizeObserver(([e]) => {
      const { width: w, height: h } = e.contentRect;
      Object.assign(stageSize, { w, h });
      setSize({ w, h });
    });
    ro.observe(host.current!);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (!view && size.w > 0) zoomFit(); });

  // Draw on the next frame, however many state changes arrive before it.
  useEffect(() => {
    if (!view) return;
    const frame = requestAnimationFrame(() => {
      const dpr = window.devicePixelRatio || 1;
      for (const c of [paper.current!, art.current!, over.current!]) {
        const w = Math.round(size.w * dpr), h = Math.round(size.h * dpr);
        if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
        const x = c.getContext('2d')!;
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.clearRect(0, 0, w, h);
      }
      const k = view.zoom * dpr;
      const world = (c: HTMLCanvasElement) => { const x = c.getContext('2d')!; x.setTransform(k, 0, 0, k, view.x * dpr, view.y * dpr); return x; };
      const b = bleedRect(g);
      const p = world(paper.current!);
      p.fillStyle = '#ffffff';
      if (s.surface === 'disc') { p.fill(toPath2D(g.trim)); p.fillStyle = '#e9ebee'; p.fill(toPath2D(discRing(15, 120)), 'evenodd'); p.fillStyle = '#ffffff'; p.fill(toPath2D(discRing(s.project.disc.inner, s.project.disc.outer)), 'evenodd'); }
      else p.fillRect(b.x, b.y, b.w, b.h);

      const a = world(art.current!);
      a.save();
      const painter = new CanvasPainter(a);
      if (s.surface === 'disc') painter.clip(discRing(s.project.disc.inner, s.project.disc.outer), true);
      else painter.clip(rectPath(b.x, b.y, b.w, b.h));
      drawSurface(painter, s.project, s.surface, s.editing ? new Set([s.editing]) : undefined);
      a.restore();
      drawOverlay(over.current!.getContext('2d')!, dpr, view, g);
    });
    return () => cancelAnimationFrame(frame);
  });

  function drawOverlay(x: CanvasRenderingContext2D, dpr: number, v: View, geo: Geometry) {
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (mm: number) => v.x + mm * v.zoom, Y = (mm: number) => v.y + mm * v.zoom;
    const rect = (r: Rect, color: string, dash: number[]) => { x.strokeStyle = color; x.setLineDash(dash); x.lineWidth = 1; x.strokeRect(X(r.x), Y(r.y), r.w * v.zoom, r.h * v.zoom); };
    const { guides: gd, project } = s;
    if (gd.bleed && geo.bleed) rect(bleedRect(geo), COLORS.bleed, [3, 3]);
    if (gd.safe && geo.id !== 'disc') for (const r of geo.regions) rect(safeRect(r), COLORS.safe, [2, 4]);
    const mmPath = (path: Path2D, color: string, dash: number[], evenOdd = false) => {
      x.save(); x.translate(v.x, v.y); x.scale(v.zoom, v.zoom); x.lineWidth = 1.2 / v.zoom; x.strokeStyle = color; x.setLineDash(dash.map((d) => d / v.zoom));
      if (evenOdd) { x.fillStyle = 'rgba(212,20,90,.12)'; x.fill(path); }
      x.stroke(path); x.restore();
    };
    if (gd.trim) {
      mmPath(toPath2D(geo.trim), COLORS.trim, []);
      if (geo.id === 'disc') mmPath(toPath2D(discRing(project.disc.inner, project.disc.outer)), COLORS.trim, [4, 3]);
      for (const kz of geo.keepouts) if (!kz.cut) mmPath(toPath2D(rectPath(kz.x, kz.y, kz.w, kz.h)), COLORS.trim, [2, 2], true);
    }
    if (gd.fold) {
      x.strokeStyle = COLORS.fold; x.setLineDash([7, 4]); x.lineWidth = 1.2;
      for (const f of geo.folds) { x.beginPath(); x.moveTo(X(f.x1), Y(f.y1)); x.lineTo(X(f.x2), Y(f.y2)); x.stroke(); }
    }
    x.setLineDash([]);
    if (lines.current.x !== undefined) { x.strokeStyle = COLORS.select; x.beginPath(); x.moveTo(X(lines.current.x), 0); x.lineTo(X(lines.current.x), size.h); x.stroke(); }
    if (lines.current.y !== undefined) { x.strokeStyle = COLORS.select; x.beginPath(); x.moveTo(0, Y(lines.current.y)); x.lineTo(size.w, Y(lines.current.y)); x.stroke(); }

    const chosen = selectedLayers(s);
    const outline = (box: Box, width = 1.5) => {
      x.strokeStyle = COLORS.select; x.lineWidth = width; x.beginPath();
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([hx, hy], i) => { const [px, py] = handleAt(box, { hx, hy }); if (i) x.lineTo(X(px), Y(py)); else x.moveTo(X(px), Y(py)); });
      x.closePath(); x.stroke();
    };
    const dot = (px: number, py: number, round = false) => {
      x.fillStyle = '#fff'; x.strokeStyle = COLORS.select; x.lineWidth = 1.5; x.beginPath();
      if (round) x.arc(X(px), Y(py), 5, 0, 7); else x.rect(X(px) - 4, Y(py) - 4, 8, 8);
      x.fill(); x.stroke();
    };
    const crop = s.crop ? findLayer(currentLayers(s), s.crop) : undefined;
    if (crop?.type === 'image') {
      const meta = project.assets[crop.asset];
      const r = imagePlacement(crop, meta.width, meta.height), m = boxMatrix(crop);
      const ghost = { ...crop, x: 0, y: 0, w: r.w, h: r.h, rot: 0, flipX: false, flipY: false, crop: { fx: 0.5, fy: 0.5, zoom: 1 }, opacity: 0.3, blend: 'normal' as const, shadow: undefined, outline: undefined, clip: undefined };
      x.save(); x.translate(v.x, v.y); x.scale(v.zoom, v.zoom); x.transform(...m); x.translate(r.x, r.y);
      x.globalAlpha = 0.35; new CanvasPainter(x).image(ghost, 0, 0, r.w, r.h); x.globalAlpha = 1;
      x.strokeStyle = COLORS.select; x.lineWidth = 1 / v.zoom; x.setLineDash([4 / v.zoom, 3 / v.zoom]); x.strokeRect(0, 0, r.w, r.h);
      x.restore();
      outline(selectionBox([crop])!, 2.5);
      for (const [cx, cy] of cropCorners(crop)) dot(cx, cy);
    } else if (chosen.length) {
      if (chosen.length > 1) for (const l of chosen) outline(selectionBox([l])!, 1);
      const box = selectionBox(chosen)!;
      outline(box);
      if (!s.editing && !chosen.some(isLocked)) {
        for (const h of handlesFor(chosen)) dot(...handleAt(box, h));
        const [rx, ry] = rotateAt(box, v.zoom), [tx, ty] = handleAt(box, { hx: 0, hy: -1 });
        x.beginPath(); x.moveTo(X(tx), Y(ty)); x.lineTo(X(rx), Y(ry)); x.stroke();
        dot(rx, ry, true);
      }
    }
    const d = drag.current;
    if (d?.kind === 'marquee') { x.fillStyle = 'rgba(36,99,235,.1)'; x.fillRect(X(d.x), Y(d.y), (d.to.x - d.x) * v.zoom, (d.to.y - d.y) * v.zoom); }
    if (gd.ruler) drawRulers(x, v, geo, size);
  }

  const cropCorners = (l: ImageLayer): [number, number][] => {
    const meta = s.project.assets[l.asset], r = imagePlacement(l, meta.width, meta.height), m = boxMatrix(l);
    return [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]].map(([a, b]) => apply(m, a, b));
  };

  const point = (e: { clientX: number; clientY: number }) => {
    const r = host.current!.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    return { px, py, x: (px - view!.x) / view!.zoom, y: (py - view!.y) / view!.zoom };
  };
  function handleHit(px: number, py: number): Handle | null {
    const chosen = selectedLayers();
    const box = selectionBox(chosen);
    if (!box || chosen.some(isLocked)) return null;
    const near = ([mx, my]: [number, number]) => Math.hypot(view!.x + mx * view!.zoom - px, view!.y + my * view!.zoom - py) < 9;
    if (near(rotateAt(box, view!.zoom))) return 'rotate';
    return handlesFor(chosen).find((h) => near(handleAt(box, h))) ?? null;
  }

  function sample(e: React.PointerEvent) {
    const r = host.current!.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const [cr, cg, cb, ca] = art.current!.getContext('2d')!.getImageData(Math.floor((e.clientX - r.left) * dpr), Math.floor((e.clientY - r.top) * dpr), 1, 1).data;
    const mix = (c: number) => Math.round((c * ca + 255 * (255 - ca)) / 255).toString(16).padStart(2, '0');
    const pick = get().eyedropper!;
    set({ eyedropper: null });
    pick(`#${mix(cr)}${mix(cg)}${mix(cb)}`);
  }

  function onDown(e: React.PointerEvent) {
    if (!view || (e.target as HTMLElement).closest('textarea,.crop-bar')) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    const p = point(e);
    if (e.button === 1 || space.current) { e.preventDefault(); drag.current = { kind: 'pan', px: p.px, py: p.py, view }; }
    else if (e.button !== 0) return;
    else if (s.eyedropper) { sample(e); return; }
    else if (s.crop) {
      const l = findLayer(currentLayers(), s.crop) as ImageLayer;
      const start = structuredClone(l);
      const corner = cropCorners(l).some(([mx, my]) => Math.hypot(view.x + mx * view.zoom - p.px, view.y + my * view.zoom - p.py) < 9);
      const meta = s.project.assets[l.asset], r = imagePlacement(l, meta.width, meta.height), [a, b] = localPoint(l, p.x, p.y);
      if (corner) drag.current = { kind: 'crop-scale', start, dist: Math.hypot(p.x - l.x - l.w / 2, p.y - l.y - l.h / 2) };
      else if ((a >= 0 && b >= 0 && a <= l.w && b <= l.h) || (a >= r.x && b >= r.y && a <= r.x + r.w && b <= r.y + r.h)) drag.current = { kind: 'crop', x: p.x, y: p.y, start };
      else endCrop(true);
    } else {
      if (s.editing) { endGesture(); set({ editing: null }); }
      const chosen = topSelected();
      const h = handleHit(p.px, p.py);
      const start = () => structuredClone(topSelected());
      const targets = () => snapTargets(g, currentLayers().filter((l) => !selectedIds().includes(l.id)));
      if (h === 'rotate') { const box = selectionBox(chosen)!; drag.current = { kind: 'rotate', box, start: start(), from: Math.atan2(p.y - box.cy, p.x - box.cx) }; }
      else if (h) { const box = selectionBox(chosen)!, [hx, hy] = handleAt(box, h); drag.current = { kind: 'resize', handle: h, dx: hx - p.x, dy: hy - p.y, box, start: start(), targets: targets() }; }
      else {
        // A child picked in the layer list stays draggable by itself.
        const inner = chosen.find((l) => !currentLayers().includes(l) && !l.locked && hits(l, p.x, p.y, 4 / view.zoom));
        const hit = inner ?? topHit(currentLayers(), p.x, p.y, 4 / view.zoom);
        const ids = selectedIds();
        if (!hit) { if (!e.shiftKey) select([]); drag.current = { kind: 'marquee', x: p.x, y: p.y, to: p, add: e.shiftKey ? ids : [] }; }
        else {
          if (e.shiftKey) select(ids.includes(hit.id) ? ids.filter((i) => i !== hit.id) : [...ids, hit.id]);
          else if (!ids.includes(hit.id)) select([hit.id]);
          const moving = start().filter((l) => !isLocked(l));
          if (moving.length) drag.current = { kind: 'move', x: p.x, y: p.y, start: moving, box: unionBounds(moving), targets: targets(), moved: false };
        }
      }
    }
    if (drag.current) host.current!.setPointerCapture(e.pointerId);
  }

  /** Restores each layer to its state at the start of the drag, then applies the whole change. */
  const fromStart = (start: Layer[], change: (l: Layer) => void) => {
    const surface = get().surface;
    live((p) => {
      for (const o of start) { const l = findLayer(surfaceOf(p, surface).layers, o.id); if (l) { Object.assign(l, structuredClone(o)); change(l); } }
    });
  };

  function onMove(e: React.PointerEvent) {
    if (!view) return;
    const p = point(e), d = drag.current;
    if (!d) {
      const h = s.crop || s.editing ? null : handleHit(p.px, p.py);
      const box = selectionBox(selectedLayers());
      if (s.eyedropper) setCursor('crosshair');
      else if (space.current) setCursor('grab');
      else if (h === 'rotate') setCursor('grab');
      else if (h && box) {
        const a = (((Math.atan2(h.hy, h.hx) * 180) / Math.PI + box.rot) % 180 + 180) % 180;
        setCursor(['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(a / 45) % 4]);
      } else setCursor(s.crop ? 'move' : 'default');
      return;
    }
    const snapOn = s.guides.snap && !e.altKey, reach = 6 / view.zoom;
    lines.current = {};
    if (d.kind === 'pan') set({ views: { ...get().views, [s.surface]: { ...d.view, x: d.view.x + p.px - d.px, y: d.view.y + p.py - d.py } } });
    else if (d.kind === 'move') {
      let dx = p.x - d.x, dy = p.y - d.y;
      if (!d.moved && Math.hypot(dx, dy) * view.zoom < 3) return;
      d.moved = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      if (snapOn) {
        const b = d.box;
        const sx = nearest([b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx], d.targets.x, reach), sy = nearest([b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy], d.targets.y, reach);
        if (sx) { dx += sx.d; lines.current.x = sx.at; }
        if (sy) { dy += sy.d; lines.current.y = sy.at; }
      }
      fromStart(d.start, (l) => moveDraft(l, dx, dy));
    } else if (d.kind === 'resize') {
      let x = p.x + d.dx, y = p.y + d.dy;
      if (snapOn && d.box.rot % 90 === 0) {
        const turned = d.box.rot % 180 !== 0;
        const sx = (turned ? d.handle.hy : d.handle.hx) ? nearest([x], d.targets.x, reach) : null, sy = (turned ? d.handle.hx : d.handle.hy) ? nearest([y], d.targets.y, reach) : null;
        if (sx) { x += sx.d; lines.current.x = sx.at; }
        if (sy) { y += sy.d; lines.current.y = sy.at; }
      }
      const only = d.start.length === 1 ? d.start[0] : null;
      if (only && only.type !== 'group') {
        const free = only.type === 'text' || only.type === 'tracklist';
        fromStart(d.start, (l) => resizeLayer(l, d.box, d.handle, x, y, only.type === 'barcode' || free === e.shiftKey));
      } else {
        const ox = d.box.cx - (d.handle.hx * d.box.w) / 2, oy = d.box.cy - (d.handle.hy * d.box.h) / 2;
        const k = Math.max(0.02, Math.max((d.handle.hx * (x - ox)) / d.box.w, (d.handle.hy * (y - oy)) / d.box.h));
        fromStart(d.start, (l) => scaleDraft(l, k, ox, oy));
      }
    } else if (d.kind === 'rotate') {
      let a = ((Math.atan2(p.y - d.box.cy, p.x - d.box.cx) - d.from) * 180) / Math.PI;
      const total = d.box.rot + a;
      const step = e.shiftKey ? 15 : 90, snapped = Math.round(total / step) * step;
      if (e.shiftKey || (snapOn && Math.abs(total - snapped) < 2)) a = snapped - d.box.rot;
      fromStart(d.start, (l) => rotateDraft(l, a, d.box.cx, d.box.cy));
    } else if (d.kind === 'marquee') {
      d.to = p;
      const r = { x: Math.min(d.x, p.x), y: Math.min(d.y, p.y), w: Math.abs(p.x - d.x), h: Math.abs(p.y - d.y) };
      const found = currentLayers().filter((l) => { const b = layerBounds(l); return !l.locked && l.visible && b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h; }).map((l) => l.id);
      select([...new Set([...d.add, ...found])]);
    } else if (d.kind === 'crop') {
      const l = d.start, meta = s.project.assets[l.asset], r = imagePlacement(l, meta.width, meta.height);
      const [dx, dy] = rotatePoint(p.x - d.x, p.y - d.y, 0, 0, -l.rot);
      patchCrop((c) => { c.crop.fx = l.crop.fx - ((l.flipX ? -1 : 1) * dx) / r.w; c.crop.fy = l.crop.fy - ((l.flipY ? -1 : 1) * dy) / r.h; clampCrop(c, meta.width, meta.height); });
    } else if (d.kind === 'crop-scale') {
      const l = d.start, meta = s.project.assets[l.asset], k = Math.hypot(p.x - l.x - l.w / 2, p.y - l.y - l.h / 2) / Math.max(0.5, d.dist);
      patchCrop((c) => { c.crop.zoom = Math.min(50, Math.max(0.05, l.crop.zoom * k)); clampCrop(c, meta.width, meta.height); });
    }
  }
  function onUp() {
    const d = drag.current;
    drag.current = null;
    lines.current = {};
    if (d && ['move', 'resize', 'rotate'].includes(d.kind)) endGesture();
    set({ epoch: get().epoch + 1 });
  }
  function onDouble(e: React.MouseEvent) {
    if (!view || s.crop || s.editing || (e.target as HTMLElement).closest('textarea,.crop-bar')) return;
    const p = point(e);
    let l: Layer | undefined = topHit(currentLayers(), p.x, p.y, 4 / view.zoom);
    while (l?.type === 'group') l = topHit(l.children, p.x, p.y, 4 / view.zoom);
    if (!l) return;
    select([l.id]);
    if (l.type === 'image') startCrop(l.id);
    else if (l.type === 'text') set({ editing: l.id });
  }

  useEffect(() => {
    const el = host.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { views, surface, crop } = get(), v = views[surface];
      if (!v) return;
      const r = el.getBoundingClientRect();
      if (crop && !e.ctrlKey) patchCrop((l) => { l.crop.zoom = Math.min(50, Math.max(0.05, l.crop.zoom * Math.exp(-e.deltaY * 0.001))); const a = get().project.assets[l.asset]; clampCrop(l, a.width, a.height); });
      else if (e.shiftKey) set({ views: { ...views, [surface]: { ...v, x: v.x - (e.deltaY || e.deltaX), y: v.y } } });
      else if (!e.ctrlKey && e.deltaX !== 0) set({ views: { ...views, [surface]: { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY } } });
      else zoomTo(v.zoom * Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    const typing = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.('input,textarea,select,button,[contenteditable]');
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || typing(e.target)) return;
      space.current = e.type === 'keydown';
      setCursor(space.current ? 'grab' : 'default');
      e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    return () => { el.removeEventListener('wheel', wheel); window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); };
  }, []);

  const editing = s.editing ? findLayer(currentLayers(s), s.editing) : undefined;
  const cropping = s.crop ? (findLayer(currentLayers(s), s.crop) as ImageLayer | undefined) : undefined;
  const setCrop = (c: Partial<ImageLayer['crop']>) => patchCrop((l) => { Object.assign(l.crop, c); });
  return (
    <div className="stage" ref={host} style={{ cursor }} data-testid="stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={onDouble}>
      <canvas ref={paper} /><canvas ref={art} data-testid="art" /><canvas ref={over} />
      {editing?.type === 'text' && view && <TextBox key={editing.id} layer={editing} view={view} />}
      {cropping && (
        <div className="crop-bar" role="toolbar" aria-label="Crop">
          <span>Drag the picture. Scroll to scale it.</span>
          <button onClick={() => { const m = s.project.assets[cropping.asset]; setCrop({ fx: 0.5, fy: 0.5, zoom: fitZoom(cropping, m.width, m.height) }); }}>Fit</button>
          <button onClick={() => setCrop({ fx: 0.5, fy: 0.5, zoom: 1 })}>Fill</button>
          <button onClick={() => { const o = findLayer(surfaceOf(s.gesture ?? s.project, s.surface).layers, cropping.id) as ImageLayer; setCrop({ ...o.crop }); }}>Reset</button>
          <button onClick={() => endCrop(false)}>Cancel</button>
          <button className="primary" onClick={() => endCrop(true)}>Done</button>
        </div>
      )}
    </div>
  );
}

function TextBox({ layer: l, view }: { layer: Extract<Layer, { type: 'text' }>; view: View }) {
  const album = useStore((s) => s.project.album);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current!.focus({ preventScroll: true }); ref.current!.select(); }, []);
  const color = l.fill.type === 'solid' ? l.fill.color : l.fill.stops[0].color;
  return (
    <textarea
      ref={ref} className="text-box" aria-label="Edit text" value={displayText(l, album)} spellCheck={false}
      onChange={(e) => { const text = e.target.value; patchLayers([l.id], (d) => { if (d.type === 'text') { d.text = text; if (d.link) d.link.active = false; } }, true); }}
      onBlur={() => { endGesture(); set({ editing: null }); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); } }}
      style={{
        left: view.x + l.x * view.zoom, top: view.y + l.y * view.zoom, width: l.w * view.zoom, height: Math.max(l.h * view.zoom, 20),
        transform: `rotate(${l.rot}deg)`, fontFamily: cssFamily(l.font.family), fontWeight: l.font.weight, fontStyle: l.font.italic ? 'italic' : 'normal',
        fontSize: l.size * PT * view.zoom, lineHeight: l.lineHeight, letterSpacing: `${l.tracking / 1000}em`, textAlign: l.align,
        writingMode: l.vertical ? 'vertical-rl' : undefined, color, background: isLight(color) ? 'rgba(40,40,40,.75)' : 'rgba(255,255,255,.85)',
      }}
    />
  );
}
const isLight = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 150; };

function drawRulers(x: CanvasRenderingContext2D, v: View, g: Geometry, size: { w: number; h: number }) {
  const step = [1, 2, 5, 10, 20, 50, 100].find((n) => n * v.zoom >= 45) ?? 100, minor = step / (step === 2 || step === 20 ? 4 : 5);
  x.fillStyle = '#f7f8f9'; x.fillRect(0, 0, size.w, RULER); x.fillRect(0, 0, RULER, size.h);
  x.fillStyle = 'rgba(36,99,235,.12)'; x.fillRect(v.x, 0, g.w * v.zoom, RULER); x.fillRect(0, v.y, RULER, g.h * v.zoom);
  x.strokeStyle = '#9aa0a8'; x.fillStyle = '#4a4f57'; x.lineWidth = 1; x.font = '10px system-ui, sans-serif'; x.textBaseline = 'top';
  x.beginPath();
  for (const horizontal of [true, false]) {
    const off = horizontal ? v.x : v.y, len = horizontal ? size.w : size.h;
    for (let i = Math.floor(-off / v.zoom / minor); i * minor * v.zoom + off < len; i++) {
      const mm = i * minor, at = Math.round(off + mm * v.zoom) + 0.5;
      if (at < RULER) continue;
      const major = Math.abs(mm / step - Math.round(mm / step)) < 1e-6;
      const l = major ? RULER : 5;
      if (horizontal) { x.moveTo(at, RULER - l); x.lineTo(at, RULER); } else { x.moveTo(RULER - l, at); x.lineTo(RULER, at); }
      if (major) {
        const t = String(Math.round(mm));
        if (horizontal) x.fillText(t, at + 3, 3);
        else { x.save(); x.translate(3, at + 3); x.rotate(Math.PI / 2); x.textBaseline = 'bottom'; x.fillText(t, 0, 0); x.restore(); }
      }
    }
  }
  x.stroke();
  x.fillStyle = '#f7f8f9'; x.fillRect(0, 0, RULER, RULER);
  x.fillStyle = '#4a4f57'; x.fillText('mm', 2, 5);
}
