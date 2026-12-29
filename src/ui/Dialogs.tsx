import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { CanvasPainter } from '../engine/canvasPainter';
import { buildCalibration, buildDiscPng, buildDuplexTest, buildPdf } from '../export/pdf';
import { defaultOptions, PAPERS, planSheets, type ExportOptions, type Paper, type Sheet } from '../export/plan';
import { drawGuide, drawSheet, needsGuide, warmLabels } from '../export/sheet';
import { checkProject, misfits } from '../model/checks';
import { activeSurfaces, getGeometry, PROFILES, rearShape } from '../model/geometry';
import { changeCase } from '../model/migrate';
import type { Project, SurfaceId } from '../model/types';
import { download, fileName } from '../state/files';
import { applyCase, edit, endGesture, errorText, toast, useStore } from '../state/store';
import { Check, Modal, Num } from './controls';
import { SurfaceView } from './SurfaceView';

const close = () => useStore.setState({ dialog: null });
const useOptions = create<{ o: Omit<ExportOptions, 'pieces'>; off: SurfaceId[] }>(() => {
  const { pieces: _pieces, ...o } = defaultOptions(useStore.getState().project);
  return { o, off: ['disc'] };
});
function useExport(p: Project): ExportOptions {
  const { o, off } = useOptions();
  return { ...o, pieces: activeSurfaces(p).filter((s) => !off.includes(s)) };
}

export function ExportDialog() {
  const p = useStore((s) => s.project);
  const o = useExport(p);
  const [ppi, setPpi] = useState<300 | 600>(300);
  const [busy, setBusy] = useState('');
  const put = (x: Partial<ExportOptions>) => useOptions.setState((s) => ({ o: { ...s.o, ...x } }));
  const plan = useMemo(() => planSheets(p, o), [p, JSON.stringify(o)]);
  const issues = useMemo(() => checkProject(p), [p]);
  const save = async (what: string, name: string, type: string, make: () => Promise<Uint8Array>) => {
    setBusy(what);
    endGesture();
    try { download(await make(), fileName(name), type); toast(`${what} is in your downloads.`); }
    catch (e) { console.error(e); toast(errorText(e), 'error'); }
    finally { setBusy(''); }
  };
  const suffix = { cutting: '', artwork: ' artwork', outline: ' fit test' }[o.mode];
  return (
    <Modal title="Export" wide onClose={close}>
      <div className="export">
        <div className="options">
          <h3>PDF for printing</h3>
          <div className="radio">
            {([['cutting', 'With cut and fold marks', 'For cutting at home'], ['artwork', 'Artwork only', 'With bleed, without marks'], ['outline', 'Outline test', 'For plain paper, to check the fit']] as const).map(([k, n, d]) => (
              <label key={k}><input type="radio" name="mode" checked={o.mode === k} onChange={() => put({ mode: k })} /><span>{n}<small>{d}</small></span></label>))}
          </div>
          <fieldset><legend>Pieces</legend>
            {activeSurfaces(p).map((s) => <Check key={s} label={s === 'disc' ? 'Disc proof' : getGeometry(p, s).name} checked={o.pieces.includes(s)} onChange={(on) => useOptions.setState((x) => ({ off: on ? x.off.filter((y) => y !== s) : [...x.off, s] }))} />)}
          </fieldset>
          <label className="field"><span>Paper</span><select value={o.paper} onChange={(e) => put({ paper: e.target.value as Paper })}>{Object.entries(PAPERS).map(([k, [w, h]]) => <option key={k} value={k}>{k}, {w} × {h} mm</option>)}</select></label>
          <label className="field"><span>Orientation</span><select value={o.orientation} onChange={(e) => put({ orientation: e.target.value as ExportOptions['orientation'] })}><option value="auto">Automatic</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></label>
          <Num label="Printer margin" value={o.margin} min={0} max={40} onChange={(margin) => put({ margin })} />
          {p.frontMode === 'booklet' && <label className="field"><span>Two-sided</span><select value={o.flip} onChange={(e) => put({ flip: e.target.value as 'short' | 'long' })}><option value="short">Flip on the short edge</option><option value="long">Flip on the long edge</option></select></label>}
          {plan.errors.map((e) => <p className="severe" key={e}>{e}</p>)}
          <button className="primary big" disabled={!!busy || !plan.sheets.length || !!plan.errors.length} onClick={() => save('The PDF', `${suffix}.pdf`, 'application/pdf', () => buildPdf(p, o))}>{busy === 'The PDF' ? 'Working…' : 'Download PDF'}</button>
          <p className="hint">In the print dialog choose <b>Actual size</b> or 100% and turn off Fit to page. Measure a plain-paper copy before you use photo paper.</p>

          {p.useDisc && <><h3>Disc</h3>
            <p className="hint">A transparent PNG, 120 mm square, for the software that came with your disc printer.</p>
            <div className="row"><select aria-label="Disc resolution" value={ppi} onChange={(e) => setPpi(+e.target.value as 300 | 600)}><option value={300}>300 ppi</option><option value={600}>600 ppi</option></select>
              <button disabled={!!busy} onClick={() => save('The disc PNG', ` disc ${ppi}ppi.png`, 'image/png', () => buildDiscPng(p, ppi))}>{busy === 'The disc PNG' ? 'Working…' : 'Download disc PNG'}</button></div></>}
          <h3>Printer tests</h3>
          <div className="row">
            <button disabled={!!busy} onClick={() => save('The scale check', ' scale check.pdf', 'application/pdf', () => buildCalibration([...PAPERS[o.paper]]))}>Scale check</button>
            {p.frontMode === 'booklet' && <button disabled={!!busy} onClick={() => save('The two-sided test', ' two-sided test.pdf', 'application/pdf', () => buildDuplexTest(p, o))}>Two-sided test</button>}
          </div>
        </div>
        <div className="sheets-side">
          {issues.length > 0 && <details open={issues.some((i) => i.level === 'severe')}><summary>{issues.length === 1 ? '1 thing to check' : `${issues.length} things to check`}</summary><ul className="problems">{issues.map((i, k) => <li key={k} className={i.level}>{i.surface && `${getGeometry(p, i.surface).name}. `}{i.text}</li>)}</ul></details>}
          <PaperPreview project={p} options={o} sheets={plan.sheets} />
        </div>
      </div>
    </Modal>
  );
}

function PaperPreview({ project, options: o, sheets }: { project: Project; options: ExportOptions; sheets: Sheet[] }) {
  if (!sheets.length) return <p className="hint">Choose at least one piece.</p>;
  const pages = sheets.flatMap((s) => [{ s, guide: false }, ...(needsGuide(s, o.mode) ? [{ s, guide: true }] : [])]);
  return <div className="sheets" data-testid="sheets">{pages.map(({ s, guide }, i) => <figure key={i}><SheetCanvas project={project} sheet={s} o={o} guide={guide} /><figcaption>Page {i + 1}{guide ? ', cutting guide' : s.note ? `, ${s.note.toLowerCase()}` : ''}, {s.w > s.h ? 'landscape' : 'portrait'}</figcaption></figure>)}</div>;
}

function SheetCanvas({ project, sheet, o, guide }: { project: Project; sheet: Sheet; o: ExportOptions; guide: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const epoch = useStore((s) => s.epoch);
  const width = sheet.w > sheet.h ? 440 : 320;
  useEffect(() => {
    let stale = false;
    void warmLabels().then(() => {
      const c = ref.current;
      if (stale || !c) return;
      const k = (width * (window.devicePixelRatio || 1)) / sheet.w;
      c.width = Math.round(sheet.w * k); c.height = Math.round(sheet.h * k);
      const g = c.getContext('2d')!;
      g.setTransform(k, 0, 0, k, 0, 0);
      const p = new CanvasPainter(g);
      if (guide) drawGuide(p, project, sheet, o.margin); else drawSheet(p, project, sheet, o.mode);
    });
    return () => { stale = true; };
  }, [project, JSON.stringify(sheet), o.mode, o.margin, guide, epoch]);
  return <canvas ref={ref} style={{ width, height: (width * sheet.h) / sheet.w }} />;
}

export function PreviewDialog() {
  const p = useStore((s) => s.project);
  const [paper, setPaper] = useState(false);
  const o = useExport(p);
  const plan = planSheets(p, o);
  return (
    <Modal title="Preview" wide onClose={close}>
      <div className="tabs" role="tablist"><button role="tab" aria-selected={!paper} onClick={() => setPaper(false)}>Finished case</button><button role="tab" aria-selected={paper} onClick={() => setPaper(true)}>On paper</button></div>
      {paper ? <>{plan.errors.map((e) => <p className="severe" key={e}>{e}</p>)}<PaperPreview project={p} options={o} sheets={plan.sheets} /></> : <Assembled p={p} />}
    </Modal>
  );
}

const MM = 2.6;
export function Assembled({ p }: { p: Project }) {
  const front: SurfaceId = p.frontMode === 'booklet' ? 'booklet-outside' : 'front';
  const fw = p.profile.front.w, fh = p.profile.front.h;
  const rear = getGeometry(p, 'rear');
  const panel = rear.regions.find((r) => r.id === 'panel')!;
  const obi = getGeometry(p, 'obi').regions.find((r) => r.id === 'obi-front')!;
  return (
    <div className="assembled">
      <figure><div className="case-front" style={{ width: (fw + 14) * MM, height: (fh + 2) * MM }}>
        <div style={{ position: 'absolute', left: 13 * MM, top: MM }}><SurfaceView project={p} id={front} width={fw * MM} crop={{ x: front === 'front' ? 0 : fw, y: 0, w: fw, h: fh }} title="Front of the case" /></div>
        {p.useObi && <div className="obi" style={{ left: 0, top: ((fh + 2 - p.obi.height) / 2) * MM }}><SurfaceView project={p} id="obi" width={obi.w * MM} crop={obi} title="Obi" /></div>}
      </div><figcaption>Front</figcaption></figure>
      <figure><SurfaceView project={p} id="rear" width={panel.w * MM} crop={panel} title="Back of the case" /><figcaption>Back</figcaption></figure>
      <figure className="spines">{rear.regions.filter((r) => r.kind === 'edge').map((r) => {
        const a = r.textAngle ?? 0, turned = a % 180 !== 0;
        const w = r.w * MM * 1.2, h = r.h * MM * 1.2;
        return <div key={r.id} style={{ width: turned ? h : w, height: turned ? w : h }}><div style={{ width: w, height: h, position: 'absolute', left: '50%', top: '50%', transform: `translate(-50%,-50%) rotate(${-a}deg)` }}><SurfaceView project={p} id="rear" width={w} crop={r} title={r.name} /></div></div>;
      })}<figcaption>{rear.regions.length > 3 ? 'Edges' : 'Spines'}</figcaption></figure>
      {p.useDisc && <figure><SurfaceView project={p} id="disc" width={120 * MM} title="Disc" /><figcaption>Disc</figcaption></figure>}
      {p.frontMode === 'booklet' && <figure><SurfaceView project={p} id="booklet-inside" width={fw * 2 * MM} title="Booklet inside" /><figcaption>Booklet, open</figcaption></figure>}
    </div>
  );
}

const STATUS = { drawing: 'From the source', convention: 'Common size', assumed: 'Assumed' };
export function CaseDialog() {
  const p = useStore((s) => s.project);
  const [id, setId] = useState(p.profile.id);
  const saved = p.profile.id === id;
  const profile = saved ? p.profile : PROFILES.find((x) => x.id === id)!;
  const current = PROFILES.find((x) => x.id === id);
  const next = useMemo(() => (saved ? p : changeCase(p, profile)), [p, profile, saved]);
  const bad = useMemo(() => (saved ? [] : misfits(next)), [next, saved]);
  const lost = saved ? [] : p.surfaces.find((s) => s.id === 'rear')!.layers.filter((l) => l.type === 'text' && l.edge && !next.surfaces.find((s) => s.id === 'rear')!.layers.some((x) => x.id === l.id));
  const shape = rearShape(next);
  return (
    <Modal title="Case" wide onClose={close} footer={<><button onClick={close}>{saved ? 'Close' : 'Cancel'}</button>{!saved && <button className="primary" onClick={() => { applyCase(profile); close(); }}>Change to this case</button>}</>}>
      <div className="case-choice">{[...PROFILES, ...(PROFILES.some((x) => x.id === p.profile.id) ? [] : [p.profile])].map((x) => <label key={x.id}><input type="radio" name="case" checked={id === x.id} onChange={() => setId(x.id)} /><span>{x.name}<small>{x.status === 'provisional' ? 'Provisional measurements' : 'Documented measurements'}</small></span></label>)}</div>
      <div className="case-body">
        <div className="case-preview">
          <SurfaceView project={next} id="rear" width={300} /><SurfaceView project={next} id={next.frontMode === 'booklet' ? 'booklet-outside' : 'front'} width={next.frontMode === 'booklet' ? 300 : 236} />
        </div>
        <div>
          <p className={profile.status === 'provisional' ? 'warn' : 'hint'}>{profile.statusNote}</p>
          <table><tbody>{shape.dimensions.map((d) => <tr key={d.name}><td>{d.name}</td><td>{d.value}</td><td>{STATUS[d.status]}</td></tr>)}</tbody></table>
          {profile.sources.map((s) => <p className="fact" key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.supplier}</a>{s.revision && `, ${s.revision}`}. {s.note}</p>)}
          {saved && <Check label="I tested a paper copy in my case and it fits" checked={p.fitConfirmed} onChange={(v) => edit((d) => { d.fitConfirmed = v; })} />}
          {saved && current && current.version > p.profile.version && <button onClick={() => { applyCase(current); close(); }}>Update to version {current.version} of these measurements</button>}
          {(bad.length > 0 || lost.length > 0) && <><h3>Check after changing</h3><ul className="problems">{lost.map((l) => <li key={l.id}>{l.name} text is removed, because this case has no such edge.</li>)}{bad.map((b) => <li key={b.id}>{b.name} does not fit the {getGeometry(next, b.surface).name.toLowerCase()} any more.</li>)}</ul></>}
          {!saved && <p className="hint">Undo brings the current layout back.</p>}
        </div>
      </div>
    </Modal>
  );
}
