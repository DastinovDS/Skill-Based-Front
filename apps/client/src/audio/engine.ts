/**
 * Plays the recipes with the Web Audio API (#71). Every sound starts from a message of the server,
 * and Safari keeps a context suspended that no click started: so the context is made, or woken, by
 * the clicks and keys of the page (`listen`), and woken again when the browser suspends or
 * interrupts it. A sound that cannot start at once is dropped, not kept for later. At most `MAX_VOICES` sounds at once; the same sound again within `MERGE_S` is dropped.
 */
import { RECIPES, type SoundId } from './recipes.ts';

export const MAX_VOICES = 4;
export const MERGE_S = 0.15;
/** A sound that waited longer than this for the context is over: it is not played. */
export const LATE_MS = 250;
/** What a browser takes as the player's own act. */
const GESTURES = ['pointerdown', 'pointerup', 'keydown'] as const;

export class SoundEngine {
  #ctx: AudioContext | null = null;
  #master: GainNode | null = null;
  #volume = 1;
  #voices = 0;
  readonly #last = new Map<SoundId, number>();
  readonly #make: () => AudioContext | null;

  constructor(make: () => AudioContext | null) {
    this.#make = make;
  }

  /**
   * Wakes the context on every click and key of the page, and when the page is shown again.
   * Nothing sounds by this. Returns the way to stop listening.
   */
  listen(page: Document): () => void {
    const gesture = (): void => {
      const ctx = this.#context();
      if (ctx !== null) this.#wake(ctx);
    };
    const shown = (): void => {
      if (!page.hidden && this.#ctx !== null) this.#wake(this.#ctx);
    };
    for (const type of GESTURES) page.addEventListener(type, gesture, true);
    page.addEventListener('visibilitychange', shown);
    return () => {
      for (const type of GESTURES) page.removeEventListener(type, gesture, true);
      page.removeEventListener('visibilitychange', shown);
    };
  }

  /** Master volume 0..1. */
  setVolume(volume: number): void {
    this.#volume = volume;
    if (this.#master !== null) this.#master.gain.value = volume;
  }

  play(id: SoundId): void {
    const ctx = this.#context();
    if (ctx === null) return;
    if (ctx.state === 'running') {
      this.#start(ctx, id);
      return;
    }
    const asked = performance.now();
    this.#wake(ctx, () => {
      if (performance.now() - asked <= LATE_MS) this.#start(ctx, id);
    });
  }

  /** Resumes a context that is not running: `suspended`, or Safari's `interrupted`. */
  #wake(ctx: AudioContext, then?: () => void): void {
    if (ctx.state === 'running' || ctx.state === 'closed') return;
    ctx.resume().then(then, () => undefined);
  }

  #start(ctx: AudioContext, id: SoundId): void {
    if (this.#master === null) return;
    const now = ctx.currentTime;
    const last = this.#last.get(id);
    if (last !== undefined && now - last < MERGE_S) return;
    if (this.#voices >= MAX_VOICES) return;
    this.#last.set(id, now);
    this.#voices += 1;
    let end = now;
    for (const tone of RECIPES[id]) {
      const start = now + tone.at;
      const stop = start + tone.dur;
      end = Math.max(end, stop);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone.wave;
      osc.frequency.setValueAtTime(tone.from, start);
      if (tone.to !== undefined) osc.frequency.exponentialRampToValueAtTime(tone.to, stop);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(tone.gain, start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, stop);
      osc.connect(gain);
      gain.connect(this.#master);
      osc.start(start);
      osc.stop(stop + 0.02);
    }
    // The voice is free when the last tone is over.
    setTimeout(
      () => {
        this.#voices = Math.max(0, this.#voices - 1);
      },
      Math.ceil((end - now) * 1000) + 30,
    );
  }

  #context(): AudioContext | null {
    if (this.#ctx !== null) return this.#ctx;
    let ctx: AudioContext | null;
    try {
      ctx = this.#make();
    } catch {
      ctx = null;
    }
    if (ctx === null) return null;
    this.#ctx = ctx;
    this.#master = ctx.createGain();
    this.#master.gain.value = this.#volume;
    this.#master.connect(ctx.destination);
    // Suspended or interrupted by the browser: ask again (refused until it may run).
    ctx.onstatechange = () => {
      this.#wake(ctx);
    };
    return ctx;
  }
}
