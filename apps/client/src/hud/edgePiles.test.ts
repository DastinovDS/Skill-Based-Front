import { describe, expect, it } from 'vitest';
import { CityThreats, type CityThreat, type CityThreatKind } from '../match/cityThreats.ts';
import { film } from '../dev/films.ts';
import { BUNDLED_MAPS } from '../map/bundledMaps.ts';
import type { Point } from '../render/camera.ts';
import {
  AIR,
  ASIDE,
  CROWD_PART,
  JOIN,
  PART,
  Piles,
  REACH,
  apart,
  exitSide,
  upright,
  type Box,
  type Ground,
  type Pile,
  type Side,
} from './edgePiles.ts';

// Expected values: `docs/design/ui-style.md`, section 94, "The rule of the pile".

/** A screen of 1280 x 800 under a top bar of 50 px. */
const VIEW: Box = { x0: 0, y0: 50, x1: 1280, y1: 800 };
const MIDDLE = { x: 640, y: 425 };

/** A place out of view whose way leaves the screen on `side` at `v`. */
function beyond(side: Side, v: number): Point {
  const at = {
    left: { x: 0, y: v },
    right: { x: 1280, y: v },
    top: { x: v, y: 50 },
    bottom: { x: v, y: 800 },
  }[side];
  return {
    x: MIDDLE.x + (at.x - MIDDLE.x) * 1.5,
    y: MIDDLE.y + (at.y - MIDDLE.y) * 1.5,
  };
}

const threat = (node: number, kind: CityThreatKind = 'plan', from = node): CityThreat => ({
  node,
  kind,
  from,
  at: 0,
  since: from,
  before: null,
  plan: null,
  way: 0,
});

/** A screen with cities at places, a frame at a time. */
class Screen {
  readonly piles = new Piles();
  readonly at = new Map<number, Point>();
  threats: CityThreat[] = [];

  put(t: CityThreat, at: Point): this {
    this.threats = [...this.threats.filter((x) => x.node !== t.node), t];
    this.at.set(t.node, at);
    return this;
  }

  end(node: number): this {
    this.threats = this.threats.filter((t) => t.node !== node);
    return this;
  }

  lay(more: Partial<Ground> = {}): Pile[] {
    return this.piles.lay({
      threats: this.threats,
      view: VIEW,
      busy: [],
      soft: [],
      place: (node) => this.at.get(node) ?? MIDDLE,
      moving: false,
      ...more,
    });
  }
}

const cities = (piles: readonly Pile[]): number[][] => piles.map((p) => p.all.map((t) => t.node));

describe('which cities have a sign', () => {
  it('stands where the way from the middle of the screen leaves it, on every side', () => {
    for (const [side, v, x, y] of [
      ['left', 300, 21, 300],
      ['right', 500, 1259, 500],
      ['top', 200, 200, 71],
      ['bottom', 900, 900, 779],
    ] as const) {
      const [pile] = new Screen().put(threat(1), beyond(side, v)).lay();
      expect(pile).toMatchObject({ side, anchor: 1, aside: 0 });
      expect(pile?.x).toBeCloseTo(x);
      expect(pile?.y).toBeCloseTo(y);
    }
  });

  it('keeps a sign whole in every corner', () => {
    for (const x of [-400, 1680]) {
      for (const y of [-190, 1040]) {
        const [pile] = new Screen().put(threat(1), { x, y }).lay();
        const [w, h] =
          pile !== undefined && upright(pile.side)
            ? [REACH.edge, REACH.along + AIR]
            : [REACH.along + AIR, REACH.edge];
        expect(pile?.x).toBeGreaterThanOrEqual(w);
        expect(pile?.x).toBeLessThanOrEqual(1280 - w);
        expect(pile?.y).toBeGreaterThanOrEqual(50 + h);
        expect(pile?.y).toBeLessThanOrEqual(800 - h);
      }
    }
  });

  it('is out of view with less than 6 px on the screen, in view again with 10 px more', () => {
    const s = new Screen();
    expect(s.put(threat(1), { x: 7, y: 400 }).lay()).toHaveLength(0);
    expect(s.put(threat(1), { x: 5, y: 400 }).lay()).toHaveLength(1);
    expect(s.put(threat(1), { x: 15, y: 400 }).lay()).toHaveLength(1);
    expect(s.put(threat(1), { x: 17, y: 400 }).lay()).toHaveLength(0);
    expect(s.put(threat(1), { x: 15, y: 400 }).lay()).toHaveLength(0);
  });
});

describe('two cities', () => {
  it('share a sign under 56 px and part past 72 px', () => {
    const s = new Screen().put(threat(1), beyond('right', 300));
    s.put(threat(2), beyond('right', 357));
    expect(cities(s.lay())).toEqual([[1], [2]]);
    s.put(threat(2), beyond('right', 355));
    expect(cities(s.lay())).toEqual([[1, 2]]);
    s.put(threat(2), beyond('right', 371));
    expect(cities(s.lay())).toEqual([[1, 2]]);
    s.put(threat(2), beyond('right', 373));
    expect(cities(s.lay())).toEqual([[1], [2]]);
    s.put(threat(2), beyond('right', 358));
    expect(cities(s.lay())).toEqual([[1], [2]]);
  });

  it('count a corner the same way', () => {
    const s = new Screen()
      .put(threat(1), beyond('right', 780))
      .put(threat(2), beyond('bottom', 1260));
    expect(cities(s.lay())).toEqual([[1, 2]]);
    const t = new Screen()
      .put(threat(1), beyond('right', 700))
      .put(threat(2), beyond('bottom', 1200));
    expect(cities(t.lay())).toEqual([[1], [2]]);
  });

  it('the one that stood first keeps the place, whatever comes on top', () => {
    const s = new Screen().put(threat(1), beyond('right', 300));
    const [before] = s.lay();
    s.put(threat(2, 'fight'), beyond('right', 340));
    const [after] = s.lay();
    expect(after?.all.map((t) => t.node)).toEqual([2, 1]);
    expect([after?.anchor, after?.x, after?.y]).toEqual([1, before?.x, before?.y]);
  });

  it('the one that is left goes to its own place', () => {
    const s = new Screen()
      .put(threat(1), beyond('right', 300))
      .put(threat(2), beyond('right', 340));
    s.lay();
    const [left] = s.end(1).lay();
    expect(left?.anchor).toBe(2);
    expect(left?.y).toBeCloseTo(340);
  });
});

it('on top lies a fight, then a plan, then a city taken; among equals the longest', () => {
  const s = new Screen();
  const near = beyond('right', 300);
  s.put(threat(1, 'taken', 5), near)
    .put(threat(2, 'plan', 9), near)
    .put(threat(3, 'plan', 7), near);
  s.put(threat(4, 'fight', 20), near).put(threat(5, 'fight', 12), near);
  expect(cities(s.lay())).toEqual([[5, 4, 3, 2, 1]]);
});

describe('many on a side', () => {
  /** Three signs, and a fourth city `d` px past the last one. */
  const three = (): Screen =>
    new Screen()
      .put(threat(1), beyond('right', 150))
      .put(threat(2), beyond('right', 300))
      .put(threat(3), beyond('right', 450));

  it('a further one joins the nearest within 168 px, they part past 184 px', () => {
    const s = three().put(threat(4), beyond('right', 450 + 167));
    expect(cities(s.lay())).toEqual([[1], [2], [3, 4]]);
    s.put(threat(4), beyond('right', 450 + 183));
    expect(cities(s.lay())).toEqual([[1], [2], [3, 4]]);
    s.put(threat(4), beyond('right', 450 + 185));
    expect(cities(s.lay())).toEqual([[1], [2], [3], [4]]);
  });

  it('with none so near it gets a fourth sign', () => {
    const s = three().put(threat(4), beyond('right', 450 + 169));
    expect(cities(s.lay())).toEqual([[1], [2], [3], [4]]);
  });

  it('only a full side counts as crowded', () => {
    const s = three()
      .end(1)
      .put(threat(4), beyond('right', 450 + 100));
    expect(cities(s.lay())).toEqual([[2], [3], [4]]);
  });

  it('joins what is nearest, up to eight cities', () => {
    const s = three();
    [160, 200, 290, 430, 700].forEach((v, i) => s.put(threat(4 + i), beyond('right', v)));
    expect(cities(s.lay())).toEqual([[1, 4, 5], [2, 6], [3, 7], [8]]);
  });
});

describe('stepping aside', () => {
  const deep = { x0: 1200, x1: 1280 };

  it('never lies on the interface: 6 px of air along the edge', () => {
    const s = new Screen().put(threat(1), beyond('right', 300));
    const [pile] = s.lay({ busy: [{ ...deep, y0: 280, y1: 360 }] });
    expect(pile?.y).toBe(280 - REACH.along - AIR);
  });

  it('goes round a corner if that is nearer', () => {
    const s = new Screen().put(threat(1), beyond('right', 100));
    const [pile] = s.lay({ busy: [{ ...deep, y0: 50, y1: 600 }] });
    expect(pile?.side).toBe('top');
    // Past the interface at the corner, too.
    expect(pile?.x).toBeLessThanOrEqual(1200 - REACH.along - AIR);
  });

  it('steps at most 56 px off a city or a name, only while the camera rests', () => {
    const s = new Screen().put(threat(1), beyond('right', 300));
    const soft = [{ ...deep, y0: 290, y1: 330 }];
    expect(s.lay({ soft, moving: true })[0]?.y).toBeCloseTo(300);
    expect(s.lay({ soft })[0]?.y).toBeCloseTo(290 - REACH.along, 0);
    // It stays there when the camera starts again.
    expect(s.lay({ soft, moving: true })[0]?.y).toBeCloseTo(290 - REACH.along, 0);
    const wide = [{ ...deep, y0: 300 - ASIDE, y1: 300 + ASIDE }];
    expect(new Screen().put(threat(1), beyond('right', 300)).lay({ soft: wide })[0]?.y).toBeCloseTo(
      300,
    );
  });

  it('does not step onto or past another sign', () => {
    const s = new Screen()
      .put(threat(1), beyond('right', 300))
      .put(threat(2), beyond('right', 360));
    const [a, b] = s.lay({ soft: [{ ...deep, y0: 350, y1: 380 }] });
    expect(a?.y).toBeCloseTo(300);
    expect((b?.y ?? 0) - (a?.y ?? 0)).toBeGreaterThanOrEqual(JOIN - 0.01);
  });
});

it('just past a corner the way still leaves by the side it was on', () => {
  const at = beyond('bottom', 1270);
  expect(exitSide(VIEW, at).side).toBe('bottom');
  expect(exitSide(VIEW, at, 'right').side).toBe('right');
  expect(exitSide(VIEW, beyond('bottom', 1250), 'right').side).toBe('bottom');
});

// --- A match, a camera on the move -----------------------------------------------------------------------------

const map = BUNDLED_MAPS.find((m) => m.meta.name === 'ridge');
if (map === undefined) throw new Error('no map ridge');

/** The threats of every tick of a recorded match. */
function threatsOf(name: 'edge_war' | 'edge_flood'): (readonly CityThreat[])[] {
  const reel = film(name);
  const log = new CityThreats(0, map as NonNullable<typeof map>, 10);
  const out: (readonly CityThreat[])[] = [];
  for (let tick = reel.first; tick <= reel.last; tick++) {
    log.onSnapshot(reel.snapshot(tick), 0);
    out.push(log.current);
  }
  return out;
}

const SIZES = {
  wide: { x0: 0, y0: 50, x1: 1280, y1: 800 },
  phone: { x0: 0, y0: 50, x1: 390, y1: 700 },
} as const;

/** The alert strip's place, kept free in every match. */
const strip = (view: Box): Box => {
  const middle = (view.x0 + view.x1) / 2;
  return { x0: middle - 130, y0: view.y0, x1: middle + 130, y1: view.y0 + 34 };
};

/** The place of a city on the screen for a camera on (x, y). */
const camera =
  (view: Box, x: number, y: number, zoom: number) =>
  (node: number): Point => {
    const at = map.nodes[node] ?? { x: 0, y: 0 };
    return {
      x: (at.x - x) * zoom + (view.x0 + view.x1) / 2,
      y: (at.y - y) * zoom + (view.y0 + view.y1) / 2,
    };
  };

/** The place of a sign along its edge from where the way to a city leaves the screen, by the outer rim of the screen. */
function off(view: Box, pile: Pile, at: Point): number {
  const { side, u } = exitSide(view, at, pile.side);
  const spot = upright(side)
    ? { x: side === 'left' ? view.x0 + REACH.edge : view.x1 - REACH.edge, y: u }
    : { x: u, y: side === 'top' ? view.y0 + REACH.edge : view.y1 - REACH.edge };
  return apart(spot, pile);
}

/** What must hold on every screen: see the rule, items 1, 6 and 7. */
function check(
  view: Box,
  piles: readonly Pile[],
  threats: readonly CityThreat[],
  place: (n: number) => Point,
): void {
  const shown = piles.flatMap((p) => p.all.map((t) => t.node));
  // Every city out of view is in one pile, none in two.
  expect(new Set(shown).size).toBe(shown.length);
  for (const t of threats) {
    const { x, y } = place(t.node);
    const inside = x > view.x0 + 16 && x < view.x1 - 16 && y > view.y0 + 16 && y < view.y1 - 16;
    const outside = x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1;
    if (inside) expect(shown).not.toContain(t.node);
    if (outside) expect(shown).toContain(t.node);
  }
  const free = strip(view);
  for (const [i, a] of piles.entries()) {
    // No two signs overlap.
    for (const b of piles.slice(i + 1)) expect(apart(a, b)).toBeGreaterThanOrEqual(JOIN - 1e-6);
    // None lies on the strip.
    if (a.side === 'top')
      expect(Math.abs(a.x - (free.x0 + free.x1) / 2)).toBeGreaterThanOrEqual(130 + REACH.along);
    // They stand in the order of their cities (those whose way leaves by this side).
    const way = exitSide(view, place(a.anchor), a.side);
    for (const b of piles) {
      const other = exitSide(view, place(b.anchor), a.side);
      if (b.side !== a.side || way.side !== a.side || other.side !== a.side) continue;
      const along = upright(a.side) ? b.y - a.y : b.x - a.x;
      if (other.u - way.u > 1) expect(along).toBeGreaterThan(0);
    }
    // Not more than four on a side.
    expect(piles.filter((p) => p.side === a.side).length).toBeLessThanOrEqual(4);
  }
}

describe.each(Object.entries(SIZES))('a recorded match on a %s screen', (size, view) => {
  it.each(['edge_war', 'edge_flood'] as const)('%s: the camera rests', (name) => {
    const ticks = threatsOf(name);
    let moves = 0;
    let fresh = 0;
    for (const zoom of [0.6, 1, 1.7]) {
      for (let x = 100; x <= 1900; x += 225) {
        for (let y = 100; y <= 1150; y += 210) {
          const place = camera(view, x, y, zoom);
          const piles = new Piles();
          let before: Pile[] = [];
          let had = new Set<number>();
          for (let i = 0; i < ticks.length; i += 6) {
            const threats = ticks[i] ?? [];
            const now = piles.lay({
              threats,
              view,
              busy: [strip(view)],
              soft: [],
              place,
              moving: false,
            });
            check(view, now, threats, place);
            const all = new Set(now.flatMap((p) => p.all.map((t) => t.node)));
            const ended = [...had].some((n) => !all.has(n));
            // What is new moves nothing that stands.
            if (!ended && all.size > had.size) {
              fresh++;
              for (const old of before) {
                const same = now.find((p) => p.anchor === old.anchor);
                if (same === undefined || apart(same, old) > 1e-6) moves++;
              }
            }
            before = now;
            had = all;
          }
        }
      }
    }
    expect(fresh, `${size} ${name}`).toBeGreaterThan(50);
    expect(moves).toBe(0);
  });

  it('the camera pans and zooms: whole at every frame, no flicker', () => {
    const ticks = threatsOf('edge_flood');
    const piles = new Piles();
    let changes = 0;
    let last = '';
    let worst = 0;
    const frames = 6000;
    for (let i = 0; i < frames; i++) {
      const at = i / frames;
      const zoom = 1 + 0.65 * Math.sin(at * 2 * Math.PI * 7);
      const place = camera(
        view,
        1000 + 850 * Math.sin(at * 2 * Math.PI * 5),
        620 + 500 * Math.sin(at * 2 * Math.PI * 9),
        zoom,
      );
      const threats = ticks[Math.floor(at * ticks.length)] ?? [];
      const now = piles.lay({ threats, view, busy: [strip(view)], soft: [], place, moving: true });
      check(view, now, threats, place);
      const key = now
        .map((p) =>
          p.all
            .map((t) => t.node)
            .sort((a, b) => a - b)
            .join('+'),
        )
        .sort()
        .join(' ');
      if (key !== last) changes++;
      last = key;
      for (const p of now)
        for (const t of p.all) worst = Math.max(worst, off(view, p, place(t.node)));
    }
    // A pile that flickers would change every few frames of the 6000.
    expect(changes).toBeLessThan(200);
    // A crowded pile, beside the strip: `PART` or `CROWD_PART` and the way round the strip.
    expect(worst).toBeLessThan(CROWD_PART + 2 * 130 + PART);
  });
});
