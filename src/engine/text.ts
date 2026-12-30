import * as hb from 'harfbuzzjs';
import { discTotals, displayText, formatDuration, styledText } from '../model/album';
import type { Album, FontRef, TextLayer, TextStyle, TracklistLayer } from '../model/types';
import { fontEpoch, getFont, JP_FALLBACK, needsSlant, type LoadedFont } from './fonts';
import type { Cmd, Path } from './path';

export const PT = 25.4 / 72;
export interface TextLayout { path: Path; missing: string[]; overflow: boolean; pending: boolean; lines: number; /** One path per line, for gradients that run over each line. */ parts?: Path[] }

type Glyph = { id: number; adv: number; dx: number; dy: number; cluster: number };
interface Run { face: LoadedFont; slant: number; glyphs: Glyph[]; width: number }

/** Lean of slanted text, as a fraction of height: about 12°, close to most drawn italics. */
const SLANT = 0.21;

const glyphPaths = new WeakMap<LoadedFont, Map<number, { type: string; values: number[] }[]>>();
function glyphPath(face: LoadedFont, id: number) {
  let cache = glyphPaths.get(face);
  if (!cache) glyphPaths.set(face, (cache = new Map()));
  let p = cache.get(id);
  if (!p) cache.set(id, (p = face.font.glyphToJson(id)));
  return p;
}

/** Appends a glyph; `map` places font units (y up) on the page. */
function addGlyph(out: Path, face: LoadedFont, id: number, map: (x: number, y: number) => [number, number]) {
  for (const { type, values } of glyphPath(face, id)) {
    const cmd: (string | number)[] = [type];
    for (let i = 0; i < values.length; i += 2) cmd.push(...map(values[i], values[i + 1]));
    out.push(cmd as unknown as Cmd);
  }
}

const JOINERS = /[\s\p{M}\u200c\u200d\ufe00-\ufe0f]/u;
const CJK = /[\u1100-\u11ff\u2e80-\u303f\u3040-\u30ff\u3100-\u33ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff01-\uff60\uffe0-\uffe6\u2026\u2025\u2014\u2015\u{20000}-\u{3ffff}]/u;
const NO_START = /^[、。，．,.・：；:;？！?!゛゜ヽヾゝゞ々ー」』）〕］｝〉》】)\]}’”…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ]/u;
const NO_END = /[「『（〔［｛〈《【([{‘“]$/u;

class Shaper {
  missing = new Set<string>();
  pending = false;
  readonly primary: LoadedFont | null;
  private readonly slanted: boolean;
  constructor(private ref: FontRef) {
    this.slanted = needsSlant(ref);
    this.primary = getFont(ref);
    if (!this.primary) this.pending = true;
  }

  /** Splits text into spans that one face can draw. */
  private spans(text: string): { face: LoadedFont; text: string }[] {
    const out: { face: LoadedFont; text: string }[] = [];
    if (!this.primary) return out;
    for (const ch of text) {
      const cp = ch.codePointAt(0)!;
      const last = out[out.length - 1];
      let face = this.primary;
      if (last && JOINERS.test(ch)) face = last.face;
      else if (!face.chars.has(cp) && !JOINERS.test(ch)) {
        const jp = getFont({ family: JP_FALLBACK, weight: this.ref.weight >= 600 ? 700 : 400, italic: false });
        if (!jp) { this.pending = true; continue; }
        // Inter has symbols that the Japanese font lacks, such as ℗.
        const inter = jp.chars.has(cp) ? jp : getFont({ family: 'Inter', weight: this.ref.weight >= 600 ? 700 : 400, italic: this.ref.italic });
        if (!inter) { this.pending = true; continue; }
        if (inter.chars.has(cp)) face = inter;
        else this.missing.add(ch);
      }
      if (last?.face === face) last.text += ch;
      else out.push({ face, text: ch });
    }
    return out;
  }

  shape(text: string, vertical = false): Run[] {
    return this.spans(text).map(({ face, text: t }) => {
      const buf = new hb.Buffer();
      buf.addText(t);
      if (vertical) { buf.setDirection(hb.Direction.TTB); buf.setScript('Jpan'); }
      else buf.guessSegmentProperties();
      if (CJK.test(t)) buf.setLanguage('ja');
      hb.shape(face.font, buf);
      const infos = buf.getGlyphInfos(), pos = buf.getGlyphPositions();
      const glyphs = infos.map((g, i) => ({
        id: g.codepoint, cluster: g.cluster, dx: pos[i].xOffset / face.upem, dy: pos[i].yOffset / face.upem,
        adv: vertical ? 1 : pos[i].xAdvance / face.upem,
      }));
      // Borrowed Japanese glyphs have no italic, so they lean even beside a drawn italic.
      const drawn = face === this.primary ? !this.slanted : face === getFont({ family: 'Inter', weight: this.ref.weight >= 600 ? 700 : 400, italic: true });
      const slant = this.ref.italic && !drawn ? SLANT : 0;
      return { face, slant, glyphs, width: glyphs.reduce((s, g) => s + g.adv, 0) };
    });
  }

  width(text: string, size: number, track: number): number {
    let w = 0;
    for (const r of this.shape(text)) w += r.width * size + clusters(r) * track;
    return w;
  }

  /** Draws one horizontal line and returns its advance. `turned` rotates it a quarter turn clockwise. */
  draw(out: Path, text: string, x: number, baseline: number, size: number, track: number, turned = false): number {
    let pen = 0;
    for (const r of this.shape(text)) {
      // Leaning about half the capital height keeps centred text centred.
      const s = size / r.face.upem, k = r.slant, mid = (r.face.capHeight * r.face.upem) / 2;
      r.glyphs.forEach((g, i) => {
        const px = pen + g.dx * size, py = g.dy * size;
        addGlyph(out, r.face, g.id, turned
          ? (gx, gy) => [x + py + gy * s, baseline + px + (gx + k * (gy - mid)) * s]
          : (gx, gy) => [x + px + (gx + k * (gy - mid)) * s, baseline - py - gy * s]);
        pen += g.adv * size;
        if (r.glyphs[i + 1]?.cluster !== g.cluster) pen += track;
      });
    }
    return pen;
  }
}
const clusters = (r: Run) => new Set(r.glyphs.map((g) => g.cluster)).size;

/** Fullwidth Latin letters and digits form words, which stay together. */
const WIDE = /[\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/;

/** Pieces that a line may break between, with Japanese line-start and line-end rules applied. */
export function breakUnits(text: string): string[] {
  const units: string[] = [];
  let word = '';
  const flush = () => { if (word) units.push(word); word = ''; };
  for (const ch of text) {
    if (CJK.test(ch) && !WIDE.test(ch)) { flush(); units.push(ch); }
    else if (/\s/.test(ch) && ch !== '\u00a0') { word += ch; flush(); }
    else { if (word && /\s$/.test(word)) flush(); word += ch; if (ch === '-') flush(); }
  }
  flush();
  const out: string[] = [];
  for (const u of units) {
    const prev = out[out.length - 1];
    if (prev !== undefined && ((NO_START.test(u) && !/\s$/.test(prev)) || NO_END.test(prev))) out[out.length - 1] += u;
    else out.push(u);
  }
  return out;
}

function wrap(units: string[], limit: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const u of units) {
    if (line && measure((line + u).trimEnd()) > limit + 0.001) { lines.push(line.trimEnd()); line = u; }
    else line += u;
  }
  lines.push(line.trimEnd());
  return lines;
}

interface Block extends TextStyle { text: string; w: number; h: number; valign: TextLayer['valign']; vertical: boolean }
const start = (mode: string, room: number) => (mode === 'left' || mode === 'top' ? 0 : mode === 'right' || mode === 'bottom' ? room : room / 2);

function horizontal(b: Block, sh: Shaper): TextLayout {
  const size = b.size * PT, track = (b.tracking / 1000) * size, lh = size * b.lineHeight;
  const measure = (s: string) => Math.max(0, sh.width(s, size, track) - track);
  const lines = b.text.split('\n').flatMap((p) => wrap(breakUnits(p), b.w, measure));
  const parts: Path[] = [];
  const height = lines.length * lh;
  const top = start(b.valign, b.h - height);
  const cap = (sh.primary?.capHeight ?? 0.7) * size;
  let widest = 0;
  lines.forEach((line, i) => {
    const w = measure(line);
    widest = Math.max(widest, w);
    const part: Path = [];
    sh.draw(part, line, start(b.align, b.w - w), top + (i + 0.5) * lh + cap / 2, size, track);
    if (part.length) parts.push(part);
  });
  return {
    path: parts.flat(), parts, lines: lines.length, missing: [...sh.missing], pending: sh.pending,
    overflow: widest > b.w + 0.05 || (lines.length - 1) * lh + cap > b.h + 0.05,
  };
}

type VUnit = { kind: 'upright' | 'together' | 'turned'; text: string };
/** Kana and kanji stand upright, one or two digits share a cell, and longer Latin text is turned. */
export function verticalUnits(text: string): VUnit[] {
  const out: VUnit[] = [];
  for (const m of text.matchAll(/[\u0021-\u024f\u0370-\u04ff\u2010-\u2013\u2018-\u201d]+|\s|[\s\S]/gu)) {
    const t = m[0];
    if (/^(\d{1,2}|[!?]{1,2})$/.test(t)) out.push({ kind: 'together', text: t });
    else if (CJK.test(t)) out.push({ kind: 'upright', text: t });
    else out.push({ kind: 'turned', text: t });
  }
  return out;
}

function vertical(b: Block, sh: Shaper): TextLayout {
  const size = b.size * PT, track = (b.tracking / 1000) * size, pitch = size * b.lineHeight;
  const advance = (u: VUnit) => (u.kind === 'turned' ? sh.width(u.text, size, track) : size + track);
  const columns: { units: VUnit[]; length: number }[] = [];
  for (const para of b.text.split('\n')) {
    let col: { units: VUnit[]; length: number } = { units: [], length: 0 };
    columns.push(col);
    for (const u of verticalUnits(para)) {
      const a = advance(u);
      if (col.units.length && col.length + a - track > b.h + 0.001) {
        const next: typeof col = { units: [], length: 0 };
        // Carry characters over so that no column starts with closing punctuation or ends with an opening bracket.
        const carry = (first: string) => {
          const last = col.units[col.units.length - 1];
          return col.units.length > 1 && (NO_START.test(first) || NO_END.test(last.text));
        };
        let first = u.text;
        while (carry(first)) {
          const moved = col.units.pop()!;
          col.length -= advance(moved);
          next.units.unshift(moved);
          next.length += advance(moved);
          first = moved.text;
        }
        columns.push((col = next));
      }
      col.units.push(u);
      col.length += a;
    }
  }
  const path: Path = [];
  const width = columns.length * pitch;
  // `valign` moves the block of columns from the right (start) to the left (end).
  const right = b.w - start(b.valign, b.w - width);
  let longest = 0;
  const cap = (sh.primary?.capHeight ?? 0.7) * size;
  columns.forEach((col, i) => {
    const cx = right - (i + 0.5) * pitch;
    const length = Math.max(0, col.length - track);
    longest = Math.max(longest, length);
    let y = start(b.align, b.h - length);
    for (const u of col.units) {
      if (u.kind === 'turned') y += sh.draw(path, u.text, cx - cap / 2, y, size, track, true);
      else if (u.kind === 'together') {
        const natural = sh.width(u.text, size, 0);
        const fit = natural > size ? size / natural : 1;
        const part: Path = [];
        sh.draw(part, u.text, 0, 0, size, 0);
        const baseline = y + size / 2 + cap / 2, x = cx - (natural * fit) / 2;
        for (const cmd of part) path.push(cmd.map((v, k) => (typeof v === 'string' ? v : k % 2 ? x + v * fit : baseline + v)) as unknown as Cmd);
        y += size + track;
      } else {
        for (const run of sh.shape(u.text, true)) {
          const s = size / run.face.upem, k = run.slant, mid = 0.38 * run.face.upem;
          for (const g of run.glyphs) {
            const half = run.face.font.glyphHAdvance(g.id) / 2;
            const top = y;
            addGlyph(path, run.face, g.id, (gx, gy) => [cx + (gx - half + k * (gy - mid)) * s, top + 0.88 * size - gy * s]);
          }
        }
        y += size + track;
      }
    }
  });
  return {
    path, lines: columns.length, missing: [...sh.missing], pending: sh.pending,
    overflow: longest > b.h + 0.05 || (columns.length - 1) * pitch + size > b.w + 0.05,
  };
}

const cache = new Map<string, TextLayout>();
function cached(key: unknown[], make: () => TextLayout): TextLayout {
  const k = JSON.stringify([fontEpoch, ...key]);
  let v = cache.get(k);
  if (!v) {
    v = make();
    if (cache.size > 400) cache.clear();
    cache.set(k, v);
  }
  return v;
}

export function layoutBlock(b: Block): TextLayout {
  const { font, size, tracking, lineHeight, align, text, w, h, valign, vertical: v } = b;
  return cached([font, size, tracking, lineHeight, align, text, w, h, valign, v], () => (v ? vertical : horizontal)(b, new Shaper(font)));
}

const MIN_EDGE_SIZE = 4;
export function layoutText(l: TextLayer, album: Album): TextLayout {
  const words = displayText(l, album), b = { ...l, text: styledText(l, words) };
  let t = layoutBlock(b);
  if (!l.edge || l.vertical || words.includes('\n')) return t;
  // A case edge has room for one line. Wide spacing closes up first, then the type gets smaller.
  const tight = () => t.pending || (t.lines === 1 && !t.overflow);
  for (const k of [0.75, 0.5, 0.25, 0]) if (!tight() && l.tracking > 0) t = layoutBlock({ ...b, tracking: l.tracking * k });
  const tracking = Math.min(0, l.tracking);
  for (let size = l.size; !tight() && size > MIN_EDGE_SIZE;) t = layoutBlock({ ...b, tracking, size: (size = Math.max(MIN_EDGE_SIZE, size * 0.95)) });
  return t;
}

/** Splits items into as few rows as fit, with rows of about the same length. Returns the item numbers in each row. */
export function spreadRows(widths: number[], limit: number, gap: number): number[][] {
  const fill = (max: number) => {
    const rows: number[][] = [];
    let used = 0;
    widths.forEach((w, i) => {
      const row = rows[rows.length - 1];
      if (row && used + gap + w <= max + 0.001) { row.push(i); used += gap + w; } else { rows.push([i]); used = w; }
    });
    return rows;
  };
  let best = fill(limit), lo = Math.max(0, ...widths), hi = limit;
  for (let i = 0; i < 16 && lo < hi; i++) {
    const mid = (lo + hi) / 2, rows = fill(mid);
    if (rows.length <= best.length) { best = rows; hi = mid; } else lo = mid;
  }
  return best;
}

export function layoutTracklist(l: TracklistLayer, album: Album): TextLayout {
  const { font, size: pt, tracking, lineHeight, align, w, h, columns, numbers, artists, durations, wide: full, caps, inline } = l;
  return cached([font, pt, tracking, lineHeight, align, w, h, columns, numbers, artists, durations, full, caps, inline, album.tracks, album.artist], () => {
    const sh = new Shaper(font);
    const size = pt * PT, track = (tracking / 1000) * size, lh = size * lineHeight, gap = size * 0.7;
    const cap = (sh.primary?.capHeight ?? 0.7) * size;
    const measure = (s: string) => Math.max(0, sh.width(s, size, track) - track);
    const gutter = size * 2;
    if (inline) {
      const cells = album.tracks.map((t, i) => {
        const words = styledText(l, [numbers && t.number !== null ? `${t.number}.` : '', artists && t.artist ? `${t.artist} –` : '', t.title || 'Untitled', durations ? formatDuration(t.duration) : ''].filter(Boolean).join(' '));
        return { words, width: measure(words) };
      });
      const least = size * 1.6, rows = spreadRows(cells.map((c) => c.width), w, least);
      const path: Path = [], top = (h - rows.length * lh) / 2;
      let wide = false;
      rows.forEach((row, n) => {
        const own = row.map((i) => cells[i]), words = own.reduce((s, c) => s + c.width, 0);
        if (words + (own.length - 1) * least > w + 0.05) wide = true;
        const space = own.length > 1 ? (w - words) / (own.length - 1) : 0;
        let x = own.length > 1 ? 0 : start(align, w - words);
        for (const c of own) { sh.draw(path, c.words, x, top + (n + 0.5) * lh + cap / 2, size, track); x += c.width + space; }
      });
      return { path, lines: rows.length, missing: [...sh.missing], pending: sh.pending, overflow: wide || (rows.length - 1) * lh + cap > h + 0.05 };
    }
    const colW = columns === 2 ? (w - gutter) / 2 : w;
    const discs = discTotals(album.tracks).map((d) => d.disc);
    const numOf = (i: number) => String(album.tracks[i].number ?? '–');
    const numW = numbers ? Math.max(0, ...album.tracks.map((_, i) => measure(numOf(i)))) + gap : 0;
    const times = album.tracks.map((t) => formatDuration(t.duration));
    const timeW = durations ? Math.max(0, ...times.map(measure)) + gap : 0;
    const titleW = colW - numW - timeW;
    interface Row { lines: string[]; num: string; time: string; heading?: boolean }
    const rows: Row[] = [];
    for (const disc of discs) {
      if (discs.length > 1) rows.push({ lines: [`Disc ${disc}`], num: '', time: '', heading: true });
      album.tracks.forEach((t, i) => {
        if (t.disc !== disc) return;
        const by = t.artist && (artists || false) ? `${t.artist} – ` : '';
        rows.push({ lines: wrap(breakUnits(styledText(l, by + (t.title || 'Untitled'))), titleW, measure), num: numbers ? numOf(i) : '', time: durations ? times[i] : '' });
      });
    }
    const total = rows.reduce((s, r) => s + r.lines.length, 0);
    const split = columns === 2 ? Math.ceil(total / 2) : Infinity;
    const path: Path = [];
    let line = 0, col = 0, longest = 0, wide = false;
    rows.forEach((r) => {
      if (col === 0 && line > 0 && line + r.lines.length > split) { col = 1; line = 0; }
      const x = col * (colW + gutter);
      const baseline = (n: number) => (line + n + 0.5) * lh + cap / 2;
      if (r.num) sh.draw(path, r.num, x + numW - gap - measure(r.num), baseline(0), size, track);
      if (r.time) sh.draw(path, r.time, x + colW - measure(r.time), baseline(0), size, track);
      r.lines.forEach((t, n) => {
        const tw = measure(t);
        if (tw > titleW + 0.05) wide = true;
        sh.draw(path, t, x + (r.heading ? 0 : numW) + start(align, titleW - tw), baseline(n), size, track);
      });
      line += r.lines.length;
      longest = Math.max(longest, line);
    });
    return { path, lines: total, missing: [...sh.missing], pending: sh.pending, overflow: wide || (longest - 1) * lh + (lh + cap) / 2 > h + 0.05 };
  });
}
