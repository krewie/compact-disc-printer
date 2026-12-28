import { addAsset, IMAGE_TYPES } from '../engine/assets';
import { onFontsChanged, readFontInfo, registerFont } from '../engine/fonts';
import { sha256 } from '../engine/assets';
import { autosave, OtherTabError, restoreAutosave } from '../io/autosave';
import { EXTENSION, packProject, unpackProject } from '../io/archive';
import type { AssetMeta } from '../model/types';
import { edit, endGesture, errorText, openDocument, placeImages, toast, useStore } from './store';

const get = useStore.getState, set = useStore.setState;

export const isImage = (f: File) => IMAGE_TYPES.includes(f.type) || /\.(jpe?g|png|webp|svg)$/i.test(f.name);
export const isFont = (f: File) => /\.(ttf|otf)$/i.test(f.name);
export const isProjectFile = (f: File) => f.name.toLowerCase().endsWith(EXTENSION);

export async function readImages(files: File[], library = false): Promise<AssetMeta[]> {
  const out: AssetMeta[] = [];
  for (const f of files) {
    try {
      const { meta, notes } = await addAsset(f, f.name || 'Pasted image', library);
      notes.forEach((n) => toast(n));
      out.push(meta);
    } catch (e) { toast(errorText(e), 'error'); }
  }
  return out;
}
export async function importImages(files: File[], at?: { x: number; y: number }) {
  const metas = await readImages(files);
  if (metas.length) placeImages(metas, at);
}
export async function importToLibrary(files: File[]) {
  const metas = await readImages(files, true);
  if (metas.length) edit((p) => { for (const m of metas) p.assets[m.sha] = { ...(p.assets[m.sha] ?? m), library: true }; });
}

export async function importFonts(files: File[]) {
  for (const f of files) {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const info = readFontInfo(bytes);
      const sha = await sha256(bytes);
      registerFont({ ...info, sha }, bytes);
      edit((p) => {
        // Adding a missing font again relinks it, even if the file differs slightly.
        p.fonts = p.fonts.filter((x) => x.sha !== sha && !(x.family === info.family && x.weight === info.weight && x.italic === info.italic));
        p.fonts.push({ ...info, sha, fileName: f.name });
      });
      toast(info.embeddable ? `Added ${info.family}.` : `Added ${info.family}. Its license does not allow sharing the file, so other computers will need their own copy.`);
    } catch (e) { toast(`${f.name}: ${errorText(e)}`, 'error'); }
  }
}

export function download(data: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export const fileName = (suffix: string) => `${(get().project.name || 'CD').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 80)}${suffix}`;

interface Handle { createWritable(): Promise<{ write(d: BufferSource): Promise<void>; close(): Promise<void> }>; name: string }
type Picker = (o: object) => Promise<Handle>;
let handle: { project: string; file: Handle } | null = null;

/** Chrome and Edge write to the chosen file. Firefox downloads a copy each time. */
export async function saveFile(saveAs = false) {
  endGesture();
  const { project } = get();
  const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
  let target = !saveAs && handle?.project === project.id ? handle.file : null;
  if (!target && picker) {
    // The picker must open before any slow work, or the browser no longer counts it as a click.
    try { target = await picker.call(window, { suggestedName: fileName(EXTENSION), types: [{ description: 'CD packaging project', accept: { 'application/octet-stream': [EXTENSION] } }] }); }
    catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
  }
  const data = await packProject(project);
  if (target) {
    const w = await target.createWritable();
    await w.write(data as BufferSource);
    await w.close();
    handle = { project: project.id, file: target };
    toast(`Saved ${target.name}.`);
  } else {
    download(data, fileName(EXTENSION), 'application/octet-stream');
    toast('Saved a copy to your downloads.');
  }
  if (get().project === project) set({ fileDirty: false });
}

export async function openFile(f: File) {
  const project = await unpackProject(new Uint8Array(await f.arrayBuffer()));
  handle = null;
  openDocument(project);
  toast(`Opened ${f.name}.`);
}

/** Restores the last session, then saves shortly after each change. */
export async function startAutosave() {
  onFontsChanged(() => set({ epoch: get().epoch + 1 }));
  try {
    const p = await restoreAutosave();
    if (p) openDocument(p);
  } catch (e) { toast(`The last session could not be restored. ${errorText(e)}`, 'error'); }
  let timer: ReturnType<typeof setTimeout> | undefined, running = false, off = false;
  const run = async () => {
    timer = undefined;
    if (running || get().gesture) { timer = setTimeout(run, 500); return; }
    running = true;
    const { project } = get();
    try {
      await autosave(project);
      if (get().project === project) set({ saveState: 'saved', saveError: '' });
    } catch (e) {
      if (e instanceof OtherTabError) off = true;
      if (get().saveError !== errorText(e)) toast(errorText(e), 'error');
      set({ saveState: 'error', saveError: errorText(e) });
    } finally { running = false; }
  };
  useStore.subscribe((s, old) => {
    if (s.project === old.project || off) return;
    if (s.saveState !== 'pending') set({ saveState: 'pending' });
    clearTimeout(timer);
    timer = setTimeout(run, 700);
  });
  window.addEventListener('beforeunload', (e) => { if (get().saveState === 'pending' || (get().saveState === 'error' && get().fileDirty)) e.preventDefault(); });
}
