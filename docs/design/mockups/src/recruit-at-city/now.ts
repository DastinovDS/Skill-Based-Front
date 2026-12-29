/** What the page and the swapped views share about recruiting: the look, the film. */
import type { MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import type { Size } from './looks.ts';
import type { Seats } from './seats.ts';
import type { Timeline } from './timeline.ts';

/** `T0`: the client as it is; `A`: the stack of helmets, "Steps". */
export type VariantId = 'T0' | 'A';

export const now: {
  v: VariantId;
  /** The width of a helmet of the stack, css px at the normal zoom. */
  size: Size;
  /** The part under way is white in the pale player colours (`lightOf` in `parts.ts`). */
  pale: boolean;
  map: MapFile | null;
  timeline: Timeline | null;
  /** Where the stack of every city stands, the same for the whole match. */
  seats: Seats | null;
  /** What player 0 was sent at a tick of the film. */
  view: (tick: number) => SnapshotMsg['view'] | null;
  /** The boxes the stacks cover now, css px of the map, by node: the line-ups keep clear of them. */
  boxes: Map<number, { x0: number; y0: number; x1: number; y1: number }>;
  /** What the last frame drew, for the costs. */
  cost: { lines: number; ms: number };
} = { v: 'A', size: 30, pale: true, map: null, timeline: null, seats: null, view: () => null, boxes: new Map(), cost: { lines: 0, ms: 0 } };
