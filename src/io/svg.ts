const BLOCKED = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'handler', 'listener']);
const localRef = (v: string) => /^\s*(#|data:image\/(png|jpe?g|webp|gif);)/i.test(v);

/** Removes anything in an SVG that could run code or reach outside the file. */
export function sanitizeSvg(source: string): { svg: string; removed: string[] } {
  const doc = new DOMParser().parseFromString(source.replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?[^>]*>/i, ''), 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.querySelector('parsererror') || root.localName !== 'svg') throw new Error('This SVG file is damaged or is not an SVG.');
  const removed = new Set<string>();
  const cleanCss = (css: string) => css
    .replace(/@import[^;]*;?/gi, () => { removed.add('external stylesheets'); return ''; })
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (all, _q, ref) => (localRef(ref) ? all : (removed.add('external links'), 'none')));
  for (const el of [...root.querySelectorAll('*'), root]) {
    const tag = el.localName.toLowerCase();
    if (BLOCKED.has(tag)) { removed.add(tag === 'script' ? 'scripts' : `${tag} elements`); el.remove(); continue; }
    if (tag === 'style') el.textContent = cleanCss(el.textContent ?? '');
    for (const a of [...el.attributes]) {
      const name = a.localName.toLowerCase();
      if (name.startsWith('on')) { removed.add('event handlers'); el.removeAttributeNode(a); }
      else if (name === 'href' || name === 'src') {
        if (tag !== 'a' && !localRef(a.value)) removed.add('external links');
        if (!localRef(a.value)) el.removeAttributeNode(a);
      } else if (/url\(/i.test(a.value)) a.value = cleanCss(a.value);
    }
  }
  // Browsers need an intrinsic size to draw an SVG onto a canvas.
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const abs = (v: string | null) => (v && !v.includes('%') ? parseFloat(v) : NaN);
  const w = abs(root.getAttribute('width')) || box[2] || 300, h = abs(root.getAttribute('height')) || box[3] || 300;
  if (!root.hasAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  root.setAttribute('width', String(w));
  root.setAttribute('height', String(h));
  return { svg: new XMLSerializer().serializeToString(doc), removed: [...removed] };
}
