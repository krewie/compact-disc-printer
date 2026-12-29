import { useState } from 'react';
import { thumbnail } from '../engine/assets';
import { discTotals, displayText, FIELD_NAMES, formatDuration, linkedText, parseDuration, uid } from '../model/album';
import { isPlain, newBackLine, newEdgeText, surfaceOf } from '../model/factory';
import { activeSurfaces, discError, getGeometry, rearShape } from '../model/geometry';
import type { AlbumField, Region, TextLayer, Track } from '../model/types';
import { applyCase, applyFrontMode, commit, edit, endGesture, live, placeImages, readable, showSurface, toast, togglePiece, useStore, withUsualTexts } from '../state/store';
import { importToLibrary } from '../state/files';
import { importTracks } from './ImportDialog';
import { Check, FileButton, Icon, IconButton, Num, Section } from './controls';
import { Kit } from './Kit';
import { SurfaceView } from './SurfaceView';

type Tab = 'pieces' | 'album' | 'artwork' | 'kit';
export function LeftPanel() {
  const [tab, setTab] = useState<Tab>('pieces');
  return (
    <aside className="panel left" aria-label="Project">
      <nav className="tabs" role="tablist">
        {(['pieces', 'album', 'artwork', 'kit'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{{ pieces: 'Pieces', album: 'Album', artwork: 'Artwork', kit: 'Kit' }[t]}</button>)}
      </nav>
      <div className="scroll">{tab === 'pieces' ? <Pieces /> : tab === 'album' ? <AlbumTab /> : tab === 'artwork' ? <Artwork /> : <Kit />}</div>
    </aside>
  );
}

function Pieces() {
  const { project: p, surface } = useStore();
  const set = (f: (d: typeof p) => void) => edit(f);
  const tabs = activeSurfaces(p);
  const err = discError(p.disc.inner, p.disc.outer);
  const setDisc = (inner: number, outer: number) => { const e = discError(inner, outer); if (e) toast(e, 'error'); else set((d) => { d.disc = { inner, outer }; }); };
  return (
    <>
      <div className="pieces">
        {tabs.map((id) => {
          const g = getGeometry(p, id);
          return (
            <button key={id} className="piece" aria-pressed={surface === id} onClick={() => showSurface(id)}>
              <SurfaceView project={p} id={id} width={Math.min(200, (110 * g.w) / g.h)} />
              <span>{g.name}<small>{+g.w.toFixed(1)} × {+g.h.toFixed(1)} mm</small></span>
            </button>
          );
        })}
      </div>
      <Section title="Front">
        <label className="field"><span>Type</span>
          <select value={p.frontMode} onChange={(e) => applyFrontMode(e.target.value as typeof p.frontMode)}><option value="single">Single sheet</option><option value="booklet">Four-page booklet</option></select></label>
      </Section>
      <Section title="Back">
        <label className="field"><span>Size</span>
          <select value={rearShape(p).id} onChange={(e) => applyCase(p.profile, e.target.value)}>{p.profile.rears.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <Num label="Bleed" value={p.bleed} min={0} max={10} step={0.5} onChange={(v) => set((d) => { d.bleed = v; })} />
      </Section>
      <Section title="Obi" extra={<Check label="Include" checked={p.useObi} onChange={(v) => togglePiece('useObi', v)} />}>
        {p.useObi && <div className="grid">
          {([['front', 'Front'], ['spine', 'Spine'], ['back', 'Rear flap'], ['height', 'Height']] as const).map(([k, n]) => <Num key={k} label={n} value={p.obi[k]} min={2} max={280} step={0.5} onChange={(v) => set((d) => { d.obi[k] = v; })} />)}
        </div>}
        {p.useObi && <p className="hint">The spine starts at {p.profile.spineThickness} mm, the usual thickness of a case. Measure yours and adjust.</p>}
      </Section>
      <Section title="Disc" extra={<Check label="Include" checked={p.useDisc} onChange={(v) => togglePiece('useDisc', v)} />}>
        {p.useDisc && <div className="grid">
          <Num label="Inner" value={p.disc.inner} min={0} max={200} step={0.5} onChange={(v) => setDisc(v, p.disc.outer)} />
          <Num label="Outer" value={p.disc.outer} min={0} max={200} step={0.5} onChange={(v) => setDisc(p.disc.inner, v)} />
        </div>}
        {p.useDisc && <p className={err ? 'severe' : 'hint'}>{err ?? 'Printable diameters. Match them to the figures on your disc packaging.'}</p>}
      </Section>
    </>
  );
}

function AlbumTab() {
  const { project: p } = useStore();
  const a = p.album;
  return (
    <>
      <Section title="Album" extra={<span className="row">
        <FileButton folder onFiles={importTracks} title="Read tags from a folder of FLAC or MP3 files">Folder…</FileButton>
        <FileButton multiple accept=".flac,.mp3" onFiles={importTracks} title="Read tags from FLAC or MP3 files">Files…</FileButton></span>}>
        {(Object.keys(FIELD_NAMES) as AlbumField[]).map((k) => (
          <label className="field" key={k}><span>{FIELD_NAMES[k]}</span>
            {k === 'credits' || k === 'copyright'
              ? <textarea rows={2} value={a[k]} onChange={(e) => live((d) => { d.album[k] = e.target.value; })} onBlur={endGesture} />
              : <input value={a[k]} onChange={(e) => live((d) => { d.album[k] = e.target.value; })} onBlur={endGesture} />}
          </label>
        ))}
      </Section>
      <Edges />
      <Tracks tracks={a.tracks} />
    </>
  );
}

function Edges() {
  const { project: p } = useStore();
  const g = getGeometry(p, 'rear');
  const layers = surfaceOf(p, 'rear').layers;
  const find = (id: string) => layers.find((l): l is TextLayer => l.type === 'text' && l.edge === id);
  const put = (id: string, f: (d: TextLayer) => void, isLive = false) => (isLive ? live : edit)((d) => { const l = surfaceOf(d, 'rear').layers.find((x) => x.id === id); if (l?.type === 'text') f(l); });
  const add = (r: Region) => edit((d) => {
    const texts = layers.filter((l): l is TextLayer => l.type === 'text' && !!l.edge);
    const like = texts.find((l) => !isPlain(l));
    const fresh = readable(r.kind === 'panel' ? newBackLine(r) : newEdgeText(r, g.keepouts), 'rear');
    surfaceOf(d, 'rear').layers.push({ ...fresh, ...(like ? { font: like.font, fill: like.fill } : {}) });
  });
  const usual = withUsualTexts(p);
  const differs = JSON.stringify(surfaceOf(usual, 'rear').layers) !== JSON.stringify(layers);
  return (
    <Section title={g.regions.length > 3 ? 'Case edges and back' : 'Spines and back'}>
      {differs && <><button onClick={() => commit(withUsualTexts)}>Use the usual texts</button>
        <p className="hint">Artist and title on every edge, artist and catalogue number on the back, all in a colour that can be read. Words you typed stay.</p></>}
      {[...g.regions].sort((a, b) => Number(a.kind === 'panel') - Number(b.kind === 'panel')).map((r) => {
        const back = r.kind === 'panel';
        const l = find(r.id);
        if (!l) return <div className="edge" key={r.id}><b>{r.name}</b><button onClick={() => add(r)}>{back ? 'Add artist and catalogue number' : 'Add text'}</button></div>;
        const linked = !!l.link?.active;
        return (
          <div className="edge" key={r.id} data-testid={`edge-${r.id}`}>
            <Check label={r.name} checked={l.visible} onChange={(v) => put(l.id, (d) => { d.visible = v; })} />
            <input aria-label={`${r.name} text`} value={displayText(l, p.album)} placeholder={back ? 'Artist – Catalogue number' : 'Artist – Title'}
              onChange={(e) => put(l.id, (d) => { d.text = e.target.value; if (d.link) d.link.active = false; }, true)} onBlur={endGesture} />
            <div className="row">
              {!back && <select aria-label={`${r.name} reading direction`} value={((l.rot - (r.textAngle ?? 0) + 360) % 360) === 180 ? 'flip' : 'normal'} onChange={(e) => put(l.id, (d) => { d.rot = (((r.textAngle ?? 0) + (e.target.value === 'flip' ? 180 : 0) + 180) % 360) - 180; })}>
                <option value="normal">Usual direction</option><option value="flip">Reversed</option>
              </select>}
              <select aria-label={`${r.name} alignment`} value={l.align} onChange={(e) => put(l.id, (d) => { d.align = e.target.value as TextLayer['align']; })}><option value="left">Start</option><option value="center">Centre</option><option value="right">End</option></select>
            </div>
            <small>{linked ? <>{l.link!.needs && !p.album[l.link!.needs].trim() ? `Appears once ${FIELD_NAMES[l.link!.needs].toLowerCase()} is filled in` : 'Linked to the album details'}</> : <>Edited by hand. {l.link && <button className="link" onClick={() => put(l.id, (d) => { d.link!.active = true; })}>Relink{linkedText(l.link, p.album) ? ` to “${linkedText(l.link, p.album).slice(0, 40)}”` : ''}</button>}</>}</small>
          </div>
        );
      })}
    </Section>
  );
}

function Tracks({ tracks }: { tracks: Track[] }) {
  const change = (id: string, f: (t: Track) => void, isLive = false) => (isLive ? live : edit)((d) => { const t = d.album.tracks.find((x) => x.id === id); if (t) { f(t); t.edited = true; } });
  const move = (i: number, by: number) => edit((d) => {
    const t = d.album.tracks, j = i + by;
    if (!t[j]) return;
    // Tracks on one disc trade numbers, so the list stays in order.
    if (t[i].disc === t[j].disc) [t[i].number, t[j].number] = [t[j].number, t[i].number];
    [t[i], t[j]] = [t[j], t[i]];
    t[i].edited = t[j].edited = true;
  });
  const add = () => edit((d) => { const last = d.album.tracks[d.album.tracks.length - 1]; d.album.tracks.push({ id: uid(), disc: last?.disc ?? 1, number: (last?.number ?? 0) + 1, title: '', artist: '', duration: null, edited: true }); });
  return (
    <Section title="Tracks" extra={<button onClick={() => useStore.setState({ dialog: 'paste-tracks' })}>Paste list…</button>}>
      <ol className="tracks">
        {tracks.map((t, i) => (
          <li key={t.id}>
            <div className="line">
              <TrackCell label="Disc" value={String(t.disc)} width={22} onCommit={(v) => { const n = parseInt(v, 10); if (n > 0) change(t.id, (d) => { d.disc = n; }); }} />
              <TrackCell label="Track number" value={t.number === null ? '' : String(t.number)} width={28} onCommit={(v) => { const n = parseInt(v, 10); change(t.id, (d) => { d.number = n > 0 ? n : null; }); }} />
              <input aria-label="Title" value={t.title} placeholder="Title" onChange={(e) => change(t.id, (d) => { d.title = e.target.value; }, true)} onBlur={endGesture} />
              <TrackCell label="Duration" value={formatDuration(t.duration)} width={44} onCommit={(v) => { const n = parseDuration(v); if (v.trim() && n === null) toast('Type a duration as minutes and seconds, such as 3:45.', 'error'); else change(t.id, (d) => { d.duration = n; }); }} />
            </div>
            <div className="line sub">
              <input aria-label="Track artist" value={t.artist} placeholder="Artist" onChange={(e) => change(t.id, (d) => { d.artist = e.target.value; }, true)} onBlur={endGesture} />
              <IconButton name="up" label="Move track up" disabled={i === 0} onClick={() => move(i, -1)} />
              <IconButton name="down" label="Move track down" disabled={i === tracks.length - 1} onClick={() => move(i, 1)} />
              <IconButton name="trash" label="Remove track" onClick={() => edit((d) => { d.album.tracks.splice(i, 1); })} />
            </div>
          </li>
        ))}
      </ol>
      <button onClick={add}>Add track</button>
      {discTotals(tracks).map((d) => <p className="fact" key={d.disc}>Disc {d.disc}: {formatDuration(d.seconds)}{d.complete ? '' : ', some durations missing'}</p>)}
    </Section>
  );
}

function TrackCell({ label, value, width, onCommit }: { label: string; value: string; width: number; onCommit: (v: string) => void }) {
  return <input key={value} aria-label={label} title={label} defaultValue={value} style={{ width, flex: 'none' }} onBlur={(e) => { if (e.target.value !== value) onCommit(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

function Artwork() {
  const { project: p } = useStore();
  const items = Object.values(p.assets);
  return (
    <Section title="Artwork" extra={<FileButton multiple accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg" onFiles={importToLibrary}>Add…</FileButton>}>
      <p className="hint">Drag a picture onto the canvas, or double-click it. Logos added here stay in the project even when they are not in use.</p>
      <div className="assets">
        {items.map((a) => (
          <figure key={a.sha} draggable tabIndex={0} title={`${a.name}, ${a.width} × ${a.height} px`}
            onDragStart={(e) => { e.dataTransfer.setData('application/x-asset', a.sha); }} onDoubleClick={() => placeImages([a])} onKeyDown={(e) => { if (e.key === 'Enter') placeImages([a]); }}>
            <img src={thumbnail(a.sha)} alt="" /><figcaption>{a.name}</figcaption>
            <button className="icon" aria-label={a.library ? `Do not keep ${a.name}` : `Keep ${a.name} in the project`} title={a.library ? 'Kept in the project. Click to stop keeping it.' : 'Saved only while in use. Click to keep it.'} aria-pressed={a.library} onClick={() => edit((d) => { d.assets[a.sha].library = !a.library; })}><Icon name={a.library ? 'lock' : 'unlock'} /></button>
          </figure>
        ))}
      </div>
    </Section>
  );
}
