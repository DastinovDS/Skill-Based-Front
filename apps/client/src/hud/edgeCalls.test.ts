import { describe, expect, it } from 'vitest';
import type { CityThreat, CityThreatKind } from '../match/cityThreats.ts';
import { EdgeCalls } from './edgeCalls.ts';

// Expected values: `docs/design/ui-style.md`, section 94 ("call for attention": 900 ms, 2 times for a plan, 3 for a
// fight, none for taken, one at a time) and `docs/design/motion.md`, section 4.

const threat = (
  node: number,
  kind: CityThreatKind,
  at: number,
  before: CityThreatKind | null = null,
): CityThreat => ({ node, kind, from: 0, at, since: 0, before, plan: null, way: 0 });

/** Runs the calls every 10 ms; the full pulses of each sign, in their order. */
function run(
  tops: (now: number) => readonly CityThreat[],
  until: number,
  quiet: (now: number) => boolean = () => false,
): { pulses: string[]; last: number } {
  const calls = new EdgeCalls();
  const pulses: string[] = [];
  let last = 0;
  let up = false;
  for (let now = 0; now <= until; now += 10) {
    const call = calls.next(tops(now), now, quiet(now));
    const beat = call?.beat ?? 0;
    if (beat > 0.99 && !up) {
      up = true;
      pulses.push(String(call?.node));
    }
    if (beat < 0.01) up = false;
    if (beat > 0) last = now;
  }
  return { pulses, last };
}

describe('the calls for attention', () => {
  it('a plan pulses twice, a fight three times, then the sign rests; a city taken does not pulse', () => {
    expect(run(() => [threat(1, 'plan', 0)], 60_000)).toEqual({ pulses: ['1', '1'], last: 1790 });
    expect(run(() => [threat(1, 'fight', 0)], 60_000)).toEqual({
      pulses: ['1', '1', '1'],
      last: 2690,
    });
    expect(run(() => [threat(1, 'taken', 0)], 60_000).pulses).toEqual([]);
  });

  it('pulses again when a plan becomes a fight, not when a fight falls back to a plan', () => {
    const story = (now: number): CityThreat[] =>
      now < 5000
        ? [threat(1, 'plan', 0)]
        : now < 15_000
          ? [threat(1, 'fight', 5000, 'plan')]
          : [threat(1, 'plan', 15_000, 'fight')];
    expect(run(story, 60_000).pulses).toEqual(['1', '1', '1', '1', '1']);
  });

  it('a sign that comes long after its danger began rests at once', () => {
    expect(run((now) => (now < 4000 ? [] : [threat(1, 'fight', 0)]), 20_000).pulses).toEqual([]);
  });

  it('one at a time, the most urgent one', () => {
    const both = [threat(1, 'plan', 0), threat(2, 'fight', 0)];
    expect(run(() => both, 20_000).pulses).toEqual(['2', '2', '2']);
  });

  it('a more urgent one takes over after the beat that runs', () => {
    const story = (now: number): CityThreat[] => [
      threat(1, 'plan', 0),
      ...(now < 500 ? [] : [threat(2, 'fight', 500)]),
    ];
    expect(run(story, 20_000)).toEqual({ pulses: ['1', '2', '2', '2'], last: 900 + 2690 });
  });

  it('an equal one waits until the first is done', () => {
    const story = (now: number): CityThreat[] => [
      threat(1, 'fight', 0),
      ...(now < 1000 ? [] : [threat(2, 'fight', 1000)]),
    ];
    expect(run(story, 20_000).pulses).toEqual(['1', '1', '1', '2', '2', '2']);
  });

  it('many at once do not make a row of calls', () => {
    const eight = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => threat(n, 'fight', 0));
    expect(run(() => eight, 60_000).pulses).toHaveLength(3);
  });

  it('is cut when the sign goes or another city comes on top', () => {
    expect(run((now) => (now < 1000 ? [threat(1, 'fight', 0)] : []), 20_000).pulses).toEqual(['1']);
  });

  it('rests while the capital calls', () => {
    const calls = run(
      () => [threat(1, 'fight', 0)],
      20_000,
      () => true,
    );
    expect(calls.pulses).toEqual([]);
  });
});
