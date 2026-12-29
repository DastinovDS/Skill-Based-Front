import { describe, expect, it } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import { film, type Film, type FilmName } from '../dev/films.ts';
import { interpolateFrame } from '../net/interpolate.ts';
import type { MapFile, PlayerId, SnapshotMsg } from '../protocol.gen.ts';
import { PLAYERS } from './lineFacts.ts';
import { LineStage } from './lineStage.ts';
import { at, isCharged, standing, stillClock, type Story, type Unit } from './lineStory.ts';
import { LineTeller } from './lineTeller.ts';
import { CAPITAL_RESULT_DELAY_MS } from './style.ts';

const ridge = ridgeJson as unknown as MapFile;

/** Shows a film to a teller: every tick from `from` to `to`, or the ticks of `at`. */
function show(teller: LineTeller, f: Film, from: number, to: number, step = 1): void {
  for (let t = from; t <= to; t += step) tell(teller, f, t);
}
function tell(teller: LineTeller, f: Film, t: number, over = 0): void {
  const whole = Math.floor(t);
  const next = whole < f.last ? f.snapshot(whole + 1) : null;
  const frame = interpolateFrame(f.snapshot(whole), next, t);
  teller.update(
    over === 0 ? frame : { ...frame, over },
    f.events.filter((e) => e.tick <= t),
  );
}
const told = (name: FilmName, to: number, map = ridge): { teller: LineTeller; f: Film } => {
  const f = film(name);
  const teller = new LineTeller(map, 0);
  show(teller, f, f.first, to);
  return { teller, f };
};
const storyAt = (teller: LineTeller, node: number | null): Story => {
  const found = teller.stories.find((s) => s.node === node);
  if (found === undefined) throw new Error(`no fight at ${String(node)}`);
  return found;
};
const counts = (s: Story, side: PlayerId, t: number): [units: number, charged: number] => {
  const here = standing(s, side, t);
  return [here.length, here.filter((u) => at(u.charge, t)?.on === true).length];
};
const times = (s: Story, kind: string): number[] =>
  s.fx.filter((f) => f.kind === kind).map((f) => f.t0);

// The films are fights of `mvp-7` as the server sends them; what is expected of them is in ui-style 84
// and 85 and in mechanics.md ("Combat": contact, a round every 20 ticks, bonus shots first, DEC-45).
describe('the contact', () => {
  it('opens into one helmet a unit, as many as the view says', () => {
    const { teller } = told('plains', 2433);
    const s = storyAt(teller, 18);
    expect(s.start).toBe(2433);
    expect(s.under).toBe(false);
    // Two defenders with two charges, four attackers with four: one of the plains is burned at contact.
    expect(counts(s, 0, 2433)).toEqual([2, 2]);
    expect(counts(s, 1, 2433)).toEqual([4, 4]);
  });

  it('has the plains take the charge at contact, once, before the first round', () => {
    const { teller } = told('plains', 2452);
    const s = storyAt(teller, 18);
    const burns = s.fx.filter((f) => f.kind === 'burn');
    expect(burns).toHaveLength(1);
    expect(burns[0]?.t0).toBeGreaterThan(2433);
    expect(burns[0]?.t0).toBeLessThan(2453);
    expect(counts(s, 0, 2452)).toEqual([2, 1]);
    // The chevron of the loss goes with the charge; nobody shot.
    expect(s.units.filter((u) => (at(u.down, 2452)?.n ?? 0) > 0)).toHaveLength(0);
    expect(times(s, 'meet')).toHaveLength(0);
    expect(times(s, 'hit')).toHaveLength(0);
  });
});

describe('a round', () => {
  it('has one unit a side shoot, the shots cancel and both are empty', () => {
    const { teller } = told('plains', 2470);
    const s = storyAt(teller, 18);
    expect(times(s, 'meet')).toEqual([2453]);
    expect(counts(s, 0, 2470)).toEqual([2, 0]);
    expect(counts(s, 1, 2470)).toEqual([4, 3]);
  });

  it('has the next shooter step forward before the round and nobody twice', () => {
    const { teller } = told('plains', 2450);
    const s = storyAt(teller, 18);
    const up = (u: Unit): boolean => {
      const spot = u.keys.at(-1)?.spot;
      return spot?.at === 'slot' && spot.slot.up;
    };
    for (const side of PLAYERS)
      expect(s.units.filter((u) => u.side === side && up(u))).toHaveLength(1);
  });

  it('loses a unit of a side without a shot when the shot lands, and keeps where and when', () => {
    const { teller } = told('plains', 2480);
    const s = storyAt(teller, 18);
    const [hit] = times(s, 'hit');
    expect(hit).toBe(2473);
    expect(s.fallen).toHaveLength(1);
    const [lost] = s.fallen;
    // Half a second of flight (motion of the round), then it falls; the seam of the fallen (#1110).
    expect(lost?.t).toBe(2478);
    expect(lost?.unit.side).toBe(0);
    expect(lost?.unit.fell).toBe(2478);
    expect(counts(s, 0, 2477)[0]).toBe(2);
    expect(counts(s, 0, 2479)[0]).toBe(1);
  });

  it('shoots the bonus shots first; the unit keeps its own charge', () => {
    const { teller, f } = told('planned', 2444);
    const s = storyAt(teller, 16);
    const bonus = s.units.reduce((n, u) => n + (at(u.up, 2444)?.n ?? 0), 0);
    // The plan of player 0 carries three bonus shots: the rounds at 2446, 2466 and 2486 spend them.
    expect(bonus).toBe(3);
    const before = counts(s, 0, 2444)[1];
    show(teller, f, 2445, 2490);
    expect(counts(s, 0, 2490)[1]).toBe(before);
    expect(s.units.reduce((n, u) => n + (at(u.up, 2490)?.n ?? 0), 0)).toBe(0);
    expect(s.fx.filter((x) => x.kind === 'meet' && x.bonus[0])).toHaveLength(2);
    expect(s.fx.filter((x) => x.kind === 'hit' && x.bonus)).toHaveLength(1);
  });

  it('agrees with the numbers of the view between two rounds, in every film', () => {
    for (const name of [
      'plains',
      'planned',
      'two',
      'capital',
      'road',
      'front',
      'held',
      'unpaid',
    ] as const) {
      const f = film(name);
      const teller = new LineTeller(ridge, 0);
      for (let t = f.first; t <= f.last; t++) {
        tell(teller, f, t);
        for (const fight of f.snapshot(t).view.fights) {
          // Well after the last round and before the next shooters: all is told.
          const since = t - (fight.last_round?.tick ?? fight.start_tick);
          if (since !== 12) continue;
          const s = teller.stories.find((x) => x.key === fight.id);
          expect(s, `${name} ${String(t)}`).toBeDefined();
          if (s === undefined) continue;
          expect(counts(s, 1, t), `${name} ${String(t)} ${fight.id}`).toEqual([
            fight.enemy_units,
            fight.enemy_charged,
          ]);
        }
      }
    }
  });
});

describe('a reinforcement', () => {
  it('walks up its road into the ranks, nobody who stands there moves', () => {
    const f = film('two');
    const teller = new LineTeller(ridge, 0);
    let arrived = 0;
    for (let t = f.first; t <= 2600 && arrived === 0; t++) {
      const before = teller.stories.find((s) => s.node === 18);
      const slots = new Map(before?.units.map((u) => [u, u.keys.at(-1)?.spot]));
      const epochs = before?.epochs.length ?? 0;
      tell(teller, f, t);
      const now = teller.stories.find((s) => s.node === 18);
      if (before === undefined || now !== before || now.epochs.length <= epochs) continue;
      arrived = t;
      for (const [unit, spot] of slots) {
        const after = unit.keys.at(-1)?.spot;
        if (spot?.at !== 'slot' || after?.at !== 'slot') continue;
        expect([after.slot.x, after.slot.row]).toEqual([spot.slot.x, spot.slot.row]);
      }
      const fresh = now.units.filter((u) => u.born >= t);
      expect(fresh.length).toBeGreaterThan(0);
      for (const u of fresh) expect(u.keys[0]?.spot.at).not.toBe('centre');
    }
    expect(arrived).toBeGreaterThan(0);
  });
});

// Section 85, "The ending": the last shot lands, 0.5 s later the survivors are one helmet.
describe('the endings', () => {
  it('taken: gathers, walks in, pays the charge, and only then the city changes hands', () => {
    const { teller, f } = told('plains', 2493);
    const s = storyAt(teller, 18);
    expect(s.ending).toBe('captured');
    expect(s.lastShot).toBe(2498);
    const [helm] = s.helms;
    expect(helm?.t0).toBe(2498);
    expect(helm?.t1).toBe(2503);
    expect(helm?.counts[0]).toMatchObject({ units: 4, charged: 1 });
    expect(times(s, 'pay')).toHaveLength(1);
    expect(helm?.counts.at(-1)?.charged).toBe(0);
    // 2.2 s after the tick of the simulation, all over at 2.6 s.
    expect(s.flip).toBe(2515);
    show(teller, f, 2494, 2518);
    expect(teller.stories).toHaveLength(1);
    tell(teller, f, 2519);
    expect(teller.stories).toHaveLength(0);
  });

  it('taken at a capital: the city has changed its colour before the result opens', () => {
    const map = {
      ...ridge,
      nodes: ridge.nodes.map((n) => (n.id === 18 ? { ...n, capital_of: 0 as const } : n)),
    };
    const { teller } = told('plains', 2493, map);
    const s = storyAt(teller, 18);
    // The picture runs 0.2 s behind; half a second of the new colour is left to see.
    const opens = 2493 + CAPITAL_RESULT_DELAY_MS / 100 - 2;
    expect(s.ending).toBe('captured');
    expect(s.flip).toBeLessThanOrEqual(opens - 5);
  });

  it('held: the defenders go back in, nobody is left outside', () => {
    const { teller } = told('held', 2499);
    const s = storyAt(teller, 8);
    expect(s.ending).toBe('held');
    expect(s.flip).toBeNull();
    expect(s.helms).toHaveLength(1);
    expect(s.helms[0]).toMatchObject({ side: 0 });
    expect(s.helms[0]?.keys.at(-1)?.spot.at).toBe('centre');
    expect(s.fx.some((x) => x.kind === 'verdict' && x.result === 'held')).toBe(true);
  });

  it('bounced: the defenders go in, the attackers go back up their road', () => {
    const { teller } = told('bounce', 2499);
    const s = storyAt(teller, 14);
    expect(s.ending).toBe('bounced');
    const of = (side: PlayerId) => s.helms.filter((h) => h.side === side);
    expect(of(0).map((h) => h.keys.at(-1)?.spot.at)).toEqual(['centre']);
    expect(of(1)).toHaveLength(1);
    expect(of(1)[0]?.keys.at(-1)?.spot.at).not.toBe('centre');
  });

  it('bounced from two roads: a helmet a group', () => {
    const { teller } = told('front', 2519);
    const two = told('two', 2637);
    const groups = storyAt(two.teller, 18).helms.filter((h) => h.side === 0);
    expect(groups.reduce((n, h) => n + h.units.length, 0)).toBe(6);
    expect(storyAt(teller, 16).ending).not.toBeNull();
  });

  it('not paid: walks in, the missing charge is told, it goes back; the city stays', () => {
    const { teller } = told('unpaid', 2478);
    const s = storyAt(teller, 10);
    expect(s.ending).toBe('unpaid');
    expect(s.flip).toBeNull();
    const [helm] = s.helms;
    const spots = helm?.keys.map((k) => k.spot.at) ?? [];
    expect(spots).toContain('centre');
    expect(spots.at(-1)).not.toBe('centre');
    const inside = helm?.keys.find((k) => k.spot.at === 'centre')?.t1;
    expect(times(s, 'owe')).toEqual([inside]);
  });

  it('on a road: the helmet of the winner stays on the road', () => {
    const { teller } = told('road', 2470);
    const s = storyAt(teller, null);
    expect(s.ending).toBe('road');
    expect(s.helms.map((h) => h.side)).toEqual([0]);
    expect(s.helms[0]?.mover).not.toBeNull();
  });

  it('is cut by a departure: the city is taken at once, the helmet goes after its group', () => {
    const f = film('onward');
    const teller = new LineTeller(ridge, 0);
    show(teller, f, f.first, 2526);
    const s = storyAt(teller, 16);
    const planned = s.flip ?? 0;
    show(teller, f, 2527, planned - 1);
    expect(s.flip).toBeLessThan(planned);
    expect(s.helms[0]?.mover).not.toBeNull();
    expect(s.helms[0]?.keys.at(-1)?.spot.at).toBe('mover');
  });

  it('leaves nothing behind when nobody of either side is left', () => {
    // A round takes at most one unit, so shots alone never do this: a crowded city lost the last ones.
    const f = film('plains');
    const nobody = (tick: number): SnapshotMsg => {
      const shot = f.snapshot(tick);
      if (tick < 2490) return shot;
      const fights = shot.view.fights.map((x) => ({
        ...x,
        groups: [],
        enemy_units: 0,
        enemy_charged: 0,
      }));
      return { ...shot, view: { ...shot.view, groups: [], fights } };
    };
    const events = f.events
      .filter((e) => e.kind === 'fight_ended' || e.tick < 2493)
      .map((e) =>
        e.kind === 'fight_ended' ? { ...e, data: { ...e.data, winner: null, captured: false } } : e,
      );
    const teller = new LineTeller(ridge, 0);
    const bare: Film = { ...f, events, snapshot: nobody };
    show(teller, bare, f.first, 2493);
    const s = storyAt(teller, 18);
    expect(s.ending).toBe('draw');
    expect(s.helms).toHaveLength(0);
    expect(s.flip).toBeNull();
    show(teller, bare, 2494, 2500);
    expect(teller.stories).toHaveLength(0);
  });
});

describe('a seek, a reconnect, a replay', () => {
  it('meets a fight in the middle: the numbers of the view, no opening', () => {
    const f = film('capital');
    const teller = new LineTeller(ridge, 0);
    tell(teller, f, 2545);
    const s = teller.stories[0];
    if (s === undefined) throw new Error('no fight');
    const fight = f.snapshot(2545).view.fights[0];
    expect(s.under).toBe(true);
    expect(counts(s, 1, 2545)).toEqual([fight?.enemy_units, fight?.enemy_charged]);
    // The rounds go on from there as they do for who saw all of it.
    const { teller: all } = told('capital', 2585);
    show(teller, f, 2546, 2585);
    for (const side of PLAYERS)
      expect(counts(s, side, 2585)).toEqual(counts(all.stories[0] ?? s, side, 2585));
  });

  it('steps back: the fight stands as it did', () => {
    const { teller, f } = told('plains', 2510);
    tell(teller, f, 2470);
    const s = storyAt(teller, 18);
    expect(s.ending).toBeNull();
    expect(counts(s, 0, 2470)).toEqual([2, 0]);
    tell(teller, f, 2420);
    expect(teller.stories).toHaveLength(0);
    // And forward over the end of the fight: nothing of it is left on the picture.
    tell(teller, f, 2570);
    expect(teller.stories).toHaveLength(0);
  });

  it('is a function of the clock: a pause changes nothing', () => {
    const { teller, f } = told('plains', 2500);
    const s = storyAt(teller, 18);
    const before = JSON.stringify([s.flip, s.calm, s.fx.length, s.helms.map((h) => h.keys.length)]);
    for (let i = 0; i < 50; i++) tell(teller, f, 2500);
    expect(teller.now).toBe(2500);
    expect(JSON.stringify([s.flip, s.calm, s.fx.length, s.helms.map((h) => h.keys.length)])).toBe(
      before,
    );
  });

  it('plays the ending on after the last snapshot of the match', () => {
    const { teller, f } = told('plains', 2495);
    expect(teller.stories).toHaveLength(1);
    for (let over = 1; over <= 30; over++) tell(teller, f, 2495, over);
    expect(teller.now).toBe(2525);
    expect(teller.stories).toHaveLength(0);
  });

  it('tells the same rounds and the same end from two snapshots a second', () => {
    const f = film('plains');
    const teller = new LineTeller(ridge, 0);
    const from = f.first;
    for (let t = from; t <= 2493; t++) {
      const base = from + Math.floor((t - from) / 5) * 5;
      teller.update(
        interpolateFrame(f.snapshot(base), f.snapshot(base + 5), t),
        f.events.filter((e) => e.tick <= t),
      );
    }
    const s = storyAt(teller, 18);
    expect(times(s, 'meet')).toEqual([2453]);
    expect(times(s, 'hit')).toEqual([2473, 2493]);
    expect(s.ending).toBe('captured');
    expect(s.fallen).toHaveLength(2);
  });

  it('holds the last state between two rounds with less motion', () => {
    const { teller } = told('plains', 2470);
    const s = storyAt(teller, 18);
    expect(stillClock(s, 2466)).toBe(stillClock(s, 2471));
    const units = standing(s, 0, stillClock(s, 2470));
    expect(units).toHaveLength(2);
    expect(units.filter(isCharged)).toHaveLength(0);
  });
});

describe('the rest of the map while a fight is on the picture', () => {
  const stageAt = (teller: LineTeller, f: Film, t: number) => {
    const frame = interpolateFrame(f.snapshot(t), f.snapshot(t + 1), t);
    return new LineStage(ridge, 0).stage(frame, teller.stories, teller.now);
  };

  it('keeps a taken city as it was until the winner has paid', () => {
    const { teller, f } = told('plains', 2510);
    expect(f.snapshot(2510).view.nodes[18]?.owner).toBe(1);
    const held = stageAt(teller, f, 2510);
    expect(held.frame.base.view.nodes[18]?.owner).toBe(0);
    expect(held.busy.has(18)).toBe(true);
    show(teller, f, 2511, 2515);
    expect(stageAt(teller, f, 2515).frame.base.view.nodes[18]?.owner).toBe(1);
  });

  it('draws the groups of a fight once', () => {
    const { teller, f } = told('plains', 2460);
    const staged = stageAt(teller, f, 2460);
    const ids = f.snapshot(2460).view.fights.flatMap((x) => x.groups);
    expect(ids.length).toBeGreaterThan(0);
    for (const id of ids) {
      expect(staged.taken.has(id)).toBe(true);
      expect(staged.frame.groups.some((g) => g.group.id === id)).toBe(false);
    }
  });

  it('leaves a frame without a fight as it is', () => {
    const { teller, f } = told('plains', 2420);
    const frame = interpolateFrame(f.snapshot(2420), f.snapshot(2421), 2420);
    expect(new LineStage(ridge, 0).stage(frame, teller.stories, 2420).frame).toBe(frame);
  });
});
