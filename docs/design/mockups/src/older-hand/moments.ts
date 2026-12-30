/** What each button of the page shows: the tick of the film, the piece of the map, what is selected. */
import type { Row } from './hand.ts';

export interface Moment {
  readonly name: string;
  readonly rows: readonly Row[];
  /** Ticks of the film. */
  readonly at: number;
  readonly loop: readonly [number, number];
  /** The middle of the picture (world units) and its width; `null`: the whole map. */
  readonly look: { readonly x: number; readonly y: number; readonly width: number } | null;
  /** The node whose own group is selected, and the way its order would take. */
  readonly pick?: { readonly node: number; readonly path: readonly number[]; readonly ticks: number; readonly bonus?: number };
  readonly split?: boolean;
  readonly terrain?: boolean;
}

const PICK = { node: 7, path: [7, 12, 13], ticks: 84 };
export const MOMENTS: Record<string, Moment> = {
  whole: { name: 'Whole map', rows: [], at: 38, loop: [12, 100], look: null, pick: PICK },
  road: { name: 'Enemy on a road', rows: ['pointer', 'plate', 'entry'], at: 38, loop: [12, 100], look: { x: 890, y: 530, width: 760 } },
  names: { name: 'Names and counters', rows: ['names', 'counters'], at: 38, loop: [12, 100], look: { x: 760, y: 330, width: 900 } },
  time: { name: 'Travel time', rows: ['time'], at: 12, loop: [12, 100], look: { x: 800, y: 600, width: 660 }, pick: { node: 12, path: [12, 17, 25], ticks: 118, bonus: 2 } },
  split: { name: 'Split', rows: ['split'], at: 38, loop: [12, 100], look: { x: 330, y: 560, width: 900 }, pick: { node: 0, path: [0], ticks: 0 }, split: true },
  terrain: { name: 'Terrain mode', rows: ['terrain'], at: 38, loop: [12, 100], look: null, terrain: true },
};
