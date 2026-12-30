import type { Album, AlbumField, TextLayer, TextLink, Track } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const FIELD_NAMES: Record<AlbumField, string> = {
  artist: 'Artist', title: 'Title', catalog: 'Catalogue number', label: 'Label', year: 'Year',
  credits: 'Credits', copyright: 'Copyright',
  titleJp: 'Japanese title', artistJp: 'Japanese artist', price: 'Price',
};

export const linkedText = (link: TextLink, album: Album) => {
  if (link.needs && !album[link.needs].trim()) return link.sample || '';
  const filled = link.fields.map((f) => album[f].trim()).filter(Boolean);
  return (link.first ? filled[0] : filled.join(link.separator)) || link.sample || '';
};

/** Ａ Ｅ Ｓ Ｔ Ｈ Ｅ Ｔ Ｉ Ｃ: the fullwidth form of every ASCII character. */
export const fullwidth = (s: string) => s.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, '\u3000');

/** The letters as they are drawn, after the all caps and fullwidth options. */
export const styledText = (l: { wide?: boolean; caps?: boolean }, s: string) => { const t = l.caps ? s.toUpperCase() : s; return l.wide ? fullwidth(t) : t; };

export const displayText = (l: TextLayer, album: Album) => (l.link?.active ? linkedText(l.link, album) : l.text);

export function formatDuration(seconds: number | null): string {
  if (seconds === null) return '';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export function parseDuration(text: string): number | null {
  const m = /^(?:(\d+):)?(\d+):([0-5]\d)$/.exec(text.trim());
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Reads 2, "2" and "2/12" as 2. */
export function parseNumber(v: unknown): number | null {
  const n = parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Disc, then track number. Tracks without a number follow in natural filename order. */
export function sortTracks(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) =>
    a.disc - b.disc
    || (a.number ?? Infinity) - (b.number ?? Infinity)
    || natural.compare(a.source ?? a.title, b.source ?? b.title));
}

/** Accepts lines such as "1. Song - 3:45", "02 Song 3:45" and "Song". */
export function parseTracklist(text: string): Track[] {
  let disc = 1, next = 1;
  const out: Track[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    const heading = /^(?:disc|disk|cd)\s*(\d+)\s*:?$/i.exec(line);
    if (heading) { disc = Number(heading[1]); next = 1; continue; }
    let duration: number | null = null;
    const time = /[\s\-–—([]*((?:\d+:)?\d{1,3}:[0-5]\d)[)\]]?$/.exec(line);
    if (time && time.index > 0) { duration = parseDuration(time[1]); line = line.slice(0, time.index).trim(); }
    let number = next;
    const lead = /^(\d{1,3})(?:\s*[.):\-–]\s*|\t+|\s{2,})(.+)$/.exec(line) ?? /^(0\d)\s+(.+)$/.exec(line);
    if (lead) { number = Number(lead[1]); line = lead[2].trim(); }
    next = number + 1;
    out.push({ id: uid(), disc, number, title: line, artist: '', duration, edited: true });
  }
  return out;
}

export function discTotals(tracks: Track[]): { disc: number; seconds: number; complete: boolean }[] {
  const discs = [...new Set(tracks.map((t) => t.disc))].sort((a, b) => a - b);
  return discs.map((disc) => {
    const own = tracks.filter((t) => t.disc === disc);
    return { disc, seconds: own.reduce((s, t) => s + Math.round(t.duration ?? 0), 0), complete: own.every((t) => t.duration !== null) };
  });
}

/** Merges newly read tracks into the list by file name. Hand-edited tracks stay as they are unless `replaceEdits`. */
export function mergeTracks(current: Track[], incoming: Track[], replaceEdits: boolean): Track[] {
  const fresh = new Map(incoming.map((t) => [t.source, t]));
  const merged = current.map((t) => {
    const n = t.source ? fresh.get(t.source) : undefined;
    if (!n) return t;
    fresh.delete(t.source);
    return t.edited && !replaceEdits ? t : { ...n, id: t.id };
  });
  if (fresh.size === 0 && !replaceEdits) return merged;
  return sortTracks([...merged, ...fresh.values()]);
}
