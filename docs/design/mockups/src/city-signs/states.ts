/** Where to look: a stretch of a film round one place. */
export interface Moment {
  readonly id: string;
  readonly name: string;
  readonly film: string;
  /** The middle of the view at the normal zoom, world units. */
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly to: number;
  /** The tick a page opened at the moment rests on. */
  readonly still: number;
}

export const MOMENTS: readonly Moment[] = [
  { id: 'busy', name: 'Busy front', film: 'ridge.front', x: 790, y: 850, from: 4, to: 140, still: 24 },
  { id: 'fight', name: 'Fight', film: 'ridge.front', x: 790, y: 850, from: 120, to: 320, still: 190 },
  { id: 'calm', name: 'Calm rear', film: 'ridge.front', x: 640, y: 380, from: 0, to: 120, still: 30 },
  { id: 'capital', name: 'Capital', film: 'ridge.front', x: 400, y: 590, from: 8, to: 80, still: 24 },
  { id: 'province', name: 'Provinces', film: 'ridge.front', x: 640, y: 560, from: 150, to: 240, still: 170 },
  { id: 'enemy', name: 'Enemy city', film: 'ridge.front', x: 960, y: 600, from: 150, to: 300, still: 170 },
  { id: 'warn', name: 'Warnings', film: 'ridge.warn', x: 640, y: 850, from: 0, to: 60, still: 8 },
  { id: 'map', name: 'Whole map', film: 'ridge.front', x: 1000, y: 620, from: 4, to: 320, still: 24 },
];
