/**
 * The calls for attention of the signs at the screen edge (motion.md, section 4, #1087): a sign pulses a few
 * times when the danger of its city grows, then rests; one sign at a time, the most urgent one. Pure, ms in.
 */
import { THREAT_RANK, grew, type CityThreat, type CityThreatKind } from '../match/cityThreats.ts';

/** One pulse, ms, and how many a kind has; "taken" does not call. */
export const BEAT_MS = 900;
export const BEATS: Readonly<Record<CityThreatKind, number>> = { fight: 3, plan: 2, taken: 0 };

/** A sign that pulses now, and how far out it is, 0..1. */
export interface Beat {
  readonly node: number;
  readonly beat: number;
}

const same = (a: CityThreat, b: CityThreat): boolean => a.node === b.node && a.at === b.at;

export class EdgeCalls {
  #call: { readonly threat: CityThreat; readonly start: number; readonly end: number } | null =
    null;
  /** The last call of each city: it does not call twice for one danger. */
  readonly #made = new Map<number, CityThreat>();

  /**
   * The sign that pulses at `now`. `tops`: the threat each sign shows on top. `quiet`: nothing pulses (less
   * motion, or the capital has the word). A call once begun pulses all its beats; only a more urgent one takes
   * over, after the beat that runs. One that waited for longer than its own beats take does not come any more.
   */
  next(tops: readonly CityThreat[], now: number, quiet: boolean): Beat | null {
    if (quiet) {
      this.#call = null;
      return null;
    }
    const waiting = tops
      .filter((t) => grew(t) && now - t.at < BEAT_MS * BEATS[t.kind] && !this.#called(t))
      .sort((a, b) => THREAT_RANK[a.kind] - THREAT_RANK[b.kind] || b.at - a.at)[0];
    let call = this.#call;
    if (
      call !== null &&
      waiting !== undefined &&
      THREAT_RANK[waiting.kind] < THREAT_RANK[call.threat.kind]
    ) {
      const beats = Math.ceil((now - call.start) / BEAT_MS);
      call = { ...call, end: Math.min(call.end, call.start + beats * BEAT_MS) };
    }
    const told = call?.threat;
    if (call !== null && (now >= call.end || !tops.some((t) => told && same(t, told)))) call = null;
    if (call === null && waiting !== undefined) {
      call = { threat: waiting, start: now, end: now + BEAT_MS * BEATS[waiting.kind] };
      this.#made.set(waiting.node, waiting);
    }
    this.#call = call;
    if (call === null) return null;
    const turn = (2 * Math.PI * (now - call.start)) / BEAT_MS;
    return { node: call.threat.node, beat: 0.5 - 0.5 * Math.cos(turn) };
  }

  #called(threat: CityThreat): boolean {
    const made = this.#made.get(threat.node);
    return made !== undefined && same(made, threat);
  }
}
