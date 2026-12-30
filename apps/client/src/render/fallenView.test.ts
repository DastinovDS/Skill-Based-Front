import { CanvasTextMetrics, Container } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import { film, type FilmName } from '../dev/films.ts';
import { interpolateFrame } from '../net/interpolate.ts';
import type { MapFile } from '../protocol.gen.ts';
import { SpriteCache, type BakedSprite } from './bake.ts';
import { fallenSpec } from './bakedShapes.ts';
import { layApart } from './fallenLayout.ts';
import { FallenView } from './fallenView.ts';
import { LINE_ZOOM, type Pose } from './linePlace.ts';
import { LineTeller } from './lineTeller.ts';
import { LineView } from './lineView.ts';
import { EntityKit } from './shapes.ts';
import { ownerColor, playerColours } from './style.ts';
import { fakeBaker } from './testSprites.ts';

const ridge = ridgeJson as unknown as MapFile;

function stage(name: FilmName) {
  const f = film(name);
  const cache = new SpriteCache(fakeBaker());
  const colours = playerColours(0, null);
  const parent = new Container();
  const teller = new LineTeller(ridge, 0);
  const lines = new LineView(
    parent,
    {
      map: ridge,
      me: 0,
      radiusOf: () => 30,
      blocks: () => [],
      land: () => 0,
      signs: () => ({ figure: { x0: 0, y0: 0, x1: 0, y1: 0 }, all: [] }),
      figureBox: () => null,
      numberShare: () => 1,
    },
    cache,
    new EntityKit(0, cache, cache, colours),
    colours,
  );
  const ground = new Container();
  const view = new FallenView(ground, cache, lines.places, 0, colours);
  const show = (tick: number, zoom = 1, reduced = false, over = 0): void => {
    const whole = Math.floor(tick);
    const next = whole < f.last ? f.snapshot(whole + 1) : null;
    const frame = interpolateFrame(f.snapshot(whole), next, tick);
    teller.update(
      over === 0 ? frame : { ...frame, over },
      f.events.filter((e) => e.tick <= tick),
    );
    lines.hold(teller.stories, teller.now, zoom, reduced, teller.lying);
    lines.update(teller.stories, teller.now, 10, reduced);
    view.update(teller.stories, teller.lying, teller.now, reduced);
  };
  const play = (from: number, to: number, zoom = 1, reduced = false): void => {
    for (let t = from; t <= to; t++) show(t, zoom, reduced);
  };
  const layer = ground.children[0] as Container;
  const seen = (): BakedSprite[] => layer.children.filter((c) => c.visible) as BakedSprite[];
  const looks = [0, 1].map((p) => fallenSpec(p === 1, ownerColor(colours, p as 0 | 1)).key);
  /** How many fallen of each player lie there. */
  const lie = (): number[] => looks.map((key) => seen().filter((c) => c.spec?.key === key).length);
  const at = (): [number, number][] => seen().map((c) => [Math.round(c.x), Math.round(c.y)]);
  return { f, cache, ground, layer, teller, lines, view, show, play, seen, lie, at };
}

beforeEach(() => {
  vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
    (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
  );
});
afterEach(() => vi.restoreAllMocks());

// The numbers are of ui-style 91: from 0.5 s after the last shot (350 ms), until 5 s after it, 300 ms out.
// A shot that kills lands 0.5 s after its round (`BEAT.hit`); the losses are those of the recorded fights.
describe('FallenView', () => {
  it('shows nothing until the fight is decided, then one helmet a lost unit of both sides', () => {
    const { play, lie, seen, show } = stage('both');
    // Losses: own at 2500 and 2520, the enemy's at 2560, 2580 and 2600, the last round.
    play(2440, 2609);
    expect(seen()).toHaveLength(0);
    show(2610.5);
    expect(lie()).toEqual([2, 3]);
    expect(seen()[0]?.alpha).toBeGreaterThan(0);
    expect(seen()[0]?.alpha).toBeLessThan(1);
    show(2613.5);
    expect(seen().every((c) => c.alpha === 1)).toBe(true);
  });

  it('lies until 5 s after the last shot and is gone 0.3 s later', () => {
    const { play, show, lie, seen, teller } = stage('both');
    play(2440, 2655);
    expect(lie()).toEqual([2, 3]);
    expect(seen().every((c) => c.alpha === 1)).toBe(true);
    show(2656.5);
    expect(seen()[0]?.alpha).toBeCloseTo(0.5);
    show(2658);
    expect(seen()).toHaveLength(0);
    expect(teller.lying).toHaveLength(0);
  });

  it('tells where the fallen lie, world units, and nothing once they are gone', () => {
    const { play, show, view, at } = stage('both');
    for (let t = 2440; t <= 2640; t++) show(t, LINE_ZOOM * 2);
    const zoom = LINE_ZOOM * 2;
    expect(view.spots().map((p) => [Math.round(p.x * zoom), Math.round(p.y * zoom)])).toEqual(at());
    expect(view.spots()).toHaveLength(5);
    play(2641, 2658);
    expect(view.spots()).toEqual([]);
  });

  it('lies where the unit stood when it was hit, apart from the others', () => {
    const { play, show, at, teller, lines } = stage('both');
    play(2440, 2599);
    show(2600);
    const s = teller.stories[0];
    if (s === undefined) throw new Error('no fight');
    const o = lines.places.origin(s);
    const [first] = s.fallen;
    if (first === undefined) throw new Error('nobody fell');
    const hit = lines.places.poseOf(s, first.unit, first.t);
    play(2601, 2640);
    expect(at()).toContainEqual([Math.round(o.x + hit.x), Math.round(o.y + hit.y)]);
    for (const [i, p] of at().entries())
      for (const q of at().slice(i + 1))
        expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(9);
  });

  it('gives way at once to a new fight in the same place, and only there', () => {
    const { play, show, lie } = stage('road');
    // On the road the enemy loses one at 2470; in the province the own side two, the last at 2492; the
    // next fight in the province begins at 2526, the road's fallen lie until 2525.
    play(2410, 2524);
    expect(lie()).toEqual([2, 1]);
    show(2525.9);
    expect(lie()).toEqual([2, 1]);
    show(2526);
    expect(lie()).toEqual([0, 1]);
    show(2528);
    expect(lie()).toEqual([0, 0]);
  });

  it('keeps the fallen of fights beside each other', () => {
    const { play, lie } = stage('front');
    // Three each: the enemy's on the road, the own ones at two places; the last fight ends at 2535.
    play(2407, 2555);
    expect(lie()).toEqual([6, 3]);
  });

  it('shows them from far out too, one apart from the other', () => {
    const { play, lie, at } = stage('both');
    play(2440, 2609, LINE_ZOOM - 0.15);
    expect(lie()).toEqual([0, 0]);
    play(2610, 2630, LINE_ZOOM - 0.15);
    expect(lie()).toEqual([2, 3]);
    expect(new Set(at().map(String)).size).toBe(5);
  });

  it('stays in its place while the camera comes nearer', () => {
    const { play, show, lie } = stage('both');
    play(2440, 2630);
    show(2631, 1.05);
    show(2632, 1.7);
    show(2633, 0.5);
    expect(lie()).toEqual([2, 3]);
  });

  it('comes and goes at once with less motion', () => {
    const { play, show, seen } = stage('both');
    play(2440, 2609, 1, true);
    expect(seen()).toHaveLength(0);
    show(2610, 1, true);
    expect(seen().map((c) => c.alpha)).toEqual([1, 1, 1, 1, 1]);
    play(2611, 2654, 1, true);
    expect(seen().map((c) => c.alpha)).toEqual([1, 1, 1, 1, 1]);
    show(2655, 1, true);
    expect(seen()).toHaveLength(0);
  });

  it('is a function of the clock: a pause holds them, a step back or a jump knows none', () => {
    const { play, show, seen, lie } = stage('both');
    play(2440, 2656);
    const alpha = seen()[0]?.alpha;
    for (let i = 0; i < 30; i++) show(2656);
    expect(seen()[0]?.alpha).toBe(alpha);
    show(2640);
    expect(seen()).toHaveLength(0);
    show(2470);
    play(2471, 2640);
    expect(lie()).toEqual([2, 3]);
  });

  it('a fight met in the middle leaves only whom the player saw fall', () => {
    const { play, lie } = stage('both');
    // After the two own losses and before the three of the enemy.
    play(2545, 2640);
    expect(lie()).toEqual([0, 3]);
  });

  it('lies on when the snapshots stop with the match', () => {
    const { f, play, show, lie, seen } = stage('both');
    play(2440, 2610);
    expect(f.last).toBeGreaterThan(2610);
    for (let over = 1; over <= 40; over++) show(2610, 1, false, over);
    expect(lie()).toEqual([2, 3]);
    for (let over = 41; over <= 48; over++) show(2610, 1, false, over);
    expect(seen()).toHaveLength(0);
  });

  it('makes nothing new per frame and one texture a side', () => {
    const { cache, layer, play, show } = stage('both');
    play(2440, 2612);
    const [objects, baked] = [layer.children.length, cache.baked];
    expect(objects).toBe(5);
    for (let t = 2612; t < 2655; t += 0.25) show(t);
    expect(layer.children).toHaveLength(objects);
    expect(cache.baked).toBe(baked);
  });

  it('destroys what it made', () => {
    const { ground, play, view } = stage('both');
    play(2440, 2630);
    view.destroy();
    expect(ground.children).toHaveLength(0);
  });
});

describe('layApart', () => {
  const pose = (x: number, y: number): Pose => ({ x, y, s: 1, face: 1 });

  it('leaves who lies alone and moves the later one of two on the same spot', () => {
    const [a, b, c] = layApart([pose(0, 0), pose(30, 0), pose(0, 0)]);
    expect([a, b]).toEqual([pose(0, 0), pose(30, 0)]);
    expect(c).not.toEqual(pose(0, 0));
    expect(Math.hypot(c?.x ?? 0, c?.y ?? 0)).toBeGreaterThanOrEqual(11);
  });

  it('finds a place for each of five on one spot', () => {
    const all = layApart(Array.from({ length: 5 }, () => pose(0, 0)));
    for (const [i, p] of all.entries())
      for (const q of all.slice(i + 1))
        expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(11);
  });
});
