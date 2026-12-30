import { produce } from 'immer';
import { create } from 'zustand';
import { changeCase, setFrontMode, shiftLayer } from '../model/migrate';
import { uid } from '../model/album';
import { findLayer, fillPlaceholder, isGeneratedText, isPlain, newImage, newProject, PLAIN_INK, solid, surfaceOf, usualTexts, walk } from '../model/factory';
import { activeSurfaces, bleedRect, getGeometry, regionWithBleed } from '../model/geometry';
import type { AssetMeta, CaseProfile, Geometry, GroupLayer, ImageLayer, Layer, Project, ShapeLayer, SurfaceId } from '../model/types';
import { imageTone } from '../engine/assets';
import { layerBounds, unionBounds } from '../engine/scene';
import { rotatePoint } from '../engine/path';

export interface View { zoom: number; x: number; y: number }
export interface Guides { trim: boolean; fold: boolean; bleed: boolean; safe: boolean; ruler: boolean; snap: boolean }
export type Dialog = null | 'export' | 'preview' | 'case' | 'import' | 'paste-tracks' | 'about-case' | 'templates';
export interface Toast { id: string; kind: 'info' | 'error'; text: string }

interface State {
  project: Project; past: Project[]; future: Project[]; gesture: Project | null;
  surface: SurfaceId; selection: Partial<Record<SurfaceId, string[]>>; views: Partial<Record<SurfaceId, View>>;
  guides: Guides; crop: string | null; editing: string | null; eyedropper: ((hex: string) => void) | null;
  dialog: Dialog; toasts: Toast[]; saveState: 'idle' | 'pending' | 'saved' | 'error'; saveError: string;
  /** Changes when fonts or images finish loading, to redraw. */
  epoch: number; clipboard: Layer[]; fitRequest: number; fileDirty: boolean;
}

export const HISTORY = 200;
export const useStore = create<State>(() => ({
  project: newProject(), past: [], future: [], gesture: null,
  surface: 'front', selection: {}, views: {},
  guides: { trim: true, fold: true, bleed: true, safe: true, ruler: true, snap: true },
  crop: null, editing: null, eyedropper: null, dialog: null, toasts: [], saveState: 'idle', saveError: '',
  epoch: 0, clipboard: [], fitRequest: 0, fileDirty: false,
}));
const set = useStore.setState, get = useStore.getState;

// History

/** Closes a drag, slider or typing gesture as one undo step. */
export function endGesture() {
  const { gesture, project, past } = get();
  if (!gesture) return;
  set(gesture === project ? { gesture: null } : { gesture: null, past: [...past, gesture].slice(-HISTORY), future: [] });
}
export function cancelGesture() {
  const { gesture } = get();
  if (gesture) set({ project: gesture, gesture: null });
}
export function commit(next: Project | ((p: Project) => Project)) {
  if (!get().crop) endGesture();
  const { project, past, gesture } = get();
  const p = typeof next === 'function' ? next(project) : next;
  if (p === project) return;
  set(gesture ? { project: p, fileDirty: true } : { project: p, past: [...past, project].slice(-HISTORY), future: [], fileDirty: true });
}
/** Changes the project as part of an open gesture. */
export function live(recipe: (p: Project) => void) {
  const { project, gesture } = get();
  const next = produce(project, (d) => { recipe(d); });
  if (next !== project) set({ project: next, gesture: gesture ?? project, fileDirty: true });
}
export const edit = (recipe: (p: Project) => void) => commit((p) => produce(p, (d) => { recipe(d); }));

function settle(p: Project) {
  const { surface, selection } = get();
  const tabs = activeSurfaces(p);
  const kept = Object.fromEntries(Object.entries(selection).map(([k, ids]) => [k, ids!.filter((id) => findLayer(surfaceOf(p, k as SurfaceId).layers, id))]));
  set({ project: p, selection: kept, surface: tabs.includes(surface) ? surface : tabs[0], crop: null, editing: null, fileDirty: true });
}
export function undo() {
  endGesture();
  const { past, project, future } = get();
  if (!past.length) return;
  set({ past: past.slice(0, -1), future: [project, ...future] });
  settle(past[past.length - 1]);
}
export function redo() {
  endGesture();
  const { past, project, future } = get();
  if (!future.length) return;
  set({ past: [...past, project], future: future.slice(1) });
  settle(future[0]);
}
/** Replaces the document. History belongs to a document, so it starts again. */
export function openDocument(project: Project) {
  set({ project, past: [], future: [], gesture: null, selection: {}, views: {}, surface: activeSurfaces(project)[0], crop: null, editing: null, fileDirty: false, fitRequest: get().fitRequest + 1 });
}

// Messages

export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = uid();
  set({ toasts: [...get().toasts.filter((t) => t.text !== text), { id, kind, text }].slice(-4) });
  if (kind === 'info') setTimeout(() => dismiss(id), 6000);
}
export const dismiss = (id: string) => set({ toasts: get().toasts.filter((t) => t.id !== id) });
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const guard = (work: Promise<unknown>) => void work.catch((e) => { console.error(e); toast(errorText(e), 'error'); });

// Selection

export const currentLayers = (s = get()) => surfaceOf(s.project, s.surface).layers;
export const selectedIds = (s = get()) => s.selection[s.surface] ?? NONE;
const NONE: string[] = [];
export function selectedLayers(s = get()): Layer[] {
  const layers = currentLayers(s);
  return selectedIds(s).map((id) => findLayer(layers, id)).filter((l): l is Layer => !!l);
}
export function select(ids: string[], surface = get().surface) {
  const { crop, surface: now, editing } = get();
  if (crop && (!ids.includes(crop) || surface !== now)) endCrop(true);
  set({ selection: { ...get().selection, [surface]: ids }, surface, editing: editing && ids.includes(editing) ? editing : null });
}
export function showSurface(surface: SurfaceId) {
  if (surface === get().surface) return;
  if (get().crop) endCrop(true);
  endGesture();
  set({ surface, editing: null });
}

// Layers

/** Runs `change` on each layer with one of the ids, at any depth of the current surface. */
export function patchLayers(ids: string[], change: (l: Layer) => void, isLive = false) {
  const surface = get().surface;
  (isLive ? live : edit)((p) => {
    for (const l of walk(surfaceOf(p, surface).layers)) if (ids.includes(l.id)) change(l);
  });
}

export function addLayers(layers: Layer[], surface = get().surface) {
  edit((p) => { surfaceOf(p, surface).layers.push(...layers); });
  select(layers.map((l) => l.id), surface);
}

const copyLayer = (l: Layer): Layer => {
  const c = { ...structuredClone(l), id: uid() } as Layer;
  if (c.type === 'group') c.children = c.children.map(copyLayer);
  // Only the generated layer stays tied to its edge. A copy is ordinary text.
  if (c.type === 'text') delete c.edge;
  return c;
};

/** Removes layers from wherever they are and drops groups left empty. */
function removeFrom(layers: Layer[], ids: string[]): Layer[] {
  return layers.filter((l) => !ids.includes(l.id)).map((l) => (l.type === 'group' ? { ...l, children: removeFrom(l.children, ids) } : l))
    .filter((l) => l.type !== 'group' || l.children.length > 0);
}
const isLocked = (l: Layer): boolean => l.locked || (l.type === 'group' && l.children.some(isLocked));
/** Replaces the current surface's layers in one step. */
const setLayers = (make: (layers: Layer[]) => Layer[]) => {
  const surface = get().surface;
  commit((p) => ({ ...p, surfaces: p.surfaces.map((s) => (s.id === surface ? { ...s, layers: make(s.layers) } : s)) }));
};

export function deleteSelected() {
  const chosen = selectedLayers();
  const ids = chosen.filter((l) => !isLocked(l)).map((l) => l.id);
  if (ids.length < chosen.length) toast('Locked layers were not deleted. Unlock them first.');
  if (!ids.length) return;
  setLayers((layers) => removeFrom(layers, ids));
  select(chosen.map((l) => l.id).filter((id) => !ids.includes(id)));
}

const topSelected = () => {
  const ids = selectedIds();
  const chosen = selectedLayers();
  // A child whose group is also selected travels with the group.
  const nested = new Set(chosen.flatMap((l) => (l.type === 'group' ? [...walk(l.children)].map((c) => c.id) : [])));
  const order = [...walk(currentLayers())].map((l) => l.id);
  return chosen.filter((l) => ids.includes(l.id) && !nested.has(l.id)).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
};

export function duplicateSelected() {
  const copies = topSelected().map((l) => shiftLayer(copyLayer(l), 3, 3));
  if (copies.length) addLayers(copies.map((c) => ({ ...c, locked: false })));
}
export function copySelected(): boolean {
  const layers = topSelected();
  if (layers.length) set({ clipboard: structuredClone(layers) });
  return layers.length > 0;
}
export function pasteLayers() {
  const { clipboard, project, surface } = get();
  if (!clipboard.length) return;
  const g = getGeometry(project, surface);
  const ids = new Set([...walk(currentLayers())].map((l) => l.id));
  let copies = clipboard.map(copyLayer);
  const b = unionBounds(copies);
  if (clipboard.some((l) => ids.has(l.id))) copies = copies.map((l) => shiftLayer(l, 3, 3));
  else if (b.x > g.w || b.y > g.h || b.x + b.w < 0 || b.y + b.h < 0) copies = copies.map((l) => shiftLayer(l, g.w / 2 - b.x - b.w / 2, g.h / 2 - b.y - b.h / 2));
  addLayers(copies.map((c) => ({ ...c, clip: g.regions.some((r) => r.id === c.clip) ? c.clip : undefined })));
}

export function groupSelected() {
  const chosen = topSelected();
  if (chosen.length < 2) return;
  const ids = chosen.map((l) => l.id);
  const b = unionBounds(chosen);
  const group: GroupLayer = {
    id: uid(), name: 'Group', type: 'group', children: chosen, x: b.x, y: b.y, w: b.w, h: b.h, rot: 0, flipX: false, flipY: false,
    opacity: 1, blend: 'normal', visible: true, locked: false,
  };
  setLayers((layers) => {
    const at = layers.findIndex((l) => l.id === ids[ids.length - 1] || (l.type === 'group' && findLayer(l.children, ids[ids.length - 1])));
    const above = layers.slice(at + 1).filter((l) => !ids.includes(l.id)).length;
    const rest = removeFrom(layers, ids);
    rest.splice(Math.max(0, rest.length - above), 0, group);
    return rest;
  });
  select([group.id]);
}
export function ungroupSelected() {
  const groups = selectedLayers().filter((l) => l.type === 'group');
  if (!groups.length) return;
  const open = (layers: Layer[]): Layer[] => layers.flatMap((l) => (l.type !== 'group' ? [l] : groups.some((g) => g.id === l.id) ? l.children : [{ ...l, children: open(l.children) }]));
  setLayers(open);
  select(groups.flatMap((g) => g.children.map((c) => c.id)));
}

/** Moves a layer directly in front of (`above`) or behind another, into that layer's own stack. */
export function moveLayer(id: string, target: string, above: boolean) {
  const moving = findLayer(currentLayers(), id);
  if (!moving || id === target || (moving.type === 'group' && findLayer(moving.children, target))) return;
  const insert = (layers: Layer[]): Layer[] => layers.flatMap((l) => {
    const self = l.type === 'group' ? { ...l, children: insert(l.children) } : l;
    return l.id !== target ? [self] : above ? [self, moving] : [moving, self];
  });
  setLayers((layers) => insert(removeFrom(layers, [id])));
}
export function stepLayer(dir: 1 | -1, toEnd = false) {
  const ids = selectedIds();
  const step = (layers: Layer[]): Layer[] => {
    const out = layers.map((l) => (l.type === 'group' ? { ...l, children: step(l.children) } : l));
    if (toEnd) { const a = out.filter((l) => ids.includes(l.id)), b = out.filter((l) => !ids.includes(l.id)); return dir > 0 ? [...b, ...a] : [...a, ...b]; }
    for (let k = 0; k < out.length; k++) {
      const i = dir > 0 ? out.length - 1 - k : k, j = i + dir;
      if (ids.includes(out[i].id) && out[j] && !ids.includes(out[j].id)) [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  if (ids.length) setLayers(step);
}

/** In-place move for drafts inside `live` and `edit`. */
export function moveDraft(l: Layer, dx: number, dy: number) {
  l.x += dx; l.y += dy;
  if (l.type === 'group') l.children.forEach((c) => moveDraft(c, dx, dy));
}
export function rotateDraft(l: Layer, deg: number, cx: number, cy: number) {
  if (l.type === 'group') l.children.forEach((c) => rotateDraft(c, deg, cx, cy));
  const [x, y] = rotatePoint(l.x + l.w / 2, l.y + l.h / 2, cx, cy, deg);
  l.x = x - l.w / 2; l.y = y - l.h / 2;
  if (l.type === 'group') { const b = unionBounds(l.children); Object.assign(l, { x: b.x, y: b.y, w: b.w, h: b.h }); }
  else l.rot = normalAngle(l.rot + deg);
}
export const normalAngle = (a: number) => { const n = ((((a + 180) % 360) + 360) % 360) - 180; return Math.round(n * 100) / 100; };
/** Scales a layer and everything measured in it about a fixed point. */
export function scaleDraft(l: Layer, k: number, ox: number, oy: number) {
  l.x = ox + (l.x - ox) * k; l.y = oy + (l.y - oy) * k; l.w *= k; l.h *= k;
  if (l.outline) l.outline.width *= k;
  if (l.shadow) { l.shadow.dx *= k; l.shadow.dy *= k; l.shadow.blur *= k; }
  if (l.type === 'group') l.children.forEach((c) => scaleDraft(c, k, ox, oy));
  else if (l.type === 'text' || l.type === 'tracklist') l.size *= k;
  else if (l.type === 'rect') l.radius *= k;
}

export function nudge(dx: number, dy: number) {
  const ids = topSelected().filter((l) => !isLocked(l)).map((l) => l.id);
  if (ids.length) patchLayers(ids, (l) => moveDraft(l, dx, dy));
}

export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom';
/** Several layers align to each other. One layer aligns to `region`, or to the whole piece. */
export function align(mode: AlignMode, regionId?: string) {
  const layers = topSelected().filter((l) => !isLocked(l));
  if (!layers.length) return;
  const { project, surface } = get();
  const g = getGeometry(project, surface);
  const region = g.regions.find((r) => r.id === regionId);
  const box = region ?? (layers.length > 1 ? unionBounds(layers) : { x: 0, y: 0, w: g.w, h: g.h });
  edit((p) => {
    for (const { id } of layers) {
      const l = findLayer(surfaceOf(p, surface).layers, id)!;
      const b = layerBounds(l);
      if (mode === 'left') moveDraft(l, box.x - b.x, 0);
      else if (mode === 'hcenter') moveDraft(l, box.x + box.w / 2 - b.x - b.w / 2, 0);
      else if (mode === 'right') moveDraft(l, box.x + box.w - b.x - b.w, 0);
      else if (mode === 'top') moveDraft(l, 0, box.y - b.y);
      else if (mode === 'vcenter') moveDraft(l, 0, box.y + box.h / 2 - b.y - b.h / 2);
      else moveDraft(l, 0, box.y + box.h - b.y - b.h);
    }
  });
}
/** Equal gaps between neighbours. The outermost layers stay put. */
export function distribute(axis: 'x' | 'y') {
  const layers = topSelected().filter((l) => !isLocked(l));
  if (layers.length < 3) return;
  const size = axis === 'x' ? 'w' : 'h';
  const items = layers.map((l) => ({ id: l.id, b: layerBounds(l) })).sort((a, b) => a.b[axis] - b.b[axis]);
  const first = items[0].b, last = items[items.length - 1].b;
  const gap = (last[axis] + last[size] - first[axis] - items.reduce((s, i) => s + i.b[size], 0)) / (items.length - 1);
  const surface = get().surface;
  edit((p) => {
    let at = first[axis];
    for (const { id, b } of items) {
      const l = findLayer(surfaceOf(p, surface).layers, id)!;
      moveDraft(l, axis === 'x' ? at - b.x : 0, axis === 'y' ? at - b.y : 0);
      at += b[size] + gap;
    }
  });
}

/** White on a dark background picture, the usual near-black otherwise. */
export function inkOn(p: Project, surface: SurfaceId): string {
  const g = getGeometry(p, surface);
  const back = surfaceOf(p, surface).layers.filter((l): l is ImageLayer => l.type === 'image' && l.visible && l.w >= g.w * 0.9 && l.h >= g.h * 0.9).pop();
  return back && (imageTone(back) ?? 1) < 0.45 ? '#ffffff' : PLAIN_INK;
}
/** Gives text that still has the starting colour one that can be read on this piece. */
export const readable = <T extends Layer>(l: T, surface = get().surface): T =>
  ((l.type === 'text' || l.type === 'tracklist') && isPlain(l) ? { ...l, fill: solid(inkOn(get().project, surface)) } : l);
export const withUsualTexts = (p: Project) => usualTexts(p, inkOn(p, 'rear'));

// Images

/** The topmost empty picture frame, at a point if one is given. */
export function placeholderAt(layers: Layer[], at?: { x: number; y: number }): ShapeLayer | undefined {
  return [...walk(layers)].reverse().find((l): l is ShapeLayer => {
    if (l.type !== 'rect' || !l.placeholder || !l.visible || l.locked) return false;
    const b = layerBounds(l);
    return !at || (at.x >= b.x && at.x <= b.x + b.w && at.y >= b.y && at.y <= b.y + b.h);
  });
}
export function fillFrame(id: string, m: AssetMeta) {
  const swap = (layers: Layer[]): Layer[] => layers.map((l) => (l.type === 'group' ? { ...l, children: swap(l.children) } : l.id === id && l.type === 'rect' ? fillPlaceholder(l, m) : l));
  commit((p) => ({ ...p, assets: { ...p.assets, [m.sha]: p.assets[m.sha] ?? m }, surfaces: p.surfaces.map((s) => ({ ...s, layers: swap(s.layers) })) }));
}

/** The first picture on an empty piece fills it to the bleed. Later ones arrive at a workable size. */
export function placeImages(metas: AssetMeta[], at?: { x: number; y: number }, surface = get().surface) {
  // An empty picture frame takes the first picture.
  const frame = metas.length ? placeholderAt(surfaceOf(get().project, surface).layers, at) : undefined;
  if (frame) {
    fillFrame(frame.id, metas[0]);
    if (metas.length > 1) placeImages(metas.slice(1), at, surface); else select([frame.id], surface);
    return;
  }
  const { project } = get();
  const g = getGeometry(project, surface);
  const hasArt = surfaceOf(project, surface).layers.some((l) => !isGeneratedText(l));
  const layers = metas.map((m, i) => {
    if (!hasArt && i === 0 && m.mime !== 'image/svg+xml' && m.width / m.height > 0.4 && m.width / m.height < 2.6) {
      const r = surface === 'booklet-outside' || surface === 'booklet-inside' ? regionWithBleed(g, g.regions.find((q) => at && at.x < q.x + q.w) ?? g.regions[1]) : bleedRect(g);
      return newImage(m, r.x, r.y, r.w, r.h);
    }
    const k = (Math.min(g.w, g.h) * 0.45) / Math.max(m.width, m.height);
    const w = m.width * k, h = m.height * k;
    const cx = (at?.x ?? g.w / 2) + i * 4, cy = (at?.y ?? g.h / 2) + i * 4;
    return newImage(m, cx - w / 2, cy - h / 2, w, h);
  });
  edit((p) => {
    for (const m of metas) p.assets[m.sha] ??= m;
    const stack = surfaceOf(p, surface).layers;
    // A background goes behind the edge text that is already there.
    layers.forEach((l, i) => { if (!hasArt && i === 0) stack.unshift(l); else stack.push(l); });
    if (!hasArt && inkOn(p, surface) !== PLAIN_INK) for (const l of stack) if ((l.type === 'text' || l.type === 'tracklist') && isGeneratedText(l) && isPlain(l)) l.fill = solid(inkOn(p, surface));
  });
  select(layers.map((l) => l.id), surface);
}

export function replaceImage(id: string, m: AssetMeta, keepFrame: boolean) {
  edit((p) => {
    p.assets[m.sha] ??= m;
    for (const s of p.surfaces) for (const l of walk(s.layers)) {
      if (l.id !== id || l.type !== 'image') continue;
      l.asset = m.sha;
      if (keepFrame) continue;
      const cx = l.x + l.w / 2, cy = l.y + l.h / 2, k = Math.sqrt((l.w * l.h) / (m.width * m.height));
      l.w = m.width * k; l.h = m.height * k; l.x = cx - l.w / 2; l.y = cy - l.h / 2;
      l.crop = { fx: 0.5, fy: 0.5, zoom: 1 };
    }
  });
}

export function startCrop(id: string) {
  const l = findLayer(currentLayers(), id);
  if (l?.type !== 'image' || l.locked) return;
  endGesture();
  select([id]);
  // Everything done while cropping is one undo step, and Cancel returns here.
  set({ crop: id, gesture: get().project });
}
export function endCrop(keep: boolean) {
  if (!get().crop) return;
  set({ crop: null });
  if (keep) endGesture(); else cancelGesture();
}
export const patchCrop = (change: (l: ImageLayer) => void) => {
  const id = get().crop ?? selectedIds()[0];
  patchLayers([id], (l) => { if (l.type === 'image') change(l); }, true);
};

// Project settings

export const applyCase = (profile: CaseProfile, rear?: string) => { commit((p) => changeCase(p, profile, rear)); settle(get().project); };
export const applyFrontMode = (m: Project['frontMode']) => {
  commit((p) => setFrontMode(p, m));
  settle(get().project);
  if (m === 'booklet' && get().surface === 'rear') showSurface('booklet-outside');
};
export const togglePiece = (key: 'useObi' | 'useDisc', on: boolean) => { edit((p) => { p[key] = on; }); settle(get().project); };
export type { Geometry };
export { isLocked, topSelected };
