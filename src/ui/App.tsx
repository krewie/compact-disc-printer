import { useEffect, useMemo, useState } from 'react';
import { collectDrop, isAudio } from '../io/importAudio';
import { normalizeEan } from '../engine/ean13';
import { checkProject, effectivePpi } from '../model/checks';
import { isGeneratedText, newBarcode, newLinkedText, newProject, newShape, newText, newTracklist, surfaceOf } from '../model/factory';
import { getGeometry } from '../model/geometry';
import type { Layer } from '../model/types';
import { demoProject } from '../state/demo';
import { importFonts, importImages, isFont, isImage, isProjectFile, openFile, saveFile } from '../state/files';
import {
  addLayers, copySelected, currentLayers, deleteSelected, duplicateSelected, endCrop, endGesture, groupSelected, guard, live, nudge,
  openDocument, pasteLayers, placeImages, redo, select, selectedLayers, showSurface, stepLayer, undo, ungroupSelected, useStore, type Guides, readable, toast } from '../state/store';
import { FileButton, Icon, IconButton, Modal, Toasts } from './controls';
import { CaseDialog, ExportDialog, PreviewDialog } from './Dialogs';
import { importTracks, ImportDialog, PasteTracksDialog } from './ImportDialog';
import { LeftPanel } from './LeftPanel';
import { RightPanel } from './RightPanel';
import { TemplatesDialog } from './TemplatesDialog';
import { clientToMm, CSS_MM, Stage, viewCentre, zoomFit, zoomTo } from './Stage';

const set = useStore.setState, get = useStore.getState;
const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=color]),textarea,select');

function add(make: (x: number, y: number, w: number, h: number) => Layer, w: number, h: number) {
  const g = getGeometry(get().project, get().surface), c = viewCentre();
  const x = Math.min(g.w, Math.max(0, c.x)), y = Math.min(g.h, Math.max(0, c.y));
  addLayers([readable(make(x - w / 2, y - h / 2, w, h))]);
}

function addTracklist() {
  const s = get(), old = surfaceOf(s.project, s.surface).layers.find((l) => l.type === 'tracklist');
  // New projects have one on the back. A second would lie on top of it.
  if (old && s.surface === 'rear') { select([old.id]); toast(s.project.album.tracks.length ? 'The back already has a tracklist. It is selected now.' : 'The back already has a tracklist. It fills in when you add tracks in the Album panel.'); return; }
  add(newTracklist, Math.min(110, getGeometry(s.project, s.surface).w - 10), 70);
}

function AddBar() {
  const surface = useStore((s) => s.surface);
  return (
    <div className="addbar" role="toolbar" aria-label="Add">
      <FileButton className="tool" multiple accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg" onFiles={(f) => guard(importImages(f))}><Icon name="image" />Picture</FileButton>
      <button className="tool" onClick={() => { add((x, y, w, h) => newText(x, y, w, h), 60, 10); set({ editing: get().selection[surface]![0] }); }}><Icon name="text" />Text</button>
      <button className="tool" onClick={() => add((x, y, w, h) => newLinkedText('title', x, y, w, h, { name: 'Album title', size: 20, font: { family: 'Inter', weight: 700, italic: false } }), 80, 12)}><Icon name="text" />Album title</button>
      <button className="tool" onClick={addTracklist}><Icon name="tracks" />Tracklist</button>
      <button className="tool" onClick={() => add((x, y, w, h) => newShape('rect', x, y, w, h), 40, 30)}><Icon name="rect" />Rectangle</button>
      <button className="tool" onClick={() => add((x, y, w, h) => newShape('ellipse', x, y, w, h), 30, 30)}><Icon name="ellipse" />Ellipse</button>
      <button className="tool" onClick={() => add((x, y, w) => newShape('line', x, y, w, 1), 50, 1)}><Icon name="line" />Line</button>
      <BarcodeButton />
    </div>
  );
}

function BarcodeButton() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const r = normalizeEan(text);
  const run = () => { if (!('digits' in r)) return; add((x, y) => newBarcode(r.digits, x, y), 37.29, 25.93); setOpen(false); setText(''); };
  return <><button className="tool" onClick={() => setOpen(true)}><Icon name="barcode" />Barcode</button>
    {open && <Modal title="Add a barcode" onClose={() => setOpen(false)} footer={<button className="primary" disabled={!('digits' in r)} onClick={run}>Add</button>}>
      <label className="field"><span>Digits</span><input autoFocus inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') run(); }} /></label>
      <p className={'error' in r && text ? 'severe' : 'hint'}>{'digits' in r ? `EAN-13: ${r.digits}` : text ? r.error : 'Enter your EAN-13 number. With 12 digits, the check digit is worked out for you.'}</p>
    </Modal>}</>;
}

function TopBar() {
  const s = useStore();
  const [fresh, setFresh] = useState(false);
  const save = { idle: '', pending: 'Saving…', saved: 'Autosaved', error: 'Not autosaved' }[s.saveState];
  const start = (p: ReturnType<typeof newProject>) => { openDocument(p); setFresh(false); };
  return (
    <header className="topbar">
      <button onClick={() => setFresh(true)}>New</button>
      <FileButton accept=".cdpack" onFiles={(f) => guard(openFile(f[0]))}>Open…</FileButton>
      <button onClick={() => guard(saveFile())} title="Ctrl+S">Save</button>
      <button onClick={() => guard(saveFile(true))} title="Ctrl+Shift+S">Save as…</button>
      <IconButton name="undo" label="Undo (Ctrl+Z)" disabled={!s.past.length && !s.gesture} onClick={undo} />
      <IconButton name="redo" label="Redo (Ctrl+Y)" disabled={!s.future.length} onClick={redo} />
      <input className="title" aria-label="Project name" value={s.project.name} onChange={(e) => live((p) => { p.name = e.target.value; })} onBlur={endGesture} />
      <span className={`save ${s.saveState}`} title={s.saveError || 'Kept in this browser. Use Save for a file you can move or back up.'}>{save}</span>
      <button onClick={() => set({ dialog: 'case' })}>Case: {s.project.profile.name}</button>
      <button onClick={() => { endGesture(); set({ dialog: 'templates' }); }}>Templates</button>
      <button onClick={() => { endGesture(); set({ dialog: 'preview' }); }}>Preview</button>
      <button className="primary" onClick={() => { endGesture(); set({ dialog: 'export' }); }}>Export</button>
      {fresh && <Modal title="New project" onClose={() => setFresh(false)} footer={<><button onClick={() => setFresh(false)}>Cancel</button><button onClick={() => guard(demoProject().then(start))}>Open the example</button><button className="primary" onClick={() => start(newProject())}>Start empty</button></>}>
        <p>{s.fileDirty ? 'This closes the current project. Save it to a file first if you want to keep it.' : 'This closes the current project.'}</p>
      </Modal>}
    </header>
  );
}

function StatusBar() {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const g = getGeometry(s.project, s.surface);
  const issues = useMemo(() => checkProject(s.project), [s.project, s.epoch]);
  const zoom = s.views[s.surface]?.zoom ?? CSS_MM;
  const chosen = selectedLayers(s);
  const ppi = chosen.length === 1 && chosen[0].type === 'image' ? effectivePpi(chosen[0], s.project) : null;
  const toggle = (k: keyof Guides) => set({ guides: { ...s.guides, [k]: !s.guides[k] } });
  const names: [keyof Guides, string][] = [['trim', 'Cut'], ['fold', 'Fold'], ['bleed', 'Bleed'], ['safe', 'Safe area'], ['ruler', 'Rulers'], ['snap', 'Snap']];
  const severe = issues.some((i) => i.level === 'severe');
  return (
    <footer className="status">
      <span data-testid="dimensions">{g.name}: {+g.w.toFixed(2)} × {+g.h.toFixed(2)} mm</span>
      {ppi !== null && <span data-testid="ppi" className={ppi < 149.5 ? 'severe' : ppi < 299.5 ? 'warn' : ''}>{Math.round(ppi)} ppi</span>}
      <span className="guides" role="group" aria-label="Guides">{names.map(([k, n]) => <button key={k} className={`guide ${k}`} aria-pressed={s.guides[k]} onClick={() => toggle(k)}>{n}</button>)}</span>
      <span className="space" />
      <span className="issues">
        <button aria-expanded={open} className={severe ? 'severe' : issues.length ? 'warn' : ''} onClick={() => setOpen(!open)}>{issues.length ? `${issues.length} to check` : 'No problems found'}</button>
        {open && issues.length > 0 && <ul>{issues.map((i, k) => <li key={k}><button className={i.level} disabled={!i.surface} onClick={() => { if (i.surface) { showSurface(i.surface); select([i.layer!], i.surface); } setOpen(false); }}>{i.surface && <b>{getGeometry(s.project, i.surface).name}. </b>}{i.text}</button></li>)}</ul>}
      </span>
      <span className="zoom">
        <button aria-label="Zoom out" onClick={() => zoomTo(zoom / 1.25)}>−</button>
        <select aria-label="Zoom" value="" onChange={(e) => { if (e.target.value === 'fit') zoomFit(); else zoomTo((+e.target.value / 100) * CSS_MM); }}>
          <option value="" hidden>{Math.round((zoom / CSS_MM) * 100)}%</option><option value="fit">Fit to window</option>{[25, 50, 100, 200, 400, 800].map((z) => <option key={z} value={z}>{z}%</option>)}
        </select>
        <button aria-label="Zoom in" onClick={() => zoomTo(zoom * 1.25)}>+</button>
        <button onClick={zoomFit}>Fit</button>
      </span>
    </footer>
  );
}

function useShortcuts() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 's') { e.preventDefault(); if (!get().dialog) guard(saveFile(e.shiftKey)); return; }
      if (typing(e.target) || document.querySelector('dialog[open]')) return;
      const run = (f: () => void) => { e.preventDefault(); f(); };
      if (mod && k === 'z') run(e.shiftKey ? redo : undo);
      else if (mod && k === 'y') run(redo);
      else if (mod && k === 'd') run(duplicateSelected);
      else if (mod && k === 'g') run(e.shiftKey ? ungroupSelected : groupSelected);
      else if (mod && k === 'a') run(() => select(currentLayers().filter((l) => !l.locked && l.visible).map((l) => l.id)));
      else if (mod && k === '0') run(zoomFit);
      else if (mod && e.key === ']') run(() => stepLayer(1));
      else if (mod && e.key === '[') run(() => stepLayer(-1));
      else if (get().crop && (k === 'enter' || k === 'escape')) run(() => endCrop(k === 'enter'));
      else if (k === 'escape') { if (get().eyedropper) set({ eyedropper: null }); else select([]); }
      else if (k === 'delete' || k === 'backspace') run(() => { if (get().crop) endCrop(true); deleteSelected(); });
      else if (e.key.startsWith('Arrow') && !mod && !(e.target as HTMLElement).matches?.('input')) {
        const n = e.shiftKey ? 1 : 0.1;
        run(() => nudge(k === 'arrowleft' ? -n : k === 'arrowright' ? n : 0, k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0));
      }
    };
    const blocked = (e: Event) => typing(e.target) || !!document.querySelector('dialog[open]');
    const copy = (e: ClipboardEvent) => {
      if (blocked(e) || String(getSelection())) return;
      // Taking over the system clipboard stops an older copied picture from winning on paste.
      if (copySelected()) { e.preventDefault(); e.clipboardData?.setData('text/plain', 'Compact Disc Printer layers'); if (e.type === 'cut') deleteSelected(); }
    };
    const paste = (e: ClipboardEvent) => {
      if (blocked(e)) return;
      const files = [...(e.clipboardData?.files ?? [])].filter(isImage);
      e.preventDefault();
      if (files.length) guard(importImages(files)); else pasteLayers();
    };
    window.addEventListener('keydown', key); window.addEventListener('copy', copy); window.addEventListener('cut', copy); window.addEventListener('paste', paste);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('copy', copy); window.removeEventListener('cut', copy); window.removeEventListener('paste', paste); };
  }, []);
}

export function App() {
  const { dialog, eyedropper, project, surface } = useStore();
  const [over, setOver] = useState(false);
  useShortcuts();
  useEffect(() => { document.title = `${project.name} – Compact Disc Printer`; }, [project.name]);
  const ours = (e: React.DragEvent) => e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('application/x-asset');
  const drop = (e: React.DragEvent) => {
    if (!ours(e)) return;
    e.preventDefault();
    setOver(false);
    const at = clientToMm(e.clientX, e.clientY);
    const asset = get().project.assets[e.dataTransfer.getData('application/x-asset')];
    if (asset) { placeImages([asset], at); return; }
    guard(collectDrop(e.dataTransfer).then(async (files) => {
      const pack = files.find(isProjectFile);
      if (pack) return openFile(pack);
      const audio = files.filter(isAudio), fonts = files.filter(isFont);
      if (fonts.length) await importFonts(fonts);
      if (audio.length) importTracks(audio);
      else {
        const images = files.filter(isImage);
        if (images.length) await importImages(images, at);
        else if (!fonts.length) throw new Error('These files cannot be used. Drop JPEG, PNG, WebP or SVG pictures, FLAC or MP3 files, fonts, or a saved project.');
      }
    }));
  };
  const empty = !Object.keys(project.assets).length && project.surfaces.every((s) => s.layers.every(isGeneratedText));
  return (
    <div className="app" onDragOver={(e) => { if (ours(e)) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }} onDrop={drop}>
      <TopBar />
      <LeftPanel />
      <main>
        <AddBar />
        <div className={`stage-wrap${over ? ' over' : ''}`}>
          <Stage key="stage" />
          {empty && surface !== 'rear' && <div className="welcome"><p><b>Drop a picture or an album folder here.</b></p><p>Or <button className="link" onClick={() => set({ dialog: 'templates' })}>start from a template</button>, or <button className="link" onClick={() => guard(demoProject().then(openDocument))}>open the example project</button>.</p></div>}
          {eyedropper && <div className="tip">Click a colour on the canvas. Press Esc to stop.</div>}
        </div>
      </main>
      <RightPanel />
      <StatusBar />
      <Toasts />
      {dialog === 'export' && <ExportDialog />}
      {dialog === 'preview' && <PreviewDialog />}
      {dialog === 'case' && <CaseDialog />}
      {dialog === 'templates' && <TemplatesDialog />}
      {dialog === 'import' && <ImportDialog />}
      {dialog === 'paste-tracks' && <PasteTracksDialog />}
    </div>
  );
}
