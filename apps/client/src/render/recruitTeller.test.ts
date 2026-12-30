import { describe, expect, it } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import { film, type Film } from '../dev/films.ts';
import { interpolateFrame } from '../net/interpolate.ts';
import type { MapFile, SnapshotMsg } from '../protocol.gen.ts';
import { LineTeller } from './lineTeller.ts';
import { RecruitTeller, type StackNow } from './recruitTeller.ts';

const ridge = ridgeJson as unknown as MapFile;
/** `mvp-7`: a unit takes 3 s, ten ticks a second. */
const UNIT = 30;
const TICK_HZ = 10;

/** Plays a film to the tellers as the map does; `sparse`: a snapshot every so many ticks, as in a replay. */
function player(
  f: Film,
  {
    still = false,
    sparse = 1,
    unit = UNIT,
  }: { still?: boolean; sparse?: number; unit?: number | null } = {},
) {
  const lines = new LineTeller(ridge, 0);
  const teller = new RecruitTeller();
  const shots = new Map<number, SnapshotMsg>();
  const shot = (tick: number): SnapshotMsg => {
    const known = shots.get(tick) ?? f.snapshot(tick);
    shots.set(tick, known);
    return known;
  };
  const show = (tick: number) => {
    const base = Math.floor(tick / sparse) * sparse;
    const frame = interpolateFrame(shot(base), shot(base + sparse), tick);
    const events = f.events.filter((e) => e.tick <= tick);
    lines.update(frame, events);
    teller.update(frame, events, lines.stories, lines.now, unit, TICK_HZ, still);
    return frame;
  };
  const run = (from: number, to: number, step = 1): void => {
    for (let t = from; t <= to; t += step) show(t);
  };
  const stack = (id: number): StackNow | undefined => teller.stacks.get(id);
  return { teller, show, run, stack };
}

const quiet = film('recruit_quiet');
/** Fairground: three queued at 2410, made at 2440, 2470 and 2500; Outpost has no room from 2538. */
const FAIR = 18;

describe('RecruitTeller: the queue (#1084, ui-style 87)', () => {
  it('counts the queued helmets and the share of the first one, between two snapshots too', () => {
    const { run, show, stack } = player(quiet);
    run(2400, 2420);
    expect(stack(FAIR)?.count).toBe(3);
    const at = stack(FAIR)?.made ?? 0;
    show(2420.5);
    expect((stack(FAIR)?.made ?? 0) - at).toBeCloseTo(0.5 / UNIT, 9);
    expect(stack(FAIR)?.halt).toBe(false);
  });

  it('begins the next one as a unit is made, and has it come forward', () => {
    const { run, show, stack } = player(quiet);
    run(2400, 2439);
    expect(stack(FAIR)?.count).toBe(3);
    show(2440);
    expect(stack(FAIR)).toMatchObject({ count: 2, slide: 1 });
    expect(stack(FAIR)?.made).toBeLessThan(0.1);
    show(2442);
    expect(stack(FAIR)?.slide).toBeGreaterThan(0);
    show(2444);
    expect(stack(FAIR)?.slide).toBe(0);
  });

  it('shows nothing for an empty queue: the free places are not on the map', () => {
    const { run, stack } = player(quiet);
    run(2400, 2404);
    for (const node of quiet.snapshot(2404).view.nodes)
      if ((node.recruit_queue ?? 0) === 0) expect(stack(node.id)).toBeUndefined();
  });

  it('never shows anything of the opponent: the view has no queue of theirs', () => {
    const { teller, show } = player(quiet);
    for (let t = 2400; t <= 2700; t += 1) {
      const { base } = show(t);
      for (const id of teller.stacks.keys()) expect(base.view.nodes[id]?.owner).toBe(0);
      for (const made of teller.made) expect(made.player).toBe(0);
    }
  });

  it('shows nothing while the time a unit takes is not known', () => {
    const { run, teller } = player(quiet, { unit: null });
    run(2400, 2445);
    expect(teller.stacks.size).toBe(0);
    expect(teller.made).toHaveLength(0);
  });

  it('lights the barracks only while a unit is being made', () => {
    const { run, teller } = player(quiet);
    run(2400, 2420);
    expect(teller.working.has(FAIR)).toBe(true);
    run(2421, 2560);
    // Outpost waits for room: its barracks rests.
    const waiting = quiet.snapshot(2560).view.nodes.find((n) => n.recruit_waiting === true);
    if (waiting === undefined) throw new Error('nobody waits');
    expect(teller.stacks.get(waiting.id)?.waits).toBeGreaterThan(20);
    expect(teller.stacks.get(waiting.id)?.made).toBe(1);
    expect(teller.working.has(waiting.id)).toBe(false);
  });

  it('takes the last one off when the queue is cut without a unit made', () => {
    const { run, show, stack } = player(quiet);
    let before = 0;
    let cut: number | null = null;
    run(2400, 2496);
    const id = 10;
    for (let t = 2497; t <= 2545 && cut === null; t++) {
      before = quiet.snapshot(t - 1).view.nodes[id]?.recruit_queue ?? 0;
      show(t);
      const born = quiet.events.some(
        (e) => e.kind === 'recruited' && e.data.node === id && e.tick === t,
      );
      const now = quiet.snapshot(t).view.nodes[id]?.recruit_queue ?? 0;
      if (now < before && !born) cut = t;
    }
    if (cut === null) throw new Error('nothing is cancelled');
    expect(stack(id)).toMatchObject({ count: before - 1, gone: 1, slide: 0 });
    run(cut + 1, cut + 3);
    expect(stack(id)?.gone).toBe(0);
  });
});

describe('RecruitTeller: a made unit', () => {
  const units = (groups: readonly { group: { units: number; location: unknown } }[]): number =>
    groups
      .filter((g) => (g.group.location as { node?: number }).node === FAIR)
      .reduce((n, g) => n + g.group.units, 0);

  it('flies for 0.6 s and counts in the city when it has arrived', () => {
    const { run, show, teller } = player(quiet);
    run(2400, 2439);
    const before = units(teller.hold(show(2439.5)).groups);
    const born = show(2440);
    expect(teller.made).toMatchObject([
      expect.objectContaining({ tick: 2440 }),
      expect.objectContaining({ tick: 2440 }),
    ]);
    expect(units(born.groups)).toBe(before + 1);
    expect(units(teller.hold(born).groups)).toBe(before);
    expect(units(teller.hold(show(2445.9)).groups)).toBe(before);
    const landed = show(2446);
    expect(teller.made).toHaveLength(0);
    expect(teller.hold(landed)).toBe(landed);
    expect(units(landed.groups)).toBe(before + 1);
  });

  it('gives the map the same snapshot while the same units are on their way', () => {
    const { run, show, teller } = player(quiet);
    run(2400, 2440);
    const a = teller.hold(show(2440.2));
    const b = teller.hold(show(2440.7));
    expect(b.base).toBe(a.base);
  });

  it('with less motion the number changes at once, nothing flies and nothing slides', () => {
    const { run, show, stack, teller } = player(quiet, { still: true });
    run(2400, 2439);
    const born = show(2440);
    expect(teller.made).toHaveLength(0);
    expect(teller.hold(born)).toBe(born);
    expect(stack(FAIR)).toMatchObject({ count: 2, slide: 0, join: 1 });
  });

  it('flies too when the file of a replay has no key for the empty queue left behind', () => {
    const city = { ...ridge.nodes[FAIR] };
    const base = quiet.snapshot(2440);
    const shot = (tick: number, queue: number | null, owner: 0 | 1 = 0): SnapshotMsg => ({
      ...base,
      tick,
      view: {
        ...base.view,
        fights: [],
        nodes: base.view.nodes.map((n) =>
          n.id === city.id ? { ...n, owner, recruit_queue: queue, recruit_progress: queue } : n,
        ),
      },
    });
    const born = { type: 'event', tick: 2440, kind: 'recruited' } as const;
    for (const [before, player, flies] of [
      [1, 0, 1],
      // A queue the view never told: the opponent's in the view of one side.
      [null, 1, 0],
    ] as const) {
      const teller = new RecruitTeller();
      const events = [{ ...born, data: { node: FAIR, player, group: 'g' } }];
      for (const [tick, queue] of [
        [2435, before],
        [2440, null],
      ] as const) {
        const frame = interpolateFrame(shot(tick, queue, player), null, tick);
        teller.update(frame, tick < 2440 ? [] : events, [], tick, UNIT, TICK_HZ, false);
      }
      expect(teller.made).toHaveLength(flies);
      expect(teller.stacks.has(FAIR)).toBe(false);
    }
  });

  it('walks to its rally point when the walk is paid, and enters the city when it is not', () => {
    const rally = film('recruit_rally');
    const { run, show, teller } = player(rally);
    run(2400, 2579);
    show(2582);
    expect(teller.made).toMatchObject([{ node: 7, walks: true }]);
    run(2583, 2610);
    show(2612);
    expect(teller.made).toMatchObject([{ node: 7, walks: false }]);
  });
});

describe('RecruitTeller: a fight in the city', () => {
  /** Oakgrove holds: the fight from 2435 to 2515. */
  const held = film('recruit_held');
  const OAK = 16;

  it('stands still at the made share for the whole fight, small, then goes on from it', () => {
    const { run, show, stack, teller } = player(held);
    run(2400, 2434);
    expect(stack(OAK)).toMatchObject({ halt: false, small: 0 });
    const share = (held.snapshot(2435).view.nodes[OAK]?.recruit_progress ?? 0) / UNIT;
    for (let t = 2440; t <= 2514; t += 0.5) {
      show(t);
      const count = held.snapshot(t).view.nodes[OAK]?.recruit_queue;
      expect(stack(OAK)).toMatchObject({ count, halt: true, small: 1 });
      expect(stack(OAK)?.made).toBeCloseTo(share, 9);
      expect(teller.working.has(OAK)).toBe(false);
    }
    run(2515, 2530);
    expect(stack(OAK)).toMatchObject({ count: 3, halt: false, small: 0 });
    expect(stack(OAK)?.made).toBeCloseTo(
      (held.snapshot(2530).view.nodes[OAK]?.recruit_progress ?? 0) / UNIT,
      9,
    );
  });

  it('shrinks over 350 ms, at once with less motion', () => {
    const smooth = player(held);
    smooth.run(2400, 2434);
    const seen: number[] = [];
    for (let t = 2435; t <= 2441; t += 0.5) {
      smooth.show(t);
      seen.push(smooth.stack(OAK)?.small ?? -1);
    }
    expect(seen.some((s) => s > 0 && s < 1)).toBe(true);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    const still = player(held, { still: true });
    still.run(2400, 2434);
    for (let t = 2435; t <= 2441; t += 0.5) {
      still.show(t);
      expect([0, 1]).toContain(still.stack(OAK)?.small);
    }
  });

  it('a lost city loses its queue when its new owner has walked in', () => {
    /** Cedarwood falls at 2525. */
    const lost = film('recruit_lost');
    const { run, show, stack } = player(lost);
    run(2400, 2524);
    expect(stack(10)).toMatchObject({ count: 3, halt: true, lost: 0 });
    show(2526);
    expect(lost.snapshot(2526).view.nodes[10]?.owner).toBe(1);
    expect(stack(10)).toMatchObject({ count: 3, halt: true, owner: 0 });
    run(2527, 2565);
    expect(stack(10)).toBeUndefined();
  });
});

describe('RecruitTeller: the match clock alone', () => {
  const pick = (s: StackNow | undefined) =>
    s === undefined ? null : { count: s.count, made: Math.round(s.made * 1e6), halt: s.halt };

  it('shows the same after a seek, a step back and a reconnect as after playing there', () => {
    for (const tick of [2424, 2441, 2466, 2560, 2620]) {
      const played = player(quiet);
      played.run(2400, tick);
      const met = player(quiet);
      met.show(tick);
      const back = player(quiet);
      back.run(2600, 2640);
      back.show(tick);
      for (const id of [7, 8, 10, 14, 16, FAIR]) {
        expect(pick(met.stack(id)), `${String(id)} at ${String(tick)}`).toEqual(
          pick(played.stack(id)),
        );
        expect(pick(back.stack(id))).toEqual(pick(played.stack(id)));
      }
      // Whatever stands there on arrival has stood there for long.
      expect(met.stack(FAIR)?.join ?? 1).toBe(1);
    }
  });

  it('shows the stack at once where a paused replay is moved to, near or far', () => {
    for (const [from, to] of [
      [2410, 2415],
      [2400, 2415],
      [2400, 2425],
    ] as const) {
      const { show, stack } = player(quiet, { sparse: 5 });
      show(from);
      show(to);
      expect(stack(FAIR)?.join, `${String(from)} to ${String(to)}`).toBeGreaterThan(0.7);
    }
  });

  it('stands still in a pause', () => {
    const { run, show, stack, teller } = player(quiet);
    run(2400, 2441);
    show(2442);
    const [a, made] = [stack(FAIR), teller.made];
    show(2442);
    expect(stack(FAIR)).toEqual(a);
    expect(teller.made).toEqual(made);
  });

  it('tells a replay with two snapshots a second like a match with ten', () => {
    const match = player(quiet);
    const replay = player(quiet, { sparse: 5 });
    for (let t = 2400; t <= 2512; t += 0.5) {
      match.show(t);
      replay.show(t);
      const [m, r] = [match.stack(FAIR), replay.stack(FAIR)];
      if (t < 2415) continue;
      expect(r?.count, String(t)).toBe(m?.count);
      if (m !== undefined) expect(r?.made).toBeCloseTo(m.made, 6);
      expect(replay.teller.made.map((x) => x.group)).toEqual(match.teller.made.map((x) => x.group));
    }
  });
});
