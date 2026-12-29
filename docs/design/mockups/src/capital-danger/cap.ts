/** What the page and the sign share: the look, the capital, its land, its danger, the screen. */
import type { Danger, Stage } from './danger.ts';
import type { Land } from './land.ts';

/** `T0`: the client as it is; the letters: the variations of the sign. */
export type SignId = 'T0' | 'A' | 'B' | 'C';

export const cap: {
  v: SignId;
  /** The cities and provinces of the map, for what the mark at the edge must not cover. */
  places: readonly { x: number; y: number; name: string; city: boolean }[];
  /** The node of the own capital. */
  node: number;
  land: Land | null;
  danger: Danger | null;
  /** The sign stands in this stage whatever the film says (the stills of the lands). */
  forced: Stage | null;
  /** The height the top bar covers, css px. */
  top: number;
  still: boolean;
  /** What the last frame took, ms. */
  ms: number;
} = { v: 'A', places: [], node: 0, land: null, danger: null, forced: null, top: 52, still: false, ms: 0 };

/** The size of the canvas, css px, given by the page. */
export const screenNow: { size: () => { w: number; h: number } } = { size: () => ({ w: 1280, h: 740 }) };
