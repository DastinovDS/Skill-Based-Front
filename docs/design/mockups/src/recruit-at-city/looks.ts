/**
 * The variants. All of them are the decided form: a stack of helmets beside the city, the front one shows
 * how far its unit is made, the made helmet moves into the city, the stack shrinks to the ring while the
 * city fights. They differ in how the queued helmets stand and are counted, in the sizes and the distance
 * to the ring, in the seam of the plates, in how the stack keeps its count when it shrinks and in how the
 * barracks shows its work.
 */
import type { VariantId } from './now.ts';
import type { PlateLook } from './plates.ts';

/** Where a helmet of the stack stands, in widths of the front one from its middle; `s`: its size. */
export interface Stand {
  readonly x: number;
  readonly y: number;
  readonly s: number;
}

export interface Look {
  readonly id: Exclude<VariantId, 'T0'>;
  readonly name: string;
  readonly text: string;
  /** The width of the front helmet, css px at the normal zoom. */
  readonly size: number;
  /** From the capacity ring to the front helmet, css px at the normal zoom. */
  readonly gap: number;
  /** The plates of the fan. */
  readonly plate: PlateLook;
  /** The outline drawn round once (the look kept for comparison). */
  readonly line: {
    readonly width: number;
    /** The dark ground round the outline. */
    readonly casing: number;
    /** Round once; from the strap up both sides; in six strokes. */
    readonly way: 'loop' | 'both' | 'strokes';
    /** What shows of the outline that is not drawn yet. */
    readonly guide: 'dots' | 'dim' | 'groove';
    readonly head: 'lozenge' | 'comet' | 'none';
  };
  /** How much of the spent look shows inside the front helmet while its unit is made (1: all of it, 0: empty). */
  readonly inside: number;
  readonly queue: {
    /** The `j`-th helmet behind the front one; `side`: 1 the stack leans to the right, -1 to the left; `angle`: the seat. */
    readonly at: (j: number, side: number, angle: number) => Stand;
    readonly width: number;
    readonly alpha: number;
  };
  readonly small: {
    readonly mode: 'row' | 'behind' | 'dots';
    /** The size against the full one. */
    readonly k: number;
    /** The front one against the queued ones: its plates have to be counted. */
    readonly front: number;
    readonly bars: boolean;
  };
  readonly barracks: 'door' | 'pennant' | 'light' | 'blink' | 'mast';
}

export const LOOKS: readonly Look[] = [
  {
    id: 'A',
    name: 'Steps',
    text: 'The queued stand on steps behind the front one. In a fight: a small row and two bars.',
    size: 30,
    gap: 9,
    plate: { seam: 'lap', line: 1.8, edge: 1.4, pairs: false },
    inside: 0.5,
    line: { width: 2.9, casing: 6.5, way: 'loop', guide: 'dots', head: 'lozenge' },
    queue: { at: (j, side) => ({ x: 0.42 * j * side, y: -0.27 * j, s: 1 - 0.07 * j }), width: 1.5, alpha: 0.8 },
    small: { mode: 'row', k: 0.6, front: 1.3, bars: true },
    barracks: 'door',
  },
  {
    id: 'B',
    name: 'Large',
    text: 'The unit under way is large, the queued are small and whole. In a fight: the same sizes in a row and two bars.',
    size: 34,
    gap: 8,
    plate: { seam: 'gap', line: 1.9, edge: 1.5, pairs: false },
    inside: 0,
    line: { width: 3.6, casing: 7.6, way: 'loop', guide: 'dots', head: 'lozenge' },
    queue: { at: (j) => (j < 1 ? { x: -0.62 * j, y: -0.28 * j, s: 1 - 0.44 * j } : { x: -0.2 - 0.42 * j, y: -0.2 - 0.08 * j, s: 0.56 }), width: 1.5, alpha: 0.9 },
    small: { mode: 'row', k: 0.44, front: 1.55, bars: true },
    barracks: 'pennant',
  },
  {
    id: 'C',
    name: 'Shoulders',
    text: 'The queued look over both shoulders. In a fight they duck behind the ring.',
    size: 30,
    gap: 10,
    plate: { seam: 'lap', line: 1.8, edge: 1.4, pairs: true },
    inside: 0.5,
    line: { width: 3, casing: 6.8, way: 'both', guide: 'dots', head: 'lozenge' },
    queue: { at: (j, side) => ({ x: (j === 0 ? 0 : j <= 1 ? 0.5 * j : 0.5 - 1.0 * (j - 1)) * side, y: -0.2 * Math.min(1, j), s: 1 - 0.16 * Math.min(1, j) }), width: 1.7, alpha: 0.95 },
    small: { mode: 'behind', k: 0.64, front: 1.25, bars: false },
    barracks: 'light',
  },
  {
    id: 'D',
    name: 'File',
    text: 'The queued stand in file behind its back, each one smaller. In a fight the file closes up.',
    size: 30,
    gap: 9,
    plate: { seam: 'gap', line: 1.8, edge: 1.4, pairs: false },
    inside: 0.5,
    line: { width: 3.2, casing: 6.8, way: 'strokes', guide: 'groove', head: 'none' },
    queue: { at: (j) => ({ x: -0.68 * j + 0.06 * j * j, y: -0.17 * j, s: 1 - 0.19 * j }), width: 1.7, alpha: 0.85 },
    small: { mode: 'row', k: 0.6, front: 1.3, bars: false },
    barracks: 'blink',
  },
  {
    id: 'E',
    name: 'Edges',
    text: 'The smallest: it stands on the ring, the queued show as edges behind it. In a fight: one helmet, a dot for each queued, two bars.',
    size: 28,
    gap: 2,
    plate: { seam: 'lap', line: 1.7, edge: 1.4, pairs: false },
    inside: 0.5,
    line: { width: 3, casing: 6.8, way: 'loop', guide: 'dim', head: 'comet' },
    queue: { at: (j) => ({ x: -0.25 * j, y: -0.22 * j, s: 1 }), width: 1.7, alpha: 0.9 },
    small: { mode: 'dots', k: 0.8, front: 1, bars: true },
    barracks: 'mast',
  },
];

export const lookOf = (id: VariantId): Look => LOOKS.find((l) => l.id === id) ?? (LOOKS[0] as Look);

/** The width of the front helmet at a zoom: it grows and shrinks less than the map does. */
export const sizeAt = (l: Look, zoom: number): number => l.size * Math.min(1.3, Math.max(0.84, zoom ** 0.42));
export const gapAt = (l: Look, zoom: number): number => l.gap * (l.gap < 0 ? 1 : Math.min(1.7, Math.max(0.62, zoom)));
