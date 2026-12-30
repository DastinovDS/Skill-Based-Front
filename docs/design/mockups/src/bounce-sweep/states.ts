/** The moments of the page: those of round two, and a big group. */
import { OTHERS as OLD, STORY as FIRST, type Moment } from '../bounce-2/states.ts';

export type { Moment };
const [one, , many, , orders] = FIRST;
const big: Moment = { id: 'big', name: 'Group of 12', film: 'ridge.big', node: 33, from: 5012, to: 5100, attacker: 0 };
export const STORY: readonly Moment[] = [one, big, many, orders].filter((m) => m !== undefined);
export const OTHERS: readonly Moment[] = [...FIRST.filter((m) => m.id === 'again' || m.id === 'fallen'), ...OLD];
export const MOMENTS: readonly Moment[] = [...STORY, ...OTHERS];
