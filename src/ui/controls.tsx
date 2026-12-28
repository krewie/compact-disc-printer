import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { GradientStop, Paint } from '../model/types';
import { dismiss, endGesture, useStore } from '../state/store';

/** A number box that commits on Enter or blur, and steps with the arrow keys. */
export function Num({ label, value, onChange, unit = 'mm', min = -10000, max = 10000, step = 1, digits = 2, disabled }: {
  label: string; value: number; onChange: (v: number) => void; unit?: string; min?: number; max?: number; step?: number; digits?: number; disabled?: boolean;
}) {
  const shown = String(+value.toFixed(digits));
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(shown); }, [shown]);
  const put = (raw: string) => {
    const v = parseFloat(raw.replace(',', '.'));
    if (!Number.isFinite(v)) { setText(shown); return; }
    const c = Math.min(max, Math.max(min, v));
    setText(String(+c.toFixed(digits)));
    if (c !== +shown) onChange(c);
  };
  return (
    <label className="num">
      <span>{label}</span>
      <input
        type="text" inputMode="decimal" value={text} disabled={disabled} aria-label={`${label}${unit ? ` in ${unit}` : ''}`}
        onFocus={(e) => { focused.current = true; e.target.select(); }} onChange={(e) => setText(e.target.value)}
        onBlur={(e) => { focused.current = false; put(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') put(e.currentTarget.value);
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); put(String((parseFloat(text) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1))); }
        }}
      />
      {unit && <i>{unit}</i>}
    </label>
  );
}

/** Live while dragging. The whole drag is one undo step. */
export function Slider({ label, value, onChange, min, max, step = 1, unit = '' }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string;
}) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} onPointerUp={endGesture} onKeyUp={endGesture} onBlur={endGesture} />
      <output>{Math.round(value * 100) / 100}{unit}</output>
    </label>
  );
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [text, setText] = useState(value);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => setText(value), [value]);
  // React's onChange fires on every step. The native change event marks the end of the choice.
  useEffect(() => { const el = picker.current!; el.addEventListener('change', endGesture); return () => el.removeEventListener('change', endGesture); }, []);
  const put = (t: string) => { const h = `#${t.replace('#', '').toLowerCase()}`; if (/^#[0-9a-f]{6}$/.test(h)) { onChange(h); endGesture(); } else setText(value); };
  return (
    <div className="color">
      <input ref={picker} type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      <input type="text" aria-label={`${label} hex code`} value={text} maxLength={7} onChange={(e) => setText(e.target.value)} onBlur={(e) => put(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') put(e.currentTarget.value); }} />
      <button className="icon" title="Pick a colour from the canvas" aria-label="Pick a colour from the canvas" onClick={() => useStore.setState({ eyedropper: (h) => { onChange(h); endGesture(); } })}><Icon name="pick" /></button>
    </div>
  );
}

const firstColor = (p: Paint | null) => (!p ? '#111111' : p.type === 'solid' ? p.color : p.stops[0].color);
export function PaintEditor({ value, onChange, optional }: { value: Paint | null; onChange: (p: Paint | null) => void; optional?: boolean }) {
  const kind = value?.type ?? 'none';
  const setKind = (k: string) => {
    if (k === 'none') onChange(null);
    else if (k === 'solid') onChange({ type: 'solid', color: firstColor(value) });
    else {
      const stops: GradientStop[] = value && value.type !== 'solid' ? value.stops : [{ offset: 0, color: firstColor(value) }, { offset: 1, color: '#ffffff' }];
      onChange(k === 'linear' ? { type: 'linear', angle: 90, stops } : { type: 'radial', stops });
    }
    endGesture();
  };
  const stops = value && value.type !== 'solid' ? value.stops : [];
  const patch = (i: number, s: Partial<GradientStop>) => { if (value && value.type !== 'solid') onChange({ ...value, stops: stops.map((x, k) => (k === i ? { ...x, ...s } : x)) }); };
  return (
    <div className="paint">
      <select aria-label="Fill type" value={kind} onChange={(e) => setKind(e.target.value)}>
        {optional && <option value="none">No fill</option>}
        <option value="solid">Solid colour</option><option value="linear">Linear gradient</option><option value="radial">Radial gradient</option>
      </select>
      {value?.type === 'solid' && <Color label="Fill colour" value={value.color} onChange={(color) => onChange({ type: 'solid', color })} />}
      {value?.type === 'linear' && <Slider label="Angle" min={-180} max={180} unit="°" value={value.angle} onChange={(angle) => onChange({ ...value, angle })} />}
      {stops.map((s, i) => (
        <div className="stop" key={i}>
          <Color label={`Stop ${i + 1} colour`} value={s.color} onChange={(color) => patch(i, { color })} />
          <Slider label="Position" min={0} max={100} unit="%" value={s.offset * 100} onChange={(v) => patch(i, { offset: v / 100 })} />
          <Slider label="Opacity" min={0} max={100} unit="%" value={(s.alpha ?? 1) * 100} onChange={(v) => patch(i, { alpha: v / 100 })} />
          {stops.length > 2 && <button onClick={() => { if (value && value.type !== 'solid') onChange({ ...value, stops: stops.filter((_, k) => k !== i) }); endGesture(); }}>Remove stop</button>}
        </div>
      ))}
      {stops.length > 0 && stops.length < 8 && <button onClick={() => { if (value && value.type !== 'solid') onChange({ ...value, stops: [...stops, { offset: 0.5, color: stops[0].color }] }); endGesture(); }}>Add stop</button>}
    </div>
  );
}

export const Check = ({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
  <label className="check"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{label}</label>
);

export function Section({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return <section className="section"><header><h3>{title}</h3>{extra}</header>{children}</section>;
}

/** Also drawn inside each dialog, because a modal dialog covers the rest of the page. */
export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return <div className="toasts" role="status">{toasts.map((t) => <div key={t.id} className={t.kind}><span>{t.text}</span><button className="icon" aria-label="Dismiss" onClick={() => dismiss(t.id)}><Icon name="close" /></button></div>)}</div>;
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
      <div className="body">{children}</div>
      {footer && <footer>{footer}</footer>}
      <Toasts />
    </dialog>
  );
}

export function FileButton({ children, accept, multiple, folder, onFiles, className, title }: {
  children: ReactNode; accept?: string; multiple?: boolean; folder?: boolean; onFiles: (f: File[]) => void; className?: string; title?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className={className} title={title} onClick={() => ref.current!.click()}>{children}</button>
      <input ref={ref} type="file" hidden accept={accept} multiple={multiple || folder} {...(folder ? { webkitdirectory: '' } : {})}
        onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onFiles(f); }} />
    </>
  );
}

const ICONS: Record<string, string> = {
  undo: 'M6 4 2.5 7.5 6 11M3 7.5h6.5a4 4 0 0 1 0 8H7', redo: 'M12 4l3.5 3.5L12 11M15 7.5H8.5a4 4 0 0 0 0 8H11',
  eye: 'M1.5 9S4 4 9 4s7.5 5 7.5 5-2.5 5-7.5 5S1.5 9 1.5 9ZM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', eyeoff: 'M2 2l14 14M7 4.3A7 7 0 0 1 9 4c5 0 7.5 5 7.5 5a13 13 0 0 1-2 2.6M4.500 5.700A12 12 0 0 0 1.500 9S4 14 9 14a7 7 0 0 0 3-.7',
  lock: 'M4 8h10v7H4zM6 8V5.500a3 3 0 0 1 6 0V8', unlock: 'M4 8h10v7H4zM6 8V5.500a3 3 0 0 1 5.800-1',
  close: 'M4 4l10 10M14 4 4 14', pick: 'M11 3.500 14.500 7M9.500 5l3.500 3.500M11 6.500l-6.500 6.500-2 2.500 2.500-2L11.500 7',
  text: 'M4 5V3.500h10V5M9 3.500v11M7 14.500h4', rect: 'M3 4.500h12v9H3z', ellipse: 'M9 4c3.900 0 7 2.200 7 5s-3.100 5-7 5-7-2.200-7-5 3.100-5 7-5Z', line: 'M3 14 15 4',
  image: 'M2.500 3.500h13v11h-13zM2.500 12l4-4 4 4 2-2 3 3M12 7.500a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z', tracks: 'M3 5h1M3 9h1M3 13h1M7 5h8M7 9h8M7 13h8', barcode: 'M3 4v10M5.500 4v10M7 4v10M10 4v10M12 4v10M13.200 4v10M15.500 4v10',
  left: 'M3 2.500v13M5.500 5h9v3h-9zM5.500 10.500h6v3h-6z', hcenter: 'M9 2.500v13M4 5h10v3H4zM6 10.500h6v3H6z', right: 'M15 2.500v13M3.500 5h9v3h-9zM6.500 10.500h6v3h-6z',
  top: 'M2.500 3h13M5 5.500v9h3v-9zM10.500 5.500v6h3v-6z', vcenter: 'M2.500 9h13M5 4v10h3V4zM10.500 6v6h3V6z', bottom: 'M2.500 15h13M5 3.500v9h3v-9zM10.500 6.500v6h3v-6z',
  distx: 'M2.500 3v12M15.500 3v12M7 5.500h4v7H7z', disty: 'M3 2.500h12M3 15.500h12M5.500 7h7v4h-7z', up: 'M9 14V4M5 8l4-4 4 4', down: 'M9 4v10M5 10l4 4 4-4', trash: 'M3.500 5h11M7 5V3.500h4V5M5 5l.700 10h6.600L13 5', copy: 'M6 6h9v9H6zM12 6V3H3v9h3', grip: 'M7 5v.01M11 5v.01M7 9v.01M11 9v.01M7 13v.01M11 13v.01',
};
export const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d={ICONS[name]} /></svg>;
export const IconButton = ({ name, label, onClick, active, disabled }: { name: string; label: string; onClick: () => void; active?: boolean; disabled?: boolean }) => (
  <button className={`icon${active ? ' active' : ''}`} title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}><Icon name={name} /></button>
);
