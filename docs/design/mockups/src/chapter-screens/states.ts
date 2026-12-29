/** The players the page looks at, the sizes, and the words the dictionary does not have yet. */
import type { ChapterId } from '@client/protocol.gen.ts';
import { EMPTY_PROGRESS, type CharterSeat, type TutorialProgress } from '@client/tutorial/progress.ts';

export const MAIN = ['units', 'economy', 'building', 'attack', 'defence'] as const;
/** The rally points are gone (#1099). */
export const ADVANCED = ['group-orders', 'supply-distribution'] as const;
export const ORDER: readonly CharterSeat[] = [...MAIN, 'match', ...ADVANCED];
export const NUMERAL: Readonly<Record<CharterSeat, string>> = {
  units: 'I', economy: 'II', building: 'III', attack: 'IV', defence: 'V', match: '',
  'group-orders': 'I', 'supply-distribution': 'II', 'rally-points': '',
};
export const isAdvanced = (seat: CharterSeat): boolean => (ADVANCED as readonly string[]).includes(seat);

export type SealState = 'done' | 'next' | 'open' | 'locked';

/** `sealStates` of `tutorial/progress.ts` as #1104 changes it: the first match opens with V, and is next then. */
export function sealStates(progress: TutorialProgress): Record<string, SealState> {
  const done = new Set<string>(progress.done);
  if (progress.firstMatch) done.add('match');
  const states: Record<string, SealState> = {};
  ORDER.forEach((seat, i) => {
    const before = seat === 'match' || isAdvanced(seat) ? 'defence' : ORDER[i - 1];
    states[seat] = done.has(seat) ? 'done' : before === undefined || done.has(before) ? 'open' : 'locked';
  });
  const next = ORDER.find((seat) => states[seat] === 'open');
  if (next !== undefined) states[next] = 'next';
  return states;
}

export const openedBy = (seat: CharterSeat): ChapterId | null => {
  const i = (MAIN as readonly string[]).indexOf(seat);
  return i === 0 ? null : i > 0 ? (MAIN[i - 1] ?? null) : 'defence';
};

export const defaultSeat = (states: Record<string, SealState>): CharterSeat =>
  ORDER.find((seat) => states[seat] === 'next') ?? 'match';

const player = (done: readonly ChapterId[], firstMatch = false): TutorialProgress => ({ ...EMPTY_PROGRESS, done, firstMatch });

export interface Moment {
  readonly name: string;
  readonly progress: TutorialProgress;
  readonly sel?: CharterSeat;
  /** The chapter just finished: it is pressed and the way opens when the screen comes in. */
  readonly back?: ChapterId;
}

export const MOMENTS: Readonly<Record<string, Moment>> = {
  new: { name: 'New player', progress: player([]) },
  middle: { name: 'In the middle', progress: player(MAIN.slice(0, 3)) },
  other: { name: 'Another one chosen', progress: player(MAIN.slice(0, 3)), sel: 'economy' },
  locked: { name: 'A locked one chosen', progress: player(MAIN.slice(0, 3)), sel: 'defence' },
  after3: { name: 'III just done', progress: player(MAIN.slice(0, 3)), back: 'building' },
  after5: { name: 'V just done', progress: player(MAIN), back: 'defence' },
  advanced: { name: 'Advanced chosen', progress: player(MAIN), sel: 'group-orders' },
  all: { name: 'All done', progress: player([...MAIN, ...ADVANCED], true) },
  early: { name: 'First match played early', progress: player(['units'], true) },
};

export interface Outcome {
  readonly name: string;
  readonly chapter: ChapterId;
  readonly primary: 'next' | 'match' | 'chapters';
  readonly byClock?: boolean;
}

export const OUTCOMES: Readonly<Record<string, Outcome>> = {
  one: { name: 'After I', chapter: 'units', primary: 'next' },
  four: { name: 'After IV, by the clock', chapter: 'attack', primary: 'next', byClock: true },
  five: { name: 'After V', chapter: 'defence', primary: 'match' },
  fivePlayed: { name: 'After V, first match played', chapter: 'defence', primary: 'chapters' },
  last: { name: 'After the last Advanced', chapter: 'supply-distribution', primary: 'chapters' },
};

/** What ties `Start` to its seal. */
export const TIES = { slab: 'Slab', twin: 'Two plates', named: 'Named button' } as const;
export type Tie = keyof typeof TIES;

export interface State {
  screen: 'select' | 'result' | 'popup';
  moment: string;
  outcome: string;
  tie: Tie;
  still: boolean;
  /** The match cannot be made: the line that says so. */
  fails: boolean;
}

/** New strings of #1104 (`i18n/en.ts` gets them with the code). */
export const WORDS = {
  matchWhy: 'A full match, with all you have learned.',
  nextChapter: 'Next chapter',
  playAgain: 'Play again',
  back: 'Main menu',
  startNamed: 'Start chapter {n}',
  startAdvanced: 'Start Advanced {n}',
  startLabel: 'Start {name}',
  againLabel: 'Play again: {name}',
  lockedLabel: 'Start {name}, locked. Opens after {before}.',
} as const;
