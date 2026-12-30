import { describe, expect, it } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import { film, type Film, type FilmName } from '../dev/films.ts';
import { interpolateFrame } from '../net/interpolate.ts';
import type { MapFile, PlayerId } from '../protocol.gen.ts';
import { edgeEnds, roadPosition } from './layout.ts';
import { foeOf } from './lineFacts.ts';
import { LinePlaces } from './linePlace.ts';
import { standing, type Story } from './lineStory.ts';
import { LineTeller, type Past } from './lineTeller.ts';
import {
  airBetween,
  along,
  besideFigure,
  besideRoad,
  plateShare,
  stopBefore,
  wayRound,
} from './lineWait.ts';

// What is expected here is written in ui-style, section 84 ("a reinforcement comes up its road and takes its
// place") and section 86 ("Who comes to a fight", #1136). The films are fights of `mvp-7` as the server
// sends them (`scripts/fight_films.py`).

const ridge = ridgeJson as unknown as MapFile;
const CITY = 30;
/** A small helmet at the normal zoom, px (section 84, "Sizes"). */
const HELMET = 21;

function stage(f: Film) {
  const teller = new LineTeller(ridge, 0);
  const places = new LinePlaces({
    map: ridge,
    me: 0,
    radiusOf: () => CITY,
    blocks: () => [],
    signs: () => ({ figure: { x0: -14, y0: 40, x1: 14, y1: 52 }, all: [] }),
    land: () => 0,
    figureBox: () => null,
    numberShare: () => 1,
  });
  const shot = (t: number) => {
    const whole = Math.floor(t);
    const next = whole < f.last ? f.snapshot(whole + 1) : null;
    return {
      frame: interpolateFrame(f.snapshot(whole), next, t),
      events: f.events.filter((e) => e.tick <= t),
    };
  };
  const past: Past = (t) => (t < f.first ? null : shot(t));
  const show = (t: number, zoom = 1): void => {
    const { frame, events } = shot(t);
    teller.update(frame, events, past);
    places.begin(zoom, teller.stories);
  };
  return { teller, places, show, shot };
}

/** Everybody who stands in the line-ups, in a fixed order, and who is held back: px of the map. */
function picture({ teller, places }: ReturnType<typeof stage>): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const t = teller.now;
  for (const s of teller.stories) {
    const o = places.origin(s);
    for (const side of [0, 1] as const)
      out[`${String(s.node)}:${String(side)}`] = standing(s, side, t)
        .map((u) => places.poseOf(s, u, t))
        .flatMap((p) => [p.x + o.x, p.y + o.y])
        .map(Math.round);
  }
  for (const [id, p] of places.held(t)) out[id] = [Math.round(p.x), Math.round(p.y)];
  return out;
}

const cameLate = (s: Story, side: PlayerId, t: number) =>
  standing(s, side, t).filter((u) => u.keys[0]?.spot.at === 'wait');

describe('a reinforcement', () => {
  it.each<[FilmName, number]>([
    ['relief', 3],
    ['two', 2],
    ['again', 3],
    ['column', 2],
  ])('stops before the lines and opens from where it waited (%s)', (name, joins) => {
    const f = film(name);
    const s = stage(f);
    const last = new Map<string, { x: number; y: number }>();
    const opened = new Set<string>();
    for (let t = f.first; t <= f.last; t += 0.5) {
      s.show(t);
      const { places, teller } = s;
      for (const story of teller.stories) {
        const o = places.origin(story);
        for (const side of [0, 1] as const)
          for (const u of cameLate(story, side, t)) {
            const p = places.poseOf(story, u, teller.now);
            const key = `${story.key}:${u.team}`;
            if (!opened.has(key)) {
              opened.add(key);
              // No jump: its units come out of the helmet that waited.
              const from = [...last.values()].map((q) =>
                Math.hypot(p.x + o.x - q.x, p.y + o.y - q.y),
              );
              expect(Math.min(...from)).toBeLessThan(12);
            }
            // Never into the enemy's city, never over the enemy's line.
            if (story.node !== null && side === story.outer)
              expect(Math.hypot(p.x, p.y)).toBeGreaterThan(CITY);
            for (const foe of standing(story, foeOf(side), t)) {
              if (foe.keys[0]?.spot.at === 'wait') continue;
              const q = places.poseOf(story, foe, teller.now);
              expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(HELMET);
            }
          }
      }
      last.clear();
      // Who is not held back is drawn where the match has it.
      const { frame } = s.shot(t);
      for (const { group, location } of frame.groups)
        if (location.kind === 'edge') {
          const ends = edgeEnds(ridge, location.edge);
          const fromA = ridge.edges[location.edge]?.a === location.from_node;
          if (ends !== undefined)
            last.set(group.id, roadPosition(ends.a, ends.b, fromA, location.progress));
        }
      for (const { figure, edge, pos } of frame.enemies) {
        const ends = edgeEnds(ridge, edge);
        const toB = figure.toward_b;
        if (ends !== undefined)
          last.set(figure.id, roadPosition(ends.a, ends.b, toB, toB ? pos : 1000 - pos));
      }
      for (const [id, p] of places.held(teller.now)) last.set(id, p);
    }
    expect(opened.size).toBe(joins);
  });

  // Outpost and Highroad stand close: from near there is no room on the road behind either line.
  it('waits beside a road that is too short, on one side of it, and off the lines', () => {
    const f = film('column');
    const s = stage(f);
    const waited = new Map<string, number[]>();
    for (let t = f.first; t <= 2447; t += 0.5) {
      s.show(t, 1.6);
      const story = s.teller.stories.find((x) => x.edge === 16);
      if (story === undefined) continue;
      const o = s.places.origin(story);
      for (const [id, p] of s.places.held(s.teller.now)) {
        const w = story.waiting.get(id);
        // It takes hold in 0.7 s.
        if (w === undefined || s.teller.now < Math.max(w.since, story.start) + 8) continue;
        const at = { x: p.x * 1.6 - o.x, y: p.y * 1.6 - o.y };
        waited.set(id, [...(waited.get(id) ?? []), at.y]);
        for (const side of [0, 1] as const)
          for (const u of standing(story, side, t)) {
            if (u.keys[0]?.spot.at === 'wait') continue;
            const q = s.places.poseOf(story, u, s.teller.now);
            expect(Math.hypot(at.x - q.x, at.y - q.y)).toBeGreaterThan(HELMET);
          }
      }
    }
    expect(waited.size).toBe(2);
    for (const ys of waited.values()) expect(new Set(ys.map(Math.sign)).size).toBe(1);
  });

  it('is not counted while it waits', () => {
    const f = film('relief');
    const s = stage(f);
    for (let t = f.first; t < 2469; t++) {
      s.show(t);
      const story = s.teller.stories.find((x) => x.node === 18);
      if (story === undefined) continue;
      const fight = f.snapshot(t).view.fights.find((x) => x.node === 18);
      const own = f
        .snapshot(t)
        .view.groups.filter((g) => fight?.groups.includes(g.id))
        .reduce((n, g) => n + g.units, 0);
      if (fight !== undefined) expect(standing(story, 0, t)).toHaveLength(own);
    }
    expect(s.places.held(s.teller.now).size).toBeGreaterThan(0);
  });

  it('meets the match again after the fight: it walks on into the city that was taken', () => {
    const f = film('late');
    const s = stage(f);
    let before: { x: number; y: number } | null = null;
    for (let t = f.first; t <= f.last; t += 0.5) {
      s.show(t);
      const [now] = [...s.places.held(s.teller.now).values()];
      if (now !== undefined && before !== null)
        expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(30);
      before = now ?? null;
    }
    expect(before).toBeNull();
  });
});

describe('a line-up stands the same after a seek as after playing', () => {
  it.each<FilmName>(['relief', 'two', 'again', 'column', 'plains'])('%s', (name) => {
    const f = film(name);
    const played = stage(f);
    for (let t = f.first; t <= f.last; t++) {
      played.show(t);
      if (t % 13 !== 0) continue;
      const sought = stage(f);
      // Somewhere else first, as in a viewer that was at another moment.
      sought.show(f.last);
      sought.show(t);
      expect(picture(sought)).toEqual(picture(played));
    }
  });

  it('whatever zoom it was watched at before', () => {
    const f = film('two');
    const [near, far] = [stage(f), stage(f)];
    for (let t = f.first; t <= 2560; t++) {
      near.show(t, 1);
      far.show(t, t < 2550 ? 0.5 + (t % 7) / 4 : 1);
    }
    // One step of the zoom is searched a frame.
    for (let i = 0; i < 20; i++) far.show(2560, 1);
    expect(picture(far)).toEqual(picture(near));
  });
});

describe('from far out', () => {
  const helmet = { x0: -14, y0: -12, x1: 14, y1: 10 };
  const figure = { x0: -16, y0: 24, x1: 16, y1: 36 };

  it('keeps the helmet of an attacker clear of the figure of the city from every road', () => {
    for (let deg = 0; deg < 360; deg++) {
      const road = (deg * Math.PI) / 180;
      const a = besideFigure(road, 32, helmet, figure);
      const [x, y] = [Math.cos(a) * 32, Math.sin(a) * 32];
      const at = { x0: helmet.x0 + x, y0: helmet.y0 + y, x1: helmet.x1 + x, y1: helmet.y1 + y };
      expect(airBetween(at, figure)).toBeGreaterThan(0);
      // From the upper half nothing is in its way: it stands at its road.
      if (deg >= 180) expect(a).toBe(road);
    }
  });
});

describe('the plate of a moving figure', () => {
  const sign = { x0: 0, y0: 0, x1: 20, y1: 10 };
  const plate = (x: number) => ({ x0: x, y0: 0, x1: x + 30, y1: 10 });

  it('is gone before it touches a sign and shows in full from 10 px on', () => {
    expect(plateShare(plate(30), [sign])).toBe(1);
    expect(plateShare(plate(25), [sign])).toBe(0.5);
    expect(plateShare(plate(20), [sign])).toBe(0);
    expect(plateShare(plate(5), [sign])).toBe(0);
    expect(plateShare(plate(5), [])).toBe(1);
  });
});

describe('the way to its place', () => {
  it('leads round the city and the line of the enemy', () => {
    const wall = { axis: 0, x0: 40, y0: -50, x1: 60, y1: 50 };
    const way = wayRound({ x: -80, y: 0 }, { x: 90, y: 0 }, 30, wall);
    for (let q = 0; q <= 1; q += 0.01) {
      const p = along(way, q);
      expect(Math.hypot(p.x, p.y)).toBeGreaterThan(29.9);
      expect(p.x > 40 && p.x < 60 && p.y > -50 && p.y < 50).toBe(false);
    }
    expect(along(way, 0)).toEqual({ x: -80, y: 0 });
    expect(along(way, 1)).toEqual({ x: 90, y: 0 });
  });

  it('keeps to the nearest free place beside a road without room, where it may stand', () => {
    const box = [{ x0: -10, y0: -10, x1: 10, y1: 10 }];
    const at = (left: number, aside: number) => ({ x: left, y: aside });
    // A line across the road, 40 px to the one side of it and 20 to the other.
    const keep = [{ x0: -100, y0: -20, x1: 200, y1: 40, air: 5 }];
    expect(besideRoad(box, at, keep, 30)).toEqual({ left: 30, aside: -36 });
    expect(besideRoad(box, at, keep, 30, (_, aside) => aside > 0)).toEqual({ left: 30, aside: 57 });
    expect(besideRoad(box, at, keep, 30, () => false)).toBeNull();
  });

  it('is straight where nothing is in the way', () => {
    expect(wayRound({ x: 0, y: 40 }, { x: 90, y: 40 }, 30, null)).toHaveLength(2);
  });

  it('stops with the air asked for, and at its city on a road with no room', () => {
    const body = [{ x0: -10, y0: -10, x1: 10, y1: 10 }];
    const keep = [{ x0: 0, y0: -10, x1: 10, y1: 10, air: 5 }];
    const at = (left: number) => ({ x: left, y: 0 });
    // 10 of the line, 5 of air and half a helmet, found in steps of 3.
    const left = stopBefore(body, at, keep, 100, 0);
    expect(left).toBeGreaterThanOrEqual(25);
    expect(left).toBeLessThan(28);
    expect(stopBefore(body, at, keep, 18, 0)).toBe(18);
  });
});
