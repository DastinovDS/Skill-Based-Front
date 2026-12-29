/** What the page can show: a stretch of a film and where to look. The first two are the story. */
import type { Stage } from './danger.ts';

export interface Moment {
  readonly id: string;
  readonly name: string;
  /** `<map>.<film>` of `record.py`. */
  readonly film: string;
  /** The middle of the view, world units. */
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly to: number;
  readonly zoom?: 'near' | 'normal' | 'fit';
  readonly forced?: Stage;
}

export const STORY: readonly Moment[] = [
  { id: 'in', name: 'Capital in view', film: 'ridge.story', x: 470, y: 560, from: 10, to: 325 },
  { id: 'out', name: 'Capital out of view', film: 'ridge.story', x: 1010, y: 830, from: 10, to: 325 },
];

export const OTHERS: readonly Moment[] = [
  { id: 'partly', name: 'Land partly in view', film: 'ridge.story', x: 800, y: 800, from: 10, to: 325 },
  { id: 'busy', name: 'Busy border', film: 'ridge.busy', x: 430, y: 560, from: 0, to: 148 },
  { id: 'road', name: 'Fight on the road', film: 'ridge.road', x: 430, y: 600, from: 0, to: 148 },
  { id: 'narrows', name: 'Small land', film: 'narrows.land', x: 430, y: 465, from: 0, to: 148 },
  { id: 'highway', name: 'Tall land', film: 'highway.land', x: 480, y: 572, from: 0, to: 148 },
  { id: 'river', name: 'Land by a river', film: 'gen1-33.land', x: 1400, y: 500, from: 0, to: 148 },
  { id: 'empty', name: 'Empty capital', film: 'ridge.empty', x: 470, y: 560, from: 0, to: 58 },
];
export const MOMENTS: readonly Moment[] = [...STORY, ...OTHERS];
