import { fontsSettled } from '../engine/fonts';
import { layoutOf } from '../engine/scene';
import { walk } from '../model/factory';
import { buildTemplate, withSamples, type Template } from '../model/templates';
import type { Album, AssetMeta, Layer, Project, SurfaceId, TextLayer, TracklistLayer } from '../model/types';
import { activeSurfaces } from '../model/geometry';
import { commit, showSurface, useStore } from './store';

const MIN = 4;
/** Shrinks type until the words fit the frame. Returns the size, or null while the font is loading. */
export function fittingSize(l: TextLayer | TracklistLayer, album: Album): number | null {
  let size = l.size;
  for (;;) {
    const t = layoutOf({ ...l, size }, album)!;
    if (t.pending) return null;
    // A spine has room for one line only.
    const wrapped = l.type === 'text' && !!l.edge && t.lines > 1 && !l.text.includes('\n');
    if (!(t.overflow || wrapped) || size <= MIN) return size;
    size = Math.max(MIN, Math.round(size * 0.94 * 10) / 10);
  }
}
export async function fitText(layers: Layer[], album: Album) {
  const text = [...walk(layers)].filter((l): l is TextLayer | TracklistLayer => l.type === 'text' || l.type === 'tracklist');
  for (let i = 0; i < 5; i++) {
    let waiting = false;
    for (const l of text) { const n = fittingSize(l, album); if (n === null) waiting = true; else l.size = n; }
    if (!waiting) return;
    await fontsSettled();
  }
}

export type Pieces = Partial<Record<SurfaceId, Layer[]>>;
export async function makeTemplate(t: Template, p: Project, picture: AssetMeta | null): Promise<Pieces> {
  const album = withSamples(p.album, t.sample), pieces = buildTemplate(t, p, p.album, picture);
  await Promise.all(Object.values(pieces).map((l) => fitText(l, album)));
  return pieces;
}
export const withPieces = (p: Project, pieces: Pieces, skip: SurfaceId[] = []): Project =>
  ({ ...p, surfaces: p.surfaces.map((s) => (pieces[s.id] && !skip.includes(s.id) ? { ...s, layers: pieces[s.id]! } : s)) });

/** One undo step. `words` are album details to fill in along with it. */
export function applyPieces(pieces: Pieces, skip: SurfaceId[], words: Partial<Album> = {}) {
  commit((p) => { const q = withPieces(p, pieces, skip); return { ...q, album: { ...q.album, ...words } }; });
  useStore.setState({ selection: {} });
  showSurface(activeSurfaces(useStore.getState().project)[0]);
}
