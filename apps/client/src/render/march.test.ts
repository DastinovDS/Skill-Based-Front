/**
 * A march through several cities (#1159): as drawn, the helmet goes through each without a stop or
 * a jump (motion.md; AGENTS.md 7.3), from the snapshots that are there.
 */
import { CanvasTextMetrics, Container } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_RULES, devSnapshot } from '../hud/devFeed.ts';
import { BUNDLED_MAPS } from '../map/bundledMaps.ts';
import { interpolateFrame, throughCities, type RenderFrame } from '../net/interpolate.ts';
import type { EnemyGroup, Location, SnapshotMsg } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import { EntityView } from './entityView.ts';
import { createLayers } from './layers.ts';
import { testSprites } from './testSprites.ts';

const ridge = BUNDLED_MAPS.find((m) => m.meta.name === 'ridge');
if (ridge === undefined) throw new Error('no ridge');
const map = ridge;
const base = devSnapshot(map, DEV_RULES, 0);

/** Capital, Pinewood, Bluff (a gentle turn), Cedarwood, Oakgrove (a sharp one). */
const PATH = [0, 2, 6, 10, 16];
/** World units a tick. */
const SPEED = 4;
/** Frames a tick at 60 frames a second. */
const FRAMES = 6;

const roads = PATH.slice(1).map((to, i) => {
  const from = PATH[i] ?? 0;
  const edge = map.edges.find((e) => (e.a === from && e.b === to) || (e.a === to && e.b === from));
  const [a, b] = [map.nodes[from], map.nodes[to]];
  if (!edge || !a || !b) throw new Error(`no road ${String(from)}-${String(to)}`);
  const ticks = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / SPEED);
  return { edge, from, to, ticks };
});

/** Where the server puts the traveller at every tick: on the next road in the tick it arrives. */
const places: Location[] = [
  ...Array.from({ length: 2 }, (): Location => ({ kind: 'node', node: PATH[0] ?? 0 })),
  ...roads.flatMap((road) =>
    Array.from({ length: road.ticks }, (_, k): Location => ({
      kind: 'edge',
      edge: road.edge.id,
      from_node: road.from,
      progress: Math.floor((k * 1000) / road.ticks),
    })),
  ),
  { kind: 'node', node: PATH.at(-1) ?? 0 },
];

function shot(tick: number, own: Location | null, enemy: Location | null): SnapshotMsg {
  const figure = (loc: Extract<Location, { kind: 'edge' }>): EnemyGroup => {
    const towardB = map.edges[loc.edge]?.a === loc.from_node;
    return {
      id: 'e',
      pos: towardB ? loc.progress : 1000 - loc.progress,
      toward_b: towardB,
      detail: 'presence',
      mode: 'attack',
      units: null,
      charged: null,
      units_range: null,
    };
  };
  const edges = base.view.edges.map((e) => ({
    ...e,
    enemy_groups: enemy?.kind === 'edge' && enemy.edge === e.id ? [figure(enemy)] : [],
  }));
  const groups =
    own === null
      ? []
      : [{ id: 'g', units: 3, charged: 3, mode: 'attack' as const, location: own, order: null }];
  return { ...base, tick, view: { ...base.view, edges, groups, packets: [], fights: [] } };
}

/** The drawn place in every frame, snapshots `every` ticks apart. */
function drawn(who: 'own' | 'enemy', every = 1, way: readonly Location[] = places): Point[] {
  const layers = createLayers();
  const view = new EntityView(map, layers, 0, 1, () => 17, testSprites(), testSprites());
  const shots: SnapshotMsg[] = [];
  for (let t = 0; t < way.length; t += every) {
    const at = way[t] ?? null;
    shots.push(shot(t, who === 'own' ? at : null, who === 'enemy' ? at : null));
  }
  const points: Point[] = [];
  const perShot = FRAMES * every;
  for (let i = 0; i + 1 < shots.length; i++) {
    const [a, b] = [shots[i] as SnapshotMsg, shots[i + 1] as SnapshotMsg];
    for (let j = 0; j < perShot; j++) {
      const frame: RenderFrame = throughCities(interpolateFrame(a, b, a.tick + j / FRAMES), map);
      view.update(frame);
      const found =
        who === 'own'
          ? view.groupPoints().get('g')
          : layers.layer.groups.children
              .find((c) => c.label === 'enemy')
              ?.children.find((c: Container) => c.label === 'enemy-figure')?.position;
      if (found !== undefined) points.push({ x: found.x, y: found.y });
    }
  }
  view.destroy();
  return points;
}

/** The steps between frames against the usual one, away from the start and the end of the march. */
function steps(points: readonly Point[]): { most: number; least: number } {
  const all = points.slice(1).map((p, i) => {
    const q = points[i] as Point;
    return Math.hypot(p.x - q.x, p.y - q.y);
  });
  const usual = SPEED / FRAMES;
  // The first road and the last one end in a city: there the side comes from and goes to nothing.
  const inner = all.slice(
    (roads[0]?.ticks ?? 0) * FRAMES - 60,
    -(roads.at(-1)?.ticks ?? 0) * FRAMES,
  );
  return { most: Math.max(...inner) / usual, least: Math.min(...inner) / usual };
}

describe('a march through several cities (#1159)', () => {
  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each(['own', 'enemy'] as const)('%s: neither stands nor jumps at a city', (who) => {
    const { most, least } = steps(drawn(who));
    expect(least).toBeGreaterThan(0.5);
    expect(most).toBeLessThan(1.7);
  });

  it('also in a replay, two snapshots a second', () => {
    const { most, least } = steps(drawn('own', 5));
    expect(least).toBeGreaterThan(0.5);
    expect(most).toBeLessThan(1.7);
  });

  it('leaves the city it starts in from its middle and reaches the last one there', () => {
    const points = drawn('own');
    const [first, last] = [map.nodes[PATH[0] ?? 0], map.nodes[PATH.at(-1) ?? 0]];
    const near = (p: Point | undefined, n: typeof first): number =>
      Math.hypot((p?.x ?? 0) - (n?.x ?? 0), (p?.y ?? 0) - (n?.y ?? 0));
    expect(near(points[2 * FRAMES], first)).toBeLessThan(5);
    expect(near(points.at(-1), last)).toBeLessThan(2);
  });

  it('goes back the way it came after a bounce without a stop', () => {
    const road = roads[1];
    if (road === undefined) throw new Error('no road');
    // In the city at the end of the road, then walking back on it: progress from the far end falls.
    const back = Array.from({ length: 10 }, (_, k): Location => ({
      kind: 'edge',
      edge: road.edge.id,
      from_node: road.from,
      progress: 1000 - Math.floor(((k + 1) * 1000) / road.ticks),
    }));
    const points = drawn('own', 1, [
      { kind: 'node', node: road.to },
      { kind: 'node', node: road.to },
      ...back,
    ]);
    const moved = points
      .slice(1)
      .map((p, i) => Math.hypot(p.x - (points[i]?.x ?? 0), p.y - (points[i]?.y ?? 0)));
    expect(Math.min(...moved.slice(FRAMES))).toBeGreaterThan(0.3);
  });
});
