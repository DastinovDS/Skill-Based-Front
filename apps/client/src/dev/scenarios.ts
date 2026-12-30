/**
 * Scenes of the dev screen (CLI-04, #60): three fixtures from
 * `packages/protocol/fixtures/server/` (`snapshot`, `snapshot_fog`, `snapshot_clash`), each on
 * its map, frozen at the tick of the snapshot. The Playwright test (`visual/`) takes its reference
 * screenshots from them. The live `demo` scene is the dev server's match (CLI-06, #62).
 */
import {
  DEV_RULES,
  DEV_RULES_FLOW,
  DEV_RULES_GROUP,
  DEV_RULES_STANCES,
  DEV_RULES_V2,
} from '../hud/devFeed.ts';
import { BUNDLED_MAPS } from '../map/bundledMaps.ts';
import { interpolateFrame, type RenderFrame } from '../net/interpolate.ts';
import type {
  Detail,
  EdgeView,
  EnemyGroup,
  EventMsg,
  HalfView,
  NodeView,
  PlayerId,
  RulesetPublic,
  Seen,
  SnapshotMsg,
} from '../protocol.gen.ts';
import { renderRules } from '../render/renderRules.ts';
import type { RenderSource } from '../render/source.ts';
import type { ColourIds } from '../render/style.ts';
import { ARTERY_TICK, ARTERY_VIEW, arterySnapshot } from './arteryScene.ts';
import { badgesSnapshot } from './badgesScene.ts';
import {
  BUILD_PAY_VIEW,
  ECONOMY_VIEW,
  buildPayEvents,
  buildPaySnapshot,
  buildWorkSnapshot,
  economySnapshot,
} from './economyScene.ts';
import { FIGURES_VIEW, figuresSnapshot } from './figuresScene.ts';
import { SHOULDER_PINS, shoulderSnapshot } from './shoulderScene.ts';
import {
  GROUP_PLAN_PINS,
  GROUP_SELECT_PINS,
  GROUP_VIEW,
  groupOrderSnapshot,
  RALLY_STAY,
  rallyDueSnapshot,
  groupSelectSnapshot,
  type ScenePins,
} from './groupScene.ts';
import { ORDERS_VIEW, ordersSnapshot } from './ordersScene.ts';
import { PROGRESS_TICK, progressSnapshot } from './progressScene.ts';
import { recruitEvents, recruitSnapshot } from './recruitScene.ts';
import { PROVINCES_VIEW, provincesSnapshot } from './provincesScene.ts';
import { SIGNS_REACH_PINS, signsReachSnapshot, signsSnapshot } from './signsScene.ts';
import { FLOW_VIEW, flowSnapshot, stancesSnapshot } from './flowScene.ts';
import {
  FORTS_GEO_VIEW,
  FORTS_VIEW,
  fortsEvents,
  fortsGeoSnapshot,
  fortsSnapshot,
} from './fortsScene.ts';
import { crowdFilm, FilmSource, film, type Film, type FilmName, type FilmPlay } from './films.ts';
import { terrainSnapshot } from './terrainScene.ts';

/**
 * The stances fixture with CP in 0.5 CP quanta as in `mvp-7` (#900): `per_period` 50 and the CP
 * periods halved (economy 100, balance 50, war 40), the rest as the fixture.
 */
const STANCES_HALF_CP = {
  ...DEV_RULES_STANCES,
  cp: { ...DEV_RULES_STANCES.cp, per_period: 50 },
  stances: {
    ...DEV_RULES_STANCES.stances,
    cp_period_ticks: { economy: 100, balance: 50, war: 40 },
  },
};

const files = import.meta.glob<SnapshotMsg>(
  '../../../../packages/protocol/fixtures/server/snapshot*.json',
  { eager: true, import: 'default' },
);

function fixture(name: string): SnapshotMsg {
  const found = Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`));
  if (found === undefined) throw new Error(`fixture ${name}.json is missing`);
  return found[1];
}

type Where = { node: number } | { edge: number; point: number };

function place(where: Where) {
  return {
    node: 'node' in where ? where.node : null,
    edge: 'edge' in where ? where.edge : null,
    // The meeting point on an edge (DEC-24, C3): twice the position in thousandths from `a`.
    point: 'edge' in where ? where.point : null,
  };
}

/** A finished fight (DEC-24): `winner` `null`: both sides bounced. */
function fight(
  tick: number,
  where: Where,
  l0: number,
  l1: number,
  winner: 0 | 1 | null = 0,
  captured = false,
) {
  const event: EventMsg = {
    type: 'event',
    tick,
    kind: 'fight_ended',
    data: {
      fight: `dev-fight-${String(tick)}`,
      ...place(where),
      attacker: 'node' in where ? 0 : null,
      start: tick - 20,
      winner,
      captured,
      shots_0: 2,
      losses_0: l0,
      losses_1: l1,
    },
  };
  return event;
}

/**
 * One round of a fight (protocol 19: both sides in the event): own shots, and the enemy's as many
 * as it hit (its hits are the own losses), no bonus shots; the losses of both sides.
 */
function round(tick: number, where: Where, shots: number, l0: number, l1: number) {
  const event: EventMsg = {
    type: 'event',
    tick,
    kind: 'fight_round',
    data: {
      fight: `dev-fight-${String(tick)}`,
      ...place(where),
      shots_0: shots,
      shots_1: l0,
      virtual_0: 0,
      virtual_1: 0,
      losses_0: l0,
      losses_1: l1,
      spent_0: shots,
      spent_1: l0,
    },
  };
  return event;
}

/**
 * The `snapshot` fixture with two overcrowded own cities (ui-style 12): city 1 holds five units
 * where three fit and loses one in 1.8 s, city 0 holds six where five fit and is still in the
 * grace after a capture (3 s). Made here, not a fixture of the protocol: the numbers of the
 * countdown only need to be on screen.
 */
function overflowSnapshot(): SnapshotMsg {
  const base = fixture('snapshot');
  return {
    ...base,
    view: {
      ...base.view,
      nodes: base.view.nodes.map((n) =>
        n.id === 1 ? { ...n, attrition_in: 18 } : n.id === 0 ? { ...n, grace_left: 30 } : n,
      ),
      groups: base.view.groups.map((g) =>
        g.location.kind === 'node' && g.location.node === 1
          ? { ...g, units: 5, charged: 3 }
          : g.location.kind === 'node' && g.location.node === 0
            ? { ...g, units: 6, charged: 2 }
            : g,
      ),
    },
  };
}

/**
 * The `snapshot_clash` fixture with four fights going on at once (ui-style 9.9, 27): charged,
 * discharged and dead units on both sides, a round where both sides shot (one with a bonus shot),
 * one where only a side did, one without round data (an old replay), more than eight chips on a
 * side ("+N"), the stock of bonus shots of both sides.
 * Made here, not a fixture of the protocol.
 */
function fightsSnapshot(): SnapshotMsg {
  const base = fixture('snapshot_clash');
  const [road] = base.view.fights;
  if (road === undefined) throw new Error('the clash fixture lists a fight');
  // Each fight is in another moment of the effects of its last round (20 ticks a round, the hit
  // lands 6 ticks after it, 3 when two shots meet): the shots of the road just met, the city 0
  // is hit, the city 3 lost a unit, the city 1 is in the wind-up of its first round.
  const round = (
    tick: number,
    shots: [number, number],
    virtual: [number, number],
    losses: [number, number] = [0, 1],
  ) => ({
    tick,
    shots,
    virtual,
    spent: [shots[0] - virtual[0], shots[1] - virtual[1]] as [number, number],
    losses,
    burned: [0, 0] as [number, number],
  });
  return {
    ...base,
    tick: 400,
    view: {
      ...base.view,
      fights: [
        {
          ...road,
          start_tick: 330,
          next_round_tick: 416,
          last_round: round(396, [3, 2], [1, 0]),
        },
        {
          ...road,
          id: 'dev-fight-city-0',
          node: 0,
          edge: null,
          point: null,
          attacker: 1,
          groups: ['6f708192a3b4c5d6'],
          enemy_units: 11,
          enemy_charged: 9,
          losses: [1, 0],
          virtual_left: [1, 2],
          mute: [0, 0],
          start_tick: 330,
          next_round_tick: 413,
          last_round: round(393, [2, 0], [0, 0], [0, 0]),
        },
        {
          ...road,
          id: 'dev-fight-city-3',
          node: 3,
          edge: null,
          point: null,
          attacker: 1,
          // Own: four units and twelve, sixteen chips: eight and "+8".
          groups: ['1a2b3c4d5e6f7081', '2b3c4d5e6f708192'],
          enemy_units: 2,
          enemy_charged: 0,
          losses: [0, 2],
          virtual_left: [0, 0],
          mute: [0, 0],
          start_tick: 330,
          next_round_tick: 411,
          last_round: round(391, [0, 1], [0, 0], [1, 0]),
        },
        {
          ...road,
          id: 'dev-fight-city-1',
          node: 1,
          edge: null,
          point: null,
          attacker: 0,
          groups: ['3c4d5e6f708192a3'],
          enemy_units: 3,
          enemy_charged: 3,
          losses: [0, 0],
          virtual_left: [0, 1],
          mute: [0, 0],
          start_tick: 397,
          next_round_tick: 401,
          last_round: null,
        },
      ],
    },
  };
}

/** The `fight_round` events of the last rounds of the fights of the snapshot (a round is an event of its tick). */
function fightRoundEvents(snapshot: SnapshotMsg): EventMsg[] {
  return snapshot.view.fights.flatMap((fight) => {
    const last = fight.last_round;
    if (last === null) return [];
    const event: EventMsg = {
      type: 'event',
      tick: last.tick,
      kind: 'fight_round',
      data: {
        fight: fight.id,
        node: fight.node,
        edge: fight.edge,
        point: fight.point,
        shots_0: last.shots[0],
        shots_1: last.shots[1],
        virtual_0: last.virtual[0],
        virtual_1: last.virtual[1],
        spent_0: last.spent[0],
        spent_1: last.spent[1],
        losses_0: last.losses[0],
        losses_1: last.losses[1],
        burned_0: last.burned[0],
        burned_1: last.burned[1],
      },
    };
    return [event];
  });
}

/**
 * What DEC-21 and DEC-33 show about enemies (#359), on the `diamond` map at tick 600: a city seen
 * as a range («21+»), figures on road halves seen exactly, as a range and as presence, and the
 * memory of cities and halves in fog (a range, exact numbers, presence) with their ages. The
 * border point holds the memory ghosts of the halves. Made here, not a fixture of the protocol.
 */
function rangesSnapshot(): SnapshotMsg {
  const base = fixture('snapshot');
  const tick = 600;
  const seen = (
    ago: number,
    level: Seen['level'],
    modes: Seen['enemy_modes'],
    fields: Partial<Seen> = {},
  ): Seen => ({
    tick: tick - ago,
    level,
    enemy_modes: modes,
    enemy_units: null,
    enemy_charged: null,
    enemy_range: null,
    ...fields,
  });
  const nodes = base.view.nodes.map((node): NodeView => {
    if (node.id === 2) {
      // In fog: the last sighting, a range.
      return {
        ...node,
        detail: 'fog',
        seen: seen(210, 'range', ['attack'], { enemy_range: { low: 3, high: 5 } }),
      };
    }
    if (node.id === 3) {
      return {
        ...node,
        detail: 'range',
        seen: seen(0, 'range', ['attack'], { enemy_range: { low: 21, high: null } }),
      };
    }
    return {
      ...node,
      seen: seen(
        0,
        node.detail,
        [],
        node.detail === 'exact' ? { enemy_units: 0, enemy_charged: 0 } : {},
      ),
    };
  });
  const figure = (
    id: string,
    pos: number,
    toward_b: boolean,
    detail: EnemyGroup['detail'],
    fields: Partial<EnemyGroup> = {},
  ): EnemyGroup => ({
    id,
    pos,
    toward_b,
    detail,
    mode: 'attack',
    units: null,
    charged: null,
    units_range: null,
    ...fields,
  });
  const half = (detail: Detail, memory: Seen | null): HalfView => ({ detail, seen: memory });
  const edges = base.view.edges.map((edge): EdgeView => {
    switch (edge.id) {
      case 1:
        // 0-2: the half of the city 2 is in fog; its memory is exact numbers.
        return {
          ...edge,
          halves: [
            half('exact', seen(0, 'exact', [], { enemy_units: 0, enemy_charged: 0 })),
            half('fog', seen(450, 'exact', ['attack'], { enemy_units: 4, enemy_charged: 2 })),
          ],
          enemy_groups: [],
        };
      case 2:
        // 3-2: the half of 3 is seen as a range with a figure in it, the half of 2 is in fog.
        return {
          ...edge,
          halves: [
            half('range', seen(0, 'range', ['attack'], { enemy_range: { low: 6, high: 10 } })),
            half('fog', seen(120, 'presence', ['attack'])),
          ],
          enemy_groups: [
            figure('r1', 350, false, 'range', { units_range: { low: 6, high: 10 } }),
            // Just out of the haze, near the border point: it is half dissolved (EF2, #354).
            figure('r3', 470, true, 'range', { units_range: { low: 1, high: 2 } }),
          ],
        };
      case 3:
        // 3-1: both halves seen, an exact figure going to 3 and a range one going to 1.
        return {
          ...edge,
          halves: [
            half('range', seen(0, 'range', ['attack'], { enemy_range: { low: 1, high: 2 } })),
            half('exact', seen(0, 'exact', ['attack'], { enemy_units: 4, enemy_charged: 3 })),
          ],
          enemy_groups: [
            figure('e1', 750, false, 'exact', { units: 4, charged: 3 }),
            figure('r2', 250, true, 'range', { units_range: { low: 1, high: 2 } }),
          ],
        };
      default:
        return { ...edge, enemy_groups: [] };
    }
  });
  return {
    ...base,
    tick,
    view: { ...base.view, nodes, edges, packets: [], fights: [] },
  };
}

/**
 * The `snapshot_fog` fixture with an own group marching along the road 2-1 into the hidden city 2
 * (#419, DEC-10): the group sees its own road, so the half of the road that lies in the hidden cell
 * is `presence` and an enemy figure on it is seen too (no numbers); the city 2 stays in fog. The
 * group and the figure have to be drawn over the veil, not dimmed by it. Made here, not a fixture of
 * the protocol.
 */
function fogRoadSnapshot(): SnapshotMsg {
  const base = fixture('snapshot_fog');
  const sighting = (level: Detail): Seen => ({
    tick: base.tick,
    level,
    enemy_modes: level === 'presence' ? ['attack'] : [],
    enemy_units: null,
    enemy_charged: null,
    enemy_range: null,
  });
  const edges = base.view.edges.map((edge): EdgeView => {
    if (edge.id !== 1) return edge;
    return {
      ...edge,
      detail: 'presence',
      halves: [
        { detail: 'presence', seen: sighting('presence') },
        { detail: 'presence', seen: sighting('presence') },
      ],
      // Near the city 2 (the end `a`), going to it.
      enemy_groups: [
        {
          id: 'e0f1a2b3c4d5e6f7',
          pos: 300,
          toward_b: false,
          detail: 'presence',
          mode: 'attack',
          units: null,
          charged: null,
          units_range: null,
        },
      ],
    };
  });
  return {
    ...base,
    view: {
      ...base.view,
      edges,
      groups: [
        ...base.view.groups,
        {
          id: '0f1e2d3c4b5a6978',
          units: 2,
          charged: 1,
          mode: 'attack',
          // A quarter of the road short of the hidden city, in the veil of its cell.
          location: { kind: 'edge', edge: 1, from_node: 1, progress: 750 },
          order: null,
        },
      ],
    },
  };
}

/** A real map with a baked background, by name (the scenes `artery` and `provinces`). */
function bundledMap(name: string) {
  const map = BUNDLED_MAPS.find((m) => m.meta.name === name);
  if (map === undefined) throw new Error(`the map ${name} is not bundled`);
  return map;
}

export interface FixtureScene {
  id: string;
  /** `meta.name` of the map the snapshot was written for. */
  map: string;
  snapshot: SnapshotMsg;
  events: readonly EventMsg[];
  /** The part of the map (world units) the camera looks at; without it the whole map is shown. */
  view?: { x: number; y: number; width: number; height: number };
  /** The city development of DEC-26 is on (the barracks marks are drawn); off when absent. */
  cityUpgrades?: boolean;
  /** The rules of the scene, for the HUD and the menus; `DEV_RULES` when absent. */
  rules?: RulesetPublic;
  /** The selection, the pointer and the keys the scene holds (the group order, DEC-48). */
  pins?: ScenePins;
  /** The colours of the players by id (DEC-49); without them today's look (own Lapis, enemy Minium). */
  colours?: ColourIds;
  /** The match the scene is a tick of (#1077): it is played up to that tick, then it stands. */
  film?: () => Film;
}

/** A scene that plays the film `name` up to `tick` and stands there (`?at=`). */
function filmScene(
  id: string,
  name: FilmName,
  tick: number,
  view: FixtureScene['view'],
  map = 'ridge',
): FixtureScene {
  return {
    id,
    map,
    ...(view === undefined ? {} : { view }),
    cityUpgrades: true,
    film: () => film(name),
    get rules() {
      return film(name).rules;
    },
    get snapshot() {
      return film(name).snapshot(tick);
    },
    get events() {
      return film(name).events.filter((e) => e.tick <= tick);
    },
  };
}

/** The worst case of the frame time (`mise run perf`): twelve fights of twelve units a side at once. */
let crowd: Film | null = null;
const crowded = (): Film => (crowd ??= crowdFilm(bundledMap('artery'), DEV_RULES));
const CROWD_TICK = ARTERY_TICK + 27;

/** The window of a film round (x, y): at zoom 1.7 as the mockup shows it near. */
const near = (x: number, y: number, k = 1) => ({
  x: x - 376 * k,
  y: y - 212 * k,
  width: 752 * k,
  height: 424 * k,
});

/** The window of 1216 x 688 world units round (x, y): zoom 1 on a screen of 1280 x 800. */
const wide = (x: number, y: number) => ({ x: x - 608, y: y - 344, width: 1216, height: 688 });

/** The line-ups of a fight (#1077, ui-style 84 to 86): real fights, tick by tick (`films.ts`). */
const FILM_SCENES: readonly FixtureScene[] = [
  // An exchange on the plains: both have shot, their helmets are spent.
  filmScene('fight_plains', 'plains', 2457, near(850, 900)),
  // A planned attack: a bonus shot leaves its helmet full.
  filmScene('fight_planned', 'planned', 2449, near(720, 330)),
  // Two groups against one city, the second in as a reinforcement.
  filmScene('fight_two', 'two', 2560, near(840, 880)),
  // The own capital with ten units: more than one rank.
  filmScene('fight_capital', 'capital', 2517, near(200, 560)),
  // A meeting on a road and a fight in a province.
  filmScene('fight_road', 'road', 2434, near(590, 710)),
  // Three fights close together, near and from far out.
  filmScene('fight_front', 'front', 2457, near(740, 350, 1.25)),
  filmScene('fight_far', 'front', 2457, undefined),
  // The ends: the survivors under one helmet, a city held, a bounce, no charge to capture.
  filmScene('fight_won', 'plains', 2508, near(850, 900)),
  filmScene('fight_held', 'held', 2512, near(510, 870)),
  filmScene('fight_bounce', 'bounce', 2512, near(700, 1010)),
  filmScene('fight_unpaid', 'unpaid', 2500, near(580, 250)),
  // The fallen (#1110): of both sides at a city, on a road beside a province, of three fights from far
  // out, and of an own attack whose place has gone back into the fog.
  filmScene('fallen_city', 'both', 2630, near(690, 212)),
  filmScene('fallen_road', 'road', 2521, near(590, 710)),
  filmScene('fallen_far', 'front', 2555, undefined),
  filmScene('fallen_fog', 'beaten', 2550, near(700, 380)),
  // Who comes up to a fight waits at the line until it has joined: an own group up the road of the
  // attack and an enemy one out of its city, and both sides of a meeting on a road.
  filmScene('relief_city', 'relief', 2456, near(760, 960)),
  filmScene('relief_road', 'column', 2450, near(520, 606)),
  // The recruit stack (#1084, ui-style 87): one unit, three queued, no room, a rally point, a factory built
  // beside it, the capital, a road where the stack would stand, many at once near and from far out; a
  // city that holds, one that is lost, an attack over the side of the stack.
  filmScene('recruit_one', 'recruit_quiet', 2424, near(660, 1000)),
  filmScene('recruit_three', 'recruit_quiet', 2428, near(816, 900)),
  filmScene('recruit_full', 'recruit_quiet', 2560, near(467, 880)),
  filmScene('recruit_rally', 'recruit_rally', 2584, near(500, 598)),
  filmScene('recruit_build', 'recruit_quiet', 2604, near(770, 340)),
  filmScene('recruit_capital', 'recruit_quiet', 2615, near(180, 577)),
  filmScene('recruit_road', 'recruit_quiet', 2616, near(1000, 600)),
  filmScene('recruit_many', 'recruit_quiet', 2716, near(740, 960, 1.4)),
  filmScene('recruit_far', 'recruit_quiet', 2716, undefined),
  filmScene('recruit_fight', 'recruit_held', 2478, near(800, 380)),
  filmScene('recruit_lost', 'recruit_lost', 2474, near(640, 214)),
  filmScene('recruit_side', 'recruit_side', 2442, near(790, 880)),
  // The signs of cities out of view (#1100, ui-style 94), the moments of the mockup: every side at once, two
  // cities close together, a fight beside a plan, many on one side.
  filmScene('edge_war', 'edge_war', 2612, wide(900, 600)),
  filmScene('edge_near', 'edge_flood', 2620, wide(980, 640)),
  filmScene('edge_beside', 'edge_war', 2570, wide(300, 700)),
  filmScene('edge_many', 'edge_flood', 2620, wide(700, 500)),
  // The own capital in danger (#1089, ui-style 89 and 92): a planned order at it, the fight, the fight with the
  // capital out of view and from far out; the enemy on two sides, with forts and a full queue; a fight on its road.
  filmScene('capital_coming', 'capital_story', 2470, near(330, 560, 1.4)),
  filmScene('capital_fight', 'capital_story', 2590, near(330, 560, 1.4)),
  filmScene('capital_edge', 'capital_story', 2590, near(1010, 560, 1.4)),
  filmScene('capital_far', 'capital_story', 2590, undefined),
  filmScene('capital_busy', 'capital_busy', 2480, near(330, 560, 1.4)),
  filmScene('capital_road', 'capital_road', 2500, near(330, 560, 1.4)),
  // The band with the signs of three cities on the same side (#1100).
  filmScene('capital_signs', 'edge_war', 2580, wide(1500, 610)),
  // On their way home after a bounce (#1160, ui-style 98.3): an enemy group near, two own ones, a short road,
  // all of them from far out, and both ways of the longest road of the pool maps.
  filmScene('bounce_near', 'bounce_ways', 2432, near(810, 960)),
  filmScene('bounce_ways', 'bounce_ways', 2432, wide(840, 560)),
  filmScene('bounce_short', 'bounce_longest', 2432, wide(918, 640), 'highway'),
  filmScene('bounce_far', 'bounce_ways', 2456, undefined),
  filmScene('bounce_longest', 'bounce_longest', 2470, undefined, 'highway'),
  {
    id: 'fights_many',
    map: 'artery',
    // All of the fights, near enough for one helmet a unit.
    view: { x: 60, y: 170, width: 1040, height: 690 },
    film: crowded,
    get snapshot() {
      return crowded().snapshot(CROWD_TICK);
    },
    get events() {
      return crowded().events.filter((e) => e.tick <= CROWD_TICK);
    },
  },
];

export const FIXTURE_SCENES: readonly FixtureScene[] = [
  {
    // The real map with its baked background (#344): the scene to judge the map style by.
    id: 'artery',
    map: 'artery',
    snapshot: arterySnapshot(bundledMap('artery')),
    // The last round of the fight in the city 4 (its shots in the air), 12 ticks ago.
    events: [round(ARTERY_TICK - 12, { node: 4 }, 2, 0, 1)],
    view: ARTERY_VIEW,
    // The own capital and the enemy city 5 next door show the barracks (DEC-31).
    cityUpgrades: true,
  },
  {
    // The artery moment with the chevron badges (#791): terrain marks on the map, badges on chips.
    id: 'badges',
    map: 'artery',
    snapshot: badgesSnapshot(bundledMap('artery')),
    events: [],
    view: ARTERY_VIEW,
    cityUpgrades: true,
  },
  {
    // The shield of the chevrons (#1107; #956) with a group of 4+ in small cities:
    // the laurel, the corner ticks of the selected groups and the number of units beside them.
    id: 'shoulder',
    map: 'artery',
    snapshot: shoulderSnapshot(bundledMap('artery')),
    events: [],
    view: ARTERY_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
    pins: SHOULDER_PINS,
  },
  {
    // The same moment on the whole map: the far zoom, where a token keeps its minimum size.
    id: 'shoulder_far',
    map: 'artery',
    snapshot: shoulderSnapshot(bundledMap('artery')),
    events: [],
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
    pins: SHOULDER_PINS,
  },
  {
    // The artery moment with enemy figures on roads in every level, and half memory (#354).
    id: 'figures',
    map: 'artery',
    snapshot: figuresSnapshot(bundledMap('artery')),
    events: [],
    view: FIGURES_VIEW,
    cityUpgrades: true,
  },
  {
    // The artery moment with queues and builds in every state at the own cities (#439).
    id: 'progress',
    map: 'artery',
    snapshot: progressSnapshot(bundledMap('artery')),
    events: [round(PROGRESS_TICK - 12, { node: 4 }, 2, 0, 1)],
    view: ARTERY_VIEW,
    cityUpgrades: true,
  },
  {
    // Recruiting (#1084): queues with and without a factory, a factory being built, the capital, a
    // rally point, a unit on its way into its city, no room, a fight on a road next to a recruiting city.
    id: 'recruit',
    map: 'artery',
    snapshot: recruitSnapshot(bundledMap('artery')),
    events: recruitEvents(),
    view: { x: 90, y: 150, width: 640, height: 650 },
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
  },
  {
    // Planned orders of both sides in every state: ODb "Low relief" (#519).
    id: 'orders',
    map: 'artery',
    snapshot: ordersSnapshot(bundledMap('artery')),
    events: [],
    view: ORDERS_VIEW,
    cityUpgrades: true,
  },
  {
    // DEC-48 (#896): three groups selected together, a box being dragged, the order to Archway
    // previewed with its seal and price (A1, A2, A3, B1).
    id: 'group_select',
    map: 'artery',
    snapshot: groupSelectSnapshot(bundledMap('artery')),
    events: [],
    view: GROUP_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
    pins: GROUP_SELECT_PINS,
  },
  {
    // DEC-48: the same with E held, the same routes and the bonus counter (#1004).
    id: 'group_plan',
    map: 'artery',
    snapshot: groupSelectSnapshot(bundledMap('artery')),
    events: [],
    view: GROUP_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
    pins: GROUP_PLAN_PINS,
  },
  {
    // DEC-48: a timed attack on Archway, two members waiting (C3), the seal (B1); Stonegate's rally point (E3).
    id: 'group_order',
    map: 'artery',
    snapshot: groupOrderSnapshot(bundledMap('artery')),
    events: [],
    view: GROUP_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
  },
  {
    // #930: walks to the rally point due (the earmarks, the fuse, the mark of a walk the CP do
    // not pay), a recruit that stayed home for want of CP, and the ruled VP rail.
    id: 'rally_due',
    map: 'artery',
    snapshot: rallyDueSnapshot(bundledMap('artery')),
    events: [RALLY_STAY],
    view: GROUP_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
  },
  {
    // The artery moment for the terrain map mode (T, `keys` in visual/scenes.ts): patterns and sight signs (#429).
    id: 'terrain',
    map: 'artery',
    snapshot: terrainSnapshot(bundledMap('artery')),
    events: [],
    view: ARTERY_VIEW,
    cityUpgrades: true,
  },
  {
    // DEC-41, #649: factories, builds that wait for charges, a gathering plan.
    id: 'economy',
    map: 'artery',
    snapshot: economySnapshot(bundledMap('artery')),
    events: [],
    view: ECONOMY_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_V2,
  },
  {
    // The payment of two builds in motion (#872), close up: Forkway's factory takes charges (one pops
    // over its roof, one flies from the warehouse, one from the group), Watchhouse's barracks is
    // paid in full and its lozenges run into the building.
    id: 'build_pay',
    map: 'artery',
    snapshot: buildPaySnapshot(bundledMap('artery')),
    events: buildPayEvents(),
    view: BUILD_PAY_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_V2,
  },
  {
    // Builds at work (#1078): the hammer at Forkway's factory and Watchhouse's barracks, the other
    // building of each city waiting for its charges.
    id: 'build_work',
    map: 'artery',
    snapshot: buildWorkSnapshot(bundledMap('artery')),
    events: [],
    view: BUILD_PAY_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_V2,
  },
  {
    // The supply flow (DEC-43, #705), the shift at the front: the battle mode
    // (alerts only: the starving marks; no level fill, no chevrons, #728).
    id: 'flow',
    map: 'artery',
    snapshot: flowSnapshot(bundledMap('artery')),
    events: [],
    view: FLOW_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_FLOW,
  },
  {
    // Stances (DEC-44, #772): the map of `flow`, the
    // stance chip and the two progress bars in the top bar.
    id: 'stances',
    map: 'artery',
    snapshot: stancesSnapshot(bundledMap('artery')),
    events: [],
    view: FLOW_VIEW,
    cityUpgrades: true,
    rules: STANCES_HALF_CP,
  },
  {
    // Road fortifications (DEC-43, item D; #707): an own line built with the
    // enemy's on the other side of the same border, one being built (55%), one with a neutral city
    // across, an enemy line being built (known to exist only).
    id: 'forts',
    map: 'artery',
    snapshot: fortsSnapshot(bundledMap('artery')),
    events: [],
    view: FORTS_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_FLOW,
  },
  {
    // The same on a pool map whose areas come from a geography (curved borders, provinces): `crossroads`.
    id: 'forts_geo',
    map: 'crossroads',
    snapshot: fortsGeoSnapshot(bundledMap('crossroads')),
    events: [],
    view: FORTS_GEO_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_FLOW,
  },
  {
    // A toll in the air, 0.1 s after it was taken (the beam is still in the air): an own group pays at the enemy line (road 4-5) and an
    // own line collects from an enemy group (road 7-8), the beam of K6.
    id: 'forts_toll',
    map: 'artery',
    snapshot: fortsSnapshot(bundledMap('artery')),
    events: fortsEvents(1),
    view: FORTS_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_FLOW,
  },
  {
    // The real map in the players' colours (DEC-49): the own Glacier against the opponent's Madder,
    // the territory, the roads, the pieces and the fight of both.
    id: 'artery_colours',
    map: 'artery',
    snapshot: arterySnapshot(bundledMap('artery')),
    events: [round(ARTERY_TICK - 12, { node: 4 }, 2, 0, 1)],
    view: ARTERY_VIEW,
    cityUpgrades: true,
    colours: ['glacier', 'madder'],
  },
  {
    // A pool map (DEC-27) with its provinces: pale dots, no warehouse, no VP (#348).
    id: 'provinces',
    map: 'crossroads',
    snapshot: provincesSnapshot(bundledMap('crossroads')),
    events: [],
    view: PROVINCES_VIEW,
    cityUpgrades: true,
  },
  {
    // What stands round a place, in every state (#1107): full, too many units, hunger, the safe seconds.
    id: 'signs',
    map: 'crossroads',
    snapshot: signsSnapshot(bundledMap('crossroads')),
    events: [],
    view: PROVINCES_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
  },
  {
    // The figures of the room where two selected groups can go (#1107).
    id: 'signs_reach',
    map: 'crossroads',
    snapshot: signsReachSnapshot(bundledMap('crossroads')),
    events: [],
    view: PROVINCES_VIEW,
    cityUpgrades: true,
    rules: DEV_RULES_GROUP,
    pins: SIGNS_REACH_PINS,
  },
  {
    id: 'snapshot',
    map: 'diamond',
    snapshot: fixture('snapshot'),
    events: [fight(118, { edge: 3, point: 1200 }, 1, 2)],
    // The enemy capital 3 is next to the own city 0: its barracks are seen (DEC-31).
    cityUpgrades: true,
  },
  { id: 'overflow', map: 'diamond', snapshot: overflowSnapshot(), events: [] },
  { id: 'ranges', map: 'diamond', snapshot: rangesSnapshot(), events: [] },
  { id: 'snapshot_fog', map: 'line3', snapshot: fixture('snapshot_fog'), events: [] },
  // An own group and an enemy figure on a road into a hidden city: not dimmed by the veil (#419).
  { id: 'fog_road', map: 'line3', snapshot: fogRoadSnapshot(), events: [] },
  {
    id: 'fights',
    map: 'siege',
    snapshot: fightsSnapshot(),
    events: fightRoundEvents(fightsSnapshot()),
  },
  // The fights in the players' colours (DEC-49): the own Shell against the opponent's Violet.
  {
    id: 'fights_colours',
    map: 'siege',
    snapshot: fightsSnapshot(),
    events: fightRoundEvents(fightsSnapshot()),
    colours: ['shell', 'violet'],
  },
  ...FILM_SCENES,
  {
    id: 'snapshot_clash',
    map: 'siege',
    snapshot: fixture('snapshot_clash'),
    events: [
      // A fight going on over the road 5 (the fixture lists it): a round just fired, its shots in
      // the air; a held city, a captured one and a pair of groups that both bounced, ended.
      round(398, { edge: 5, point: 1250 }, 2, 1, 1),
      fight(397, { node: 0 }, 1, 2, 0),
      fight(395, { node: 1 }, 2, 1, 1, true),
      fight(394, { edge: 1, point: 1000 }, 1, 1, null),
    ],
  },
];

/**
 * A capture under way on a frozen scene (#819, `?flood=<ms>,<node>:<owner before>,...`): the nodes
 * had the owner before (`0`, `1` or `n` for nobody) and the scene's owner now, and the flood is `ms`
 * old. The frames of `mise run shots` (`capture-*.png`) are taken this way.
 */
export interface FloodPin {
  readonly ms: number;
  readonly nodes: readonly { readonly node: number; readonly from: PlayerId | null }[];
}

/** `?flood=` read; `null` when absent or malformed. */
export function parseFlood(value: string | null): FloodPin | null {
  if (value === null) return null;
  const [msText, ...parts] = value.split(',');
  const ms = Number(msText);
  if (!Number.isFinite(ms) || ms < 0 || parts.length === 0) return null;
  const nodes: { node: number; from: PlayerId | null }[] = [];
  for (const part of parts) {
    const [nodeText, fromText] = part.split(':');
    const node = Number(nodeText);
    if (!Number.isInteger(node) || node < 0) return null;
    if (fromText === '0' || fromText === '1')
      nodes.push({ node, from: Number(fromText) as PlayerId });
    else if (fromText === 'n') nodes.push({ node, from: null });
    else return null;
  }
  return { ms, nodes };
}

/** The owners of the scene before the capture of `flood`. */
function floodOwners(snapshot: SnapshotMsg, flood: FloodPin): (PlayerId | null)[] {
  const owners = snapshot.view.nodes.map((node) => node.owner);
  for (const { node, from } of flood.nodes) if (node < owners.length) owners[node] = from;
  return owners;
}

/** The `node_captured` events of `flood`, at the tick of the scene. */
function floodEvents(scene: FixtureScene, flood: FloodPin): EventMsg[] {
  return flood.nodes.flatMap(({ node }) => {
    const owner = scene.snapshot.view.nodes[node]?.owner;
    return owner === 0 || owner === 1
      ? [
          {
            type: 'event' as const,
            tick: scene.snapshot.tick,
            kind: 'node_captured',
            data: { node, player: owner },
          },
        ]
      : [];
  });
}

/** The scene that is not a fixture: a live match against the dev server (`dev/devServer.ts`). */
export const DEMO_SCENE = 'demo';

/**
 * A frozen scene: the snapshot at its own tick, no animation, so screenshots are stable. `at` freezes the
 * rendering at another tick (`?at=397.5`; fractional too): the fights are functions of the
 * render tick, so a round can be looked at frame by frame (`mise run shots`).
 */
/** The source of a scene: its film played up to its tick (`play`: and on from there), or its one snapshot. */
export function sceneSource(
  scene: FixtureScene,
  at?: number,
  flood?: FloodPin,
  play?: FilmPlay,
  beat?: number,
): RenderSource {
  return scene.film === undefined
    ? frozenSource(scene, at, flood)
    : new FilmSource(scene.film(), at ?? scene.snapshot.tick, play, undefined, beat);
}

export function frozenSource(scene: FixtureScene, at?: number, flood?: FloodPin): RenderSource {
  // A capture under way (#819) is seen `flood.ms` after it, its event as old.
  const floodAt =
    flood === undefined ? undefined : scene.snapshot.tick + (flood.ms * DEV_RULES.tick_hz) / 1000;
  const tick = at ?? floodAt;
  // `interpolateFrame` holds the tick inside the snapshot: a later render tick is the snapshot taken then.
  const snapshot = tick === undefined ? scene.snapshot : { ...scene.snapshot, tick };
  const frame: RenderFrame = interpolateFrame(snapshot, null, snapshot.tick);
  const rules = renderRules(scene.rules ?? DEV_RULES);
  const events =
    flood === undefined ? scene.events : [...scene.events, ...floodEvents(scene, flood)];
  return {
    frame: () => frame,
    events: () => events,
    ...(flood === undefined
      ? {}
      : { floodFrom: floodOwners(scene.snapshot, flood), floodHoldMs: flood.ms }),
    // The numbers of the scene's ruleset (ARC-C02); the city development only where the scene has it.
    rules: scene.cityUpgrades === true ? rules : { ...rules, buildings: null },
  };
}
