/** What the page and the swapped views share about the fallen: the variant, the fights of the film. */
import type { Side, Story } from '../fight-line-up/story.ts';

/** `none`: the accepted ending, a dead unit breaks up and is gone (ui-style 85). */
export type FallenId = 'none' | 'A' | 'B' | 'C' | 'D';

export const dead: {
  v: FallenId;
  /** The fights of the film, at every zoom (the line-ups themselves stop below `LINE_ZOOM`). */
  stories: readonly Story[];
  /** What the last frame drew, for the costs and the checks of the page's scripts. */
  cost: { sprites: number; ms: number };
  shown: { story: string; side: Side; x: number; y: number; w: number }[];
} = { v: 'A', stories: [], cost: { sprites: 0, ms: 0 }, shown: [] };

/** Ticks (10 a second). */
export const TIME = {
  /** From the last shot until the fallen leave. */
  hold: 50,
  leave: 3,
} as const;
