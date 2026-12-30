/** What the page and the swapped views of this mockup share. */
import type { SpriteCache } from '@client/render/bake.ts';
import type { Token } from './views/shapes.ts';

/** `now`: the client as it is. */
export type LookId = 'now' | 'A' | 'B' | 'C' | 'D' | 'E';

export const here: {
  look: LookId;
  /** Camera scale, css px per world unit. */
  zoom: number;
  /** `City capacity` is on: the figure at the foot is the count and the room, as in the client. */
  capacity: boolean;
  /** Places whose figure shows for this mockup (a count or a range without the room), by id. */
  feet: ReadonlySet<number>;
  /** The cache in screen px: numbers keep their size, so their textures are few. */
  screen: SpriteCache | null;
  tokens: Set<Token>;
} = { look: 'now', zoom: 1, capacity: false, feet: new Set(), screen: null, tokens: new Set() };

/** The least size of the number on the screen, css px of the font (a digit is 0.65 of it high). */
export const LEAST = { A: 16, B: 16.5, C: 16, D: 16, E: 14.5, range: 13 } as const;
/** The least width of a drawn helmet, css px, in a place and on a road: today's for a small group. `big`, `most`: look E. */
export const HELMET_LEAST = { inside: 24.6, road: 26.8, big: 1.3, most: 40 } as const;

/** `a` far above `b` is `a`, far below it `b`, and between them there is no corner. */
export const over = (a: number, b: number): number => (a ** 9 + b ** 9) ** (1 / 9);
