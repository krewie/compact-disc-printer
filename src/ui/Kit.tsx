import { useEffect, useRef, useState } from 'react';
import { CanvasPainter } from '../engine/canvasPainter';
import { drawLayer, layerBounds } from '../engine/scene';
import { surfaceOf } from '../model/factory';
import { bleedRect, getGeometry } from '../model/geometry';
import { BACKGROUNDS, box, kitPattern, LABELS, OBI_PARTS, PATTERN_KINDS, WINDOWS } from '../model/kit';
import { PATTERNS } from '../engine/patterns';
import { shiftLayer } from '../model/migrate';
import type { Layer, Paint } from '../model/types';
import { addLayers, edit, select, useStore } from '../state/store';
import { Color, Section } from './controls';
import { viewCentre } from './Stage';

const W = 68, H = 52;
/** Puts a part in the middle of the view, shrunk only if it is larger than the piece. */
function place(l: Layer) {
  const { project, surface } = useStore.getState();
  const g = getGeometry(project, surface), c = viewCentre(), b = layerBounds(l);
  const x = Math.min(g.w, Math.max(0, c.x)), y = Math.min(g.h, Math.max(0, c.y));
  addLayers([shiftLayer(l, x - b.x - b.w / 2, y - b.y - b.h / 2)]);
}
/** A background goes behind everything that is already there. */
function placeBackground(name: string, fill: Paint) {
  const { project, surface } = useStore.getState();
  const r = bleedRect(getGeometry(project, surface));
  const l = box(r.x, r.y, r.w, r.h, structuredClone(fill), { name });
  edit((p) => { surfaceOf(p, surface).layers.unshift(l); });
  select([l.id]);
}
const css = (p: Paint) => (p.type === 'solid' ? p.color : p.type === 'linear' ? `linear-gradient(${p.angle + 90}deg, ${p.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(', ')})` : p.stops[0].color);

function Item({ name, make, on }: { name: string; make: () => Layer; on?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { project, epoch } = useStore();
  const layer = make();
  // Ids are new on every call, so compare everything else.
  const key = JSON.stringify(layer, (k, v) => (k === 'id' ? undefined : v));
  useEffect(() => {
    const el = ref.current!, dpr = window.devicePixelRatio || 1, b = layerBounds(layer);
    el.width = W * dpr; el.height = H * dpr;
    const g = el.getContext('2d')!, k = Math.min((W - 8) / b.w, (H - 8) / b.h) * dpr;
    g.setTransform(k, 0, 0, k, (W * dpr) / 2 - (b.x + b.w / 2) * k, (H * dpr) / 2 - (b.y + b.h / 2) * k);
    drawLayer(new CanvasPainter(g), layer, project, getGeometry(project, 'front'));
  }, [key, epoch]);
  return <button title={`Add ${name.toLowerCase()}`} onClick={() => place(make())}><canvas ref={ref} style={on ? { background: on } : undefined} />{name}</button>;
}

export function Kit() {
  const [ink, setInk] = useState('#1d2a5b');
  return (
    <>
      <Section title="Templates">
        <p className="hint">Fill the whole package in one style, using your album details.</p>
        <button className="primary" onClick={() => useStore.setState({ dialog: 'templates' })}>Choose a template…</button>
      </Section>
      <Section title="Backgrounds"><div className="kit">{BACKGROUNDS.map((b) => <button key={b.name} title={`Use ${b.name.toLowerCase()} as the background`} onClick={() => placeBackground(b.name, b.fill)}><span className="swatch" style={{ background: css(b.fill) }} />{b.name}</button>)}</div></Section>
      <Section title="Shapes and patterns"><div className="kit">{PATTERN_KINDS.map((k) => <Item key={k} name={PATTERNS[k].name} make={() => kitPattern(k)} />)}</div></Section>
      <Section title="Windows">
        <p className="hint">Each window is a group. Ungroup it to change its parts.</p>
        <div className="kit">{WINDOWS.map((w) => <Item key={w.name} name={w.name} make={w.make} />)}</div>
      </Section>
      <Section title="Obi details and label logos">
        <p className="hint">Prices, catalogue numbers and label names follow the Album panel. Until you fill those in, they show an invented example.</p>
        <Color label="Ink colour" value={ink} onChange={setInk} />
        <div className="kit">
          {OBI_PARTS.map((o) => <Item key={o.name} name={o.name} on="#f1ede2" make={() => o.make(ink)} />)}
          {LABELS.map((o) => <Item key={o.name} name={o.name} on="#f1ede2" make={() => o.make(ink)} />)}
        </div>
      </Section>
    </>
  );
}
