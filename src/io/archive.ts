import { strFromU8, strToU8, unzip, zip, type Zippable } from 'fflate';
import { assetBlob, loadAsset, sha256 } from '../engine/assets';
import { fontBytes, registerFont } from '../engine/fonts';
import { walk } from '../model/factory';
import type { Project } from '../model/types';
import { sanitizeSvg } from './svg';
import { validateProject } from './validate';

export const EXTENSION = '.cdpack';
const MAX_TOTAL = 1.5 * 1024 ** 3, MAX_FILES = 5000, MAX_MANIFEST = 50 * 1024 ** 2;

/** Drops assets that no layer uses, except those kept in the artwork library. */
export function withoutUnusedAssets(p: Project): Project {
  const used = new Set(p.surfaces.flatMap((s) => [...walk(s.layers)]).flatMap((l) => (l.type === 'image' ? [l.asset] : [])));
  return { ...p, assets: Object.fromEntries(Object.entries(p.assets).filter(([k, a]) => a.library || used.has(k))) };
}

export async function packProject(project: Project): Promise<Uint8Array> {
  const p = withoutUnusedAssets(project);
  const files: Zippable = { 'manifest.json': [strToU8(JSON.stringify({ app: 'compact-disc-printer', project: p }, null, 1)), { level: 6 }] };
  for (const a of Object.values(p.assets)) {
    const blob = assetBlob(a.sha);
    if (!blob) throw new Error(`The image ${a.name} is missing, so the project was not saved. Replace or delete it, then save again.`);
    files[`assets/${a.sha}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  }
  for (const f of p.fonts) {
    const bytes = fontBytes(f.sha);
    if (f.embeddable && bytes) files[`fonts/${f.sha}`] = [bytes, { level: 6 }];
  }
  return new Promise((ok, no) => zip(files, (e, d) => (e ? no(e) : ok(d))));
}

/** Reads and checks everything before returning, so a bad file never disturbs the open project. */
export async function unpackProject(data: Uint8Array): Promise<Project> {
  let total = 0, count = 0, problem = '';
  const files = await new Promise<Record<string, Uint8Array>>((ok, no) => unzip(data, {
    filter: (f) => {
      total += f.originalSize; count++;
      if (total > MAX_TOTAL || count > MAX_FILES || (f.name === 'manifest.json' && f.originalSize > MAX_MANIFEST)) problem = 'This project is too large to open safely.';
      return !problem && /^(manifest\.json|(assets|fonts)\/[0-9a-f]{64})$/.test(f.name);
    },
  }, (e, d) => (e ? no(new Error('This is not a project file, or the file is damaged.')) : ok(d))));
  if (problem) throw new Error(problem);
  if (!files['manifest.json']) throw new Error('This is not a project file, or the file is damaged.');
  let manifest: { project?: unknown };
  try { manifest = JSON.parse(strFromU8(files['manifest.json'])); } catch { throw new Error('The project file is damaged: its contents list cannot be read.'); }
  const p = validateProject(manifest?.project);
  for (const a of Object.values(p.assets)) {
    const bytes = files[`assets/${a.sha}`];
    if (!bytes || (await sha256(bytes)) !== a.sha) throw new Error(`The project file is damaged: the image ${a.name} is missing or changed.`);
    if (a.mime === 'image/svg+xml' && sanitizeSvg(strFromU8(bytes)).removed.length) throw new Error(`The image ${a.name} contains unsafe content, so the project was not opened.`);
    const { width, height } = await loadAsset(a.sha, a.mime, bytes, a.name);
    a.width = width; a.height = height;
  }
  for (const f of p.fonts) { const bytes = files[`fonts/${f.sha}`]; if (bytes) registerFont(f, bytes); }
  return p;
}
