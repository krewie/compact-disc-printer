import { useState } from 'react';
import { create } from 'zustand';
import { thumbnail } from '../engine/assets';
import { isAudio, readAudio, type AudioImport } from '../io/importAudio';
import { formatDuration, mergeTracks, parseTracklist } from '../model/album';
import { newTracklist, surfaceOf, walk } from '../model/factory';
import { getGeometry } from '../model/geometry';
import type { Album } from '../model/types';
import { edit, guard, placeImages, showSurface, toast, useStore } from '../state/store';
import { Check, Modal } from './controls';

const useImport = create<{ result: AudioImport | null; progress: string }>(() => ({ result: null, progress: '' }));

export function importTracks(files: File[]) {
  const audio = files.filter(isAudio);
  if (!audio.length) { toast('No FLAC or MP3 files were found there.', 'error'); return; }
  useImport.setState({ result: null, progress: 'Reading tags…' });
  useStore.setState({ dialog: 'import' });
  guard(readAudio(audio, (n, of) => useImport.setState({ progress: `Reading ${n + 1} of ${of}…` })).then((result) => useImport.setState({ result })).catch((e) => { useStore.setState({ dialog: null }); throw e; }));
}

export function ImportDialog() {
  const { result, progress } = useImport();
  const album = useStore((s) => s.project.album);
  const [replace, setReplace] = useState(false);
  const [cover, setCover] = useState<string | null>(null);
  const [addList, setAddList] = useState(true);
  const close = () => useStore.setState({ dialog: null });
  const hasList = useStore((s) => [...walk(surfaceOf(s.project, 'rear').layers)].some((l) => l.type === 'tracklist'));
  if (!result) return <Modal title="Import album" onClose={close}><p>{progress}</p></Modal>;
  const edited = album.tracks.some((t) => t.edited);
  const run = () => {
    edit((p) => {
      p.album.tracks = mergeTracks(p.album.tracks, result.tracks, replace);
      for (const [k, v] of Object.entries(result.album) as [keyof Omit<Album, 'tracks'>, string | undefined][]) if (v && (!p.album[k] || replace)) p.album[k] = v;
      if (p.name === 'Untitled album' && p.album.title) p.name = p.album.title;
      for (const c of result.covers) p.assets[c.sha] ??= c;
      if (addList && !hasList) {
        const r = getGeometry(p, 'rear').regions.find((q) => q.id === 'panel')!;
        surfaceOf(p, 'rear').layers.push(newTracklist(r.x + 8, r.y + 8, r.w - 16, r.h - 40));
      }
    });
    const chosen = result.covers.find((c) => c.sha === cover);
    if (chosen) {
      const front = useStore.getState().project.frontMode === 'booklet' ? 'booklet-outside' : 'front';
      showSurface(front);
      placeImages([chosen], undefined, front);
    }
    close();
  };
  return (
    <Modal title="Import album" wide onClose={close} footer={<><button onClick={close}>Cancel</button><button className="primary" disabled={!result.tracks.length} onClick={run}>Import {result.tracks.length} {result.tracks.length === 1 ? 'track' : 'tracks'}</button></>}>
      <p><b>{result.album.title ?? 'Unknown album'}</b>{result.album.artist && ` by ${result.album.artist}`}{result.album.year && `, ${result.album.year}`}</p>
      {result.problems.length > 0 && <ul className="problems" aria-label="Problems">{result.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      <table><tbody>{result.tracks.map((t) => <tr key={t.id}><td>{t.disc}.{t.number ?? '–'}</td><td>{t.title}</td><td>{t.artist}</td><td>{formatDuration(t.duration)}</td></tr>)}</tbody></table>
      {result.covers.length > 0 && <>
        <h3>Embedded covers</h3>
        <p className="hint">Covers go to your artwork. Choose one to add it to the front as a new layer. Nothing already placed is changed.</p>
        <div className="covers">{result.covers.map((c) => <button key={c.sha} aria-pressed={cover === c.sha} aria-label={`Cover, ${c.width} by ${c.height} pixels`} onClick={() => setCover(cover === c.sha ? null : c.sha)}><img src={thumbnail(c.sha)} alt="" /><small>{c.width} × {c.height} px</small></button>)}</div>
      </>}
      {!hasList && <Check label="Add the tracklist to the back" checked={addList} onChange={setAddList} />}
      {(edited || album.title) && <Check label="Replace details and tracks that I edited" checked={replace} onChange={setReplace} />}
    </Modal>
  );
}

export function PasteTracksDialog() {
  const [text, setText] = useState('');
  const count = useStore((s) => s.project.album.tracks.length);
  const tracks = parseTracklist(text);
  const close = () => useStore.setState({ dialog: null });
  const run = (replace: boolean) => { edit((p) => { p.album.tracks = replace ? tracks : [...p.album.tracks, ...tracks]; }); close(); };
  return (
    <Modal title="Paste a tracklist" onClose={close} footer={<>
      <button onClick={close}>Cancel</button>
      {count > 0 && <button disabled={!tracks.length} onClick={() => run(false)}>Add to the list</button>}
      <button className="primary" disabled={!tracks.length} onClick={() => run(true)}>{count ? 'Replace the list' : `Use ${tracks.length} tracks`}</button></>}>
      <p className="hint">One track per line. Numbers and durations are recognized, such as “1. Night train 3:45”. A line such as “Disc 2” starts another disc.</p>
      <textarea autoFocus aria-label="Tracklist" rows={12} value={text} onChange={(e) => setText(e.target.value)} />
      {tracks.length > 0 && <table><tbody>{tracks.map((t) => <tr key={t.id}><td>{t.disc}.{t.number}</td><td>{t.title}</td><td>{formatDuration(t.duration)}</td></tr>)}</tbody></table>}
    </Modal>
  );
}
