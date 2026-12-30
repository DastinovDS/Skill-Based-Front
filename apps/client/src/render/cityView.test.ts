import type { Container } from 'pixi.js';
import ridgeJson from '../../../../maps/ridge.json';
import { setReducedMotion } from './motion.ts';
import type { BakedSprite } from './bake.ts';
import { cityBodySpec, provinceBodySpec, stockColor } from './bakedShapes.ts';
import { buildingSpec } from './pieceShapes.ts';
import { CanvasTextMetrics } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { film } from '../dev/films.ts';
import { DEV_RULES, devSnapshot } from '../hud/devFeed.ts';
import { BUNDLED_MAPS, DEFAULT_MAP } from '../map/bundledMaps.ts';
import type { MapFile, NodeView, SnapshotMsg } from '../protocol.gen.ts';
import { CityView } from './cityView.ts';
import { createLayers } from './layers.ts';
import { ownAt } from './lineBlocks.ts';
import { SignFade } from './mapSigns.ts';
import { renderRules, type BuildingRules } from './renderRules.ts';
import { NAME_MIDDLE } from './buildingLayout.ts';
import { ENEMY, PROVINCE, YOU, playerColours } from './style.ts';
import { PLAYER_COLOURS } from '../theme/tokens.ts';
import { testSprites } from './testSprites.ts';

const map = DEFAULT_MAP;
const ridge = ridgeJson as unknown as MapFile;
const UPGRADES: BuildingRules = {
  barracks: { ticks: 100, charges: null },
  factory: { ticks: 0, charges: null },
};

/** The snapshot with `has_barracks` of node `id` replaced (the server decides it, DEC-31). */
function withBarracks(base: SnapshotMsg, id: number, value: boolean | null): SnapshotMsg {
  const nodes: NodeView[] = base.view.nodes.map((n) =>
    n.id === id ? { ...n, has_barracks: value } : n,
  );
  return { ...base, view: { ...base.view, nodes } };
}

/** The yard of the city `id`: its buildings by its name (#1065), in the layer of the names. */
const yard = (nodes: Container, id: number): Container =>
  nodes.parent?.getChildByLabel(`yard-${String(id)}`, true) as Container;

/** The barracks icon of the city `id` (#847): the baked back it shows (`null`: none drawn). */
function barracksMark(nodes: Container, id: number): string | null {
  const tower = yard(nodes, id).children.find((c) => c.label === 'building-barracks') as Container;
  const back = tower.children[0] as BakedSprite;
  return tower.visible ? (back.spec?.key ?? null) : null;
}

describe('CityView: the barracks of an enemy city next door (DEC-31)', () => {
  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('draws the same icon as on an own city, hatched as the enemy, and drops it when no longer next door', () => {
    const snapshot = devSnapshot(map, DEV_RULES, 100);
    const own = snapshot.view.nodes.find((n) => n.owner === 0 && n.has_barracks === true);
    const enemy = map.nodes.find((n) => n.start_owner === 1 && n.kind !== 'province');
    expect(own).toBeDefined();
    expect(enemy).toBeDefined();
    if (own === undefined || enemy === undefined) return;
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    const nodes = layers.layer.nodes;

    // Next to an own node, barracks built: the same icon as on an own city (its shape says
    // «barracks»); the owner's hatch, at 45 degrees for the enemy, says whose.
    view.update(withBarracks(snapshot, enemy.id, true), UPGRADES);
    const drawn = barracksMark(nodes, enemy.id);
    expect(drawn).toBe(buildingSpec('barracks', ENEMY, true).key);
    expect(barracksMark(nodes, own.id)).toBe(buildingSpec('barracks', YOU, false).key);

    // Next door, but no barracks yet (or being built): no mark.
    view.update(withBarracks(snapshot, enemy.id, false), UPGRADES);
    expect(barracksMark(nodes, enemy.id)).toBeNull();

    // Built again, then the own neighbour is lost: the server sends `null`, the mark goes.
    view.update(withBarracks(snapshot, enemy.id, true), UPGRADES);
    expect(barracksMark(nodes, enemy.id)).toBe(drawn);
    view.update(withBarracks(snapshot, enemy.id, null), UPGRADES);
    expect(barracksMark(nodes, enemy.id)).toBeNull();
    view.destroy();
  });

  it('inks the icon in when the view turns it on, with no ring, ticks or toast (#972); not for an unknown to a known', () => {
    setReducedMotion(false);
    const snapshot = devSnapshot(map, DEV_RULES, 100);
    const enemy = map.nodes.find((n) => n.start_owner === 1 && n.kind !== 'province');
    if (enemy === undefined) throw new Error('the map has no such city');
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    const nodes = layers.layer.nodes;
    const container = yard(nodes, enemy.id);
    const root = container.children.find((c) => c.label === 'building-barracks') as Container;
    const ticks = container.children.find((c) => c.label === 'building-ticks-barracks');
    // Not adjacent (`null`) to built: it just appears.
    view.update(withBarracks(snapshot, enemy.id, null), UPGRADES);
    view.update(withBarracks(snapshot, enemy.id, true), UPGRADES);
    expect(root.alpha).toBe(1);
    // Known to have none (`false`), then built: a quiet ink-in.
    view.update(withBarracks(snapshot, enemy.id, false), UPGRADES);
    view.update(withBarracks(snapshot, enemy.id, true), UPGRADES);
    expect(root.alpha).toBe(0);
    view.advance(200);
    expect(root.alpha).toBeGreaterThan(0);
    expect(root.alpha).toBeLessThan(1);
    view.advance(400);
    expect(root.alpha).toBe(1);
    expect(ticks?.visible).toBe(false);
    view.destroy();
  });
});

describe('CityView in the players colours (DEC-49)', () => {
  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('fills each city and building with the colour of its owner by player id; the shape tells the side', () => {
    const snapshot = devSnapshot(map, DEV_RULES, 100);
    const own = snapshot.view.nodes.find((n) => n.owner === 0 && n.has_barracks === true);
    const enemy = map.nodes.find((n) => n.start_owner === 1 && n.kind !== 'province');
    if (own === undefined || enemy === undefined) throw new Error('the map has no such cities');
    const layers = createLayers();
    // Player 0 chose Shell, player 1 Violet: the viewer is player 0.
    const colours = playerColours(0, ['shell', 'violet']);
    const view = new CityView(map, layers, 0, testSprites(), testSprites(), colours);
    view.update(withBarracks(snapshot, enemy.id, true), UPGRADES);
    const nodes = layers.layer.nodes;
    expect(bodyOf(nodes, own.id).spec?.key).toMatch(
      new RegExp(`^city:you:${String(PLAYER_COLOURS.shell)}:`),
    );
    expect(bodyOf(nodes, enemy.id).spec?.key).toMatch(
      new RegExp(`^city:enemy:${String(PLAYER_COLOURS.violet)}:`),
    );
    expect(barracksMark(nodes, own.id)).toBe(
      buildingSpec('barracks', PLAYER_COLOURS.shell, false).key,
    );
    expect(barracksMark(nodes, enemy.id)).toBe(
      buildingSpec('barracks', PLAYER_COLOURS.violet, true).key,
    );
    view.destroy();
  });

  it('bakes one look per colour: the same city of another colour is another sprite', () => {
    const a = cityBodySpec('you', 14, false, false, PLAYER_COLOURS.glacier).key;
    const b = cityBodySpec('you', 14, false, false, PLAYER_COLOURS.madder).key;
    expect(a).not.toBe(b);
    // Without a colour, today's look (the viewer Lapis, the opponent Minium).
    expect(cityBodySpec('you', 14, false).key).toBe(cityBodySpec('you', 14, false, false, YOU).key);
    expect(provinceBodySpec('enemy').key).toBe(provinceBodySpec('enemy', false, ENEMY).key);
    expect(stockColor('neutral', PLAYER_COLOURS.shell)).not.toBe(PLAYER_COLOURS.shell);
  });
});

const city = (nodes: Container, id: number): Container =>
  nodes.children.find((c) => c.label === `node-${String(id)}`) as Container;
/** The baked body of a city and its signs: the store, the edge, the figure (`PlaceView`). */
const bodyOf = (nodes: Container, id: number): BakedSprite =>
  city(nodes, id).children[0] as BakedSprite;
const signOf = (nodes: Container, id: number, sign: string): BakedSprite =>
  city(nodes, id).getChildByLabel(sign, true) as BakedSprite;
const barOf = (nodes: Container, id: number): BakedSprite => signOf(nodes, id, 'store');
/** The places and the charges a store shows, from its key. */
const storeOf = (nodes: Container, id: number): { room: number; stock: number; color: number } => {
  const [, room, stock, color] = (barOf(nodes, id).spec?.key ?? '').split(':').map(Number);
  return { room: room ?? NaN, stock: stock ?? NaN, color: color ?? NaN };
};

describe('CityView: the warehouse places of an own city (C1, DEC-26)', () => {
  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  const snapshot = devSnapshot(map, DEV_RULES, 100);
  const own = snapshot.view.nodes.find((n) => n.owner === 0 && n.warehouse_cap !== null);
  const foreign = snapshot.view.nodes.find((n) => n.owner === 1 && n.warehouse !== null);

  it('draws no dashed place without city development: the warehouse is the capacity', () => {
    if (own === undefined) throw new Error('no own city');
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    view.update(snapshot, null);
    expect(storeOf(layers.layer.nodes, own.id)).toEqual({
      room: own.warehouse_cap ?? own.capacity,
      stock: own.warehouse ?? 0,
      color: stockColor('you'),
    });
    view.destroy();
  });

  it('shows a foreign city only the charges (no frame): its capacity is hidden', () => {
    if (foreign === undefined || foreign.warehouse === null) throw new Error('no foreign city');
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    view.update(snapshot, UPGRADES);
    expect(storeOf(layers.layer.nodes, foreign.id)).toEqual({
      room: foreign.warehouse,
      stock: foreign.warehouse,
      color: stockColor('enemy'),
    });
    view.destroy();
  });

  it('draws no bar for a foreign city whose warehouse the view does not give', () => {
    const hidden = snapshot.view.nodes.find((n) => n.owner === 1 && n.warehouse === null);
    if (hidden === undefined) throw new Error('no hidden foreign city');
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    view.update(snapshot, UPGRADES);
    expect(barOf(layers.layer.nodes, hidden.id).visible).toBe(false);
    view.destroy();
  });
});

describe('CityView: the signs with a line on hover (#1092)', () => {
  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  const snapshot = devSnapshot(map, DEV_RULES, 100);

  it('the warehouse row only where the warehouse shows', () => {
    const own = snapshot.view.nodes.find((n) => n.owner === 0 && n.warehouse_cap !== null);
    const hidden = snapshot.view.nodes.find((n) => n.owner === 1 && n.warehouse === null);
    if (own === undefined || hidden === undefined) throw new Error('the scene changed');
    const view = new CityView(map, createLayers(), 0, testSprites(), testSprites());
    view.update(snapshot, null);
    expect(view.lineSigns(own.id).map((b) => b.sign)).toContain('warehouse');
    expect(view.lineSigns(hidden.id).map((b) => b.sign)).not.toContain('warehouse');
    view.destroy();
  });
});

describe('CityView: a province is a pale dot (PB, #431, DEC-23)', () => {
  // The pool maps (DEC-27) have provinces; the first one starts with two own provinces.
  const pool = BUNDLED_MAPS.find((m) => m.meta.name === 'crossroads') as MapFile;
  const snapshot = devSnapshot(pool, DEV_RULES, 100);
  const ownProvince = pool.nodes.find((n) => n.kind === 'province' && n.start_owner === 0);
  const neutralProvince = pool.nodes.find((n) => n.kind === 'province' && n.start_owner === null);
  const ownCity = pool.nodes.find((n) => n.kind === 'city_medium' && n.start_owner === 0);

  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('is drawn as a dot, not as a city body, in every state of ownership', () => {
    if (ownProvince === undefined || neutralProvince === undefined || ownCity === undefined) {
      throw new Error('the pool map has no provinces to look at');
    }
    const layers = createLayers();
    const view = new CityView(pool, layers, 0, testSprites(), testSprites());
    view.update(snapshot, UPGRADES);
    const nodes = layers.layer.nodes;
    expect(bodyOf(nodes, ownProvince.id).spec?.key).toMatch(/^province:you:/);
    expect(bodyOf(nodes, neutralProvince.id).spec?.key).toBe(provinceBodySpec('neutral').key);
    expect(bodyOf(nodes, ownCity.id).spec?.key).toMatch(
      new RegExp(`^${cityBodySpec('you', view.radiusOf(ownCity.id), false).key}`),
    );
    // The three looks differ by shape, not only by colour.
    const keys = new Set(['you', 'enemy', 'neutral'].map((k) => provinceBodySpec(k as 'you').key));
    expect(keys.size).toBe(3);
    view.destroy();
  });

  it('has its own small radius whatever the capacity, and an edge thinner than a city', () => {
    if (ownProvince === undefined) throw new Error('no province');
    const layers = createLayers();
    const view = new CityView(pool, layers, 0, testSprites(), testSprites());
    expect(view.radiusOf(ownProvince.id)).toBe(PROVINCE.radius);
    view.update(snapshot, UPGRADES);
    expect(view.radiusOf(ownProvince.id)).toBe(PROVINCE.radius);
    expect(view.radiusOf(ownProvince.id)).toBeLessThan(view.radiusOf(ownCity?.id ?? 0));
    const edge = signOf(layers.layer.nodes, ownProvince.id, 'edge');
    expect(edge.visible).toBe(true);
    expect(edge.spec?.key).toContain(`edge:province:own:${String(PROVINCE.radius)}:`);
    view.destroy();
  });

  it('has no warehouse bar, even when the view carries a warehouse of 0 (the empty shading of #348)', () => {
    if (ownProvince === undefined) throw new Error('no province');
    const node = snapshot.view.nodes.find((n) => n.id === ownProvince.id);
    // The server sends `warehouse: 0` for an own node (a vision source): a province still has none.
    expect(node?.warehouse).toBe(0);
    const layers = createLayers();
    const view = new CityView(pool, layers, 0, testSprites(), testSprites());
    view.update(snapshot, UPGRADES);
    const bar = barOf(layers.layer.nodes, ownProvince.id);
    expect(bar.visible).toBe(false);
    expect(bar.spec).toBeNull();
    view.destroy();
  });

  it('has no VP badge and no queue or barracks mark', () => {
    if (ownProvince === undefined) throw new Error('no province');
    // Even a map file that gave a province a VP draws none (DEC-23: a province has no VP).
    const forged: MapFile = {
      ...pool,
      nodes: pool.nodes.map((n) => (n.id === ownProvince.id ? { ...n, vp: 2 } : n)),
    };
    const layers = createLayers();
    const view = new CityView(forged, layers, 0, testSprites(), testSprites());
    view.update(snapshot, UPGRADES);
    expect(signOf(layers.layer.nodes, ownProvince.id, 'points').visible).toBe(false);
    expect(barracksMark(layers.layer.nodes, ownProvince.id)).toBeNull();
    view.destroy();
  });
});

describe('CityView: the barracks at work and the builds', () => {
  const base = devSnapshot(map, DEV_RULES, 100);
  const own = base.view.nodes.find((n) => n.owner === 0 && n.has_barracks === true);
  const foreign = base.view.nodes.find((n) => n.owner === 1);
  if (own === undefined || foreign === undefined) throw new Error('no cities to look at');
  const NOW = base.tick;
  const ownId = own.id;

  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setReducedMotion(null);
  });

  /** The snapshot with the own city changed, and optionally a fight in it. */
  function withCity(change: Partial<NodeView>, fight = false): SnapshotMsg {
    const nodes = base.view.nodes.map((n) => (n.id === ownId ? { ...n, ...change } : n));
    const fights = fight ? [{ ...FIGHT, node: ownId }] : [];
    return { ...base, view: { ...base.view, nodes, fights } };
  }
  const FIGHT = {
    id: 'f',
    node: null,
    edge: null,
    point: null,
    attacker: 1,
    start_tick: 0,
    next_round_tick: 0,
    groups: [],
    enemy_units: 0,
    enemy_charged: 0,
    shots: [0, 0],
    losses: [0, 0],
    virtual_left: [0, 0],
    mute: [0, 0],
    last_round: null,
  } as unknown as SnapshotMsg['view']['fights'][number];

  const make = (): { view: CityView; nodes: Container } => {
    const layers = createLayers();
    return {
      view: new CityView(map, layers, 0, testSprites(), testSprites()),
      nodes: layers.layer.nodes,
    };
  };

  const tower = (nodes: Container, id: number, kind: string): Container =>
    yard(nodes, id).children.find((c) => c.label === `building-${kind}`) as Container;
  /** A build at work (#1078): its container in the yard, `null` when nothing of it is shown. */
  const work = (nodes: Container, id: number, kind: string): Container | null =>
    yard(nodes, id).children.find((c) => c.label === `build-${kind}` && c.visible) ?? null;
  const part = (root: Container | null, label: string): Container | undefined =>
    root?.children.find((c) => c.label === label);
  /** The charges over the roof of a build: the lozenges shown, and how many of them are paid. */
  const owedRow = (nodes: Container, id: number, kind: string): { shown: number; paid: number } => {
    const row = part(work(nodes, id, kind), 'charges');
    const marks = row?.visible ? (row.children.filter((c) => c.visible) as BakedSprite[]) : [];
    return {
      shown: marks.length,
      paid: marks.filter((m) => (m.spec?.key ?? '').startsWith('owed:paid')).length,
    };
  };
  /** The looks the building of a build shows now, from the ground up. */
  const houseOf = (nodes: Container, id: number, kind: string): string[] =>
    (part(work(nodes, id, kind), 'house')?.children ?? [])
      .filter((c) => c.visible)
      .map((c) => ((c as BakedSprite).spec?.key ?? '').split(':')[0] ?? '');

  /** The snapshot at `tick` with the barracks of the own city under way: `owed`, `done_tick`. */
  const building = (owed: number, done: number | null, tick = NOW): SnapshotMsg => ({
    ...withCity({
      has_barracks: false,
      building: { kind: 'barracks', done_tick: done, owed },
    }),
    tick,
  });
  const BUILDS: BuildingRules = {
    barracks: { ticks: 100, charges: 3 },
    factory: { ticks: 100, charges: 4 },
  };
  const show = (view: CityView, snapshot: SnapshotMsg): void => {
    view.update(snapshot, BUILDS);
  };
  /** One frame at the render tick `tick`. */
  const frame = (view: CityView, tick: number, ms = 16): void => {
    view.setTick(tick);
    view.advance(ms);
  };

  it('lights the door of the barracks while the city makes a unit, steady (#1084)', () => {
    const { view, nodes } = make();
    view.update(withCity({ recruit_queue: 2, recruit_progress: 3 }), UPGRADES);
    const door = (): BakedSprite | undefined =>
      tower(nodes, ownId, 'barracks').children.find((c) =>
        ((c as BakedSprite).spec?.key ?? '').startsWith('recruit:door'),
      ) as BakedSprite | undefined;
    view.setWorking(new Set());
    expect(door()?.visible ?? false).toBe(false);
    view.setWorking(new Set([ownId]));
    expect(door()?.visible).toBe(true);
    const lit = door()?.alpha;
    view.advance(700);
    expect(door()?.alpha).toBe(lit);
    view.setWorking(new Set());
    expect(door()?.visible).toBe(false);
    view.destroy();
  });

  it('shows the owed charges over a dark building, then the hammer over the wall (#1078)', () => {
    setReducedMotion(false);
    const { view, nodes } = make();
    show(view, building(2, null));
    frame(view, NOW);
    // The building that stands is not there yet.
    expect(tower(nodes, own.id, 'barracks').visible).toBe(false);
    // Three charges, one paid: three lozenges over the roof, one solid, a dot in the next one due.
    expect(owedRow(nodes, own.id, 'barracks')).toEqual({ shown: 3, paid: 1 });
    expect(part(work(nodes, own.id, 'barracks'), 'due')?.visible).toBe(true);
    expect(part(work(nodes, own.id, 'barracks'), 'hammer')?.visible).toBe(false);
    expect(houseOf(nodes, own.id, 'barracks')).toEqual(['build-waiting']);
    // Paid in full, half of the time gone: the hammer, the wall and its ivory line, no charges.
    show(view, building(0, NOW + 50));
    frame(view, NOW);
    expect(owedRow(nodes, own.id, 'barracks').shown).toBe(0);
    expect(part(work(nodes, own.id, 'barracks'), 'hammer')?.visible).toBe(true);
    expect(houseOf(nodes, own.id, 'barracks')).toEqual([
      'build-rising',
      'build-wall',
      'build-wall',
      'build-front',
    ]);
    view.destroy();
  });

  it('follows the match clock: a page opened in the middle of a build, a pause, a replay', () => {
    setReducedMotion(false);
    const hammer = (nodes: Container): number =>
      part(work(nodes, own.id, 'barracks'), 'hammer')?.rotation ?? Number.NaN;
    const [late, whole] = [make(), make()];
    show(whole.view, building(0, NOW + 100));
    for (let t = NOW; t <= NOW + 44; t++) frame(whole.view, t);
    show(late.view, building(0, NOW + 100, NOW + 44));
    frame(late.view, NOW + 44);
    expect(hammer(late.nodes)).toBe(hammer(whole.nodes));
    // Raised (the head of a barracks' hammer is on the right of the hand, so the angle is negative).
    expect(hammer(late.nodes)).toBeLessThan(-0.1);
    // Real time without match time moves nothing.
    const held = hammer(late.nodes);
    frame(late.view, NOW + 44, 5000);
    expect(hammer(late.nodes)).toBe(held);
    frame(late.view, NOW + 50);
    expect(hammer(late.nodes)).toBeCloseTo(-0.02, 9);
    late.view.destroy();
    whole.view.destroy();
  });

  it('holds the hammer raised under less motion, and every state still differs', () => {
    setReducedMotion(true);
    const { view, nodes } = make();
    show(view, building(0, NOW + 60));
    frame(view, NOW);
    const hammer = part(work(nodes, own.id, 'barracks'), 'hammer');
    const angle = hammer?.rotation;
    expect(part(work(nodes, own.id, 'barracks'), 'sparks')?.visible).toBe(false);
    frame(view, NOW + 4);
    expect(hammer?.rotation).toBe(angle);
    view.destroy();
  });

  it('shows two builds of one city, each with its own charges', () => {
    const { view, nodes } = make();
    show(
      view,
      withCity({
        has_barracks: false,
        building: { kind: 'barracks', done_tick: null, owed: 3 },
        factory: false,
        factory_build: { done_tick: null, owed: 1 },
      }),
    );
    expect(owedRow(nodes, own.id, 'barracks')).toEqual({ shown: 3, paid: 0 });
    expect(owedRow(nodes, own.id, 'factory')).toEqual({ shown: 4, paid: 3 });
    view.destroy();
  });

  describe('the finish of a build (#972, #1078)', () => {
    const finish = (step = 1) => {
      const { view, nodes } = make();
      show(view, building(0, NOW + 1));
      frame(view, NOW);
      show(view, { ...withCity({ has_barracks: true, building: null }), tick: NOW + step });
      const ticks = yard(nodes, own.id).children.find((c) => c.label === 'building-ticks-barracks');
      const root = tower(nodes, own.id, 'barracks');
      return { view, nodes, ticks, root };
    };

    it('stands the building at 25 px under the flash and the burst, then at 20 px alone', () => {
      setReducedMotion(false);
      const { view, nodes, root } = finish();
      expect(root.visible).toBe(true);
      expect(root.scale.x * 20).toBeCloseTo(25, 5);
      expect(part(work(nodes, own.id, 'barracks'), 'burst')?.visible).toBe(true);
      expect(part(work(nodes, own.id, 'barracks'), 'hammer')?.visible).toBe(false);
      view.advance(500);
      expect(root.scale.x).toBe(1);
      expect(work(nodes, own.id, 'barracks')).toBeNull();
      expect((root.children[0] as BakedSprite).spec?.key).toContain('building:barracks:');
      view.destroy();
    });

    it('stands four corner ticks round the new icon for 3 s, then takes them away', () => {
      setReducedMotion(false);
      const { view, ticks } = finish();
      expect(ticks?.visible).toBe(true);
      view.advance(2900);
      expect(ticks?.visible).toBe(true);
      view.advance(600);
      expect(ticks?.visible).toBe(false);
      view.destroy();
    });

    it('goes on when something else of the city changes', () => {
      setReducedMotion(false);
      const { view, ticks } = finish();
      view.advance(1000);
      show(view, {
        ...withCity({ has_barracks: true, building: null, warehouse: 0 }),
        tick: NOW + 11,
      });
      expect(ticks?.visible).toBe(true);
      view.advance(2400);
      expect(ticks?.visible).toBe(false);
      view.destroy();
    });

    it('keeps the ticks under less motion, still, with no flash and no burst', () => {
      setReducedMotion(true);
      const { view, nodes, ticks, root } = finish();
      expect(ticks?.visible).toBe(true);
      expect(root.scale.x).toBe(1);
      expect(work(nodes, own.id, 'barracks')).toBeNull();
      view.advance(2900);
      expect(ticks?.visible).toBe(true);
      view.advance(600);
      expect(ticks?.visible).toBe(false);
      view.destroy();
    });

    it('plays nothing after a jump of a replay: the building stands', () => {
      setReducedMotion(false);
      const { view, nodes, ticks, root } = finish(400);
      expect(root.visible).toBe(true);
      expect(root.scale.x).toBe(1);
      expect(ticks?.visible).toBe(false);
      expect(work(nodes, own.id, 'barracks')).toBeNull();
      view.destroy();
    });
  });

  describe('a build a capture stops (#1078)', () => {
    const lost = (tick: number): SnapshotMsg => ({
      ...withCity({ owner: 1, has_barracks: null, building: null, warehouse: null }),
      tick,
    });

    it('loses its colour, sinks and fades in 0.6 s', () => {
      setReducedMotion(false);
      const { view, nodes } = make();
      show(view, building(1, null));
      frame(view, NOW);
      show(view, lost(NOW + 1));
      view.advance(300);
      const root = work(nodes, own.id, 'barracks');
      expect(root?.alpha).toBeCloseTo(0.5, 5);
      expect(root?.y).toBeGreaterThan(0);
      const charges = part(root, 'charges')?.children as BakedSprite[];
      expect(charges[0]?.spec?.key).toContain(String(0x8d8676));
      // Another change of the city does not cut it short.
      show(view, { ...lost(NOW + 2), view: { ...lost(NOW + 2).view, groups: [] } });
      expect(work(nodes, own.id, 'barracks')).not.toBeNull();
      view.advance(301);
      expect(work(nodes, own.id, 'barracks')).toBeNull();
      view.destroy();
    });

    it('is gone at once after a jump of a replay, and when the city stays with its owner', () => {
      setReducedMotion(false);
      for (const next of [
        lost(NOW - 50),
        lost(NOW + 400),
        withCity({ has_barracks: false, building: null }),
      ]) {
        const { view, nodes } = make();
        show(view, building(1, null));
        show(view, next);
        expect(work(nodes, own.id, 'barracks')).toBeNull();
        view.destroy();
      }
    });
  });

  it("shows nothing of an opponent's build before it stands, then inks it in over 0.4 s (DEC-31)", () => {
    setReducedMotion(false);
    const { view, nodes } = make();
    const seen = (has: boolean, tick: number): SnapshotMsg => {
      const s = withBarracks(base, foreign.id, has);
      return { ...s, tick };
    };
    const enemy = (s: SnapshotMsg): SnapshotMsg => ({
      ...s,
      view: {
        ...s.view,
        nodes: s.view.nodes.map((n) => (n.id === foreign.id ? { ...n, owner: 1 } : n)),
      },
    });
    show(view, enemy(seen(false, NOW)));
    expect(tower(nodes, foreign.id, 'barracks').visible).toBe(false);
    expect(work(nodes, foreign.id, 'barracks')).toBeNull();
    show(view, enemy(seen(true, NOW + 1)));
    const root = tower(nodes, foreign.id, 'barracks');
    expect(root.alpha).toBe(0);
    view.advance(200);
    expect(root.alpha).toBeGreaterThan(0);
    expect(root.alpha).toBeLessThan(1);
    view.advance(200);
    expect(root.alpha).toBe(1);
    expect(work(nodes, foreign.id, 'barracks')).toBeNull();
    view.destroy();
  });

  it('flies a paid charge to the roof, pops it, then runs the lozenges into the building (#872)', () => {
    setReducedMotion(false);
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    const nodes = layers.layer.nodes;
    const upgrades = { ...UPGRADES, barracks: { ticks: 100, charges: 3 } };
    const flights = (): BakedSprite[] =>
      (
        layers.layer.effects.children.find((c) => c.label === 'build-pay') as Container
      ).children.filter((c) => c.visible) as BakedSprite[];
    const shown = (label: string): Container | undefined =>
      part(work(nodes, ownId, 'barracks'), label);
    const paid = (tick: number, warehouse: number, units: number, owed: number) => ({
      type: 'event' as const,
      tick,
      kind: 'build_paid',
      data: { player: 0, node: ownId, kind: 'barracks', warehouse, units, owed },
    });
    // The second charge of three is paid at NOW from the warehouse.
    view.update(
      withCity({ has_barracks: false, building: { kind: 'barracks', done_tick: null, owed: 1 } }),
      upgrades,
    );
    const events = [paid(NOW, 1, 0, 1)];
    const play = (tick: number): void => {
      view.setTick(tick);
      view.setPayments(events, 10, () => null);
      view.advance(16);
    };
    play(NOW + 2);
    expect(flights()).toHaveLength(1);
    // In the air its lozenge is still owed: one of three shown paid.
    expect(owedRow(nodes, own.id, 'barracks')).toEqual({ shown: 3, paid: 1 });
    play(NOW + 5.5);
    expect(flights()).toHaveLength(0);
    expect(owedRow(nodes, own.id, 'barracks')).toEqual({ shown: 3, paid: 2 });
    // Paid in full by the group standing there: the last flight lands, the lozenges run in.
    view.update(
      {
        ...withCity({
          has_barracks: false,
          building: { kind: 'barracks', done_tick: NOW + 110, owed: 0 },
        }),
        tick: NOW + 10,
      },
      upgrades,
    );
    events.push(paid(NOW + 10, 0, 1, 0));
    play(NOW + 12);
    expect(flights()).toHaveLength(1);
    // In the air it is not paid yet: no hammer.
    expect(shown('hammer')?.visible).toBe(false);
    play(NOW + 16);
    expect(flights()).toHaveLength(0);
    // Landed: the charges run into the building as the hammer comes.
    expect(shown('charges')?.visible).toBe(true);
    expect(shown('charges')?.alpha).toBeLessThan(1);
    expect(shown('hammer')?.alpha).toBeCloseTo(1 - (shown('charges')?.alpha ?? 0), 9);
    play(NOW + 40);
    expect(shown('charges')?.visible).toBe(false);
    expect(shown('hammer')?.alpha).toBe(1);
    view.destroy();
  });

  it('moves nothing with "less motion": the state of the snapshot at once', () => {
    setReducedMotion(true);
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    view.update(
      withCity({ has_barracks: false, building: { kind: 'barracks', done_tick: null, owed: 1 } }),
      { ...UPGRADES, barracks: { ticks: 100, charges: 3 } },
    );
    const event = {
      type: 'event' as const,
      tick: NOW,
      kind: 'build_paid',
      data: { player: 0, node: ownId, kind: 'barracks', warehouse: 1, units: 0, owed: 1 },
    };
    view.setTick(NOW + 2);
    view.setPayments([event], 10, () => null);
    view.advance(16);
    const layer = layers.layer.effects.children.find((c) => c.label === 'build-pay') as Container;
    expect(layer.children.filter((c) => c.visible)).toHaveLength(0);
    expect(owedRow(layers.layer.nodes, own.id, 'barracks')).toEqual({ shown: 3, paid: 2 });
    view.destroy();
  });
});

describe('CityView: a captured city cross-fades its body (#508)', () => {
  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  const captured = (snapshot: SnapshotMsg, id: number): SnapshotMsg => ({
    ...snapshot,
    view: {
      ...snapshot.view,
      nodes: snapshot.view.nodes.map((n) => (n.id === id ? { ...n, owner: 1 } : n)),
    },
  });

  it('keeps the old body over the new one, fading out, and removes it', () => {
    const snapshot = devSnapshot(map, DEV_RULES, 100);
    const own = snapshot.view.nodes.find(
      (n) => n.owner === 0 && map.nodes[n.id]?.kind !== 'province',
    );
    if (own === undefined) throw new Error('no own city');
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    const nodes = layers.layer.nodes;
    view.update(snapshot);
    const before = city(nodes, own.id).children.length;
    expect(bodyOf(nodes, own.id).spec?.key).toMatch(
      new RegExp(
        `^${
          cityBodySpec(
            'you',
            view.radiusOf(own.id),
            own.id === map.nodes.find((n) => n.capital_of === 0)?.id,
          ).key
        }`,
      ),
    );

    view.update(captured(snapshot, own.id));
    const body = city(nodes, own.id);
    expect(body.children.length).toBe(before + 1);
    const ghost = body.children[1] as BakedSprite;
    expect(ghost.alpha).toBe(1);
    expect(ghost.spec?.key).not.toBe(bodyOf(nodes, own.id).spec?.key);
    view.advance(100);
    expect(ghost.alpha).toBeLessThan(1);
    expect(ghost.alpha).toBeGreaterThan(0);
    view.advance(2000);
    expect(city(nodes, own.id).children.length).toBe(before);
    view.destroy();
  });

  it('shows the first snapshot and "less motion" with no fade', () => {
    const snapshot = devSnapshot(map, DEV_RULES, 100);
    const own = snapshot.view.nodes.find(
      (n) => n.owner === 0 && map.nodes[n.id]?.kind !== 'province',
    );
    if (own === undefined) throw new Error('no own city');
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    view.update(snapshot);
    setReducedMotion(true);
    const before = city(layers.layer.nodes, own.id).children.length;
    view.update(captured(snapshot, own.id));
    expect(city(layers.layer.nodes, own.id).children.length).toBe(before);
    setReducedMotion(null);
    view.destroy();
  });
});

describe('CityView: the warehouse of an own province under economy v2 (DEC-41, item 13, #679)', () => {
  const pool = BUNDLED_MAPS.find((m) => m.meta.name === 'crossroads') as MapFile;
  const snapshot = devSnapshot(pool, DEV_RULES, 100);
  const ownProvince = pool.nodes.find((n) => n.kind === 'province' && n.start_owner === 0);
  const neutralProvince = pool.nodes.find((n) => n.kind === 'province' && n.start_owner === null);

  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  /** The snapshot where province `id` holds `warehouse` charges. */
  function holding(id: number, warehouse: number): SnapshotMsg {
    const nodes = snapshot.view.nodes.map((n) => (n.id === id ? { ...n, warehouse } : n));
    return { ...snapshot, view: { ...snapshot.view, nodes } };
  }

  it('shows the places of the province warehouse and the charge a line delivered', () => {
    if (ownProvince === undefined) throw new Error('no own province');
    const layers = createLayers();
    const view = new CityView(pool, layers, 0, testSprites(), testSprites());
    view.update(holding(ownProvince.id, 1), UPGRADES, 1);
    const bar = barOf(layers.layer.nodes, ownProvince.id);
    expect(bar.visible).toBe(true);
    expect(storeOf(layers.layer.nodes, ownProvince.id)).toMatchObject({ room: 1, stock: 1 });
    view.update(holding(ownProvince.id, 0), UPGRADES, 1);
    expect(storeOf(layers.layer.nodes, ownProvince.id)).toMatchObject({ room: 1, stock: 0 });
    view.destroy();
  });

  it('draws nothing under economy v1 (no province warehouse) and on a province that is not own', () => {
    if (ownProvince === undefined || neutralProvince === undefined) throw new Error('no province');
    const layers = createLayers();
    const view = new CityView(pool, layers, 0, testSprites(), testSprites());
    view.update(holding(ownProvince.id, 1), UPGRADES, 0);
    expect(barOf(layers.layer.nodes, ownProvince.id).visible).toBe(false);
    view.update(holding(neutralProvince.id, 1), UPGRADES, 1);
    expect(barOf(layers.layer.nodes, neutralProvince.id).visible).toBe(false);
    view.destroy();
  });
});

describe('CityView: the buildings stand by the name of the city (#1065, C)', () => {
  beforeEach(() => {
    vi.spyOn(CanvasTextMetrics, 'measureText').mockImplementation(
      (text: string) => ({ width: text.length * 7, height: 14 }) as CanvasTextMetrics,
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setReducedMotion(null);
  });

  const base = devSnapshot(map, DEV_RULES, 100);
  const own = base.view.nodes.find((n) => n.owner === 0 && n.has_barracks === true);
  if (own === undefined) throw new Error('no own city');
  const ownId = own.id;
  const withBoth = (): SnapshotMsg => {
    const nodes = base.view.nodes.map((n) =>
      n.id === ownId ? { ...n, has_barracks: true, factory: true } : n,
    );
    return { ...base, view: { ...base.view, nodes } };
  };
  const icon = (nodes: Container, kind: string): Container =>
    yard(nodes, ownId).children.find((c) => c.label === `building-${kind}`) as Container;

  /** Where the icon stands on screen from the middle of the city, css px at camera scale `scale`. */
  const onScreen = (nodes: Container, kind: string, scale: number): { x: number; y: number } => {
    const [home, at] = [yard(nodes, ownId), icon(nodes, kind)];
    const node = map.nodes[ownId];
    return {
      x: (home.x + at.x * home.scale.x - (node?.x ?? 0)) * scale,
      y: (home.y + at.y * home.scale.y - (node?.y ?? 0)) * scale,
    };
  };

  it('stands the barracks before the name and the factory after it, 20 px at every zoom', () => {
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    const nodes = layers.layer.nodes;
    view.setNames((id) => (id === ownId ? 80 : 0));
    view.update(withBoth(), UPGRADES);
    for (const scale of [1, 0.71, 2]) {
      view.setCameraScale(scale);
      const [b, f] = [onScreen(nodes, 'barracks', scale), onScreen(nodes, 'factory', scale)];
      // 4 px and the casing off the name; the solid of the barracks is 9 of 26 units to the
      // right of its middle, that of the factory 10 to the left.
      expect(b.x).toBeCloseTo(-(40 + 4 + (10.6 * 20) / 26), 6);
      expect(f.x).toBeCloseTo(40 + 4 + (11.6 * 20) / 26, 6);
      // In the line of the name, wherever the zoom puts it.
      const line = view.captionTop(ownId) * scale + NAME_MIDDLE - 1.2;
      expect(b.y).toBeCloseTo(line, 6);
      expect(f.y).toBeCloseTo(line, 6);
      expect(yard(nodes, ownId).scale.x * icon(nodes, 'barracks').scale.x * scale).toBeCloseTo(
        1,
        6,
      );
    }
    view.destroy();
  });

  it('shows the buildings as long as the names: neither below the zoom that hides them', () => {
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    view.update(withBoth(), UPGRADES);
    const shown = (): boolean => yard(layers.layer.nodes, ownId).parent?.visible ?? false;
    view.setCameraScale(0.45);
    expect(shown()).toBe(true);
    view.setCameraScale(0.44);
    expect(shown()).toBe(false);
    view.setCameraScale(1);
    expect(shown()).toBe(true);
    view.destroy();
  });

  it('hides the icon of a building the view does not give: nothing is guessed', () => {
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    const nodes = base.view.nodes.map((n) =>
      n.id === ownId ? { ...n, has_barracks: null, factory: false } : n,
    );
    view.update({ ...base, view: { ...base.view, nodes } }, UPGRADES);
    expect(icon(layers.layer.nodes, 'barracks').visible).toBe(false);
    expect(icon(layers.layer.nodes, 'factory').visible).toBe(false);
    view.destroy();
  });

  it('a captured city keeps the old icon over the new one until it fades', () => {
    setReducedMotion(false);
    const layers = createLayers();
    const view = new CityView(map, layers, 0, testSprites(), testSprites());
    const held = (owner: 0 | 1): SnapshotMsg => {
      const nodes = base.view.nodes.map((n) =>
        n.id === ownId ? { ...n, owner, has_barracks: true, factory: false } : n,
      );
      return { ...base, view: { ...base.view, nodes } };
    };
    view.update(held(1), UPGRADES);
    const ghosts = (): number =>
      yard(layers.layer.nodes, ownId).children.filter((c) => /^building-ghost/.test(c.label))
        .length;
    expect(ghosts()).toBe(0);
    view.update(held(0), UPGRADES);
    expect(ghosts()).toBe(1);
    expect((icon(layers.layer.nodes, 'barracks').children[0] as BakedSprite).spec?.key).toBe(
      buildingSpec('barracks', YOU, false).key,
    );
    view.advance(5000);
    expect(ghosts()).toBe(0);
    view.destroy();
  });
});

describe('CityView: the room of a name by the view alone (#1136)', () => {
  // The words of ui-style 86: names as they are drawn, whatever the pointer or a selection shows.
  it('is the box of the name as it is drawn, at rest and in a fight, near and far', () => {
    const relief = film('relief');
    const { buildings, provinceWarehouse } = renderRules(relief.rules);
    const base = relief.snapshot(2456);
    // The capital, a province and a city of the viewer, and the enemy's city of the film.
    const fights = new Set([0, 9, 10, 18]);
    const layers = createLayers();
    const view = new CityView(ridge, layers, 0, testSprites(), testSprites());
    view.setNames(() => 60);
    const lineUps = { busy: fights, inside: new Set<number>() };
    view.update(base, buildings, provinceWarehouse, undefined, lineUps);
    // The full places show their figure by themselves.
    const figures = new SignFade(ridge.nodes.length);
    figures.step((id) => view.fullPlaces.has(id), Infinity);
    view.showFigures(
      figures,
      ridge.nodes.map((n) => n.id),
    );
    expect(view.fullPlaces.size).toBeGreaterThan(0);
    let seen = 0;
    for (const zoom of [0.8, 1, 1.7]) {
      view.setCameraScale(zoom);
      for (const node of base.view.nodes) {
        const at = ridge.nodes[node.id];
        const drawn = view.nameBox(node.id);
        const fixed = view.fixedNameBox(node, zoom, fights.has(node.id), ownAt(base.view, node.id));
        if (at === undefined || drawn === null || fixed === null) {
          expect(fixed).toBe(drawn);
          continue;
        }
        if (node.building !== null || node.factory_build !== null) continue;
        seen++;
        expect(fixed.x0, String(node.id)).toBeCloseTo(drawn.x0 - at.x * zoom, 6);
        expect(fixed.x1, String(node.id)).toBeCloseTo(drawn.x1 - at.x * zoom, 6);
        expect(fixed.y0, String(node.id)).toBeCloseTo(drawn.y0 - at.y * zoom, 6);
        expect(fixed.y1, String(node.id)).toBeCloseTo(drawn.y1 - at.y * zoom, 6);
      }
    }
    expect(seen).toBeGreaterThan(60);
    view.destroy();
  });
});
