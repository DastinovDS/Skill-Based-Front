/**
 * Playback of a replay (CLI-10, #66): a `RenderSource` for the map, driven by a clock that the
 * viewer controls (play/pause, speed, seek). Between two frames (2 a second) the picture is
 * interpolated by CLI-02, so the motion is smooth at ×1 and still readable at ×16.
 *
 * Plain TypeScript, no Svelte state: the map asks for `frame()` every animation frame, the
 * controls poll the getters a few times a second (a getter moves the clock too, so the controls
 * stay right even when nothing draws).
 */
import { interpolateFrame, type RenderFrame } from '../net/interpolate.ts';
import type { EventMsg, PlayerId, SnapshotMsg } from '../protocol.gen.ts';
import type { RenderRules } from '../render/renderRules.ts';
import type { RenderSource } from '../render/source.ts';
import { hasVision, replayRenderRules, type ReplayFile } from './replayFile.ts';
import { buildTimeline, type Timeline } from './timeline.ts';

/** Playback speeds of the controls. */
export const SPEEDS = [1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];

/** Fight marks live a few seconds, so a short tail of events before the position is enough. */
const EVENT_TAIL = 64;

/** How long the picture runs on after a match played to its end, ticks: the longest end of a fight. */
const RUN_ON_TICKS = 40;

export class ReplayPlayer implements RenderSource {
  readonly tickHz: number;
  /** The last tick of the match. */
  readonly duration: number;
  readonly outcome: ReplayFile['outcome'];
  /** The rule numbers of the map, from the file header (`replayRenderRules`, ARC-C02). */
  readonly rules: RenderRules;
  readonly #file: ReplayFile;
  /** The full reveal, then the fog of player 0 and of player 1 once asked for (#600). */
  readonly #timelines = new Map<PlayerId | null, Timeline>();
  #timeline: Timeline;
  #fogOf: PlayerId | null = null;
  readonly #now: () => number;
  #position = 0;
  #playing = false;
  #speed: Speed = 1;
  #lastAt = 0;
  /** Ticks the picture has run on since the match was played to its end (`RenderFrame.over`); `null`: it was not. */
  #over: number | null = null;
  #eventEnd = -1;
  #events: readonly EventMsg[] = [];

  constructor(file: ReplayFile, now: () => number = () => performance.now()) {
    this.tickHz = file.tick_hz;
    this.duration = file.frames.at(-1)?.t ?? 0;
    this.outcome = file.outcome;
    this.#file = file;
    this.rules = replayRenderRules(file);
    this.#timeline = buildTimeline(file);
    this.#timelines.set(null, this.#timeline);
    this.#now = now;
  }

  /** Whose fog the map shows (#600); `null`: none, the full reveal. */
  get fogOf(): PlayerId | null {
    return this.#fogOf;
  }

  /**
   * Show the match as `side` saw it, from the per-player key of the file (#598), or with `null`
   * the full reveal. A file without that key keeps the full reveal. The position stays.
   */
  showFogOf(side: PlayerId | null): void {
    const fogOf = hasVision(this.#file) ? side : null;
    let timeline = this.#timelines.get(fogOf);
    if (timeline === undefined) {
      timeline = buildTimeline(this.#file, fogOf);
      this.#timelines.set(fogOf, timeline);
    }
    this.#fogOf = fogOf;
    this.#timeline = timeline;
  }

  /** Render time in ticks (fractional). */
  get position(): number {
    this.#advance();
    return this.#position;
  }

  get playing(): boolean {
    this.#advance();
    return this.#playing;
  }

  get speed(): Speed {
    return this.#speed;
  }

  get ended(): boolean {
    this.#advance();
    return this.#position >= this.duration;
  }

  /** The snapshot at or before the position: the numbers the scoreboard shows. */
  get current(): SnapshotMsg {
    this.#advance();
    return this.#timeline.snapshots[this.#index(this.#position)] as SnapshotMsg;
  }

  play(): void {
    if (this.#playing) return;
    if (this.#position >= this.duration) {
      this.#position = 0;
      this.#over = null;
    }
    this.#advance();
    this.#playing = true;
  }

  pause(): void {
    this.#advance();
    this.#playing = false;
  }

  toggle(): void {
    if (this.#playing) this.pause();
    else this.play();
  }

  setSpeed(speed: Speed): void {
    this.#advance();
    this.#speed = speed;
  }

  /** Jump to a tick (clamped to the match). Keeps playing or staying paused. */
  seek(tick: number): void {
    this.#lastAt = this.#now();
    this.#over = null;
    this.#position = Math.min(this.duration, Math.max(0, tick));
  }

  frame(): RenderFrame {
    this.#advance();
    return this.#frameAt(this.#position, this.#over ?? 0);
  }

  /** The picture of an earlier tick and what had happened by then; the position stays. */
  past(tick: number): { readonly frame: RenderFrame; readonly events: readonly EventMsg[] } {
    const end = this.#eventsBy(tick);
    return {
      frame: this.#frameAt(tick, 0),
      events: this.#timeline.events.slice(Math.max(0, end - EVENT_TAIL), end),
    };
  }

  #frameAt(tick: number, over: number): RenderFrame {
    const { snapshots, groupOwners, packetOwners } = this.#timeline;
    const i = this.#index(tick);
    const frame = interpolateFrame(snapshots[i] as SnapshotMsg, snapshots[i + 1] ?? null, tick);
    return {
      ...frame,
      groups: frame.groups.map((g) => ({ ...g, owner: groupOwners.get(g.group.id) })),
      packets: frame.packets.map((p) => ({ ...p, owner: packetOwners.get(p.packet.id) })),
      owners: groupOwners,
      over,
    };
  }

  /** Events up to the position; the same array while that set is unchanged. */
  events(): readonly EventMsg[] {
    const end = this.#eventsBy(this.#position);
    if (end !== this.#eventEnd) {
      this.#eventEnd = end;
      this.#events = this.#timeline.events.slice(Math.max(0, end - EVENT_TAIL), end);
    }
    return this.#events;
  }

  /** How many events there are up to `tick`. */
  #eventsBy(tick: number): number {
    const all = this.#timeline.events;
    let lo = 0;
    let hi = all.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((all[mid] as EventMsg).tick <= tick) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  #advance(): void {
    const now = this.#now();
    if (this.#playing) {
      const ticks = ((now - this.#lastAt) / 1000) * this.tickHz * this.#speed;
      this.#position = Math.min(this.duration, this.#position + ticks);
      if (this.#position >= this.duration) {
        this.#playing = false;
        this.#over = 0;
      }
    } else if (this.#over !== null) {
      const ticks = ((now - this.#lastAt) / 1000) * this.tickHz;
      this.#over = Math.min(RUN_ON_TICKS, this.#over + ticks);
    }
    this.#lastAt = now;
  }

  /** Index of the last snapshot not after `tick`. */
  #index(tick: number): number {
    const { snapshots } = this.#timeline;
    let lo = 0;
    let hi = snapshots.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((snapshots[mid] as SnapshotMsg).tick <= tick) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
}
