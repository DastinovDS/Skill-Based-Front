/**
 * The hints of a match (`docs/design/tutorial.md`, section 5): one card at a time, each shown once
 * per account, never with "Turn off hints", H4 never once its Advanced chapter is done. Of two
 * cases at once the more urgent shows, and the other waits for its next case. A hint never pauses
 * the match; it goes away after `HINT_SHOW_MS` or by its close button. The triggers are `hints.ts`.
 *
 * A card never moves the map (section 8.1): a hint is a `candidate` until its card has a spot, and
 * only then `current` and counted as seen. One with no spot waits while its reason holds, and the
 * others are tried meanwhile, the more urgent first. `current` and `candidate` are replaced when a
 * hint changes, not per snapshot.
 */
import type { ChapterId, ServerMsg } from '../protocol.gen.ts';
import { HintWatcher, type HintShow, type OwnThings } from './hints.ts';
import type { HintId, TutorialProgress } from './progress.ts';

/** A hint closes itself after this long (section 5). */
export const HINT_SHOW_MS = 12_000;
/** After a hint goes, the next one waits this long, so two cards do not read as one. */
export const HINT_GAP_MS = 1_500;

/** The Advanced chapter that teaches what a hint points at: done, the hint never shows. */
const TAUGHT_BY: Partial<Record<HintId, ChapterId>> = {
  H4: 'group-orders',
};

/** The part of the tutorial progress the hints read and write. */
export interface HintProgress {
  readonly current: TutorialProgress;
  hintShown(id: HintId): void;
  turnHintsOff(): void;
}

export interface HintClock {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const REAL_CLOCK: HintClock = {
  now: () => performance.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

export class HintCoach {
  /** The hint on screen, or null. */
  current = $state.raw<HintShow | null>(null);
  /** The hint whose card looks for a spot now: not on screen, not seen. */
  candidate = $state.raw<HintShow | null>(null);
  /** Bumped whenever another hint is taken up: its card and its mark start their motion again. */
  seq = $state(0);
  readonly #watcher: HintWatcher;
  readonly #progress: HintProgress;
  readonly #clock: HintClock;
  #timer: unknown = null;
  /** The time the card still has before it closes itself, and when it was last counted. */
  #left = 0;
  #since = 0;
  #held = false;
  #quietUntil = 0;

  constructor(watcher: HintWatcher, progress: HintProgress, clock: HintClock = REAL_CLOCK) {
    this.#watcher = watcher;
    this.#progress = progress;
    this.#clock = clock;
  }

  /**
   * Every message of the match: the snapshots and the events feed the triggers. A card is picked on
   * a snapshot only, so the cases of one tick compete by urgency.
   */
  onMessage(msg: ServerMsg): void {
    if (msg.type === 'event') this.#watcher.onEvent(msg);
    if (msg.type !== 'snapshot') return;
    this.#watcher.onSnapshot(msg);
    this.#pick();
  }

  /** What the player may click now: the card stands off it. */
  own(): OwnThings {
    return this.#watcher.own();
  }

  /** The client did not send an order to `group`: a fight holds it (H6). */
  onHeld(group: string): void {
    this.#watcher.onHeld(group);
    this.#pick();
  }

  /** The hints that may be taken up, the most urgent first; those never to show are let go. */
  #eligible(): HintShow[] {
    const progress = this.#progress.current;
    return this.#watcher.ready().filter((hint) => {
      const taughtBy = TAUGHT_BY[hint.id];
      if (!progress.hints.includes(hint.id) && !(taughtBy && progress.done.includes(taughtBy))) {
        return true;
      }
      this.#watcher.drop(hint.id);
      return false;
    });
  }

  #pick(): void {
    if (this.#progress.current.hintsOff) {
      this.candidate = null;
      return;
    }
    if (this.current !== null || this.#clock.now() < this.#quietUntil) {
      this.candidate = null;
      this.#watcher.miss();
      return;
    }
    const ready = this.#eligible();
    // A new case before those that wait; else the one being tried stays while its reason holds.
    this.#take(
      ready.find((hint) => !this.#watcher.waits(hint.id)) ??
        ready.find((hint) => hint.id === this.candidate?.id) ??
        ready[0] ??
        null,
    );
  }

  #take(hint: HintShow | null): void {
    const was = this.candidate;
    const same =
      hint !== null && was?.id === hint.id && was.node === hint.node && was.hud === hint.hud;
    if (same || (hint === null && was === null)) return;
    this.candidate = hint;
    if (hint !== null) this.seq += 1;
  }

  /** The card of `candidate` `#seq` has a spot: it is on screen and counts as seen. */
  shown(seq: number): void {
    const hint = this.candidate;
    if (hint === null || seq !== this.seq || this.current !== null) return;
    this.#watcher.drop(hint.id);
    this.#progress.hintShown(hint.id);
    this.candidate = null;
    this.current = hint;
    this.#held = false;
    this.#left = HINT_SHOW_MS;
    this.#run();
    this.#watcher.miss();
  }

  /** No spot for the card of `candidate` `#seq`: it waits, and the next one is tried. */
  noSpot(seq: number): void {
    const hint = this.candidate;
    if (hint === null || seq !== this.seq) return;
    this.#watcher.wait(hint.id);
    const ready = this.#eligible();
    const at = ready.findIndex((other) => other.id === hint.id);
    this.#take(
      ready.find((other) => !this.#watcher.waits(other.id)) ??
        ready[(at + 1) % ready.length] ??
        null,
    );
  }

  /** The card on screen has no spot left: it goes, as closed (it was seen). */
  lost(seq: number): void {
    if (seq === this.seq) this.close();
  }

  #run(): void {
    this.#since = this.#clock.now();
    this.#timer = this.#clock.setTimeout(() => {
      this.#timer = null;
      this.close();
    }, this.#left);
  }

  /**
   * The pointer or the focus is on the card: its time stands still while it is read (WCAG 2.2.1),
   * and runs on from where it was when they leave.
   */
  hold(on: boolean): void {
    if (this.current === null || on === this.#held) return;
    this.#held = on;
    if (on) {
      if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);
      this.#timer = null;
      this.#left = Math.max(0, this.#left - (this.#clock.now() - this.#since));
    } else {
      this.#run();
    }
  }

  /** The close button, or the time is up. */
  close(): void {
    if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);
    this.#timer = null;
    if (this.current === null) return;
    this.current = null;
    this.#quietUntil = this.#clock.now() + HINT_GAP_MS;
  }

  /** "Turn off hints": this one goes, no other shows again. */
  turnOff(): void {
    this.#progress.turnHintsOff();
    this.candidate = null;
    this.close();
  }

  /** Dev scenes: `hint` shows at once and stays (a frozen scene fires no trigger). */
  pin(hint: HintShow): void {
    this.current = hint;
    this.seq += 1;
  }

  destroy(): void {
    if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);
    this.#timer = null;
  }
}
