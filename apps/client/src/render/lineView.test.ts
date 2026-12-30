import { CanvasTextMetrics, Container } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import arteryJson from '../../../../maps/fixtures/artery.json';
import ridgeJson from '../../../../maps/ridge.json';
import { crowdFilm, film, type Film } from '../dev/films.ts';
import { interpolateFrame } from '../net/interpolate.ts';
import type { MapFile } from '../protocol.gen.ts';
import { SpriteCache } from './bake.ts';
import { signBlocks, threatBlocks, type PlaceSigns } from './lineBlocks.ts';
import type { Block } from './lineGround.ts';
import { landOf, OUTSIDE, WATER } from './lineLand.ts';
import { LINE_ZOOM } from './linePlace.ts';
import { LineTeller } from './lineTeller.ts';
import { LineView } from './lineView.ts';
import { EntityKit } from './shapes.ts';
import { playerColours } from './style.ts';
import { fakeBaker } from './testSprites.ts';

const ridge = ridgeJson as unknown as MapFile;
const artery = arteryJson as unknown as MapFile;
const TICK_HZ = 10;

function stage(map: MapFile, f: Film, blocks: readonly Block[] = []) {
  const baker = fakeBaker();
  const cache = new SpriteCache(baker);
  const colours = playerColours(0, null);
  const parent = new Container();
  const teller = new LineTeller(map, 0);
  const view = new LineView(
    parent,
    {
      map,
      me: 0,
      radiusOf: () => 30,
      blocks: () => blocks,
      land: () => 0,
      signs: () => ({ figure: { x0: 0, y0: 0, x1: 0, y1: 0 }, all: [] }),
      figureBox: () => null,
      numberShare: () => 1,
    },
    cache,
    new EntityKit(0, cache, cache, colours),
    colours,
  );
  const show = (tick: number, zoom = 1, reduced = false): void => {
    const whole = Math.floor(tick);
    teller.update(
      interpolateFrame(f.snapshot(whole), whole < f.last ? f.snapshot(whole + 1) : null, tick),
      f.events.filter((e) => e.tick <= tick),
    );
    view.hold(teller.stories, teller.now, zoom, reduced);
    view.update(teller.stories, teller.now, TICK_HZ, reduced);
  };
  const helmets = (): Container =>
    parent.getChildByLabel('line-helmets', true) as unknown as Container;
  const seen = (): number => helmets().children.filter((c) => c.visible).length;
  return { baker, cache, parent, teller, view, show, helmets, seen };
}

/** Everything under `root`. */
const count = (root: Container): number => root.children.reduce((n, c) => n + 1 + count(c), 0);

beforeEach(() => {
  vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
    (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
  );
});
afterEach(() => vi.restoreAllMocks());

describe('LineView', () => {
  it('draws one small helmet a unit and one helmet a side from far out', () => {
    const { show, seen, parent } = stage(ridge, film('plains'));
    for (let t = 2430; t <= 2460; t++) show(t);
    // Two against four.
    expect(seen()).toBe(6);
    const crowd = parent.getChildByLabel('line-crowd', true) as unknown as Container;
    expect(crowd.children).toHaveLength(0);
    show(2461, LINE_ZOOM - 0.05);
    expect(seen()).toBe(0);
    expect(crowd.children).toHaveLength(2);
    show(2462, LINE_ZOOM);
    expect(seen()).toBe(6);
  });

  it('gathers the survivors under one helmet at the end and leaves nothing behind', () => {
    const { show, seen, parent, teller } = stage(ridge, film('plains'));
    for (let t = 2480; t <= 2506; t++) show(t);
    const crowd = parent.getChildByLabel('line-crowd', true) as unknown as Container;
    expect(seen()).toBe(0);
    expect(crowd.children).toHaveLength(1);
    for (let t = 2507; t <= 2525; t++) show(t);
    expect(teller.stories).toHaveLength(0);
    expect(crowd.children).toHaveLength(0);
  });

  it('makes nothing new per frame while a fight goes on', () => {
    const { cache, show, parent } = stage(artery, crowdFilm(artery, film('plains').rules));
    const first = crowdFilm(artery, film('plains').rules).first;
    // Two rounds fill the pools.
    for (let t = first; t <= first + 60; t += 0.25) show(t);
    const [objects, baked] = [count(parent), cache.baked];
    for (let t = first + 60; t <= first + 99; t += 0.25) show(t);
    expect(count(parent)).toBe(objects);
    expect(cache.baked).toBe(baked);
  });

  it('keeps few textures: a look, not a unit or a frame, is baked', () => {
    const { cache, show } = stage(artery, crowdFilm(artery, film('plains').rules));
    const first = crowdFilm(artery, film('plains').rules).first;
    for (let t = first; t <= first + 100; t += 0.5) show(t);
    // 288 units in twelve fights.
    expect(cache.size).toBeLessThan(30);
  });

  it('shows with less motion the state after the round, not the way to it', () => {
    const { show, helmets } = stage(ridge, film('plains'));
    for (let t = 2430; t <= 2466; t++) show(t, 1, true);
    const at = (): string =>
      JSON.stringify(
        helmets()
          .children.filter((c) => c.visible)
          .map((c) => [c.x, c.y]),
      );
    const before = at();
    show(2468.5, 1, true);
    expect(at()).toBe(before);
  });

  it('tells which group an own unit belongs to, and only own ones', () => {
    const f = film('plains');
    const { show, view } = stage(ridge, f);
    for (let t = 2430; t <= 2460; t++) show(t);
    const own = f.snapshot(2460).view.fights.flatMap((x) => x.groups);
    expect(view.fighters()).toHaveLength(2);
    for (const fighter of view.fighters()) {
      expect(own).toContain(fighter.id);
      expect(fighter.node).toBe(18);
    }
    expect([...view.groupSpots().keys()]).toEqual(own);
  });

  it('tells the box the line-up fills, and none once the city is at rest', () => {
    const { show, view, teller } = stage(ridge, film('plains'));
    for (let t = 2430; t <= 2460; t++) show(t);
    const [box] = view.boxes(teller.stories, teller.now);
    for (const f of view.fighters()) {
      expect(f.x).toBeGreaterThan(box?.x ?? Infinity);
      expect(f.x).toBeLessThan((box?.x ?? 0) + (box?.w ?? 0));
    }
    for (let t = 2461; t <= 2525; t++) show(t);
    expect(view.boxes(teller.stories, teller.now)).toHaveLength(0);
  });

  it('destroys what it made', () => {
    const { show, view, parent } = stage(ridge, film('plains'));
    for (let t = 2430; t <= 2500; t++) show(t);
    view.destroy();
    expect(parent.children).toHaveLength(0);
  });
});

describe('what a line-up should not cover', () => {
  const signs: PlaceSigns = {
    radiusOf: () => 30,
    fixedNameBox: ({ id }) => (id === 18 ? { x0: -25, y0: 30, x1: 25, y1: 44 } : null),
    fixedStack: () => null,
  };

  it('is the names, the signs and the other cities, never the city that fights', () => {
    const blocks = signBlocks(ridge, 1, 18, signs, film('plains').snapshot(2420).view, null);
    const own = ridge.nodes.find((n) => n.id === 18);
    const holds = (b: Block, p: { x: number; y: number }): boolean =>
      b.x0 < p.x && p.x < b.x1 && b.y0 < p.y && p.y < b.y1;
    expect(blocks.some((b) => b.x1 - b.x0 === 50 && b.y1 - b.y0 === 14)).toBe(true);
    expect(own !== undefined && blocks.some((b) => holds(b, own))).toBe(false);
    for (const n of ridge.nodes)
      if (n.id !== 18) expect(blocks.some((b) => holds(b, n))).toBe(true);
  });

  it("is the point of the enemy's plan, not of an own one", () => {
    const edge = ridge.edges[0];
    if (edge === undefined) throw new Error('no road');
    const plan = { kind: 'move', origin: edge.a, target: edge.b } as const;
    const of = (owner: 0 | 1): Block[] =>
      threatBlocks(ridge, 0, [{ ...plan, owner }] as never, () => 30, 1);
    expect(of(1).length).toBeGreaterThan(0);
    expect(of(0)).toHaveLength(0);
  });

  it('knows whose land a point is, the water between and the edge of the map', () => {
    const square = (x: number) => [
      { x, y: 0 },
      { x: x + 60, y: 0 },
      { x: x + 60, y: 90 },
      { x, y: 90 },
    ];
    const land = landOf([square(0), square(120)], 180, 90);
    expect(land(30, 45)).toBe(0);
    expect(land(150, 45)).toBe(1);
    expect(land(90, 45)).toBe(WATER);
    expect(land(-5, 45)).toBe(OUTSIDE);
    expect(land(30, 95)).toBe(OUTSIDE);
  });
});
