import { openDB, type IDBPDatabase } from 'idb';
import { assetBlob, loadAsset } from '../engine/assets';
import { fontBytes, registerFont } from '../engine/fonts';
import { uid } from '../model/album';
import type { Project } from '../model/types';
import { withoutUnusedAssets } from './archive';
import { validateProject } from './validate';

const session = uid();
let lastSeen: string | null = null;
let db: Promise<IDBPDatabase> | null = null;
const open = () => (db ??= openDB('compact-disc-printer', 1, {
  upgrade(d) { d.createObjectStore('project'); d.createObjectStore('files'); },
}));
interface Saved { project: Project; session: string; at: number }

export class OtherTabError extends Error {}

/** One transaction, so a failure of any kind leaves the previous save complete. */
export async function autosave(project: Project): Promise<void> {
  const p = withoutUnusedAssets(project);
  const files = new Map<string, Uint8Array>();
  const d = await open();
  const known = new Set((await d.getAllKeys('files')).map(String));
  for (const sha of Object.keys(p.assets)) {
    const blob = assetBlob(sha);
    if (blob && !known.has(sha)) files.set(sha, new Uint8Array(await blob.arrayBuffer()));
  }
  // Fonts stay on this device, so the redistribution limit on archives does not apply here.
  for (const f of p.fonts) { const b = fontBytes(f.sha); if (b && !known.has(f.sha)) files.set(f.sha, b); }
  const tx = d.transaction(['project', 'files'], 'readwrite');
  tx.done.catch(() => {});
  try {
    const current = (await tx.objectStore('project').get('current')) as Saved | undefined;
    if (current && current.session !== session && current.session !== lastSeen) {
      throw new OtherTabError('This app is open in another tab, which saved more recently. Autosave is off here. Save to a file to keep this work.');
    }
    const store = tx.objectStore('files');
    for (const [k, v] of files) await store.put(v, k);
    await tx.objectStore('project').put({ project: p, session, at: Date.now() } satisfies Saved, 'current');
    const keep = new Set([...Object.keys(p.assets), ...p.fonts.map((f) => f.sha)]);
    for (const k of known) if (!keep.has(k)) await store.delete(k);
    await tx.done;
  } catch (e) {
    try { tx.abort(); } catch { /* already aborted */ }
    if (e instanceof DOMException && e.name === 'QuotaExceededError') {
      throw new Error('This browser is out of storage, so autosave stopped. Your last autosave is intact. Save to a file now.');
    }
    throw e;
  }
}

export async function restoreAutosave(): Promise<Project | null> {
  const d = await open();
  const saved = (await d.get('project', 'current')) as Saved | undefined;
  if (!saved) return null;
  lastSeen = saved.session;
  const p = validateProject(saved.project);
  for (const a of Object.values(p.assets)) {
    const b = (await d.get('files', a.sha)) as Uint8Array | undefined;
    if (b) await loadAsset(a.sha, a.mime, b, a.name).catch(() => {});
  }
  for (const f of p.fonts) { const b = (await d.get('files', f.sha)) as Uint8Array | undefined; if (b) registerFont(f, b); }
  return p;
}
