/**
 * Ring buffer of server snapshots by tick, and the render clock (CLI-02, #58).
 *
 * Rendering runs `delayTicks` (2-3) behind the newest snapshot so that there are always two
 * snapshots to interpolate between. Plain TypeScript, not `$state` (AGENTS.md, 7.2): the render
 * loop calls `sample()` every frame, the HUD reads a snapshot 10 times a second elsewhere.
 *
 * The render time advances with the wall clock, 1 tick per `tickMs`, and is kept inside
 * [newest - delayTicks, newest - delayTicks + 1]: a late snapshot makes the picture wait (never
 * extrapolate), and a pause of the render loop or a long gap makes it jump into the window. The
 * upper bound keeps the cushion: the clock never runs ahead of the snapshots by more than one tick,
 * so after a stall the delay is still `delayTicks`, not zero.
 */
import type { SnapshotMsg } from '../protocol.gen.ts';
import { interpolateFrame, type RenderFrame } from './interpolate.ts';

/** How long the picture runs on after the last snapshot, ticks: the longest end of a fight. */
const RUN_ON_TICKS = 40;

export interface SnapshotBufferOptions {
  /** How many ticks the render time stays behind the newest snapshot. Default 2. */
  delayTicks?: number;
  /** Snapshots kept. Default 8. */
  capacity?: number;
  /** Tick length in ms (`1000 / ruleset_public.tick_hz`). Default 100. */
  tickMs?: number;
  /** Monotonic clock in ms. Default `performance.now()`. */
  now?: () => number;
}

/** What `push` did with a snapshot. */
export type PushResult = 'added' | 'duplicate' | 'stale';

export class SnapshotBuffer {
  #delayTicks: number;
  #finished = false;
  #held = false;
  /** How long the picture runs on in this hold, ticks. */
  #runOn = RUN_ON_TICKS;
  readonly #capacity: number;
  readonly #tickMs: number;
  readonly #now: () => number;

  /** Ascending by `tick`, no equal ticks. */
  #snapshots: SnapshotMsg[] = [];
  #renderTick = 0;
  #lastSampleAt = 0;
  /** Ticks the picture has run on past a last snapshot (`RenderFrame.over`): in all, and in this wait. */
  #over = 0;
  #waited = 0;

  constructor(opts: SnapshotBufferOptions = {}) {
    this.#delayTicks = opts.delayTicks ?? 2;
    this.#capacity = Math.max(2, opts.capacity ?? 8);
    this.#tickMs = opts.tickMs ?? 100;
    this.#now = opts.now ?? (() => performance.now());
  }

  get size(): number {
    return this.#snapshots.length;
  }

  get newestTick(): number | null {
    return this.#snapshots.at(-1)?.tick ?? null;
  }

  get delayTicks(): number {
    return this.#delayTicks;
  }

  set delayTicks(ticks: number) {
    this.#delayTicks = Math.max(0, ticks);
  }

  /**
   * Add a snapshot. The same tick twice is a `duplicate` and an older tick than the newest is
   * `stale` (the connection is ordered, so it is a resent frame); both are ignored. A gap in
   * ticks is fine: the server keeps only its latest snapshot for a slow client.
   */
  push(snapshot: SnapshotMsg): PushResult {
    const newest = this.newestTick;
    if (newest !== null && snapshot.tick < newest) return 'stale';
    if (snapshot.tick === newest) return 'duplicate';
    if (newest === null) {
      this.#renderTick = snapshot.tick - this.#delayTicks;
      this.#lastSampleAt = this.#now();
    }
    this.#waited = 0;
    this.#snapshots.push(snapshot);
    if (this.#snapshots.length > this.#capacity) this.#snapshots.shift();
    return 'added';
  }

  /** Forget everything: on `resync` and on reconnect the next snapshot starts a new timeline. */
  clear(): void {
    this.#snapshots = [];
    this.#finished = false;
    this.#over = 0;
    this.#waited = 0;
  }

  /**
   * The match is over (`match_end`): no snapshot will follow the last one, so the render time may
   * run on up to it instead of staying `delayTicks` behind (#819: the capture that ends a match is
   * drawn before the result screen). Still no extrapolation past the last snapshot: only `over` runs
   * on, by which the end of a fight is played out (#1077).
   */
  finish(): void {
    this.#finished = true;
  }

  /**
   * The server holds the match still (a tutorial chapter waits at a card, #806): no snapshot comes
   * until it resumes, so the render time may run on up to the newest one, like after `finish()`,
   * and the card is seen over the frame of its own tick (review 4, P1). After the hold the render
   * time waits there until the snapshots are `delayTicks` ahead again (the window's upper bound is
   * at least the held tick then): it never runs back. `runOn`: the picture stands still so many ticks
   * past that frame (#1092: with the shot a card speaks of in the air); null: whatever is under way
   * is played to its end.
   */
  hold(on: boolean, runOn: number | null = null): void {
    this.#held = on;
    this.#runOn = runOn ?? RUN_ON_TICKS;
  }

  get held(): boolean {
    return this.#held;
  }

  /** The frame to draw now; `null` until the first snapshot. */
  sample(): RenderFrame | null {
    const newest = this.newestTick;
    const oldest = this.#snapshots[0];
    if (newest === null || oldest === undefined) return null;

    const now = this.#now();
    this.#renderTick += (now - this.#lastSampleAt) / this.#tickMs;
    this.#lastSampleAt = now;
    const earliest = newest - this.#delayTicks;
    const last = this.#finished || this.#held;
    const latest = last ? newest : Math.min(newest, earliest + 1);
    if (last && this.#renderTick > latest) {
      const ran = Math.min(this.#renderTick - latest, Math.max(0, this.#runOn - this.#waited));
      this.#waited += ran;
      this.#over += ran;
    }
    this.#renderTick = Math.min(latest, Math.max(earliest, this.#renderTick));

    // `a`: the newest snapshot not after the render time (the oldest one if none is);
    // `b`: the one right after it.
    let i = this.#snapshots.length - 1;
    while (i > 0 && (this.#snapshots[i] as SnapshotMsg).tick > this.#renderTick) i--;
    const a = this.#snapshots[i] as SnapshotMsg;
    const frame = interpolateFrame(a, this.#snapshots[i + 1] ?? null, this.#renderTick);
    return { ...frame, over: this.#over };
  }
}
