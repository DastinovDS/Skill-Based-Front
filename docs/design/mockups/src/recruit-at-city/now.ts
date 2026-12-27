/** What the page and the swapped views share about recruiting: the variant, the place, the film. */
import type { MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import type { Seats } from './seats.ts';
import type { Timeline } from './timeline.ts';

/** `T0`: the client as it is; `A` to `E`: the stack of helmets. */
export type VariantId = 'T0' | 'A' | 'B' | 'C' | 'D' | 'E';
/** How the front helmet shows its progress: three plates of a fan, or its outline drawn round once. */
export type ProgressId = 'fan' | 'line';
export type PlaceId = 'above' | 'beside';

export const now: {
  v: VariantId;
  place: PlaceId;
  progress: ProgressId;
  map: MapFile | null;
  timeline: Timeline | null;
  /** The city the player has selected: it shows the free places of its queue. */
  selected: number | null;
  /** Where the stack of every city stands, the same for the whole match. */
  seats: Seats | null;
  /** What player 0 was sent at a tick of the film. */
  view: (tick: number) => SnapshotMsg['view'] | null;
  /** The boxes the stacks cover now, css px of the map, by node: the line-ups keep clear of them. */
  boxes: Map<number, { x0: number; y0: number; x1: number; y1: number }>;
  /** What the last frame drew, for the costs. */
  cost: { lines: number; ms: number };
} = { v: 'A', place: 'above', progress: 'fan', map: null, timeline: null, selected: null, seats: null, view: () => null, boxes: new Map(), cost: { lines: 0, ms: 0 } };
