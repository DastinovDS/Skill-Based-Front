import { describe, expect, it } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import { film, type Film, type FilmName } from '../dev/films.ts';
import { interpolateFrame, type RenderFrame } from '../net/interpolate.ts';
import type { EventMsg, MapFile, SnapshotMsg } from '../protocol.gen.ts';
import type { Bounce } from './bounceTurns.ts';
import { LineTeller, type Past } from './lineTeller.ts';

const ridge = ridgeJson as unknown as MapFile;

const frameOf = (f: Film, t: number): RenderFrame => {
  const whole = Math.floor(t);
  return interpolateFrame(f.snapshot(whole), whole < f.last ? f.snapshot(whole + 1) : null, t);
};
const eventsOf = (f: Film, t: number): EventMsg[] => f.events.filter((e) => e.tick <= t);
const tell = (teller: LineTeller, f: Film, t: number, past?: Past): void => {
  teller.update(frameOf(f, t), eventsOf(f, t), past);
};
const watch = (f: Film, to: number, step = 1): LineTeller => {
  const teller = new LineTeller(ridge, 0);
  for (let t = f.first; t <= to; t += step) tell(teller, f, t);
  return teller;
};
/** Every tick of the film with who has the sign then. */
const all = (name: FilmName): (readonly [tick: number, bounces: readonly Bounce[]])[] => {
  const f = film(name);
  const teller = new LineTeller(ridge, 0);
  return Array.from({ length: f.last - f.first + 1 }, (_, i) => {
    tell(teller, f, f.first + i);
    return [f.first + i, teller.bounces] as const;
  });
};
const signs = (name: FilmName): number => Math.max(...all(name).map(([, b]) => b.length));

// ui-style 98.3: the sign is of a group that was thrown back, on its way home; both sides, only who is
// seen; none when the city was taken, the capture was not paid or the attack died. The three attacks of the
// film `bounce_ways` end at 2415 without a shot left; their roads take 33, 59 and 100 ticks.
describe('who was thrown back', () => {
  it('are the attackers of either side, each until it is home', () => {
    const shown = all('bounce_ways');
    const last = (road: number): number =>
      Math.max(...shown.flatMap(([t, b]) => (b.some((x) => x.road === road) ? [t] : [])));
    const at = shown.find(([t]) => t === 2430)?.[1] ?? [];
    expect(at.map((b) => [b.side, b.road]).sort()).toEqual([
      [0, 30],
      [0, 31],
      [1, 27],
    ]);
    // Home is a tick after the last one on the road.
    const f = film('bounce_ways');
    const walks = (road: number, t: number): boolean =>
      f
        .snapshot(t)
        .view.groups.some((g) => g.location.kind === 'edge' && g.location.edge === road) ||
      (f.snapshot(t).view.edges[road]?.enemy_groups.length ?? 0) > 0;
    for (const [road, ticks] of [
      [31, 33],
      [27, 59],
      [30, 100],
    ] as const) {
      expect(last(road)).toBeGreaterThanOrEqual(2415 + ticks - 1);
      expect(last(road)).toBeLessThanOrEqual(2415 + ticks);
      expect(walks(road, 2415 + ticks + 1)).toBe(false);
    }
  });

  it('have a sign once their helmets have closed up and turn to go, not in the fight', () => {
    const film = all('bounce_ways');
    const first = film.find(([, b]) => b.length > 0);
    expect(first?.[0]).toBeGreaterThan(2415);
    expect(first?.[1]).toHaveLength(3);
    for (const b of first?.[1] ?? []) expect(b.t).toBeGreaterThan(2415);
  });

  it('are nobody when the city is taken, held to the last attacker or not paid for', () => {
    expect(signs('plains')).toBe(0);
    expect(signs('unpaid')).toBe(0);
    expect(signs('beaten')).toBe(0);
  });

  it('go home to the end they came from, with less of the road left at every tick', () => {
    const of = all('bounce_ways').flatMap(([, b]) => b.filter((x) => x.road === 30));
    // Eagle Nest is the end `a` of the road to North Trail.
    expect(of.every((b) => !b.homeB && b.from === of[0]?.from)).toBe(true);
    of.slice(1).forEach((b, i) => {
      expect(b.left).toBeLessThan(of[i]?.left ?? 0);
    });
  });
});

describe('how much of the way is left', () => {
  const at = (teller: LineTeller): number[][] =>
    teller.bounces
      .map((b) => [b.road, Math.round(b.from), Math.round(b.left)])
      .sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));

  it('is the same at any rate of frames', () => {
    const f = film('bounce_ways');
    expect(at(watch(f, 2440, 0.25))).toEqual(at(watch(f, 2440)));
  });

  it('is found again by a replay that jumps into the middle, on the longest way too, and stands in a pause', () => {
    const f = film('bounce_ways');
    // A source hands out only the latest 64 events, and a match has others too.
    const other = (tick: number): EventMsg => ({
      type: 'event',
      tick,
      kind: 'recruited',
      data: {},
    });
    const busy = Array.from({ length: f.last - f.first }, (_, i) => other(f.first + i));
    const events = [...f.events, ...busy].sort((x, y) => x.tick - y.tick);
    const past: Past = (tick) =>
      tick < f.first
        ? null
        : { frame: frameOf(f, tick), events: events.filter((e) => e.tick <= tick).slice(-64) };
    for (const tick of [2440, 2505]) {
      const teller = new LineTeller(ridge, 0);
      tell(teller, f, tick, past);
      expect(at(teller)).toEqual(at(watch(f, tick)));
      expect(teller.bounces.length).toBeGreaterThan(0);
      const [before] = teller.bounces;
      tell(teller, f, tick, past);
      expect(teller.bounces[0]).toEqual(before);
    }
  });

  it('goes back with a replay that goes back', () => {
    const f = film('bounce_ways');
    const past: Past = (tick) =>
      tick < f.first ? null : { frame: frameOf(f, tick), events: eventsOf(f, tick) };
    const teller = new LineTeller(ridge, 0);
    tell(teller, f, 2500, past);
    tell(teller, f, 2435, past);
    expect(at(teller)).toEqual(at(watch(f, 2435)));
    tell(teller, f, 2410, past);
    expect(teller.bounces).toEqual([]);
  });

  it('goes on after a gap in a match for who still walks the same way', () => {
    const f = film('bounce_ways');
    const teller = watch(f, 2430);
    tell(teller, f, 2480);
    // Not before it has come nearer: it may have been home and left again.
    expect(teller.bounces).toEqual([]);
    tell(teller, f, 2481);
    expect(at(teller)).toEqual(at(watch(f, 2481)));
  });

  it('is not guessed when the end of the fight was missed', () => {
    const f = film('bounce_ways');
    const teller = new LineTeller(ridge, 0);
    for (let t = 2430; t <= 2445; t++) tell(teller, f, t);
    expect(teller.bounces).toEqual([]);
  });
});

describe('a way home that ends early', () => {
  const change = (f: Film, t: number, edit: (view: SnapshotMsg['view']) => SnapshotMsg['view']) => {
    const base = f.snapshot(t);
    return interpolateFrame({ ...base, view: edit(base.view) }, null, t);
  };

  it('is over when the figure goes out of sight', () => {
    const f = film('bounce_ways');
    const teller = watch(f, 2440);
    expect(teller.bounces.some((b) => b.side === 1)).toBe(true);
    const blind = change(f, 2441, (view) => ({
      ...view,
      edges: view.edges.map((e) => ({ ...e, enemy_groups: [] })),
    }));
    teller.update(blind, eventsOf(f, 2441));
    expect(teller.bounces.some((b) => b.side === 1)).toBe(false);
  });

  it('is over when the group turns to the enemy again', () => {
    const f = film('bounce_ways');
    const teller = watch(f, 2440);
    const id = teller.bounces.find((b) => b.road === 30)?.id;
    const again = change(f, 2441, (view) => ({
      ...view,
      groups: view.groups.map((g) =>
        g.id === id && g.location.kind === 'edge'
          ? { ...g, location: { ...g.location, progress: g.location.progress + 40 } }
          : g,
      ),
    }));
    teller.update(again, eventsOf(f, 2441));
    expect(teller.bounces.some((b) => b.id === id)).toBe(false);
  });
});
