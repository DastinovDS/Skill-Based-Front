/**
 * The tutorial progress of the account, reactive (`progress.ts`; `docs/design/tutorial.md`, 7.8):
 * a chapter done, the entry popup turned off, the first match, the hints. The server keeps it
 * (`GET` and `PUT /api/me/tutorial`); a change shows at once and is sent in the background, in
 * order. The chapters done are the server's to record (it sees the goal); a chapter completed here
 * is shown at once and the server has it by the time the match ends. Without the server the
 * progress lives until the page closes.
 */
import { patiently, type Api } from '../api/http.ts';
import type { ChapterId } from '../protocol.gen.ts';
import {
  EMPTY_PROGRESS,
  fromWire,
  HINT_IDS,
  toFlags,
  type HintId,
  type TutorialProgress,
} from './progress.ts';

export class TutorialProgressState {
  current = $state.raw<TutorialProgress>(EMPTY_PROGRESS);
  /** `current` is the account's: without it a hint could show again and overwrite its flags. */
  loaded = $state(false);
  readonly #api: Api;
  #token: string | null = null;
  /** The sends in flight, one after the other: the last flags win. */
  #queue: Promise<void> = Promise.resolve();
  /** The number of the latest send: flags the server put off are not sent again over newer ones. */
  #sent = 0;

  constructor(api: Api) {
    this.#api = api;
  }

  /**
   * Loads the progress of the account with `token` (a start, a login, a new guest).
   * Best effort: a server that cannot be reached leaves the empty progress.
   */
  async load(token: string): Promise<void> {
    this.#token = token;
    this.current = EMPTY_PROGRESS;
    this.loaded = false;
    let loaded: TutorialProgress;
    try {
      loaded = fromWire(await this.#api.tutorialProgress(token));
    } catch {
      return;
    }
    if (this.#token !== token) return; // another account loaded meanwhile
    this.current = loaded;
    this.loaded = true;
  }

  /**
   * Asks once more for a progress that could not be loaded (the chapter select opens): without it
   * the chapters the account has done would stand locked. What was reached meanwhile is kept.
   */
  async retry(token: string): Promise<void> {
    if (this.loaded || this.#token !== token) return;
    let found: TutorialProgress;
    try {
      found = fromWire(await this.#api.tutorialProgress(token));
    } catch {
      return;
    }
    if (this.#token !== token) return;
    const here = this.current;
    this.current = {
      v: 1,
      done: [...found.done, ...here.done.filter((id) => !found.done.includes(id))],
      offerOff: found.offerOff || here.offerOff,
      firstMatch: found.firstMatch || here.firstMatch,
      firstMatchId: here.firstMatchId ?? found.firstMatchId,
      hints: HINT_IDS.filter((id) => found.hints.includes(id) || here.hints.includes(id)),
      hintsOff: found.hintsOff || here.hintsOff,
    };
    this.loaded = true;
  }

  /** The account left (log out, forgotten): the next one loads its own. */
  clear(): void {
    this.#token = null;
    this.current = EMPTY_PROGRESS;
    this.loaded = false;
  }

  #send(): void {
    const token = this.#token;
    if (token === null) return;
    const flags = toFlags(this.current);
    const seq = ++this.#sent;
    this.#queue = this.#queue
      .then(() =>
        patiently(
          () => this.#api.saveTutorialFlags(token, flags),
          () => seq === this.#sent && token === this.#token,
        ),
      )
      .then(
        () => undefined,
        () => undefined, // Not saved: the next change sends the flags again.
      );
  }

  #set(next: TutorialProgress): void {
    this.current = next;
    this.#send();
  }

  /**
   * A chapter reached its goal. The server records it itself; this only shows it at once (Charter
   * opens straight after) and sends nothing.
   */
  complete(chapter: ChapterId): void {
    if (this.current.done.includes(chapter)) return;
    this.current = { ...this.current, done: [...this.current.done, chapter] };
  }

  /** "Don't show again" on the entry popup. */
  turnOfferOff(): void {
    if (!this.current.offerOff) this.#set({ ...this.current, offerOff: true });
  }

  /** The chapter select started the first match: kept, so a reload keeps its hints and its mark. */
  startedFirstMatch(matchId: string): void {
    if (this.current.firstMatchId !== matchId)
      this.#set({ ...this.current, firstMatchId: matchId });
  }

  /** The match is the first match the chapter select started (it may run on after a reload). */
  isFirstMatch(matchId: string): boolean {
    return this.current.firstMatchId === matchId;
  }

  /** The first match ended: the tutorial counts as finished. */
  playedFirstMatch(): void {
    if (!this.current.firstMatch || this.current.firstMatchId !== null) {
      this.#set({ ...this.current, firstMatch: true, firstMatchId: null });
    }
  }

  /** A hint showed: never again. */
  hintShown(id: HintId): void {
    if (!this.current.hints.includes(id)) {
      this.#set({ ...this.current, hints: [...this.current.hints, id] });
    }
  }

  /** "Turn off hints". */
  turnHintsOff(): void {
    if (!this.current.hintsOff) this.#set({ ...this.current, hintsOff: true });
  }
}
