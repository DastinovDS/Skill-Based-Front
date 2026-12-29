/** What the page and the sign share: the look, the capital, its land, its danger, the screen. */
import type { Danger, Stage } from './danger.ts';
import type { Land } from './land.ts';
import type { MotifId } from './motifs.ts';

/** `T0`: the client as it is; `R1`: the outline of round 1; the others: the outlines of round 2. */
export type SignId = 'T0' | 'R1' | MotifId;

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
  /** Where the seal stands now, css px of the screen, and its radius: for the signs beside it and the checks. */
  seal: { x: number; y: number; r: number; edge: boolean } | null;
  /** The stretch of the edge of the screen the sign takes, css px: its box. */
  band: { x0: number; y0: number; x1: number; y1: number } | null;
  /** What the last frame took, ms. */
  ms: number;
} = { v: '1', places: [], node: 0, land: null, danger: null, forced: null, top: 52, still: false, seal: null, band: null, ms: 0 };

/** The size of the canvas, css px, given by the page. */
export const screenNow: { size: () => { w: number; h: number } } = { size: () => ({ w: 1280, h: 740 }) };
