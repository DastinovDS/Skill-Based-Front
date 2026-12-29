/**
 * HUD data (CLI-08, #64): what the panels show, computed from one snapshot. Pure functions, no
 * Svelte and no PixiJS; `HudState` (hudState.svelte.ts) calls them once per snapshot (10 Hz), never
 * per frame (AGENTS.md 7.2). Everything here is language-free: components turn it into text with
 * `t()`.
 */
import type {
  BuildKind,
  Detail,
  GroupView,
  MapFile,
  Mode,
  NodeView,
  PlayerId,
  RulesetPublic,
  Seen,
  SnapshotMsg,
  Stance,
  Terrain,
} from '../protocol.gen.ts';

import { rallyDues, type DueWalk, type PendingWalk } from './rallyDue.ts';
import {
  stanceProgress,
  supplyRail,
  vpCountdown,
  type StanceProgress,
  type SupplyRail,
  type VpCountdown,
} from './topBar.ts';

/** What the player picked to look at: one own group or one node. */
export type Selection =
  { readonly kind: 'group'; readonly id: string } | { readonly kind: 'node'; readonly id: number };

/** What the pointer rests on for the charge tip: a group (by id), the groups of a city, nothing. */
export type HoverTarget = string | { readonly node: number } | null;

/** Fixed for the whole match: the ruleset from `welcome` and the map. */
export interface HudContext {
  readonly me: PlayerId;
  /** Nicks by player id (`welcome.nicks`). */
  readonly nicks: readonly [string, string];
  readonly rules: RulesetPublic;
  readonly map: MapFile;
}

interface CpInfo {
  /** Hundredths of CP, as in the protocol. */
  readonly value: number;
  readonly cap: number;
  /** Hundredths of CP per second at the ruleset's regeneration. */
  readonly regenPerSecond: number;
  /** One quantum of `cp.per_period`, hundredths (`mvp-7`: 50, half a CP): the "next" ruling spans it. */
  readonly quantum: number;
}

export interface GroupInfo {
  readonly id: string;
  readonly units: number;
  readonly charged: number;
  readonly mode: Mode;
  /** The node the group stands in, `null` while it is on an edge. */
  readonly node: number | null;
  /** Capacity of that node. */
  readonly capacity: number | null;
  /** `progress` in thousandths, for a group on an edge. */
  readonly progress: number | null;
  readonly destination: number | null;
  readonly planned: boolean;
  /**
   * The bonus of the planned order of the group, the server's number (`OrderView.bonus`, DEC-29):
   * a forecast while the group stands in its city, 0 without a planned order.
   */
  readonly plannedBonus: number;
  /**
   * Economy v2 (DEC-41, item 10): the planned order waits in its node and gathers its bonus; the
   * server's numbers. `null` without a gathering plan.
   */
  readonly gathering: GatheringInfo | null;
}

/** A gathering planned order (economy v2): the bonus so far, the one asked for, the next charge. */
interface GatheringInfo {
  readonly bonus: number;
  /** The requested bonus (`OrderView.plan`). */
  readonly plan: number;
  /** Ticks until the next charge is due (`next_charge_tick`); `null`: not known. */
  readonly nextIn: number | null;
}

type Ownership = 'mine' | 'enemy' | 'neutral';

export interface NodeInfo {
  readonly id: number;
  readonly owner: Ownership;
  readonly terrain: Terrain;
  readonly vp: number;
  readonly capital: boolean;
  /** Fixed by the node kind (DEC-22): public and exact. */
  readonly capacity: number;
  readonly detail: Detail;
  /** Charges in the warehouse, `null` unless the node is seen exactly. */
  readonly warehouse: number | null;
  /** Own units and charges standing here. */
  readonly mine: { readonly units: number; readonly charged: number };
  readonly enemy: EnemyInfo | null;
  /** Own city over its capacity: ticks until the next unit dies; `null` otherwise. */
  readonly attritionIn: number | null;
  /** Own city over its capacity right after a capture: ticks the grace still lasts. */
  readonly graceLeft: number | null;
  /** The recruit queue of an own city (DEC-25): units queued; `null` for the rest. */
  readonly recruitQueue: number | null;
  /** Own city: no unit fits, `Recruit` would be refused (the server's word, #1106); `null` for the rest. */
  readonly recruitFull: boolean | null;
  /** Own city: it may recruit (DEC-26: the barracks with `city_upgrades`); `null` for the rest. */
  readonly hasBarracks: boolean | null;
  /** Own city: the charges its warehouse holds at most (the capacity of the node); `null` for the rest. */
  readonly warehouseCap: number | null;
  /** Own city: its current build of any kind and the whole seconds left; `null` without one. */
  readonly building: BuildingInfo | null;
  /**
   * Economy v2 (DEC-41, item 2): an own city is a factory; an enemy city next to an own node: a built
   * factory (DEC-31). `null` elsewhere.
   */
  readonly factory: boolean | null;
  /** Own node: the factory being built there (economy v2); `null` without one. */
  readonly factoryBuild: SiteInfo | null;
  /** Own city: the node its new units walk to (DEC-48, item H, `NodeView.rally_point`); `null` without one. */
  readonly rallyPoint: number | null;
}

/** The figure of an own place: its units over its room, amber (`over`) with units too many. */
export interface PlaceFigure {
  readonly text: string;
  readonly over: boolean;
}

/** The figure at the foot of an own place ("5/8", ui-style 93). */
export function placeFigure({ mine, capacity }: NodeInfo): PlaceFigure {
  return { text: `${String(mine.units)}/${String(capacity)}`, over: mine.units > capacity };
}

/** The current build of an own city (`NodeView.building`, DEC-26). */
interface BuildingInfo {
  readonly kind: BuildKind;
  /** `null` while the build still waits for its payment in charges (economy v2, DEC-41, item 7). */
  readonly secondsLeft: number | null;
  /** Economy v2: charges the build still takes (the progressive payment). */
  readonly owed: number;
}

/** A factory being built (`NodeView.factory_build`). */
interface SiteInfo {
  /** `null` while charges are still owed: the build time starts at the full payment. */
  readonly secondsLeft: number | null;
  readonly owed: number;
}

/** Own factories against `ruleset_public.factory.max` (#762). */
interface FactoryCount {
  readonly count: number;
  readonly max: number;
}

/**
 * The own factories for `factory.max` (DEC-41, item 2): the own factory cities and the factory
 * builds under way, read from the own view (`NodeView.factory`, `factory_build`).
 */
function factoryCount(
  rules: RulesetPublic,
  nodes: readonly NodeView[],
  me: PlayerId,
): FactoryCount | null {
  let count = 0;
  for (const node of nodes) {
    if (node.owner !== me) continue;
    if (node.factory === true) count += 1;
    if (node.factory_build !== null) count += 1;
  }
  return { count, max: rules.factory.max };
}

/**
 * The own factories that work now (DEC-47, #891): own nodes with `NodeView.factory`, the capital
 * and the built or captured ones, not the builds under way. The view shows them, the client only
 * counts.
 */
function workingFactoryCount(nodes: readonly NodeView[], me: PlayerId): number {
  let count = 0;
  for (const node of nodes) {
    if (node.owner === me && node.factory === true) count += 1;
  }
  return count;
}

interface EnemyInfo {
  readonly modes: readonly Mode[];
  /** Totals, `null` unless seen exactly. */
  readonly units: number | null;
  readonly charged: number | null;
  readonly seenTick: number;
  /** The sighting is older than the node's current detail (fog memory). */
  readonly stale: boolean;
}

/** An own group in short (which groups stand together, for merging). */
export interface GroupChoice {
  readonly id: string;
  readonly units: number;
  readonly charged: number;
  readonly mode: Mode;
  /** The node the group stands in, `null` on a road. */
  readonly node: number | null;
  /** The group has a planned order: the server refuses to merge it until it departs (#212). */
  readonly planned: boolean;
}

interface NodeChoice {
  readonly id: number;
  readonly owner: Ownership;
  /** Warehouse charges where the view has them (own nodes and nodes seen exactly). */
  readonly warehouse: number | null;
  /** Warehouse capacity of an own city (DEC-26); `null` where the view does not give it. */
  readonly warehouseCap: number | null;
  /** An own factory. */
  readonly factory?: boolean;
}

/** A road: its ends and the ends that have a fortification. */
interface RoadInfo {
  readonly id: number;
  /** The two end nodes (from the map). */
  readonly a: number;
  readonly b: number;
  /**
   * The ends of this road that have a fortification (`EdgeView.forts`, DEC-43, item D) the player
   * knows of: own ones always, an enemy one while the server shows it.
   */
  readonly fortNodes: readonly number[];
}

/** A walk to a rally point the server charged (`rally_walk_paid`, own only, #934). */
export interface WalkPaid {
  /** Order of arrival: a new one starts the flight of its CP mark into the gauge. */
  readonly seq: number;
  /** The city it left and its rally point. */
  readonly node: number;
  readonly target: number | null;
}

/** The rally walks of the CP gauge (#930, W10). */
interface RallyInfo {
  /** The price of one walk, hundredths (`recruit.rally_cost`); 0 without rally points. */
  readonly cost: number;
  /** The walks due, the nearest first. */
  readonly dues: readonly DueWalk[];
  /** The latest charged walks, oldest first. */
  readonly paid: readonly WalkPaid[];
  /** Whole seconds to the nearest walk (at least 1); `null` without one. */
  readonly nextSeconds: number | null;
}

/** A VP credit as its `vp_awarded` events carried it (#930, P1: the roll). */
export interface VpCredit {
  /** Order of arrival: a new one rolls the totals. */
  readonly seq: number;
  readonly tick: number;
  readonly mine: number;
  readonly enemy: number;
}

/** A charge an own factory made (`charges_produced`, #1067): the moment the supply rail shows. */
export interface ChargeMade {
  /** Order of arrival: a new one plays the moment again. */
  readonly seq: number;
  readonly tick: number;
}

/** The charges of the own factories as the HUD keeps them from the events and snapshots (#1067). */
export interface SupplyBeats {
  /** The capital's period ran out this many times while the bar was up: a new one is a new fill. */
  readonly cycle: number;
  /** The latest charge of the own capital, `null` before the first. */
  readonly capital: ChargeMade | null;
  /** The latest charge of any other own factory (DEC-47), `null` before the first. */
  readonly factory: ChargeMade | null;
}

/** The supply rail under the stance chip (#1067): the way to the capital's charge and its moments. */
export interface SupplyInfo extends SupplyRail, SupplyBeats {}

/** What the server says of the next VP credit (#930, P1, #934). */
interface VpNext {
  /** The way to it, from the ruleset period; `null` without one. */
  readonly countdown: VpCountdown | null;
  /** The period in ticks (`victory.vp_period_ticks`) and the ticks per second. */
  readonly period: number;
  readonly tickHz: number;
  /** What each side gets at it with the cities held now (`View.vp_gain`). */
  readonly gain: { readonly mine: number; readonly enemy: number };
  /** The part of `gain.mine` the own capital makes: what the other own cities leave of it. */
  readonly capital: number;
  /** The latest credit, `null` before the first. */
  readonly credit: VpCredit | null;
}

/** What the HUD keeps from the events between snapshots (`HudState`). */
export interface HudExtras {
  /** Own recruits made in a city with a rally point and not gone yet. */
  readonly pending: readonly PendingWalk[];
  readonly paid: readonly WalkPaid[];
  readonly credit: VpCredit | null;
  /**
   * The tick the clock runs out instead of the match's end: a tutorial chapter's own clock (#1054,
   * IV.10); absent, the match length.
   */
  readonly clockEnd?: number | null;
  /** The charges of the own factories (#1067); absent: none seen. */
  readonly supply?: SupplyBeats;
}

const NO_EXTRAS: HudExtras = { pending: [], paid: [], credit: null };
const NO_BEATS: SupplyBeats = { cycle: 0, capital: null, factory: null };

export interface HudData {
  readonly tick: number;
  readonly me: PlayerId;
  /** Nicks of the two sides. */
  readonly nicks: { readonly mine: string; readonly enemy: string };
  /** The own or seen group under the pointer, for its charge tip; `null`: nothing. */
  readonly hovered: GroupInfo | null;
  readonly cp: CpInfo;
  readonly stance: Stance;
  /** Stances of economy v2 (DEC-44): the way to the next quanta; `null` without them. */
  readonly stanceProgress: StanceProgress | null;
  /** The supply rail (#1067): the capital's next charge and the charges just made; `null` without stances. */
  readonly supply: SupplyInfo | null;
  /**
   * Economy v2 (DEC-41, item 2): the own factories, the builds under way counted as the server
   * counts them for `factory.max`, and that max; `null` without factories (#762).
   */
  readonly factories: FactoryCount | null;
  /** The own factories that work now, builds under way not counted (DEC-47, #891). */
  readonly workingFactories: number;
  readonly vp: { readonly mine: number; readonly enemy: number };
  /** The next VP credit: when, how much (#930, P1). */
  readonly vpNext: VpNext;
  /** The walks to rally points the CP will pay (#930, W10). */
  readonly rally: RallyInfo;
  /** Whole seconds until the timer ends the match. */
  readonly secondsLeft: number;
  readonly group: GroupInfo | null;
  readonly node: NodeInfo | null;
  readonly groups: readonly GroupChoice[];
  readonly nodes: readonly NodeChoice[];
  readonly roads: readonly RoadInfo[];
}

function nodeAt(nodes: readonly NodeView[], id: number): NodeView | undefined {
  return nodes[id];
}

function ownership(owner: PlayerId | null, me: PlayerId): Ownership {
  if (owner === null) {
    return 'neutral';
  }
  return owner === me ? 'mine' : 'enemy';
}

function groupInfo(group: GroupView, nodes: readonly NodeView[], tick: number): GroupInfo {
  const at = group.location.kind === 'node' ? group.location.node : null;
  return {
    id: group.id,
    units: group.units,
    charged: group.charged,
    mode: group.mode,
    node: at,
    capacity: at === null ? null : (nodeAt(nodes, at)?.capacity ?? null),
    progress: group.location.kind === 'edge' ? group.location.progress : null,
    destination: group.order?.dest ?? null,
    planned: group.order?.planned ?? false,
    plannedBonus: group.order?.planned === true ? group.order.bonus : 0,
    gathering: gatheringOf(group, tick),
  };
}

function gatheringOf(group: GroupView, tick: number): GatheringInfo | null {
  const order = group.order;
  if (order?.gathering !== true) return null;
  return {
    bonus: order.bonus,
    plan: order.plan,
    nextIn: order.next_charge_tick === null ? null : Math.max(0, order.next_charge_tick - tick),
  };
}

function siteInfo(
  site: { readonly done_tick: number | null; readonly owed: number } | null,
  tick: number,
  tickHz: number,
): SiteInfo | null {
  if (site === null) return null;
  return {
    secondsLeft:
      site.done_tick === null ? null : Math.ceil(Math.max(0, site.done_tick - tick) / tickHz),
    owed: site.owed,
  };
}

function enemyInfo(seen: Seen | null, detail: Detail): EnemyInfo | null {
  if (seen === null) {
    return null;
  }
  const exact = seen.level === 'exact';
  return {
    modes: seen.enemy_modes,
    units: exact ? seen.enemy_units : null,
    charged: exact ? seen.enemy_charged : null,
    seenTick: seen.tick,
    stale: detail === 'fog',
  };
}

function nodeInfo(
  ctx: HudContext,
  node: NodeView,
  groups: readonly GroupView[],
  tick: number,
): NodeInfo {
  const file = ctx.map.nodes[node.id];
  const here = groups.filter((g) => g.location.kind === 'node' && g.location.node === node.id);
  return {
    id: node.id,
    owner: ownership(node.owner, ctx.me),
    terrain: file?.terrain ?? 'plains',
    vp: file?.vp ?? 0,
    capital: file?.capital_of != null,
    capacity: node.capacity,
    detail: node.detail,
    warehouse: node.warehouse,
    mine: {
      units: here.reduce((total, g) => total + g.units, 0),
      charged: here.reduce((total, g) => total + g.charged, 0),
    },
    enemy: enemyInfo(node.seen, node.detail),
    attritionIn: node.attrition_in,
    graceLeft: node.grace_left,
    recruitQueue: node.recruit_queue,
    recruitFull: node.recruit_full,
    hasBarracks: node.has_barracks,
    warehouseCap: node.warehouse_cap,
    building:
      node.building === null
        ? null
        : {
            kind: node.building.kind,
            secondsLeft:
              node.building.done_tick === null
                ? null
                : Math.ceil(Math.max(0, node.building.done_tick - tick) / ctx.rules.tick_hz),
            owed: node.building.owed,
          },
    factory: node.factory,
    factoryBuild: siteInfo(node.factory_build, tick, ctx.rules.tick_hz),
    rallyPoint: node.rally_point,
  };
}

function roadInfo(ctx: HudContext, edge: SnapshotMsg['view']['edges'][number]): RoadInfo {
  const file = ctx.map.edges[edge.id];
  return {
    id: edge.id,
    a: file?.a ?? -1,
    b: file?.b ?? -1,
    fortNodes: edge.forts.map((fort) => fort.node),
  };
}

/**
 * The tip's subject: one group, or the total of the groups standing in a city (their one icon),
 * as a group of its own with no order.
 */
function groupUnderPointer(
  view: SnapshotMsg['view'],
  target: HoverTarget,
  tick: number,
): GroupInfo | null {
  if (target === null) return null;
  if (typeof target === 'string') {
    const group = view.groups.find((g) => g.id === target);
    return group === undefined ? null : groupInfo(group, view.nodes, tick);
  }
  const here = view.groups.filter(
    (g) => g.location.kind === 'node' && g.location.node === target.node,
  );
  if (here.length === 0) return null;
  return {
    id: `node:${String(target.node)}`,
    units: here.reduce((total, g) => total + g.units, 0),
    charged: here.reduce((total, g) => total + g.charged, 0),
    mode: 'attack',
    node: target.node,
    capacity: nodeAt(view.nodes, target.node)?.capacity ?? null,
    progress: null,
    destination: null,
    planned: false,
    plannedBonus: here.reduce(
      (total, g) => total + (g.order?.planned === true ? g.order.bonus : 0),
      0,
    ),
    gathering: null,
  };
}

/**
 * The CP income of `stance`, hundredths of CP a second (DEC-44): one quantum of `cp.per_period`
 * every `stances.cp_period_ticks` of the stance, at `tick_hz` (the map-tempo periods the server
 * sends, DEC-46). Display arithmetic; the vector `display_rules.json` (`cp_rate`) ties it to the
 * simulation (ARC-C03).
 */
export function cpPerSecond(rules: RulesetPublic, stance: Stance): number {
  return (rules.cp.per_period * rules.tick_hz) / rules.stances.cp_period_ticks[stance];
}

function rallyInfo(
  rules: RulesetPublic,
  view: SnapshotMsg['view'],
  me: PlayerId,
  extras: HudExtras,
): RallyInfo {
  const cost = rules.recruit.rally_point ? rules.recruit.rally_cost : 0;
  const dues = rallyDues(
    view.nodes,
    me,
    view.me.cp,
    rules.recruit.unit_ticks,
    cost,
    extras.pending,
  );
  const first = dues[0];
  return {
    cost,
    dues,
    paid: extras.paid,
    nextSeconds:
      first === undefined ? null : Math.max(1, Math.ceil(first.ticks / Math.max(1, rules.tick_hz))),
  };
}

function supplyInfo(
  rules: RulesetPublic,
  me: SnapshotMsg['view']['me'],
  beats: SupplyBeats,
): SupplyInfo | null {
  const rail = supplyRail(rules, me);
  return rail === null ? null : { ...rail, ...beats };
}

/**
 * What the own capital earns at the next credit (#1107: it shows no points on the map): the server's
 * `vp_gain` without the points the map gives the other own cities.
 */
function capitalGain(map: MapFile, view: SnapshotMsg['view'], me: PlayerId): number {
  let rest = view.vp_gain[me];
  for (const node of view.nodes) {
    const file = map.nodes[node.id];
    if (node.owner === me && file !== undefined && file.capital_of === null) rest -= file.vp;
  }
  return rest;
}

export function buildHudData(
  ctx: HudContext,
  snapshot: SnapshotMsg,
  selection: Selection | null,
  /** The group (or the groups of a city) under the pointer. */
  hovered: HoverTarget = null,
  extras: HudExtras = NO_EXTRAS,
): HudData {
  const { view, tick } = snapshot;
  const { rules, me } = ctx;
  const selectedGroup =
    selection?.kind === 'group' ? view.groups.find((g) => g.id === selection.id) : undefined;
  const nodeId =
    selection?.kind === 'node'
      ? selection.id
      : selectedGroup?.location.kind === 'node'
        ? selectedGroup.location.node
        : null;
  const selectedNode = nodeId === null ? undefined : nodeAt(view.nodes, nodeId);

  return {
    tick,
    me,
    nicks: { mine: ctx.nicks[me], enemy: ctx.nicks[me === 0 ? 1 : 0] },
    hovered: groupUnderPointer(view, hovered, tick),
    cp: {
      value: view.me.cp,
      cap: rules.cp.cap,
      regenPerSecond: cpPerSecond(rules, view.me.stance),
      quantum: rules.cp.per_period,
    },
    stance: view.me.stance,
    stanceProgress: stanceProgress(rules, view.me),
    supply: supplyInfo(rules, view.me, extras.supply ?? NO_BEATS),
    factories: factoryCount(rules, view.nodes, me),
    workingFactories: workingFactoryCount(view.nodes, me),
    vp: { mine: view.vp[me], enemy: view.vp[me === 0 ? 1 : 0] },
    vpNext: {
      countdown: vpCountdown(tick, rules.victory.vp_period_ticks),
      period: rules.victory.vp_period_ticks,
      tickHz: rules.tick_hz,
      gain: { mine: view.vp_gain[me], enemy: view.vp_gain[me === 0 ? 1 : 0] },
      capital: capitalGain(ctx.map, view, me),
      credit: extras.credit,
    },
    rally: rallyInfo(rules, view, me, extras),
    secondsLeft: Math.ceil(
      Math.max(0, (extras.clockEnd ?? rules.match_ticks) - tick) / rules.tick_hz,
    ),
    group: selectedGroup === undefined ? null : groupInfo(selectedGroup, view.nodes, tick),
    node: selectedNode === undefined ? null : nodeInfo(ctx, selectedNode, view.groups, tick),
    groups: view.groups.map((g) => ({
      id: g.id,
      units: g.units,
      charged: g.charged,
      mode: g.mode,
      node: g.location.kind === 'node' ? g.location.node : null,
      planned: g.order?.planned ?? false,
    })),
    nodes: view.nodes.map((n) => ({
      id: n.id,
      owner: ownership(n.owner, me),
      warehouse: n.warehouse,
      warehouseCap: n.warehouse_cap,
      ...(n.factory === true && n.owner === me ? { factory: true } : {}),
    })),
    roads: view.edges.map((e) => roadInfo(ctx, e)),
  };
}
