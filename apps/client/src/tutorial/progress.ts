/**
 * The tutorial progress of the account (`docs/design/tutorial.md`, section 7.8): kept by the server
 * (`GET` and `PUT /api/me/tutorial`), a guest has its own. Plain TypeScript: the shapes and the
 * conversion from the wire.
 */
import type { TutorialFlagsWire, TutorialProgressWire } from '../api/http.ts';
import type { ChapterId } from '../protocol.gen.ts';
import { ADVANCED_CHAPTERS, isChapterId, MAIN_CHAPTERS } from './chapters.ts';

/** The hints of a match (section 5); H5 left with the rally point (#1099). */
export type HintId = 'H1' | 'H2' | 'H3' | 'H4' | 'H6' | 'H7' | 'H8' | 'H9';
export const HINT_IDS: readonly HintId[] = ['H1', 'H2', 'H3', 'H4', 'H6', 'H7', 'H8', 'H9'];

export interface TutorialProgress {
  readonly v: 1;
  /** The chapters completed at least once. */
  readonly done: readonly ChapterId[];
  /** "Don't show again" was ticked on the entry popup. */
  readonly offerOff: boolean;
  /** The first match (from the chapter select) was played: the tutorial counts as finished. */
  readonly firstMatch: boolean;
  /**
   * The match the chapter select started as the first match while it runs: a reload returns to it
   * with its hints, and its end marks the tutorial finished (`firstMatch`).
   */
  readonly firstMatchId: string | null;
  /** The hints already shown (section 5). */
  readonly hints: readonly HintId[];
  /** "Turn off hints". */
  readonly hintsOff: boolean;
}

export const EMPTY_PROGRESS: TutorialProgress = {
  v: 1,
  done: [],
  offerOff: false,
  firstMatch: false,
  firstMatchId: null,
  hints: [],
  hintsOff: false,
};

/** The progress as the server sent it (it validates; an unknown id is dropped all the same). */
export function fromWire(wire: TutorialProgressWire): TutorialProgress {
  return {
    v: 1,
    done: [...new Set((wire.done ?? []).filter(isChapterId))],
    offerOff: wire.offer_off,
    firstMatch: wire.first_match,
    firstMatchId: wire.first_match_id ?? null,
    hints: HINT_IDS.filter((id) => (wire.hints ?? []).includes(id)),
    hintsOff: wire.hints_off,
  };
}

/** What `PUT` takes: the flags, never the chapters. */
export function toFlags(progress: TutorialProgress): TutorialFlagsWire {
  return {
    offer_off: progress.offerOff,
    first_match: progress.firstMatch,
    first_match_id: progress.firstMatchId,
    hints: [...progress.hints],
    hints_off: progress.hintsOff,
  };
}

/** The place of a chapter on the chapter select (Charter, section 3). */
export type SealState = 'done' | 'next' | 'open' | 'locked';

/** A seat of Charter: a chapter, or the first match (`match`). */
export type CharterSeat = ChapterId | 'match';

/** The order of the seats: the main rule, the first match at its end, then the Advanced rule. */
export const CHARTER_ORDER: readonly CharterSeat[] = [
  ...MAIN_CHAPTERS,
  'match',
  ...ADVANCED_CHAPTERS,
];

/**
 * The state of every seat (section 1, round 7): a main chapter opens when the one before it is done,
 * the first match and the Advanced chapters when V is done. A first match already played stays open.
 * The next one is the first open seat, the first match included.
 */
export function sealStates(progress: TutorialProgress): Readonly<Record<CharterSeat, SealState>> {
  const done = new Set<string>(progress.done);
  if (progress.firstMatch) done.add('match');
  const states = {} as Record<CharterSeat, SealState>;
  for (const seat of CHARTER_ORDER) {
    const before = openedBy(seat);
    states[seat] = done.has(seat)
      ? 'done'
      : before === null || done.has(before)
        ? 'open'
        : 'locked';
  }
  const next = CHARTER_ORDER.find((seat) => states[seat] === 'open');
  if (next !== undefined) states[next] = 'next';
  return states;
}

/** The seat Charter chooses when it opens: the next one, else (all done) the first match. */
export function defaultSeat(progress: TutorialProgress): CharterSeat {
  const states = sealStates(progress);
  return CHARTER_ORDER.find((seat) => states[seat] === 'next') ?? 'match';
}

/** What opens a seat ("Opens after ..."): the chapter before it on the main road, V for the rest. */
export function openedBy(seat: CharterSeat): ChapterId | null {
  const main = MAIN_CHAPTERS.findIndex((id) => id === seat);
  if (main < 0) return 'defence';
  return MAIN_CHAPTERS[main - 1] ?? null;
}

/**
 * Where the result of `chapter` leads (section 1, round 7): the next chapter on its road, done or
 * not; after V the first match, unless it was played; null: the chapter select.
 */
export function wayOn(chapter: ChapterId, progress: TutorialProgress): CharterSeat | null {
  if (chapter === 'defence') return progress.firstMatch ? null : 'match';
  const road: readonly ChapterId[] = MAIN_CHAPTERS.some((id) => id === chapter)
    ? MAIN_CHAPTERS
    : ADVANCED_CHAPTERS;
  return road[road.indexOf(chapter) + 1] ?? null;
}

/**
 * The entry popup may show (section 3, "Entry"): no chapter done, the first match not played, and
 * "Don't show again" not ticked. Whether the player has played a match is the caller's question.
 */
export function offerAllowed(progress: TutorialProgress): boolean {
  return progress.done.length === 0 && !progress.firstMatch && !progress.offerOff;
}
