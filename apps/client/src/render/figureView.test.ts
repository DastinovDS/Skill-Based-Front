import { CanvasTextMetrics, Container, Graphics, type Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import { BUNDLED_MAPS, DEFAULT_MAP } from '../map/bundledMaps.ts';
import type { RenderEnemy } from '../net/interpolate.ts';
import type { Detail, EdgeView, EnemyGroup } from '../protocol.gen.ts';
import { FIGURE, headLength } from './figureLayout.ts';
import { FigureView } from './figureView.ts';
import { borderPermille, borderPoint } from './fogLayout.ts';
import { edgeEnds } from './layout.ts';
import { edgeReach } from './placeLayout.ts';
import { setReducedMotion } from './motion.ts';
import { EntityKit } from './shapes.ts';
import { NODE_RADIUS } from './style.ts';
import { bakedTexts, testSprites } from './testSprites.ts';

const map = DEFAULT_MAP;
/** The maps of the server pool (`maps/*.json`). */
const POOL = BUNDLED_MAPS.filter((m) =>
  ['crossroads', 'highway', 'narrows', 'ridge'].includes(m.meta.name),
);
/** The ring of a place of a view told no capacity, at camera 1:1. */
const RING = edgeReach(NODE_RADIUS, 1);
const edge = map.edges[0];
if (edge === undefined) throw new Error('no roads');
const ends = edgeEnds(map, edge.id);
if (ends === undefined) throw new Error('no ends');
const border = borderPermille(map, edge.id);
const length = Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y);
/** The position `units` world units on the `b` side of the border point. */
const beyond = (units: number): number => border + (units / length) * 1000;

const figure = (fields: Partial<EnemyGroup> = {}): EnemyGroup => ({
  id: 'f1',
  pos: beyond(100),
  toward_b: true,
  detail: 'exact',
  mode: 'attack',
  units: 4,
  charged: 3,
  units_range: null,
  ...fields,
});
const enemy = (f: EnemyGroup): RenderEnemy => ({ edge: edge.id, figure: f, pos: f.pos });

function setup() {
  const layer = new Container();
  const marksLayer = new Container();
  const kit = new EntityKit(0, testSprites(), testSprites());
  const view = new FigureView(map, layer, marksLayer, kit, 1, 1);
  let stamp = 0;
  return {
    layer,
    marksLayer,
    view,
    kit,
    update: (enemies: RenderEnemy[], tick = 100) => {
      stamp++;
      view.update(enemies, tick, 10, 1, stamp);
    },
    destroy: () => {
      view.destroy();
      layer.destroy({ children: true });
      marksLayer.destroy({ children: true });
      kit.destroy();
    },
  };
}

describe('FigureView (EF2 "Pointer", #354)', () => {
  beforeEach(() => {
    setLocale('en');
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setReducedMotion(null);
  });

  it('draws one figure per enemy group, and none for a group that is gone', () => {
    const t = setup();
    t.update([enemy(figure()), enemy(figure({ id: 'f2', pos: beyond(200) }))]);
    expect(t.layer.children).toHaveLength(2);
    t.update([enemy(figure())]);
    expect(t.layer.children).toHaveLength(1);
    t.update([]);
    expect(t.layer.children).toHaveLength(0);
    t.destroy();
  });

  it('keeps the same figure while its id lasts, and makes a new one for a new id', () => {
    const t = setup();
    t.update([enemy(figure())]);
    const first = t.layer.children[0];
    t.update([enemy(figure({ pos: beyond(120) }))]);
    expect(t.layer.children[0]).toBe(first);
    t.update([enemy(figure({ id: 'f9', pos: beyond(120) }))]);
    expect(t.layer.children[0]).not.toBe(first);
    t.destroy();
  });

  it('dissolves the figure in from the border point and not further than 24 units', () => {
    const t = setup();
    t.update([enemy(figure({ pos: beyond(0) }))]);
    expect(t.layer.children[0]?.alpha).toBeCloseTo(0);
    t.update([enemy(figure({ pos: beyond(FIGURE.dissolve / 2) }))]);
    expect(t.layer.children[0]?.alpha).toBeCloseTo(0.5);
    t.update([enemy(figure({ pos: beyond(FIGURE.dissolve) }))]);
    expect(t.layer.children[0]?.alpha).toBe(1);
    // Inside the other half the same rule counts from the border point.
    t.update([enemy(figure({ pos: border - (FIGURE.dissolve / length) * 500 }))]);
    expect(t.layer.children[0]?.alpha).toBeCloseTo(0.5);
    t.destroy();
  });

  const parts = (t: ReturnType<typeof setup>) => {
    const view = t.layer.children[0] as Container;
    const [head, token, plate] = view.children as [Graphics, Container, Container];
    return { view, head, token, plate, label: plate.children[1] as Text };
  };
  const RANGE = { detail: 'range', units: null, charged: null, units_range: { low: 3, high: 5 } };
  const PRESENCE = { detail: 'presence', units: null, charged: null };

  // ui-style 99, A: the plate is only for a group charged in part.
  it('puts the charges of a group charged in part on a plate, and has none otherwise', () => {
    const t = setup();
    t.update([enemy(figure())]);
    expect(parts(t).plate.visible).toBe(true);
    expect(parts(t).label.text).toBe('3');
    for (const over of [{ charged: 4 }, { charged: 0 }, RANGE, PRESENCE]) {
      t.update([enemy(figure(over as Partial<EnemyGroup>))]);
      expect(parts(t).plate.visible).toBe(false);
    }
    t.destroy();
  });

  // ui-style 99: the number of units keeps one place, in the helmet, by a sign of a place too.
  it.each([
    ['a number', {}, ['4']],
    ['a range', RANGE, ['3-5']],
    ['no number at presence', PRESENCE, []],
  ])('keeps %s in the helmet, with room for the plate or without', (_, over, texts) => {
    const t = setup();
    const f = figure(over as Partial<EnemyGroup>);
    t.update([enemy(f)]);
    t.kit.fit();
    expect(bakedTexts(parts(t).token)).toEqual(texts);
    const at = parts(t).token.children.map((c) => [c.x, c.y]);
    // A sign over all of the road: no room for the plate.
    t.view.setSigns(() => [{ x0: -500, y0: -500, x1: 500, y1: 500 }]);
    t.update([enemy(f)]);
    t.kit.fit();
    if (parts(t).plate.visible) expect(parts(t).plate.alpha).toBe(0);
    expect(bakedTexts(parts(t).token)).toEqual(texts);
    expect(parts(t).token.children.map((c) => [c.x, c.y])).toEqual(at);
    t.destroy();
  });

  it('draws the head once: a turn only rotates it', () => {
    const t = setup();
    t.update([enemy(figure())]);
    const head = (t.layer.children[0] as Container).children[0] as Graphics;
    const drawn = head.context.instructions.length;
    expect(drawn).toBeGreaterThan(0);
    t.update([enemy(figure({ pos: beyond(150), toward_b: false }))]);
    expect(head.context.instructions).toHaveLength(drawn);
    t.destroy();
  });

  // #1158, ui-style 27: the head points at the middle of the city the figure goes to, from where the
  // figure is drawn (beside the road), for every direction a road of the map has.
  describe('the pointer aims at the city', () => {
    /** Degrees between where the head stands (from the token) and the middle of node `id`. */
    const miss = (container: Container, id: number): number => {
      const head = container.children[0] as Graphics;
      const node = map.nodes[id];
      if (node === undefined) throw new Error('no node');
      const bounds = head.getBounds();
      const [hx, hy] = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2];
      const head_ = Math.atan2(hy - container.y, hx - container.x);
      const city = Math.atan2(node.y - container.y, node.x - container.x);
      return Math.abs(Math.atan2(Math.sin(head_ - city), Math.cos(head_ - city))) * (180 / Math.PI);
    };

    it.each(map.edges.flatMap((road) => [[road.id, true] as const, [road.id, false] as const]))(
      'road %i, toward b: %s',
      (id, towardB) => {
        const road = map.edges[id];
        if (road === undefined) throw new Error('no road');
        const t = setup();
        // All the way, up to close by the city.
        for (const share of [500, 800, 950]) {
          const pos = towardB ? share : 1000 - share;
          const f = figure({ pos, toward_b: towardB });
          t.update([{ edge: id, figure: f, pos }]);
          const view = t.layer.children[0] as Container;
          expect(miss(view, towardB ? road.b : road.a)).toBeLessThan(1);
        }
        t.destroy();
      },
    );

    it('also from a place a fight holds it at, beside its lane', () => {
      const t = setup();
      const view = () => t.layer.children[0] as Container;
      const node = map.nodes[edge.b];
      if (node === undefined) throw new Error('no node');
      const at = { x: node.x + 40, y: node.y + 40 };
      t.view.update([enemy(figure())], 100, 10, 1, 1, new Map([['f1', { ...at, pointer: 1 }]]));
      expect(miss(view(), edge.b)).toBeLessThan(1);
      t.destroy();
    });

    it('also moved apart from another figure at the same place', () => {
      const t = setup();
      t.update([enemy(figure({ pos: 900 })), enemy(figure({ id: 'f2', pos: 900 }))]);
      for (const child of t.layer.children) {
        expect(miss(child, edge.b)).toBeLessThan(1);
      }
      t.destroy();
    });
  });

  describe('the pointer goes by a city', () => {
    /** The way over which the pointer goes, px (ui-style 99). */
    const FADE = 5;
    const [a, b] = [map.nodes[edge.a], map.nodes[edge.b]];

    /** The head at `pos`: its alpha, its turn, how far its tip and its tail stay from the rings. */
    function at(t: ReturnType<typeof setup>, pos: number, towardB: boolean) {
      t.update([enemy(figure({ pos, toward_b: towardB }))]);
      const view = t.layer.children[0] as Container;
      const head = view.children[0] as Graphics;
      const [from, to] = towardB ? [a, b] : [b, a];
      if (from === undefined || to === undefined) throw new Error('no node');
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const way = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
      const dir = { x: Math.cos(head.rotation), y: Math.sin(head.rotation) };
      const toGo = (to.x - view.x) * way.x + (to.y - view.y) * way.y;
      // The head as it is drawn, at camera 1:1: from its notch on the brim to its tip.
      const tail = Math.hypot(head.x, head.y) * view.scale.x;
      const tip = tail + headLength(view.scale.x);
      return {
        alpha: head.alpha,
        turn: (Math.acos(Math.min(1, dir.x * way.x + dir.y * way.y)) * 180) / Math.PI,
        /** The tip, short of the ring of the city ahead. */
        ahead: toGo - tip - RING,
        /** The tail, clear of the ring of the city behind. */
        behind: Math.hypot(view.x + dir.x * tail - from.x, view.y + dir.y * tail - from.y) - RING,
      };
    }

    it.each([true, false])(
      'by distance alone, at both ends of a road (toward b: %s)',
      (towardB) => {
        const t = setup();
        const seen: number[] = [];
        let turned = 0;
        for (let step = 0; step <= 500; step++) {
          const pos = towardB ? step * 2 : 1000 - step * 2;
          const now = at(t, pos, towardB);
          // Never on a ring: gone when the tip touches the one ahead, not yet there behind.
          if (now.ahead <= 0 || now.behind <= 0) expect(now.alpha).toBe(0);
          if (now.ahead >= FADE && now.behind >= FADE) expect(now.alpha).toBe(1);
          if (now.alpha > 0) turned = Math.max(turned, now.turn);
          seen.push(now.alpha);
          // The same place, the same look: nothing runs on time.
          expect(at(t, pos, towardB).alpha).toBe(now.alpha);
        }
        // It never turns sharply while it shows.
        expect(turned).toBeLessThan(10);
        // Leaving, its tail is soon clear of the ring behind; the tip never lies on the one ahead.
        expect(seen[0]).toBeLessThan(1);
        expect(seen.at(-1)).toBe(0);
        expect(seen.some((v) => v > 0 && v < 1)).toBe(true);
        // Out of one city, down into the other: it comes once and goes once, no flicker.
        const peak = seen.indexOf(1);
        const last = seen.lastIndexOf(1);
        expect(peak).toBeGreaterThan(0);
        seen.slice(1, peak + 1).forEach((v, i) => {
          expect(v).toBeGreaterThanOrEqual(seen[i] ?? 1);
        });
        seen.slice(last + 1).forEach((v, i) => {
          expect(v).toBeLessThanOrEqual(seen[last + i] ?? 0);
        });
        expect(seen.slice(peak, last + 1).every((v) => v === 1)).toBe(true);
        t.destroy();
      },
    );

    it('a figure moved aside loses the pointer before it turns far from its road', () => {
      // Two at one place: the second is moved off the road (#547) and aims back at the city.
      const t = setup();
      let turned = 0;
      let full = false;
      for (let pos = 0; pos <= 1000; pos += 2) {
        t.update([
          enemy(figure({ pos, toward_b: true })),
          enemy(figure({ id: 'f2', pos, toward_b: true })),
        ]);
        const view = t.layer.children[1] as Container;
        const head = view.children[0] as Graphics;
        if (a === undefined || b === undefined) throw new Error('no node');
        const off = head.rotation - Math.atan2(b.y - a.y, b.x - a.x);
        const turn = Math.abs((Math.atan2(Math.sin(off), Math.cos(off)) * 180) / Math.PI);
        if (head.alpha > 0) turned = Math.max(turned, turn);
        full ||= head.alpha === 1;
      }
      expect(full).toBe(true);
      expect(turned).toBeLessThan(30);
      t.destroy();
    });

    // #1207: with the whole map in view (zoom 0.5) it finds room on nearly every road of the pool, both
    // ways, on the half of the city it goes to: measured 28 ways of 604 without it, 163 before.
    it('shows on nearly every road with the whole map in view', () => {
      let [ways, none] = [0, 0];
      const zoom = 0.5;
      for (const pool of POOL) {
        const radius = (n: number) => (pool.nodes[n]?.capital_of === null ? 14 : 17);
        const layer = new Container();
        const kit = new EntityKit(0, testSprites(), testSprites());
        const view = new FigureView(pool, layer, new Container(), kit, 1, 1, radius);
        for (const road of pool.edges)
          for (const toward of [true, false]) {
            const from = borderPermille(pool, road.id);
            let best = 0;
            const id = `${String(road.id)}:${String(toward)}`;
            for (let i = 0; i <= 60; i++) {
              const pos = Math.round(from + (((toward ? 1000 : 0) - from) * i) / 60);
              const f = figure({ id, pos, toward_b: toward, units: 3, charged: 2 });
              view.update([{ edge: road.id, figure: f, pos }], i, 10, zoom, ways * 100 + i);
              const head = (layer.children[0] as Container).children[0];
              best = Math.max(best, head?.alpha ?? 0);
            }
            ways++;
            if (best < 0.02) none++;
          }
        view.destroy();
        kit.destroy();
      }
      expect(ways).toBe(604);
      expect(none).toBeLessThanOrEqual(28);
    });

    it('a figure held on an open road keeps what its line-up gives it', () => {
      const t = setup();
      const mid = at(t, 500, true);
      const view = t.layer.children[0] as Container;
      const held = new Map([['f1', { x: view.x, y: view.y, pointer: 0.4 }]]);
      t.view.update([enemy(figure({ pos: 500 }))], 100, 10, 1, 2, held);
      expect(mid.alpha).toBe(1);
      expect((view.children[0] as Graphics).alpha).toBeCloseTo(0.4);
      t.destroy();
    });
  });

  it('draws what the frame gives and nothing else: no figure, nothing on the layer', () => {
    // A group in a fight is not in `enemy_groups` (the fight shows it): nothing is added for it.
    const t = setup();
    t.update([]);
    expect(t.layer.children).toHaveLength(0);
    expect(t.view.tokens()).toHaveLength(0);
    t.destroy();
  });

  describe('coming out of the fog', () => {
    const marks = (t: ReturnType<typeof setup>): number =>
      (t.marksLayer.children[0] as Graphics).context.instructions.length;

    it('puts a ring and a cut on the border point for a figure first seen there', () => {
      const t = setup();
      t.update([], 100);
      t.update([enemy(figure({ pos: beyond(3) }))], 101);
      expect(marks(t)).toBeGreaterThan(0);
      // After 2 s there is nothing left.
      t.update([enemy(figure({ pos: beyond(60) }))], 122);
      expect(marks(t)).toBe(0);
      t.destroy();
    });

    it('puts nothing for a figure that was already there when the view started', () => {
      const t = setup();
      t.update([enemy(figure({ pos: beyond(3) }))], 100);
      expect(marks(t)).toBe(0);
      t.destroy();
    });

    it('puts nothing for a figure first seen deep in its half (it did not come out of the fog)', () => {
      const t = setup();
      t.update([], 100);
      t.update([enemy(figure({ pos: beyond(FIGURE.entryNear + 30) }))], 101);
      expect(marks(t)).toBe(0);
      t.destroy();
    });

    /** A view's road of `edge` with these levels of its halves (`a`, `b`). */
    const roads = (a: Detail, b: Detail): EdgeView[] => {
      const out: EdgeView[] = [];
      out[edge.id] = {
        id: edge.id,
        detail: 'presence',
        halves: [
          { detail: a, seen: null },
          { detail: b, seen: null },
        ],
        enemy_groups: [],
        forts: [],
      };
      return out;
    };
    const seen = (
      t: ReturnType<typeof setup>,
      units: number,
      tick: number,
      view: EdgeView[],
      drawn: ReadonlySet<string> = new Set(),
    ): number => {
      const enemies = units < 0 ? [] : [enemy(figure({ pos: beyond(units) }))];
      t.view.update(enemies, tick, 10, 1, tick, new Map(), drawn, view);
      return t.layer.children[0]?.alpha ?? 0;
    };

    it('a figure a line-up gives back goes on as it was, and only then fades into the fog', () => {
      const t = setup();
      const view = roads('fog', 'exact');
      seen(t, -1, 100, view);
      expect(seen(t, 12, 101, view, new Set(['f1']))).toBe(1);
      expect(marks(t)).toBe(0);
      expect(seen(t, 6, 102, view)).toBeCloseTo(0.5);
      t.destroy();
    });

    // #1207: on the border point itself it stood in the fogged half for one tick, opaque: a flash.
    it.each([
      ['out of the fog towards b', 'fog', 'exact', true, [0, 2, 6, 12]],
      ['out of the fog towards a', 'exact', 'fog', false, [0, -2, -6, -12]],
      ['into the fog towards b', 'exact', 'fog', true, [-12, -6, -2, 0]],
      ['into the fog towards a', 'fog', 'exact', false, [12, 6, 2, 0]],
    ] as const)('has no flash on the border point: %s', (_, a, b, toward_b, way) => {
      const t = setup();
      const view = roads(a, b);
      t.view.update([], 100, 10, 1, 100, new Map(), new Set(), view);
      way.forEach((units, i) => {
        const pos = beyond(units);
        t.view.update(
          [{ edge: edge.id, figure: figure({ pos, toward_b }), pos }],
          101 + i,
          10,
          1,
          101 + i,
          new Map(),
          new Set(),
          view,
        );
        const shown = t.layer.children[0]?.alpha ?? 1;
        expect(shown).toBeCloseTo(Math.abs(units) / FIGURE.dissolve);
      });
      t.destroy();
    });

    it('points the barb of the sign into the half it came into, also from the border point itself', () => {
      const along = { x: (ends.b.x - ends.a.x) / length, y: (ends.b.y - ends.a.y) / length };
      const at = borderPoint(map, edge.id);
      for (const toward_b of [true, false]) {
        const t = setup();
        const view = toward_b ? roads('fog', 'exact') : roads('exact', 'fog');
        setReducedMotion(true);
        t.view.update([], 100, 10, 1, 100, new Map(), new Set(), view);
        const f = figure({ pos: border, toward_b });
        t.view.update([enemy(f)], 101, 10, 1, 101, new Map(), new Set(), view);
        // The barb lies on the side of the fog, so the middle of the sign does.
        const b = t.marksLayer.getLocalBounds();
        const off =
          (b.x + b.width / 2 - (at?.x ?? 0)) * along.x +
          (b.y + b.height / 2 - (at?.y ?? 0)) * along.y;
        expect(Math.sign(off)).toBe(toward_b ? -1 : 1);
        t.destroy();
      }
    });

    it('a figure nobody drew comes out of the fog, also next to one that was drawn', () => {
      const t = setup();
      const view = roads('fog', 'exact');
      seen(t, -1, 100, view);
      expect(seen(t, 12, 101, view, new Set(['f9']))).toBeCloseTo(0.5);
      expect(marks(t)).toBeGreaterThan(0);
      t.destroy();
    });

    it('neither fades nor marks a figure on a road with no fog', () => {
      const t = setup();
      const view = roads('exact', 'exact');
      seen(t, -1, 100, view);
      expect(seen(t, 3, 101, view)).toBe(1);
      expect(marks(t)).toBe(0);
      t.destroy();
    });

    it('marks a figure when the fog of its road has just gone', () => {
      const t = setup();
      seen(t, -1, 100, roads('fog', 'fog'));
      seen(t, 3, 101, roads('exact', 'exact'));
      expect(marks(t)).toBeGreaterThan(0);
      t.destroy();
    });

    it.each([
      ['back', 50],
      ['far ahead', 160],
    ])('marks nothing after a jump %s, and drops the marks of before', (_, tick) => {
      const t = setup();
      const view = roads('fog', 'exact');
      seen(t, -1, 100, view);
      seen(t, 3, 101, view);
      seen(t, -1, tick, view);
      expect(marks(t)).toBe(0);
      seen(t, -1, tick + 1, view);
      seen(t, 3, 101 + 200, view);
      expect(marks(t)).toBe(0);
      t.destroy();
    });

    it('draws only the cut and its barb with "less motion"', () => {
      setReducedMotion(true);
      const t = setup();
      t.update([], 100);
      t.update([enemy(figure({ pos: beyond(3) }))], 101);
      const instructions = (t.marksLayer.children[0] as Graphics).context
        .instructions as unknown as {
        action: string;
        data: { path: { shapePath: { shapePrimitives: { shape: { type: string } }[] } } };
      }[];
      const circles = instructions.flatMap((i) =>
        i.data.path.shapePath.shapePrimitives.filter((p) => p.shape.type === 'circle'),
      );
      expect(circles).toHaveLength(0);
      expect(instructions.length).toBeGreaterThan(0);
      t.destroy();
    });
  });
});
