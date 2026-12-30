import type { Path, Rect } from '../engine/path';

export const FORMAT_VERSION = 2;

export type SurfaceId = 'front' | 'booklet-outside' | 'booklet-inside' | 'rear' | 'obi' | 'disc';
export type Blend = 'normal' | 'multiply' | 'screen' | 'overlay';
export interface GradientStop { offset: number; color: string; alpha?: number }
export type Paint =
  | { type: 'solid'; color: string }
  | { type: 'linear'; angle: number; stops: GradientStop[] }
  | { type: 'radial'; stops: GradientStop[] };
export interface Outline { color: string; width: number }
export interface Shadow { dx: number; dy: number; blur: number; color: string; opacity: number }

/** Lengths are millimetres, angles degrees. x/y is the top left of the unrotated frame; rotation is about its centre. */
interface LayerBase {
  id: string; name: string;
  x: number; y: number; w: number; h: number; rot: number;
  flipX: boolean; flipY: boolean;
  opacity: number; blend: Blend;
  visible: boolean; locked: boolean;
  shadow?: Shadow; outline?: Outline;
  /** Region to which the artwork is clipped, such as `panel`. */
  clip?: string;
}
/** The point (fx, fy) of the source, as fractions, sits at the frame centre. zoom 1 just covers the frame. */
export interface Crop { fx: number; fy: number; zoom: number }
export interface Adjust { brightness: number; contrast: number; saturation: number }
/** Sizes are relative to the picture's longest side, so the preview and the print look the same. */
export interface Effects {
  /** Two colours, for the shadows and the highlights. */
  duotone?: [string, string];
  /** `cells` pixels along the longest side, each in one of `levels` steps per colour. */
  dither?: { cells: number; levels: number };
  halftone?: { cells: number };
  /** Red and blue pulled apart, in thousandths of the longest side. */
  shift?: number;
  /** Video tape wear, 0 to 1. */
  tape?: number;
  scanlines?: { count: number; amount: number };
  grain?: number;
}
export interface ImageLayer extends LayerBase { type: 'image'; asset: string; crop: Crop; adjust?: Adjust; effects?: Effects }

export type AlbumField = 'artist' | 'title' | 'catalog' | 'label' | 'year' | 'credits' | 'copyright' | 'titleJp' | 'artistJp' | 'price';
/** Joins its fields, or with `first` shows only the first one that is filled in. */
export interface TextLink { fields: AlbumField[]; separator: string; active: boolean; first?: boolean; /** Shows nothing until this field is filled in. */ needs?: AlbumField; /** Shown while every field is empty. */ sample?: string }
export interface FontRef { family: string; weight: number; italic: boolean }
export interface TextStyle {
  font: FontRef; size: number; tracking: number; lineHeight: number;
  align: 'left' | 'center' | 'right'; fill: Paint;
  /** Draws Latin letters and digits in their fullwidth forms. */
  wide?: boolean;
  /** Shows every letter as a capital. The words themselves keep their case. */
  caps?: boolean;
  /** Stretches a gradient over the letters instead of the whole frame. */
  fillInk?: boolean;
}
export interface TextLayer extends LayerBase, TextStyle {
  type: 'text'; text: string; valign: 'top' | 'middle' | 'bottom'; vertical: boolean;
  link?: TextLink;
  /** Set on generated text: the region of the back that it belongs to, an edge or `panel`. */
  edge?: string;
}
export interface TracklistLayer extends LayerBase, TextStyle {
  type: 'tracklist'; columns: 1 | 2; numbers: boolean; artists: boolean; durations: boolean;
  /** Titles side by side, spread over the width, instead of one under the other. */
  inline?: boolean;
}
export interface ShapeLayer extends LayerBase { type: 'rect' | 'ellipse' | 'line'; fill: Paint | null; radius: number;
  /** Set on a rectangle that waits for a picture, with the effects that the picture will get. */
  placeholder?: Effects }
export interface BarcodeLayer extends LayerBase { type: 'barcode'; digits: string }
export type PatternKind = 'floor' | 'checker' | 'grid' | 'tiles' | 'sun' | 'lines' | 'dots' | 'stars' | 'triangle' | 'zigzag' | 'palm' | 'column' | 'city';
/** A generated vector drawing. `count` and `weight` mean what `PATTERNS` says for each kind. */
export interface PatternLayer extends LayerBase { type: 'pattern'; pattern: PatternKind; fill: Paint; count: number; weight: number }
export interface GroupLayer extends LayerBase { type: 'group'; children: Layer[] }
export type Layer = ImageLayer | TextLayer | TracklistLayer | ShapeLayer | PatternLayer | BarcodeLayer | GroupLayer;

export interface Surface { id: SurfaceId; layers: Layer[] }

export interface Track {
  id: string; disc: number; number: number | null; title: string; artist: string; duration: number | null;
  source?: string; edited?: boolean;
}
export interface Album {
  artist: string; title: string; catalog: string; label: string; year: string; credits: string; copyright: string;
  titleJp: string; artistJp: string; price: string;
  tracks: Track[];
}
export interface AssetMeta { sha: string; name: string; mime: string; width: number; height: number; size: number; library: boolean }
export interface FontMeta extends FontRef { sha: string; fileName: string; embeddable: boolean }

export interface Region extends Rect {
  id: string; name: string; kind: 'panel' | 'edge';
  /** Clockwise rotation, in degrees, of text that has its head toward the front of the case. */
  textAngle?: number;
}
/** An area without text. `cut` marks one that is cut away, so it needs no drawing of its own. */
export interface Keepout extends Rect { name: string; cut?: boolean }
export interface Fold { x1: number; y1: number; x2: number; y2: number }
export interface Dimension { name: string; value: string; status: 'drawing' | 'convention' | 'assumed' }
export interface RearShape {
  id: string; name: string; w: number; h: number; outline: Path; intricate: boolean;
  folds: Fold[]; regions: Region[]; keepouts: Keepout[]; dimensions: Dimension[];
}
export interface CaseProfile {
  id: string; version: number; name: string; status: 'documented' | 'provisional'; statusNote: string;
  sources: { supplier: string; url: string; revision: string; note: string }[];
  front: { w: number; h: number }; spineThickness: number; bleed: number; rears: RearShape[];
}

export interface Project {
  formatVersion: number; id: string; name: string; album: Album;
  /** The complete geometry travels with the project, so a later app version cannot move its folds. */
  profile: CaseProfile; rearShape: string; bleed: number;
  frontMode: 'single' | 'booklet'; useObi: boolean; useDisc: boolean;
  obi: { front: number; spine: number; back: number; height: number };
  disc: { inner: number; outer: number };
  surfaces: Surface[]; assets: Record<string, AssetMeta>; fonts: FontMeta[];
  /** Set by the user after a plain-paper dummy went into a real case. */
  fitConfirmed: boolean;
}

export interface Geometry {
  id: SurfaceId; name: string; w: number; h: number;
  trim: Path; intricate: boolean; folds: Fold[]; regions: Region[]; keepouts: Keepout[];
  bleed: number;
}
