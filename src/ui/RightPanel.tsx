import { useState } from 'react';
import { thumbnail } from '../engine/assets';
import { normalizeEan } from '../engine/ean13';
import { EFFECT_PRESETS } from '../engine/effects';
import { fontFamilies, isMissing, JAPANESE, matchFont, needsSlant } from '../engine/fonts';
import { PATTERNS } from '../engine/patterns';
import { fitZoom } from '../engine/scene';
import { displayText, FIELD_NAMES } from '../model/album';
import { effectivePpi } from '../model/checks';
import { getGeometry } from '../model/geometry';
import { TEXT_STYLES } from '../model/kit';
import type { AlbumField, Blend, Effects, ImageLayer, Layer, PatternLayer, TextLayer, TextStyle, TracklistLayer } from '../model/types';
import {
  align, distribute, deleteSelected, duplicateSelected, edit, endGesture, fillFrame, groupSelected, isLocked, moveDraft, moveLayer, normalAngle,
  patchLayers, replaceImage, rotateDraft, scaleDraft, select, selectedIds, selectedLayers, startCrop, stepLayer, ungroupSelected, useStore, type AlignMode,
} from '../state/store';
import { importFonts, readImages } from '../state/files';
import { fittingSize } from '../state/templates';
import { Check, Color, FileButton, Icon, IconButton, Modal, Num, PaintEditor, Section, Slider } from './controls';

export function RightPanel() {
  const chosen = selectedLayers(useStore());
  return (
    <aside className="panel right" aria-label="Layers and properties">
      <LayerStack />
      <div className="props">
        {chosen.length === 0 && <p className="hint">Select a layer to change it. Drop pictures on the canvas to add layers.</p>}
        {chosen.length === 1 && <Properties key={chosen[0].id} layer={chosen[0]} />}
        {chosen.length > 1 && <Arrange layers={chosen} />}
      </div>
    </aside>
  );
}

function LayerStack() {
  const s = useStore();
  const layers = s.project.surfaces.find((x) => x.id === s.surface)!.layers;
  const [drop, setDrop] = useState<{ id: string; above: boolean } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [closed, setClosed] = useState<string[]>([]);
  const ids = selectedIds(s);
  const row = (l: Layer, depth: number): React.ReactNode => (
    <li key={l.id}>
      <div
        className={`layer${ids.includes(l.id) ? ' selected' : ''}${l.visible ? '' : ' off'}${drop?.id === l.id ? (drop.above ? ' drop-above' : ' drop-below') : ''}`}
        style={{ paddingLeft: 6 + depth * 16 }} draggable={renaming !== l.id} data-testid="layer-row"
        onClick={(e) => select(e.ctrlKey || e.metaKey || e.shiftKey ? (ids.includes(l.id) ? ids.filter((i) => i !== l.id) : [...ids, l.id]) : [l.id])}
        onDragStart={(e) => { e.dataTransfer.setData('application/x-layer', l.id); e.dataTransfer.effectAllowed = 'move'; }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('application/x-layer')) return;
          e.preventDefault(); e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          setDrop({ id: l.id, above: e.clientY < r.top + r.height / 2 });
        }}
        onDragLeave={() => setDrop(null)}
        onDrop={(e) => { const id = e.dataTransfer.getData('application/x-layer'); if (id && drop) { e.preventDefault(); e.stopPropagation(); moveLayer(id, l.id, drop.above); } setDrop(null); }}
      >
        <span className="grip"><Icon name="grip" /></span>
        {l.type === 'group'
          ? <button className="icon fold" aria-label={closed.includes(l.id) ? 'Open group' : 'Close group'} onClick={(e) => { e.stopPropagation(); setClosed(closed.includes(l.id) ? closed.filter((i) => i !== l.id) : [...closed, l.id]); }}>{closed.includes(l.id) ? '▸' : '▾'}</button>
          : <Thumb layer={l} />}
        {renaming === l.id
          ? <input autoFocus defaultValue={l.name} aria-label="Layer name" onFocus={(e) => e.target.select()} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.name) patchLayers([l.id], (d) => { d.name = v; }); setRenaming(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = l.name; e.currentTarget.blur(); } }} />
          : <button className="name" title="Double-click to rename" onDoubleClick={() => setRenaming(l.id)}>{l.name}</button>}
        <span onClick={(e) => e.stopPropagation()} className="toggles">
          <IconButton name={l.locked ? 'lock' : 'unlock'} label={l.locked ? `Unlock ${l.name}` : `Lock ${l.name}`} active={l.locked} onClick={() => patchLayers([l.id], (d) => { d.locked = !d.locked; })} />
          <IconButton name={l.visible ? 'eye' : 'eyeoff'} label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`} active={!l.visible} onClick={() => patchLayers([l.id], (d) => { d.visible = !d.visible; })} />
        </span>
      </div>
      {l.type === 'group' && !closed.includes(l.id) && <ul>{[...l.children].reverse().map((c) => row(c, depth + 1))}</ul>}
    </li>
  );
  const groups = selectedLayers(s).some((l) => l.type === 'group');
  return (
    <div className="stack">
      <header>
        <h2>Layers</h2>
        <IconButton name="up" label="Bring forward (Ctrl+])" disabled={!ids.length} onClick={() => stepLayer(1)} />
        <IconButton name="down" label="Send backward (Ctrl+[)" disabled={!ids.length} onClick={() => stepLayer(-1)} />
        <IconButton name="copy" label="Duplicate (Ctrl+D)" disabled={!ids.length} onClick={duplicateSelected} />
        <IconButton name="trash" label="Delete" disabled={!ids.length} onClick={deleteSelected} />
      </header>
      {layers.length ? <ul className="layers">{[...layers].reverse().map((l) => row(l, 0))}</ul> : <p className="hint">Nothing on this piece yet.</p>}
      {(ids.length > 1 || groups) && <div className="row pad">{ids.length > 1 && <button onClick={groupSelected}>Group</button>}{groups && <button onClick={ungroupSelected}>Ungroup</button>}</div>}
    </div>
  );
}

function Thumb({ layer: l }: { layer: Layer }) {
  useStore((s) => s.epoch);
  if (l.type === 'image') return <img className="thumb" src={thumbnail(l.asset)} alt="" />;
  const paint = 'fill' in l ? l.fill : null;
  const color = paint ? (paint.type === 'solid' ? paint.color : paint.stops[0].color) : undefined;
  return <span className="thumb" style={l.type === 'rect' || l.type === 'ellipse' || l.type === 'pattern' ? { background: color, borderRadius: l.type === 'ellipse' ? '50%' : 2 } : undefined}>{l.type === 'text' ? <Icon name="text" /> : l.type === 'tracklist' ? <Icon name="tracks" /> : l.type === 'barcode' ? <Icon name="barcode" /> : l.type === 'line' ? <Icon name="line" /> : null}</span>;
}

function Arrange({ layers }: { layers: Layer[] }) {
  const s = useStore();
  const g = getGeometry(s.project, s.surface);
  const [target, setTarget] = useState('');
  const go = (m: AlignMode) => align(m, target || undefined);
  return (
    <Section title={layers.length > 1 ? `Arrange ${layers.length} layers` : 'Align'}>
      <label className="field"><span>Align to</span>
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">{layers.length > 1 ? 'Each other' : 'Whole piece'}</option>
          {g.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </label>
      <div className="row icons">
        <IconButton name="left" label="Align left" onClick={() => go('left')} /><IconButton name="hcenter" label="Centre horizontally" onClick={() => go('hcenter')} /><IconButton name="right" label="Align right" onClick={() => go('right')} />
        <IconButton name="top" label="Align top" onClick={() => go('top')} /><IconButton name="vcenter" label="Centre vertically" onClick={() => go('vcenter')} /><IconButton name="bottom" label="Align bottom" onClick={() => go('bottom')} />
        {layers.length > 2 && <><IconButton name="distx" label="Equal horizontal gaps" onClick={() => distribute('x')} /><IconButton name="disty" label="Equal vertical gaps" onClick={() => distribute('y')} /></>}
      </div>
    </Section>
  );
}

function Properties({ layer: l }: { layer: Layer }) {
  const s = useStore();
  const g = getGeometry(s.project, s.surface);
  const locked = isLocked(l);
  const put = (change: (d: Layer) => void) => patchLayers([l.id], change);
  const slide = (change: (d: Layer) => void) => patchLayers([l.id], change, true);
  const ratio = l.type === 'image' || l.type === 'barcode' || l.type === 'group';
  const size = (axis: 'w' | 'h', v: number) => put((d) => {
    const k = v / l[axis];
    if (d.type === 'group') scaleDraft(d, k, d.x, d.y);
    else if (ratio) { d.w *= k; d.h *= k; }
    else d[axis] = v;
  });
  return (
    <fieldset disabled={locked}>
      {locked && <p className="hint">This layer is locked. Unlock it in the list above to change it.</p>}
      <Section title="Position and size">
        <div className="grid">
          <Num label="X" value={l.x} step={0.1} onChange={(v) => put((d) => moveDraft(d, v - d.x, 0))} />
          <Num label="Y" value={l.y} step={0.1} onChange={(v) => put((d) => moveDraft(d, 0, v - d.y))} />
          <Num label="W" value={l.w} min={0.1} max={2000} step={0.1} onChange={(v) => size('w', v)} />
          <Num label="H" value={l.h} min={0.1} max={2000} step={0.1} disabled={l.type === 'line'} onChange={(v) => size('h', v)} />
          {l.type !== 'group' && <Num label="Angle" unit="°" value={l.rot} onChange={(v) => put((d) => { d.rot = normalAngle(v); })} />}
          {l.type === 'group' && <button onClick={() => put((d) => rotateDraft(d, 90, d.x + d.w / 2, d.y + d.h / 2))}>Rotate 90°</button>}
        </div>
        {l.type !== 'group' && <div className="row">
          <button aria-pressed={l.flipX} onClick={() => put((d) => { d.flipX = !d.flipX; })}>Flip across</button>
          <button aria-pressed={l.flipY} onClick={() => put((d) => { d.flipY = !d.flipY; })}>Flip down</button>
        </div>}
      </Section>
      {l.type === 'image' && <ImageProps l={l} put={put} slide={slide} />}
      {l.type === 'text' && <TextProps l={l} put={put} slide={slide} />}
      {l.type === 'tracklist' && <TracklistProps l={l} put={put} slide={slide} />}
      {l.type === 'pattern' && <PatternProps l={l} put={put} slide={slide} />}
      {l.type === 'barcode' && <BarcodeProps digits={l.digits} onChange={(digits) => put((d) => { if (d.type === 'barcode') d.digits = digits; })} />}
      {l.type === 'rect' && l.placeholder && <Section title="Picture">
        <p className="hint">This rectangle is waiting for a picture. Drop one on it, or choose a file.</p>
        <FileButton accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg" onFiles={async (f) => { const [m] = await readImages(f.slice(0, 1)); if (m) fillFrame(l.id, m); }}>Choose a picture…</FileButton>
      </Section>}
      {(l.type === 'rect' || l.type === 'ellipse') && <Section title="Fill">
        <PaintEditor optional value={l.fill} onChange={(p) => slide((d) => { if (d.type === 'rect' || d.type === 'ellipse') d.fill = p; })} />
        {l.type === 'rect' && <Num label="Corner radius" value={l.radius} min={0} max={200} step={0.5} onChange={(v) => put((d) => { if (d.type === 'rect') d.radius = v; })} />}
      </Section>}
      <Section title="Blending">
        <Slider label="Opacity" min={0} max={100} unit="%" value={l.opacity * 100} onChange={(v) => slide((d) => { d.opacity = v / 100; })} />
        <label className="field"><span>Mode</span>
          <select value={l.blend} onChange={(e) => put((d) => { d.blend = e.target.value as Blend; })}>
            <option value="normal">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option><option value="overlay">Overlay</option>
          </select></label>
        {g.regions.length > 1 && <label className="field"><span>Clip to</span>
          <select value={l.clip ?? ''} onChange={(e) => put((d) => { d.clip = e.target.value || undefined; })}>
            <option value="">Nothing</option>{g.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>}
      </Section>
      {l.type !== 'group' && l.type !== 'barcode' && <Section title="Outline" extra={l.type !== 'line' && <Check label="On" checked={!!l.outline} onChange={(on) => put((d) => { d.outline = on ? { color: '#111111', width: 0.3 } : undefined; })} />}>
        {l.outline && <>
          <Color label="Outline colour" value={l.outline.color} onChange={(c) => slide((d) => { d.outline!.color = c; })} />
          <Num label="Width" value={l.outline.width} min={0.05} max={50} step={0.1} onChange={(v) => put((d) => { d.outline!.width = v; })} />
        </>}
      </Section>}
      <Section title="Shadow" extra={<Check label="On" checked={!!l.shadow} onChange={(on) => put((d) => { d.shadow = on ? { dx: 0.8, dy: 0.8, blur: 2, color: '#000000', opacity: 0.5 } : undefined; })} />}>
        {l.shadow && <>
          <Color label="Shadow colour" value={l.shadow.color} onChange={(c) => slide((d) => { d.shadow!.color = c; })} />
          <Slider label="Right" min={-10} max={10} step={0.1} unit=" mm" value={l.shadow.dx} onChange={(v) => slide((d) => { d.shadow!.dx = v; })} />
          <Slider label="Down" min={-10} max={10} step={0.1} unit=" mm" value={l.shadow.dy} onChange={(v) => slide((d) => { d.shadow!.dy = v; })} />
          <Slider label="Blur" min={0} max={20} step={0.1} unit=" mm" value={l.shadow.blur} onChange={(v) => slide((d) => { d.shadow!.blur = v; })} />
          <Slider label="Opacity" min={0} max={100} unit="%" value={l.shadow.opacity * 100} onChange={(v) => slide((d) => { d.shadow!.opacity = v / 100; })} />
        </>}
      </Section>
      <Arrange layers={[l]} />
    </fieldset>
  );
}

type Put = (change: (d: Layer) => void) => void;

function ImageProps({ l, put, slide }: { l: ImageLayer; put: Put; slide: Put }) {
  const project = useStore((s) => s.project);
  const [pending, setPending] = useState<Awaited<ReturnType<typeof readImages>>[number] | null>(null);
  const a = project.assets[l.asset];
  const ppi = effectivePpi(l, project);
  const adjust = l.adjust ?? { brightness: 0, contrast: 0, saturation: 0 };
  const img = (f: (d: ImageLayer) => void): ((d: Layer) => void) => (d) => { if (d.type === 'image') f(d); };
  return (
    <><Section title="Picture">
      {a && <p className="fact">{a.width} × {a.height} px{ppi !== null ? <>, <b className={ppi < 149.5 ? 'severe' : ppi < 299.5 ? 'warn' : ''}>{Math.round(ppi)} ppi</b> in print</> : ', vector'}</p>}
      <div className="row">
        <button onClick={() => startCrop(l.id)}>Crop…</button>
        <button onClick={() => a && put(img((d) => { d.crop = { fx: 0.5, fy: 0.5, zoom: fitZoom(d, a.width, a.height) }; }))}>Fit</button>
        <button onClick={() => put(img((d) => { d.crop = { fx: 0.5, fy: 0.5, zoom: 1 }; }))}>Fill</button>
        <FileButton accept="image/jpeg,image/png,image/webp,image/svg+xml,.svg" onFiles={async (f) => { const [m] = await readImages(f.slice(0, 1)); if (m) setPending(m); }}>Replace…</FileButton>
      </div>
      {(['brightness', 'contrast', 'saturation'] as const).map((k) => (
        <Slider key={k} label={k[0].toUpperCase() + k.slice(1)} min={-100} max={100} value={adjust[k]} onChange={(v) => slide(img((d) => { d.adjust = { ...adjust, [k]: v }; }))} />
      ))}
      {l.adjust && <button onClick={() => put(img((d) => { delete d.adjust; }))}>Reset colours</button>}
      {pending && (
        <Modal title="Replace picture" onClose={() => setPending(null)} footer={<>
          <button onClick={() => { replaceImage(l.id, pending, false); setPending(null); }}>Use the new picture's shape</button>
          <button className="primary" onClick={() => { replaceImage(l.id, pending, true); setPending(null); }}>Keep frame and crop</button></>}>
          <p>Replace {l.name} with {pending.name}?</p>
        </Modal>)}
    </Section>
    <EffectProps e={l.effects ?? {}} put={(e) => put(img((d) => setEffects(d, e)))} slide={(e) => slide(img((d) => setEffects(d, e)))} /></>
  );
}
function setEffects(d: ImageLayer, e: Effects) {
  const kept = Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined));
  if (Object.keys(kept).length) d.effects = kept; else delete d.effects;
}

function EffectProps({ e, put, slide }: { e: Effects; put: (e: Effects) => void; slide: (e: Effects) => void }) {
  const same = (a: Effects) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(e).sort());
  const on = (label: string, key: keyof Effects, value: Effects[keyof Effects]) =>
    <Check label={label} checked={!!e[key]} onChange={(v) => put({ ...e, [key]: v ? value : undefined })} />;
  return (
    <Section title="Effects" extra={Object.keys(e).length > 0 && <button onClick={() => put({})}>Remove all</button>}>
      <div className="row chips">{EFFECT_PRESETS.map((p) => <button key={p.name} aria-pressed={same(p.effects)} onClick={() => put(structuredClone(p.effects))}>{p.name}</button>)}</div>
      {on('Two colours', 'duotone', ['#0b4f6c', '#ff9ad5'])}
      {e.duotone && <>
        <Color label="Shadow tone" value={e.duotone[0]} onChange={(c) => slide({ ...e, duotone: [c, e.duotone![1]] })} />
        <Color label="Highlight tone" value={e.duotone[1]} onChange={(c) => slide({ ...e, duotone: [e.duotone![0], c] })} />
      </>}
      {on('Video tape', 'tape', 0.5)}
      {!!e.tape && <Slider label="Wear" min={5} max={100} unit="%" value={e.tape * 100} onChange={(v) => slide({ ...e, tape: v / 100 })} />}
      {on('Colour shift', 'shift', 5)}
      {!!e.shift && <Slider label="Distance" min={1} max={40} step={0.5} value={e.shift} onChange={(v) => slide({ ...e, shift: v })} />}
      {on('Scanlines', 'scanlines', { count: 240, amount: 0.3 })}
      {e.scanlines && <>
        <Slider label="Lines" min={40} max={500} step={5} value={e.scanlines.count} onChange={(count) => slide({ ...e, scanlines: { ...e.scanlines!, count } })} />
        <Slider label="Darkness" min={5} max={100} unit="%" value={e.scanlines.amount * 100} onChange={(v) => slide({ ...e, scanlines: { ...e.scanlines!, amount: v / 100 } })} />
      </>}
      {on('Dithered pixels', 'dither', { cells: 220, levels: 4 })}
      {e.dither && <>
        <Slider label="Pixels" min={40} max={600} step={5} value={e.dither.cells} onChange={(cells) => slide({ ...e, dither: { ...e.dither!, cells } })} />
        <Slider label="Shades" min={2} max={12} value={e.dither.levels} onChange={(levels) => slide({ ...e, dither: { ...e.dither!, levels } })} />
      </>}
      {on('Halftone dots', 'halftone', { cells: 110 })}
      {e.halftone && <Slider label="Dots" min={30} max={300} step={5} value={e.halftone.cells} onChange={(cells) => slide({ ...e, halftone: { cells } })} />}
      {on('Grain', 'grain', 0.2)}
      {!!e.grain && <Slider label="Amount" min={1} max={100} unit="%" value={e.grain * 100} onChange={(v) => slide({ ...e, grain: v / 100 })} />}
    </Section>
  );
}

function PatternProps({ l, put, slide }: { l: PatternLayer; put: Put; slide: Put }) {
  const f = (g: (d: PatternLayer) => void): ((d: Layer) => void) => (d) => { if (d.type === 'pattern') g(d); };
  const { name, count, weight } = PATTERNS[l.pattern];
  return (
    <Section title={name}>
      {count && <Slider label={count[0]} min={count[1]} max={count[2]} step={count[3]} value={l.count} onChange={(v) => slide(f((d) => { d.count = v; }))} />}
      {weight && <Slider label={weight[0]} min={weight[1]} max={weight[2]} step={weight[3]} unit={weight[4]} value={l.weight} onChange={(v) => slide(f((d) => { d.weight = v; }))} />}
      <PaintEditor value={l.fill} onChange={(p) => slide(f((d) => { d.fill = p!; }))} />
      {l.opacity === 1 && l.pattern === 'lines' && <button onClick={() => put(f((d) => { d.opacity = 0.35; }))}>Make see-through</button>}
    </Section>
  );
}

function Typography({ l, put, slide }: { l: (TextLayer | TracklistLayer) & TextStyle; put: Put; slide: Put }) {
  useStore((s) => s.epoch);
  const fonts = useStore((s) => s.project.fonts);
  const families = fontFamilies();
  const own = families.find((f) => f.family === l.font.family);
  const t = (f: (d: TextLayer | TracklistLayer) => void): ((d: Layer) => void) => (d) => { if (d.type === 'text' || d.type === 'tracklist') f(d); };
  const weights = [...new Set((own?.variants ?? [l.font]).filter((v) => !v.italic || !own?.variants.some((x) => !x.italic)).map((v) => v.weight))].sort((a, b) => a - b);
  const weightName = (w: number) => ({ 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' } as Record<number, string>)[w] ?? String(w);
  const album = useStore((s) => s.project.album);
  const fitted = fittingSize(l, album);
  const missing = fonts.filter(isMissing);
  return (
    <Section title="Type" extra={<FileButton accept=".ttf,.otf" multiple onFiles={importFonts}>Add font…</FileButton>}>
      <label className="field"><span>Font</span>
        <select value={l.font.family} onChange={(e) => put(t((d) => { d.font = { family: e.target.value, italic: d.font.italic, weight: matchFont({ ...d.font, family: e.target.value })?.weight ?? d.font.weight }; }))}>
          {!own && <option value={l.font.family}>{l.font.family} (missing)</option>}
          <optgroup label="Japanese and Latin">{families.filter((f) => JAPANESE.has(f.family)).map((f) => <option key={f.family}>{f.family}</option>)}</optgroup>
          <optgroup label="Latin">{families.filter((f) => !JAPANESE.has(f.family)).map((f) => <option key={f.family}>{f.family}</option>)}</optgroup>
        </select></label>
      <label className="field"><span>Weight</span>
        <select value={l.font.weight} onChange={(e) => put(t((d) => { d.font.weight = +e.target.value; }))}>
          {!weights.includes(l.font.weight) && <option value={l.font.weight}>{weightName(l.font.weight)}</option>}
          {weights.map((w) => <option key={w} value={w}>{weightName(w)}</option>)}
        </select></label>
      <div className="row">
        <button aria-pressed={l.font.italic} title={needsSlant({ ...l.font, italic: true }) ? 'This font has no italic of its own, so its letters are slanted.' : 'Italic'} onClick={() => put(t((d) => { d.font.italic = !d.font.italic; }))}><i>Italic</i></button>
        <button aria-pressed={!!l.wide} title="Shows Latin letters and digits in the wide forms used beside Japanese text. The words themselves do not change." onClick={() => put(t((d) => { if (d.wide) delete d.wide; else d.wide = true; }))}>Ｆｕｌｌｗｉｄｔｈ</button>
        <button aria-pressed={!!l.caps} title="Shows every letter as a capital. The words themselves do not change." onClick={() => put(t((d) => { if (d.caps) delete d.caps; else d.caps = true; }))}>All caps</button>
        <button disabled={fitted === null || fitted === l.size} title="Shrinks the type until everything fits its frame" onClick={() => put(t((d) => { d.size = fitted!; }))}>Shrink to fit</button>
      </div>
      {missing.map((f) => <p key={f.sha} className="severe">{f.family} ({f.fileName}) is missing. Add the font file again to restore it.</p>)}
      <div className="grid">
        <Num label="Size" unit="pt" value={l.size} min={1} max={800} step={0.5} onChange={(v) => put(t((d) => { d.size = v; }))} />
        <Num label="Line" unit="×" value={l.lineHeight} min={0.5} max={5} step={0.05} onChange={(v) => put(t((d) => { d.lineHeight = v; }))} />
        <Num label="Tracking" unit="‰" value={l.tracking} min={-500} max={2000} step={5} onChange={(v) => put(t((d) => { d.tracking = v; }))} />
      </div>
      <label className="field"><span>Align</span>
        <select value={l.align} onChange={(e) => put(t((d) => { d.align = e.target.value as TextStyle['align']; }))}>
          {l.type === 'text' && l.vertical ? <><option value="left">Top</option><option value="center">Centre</option><option value="right">Bottom</option></> : <><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></>}
        </select></label>
      <PaintEditor value={l.fill} onChange={(p) => slide(t((d) => { d.fill = p!; }))} />
      {l.fill.type !== 'solid' && <Check label="Stretch the gradient over the letters" checked={!!l.fillInk} onChange={(v) => put(t((d) => { if (v) d.fillInk = true; else delete d.fillInk; }))} />}
      <h3>Styles</h3>
      <div className="row chips">{TEXT_STYLES.map((s) => <button key={s.name} onClick={() => put(t(s.apply))}>{s.name}</button>)}</div>
    </Section>
  );
}

function TextProps({ l, put, slide }: { l: TextLayer; put: Put; slide: Put }) {
  const album = useStore((s) => s.project.album);
  const text = (f: (d: TextLayer) => void): ((d: Layer) => void) => (d) => { if (d.type === 'text') f(d); };
  return (
    <>
      <Section title="Text">
        <textarea aria-label="Text" rows={3} value={displayText(l, album)} spellCheck={false} onBlur={endGesture}
          onChange={(e) => { const v = e.target.value; slide(text((d) => { d.text = v; if (d.link) d.link.active = false; })); }} />
        <LinkState l={l} />
        <label className="field"><span>Direction</span>
          <select value={l.vertical ? 'v' : 'h'} onChange={(e) => put(text((d) => { const v = e.target.value === 'v'; if (v !== d.vertical) { const cx = d.x + d.w / 2, cy = d.y + d.h / 2; [d.w, d.h] = [d.h, d.w]; d.x = cx - d.w / 2; d.y = cy - d.h / 2; } d.vertical = v; }))}>
            <option value="h">Horizontal</option><option value="v">Vertical, columns right to left</option>
          </select></label>
        <label className="field"><span>{l.vertical ? 'Columns' : 'Place'}</span>
          <select value={l.valign} onChange={(e) => put(text((d) => { d.valign = e.target.value as TextLayer['valign']; }))}>
            <option value="top">{l.vertical ? 'Right' : 'Top'}</option><option value="middle">Middle</option><option value="bottom">{l.vertical ? 'Left' : 'Bottom'}</option>
          </select></label>
      </Section>
      <Typography l={l} put={put} slide={slide} />
    </>
  );
}

export function LinkState({ l }: { l: TextLayer }) {
  if (!l.link) {
    return (
      <label className="field"><span>Link to</span>
        <select value="" onChange={(e) => { const f = e.target.value as AlbumField; if (f) edit(patch(l.id, (d) => { d.link = { fields: [f], separator: ' ', active: true }; })); }}>
          <option value="">Not linked</option>{Object.entries(FIELD_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select></label>
    );
  }
  const names = l.link.fields.map((f) => FIELD_NAMES[f].toLowerCase()).join(l.link.first ? ', or else ' : ', ');
  return l.link.active
    ? <p className="fact">Linked to {names}. <button className="link" onClick={() => edit(patch(l.id, (d) => { d.text = displayText(d, useStore.getState().project.album); delete d.link; }))}>Unlink</button></p>
    : <p className="fact">Edited by hand. <button className="link" onClick={() => edit(patch(l.id, (d) => { d.link!.active = true; }))}>Relink to {names}</button></p>;
}
const patch = (id: string, f: (d: TextLayer) => void) => (p: import('../model/types').Project) => {
  const visit = (ls: Layer[]) => { for (const l of ls) { if (l.id === id && l.type === 'text') f(l); if (l.type === 'group') visit(l.children); } };
  p.surfaces.forEach((s) => visit(s.layers));
};

function TracklistProps({ l, put, slide }: { l: TracklistLayer; put: Put; slide: Put }) {
  const t = (f: (d: TracklistLayer) => void): ((d: Layer) => void) => (d) => { if (d.type === 'tracklist') f(d); };
  return (
    <>
      <Section title="Tracklist">
        <p className="fact">Edit the tracks in the Album panel.</p>
        <Check label="Numbers" checked={l.numbers} onChange={(v) => put(t((d) => { d.numbers = v; }))} />
        <Check label="Artists" checked={l.artists} onChange={(v) => put(t((d) => { d.artists = v; }))} />
        <Check label="Durations" checked={l.durations} onChange={(v) => put(t((d) => { d.durations = v; }))} />
        <Check label="Side by side" checked={!!l.inline} onChange={(v) => put(t((d) => { if (v) d.inline = true; else delete d.inline; }))} />
        <Check label="Two columns" disabled={!!l.inline} checked={l.columns === 2} onChange={(v) => put(t((d) => { d.columns = v ? 2 : 1; }))} />
      </Section>
      <Typography l={l} put={put} slide={slide} />
    </>
  );
}

export function BarcodeProps({ digits, onChange }: { digits: string; onChange: (d: string) => void }) {
  const [text, setText] = useState(digits);
  const r = normalizeEan(text);
  const put = () => { if ('digits' in r) { setText(r.digits); if (r.digits !== digits) onChange(r.digits); } };
  return (
    <Section title="EAN-13 barcode">
      <label className="field"><span>Digits</span><input value={text} inputMode="numeric" onChange={(e) => setText(e.target.value)} onBlur={put} onKeyDown={(e) => { if (e.key === 'Enter') put(); }} /></label>
      <p className={'error' in r ? 'severe' : 'fact'}>{'error' in r ? r.error : 'Enter 12 digits to have the check digit worked out.'}</p>
    </Section>
  );
}
