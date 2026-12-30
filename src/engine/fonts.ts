import { gunzipSync } from 'fflate';
import * as hb from 'harfbuzzjs';
import type { FontMeta, FontRef } from '../model/types';
import inter400 from '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf?url';
import inter400i from '@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf?url';
import inter700 from '@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf?url';
import inter700i from '@expo-google-fonts/inter/700Bold_Italic/Inter_700Bold_Italic.ttf?url';
import oswald400 from '@expo-google-fonts/oswald/400Regular/Oswald_400Regular.ttf?url';
import oswald700 from '@expo-google-fonts/oswald/700Bold/Oswald_700Bold.ttf?url';
import playfair400 from '@expo-google-fonts/playfair-display/400Regular/PlayfairDisplay_400Regular.ttf?url';
import playfair700 from '@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf?url';
import mono400 from '@expo-google-fonts/space-mono/400Regular/SpaceMono_400Regular.ttf?url';
import mono700 from '@expo-google-fonts/space-mono/700Bold/SpaceMono_700Bold.ttf?url';
import noto400 from '@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf?url';
import noto700 from '@expo-google-fonts/noto-sans-jp/700Bold/NotoSansJP_700Bold.ttf?url';
import mincho400 from '@expo-google-fonts/shippori-mincho/400Regular/ShipporiMincho_400Regular.ttf?url';
import mincho800 from '@expo-google-fonts/shippori-mincho/800ExtraBold/ShipporiMincho_800ExtraBold.ttf?url';
import dotgothic from '@expo-google-fonts/dotgothic16/400Regular/DotGothic16_400Regular.ttf?url';
import dela from '@expo-google-fonts/dela-gothic-one/400Regular/DelaGothicOne_400Regular.ttf?url';
import reggae from '@expo-google-fonts/reggae-one/400Regular/ReggaeOne_400Regular.ttf?url';
import rocknroll from '@expo-google-fonts/rocknroll-one/400Regular/RocknRollOne_400Regular.ttf?url';
import rampart from '@expo-google-fonts/rampart-one/400Regular/RampartOne_400Regular.ttf?url';
import rounded from '@expo-google-fonts/m-plus-rounded-1c/800ExtraBold/MPLUSRounded1c_800ExtraBold.ttf?url';
import press from '@expo-google-fonts/press-start-2p/400Regular/PressStart2P_400Regular.ttf?url';
import vt323 from '@expo-google-fonts/vt323/400Regular/VT323_400Regular.ttf?url';
import monoton from '@expo-google-fonts/monoton/400Regular/Monoton_400Regular.ttf?url';
import dafoe from '@expo-google-fonts/mr-dafoe/400Regular/MrDafoe_400Regular.ttf?url';
import pacifico from '@expo-google-fonts/pacifico/400Regular/Pacifico_400Regular.ttf?url';
import orbitron500 from '@expo-google-fonts/orbitron/500Medium/Orbitron_500Medium.ttf?url';
import bodoni400 from '@expo-google-fonts/bodoni-moda/400Regular/BodoniModa_400Regular.ttf?url';
import bodoni400i from '@expo-google-fonts/bodoni-moda/400Regular_Italic/BodoniModa_400Regular_Italic.ttf?url';
import bodoni500 from '@expo-google-fonts/bodoni-moda/500Medium/BodoniModa_500Medium.ttf?url';
import bodoni500i from '@expo-google-fonts/bodoni-moda/500Medium_Italic/BodoniModa_500Medium_Italic.ttf?url';
import bodoni700 from '@expo-google-fonts/bodoni-moda/700Bold/BodoniModa_700Bold.ttf?url';
import bodoni700i from '@expo-google-fonts/bodoni-moda/700Bold_Italic/BodoniModa_700Bold_Italic.ttf?url';
// Bodoni Moda at optical size 20, with finer hairlines for large titles.
import bodoniDisplay from '../fonts/BodoniModaDisplay-Regular.ttf?url';
import orbitron800 from '@expo-google-fonts/orbitron/800ExtraBold/Orbitron_800ExtraBold.ttf?url';

export const JP_FALLBACK = 'Noto Sans JP';
interface Entry extends FontRef { url?: string; bytes?: Uint8Array; face?: LoadedFont; loading?: Promise<void>; failed?: boolean }
export interface LoadedFont {
  font: hb.Font; upem: number; ascent: number; descent: number; capHeight: number; chars: Set<number>;
}

const entry = (family: string, weight: number, url: string, italic = false): Entry => ({ family, weight, italic, url });
const builtin: Entry[] = [
  entry('Inter', 400, inter400), entry('Inter', 400, inter400i, true), entry('Inter', 700, inter700), entry('Inter', 700, inter700i, true),
  entry('Oswald', 400, oswald400), entry('Oswald', 700, oswald700),
  entry('Playfair Display', 400, playfair400), entry('Playfair Display', 700, playfair700),
  entry('Space Mono', 400, mono400), entry('Space Mono', 700, mono700),
  entry('Noto Sans JP', 400, noto400), entry('Noto Sans JP', 700, noto700),
  entry('Shippori Mincho', 400, mincho400), entry('Shippori Mincho', 800, mincho800),
  entry('DotGothic16', 400, dotgothic), entry('Dela Gothic One', 400, dela), entry('Reggae One', 400, reggae),
  entry('RocknRoll One', 400, rocknroll), entry('Rampart One', 400, rampart), entry('M PLUS Rounded 1c', 800, rounded),
  entry('Press Start 2P', 400, press), entry('VT323', 400, vt323), entry('Monoton', 400, monoton),
  entry('Mr Dafoe', 400, dafoe), entry('Pacifico', 400, pacifico), entry('Orbitron', 500, orbitron500), entry('Orbitron', 800, orbitron800),
  entry('Bodoni Moda', 400, bodoni400), entry('Bodoni Moda', 400, bodoni400i, true), entry('Bodoni Moda', 500, bodoni500), entry('Bodoni Moda', 500, bodoni500i, true), entry('Bodoni Moda', 700, bodoni700), entry('Bodoni Moda', 700, bodoni700i, true),
  entry('Bodoni Moda Display', 400, bodoniDisplay),
];
/** Built-in families with kana and kanji of their own. The rest borrow them from the fallback font. */
export const JAPANESE = new Set(['Noto Sans JP', 'Shippori Mincho', 'DotGothic16', 'Dela Gothic One', 'Reggae One', 'RocknRoll One', 'Rampart One', 'M PLUS Rounded 1c']);
const imported = new Map<string, Entry>();
const listeners = new Set<() => void>();
const pending = new Set<Promise<void>>();

/** Goes up whenever a font becomes available, so cached layouts can tell that they are stale. */
export let fontEpoch = 0;
const changed = () => { fontEpoch++; listeners.forEach((f) => f()); };
export const onFontsChanged = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

function open(bytes: Uint8Array): LoadedFont {
  const face = new hb.Face(new hb.Blob(bytes));
  const font = new hb.Font(face);
  const ext = font.hExtents();
  const upem = face.upem;
  const H = font.glyphExtents(font.nominalGlyph(72) ?? 0);
  return {
    font, upem, ascent: ext.ascender / upem, descent: -ext.descender / upem,
    capHeight: H && H.yBearing > 0 ? H.yBearing / upem : 0.7, chars: new Set(face.collectUnicodes()),
  };
}

function load(e: Entry): Promise<void> {
  e.loading ??= (async () => {
    const res = await fetch(e.url!);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    let bytes = new Uint8Array(await res.arrayBuffer());
    // The single-file build carries its fonts compressed.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
    e.face = open(bytes);
    exposeToCss(e, bytes);
  })().catch((err) => { e.failed = true; console.error(`Could not load ${e.family}`, err); }).then(changed);
  pending.add(e.loading);
  e.loading.finally(() => pending.delete(e.loading!));
  return e.loading;
}

/** Makes the face usable by the on-canvas text box, under a name that cannot clash with system fonts. */
export const cssFamily = (family: string) => `"cdp ${family.replace(/["\\]/g, '')}", "cdp ${JP_FALLBACK}", sans-serif`;
function exposeToCss(ref: FontRef, bytes: Uint8Array) {
  if (typeof FontFace === 'undefined') return;
  const f = new FontFace(`cdp ${ref.family.replace(/["\\]/g, '')}`, bytes as BufferSource, { weight: String(ref.weight), style: ref.italic ? 'italic' : 'normal' });
  f.load().then(() => document.fonts.add(f), () => {});
}

const all = () => [...builtin, ...imported.values()];

/** The nearest face in the family. An upright face can be slanted, but an italic one cannot be straightened. */
export function matchFont(ref: FontRef): FontRef | undefined {
  const score = (e: Entry) => (e.italic === ref.italic ? 0 : ref.italic ? 50 : 1000) + Math.abs(e.weight - ref.weight);
  return all().filter((e) => e.family === ref.family).sort((a, b) => score(a) - score(b))[0];
}

/** True where italic text needs an upright face to be slanted, as in nearly every Japanese font. */
export const needsSlant = (ref: FontRef) => ref.italic && !(matchFont(ref) ?? matchFont({ ...ref, family: 'Inter' }))?.italic;
/** Returns the face, or null while it loads. Unknown families fall back to Inter. */
export function getFont(ref: FontRef): LoadedFont | null {
  const e = (matchFont(ref) ?? matchFont({ ...ref, family: 'Inter' })) as Entry;
  if (!e.face && !e.failed) void load(e);
  return e.face ?? null;
}

export async function fontsSettled() {
  while (pending.size) await Promise.all(pending);
}

export function fontFamilies(): { family: string; variants: FontRef[] }[] {
  const map = new Map<string, FontRef[]>();
  for (const e of all()) map.set(e.family, [...(map.get(e.family) ?? []), e]);
  return [...map].map(([family, variants]) => ({ family, variants })).sort((a, b) => a.family.localeCompare(b.family));
}

export function readFontInfo(bytes: Uint8Array): FontRef & { embeddable: boolean } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const bad = new Error('This is not a TrueType or OpenType font. Use a .ttf or .otf file.');
  if (bytes.length < 12 || ![0x00010000, 0x4f54544f, 0x74727565].includes(v.getUint32(0))) throw bad;
  const tables = new Map<string, number>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const o = 12 + i * 16;
    tables.set(String.fromCharCode(...bytes.subarray(o, o + 4)), v.getUint32(o + 8));
  }
  const name = tables.get('name'), os2 = tables.get('OS/2');
  if (name === undefined || os2 === undefined) throw bad;
  const names = new Map<number, string>();
  for (let i = 0; i < v.getUint16(name + 2); i++) {
    const o = name + 6 + i * 12;
    const platform = v.getUint16(o), id = v.getUint16(o + 6);
    if (platform !== 3 || (names.has(id) && v.getUint16(o + 4) !== 0x409)) continue;
    const start = name + v.getUint16(name + 4) + v.getUint16(o + 10);
    names.set(id, new TextDecoder('utf-16be').decode(bytes.subarray(start, start + v.getUint16(o + 8))));
  }
  const family = names.get(16) ?? names.get(1);
  if (!family) throw bad;
  return {
    family, weight: v.getUint16(os2 + 4), italic: (v.getUint16(os2 + 62) & 1) === 1,
    // fsType 0 is "installable": the only level that lets the file travel with a project.
    embeddable: (v.getUint16(os2 + 8) & 0x000e) === 0,
  };
}

export function registerFont(meta: FontRef & { sha: string }, bytes: Uint8Array) {
  if (imported.has(meta.sha)) return;
  imported.set(meta.sha, { family: meta.family, weight: meta.weight, italic: meta.italic, bytes, face: open(bytes) });
  exposeToCss(meta, bytes);
  changed();
}
export const fontBytes = (sha: string) => imported.get(sha)?.bytes;
export const isMissing = (f: FontMeta) => !imported.has(f.sha) && !all().some((e) => e.family === f.family && e.weight === f.weight && e.italic === f.italic);
