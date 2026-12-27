/** The moments of the story: a stretch of a film and where to look. */
export interface Moment {
  readonly id: string;
  readonly name: string;
  readonly film: string;
  /** The middle of the view at the normal zoom, world units. */
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly to: number;
  /** The tick shown when the page is paused at the moment (a still that says what it is about). */
  readonly still: number;
  readonly selected?: number;
  readonly zoom?: 'fit';
}

export const MOMENTS: readonly Moment[] = [
  { id: 'one', name: 'One unit', film: 'quiet', x: 660, y: 1000, from: 4, to: 52, still: 24 },
  { id: 'three', name: 'Three queued', film: 'quiet', x: 816, y: 900, from: 4, to: 108, still: 28 },
  { id: 'free', name: 'Selected, free places', film: 'quiet', x: 420, y: 290, from: 58, to: 92, still: 74, selected: 6 },
  { id: 'cancel', name: 'Cancel', film: 'quiet', x: 604, y: 214, from: 97, to: 142, still: 117 },
  { id: 'full', name: 'No room', film: 'quiet', x: 467, y: 880, from: 104, to: 208, still: 160 },
  { id: 'rally', name: 'Rally point', film: 'quiet', x: 500, y: 598, from: 148, to: 222, still: 184 },
  { id: 'build', name: 'Factory built beside', film: 'quiet', x: 770, y: 340, from: 182, to: 252, still: 204 },
  { id: 'capital', name: 'Capital', film: 'quiet', x: 180, y: 577, from: 194, to: 296, still: 215 },
  { id: 'road', name: 'Road going up', film: 'quiet', x: 1000, y: 600, from: 195, to: 300, still: 216 },
  { id: 'close', name: 'Close cities', film: 'quiet', x: 740, y: 960, from: 296, to: 392, still: 312 },
  { id: 'many', name: 'Many at once', film: 'quiet', x: 640, y: 620, from: 296, to: 396, still: 316, zoom: 'fit' },
  { id: 'planned', name: 'Planned attack', film: 'held', x: 800, y: 380, from: 0, to: 34, still: 31 },
  { id: 'held', name: 'Fight, city holds', film: 'held', x: 800, y: 380, from: 28, to: 210, still: 78 },
  { id: 'lost', name: 'Fight, city lost', film: 'lost', x: 640, y: 214, from: 20, to: 165, still: 74 },
  { id: 'side', name: 'Fight from its side', film: 'side', x: 790, y: 880, from: 0, to: 150, still: 42 },
];
