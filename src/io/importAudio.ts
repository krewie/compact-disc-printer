import { parseBlob } from 'music-metadata';
import { addAsset } from '../engine/assets';
import { parseNumber, sortTracks, uid } from '../model/album';
import type { Album, AssetMeta, Track } from '../model/types';

export interface AudioImport {
  tracks: Track[]; album: Partial<Album>; covers: AssetMeta[]; problems: string[];
}
export const isAudio = (f: File) => /\.(flac|mp3)$/i.test(f.name);
const stem = (name: string) => name.replace(/\.[^.]+$/, '');
const pathOf = (f: File) => f.webkitRelativePath || f.name;

/** Uses the most common value, so one odd file does not rename the album. */
function common(values: (string | undefined)[]): string | undefined {
  const n = new Map<string, number>();
  for (const v of values) if (v?.trim()) n.set(v.trim(), (n.get(v.trim()) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export async function readAudio(files: File[], progress?: (done: number, total: number) => void): Promise<AudioImport> {
  const audio = files.filter(isAudio);
  const problems: string[] = [], tracks: Track[] = [], covers = new Map<string, AssetMeta>();
  const albums: (string | undefined)[] = [], artists: (string | undefined)[] = [], years: (string | undefined)[] = [];
  const labels: (string | undefined)[] = [], catalogs: (string | undefined)[] = [];
  for (const [i, f] of audio.entries()) {
    progress?.(i, audio.length);
    try {
      let m = await parseBlob(f);
      if (m.format.duration === undefined) m = await parseBlob(f, { duration: true });
      if (!m.format.container && !m.format.codec) throw new Error('no audio data');
      const c = m.common;
      albums.push(c.album); artists.push(c.albumArtist ?? c.getArtist()); years.push(c.year ? String(c.year) : undefined);
      labels.push(c.labels?.[0]); catalogs.push(c.catalogNumber?.[0]);
      if (!c.title?.trim()) problems.push(`${f.name} has no title tag, so its file name is used.`);
      tracks.push({
        id: uid(), disc: parseNumber(c.discNumber) ?? 1, number: parseNumber(c.trackNumber), title: c.title?.trim() || stem(f.name),
        artist: c.getArtist()?.trim() ?? '', duration: m.format.duration ?? null, source: pathOf(f),
      });
      for (const pic of c.picture ?? []) {
        try {
          const { meta } = await addAsset(new Blob([pic.data as BlobPart], { type: pic.format.replace('image/jpg', 'image/jpeg') }), `${c.album || 'Album'} cover`, true);
          covers.set(meta.sha, meta);
        } catch { problems.push(`The cover inside ${f.name} could not be read.`); }
      }
    } catch { problems.push(`${f.name} could not be read. It may be damaged. The other files were imported.`); }
  }
  const sorted = sortTracks(tracks);
  const seen = new Map<string, Track>();
  for (const t of sorted) {
    if (t.number === null) { problems.push(`${t.source} has no track number.`); continue; }
    const key = `${t.disc}/${t.number}`, other = seen.get(key);
    if (other) problems.push(`Disc ${t.disc}, track ${t.number} appears twice: ${other.source} and ${t.source}.`);
    else seen.set(key, t);
  }
  const names = [...new Set(albums.filter(Boolean))];
  if (names.length > 1) problems.push(`These files come from ${names.length} albums: ${names.join(', ')}.`);
  const albumArtists = [...new Set(artists.filter(Boolean))];
  return {
    tracks: sorted, covers: [...covers.values()], problems,
    album: {
      title: common(albums), artist: albumArtists.length > 2 && albumArtists.length === artists.length ? 'Various Artists' : common(artists),
      year: common(years), label: common(labels), catalog: common(catalogs),
    },
  };
}

/** Walks dropped folders. The handles must be collected before the drop event ends, so call this first. */
export function collectDrop(dt: DataTransfer): Promise<File[]> {
  const entries = [...dt.items].map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() ?? null : null));
  const flat = [...dt.files];
  if (!entries.some((e) => e?.isDirectory)) return Promise.resolve(flat);
  const visit = async (e: FileSystemEntry): Promise<File[]> => {
    if (e.isFile) return [await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))];
    const reader = (e as FileSystemDirectoryEntry).createReader();
    const out: File[] = [];
    // readEntries returns at most 100 at a time.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) return out;
      for (const b of batch) out.push(...(await visit(b)));
    }
  };
  return Promise.all(entries.filter((e) => e !== null).map(visit)).then((r) => r.flat());
}
