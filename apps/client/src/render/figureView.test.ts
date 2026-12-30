import { CanvasTextMetrics, Container, Graphics } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../i18n/index.ts';
import { DEFAULT_MAP } from '../map/bundledMaps.ts';
import type { RenderEnemy } from '../net/interpolate.ts';
import type { Detail, EdgeView, EnemyGroup } from '../protocol.gen.ts';
import { FIGURE } from './figureLayout.ts';
import { FigureView } from './figureView.ts';
import { borderPermille } from './fogLayout.ts';
import { edgeEnds } from './layout.ts';
import { edgeReach } from './placeLayout.ts';
import { setReducedMotion } from './motion.ts';
import { EntityKit } from './shapes.ts';
import { NODE_RADIUS } from './style.ts';
import { bakedTexts, testSprites } from './testSprites.ts';

const map = DEFAULT_MAP;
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

  it('puts the level in a plate: exact, range, and none at presence', () => {
    const t = setup();
    const plate = () => {
      const view = t.layer.children[0] as Container;
      return view.children[2] as Container;
    };
    const text = () => (plate().children[1] as unknown as { text: string }).text;
    t.update([enemy(figure())]);
    expect(plate().visible).toBe(true);
    expect(text()).toBe('4 · 3●');
    t.update([
      enemy(
        figure({ detail: 'range', units: null, charged: null, units_range: { low: 3, high: 5 } }),
      ),
    ]);
    expect(text()).toBe('3-5');
    t.update([enemy(figure({ detail: 'presence', units: null, charged: null }))]);
    expect(plate().visible).toBe(false);
    t.destroy();
  });

  // ui-style 97: where the plate has no room by a place its number stands in the helmet.
  it.each([
    ['a number', {}, '4'],
    [
      'a range',
      { detail: 'range', units: null, charged: null, units_range: { low: 3, high: 5 } },
      '3-5',
    ],
  ] as const)(
    'moves %s into the helmet where a sign of a place takes the plate',
    (_, over, text) => {
      const t = setup();
      const parts = () => {
        const view = t.layer.children[0] as Container;
        return { token: view.children[1] as Container, plate: view.children[2] as Container };
      };
      t.update([enemy(figure(over))]);
      t.kit.fit();
      expect(parts().plate.alpha).toBe(1);
      expect(bakedTexts(parts().token)).toEqual([]);
      // A sign over all of the road: no room for the plate.
      t.view.setSigns(() => [{ x0: -500, y0: -500, x1: 500, y1: 500 }]);
      t.update([enemy(figure(over))]);
      t.kit.fit();
      expect(parts().plate.alpha).toBe(0);
      expect(bakedTexts(parts().token)).toEqual([text]);
      t.destroy();
    },
  );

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
    /** The pointer head as the design gives it (camera 1:1): tail, tip, and the fade over its length. */
    const [TAIL, TIP, FADE] = [25, 39, 14];
    const [a, b] = [map.nodes[edge.a], map.nodes[edge.b]];

    /** The head at `pos`: its alpha, its turn, how far its tip and its tail stay from the rings. */
    function at(t: ReturnType<typeof setup>, pos: number, towardB: boolean) {
      t.update([enemy(figure({ pos, toward_b: towardB }))]);
      const view = t.layer.children[0] as Container;
      const head = view.children[0] as Graphics;
      const k = view.scale.x;
      const [from, to] = towardB ? [a, b] : [b, a];
      if (from === undefined || to === undefined) throw new Error('no node');
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const way = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
      const dir = { x: Math.cos(head.rotation), y: Math.sin(head.rotation) };
      const toGo = (to.x - view.x) * way.x + (to.y - view.y) * way.y;
      return {
        alpha: head.alpha,
        turn: (Math.acos(Math.min(1, dir.x * way.x + dir.y * way.y)) * 180) / Math.PI,
        /** The tip, short of the ring of the city ahead. */
        ahead: toGo - TIP * k - RING,
        /** The tail, clear of the ring of the city behind. */
        behind:
          Math.hypot(view.x + dir.x * TAIL * k - from.x, view.y + dir.y * TAIL * k - from.y) - RING,
        fade: FADE * k,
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
          if (now.ahead >= now.fade && now.behind >= now.fade) expect(now.alpha).toBe(1);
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

    it('puts a ring and a tick on the border point for a figure first seen there', () => {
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

    it('draws only the tick with "less motion"', () => {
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
