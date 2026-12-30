import { useEffect, useMemo, useState } from 'react';
import { thumbnail } from '../engine/assets';
import { FIELD_NAMES, uid } from '../model/album';
import { activeSurfaces, getGeometry } from '../model/geometry';
import { isBlank, TEMPLATES, withSamples } from '../model/templates';
import type { AlbumField, AssetMeta, Project, SurfaceId } from '../model/types';
import { applyPieces, makeTemplate, withPieces, type Pieces } from '../state/templates';
import { readImages } from '../state/files';
import { edit, endGesture, guard, live, toast, useStore } from '../state/store';
import { Check, FileButton, Modal } from './controls';
import { Assembled } from './Dialogs';
import { SurfaceView } from './SurfaceView';

const FIELDS: AlbumField[] = ['title', 'titleJp', 'artist', 'artistJp', 'catalog', 'label', 'price'];

export function TemplatesDialog() {
  const p = useStore((s) => s.project);
  const [id, setId] = useState(TEMPLATES[0].id);
  const [sha, setSha] = useState('');
  const [skip, setSkip] = useState<SurfaceId[]>([]);
  const [words, setWords] = useState(true);
  const [made, setMade] = useState<Record<string, Pieces>>({});
  const pictures = Object.values(p.assets).filter((a) => a.mime !== 'image/svg+xml');
  const picture: AssetMeta | null = p.assets[sha] ?? null;
  // Text sizes depend on the album details, so every style is laid out again shortly after typing stops.
  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => {
      void (async () => {
        for (const x of [...TEMPLATES].sort((a, b) => +(b.id === id) - +(a.id === id))) {
          const pieces = await makeTemplate(x, p, picture);
          if (stale) return;
          setMade((m) => ({ ...m, [x.id]: pieces }));
        }
      })().catch((e) => toast(String(e), 'error'));
    }, 150);
    return () => { stale = true; clearTimeout(t); };
  }, [p, sha]);

  const front: SurfaceId = p.frontMode === 'booklet' ? 'booklet-outside' : 'front';
  const w = p.profile.front.w, h = p.profile.front.h;
  const views = useMemo(() => Object.fromEntries(Object.entries(made).map(([k, v]) => [k, withPieces({ ...p, album: withSamples(p.album, TEMPLATES.find((t) => t.id === k)!.sample) }, v)])) as Record<string, Project>, [made, p]);
  const current = TEMPLATES.find((t) => t.id === id)!;
  const sample = isBlank(p.album) ? current.sample : undefined;
  const pieces = activeSurfaces(p).filter((s) => s !== 'booklet-inside');
  const close = () => { endGesture(); useStore.setState({ dialog: null }); };
  const run = async () => {
    endGesture();
    // Lay out once more, in case the last keystroke has not been drawn yet.
    const fresh = await makeTemplate(current, useStore.getState().project, picture);
    applyPieces(fresh, skip, words && sample ? { title: sample.title!, titleJp: sample.titleJp!, tracks: sample.tracks!.map((t) => ({ ...t, id: uid(), edited: true })) } : {});
    useStore.setState({ dialog: null });
    toast(`${current.name} is in place. Undo brings your earlier design back.`);
  };
  const add = async (files: File[]) => {
    const [m] = await readImages(files.slice(0, 1));
    if (!m) return;
    edit((d) => { d.assets[m.sha] ??= m; });
    setSha(m.sha);
  };
  return (
    <Modal title="Templates" wide onClose={close} footer={<><button onClick={close}>Cancel</button><button className="primary" disabled={!made[id] || skip.length === pieces.length} onClick={() => guard(run())}>Use {current.name}</button></>}>
      <div className="templates">
        <div className="template-list">{TEMPLATES.map((t) => <button key={t.id} aria-pressed={id === t.id} aria-label={t.name} title={t.note} onClick={() => setId(t.id)}>
          {views[t.id] ? <SurfaceView project={views[t.id]} id={front} width={102} crop={{ x: front === 'front' ? 0 : w, y: 0, w, h }} title={t.name} /> : <span style={{ height: 102 }} />}{t.name}</button>)}</div>
        <div className="template-side">
          <p className="hint">{current.note}. It replaces the layers on the pieces ticked below. Your own spine texts and barcode stay.</p>
          <div className="fields">{FIELDS.map((k) => <label className="field" key={k}><span>{FIELD_NAMES[k]}</span><input value={p.album[k]} onChange={(e) => live((d) => { d.album[k] = e.target.value; })} onBlur={endGesture} /></label>)}</div>
          {sample && <Check label={`Start the album with the title “${sample.title}” and its ${sample.tracks!.length} tracks`} checked={words} onChange={setWords} />}
          <div className="pictures"><b>Picture</b>
            <button aria-pressed={!picture} onClick={() => setSha('')}>No picture</button>
            {pictures.map((a) => <button key={a.sha} aria-pressed={sha === a.sha} aria-label={a.name} title={a.name} onClick={() => setSha(a.sha)}><img src={thumbnail(a.sha)} alt="" /></button>)}
            <FileButton accept="image/jpeg,image/png,image/webp" onFiles={(f) => guard(add(f))}>Add…</FileButton>
          </div>
          <div className="pictures"><b>Pieces</b>
            {pieces.map((s) => <Check key={s} label={getGeometry(p, s).name} checked={!skip.includes(s)} onChange={(v) => setSkip(v ? skip.filter((x) => x !== s) : [...skip, s])} />)}
            {!p.useObi && <button onClick={() => edit((d) => { d.useObi = true; })}>Add an obi</button>}
          </div>
          {views[id] && <Assembled p={views[id]} />}
          <p className="hint">Titles and artists that are still empty show an example here and stay blank in your design. An empty price or label prints the invented example, so fill those in too.</p>
        </div>
      </div>
    </Modal>
  );
}
